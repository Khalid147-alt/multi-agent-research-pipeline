import asyncio
import logging
import re
from datetime import datetime

from crewai import Crew, Process

from agents.analyst import build_analyst
from agents.fact_checker import build_fact_checker
from agents.researcher import build_researcher
from agents.writer import build_writer
from crew.callbacks import ProgressListener
from crew.tasks import build_tasks
from db.adapter import get_pool
from ws.manager import manager
from schemas.report_schemas import validate_report_markdown, ReportValidationError

logger = logging.getLogger(__name__)

# Retry configuration: retry only on 429/5xx, give up on 403/404
_MAX_RETRIES = 3
_RETRY_BACKOFF_BASE = 2  # seconds


async def _run_crew_with_retries(crew: Crew):
    """Run crew.kickoff() with exponential backoff retry on 429/5xx.
    Does NOT retry on 403 or 404."""
    last_err: Exception | None = None
    for attempt in range(_MAX_RETRIES + 1):
        try:
            return await asyncio.to_thread(crew.kickoff)
        except Exception as e:  # noqa: BLE001
            last_err = e
            err_str = str(e).lower()
            should_retry = False
            if "429" in err_str or "rate limit" in err_str or "quota" in err_str:
                should_retry = True
            if re.search(r"\b5\d{2}\b", err_str) or "50" in err_str and "timeout" in err_str:
                should_retry = True
            if "403" in err_str or "404" in err_str:
                should_retry = False
            if attempt < _MAX_RETRIES and should_retry:
                wait = _RETRY_BACKOFF_BASE * (2 ** attempt)
                logger.warning(
                    "Crew kickoff attempt %d/%d failed: %s. Retrying in %fs...",
                    attempt + 1,
                    _MAX_RETRIES + 1,
                    e,
                    wait,
                )
                await asyncio.sleep(wait)
                continue
            raise
    if last_err:
        raise last_err


async def run_research(session_id: str, topic: str, user_id: str = ""):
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
        content = str(result)

        # Post-crew schema validation (real sources, no HTML, valid sections).
        try:
            validated = validate_report_markdown(content)
            content = validated.markdown
        except ReportValidationError as e:
            logger.warning(
                "Report schema validation failed for session %s: %s",
                session_id,
                e.errors,
            )
        except Exception as e:  # noqa: BLE001
            logger.warning(
                "Unexpected validation error for session %s: %s", session_id, e
            )

        pool = get_pool()
        async with pool.acquire() as conn:
            await conn.execute(
                "INSERT INTO reports (session_id, user_id, topic, content, created_at) "
                "VALUES ($1, $2, $3, $4, $5)",
                session_id,
                user_id,
                topic,
                content,
                datetime.now().isoformat(),
            )
            await conn.execute(
                "UPDATE research_sessions SET status='complete' WHERE id=$1",
                session_id,
            )
            try:
                await conn.execute(
                    "INSERT INTO audit_log (user_id, action, session_id) "
                    "VALUES ($1, $2, $3)",
                    user_id,
                    "research_complete",
                    session_id,
                )
            except Exception:
                logger.exception("Audit log insert failed (non-fatal)")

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
        try:
            pool = get_pool()
            async with pool.acquire() as conn:
                await conn.execute(
                    "UPDATE research_sessions SET status='failed', error_message=$1 "
                    "WHERE id=$2",
                    str(e)[:200],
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
