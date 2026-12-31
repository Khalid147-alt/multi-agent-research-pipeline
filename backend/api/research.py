import asyncio
import io
import logging
import re
import uuid
from typing import Optional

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

logger = logging.getLogger(__name__)
router = APIRouter()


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


async def _safe_run_research(session_id: str, topic: str, user_id: str):
    """Outer safety net — guarantees the session row never stays stuck on
    'running' if the worker dies (cancellation, OOM, unhandled exception)."""
    try:
        await run_research(session_id, topic)
    except BaseException as e:  # noqa: BLE001
        logger.exception("Background research task failed for %s: %s", session_id, e)
        try:
            pool = get_pool()
            async with pool.acquire() as conn:
                await conn.execute(
                    "UPDATE research_sessions SET status='failed', error_message=$1 WHERE id=$2",
                    str(e)[:200],
                    session_id,
                )
        except Exception:
            logger.exception("Could not mark session %s as failed", session_id)


@router.post("/research")
async def start_research(req: ResearchRequest, request: Request,
                         user_id: str = Depends(get_current_user)):
    """Start a new research session. Requires valid JWT.

    The session is bound to user_id. The user cannot research without auth.
    """
    session_id = str(uuid.uuid4())
    pool = get_pool()
    async with pool.acquire() as conn:
        await conn.execute(
            "INSERT INTO research_sessions (id, user_id, topic, status) VALUES ($1, $2, $3, 'running')",
            session_id,
            user_id,
            req.topic,
        )
    asyncio.create_task(_safe_run_research(session_id, req.topic, user_id))
    # Stash on app state so the WebSocket handler can verify the binding.
    request.app.state.recent_sessions = getattr(
        request.app.state, "recent_sessions", {}
    )
    request.app.state.recent_sessions[session_id] = asyncio.get_running_loop().time()
    return {"session_id": session_id, "status": "started", "user_id": user_id}


@router.get("/report/{session_id}")
async def get_report(session_id: str, request: Request,
                     user_id: str = Depends(get_current_user)):
    pool = get_pool()
    async with pool.acquire() as conn:
        # Fetch report owned by this user; return 404 if not found (not 403)
        row = await conn.fetchrow(
            "SELECT * FROM reports WHERE session_id=$1 AND user_id=$2",
            session_id,
            user_id,
        )
        if not row:
            # Report not found — check if session exists but belongs to another user
            sess = await conn.fetchrow(
                "SELECT user_id FROM research_sessions WHERE id=$1",
                session_id,
            )
            if not sess:
                return {"status": "not_found"}
            # Session exists but belongs to another user — 404
            raise HTTPException(status_code=404, detail="Report not found")

        content = row["content"] or ""
        parsed = parse_sections(content)
        return {
            "status": "complete",
            "topic": row["topic"],
            "content": content,
            "parsed_sections": [s.to_dict() for s in parsed],
            "chart_data": chart_data(parsed),
            "sources": extract_sources(content),
            "pdf_path": row.get("pdf_path"),
            "error": row.get("error_message"),
            "user_id": user_id,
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
    except (ImportError, OSError) as e:
        raise HTTPException(
            status_code=503,
            detail=f"PDF rendering unavailable on this host: {e}",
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


# Stuck-session reaper: if a session has been 'running' for >15 min, the
# worker is gone (HF cold-start kill, OOM, uncaught error). Mark it failed
# so /history doesn't show stale rows. Runs lazily on every /history fetch.
# Only the authenticated user's sessions are considered.
_STUCK_SQL_SQLITE = (
    "UPDATE research_sessions SET status='failed' "
    "WHERE status='running' "
    "AND created_at < NOW() - INTERVAL '15 minutes'"
)
_STUCK_SQL_PG = (
    "UPDATE research_sessions SET status='failed' "
    "WHERE status='running' "
    "AND created_at < NOW() - INTERVAL '15 minutes'"
)


@router.get("/history")
async def get_history(request: Request,
                      user_id: str = Depends(get_current_user)):
    pool = get_pool()
    async with pool.acquire() as conn:
        try:
            await conn.execute(_STUCK_SQL_SQLITE if USE_SQLITE else _STUCK_SQL_PG)
        except Exception:
            logger.exception("Stuck-session reaper failed (non-fatal)")

        rows = await conn.fetch(
            "SELECT id, topic, status, created_at FROM research_sessions "
            "WHERE user_id = $1 "
            "ORDER BY created_at DESC LIMIT 20",
            user_id,
        )
    return [dict(r) for r in rows]
