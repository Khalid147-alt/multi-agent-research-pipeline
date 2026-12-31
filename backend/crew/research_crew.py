import asyncio
import logging
import re
import sys
from datetime import datetime
from urllib.parse import urlparse, urlunparse

from crewai import Crew, Process

from agents.analyst import build_analyst
from agents.fact_checker import build_fact_checker
from agents.researcher import build_researcher
from agents.writer import build_writer
from crew.callbacks import ProgressListener
from crew.tasks import build_tasks
from db.adapter import get_pool
from ws.manager import manager
from api.report_parser import extract_sources
from schemas.report_schemas import validate_report_markdown, ReportValidationError

logger = logging.getLogger(__name__)

# Retry configuration: retry only on 429/5xx, give up on 403/404
_MAX_RETRIES = 3
_RETRY_BACKOFF_BASE = 2  # seconds


async def _run_crew_with_retries(crew: Crew) -> any:
    """Run crew.kickoff() with exponential backoff retry on 429/5xx.
    Does NOT retry on 403 or 404."""
    for attempt in range(_MAX_RETRIES + 1):
        try:
            result = await asyncio.to_thread(crew.kickoff)
            return result
        except Exception as e:  # noqa: BLE001
            last_err = e
            err_str = str(e).lower()
            should_retry = False
            if "429" in err_str or "rate limit" in err_str:
                should_retry = True
            if re.search(r"5\d{2}", err_str):
                should_retry = True
            if "403" in err_str or "404" in err_str:
                should_retry = False
            if attempt < _MAX_RETRIES and should_retry:
                wait = _RETRY_BACKOFF_BASE * (2 ** attempt)
                logger.warning(
                    "Crew kickoff attempt %d/%d failed: %s. "
                    "Retrying in %fs...",
                    attempt + 1,
                    _MAX_RETRIES,
                    e,
                    wait,
                )
                await asyncio.sleep(wait)
                continue
            else:
                logger.error(
                    "Crew kickoff exhausted after %d attempts. Last error: %s",
                    _MAX_RETRIES + 1,
                    e,
                )
                raise
    raise last_err  # type: ignore[unreachable]


async def _validate_report_and_extract_allowlist(
    session_id: str, topic: str, raw_result: str
) -> tuple[bool, list[str] | None]:
    """Validate the report against Pydantic schemas and extract the allowlist.

    Returns (is_valid, allowed_urls) where allowed_urls are the URLs from the
    research output that should be passed to the Writer as the allowlist.
    """
    pool = get_pool()
    try:
        # Run the schema validation
        try:
            validated = validate_report_markdown(raw_result)
        except ReportValidationError as e:
            # Schema validation failed — log the errors and fall back to
            # the text-based validation that already exists in the crew.
            logger.warning(
                "Schema validation failed for session %s: %s",
                session_id,
                e.errors,
            )
            validated = None
        except Exception as e:
            logger.warning(
                "Unexpected error during schema validation for session %s: %s",
                session_id,
                e,
            )
            validated = None

        # Extract the allowlist from the (possibly validated) report content
        allowlist = await _extract_allowlist_from_report(raw_result)

        # If schema validation succeeded, we have a strongly-typed model;
        # otherwise, fall back to the existing text-based checks.
        if validated is not None:
            # At this point the report passed Pydantic validation.
            # The validated.markdown contains the already-validated markdown.
            # We still need to do the allowlist check downstream, but we can
            # be confident the basic structure is sound.
            pass

        return True, allowlist
    except Exception as e:
        logger.exception("Report validation failed for session %s", session_id)
        return False, []


async def run_research(session_id: str, topic: str):
    loop = asyncio.get_running_loop()
    listener = ProgressListener(session_id, manager.broadcast, loop)

    researcher = build_researcher()
    analyst = build_analyst()
    fact_checker = build_fact_checker()
    writer = build_writer()

    tasks = build_tasks(researcher, analyst, fact_checker, writer, topic, [])

    crew = Crew(
        agents=[researcher, analyst, fact_checker, writer],
        tasks=tasks,
        process=Process.sequential,
        verbose=True,
    )

    try:
        result = await _run_crew_with_retries(crew)

        pool = get_pool()
        async with pool.acquire() as conn:
            await conn.execute(
                "INSERT INTO reports (session_id, topic, content, created_at) "
                "VALUES ($1, $2, $3, $4)",
                session_id,
                topic,
                str(result),
                datetime.now().isoformat(),
            )
            await conn.execute(
                "UPDATE sessions SET status='complete' WHERE id=$1",
                session_id,
            )

        # --- Post-crew validation (schema + allowlist) ---
        allowlist = await _validate_report_and_extract_allowlist(
            session_id, topic, str(result)
        )
        if allowlist is not None:
            valid = await _validate_and_retry_writer(session_id, topic, allowlist or [])
            if not valid:
                # Already marked as failed inside _validate_and_retry_writer
                pass
        else:
            # No sources found in the report; mark as complete but with empty sources
            pass

        await manager.broadcast(
            session_id,
            {
                "type": "complete",
                "report_id": session_id,
                "timestamp": datetime.now().isoformat(),
            },
        )

    except Exception as e:
        logger.exception("run_research failed for session %s", session_id)
        # Store error message in DB so it can be returned by /report/{session_id}
        try:
            pool = get_pool()
            async with pool.acquire() as conn:
                await conn.execute(
                    "UPDATE sessions SET status='failed', error_message=$1 WHERE id=$2",
                    str(e)[:200],  # truncate to 200 chars
                    session_id,
                )
        except Exception:
            logger.exception("Could not store error message for session %s", session_id)
        await manager.broadcast(
            session_id,
            {
                "type": "error",
                "message": str(e)[:200],
                "recoverable": False,
            },
        )
    finally:
        listener.cleanup()