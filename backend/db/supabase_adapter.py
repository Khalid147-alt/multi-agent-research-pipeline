"""
Supabase Postgres adapter — replaces the SQLite /tmp adapter for production.

This module dispatches to Supabase when a Supabase project config is detected,
and falls back to SQLite only for local tests behind an explicit flag.

Supabase provides:
 - Always-on Postgres (no /tmp wiping)
 - Built-in Auth (email, Google OAuth)
 - Row Level Security (RLS)
 - Real-time / subscription support (optional)

Usage:
    from db.supabase_adapter import get_pool, get_user_id, is_sqlite_mode
    async with get_pool() as conn:
        row = await conn.fetch(...)
"""

import os
import logging
from typing import AsyncGenerator, Optional

import asyncpg
import asyncio

logger = logging.getLogger(__name__)

# ── Supabase configuration ────────────────────────────────────────────────

_SUPABASE_PROJECT_REF: str = os.environ.get("SUPABASE_PROJECT_REF", "")
_SUPABASE_DATABASE_URL: Optional[str] = (
    os.environ.get("SUPABASE_DATABASE_URL")  # optional direct DB URL
)

# ── SQLite fallback (local dev only) ─────────────────────────────────────

_USE_SQLITE: bool = os.environ.get("USE_SQLITE", "false").lower() in {"1", "true", "yes"}

# ── Pool shim ─────────────────────────────────────────────────────────────

if _USE_SQLITE():
    # SQLite fallback — same shim as before, for local development
    from db.sqlite_connection import (
        close_db_pool,
        get_pool as sqlite_get_pool,
        init_db_pool as sqlite_init_db_pool,
        init_schema as sqlite_init_schema,
    )
    _pool_type = "sqlite"

else:
    # Supabase Postgres — use asyncpg directly with the Supabase DB URL
    if _SUPABASE_DATABASE_URL:
        _postgres_dsn = _SUPABASE_DATABASE_URL
    elif _SUPABASE_PROJECT_REF:
        # Construct Postgres DSN from Supabase project ref
        _postgres_dsn = (
            f"postgresql://postgres:{{password}}@{_SUPABASE_PROJECT_REF}.supabase.co:5432/postgres"
        )
        logger.warning(
            "SUPABASE_DATABASE_URL not set; constructing DSN from project ref. "
            "Set SUPABASE_DATABASE_URL for production use."
        )
    else:
        _postgres_dsn = None

    if _postgres_dsn:
        # Create the pool once at module import time (similar to old pattern)
        _pool: Optional[asyncpg.Pool] = None

        async def _init_pool():
            global _pool
            if _pool is None:
                try:
                    _pool = await asyncpg.create_pool(_postgres_dsn, min_size=1, max_size=10)
                    logger.info("Supabase Postgres pool initialized")
                except Exception as e:
                    logger.error("Failed to create Supabase Postgres pool: %s", e)
                    _pool = None
            return _pool

        async def _close_pool():
            global _pool
            if _pool:
                await _pool.close()
                _pool = None

        async def get_pool() -> asyncpg.Pool:
            pool = await _init_pool()
            if pool is None:
                # Fallback: try to init on demand
                pool = await _init_pool()
            return pool

        async def init_schema():
            """No-op for Supabase — tables are created via migrations above."""
            logger.info("Supabase schema — tables created via migration SQL")

        _pool_type = "supabase"

    else:
        # Neither Supabase nor SQLite configured — error at startup
        _pool_type = "none"
        _postgres_dsn = None

# Export the appropriate functions based on the detected mode
if _pool_type == "sqlite":
    # Re-export SQLite functions
    close_db_pool = sqlite_close_db_pool  # type: ignore
    get_pool = sqlite_get_pool  # type: ignore
    init_db_pool = sqlite_init_db_pool  # type: ignore
    init_schema = sqlite_init_schema  # type: ignore
    logger.info("SQLite mode enabled (USE_SQLITE=true)")

elif _pool_type == "supabase":
    # Export Supabase functions
    close_db_pool = None  # managed per-call or via get_pool()
    init_schema = lambda: None  # tables created via migration SQL
    logger.info("Supabase Postgres mode enabled")

else:
    close_db_pool = None
    get_pool = lambda: (_ for _ in ()).throw(RuntimeError("No DB configured"))
    init_schema = lambda: None
    logger.error("No database configured — set SUPABASE_PROJECT_REF or USE_SQLITE=true")

# Helper: extract user_id from the auth context
# (In a real app, this would come from the JWT / Supabase Auth context)
# Here we just provide a stub that the FastAPI dependency will override.


def get_user_id_from_request(request) -> Optional[str]:
    """Extract user_id from the JWT that was verified in main.py.

    This is a placeholder — the actual user_id is injected via the
    `get_current_user` dependency in auth.py.
    """
    # The request state may have been populated by middleware;
    # for now return None and let the FastAPI Depends handle it.
    user_id = getattr(request.state, "user_id", None) if request else None
    return user_id
