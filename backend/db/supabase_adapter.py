"""Supabase Postgres adapter (optional).

Uses SUPABASE_DATABASE_URL when set and USE_SQLITE is false; otherwise falls
back to the local SQLite pool. The rest of the app uses db.adapter, which
dispatches to SQLite/asyncpg; this module is kept as a thin alternative.
"""

import logging
import os

logger = logging.getLogger(__name__)

_USE_SQLITE = os.environ.get("USE_SQLITE", "false").lower() in {"1", "true", "yes"}
_SUPABASE_DATABASE_URL = os.environ.get("SUPABASE_DATABASE_URL", "").strip()


if _USE_SQLITE or not _SUPABASE_DATABASE_URL:
    from db.sqlite_connection import (  # noqa: F401
        close_db_pool,
        get_pool,
        init_db_pool,
        init_schema,
    )

    logger.info("supabase_adapter: using SQLite fallback")
else:
    import asyncpg

    _pool = None

    async def init_db_pool():
        global _pool
        if _pool is None:
            dsn = _SUPABASE_DATABASE_URL.replace("postgres://", "postgresql://", 1)
            _pool = await asyncpg.create_pool(dsn, min_size=1, max_size=10)
        return _pool

    async def close_db_pool():
        global _pool
        if _pool is not None:
            await _pool.close()
            _pool = None

    def get_pool():
        if _pool is None:
            raise RuntimeError("DB pool not initialized.")
        return _pool

    async def init_schema():
        logger.info("Supabase adapter: schema managed via SQL migrations")

    logger.info("supabase_adapter: using Supabase Postgres")
