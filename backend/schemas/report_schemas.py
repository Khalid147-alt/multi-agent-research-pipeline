"""Pydantic schemas for validating LLM agent output.

Validates the Writer's markdown report before it is stored or rendered:
- structural checks (sections + sources present)
- no executable HTML / <script>
- sources must be real http(s) URLs, never example.com
- optional allowlist enforcement (URLs must have come from the research tool)
"""

from __future__ import annotations

import re
from typing import List, Optional

from pydantic import BaseModel, Field, field_validator

_DANGEROUS_TAG_RE = re.compile(
    r"<(script|embed|object|iframe|frame|form|style)\b[^>]*>", re.IGNORECASE
)
_ANY_TAG_RE = re.compile(r"<[^>]+>")


class SectionData(BaseModel):
    """Schema for a single report section."""

    title: str = Field(..., min_length=1, max_length=200)
    body: str = Field(default="")
    confidence: Optional[int] = Field(default=None, ge=0, le=100)

    @field_validator("title")
    @classmethod
    def clean_title(cls, v: str) -> str:
        return _ANY_TAG_RE.sub("", v).strip()

    @field_validator("body")
    @classmethod
    def no_executable_html(cls, v: str) -> str:
        if _DANGEROUS_TAG_RE.search(v):
            raise ValueError("Body must not contain executable HTML tags.")
        return v


class ReportContent(BaseModel):
    """Validated representation of the full report."""

    markdown: str = Field(..., min_length=1)
    sections: List[SectionData]
    sources: List[str]
    confidence_json: dict

    @field_validator("sources")
    @classmethod
    def validate_sources(cls, urls: List[str]) -> List[str]:
        out: List[str] = []
        for url in urls:
            u = (url or "").strip()
            if not u.lower().startswith(("http://", "https://")):
                raise ValueError(f"URL must use http/https: {url}")
            if "example.com" in u.lower():
                raise ValueError(
                    f"Invalid source URL: {url}. "
                    "Only real URLs from the research allowlist are permitted."
                )
            out.append(u)
        return out

    @field_validator("markdown")
    @classmethod
    def markdown_no_executable_html(cls, v: str) -> str:
        dangerous = _DANGEROUS_TAG_RE.findall(v)
        if dangerous:
            raise ValueError(f"Markdown contains dangerous tag(s): {dangerous}")
        return v


class ReportValidationError(Exception):
    """Raised when LLM output fails schema validation."""

    def __init__(self, errors: list, raw_output: str):
        self.errors = errors
        self.raw_output = raw_output
        super().__init__(f"LLM output validation failed: {errors}")


def validate_report_markdown(
    markdown: str, allowed_urls: Optional[List[str]] = None
) -> ReportContent:
    """Validate and parse the Writer's markdown report.

    Args:
        markdown: Raw markdown from the Writer agent.
        allowed_urls: Optional allowlist of URLs collected from research tools.
            When provided every source in the report must be in this list.

    Raises:
        ReportValidationError: if the output fails any schema check.
    """
    from api.report_parser import extract_sources, parse_sections

    try:
        markdown = markdown or ""
        parsed = parse_sections(markdown)
        sources = extract_sources(markdown)

        if not parsed:
            raise ValueError("Report has no '## Section' headings.")
        if not sources:
            raise ValueError("Report has no numbered '## Sources' list.")

        sections = [
            SectionData(title=s.title, body=s.body, confidence=s.confidence)
            for s in parsed
            if s.title.strip().lower() != "sources"
        ]
        if not sections:
            raise ValueError("Report has no content sections.")

        if allowed_urls is not None:
            allowed = {u.strip().rstrip("/") for u in allowed_urls}
            for url in sources:
                if url.strip().rstrip("/") not in allowed:
                    raise ValueError(f"Source URL not in allowlist: {url}")

        return ReportContent(
            markdown=markdown,
            sections=sections,
            sources=sources,
            confidence_json={
                str(i): section.confidence
                for i, section in enumerate(sections)
                if section.confidence is not None
            },
        )
    except ReportValidationError:
        raise
    except Exception as e:  # noqa: BLE001
        errors = list(e.errors()) if hasattr(e, "errors") and callable(getattr(e, "errors")) else [str(e)]
        raise ReportValidationError(errors=errors, raw_output=markdown)
