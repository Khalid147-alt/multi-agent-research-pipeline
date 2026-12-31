"""
WebSocket endpoint for live agent progress events.

Authentication: one-time ticket (valid ~30 seconds) issued by an authenticated
REST call, bound to user_id + session_id. No long-lived tokens in the WS URL.

Flow:
  1. User authenticates via Bearer JWT.
  2. User calls POST /api/ticket?session_id=<id> → gets short-lived signed ticket.
  3. WS connection: WS URL includes the ticket, e.g. /ws/progress/{session_id}?ticket=...
  4. Handler validates ticket → looks up user_id + session_id binding → connects or rejects.

This prevents:
  - Random clients guessing session ids (ticket must match user + session).
  - Long-lived tokens in URLs (ticket expires in ~30s).
  - Cross-user snooping (ticket is bound to specific user_id).
"""

import json
import logging
import time
from typing import Optional

from fastapi import APIRouter, WebSocket, WebSocketDisconnect, Request, Depends, Query, HTTPException, status
from auth import get_current_user
from db.adapter import USE_SQLITE, get_pool
from ws.manager import manager

logger = logging.getLogger(__name__)

router = APIRouter()

# In-memory ticket store: ticket_hash -> {user_id, session_id, expiry}
# In production, replace with Redis or Supabase storage.
_tickets: dict[str, dict] = {}

# Ticket TTL: 30 seconds
_TICKET_TTL = 30


def _make_ticket(user_id: str, session_id: str) -> str:
    """Create a one-time ticket bound to user_id + session_id.

    Returns a random hash that is stored in _tickets with an expiry time.
    The ticket is single-use: after consumption, it is deleted.
    """
    import secrets

    now = time.time()
    for stale in [k for k, v in _tickets.items() if now > v["expiry"]]:
        _tickets.pop(stale, None)
    ticket = secrets.token_urlsafe(32)  # 256 bits — unguessable
    expiry = now + _TICKET_TTL
    _tickets[ticket] = {
        "user_id": user_id,
        "session_id": session_id,
        "expiry": expiry,
    }
    logger.debug("Ticket created: ticket=%s user=%s session=%s", ticket[:8], user_id, session_id)
    return ticket


def _consume_ticket(ticket: str) -> Optional[dict]:
    """Validate and consume a ticket.

    Returns {user_id, session_id} if valid and not yet consumed,
    or None if invalid/expired/consumed.
    """
    if not ticket or ticket not in _tickets:
        return None
    entry = _tickets[ticket]
    if time.time() > entry["expiry"]:
        # Expired — clean up
        del _tickets[ticket]
        return None
    # Consume: remove so it can't be reused
    del _tickets[ticket]
    logger.debug("Ticket consumed: %s -> user=%s session=%s", ticket[:8], entry["user_id"], entry["session_id"])
    return entry["user_id"], entry["session_id"]


@router.post("/api/ticket")
async def get_ticket(
    request: Request,
    session_id: str,
    user_id: str = Depends(get_current_user),
):
    """Issue a one-time WebSocket ticket.

    Requirements:
      - User must be authenticated (get_current_user).
      - The session_id must belong to this user (enforced in the handler
        or via a DB check below).
    Returns a short-lived ticket to be used in the WS URL.
    """
    # Optional: verify that session_id actually belongs to this user
    pool = get_pool()
    async with pool.acquire() as conn:
        row = await conn.fetchrow(
            "SELECT user_id FROM research_sessions WHERE id=$1 AND user_id=$2",
            session_id,
            user_id,
        )
    if not row:
        raise HTTPException(status_code=404, detail="Session not found")

    ticket = _make_ticket(user_id, session_id)
    return {"ticket": ticket, "expires_in": _TICKET_TTL}


@router.websocket("/ws/progress/{session_id}")
async def websocket_progress(ws: WebSocket, session_id: str,
                              ticket: str = Query(...)):
    """WebSocket handler that validates a one-time ticket before connecting.

    Ticket format: unguessable hash, valid for ~30 seconds, bound to
    user_id + session_id. Consumed after use (single-use).
    """
    if not session_id or len(session_id) > 64:
        await ws.close(code=status.WS_1008_POLICY_VIOLATION)
        return

    # Validate the ticket
    result = _consume_ticket(ticket)
    if result is None:
        # Invalid or expired ticket — reject with a clean close code
        await ws.close(code=4404, reason="Unknown or expired session ticket")
        return

    user_id, bound_session_id = result

    # The ticket must be used for the exact session it was issued for.
    if bound_session_id != session_id:
        await ws.close(code=4404, reason="Session-ticket mismatch")
        return

    # Additional safety: ensure the bound session actually belongs to this user
    # (defense in depth — the ticket should already guarantee this, but check anyway)
    pool = get_pool()
    async with pool.acquire() as conn:
        row = await conn.fetchrow(
            "SELECT user_id FROM research_sessions WHERE id=$1 AND user_id=$2",
            bound_session_id,
            user_id,
        )
    if not row:
        await ws.close(code=4404, reason="Session-user mismatch")
        return

    # At this point the user is authenticated and the session binding is valid
    await manager.connect(session_id, ws)
    try:
        while True:
            await ws.receive_text()  # ping/keep-alive
    except WebSocketDisconnect:
        await manager.disconnect(session_id)
