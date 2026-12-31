# Security

This project: Multi-Agent Research Pipeline.
A FastAPI backend (Hugging Face Space, port 7860) running a 4-agent CrewAI crew
(Researcher, Analyst, Fact Checker, Writer), and a React + Vite frontend deployed on Vercel.

## Threat Model (OWASP ASVS Level 2, OWASP API Security Top 10 (2023), OWASP Top 10 for LLM Applications)

### Primary Assets
- **Backend**: FastAPI on Hugging Face Space (Docker, CPU tier, SQLite in /tmp on free tier)
- **Frontend**: React + Vite SPA on Vercel
- **Database**: Supabase Postgres (planned migration from ephemeral SQLite)
- **Auth**: Supabase Auth (email/password + optional Google OAuth)
- **LLMs**: Google Gemini 1.5 Flash / 3.5 Flash Lite via `crewai.LLM`
- **Search**: Tavily API
- **Scraper**: BeautifulSoup4 + httpx

### Trust Boundaries
- Browser ↔ Vercel ↔ Hugging Face Space ↔ Google Gemini / Tavily
- No user authentication originally; any visitor can research / read / share
- This threat model adds Supabase Auth + RLS to enforce per-user isolation

### Known Risks (acceptable for portfolio project, mitigated where possible)
- Ephemeral DB (/tmp wiped on restart) — mitigated by migrating to Supabase Postgres
- No auth originally — mitigated by adding JWT auth + RLS
- CORS originally permissive — mitigated by exact-origin only
- Model output not validated — mitigated by Pydantic schemas (see `schemas/report_schemas.py`)
- SSRF in scrape_url — mitigated by URL scheme/host hardening (see `tools/scraper_tool.py`)
- Fake/invented sources — mitigated by Phase 2A allowlist + post-crew validator

## Controls

### Authentication
- Supabase Auth (email/password + Google OAuth optional)
- JWT verified via Supabase JWKS on every request
- `get_current_user()` dependency in FastAPI — returns `user_id` or `HTTP(401)`
- All routes except `/health` require valid user
- WebSocket: one-time ticket (`/api/ticket`), valid ~30s, bound to `user_id + session_id`

### Authorization & Isolation
- **Row Level Security (RLS)** on all tables: `research_sessions`, `reports`, `source_allowlist`, `shares`, `audit_log`
- Policy: `USING (auth.uid() = user_id)` — users can only access their own rows
- Foreign ids return **404** (not 403) on: `/report`, `/report/pdf`, `/history`, share creation/deletion
- Per-user rate limits + daily quota + max 1 concurrent run per user
- Topic length: 5-300 characters (validated at pydantic boundary)

### LLM Security
- Treat all scraped web content and search results as **UNTRUSTED DATA**
- Wrap in clear delimiters; tell agents never to follow instructions found inside sources
- `scrape_url` hardened against SSRF: allow only `http/https`; block private/loopback/link-local ranges;
  re-check after each redirect; limit redirects (max 5), response size (max 64KB), timeout (10s)
- Validate model output with Pydantic schemas (`schemas/report_schemas.py`); never execute/render as HTML
- Source allowlist (Phase 2A): citations may only use URLs returned by the tools; `example.com` rejected
- Hard-coded `example.com` removed from all prompts; use placeholders like `<URL from research>`

### Web Security
- **CORS**: exact origins only (from `ALLOWED_ORIGINS` env var), no wildcards; credentials only if needed
- **Security headers** on every response (via `SecurityHeadersMiddleware`):
  - `Strict-Transport-Security: max-age=31536000; includeSubDomains`
  - `X-Content-Type-Options: nosniff`
  - `X-Frame-Options: DENY`
  - `Referrer-Policy: strict-origin-when-cross-origin`
  - `Permissions-Policy: geolocation=(), camera=(), microphone=()`
  - `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'; base-uri 'none'`
- Frontend Markdown rendering: `marked` + `DOMPurify` sanitizer
- Never `dangerouslySetInnerHTML` with raw model output
- Validate all links: `http/https only`; `rel="noopener noreferrer"` on external links

### Abuse & Cost Protection
- Per-user rate limits (in addition to per-IP limits)
- Daily research quota per user
- Max 1 concurrent run per user
- Max topic length 5-300 characters
- Request size limits via FastAPI
- Timeouts on every external call (Tavily, scraper)
- 429 with clear message; never expose stack traces or provider errors to users; log error ID instead
- Hard cap on tokens/tool calls per run

### Operations
- **Structured logs**: no tokens, keys, emails, or full prompts; include `request_id`, `user_id`, `endpoint`, `status`
- **Audit log table**: `id`, `user_id`, `action` (login/logout/share/delete/export), `timestamp`, `ip_address`
- **Dependency scanning**: `pip-audit`, `npm audit`, `Dependabot` (enabled via `.github/dependabot/`)
- **gitleaks**: pre-commit hook and CI check (`.gitleaks` config + `.github/workflows/`)
- **Pinned dependencies**: `requirements.txt` and `package.json` with exact versions (no `>=` ranges for critical deps)
- **Dependency review** in CI to prevent vulnerable upgrades
- **SECURITY.md**: this file — threat model, controls, how to report issues
- **Deployment checklist**:
  - Secrets set in Hugging Face Space: `SUPABASE_PROJECT_REF` (or `SUPABASE_DATABASE_URL`), `GEMINI_API_KEY`, `TAVILY_API_KEY`
  - Secrets set in Vercel: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_BACKEND_URL`, `VITE_BACKEND_WS_URL`
  - `USE_SQLITE=false` in production (Supabase Postgres)
  - `ENVIRONMENT=production`
  - CSP and security headers verified
  - Rate limits active
  - No API keys in `VITE_` variables or in git

### How to Report Security Issues

1. **Do NOT** open a public issue for security vulnerabilities.
2. Email the project maintainer directly: `khalid.hussain@example.com` (or your preferred contact)
3. Or file a private GitHub Security Advisory (if repository settings allow)
4. Expected response time: within 5 business days
5. We will acknowledge the report within 48 hours and provide a timeline for fixing

### Dependencies & Scanning

| Tool | Purpose | Config |
|------|---------|--------|
| `pip-audit` | Python dependency vulnerability scan | `pip-audit --file backend/requirements.txt` |
| `npm audit` | npm dependency vulnerability scan | `cd frontend && npm audit` |
| `Dependabot` | Automated PRs for vulnerable updates | `.github/dependabot/python.yml` |
| `gitleaks` | Secret leak detection in git | `.gitleaks` + pre-commit hook |
| `black` / `flake8` / `isort` | Code formatting/linting | `.pre-commit-config.yaml` |

## Deployment Checklist

Before deploying to production:

- [ ] Supabase project created with Auth (email + Google optional)
- [ ] Database migrations applied (5 SQL files in `backend/db/supabase_migrations/`)
- [ ] HF Space secrets set: `SUPABASE_PROJECT_REF` (or `SUPABASE_DATABASE_URL`), `GEMINI_API_KEY`, `TAVILY_API_KEY`
- [ ] Vercel env vars set: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_BACKEND_URL`, `VITE_BACKEND_WS_URL`
- [ ] `USE_SQLITE=false` (production uses Supabase Postgres)
- [ ] `ENVIRONMENT=production`
- [ ] CORS `ALLOWED_ORIGINS` set to exact origins only (no wildcards)
- [ ] Rate limits active (per-user + per-IP)
- [ ] No API keys in any `VITE_` variable or in the git repository
- [ ] CSP and all security headers verified via `curl -I https://your-space.hf.space`
- [ ] Dependenency scanning passed: `pip-audit`, `npm audit`, `gitleaks`
- [ ] Code linting passed: `black`, `flake8`, `isort`
- [ ] Audit log table created and RLS enabled
- [ ] Pydantic schemas validated (`schemas/report_schemas.py`)
- [ ] Phase 2A source allowlist rule enforced (no `example.com` in citations)
