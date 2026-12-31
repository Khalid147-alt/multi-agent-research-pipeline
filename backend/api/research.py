import asyncio
import io
import logging
import re
import uuid

from fastapi import APIRouter, HTTPException, Request, Depends
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field, field_validator

from api.report_parser import (
    chart_data,
    extract_sources,
    parse_sections,
    render_pdf_html,
)
from crew.research_crew import run_research
from db.adapter import USE_SQLITE, get_pool
from auth import get_current_user
from rate_limit import limiter

logger = logging.getLogger(__name__)
router = APIRouter()

# Abuse protection limits (per user)
_DAILY_LIMIT = 10
_MAX_CONCURRENT = 1


# Reject control characters and obvious script-injection payloads at the
# pydantic boundary. We don't strip — we 422 the request so abuse attempts
# don't get stored.
_TOPIC_REJECT_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f<>{}]")


class ResearchRequest(BaseModel):
    topic: str = Field(min_length=5, max_length=300)

    @field_validator("topic")
    @classmethod
    def _clean(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("Topic cannot be empty.")
        if _TOPIC_REJECT_RE.search(v):
            raise ValueError("Topic contains disallowed characters.")
        return v


# Stuck-session reaper: if a session has been 'running' for >15 min, the
# worker is gone (HF cold-start kill, OOM, uncaught error). Mark it failed
# so /history doesn't show stale rows and concurrency checks don't block.
_STUCK_SQL_SQLITE = (
    "UPDATE research_sessions SET status='failed' "
    "WHERE status='running' AND user_id=$1 "
    "AND datetime(created_at) < datetime('now', '-15 minutes')"
)
_STUCK_SQL_PG = (
    "UPDATE research_sessions SET status='failed' "
    "WHERE status='running' AND user_id=$1 "
    "AND created_at < NOW() - INTERVAL '15 minutes'"
)
_DAILY_SQL_SQLITE = (
    "SELECT COUNT(*) AS n FROM research_sessions "
    "WHERE user_id=$1 AND date(created_at) = date('now')"
)
_DAILY_SQL_PG = (
    "SELECT COUNT(*) AS n FROM research_sessions "
    "WHERE user_id=$1 AND created_at::date = CURRENT_DATE"
)


async def _reap_stale_sessions(conn, user_id: str) -> None:
    try:
        await conn.execute(_STUCK_SQL_SQLITE if USE_SQLITE else _STUCK_SQL_PG, user_id)
    except Exception:
        logger.exception("Stuck-session reaper failed (non-fatal)")


async def _safe_run_research(session_id: str, topic: str, user_id: str):
    """Outer safety net — guarantees the session row never stays stuck on
    'running' if the worker dies (cancellation, OOM, unhandled exception)."""
    try:
        await run_research(session_id, topic, user_id)
    except BaseException as e:  # noqa: BLE001
        logger.exception("Background research task failed for %s: %s", session_id, e)
        try:
            pool = get_pool()
            async with pool.acquire() as conn:
                await conn.execute(
                    "UPDATE research_sessions SET status='failed', error_message=$1 "
                    "WHERE id=$2 AND status='running'",
                    str(e)[:200],
                    session_id,
                )
        except Exception:
            logger.exception("Could not mark session %s as failed", session_id)


@router.post("/research")
@limiter.limit("10/minute")
async def start_research(req: ResearchRequest, request: Request,
                         user_id: str = Depends(get_current_user)):
    """Start a new research session. Requires valid JWT (or demo mode)."""
    session_id = str(uuid.uuid4())
    pool = get_pool()
    async with pool.acquire() as conn:
        await _reap_stale_sessions(conn, user_id)

        running = await conn.fetchrow(
            "SELECT COUNT(*) AS n FROM research_sessions "
            "WHERE user_id=$1 AND status='running'",
            user_id,
        )
        if running and running["n"] >= _MAX_CONCURRENT:
            raise HTTPException(
                status_code=429,
                detail=(
                    "You already have a research run in progress. "
                    "Please wait for it to finish before starting another."
                ),
            )

        today = await conn.fetchrow(
            _DAILY_SQL_SQLITE if USE_SQLITE else _DAILY_SQL_PG, user_id
        )
        if today and today["n"] >= _DAILY_LIMIT:
            raise HTTPException(
                status_code=429,
                detail=(
                    f"Daily research limit reached ({_DAILY_LIMIT} runs per day). "
                    "Please try again tomorrow."
                ),
            )

        await conn.execute(
            "INSERT INTO research_sessions (id, user_id, topic, status) "
            "VALUES ($1, $2, $3, 'running')",
            session_id,
            user_id,
            req.topic,
        )
        try:
            await conn.execute(
                "INSERT INTO audit_log (user_id, action, session_id) "
                "VALUES ($1, $2, $3)",
                user_id,
                "research_start",
                session_id,
            )
        except Exception:
            logger.exception("Audit log insert failed (non-fatal)")

    asyncio.create_task(_safe_run_research(session_id, req.topic, user_id))
    request.app.state.recent_sessions = getattr(
        request.app.state, "recent_sessions", {}
    )
    request.app.state.recent_sessions[session_id] = asyncio.get_running_loop().time()
    return {"session_id": session_id, "status": "started"}


@router.get("/report/{session_id}")
async def get_report(session_id: str, request: Request,
                     user_id: str = Depends(get_current_user)):
    pool = get_pool()
    async with pool.acquire() as conn:
        row = await conn.fetchrow(
            "SELECT * FROM reports WHERE session_id=$1 AND user_id=$2",
            session_id,
            user_id,
        )
        if not row:
            sess = await conn.fetchrow(
                "SELECT topic, status, error_message FROM research_sessions "
                "WHERE id=$1 AND user_id=$2",
                session_id,
                user_id,
            )
            if not sess:
                # Unknown session OR someone else's session — both 404.
                raise HTTPException(status_code=404, detail="Report not found")
            return {
                "status": sess["status"],
                "topic": sess["topic"],
                "error": sess.get("error_message") if isinstance(sess, dict) else sess["error_message"],
            }

    content = row["content"] or ""
    parsed = parse_sections(content)
    return {
        "status": "complete",
        "topic": row["topic"],
        "content": content,
        "parsed_sections": [s.to_dict() for s in parsed],
        "chart_data": chart_data(parsed),
        "sources": extract_sources(content),
        "pdf_path": row.get("pdf_path") if isinstance(row, dict) else row["pdf_path"],
        "error": None,
    }


@router.get("/report/{session_id}/pdf")
async def get_report_pdf(session_id: str, request: Request,
                         user_id: str = Depends(get_current_user)):
    pool = get_pool()
    async with pool.acquire() as conn:
        row = await conn.fetchrow(
            "SELECT topic, content FROM reports WHERE session_id=$1 AND user_id=$2",
            session_id,
            user_id,
        )
    if not row or not row.get("content"):
        raise HTTPException(status_code=404, detail="Report not ready")

    try:
        from weasyprint import HTML  # lazy: needs GTK; works on HF Linux
    except (ImportError, OSError):
        raise HTTPException(
            status_code=503,
            detail="PDF rendering unavailable on this host",
        )

    html_doc = render_pdf_html(row["topic"], row["content"])
    pdf_bytes = HTML(string=html_doc).write_pdf()
    safe_name = re.sub(r"[^a-zA-Z0-9_-]+", "-", row["topic"])[:60].strip("-") or "report"
    return StreamingResponse(
        io.BytesIO(pdf_bytes),
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'attachment; filename="{safe_name}-{session_id[:8]}.pdf"'
        },
    )


@router.get("/history")
async def get_history(request: Request,
                      user_id: str = Depends(get_current_user)):
    pool = get_pool()
    async with pool.acquire() as conn:
        await _reap_stale_sessions(conn, user_id)

        rows = await conn.fetch(
            "SELECT id, topic, status, created_at FROM research_sessions "
            "WHERE user_id = $1 "
            "ORDER BY created_at DESC LIMIT 20",
            user_id,
        )
    return [dict(r) for r in rows]
