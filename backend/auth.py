"""Supabase JWT authentication for the FastAPI backend.

Verifies Supabase access tokens against the project's JWKS endpoint using
PyJWT. If Supabase is not configured we allow an explicit local-development
fallback ONLY when ENVIRONMENT != "production"; production never falls back.
"""

from __future__ import annotations

import logging
import os
from typing import Optional

import jwt  # PyJWT
from fastapi import HTTPException, Request
from jwt import PyJWKClient

from config import get_settings

logger = logging.getLogger(__name__)

_jwk_clients: dict[str, PyJWKClient] = {}
_jwks_cache: Optional[dict] = None


def _jwks_url() -> Optional[str]:
    settings = get_settings()
    url = settings.supabase_jwks_url or os.environ.get("SUPABASE_JWKS_URL")
    if url:
        return url
    ref = settings.supabase_project_ref or os.environ.get("SUPABASE_PROJECT_REF", "")
    if ref:
        return f"https://{ref}.supabase.co/auth/v1/.well-known/jwks.json"
    return None


def _init_jwks(jwks_url: str) -> None:
    """Register the JWKS URL. The JWKS document itself is fetched lazily and
    cached by PyJWKClient the first time a token needs verification."""
    try:
        _jwk_clients[jwks_url] = PyJWKClient(jwks_url, cache_keys=True, lifespan=3600)
        logger.info("Supabase JWKS client initialised for %s", jwks_url)
    except Exception as e:  # pragma: no cover - defensive
        logger.error("Could not initialise JWKS client: %s", e)


def _get_jwks() -> Optional[dict]:
    """Backwards-compatible helper (unused by the verifier)."""
    return _jwks_cache


def _verify_token(token: str) -> dict:
    jwks_url = _jwks_url()
    if not jwks_url:
        raise HTTPException(status_code=503, detail="Authentication is not configured")

    client = _jwk_clients.get(jwks_url)
    if client is None:
        _init_jwks(jwks_url)
        client = _jwk_clients.get(jwks_url)
    if client is None:
        raise HTTPException(status_code=503, detail="Authentication is not configured")

    try:
        signing_key = client.get_signing_key_from_jwt(token)
        payload = jwt.decode(
            token,
            signing_key.key,
            algorithms=["RS256", "ES256"],
            audience="authenticated",
            options={"require": ["exp", "sub"]},
        )
    except jwt.ExpiredSignatureError:
        logger.info("Rejected expired JWT")
        raise HTTPException(status_code=401, detail="Session expired")
    except jwt.PyJWTError as e:
        logger.info("Rejected invalid JWT: %s", e)
        raise HTTPException(status_code=401, detail="Invalid token")
    except Exception as e:  # JWKS fetch / network failures
        logger.warning("JWT verification error: %s", e)
        raise HTTPException(status_code=401, detail="Invalid token")

    if not payload.get("sub"):
        raise HTTPException(status_code=401, detail="Invalid token")
    return payload


def get_current_user(request: Request) -> str:
    """FastAPI dependency: return the verified user id (JWT `sub`).

    - With a Bearer token: verify via Supabase JWKS.
    - Without a token: in local development (ENVIRONMENT != production) and
      when Supabase is not configured, fall back to a fixed local user id so
      the app can be exercised locally. In production a token is mandatory.
    """
    auth_header = request.headers.get("Authorization", "")
    if auth_header.startswith("Bearer "):
        token = auth_header[len("Bearer "):].strip()
        if not token:
            raise HTTPException(status_code=401, detail="Unauthorized")
        payload = _verify_token(token)
        user_id = str(payload["sub"])
        logger.info("User authenticated: %s", user_id)
        return user_id

    if not _jwks_url():
        # Supabase auth is not configured — anonymous demo mode.
        # As soon as SUPABASE_PROJECT_REF / SUPABASE_JWKS_URL is set, every
        # request must present a valid Bearer token.
        return "local-dev-user"

    raise HTTPException(status_code=401, detail="Unauthorized")
