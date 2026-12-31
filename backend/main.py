import asyncio
import logging
import os
import sys
from contextlib import asynccontextmanager

# Disable CrewAI tracing by default: it otherwise prints an interactive
# first-run consent prompt that blocks API workers for up to 20 seconds.
os.environ.setdefault("CREWAI_TRACING_ENABLED", "false")

for _stream in (sys.stdout, sys.stderr):
    try:
        _stream.reconfigure(encoding="utf-8", errors="replace")
    except (AttributeError, ValueError):
        pass

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware

import os as _os


def _flag(name: str) -> bool:
    return _os.environ.get(name, "false").lower() in {"1", "true", "yes"}


from slowapi.errors import RateLimitExceeded
from slowapi.middleware import SlowAPIMiddleware
from starlette.middleware.base import BaseHTTPMiddleware
from fastapi.responses import JSONResponse

from rate_limit import limiter

from api.health import router as health_router
from api.research import router as research_router
from api.websocket import router as ws_router
from auth import _init_jwks
from config import get_settings
from db.adapter import USE_SQLITE, close_db_pool, init_db_pool, init_schema

logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s | %(message)s")
logger = logging.getLogger("main")


_DEFAULT_ORIGINS = (
    "https://research-pipeline-eta.vercel.app,"
    "http://localhost:5173,"
    "http://127.0.0.1:5173"
)


def _allowed_origins() -> list[str]:
    raw = (
        get_settings().allowed_origins
        or os.environ.get("ALLOWED_ORIGINS", _DEFAULT_ORIGINS)
    )
    return [o.strip() for o in raw.split(",") if o.strip()]


_PLACEHOLDER_SUBSTRINGS = ("your_", "changeme", "placeholder", "xxxx")


def _looks_like_placeholder(value: str) -> bool:
    v = (value or "").lower()
    return (not v) or any(s in v for s in _PLACEHOLDER_SUBSTRINGS)


async def _gemini_health_check() -> bool:
    """Validate that a Gemini key is present and usable.

    A live network call is only made when STARTUP_LLM_CHECK=true so local
    startup is fast and doesn't burn quota. Otherwise we only verify the key
    is not empty / a placeholder.
    """
    s = get_settings()
    if _looks_like_placeholder(s.gemini_api_key):
        return False
    if not _flag("STARTUP_LLM_CHECK"):
        return True
    try:
        from crewai import LLM

        llm = LLM(
            model=f"gemini/{s.gemini_model}",
            api_key=s.gemini_api_key,
            temperature=0,
        )
        result = await asyncio.to_thread(llm.call, "Reply with the word OK.")
        return bool(result)
    except Exception as e:  # noqa: BLE001
        logger.warning("Gemini health check call failed: %s", e)
        return False


# ---- security-headers middleware -------------------------------------------

class SecurityHeadersMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next):
        response = await call_next(request)
        response.headers.setdefault(
            "Strict-Transport-Security", "max-age=31536000; includeSubDomains"
        )
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "DENY")
        response.headers.setdefault(
            "Referrer-Policy", "strict-origin-when-cross-origin"
        )
        response.headers.setdefault(
            "Permissions-Policy", "geolocation=(), camera=(), microphone=()"
        )
        response.headers.setdefault(
            "Content-Security-Policy",
            "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
        )
        return response


@asynccontextmanager
async def lifespan(app: FastAPI):
    settings = get_settings()
    logger.info(f"Starting (env={settings.environment}, use_sqlite={USE_SQLITE})")

    if settings.environment == "production":
        if _looks_like_placeholder(settings.gemini_api_key):
            raise RuntimeError(
                "GEMINI_API_KEY looks like a placeholder — refusing to start."
            )
        if _looks_like_placeholder(settings.tavily_api_key):
            raise RuntimeError(
                "TAVILY_API_KEY looks like a placeholder — refusing to start."
            )

    # --- Initialize Supabase JWT verification ---
    jwks_url = settings.supabase_jwks_url
    if not jwks_url and settings.supabase_project_ref:
        jwks_url = (
            f"https://{settings.supabase_project_ref}.supabase.co"
            "/auth/v1/.well-known/jwks.json"
        )
    if jwks_url:
        _init_jwks(jwks_url)
        logger.info("Supabase JWKS client initialized")
    else:
        demo = (
            settings.environment.lower() != "production"
            or settings.allow_demo_mode
        )
        if demo:
            logger.warning(
                "Supabase is not configured (no SUPABASE_PROJECT_REF / SUPABASE_JWKS_URL). "
                "Running in demo mode under 'local-dev-user'; accounts are disabled."
            )
        else:
            logger.error(
                "Supabase is not configured and ALLOW_DEMO_MODE is not enabled. "
                "Authenticated requests will be rejected with 401."
            )

    gemini_ok = await _gemini_health_check()
    if not gemini_ok:
        logger.error(
            "Gemini API health check failed — the GEMINI_API_KEY may be invalid or the "
            "GEMINI_MODEL may not be accessible. The app will start but research runs may fail."
        )
    else:
        logger.info("Gemini API health check passed")

    await init_db_pool()
    logger.info("DB pool ready")

    await init_schema()
    logger.info("DB schema ready (%s)", "sqlite" if USE_SQLITE else "postgres")

    app.state.recent_sessions = {}
    yield
    await close_db_pool()


# ---- app ------------------------------------------------------------------

app = FastAPI(title="Research Pipeline", lifespan=lifespan)
app.state.limiter = limiter
app.add_middleware(SlowAPIMiddleware)
app.add_middleware(SecurityHeadersMiddleware)

_resolved_origins = _allowed_origins()
logger.info(f"CORS allow_origins resolved to: {_resolved_origins}")

app.add_middleware(
    CORSMiddleware,
    allow_origins=_resolved_origins,
    allow_origin_regex=None,
    allow_credentials=True,
    allow_methods=["GET", "POST", "DELETE", "OPTIONS"],
    allow_headers=["*"],
    max_age=600,
)


@app.exception_handler(RateLimitExceeded)
async def _custom_rate_limit(request: Request, exc: RateLimitExceeded):
    return JSONResponse(
        status_code=429,
        content={
            "detail": "Too many requests. Please slow down.",
            "limit": str(exc.detail),
        },
    )


app.include_router(health_router)  # /health — no auth

# All other routes require authentication (see Depends(get_current_user))
app.include_router(research_router)  # /research, /report, /pdf, /history
app.include_router(ws_router)  # /api/ticket, /ws/progress
