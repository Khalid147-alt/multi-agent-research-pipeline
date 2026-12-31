"""LLM factories with a provider switch.

Provider is selected via the `LLM_PROVIDER` env var (default: "groq").
Groq is the default because its free tier comfortably handles a full
4-agent run, whereas the Gemini free tier caps at 20 requests/day per
model — which a single research run can exhaust on its own.

The legacy facades (`get_gemini_llm`, `get_researcher_llm`) are preserved
so existing agent imports keep working without edits; they now dispatch
to whichever provider is configured.
"""
from functools import lru_cache

from crewai import LLM

from config import get_settings


@lru_cache(maxsize=1)
def _groq_llm(temperature: float) -> LLM:
    s = get_settings()
    return LLM(
        model=f"groq/{s.groq_model}",
        api_key=s.groq_api_key,
        temperature=temperature,
    )


@lru_cache(maxsize=1)
def _gemini_llm(temperature: float) -> LLM:
    s = get_settings()
    return LLM(
        model=f"gemini/{s.gemini_model}",
        api_key=s.gemini_api_key,
        temperature=temperature,
    )


def _build_llm(temperature: float) -> LLM:
    """Dispatch to the configured provider. Falls back to Gemini if Groq
    is selected but no Groq key is present (keeps local dev resilient)."""
    s = get_settings()
    provider = (s.llm_provider or "groq").lower()

    if provider == "groq":
        if not s.groq_api_key and s.gemini_api_key:
            # Configured for Groq but no key — degrade gracefully rather than crash.
            return _gemini_llm(temperature)
        try:
            return _groq_llm(temperature)
        except Exception:
            # crewai has no native Groq provider without LiteLLM; fall back to
            # Gemini when a Gemini key is available.
            if s.gemini_api_key:
                return _gemini_llm(temperature)
            raise

    if provider == "gemini":
        return _gemini_llm(temperature)

    raise ValueError(
        f"Unknown LLM_PROVIDER={provider!r}. Expected 'groq' or 'gemini'."
    )


# --- Public facades ----------------------------------------------------------
# Names are kept for backward compatibility with existing agent imports.

def get_gemini_llm() -> LLM:
    """Analyst, Fact Checker, Writer — deep reasoning. Temperature 0.3.

    Despite the legacy name, this returns whichever provider is configured.
    """
    return _build_llm(temperature=0.3)


def get_researcher_llm() -> LLM:
    """Researcher — wants tighter outputs to stay factual. Temperature 0.1."""
    return _build_llm(temperature=0.1)
