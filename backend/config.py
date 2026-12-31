from pydantic_settings import BaseSettings
from functools import lru_cache


class Settings(BaseSettings):
    gemini_api_key: str = ""
    groq_api_key: str = ""
    tavily_api_key: str = ""
    database_url: str = "postgresql://admin:password@localhost:5432/research_pipeline"
    redis_url: str = "redis://localhost:6379"
    environment: str = "development"
    use_sqlite: bool = False
    max_search_results: int = 8
    gemini_model: str = "gemini-3.5-flash-lite"
    groq_model: str = "llama-3.3-70b-versatile"
    # Which provider the agent LLM factories should use. "groq" | "gemini".
    # Gemini is the default: crewai 1.14 has no native Groq provider and
    # LiteLLM conflicts with crewai's openai pin (see AGENTS.md).
    llm_provider: str = "gemini"
    # Auth (Supabase JWT verification). Leave unset for local dev/demo mode.
    supabase_project_ref: str = ""
    supabase_jwks_url: str = ""
    # Comma-separated exact CORS origins. Empty uses the built-in defaults.
    allowed_origins: str = ""
    # In production, anonymous access is rejected unless this is explicitly
    # enabled (used for the public demo before Supabase is configured).
    allow_demo_mode: bool = False

    class Config:
        env_file = ".env"
        extra = "ignore"


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()
