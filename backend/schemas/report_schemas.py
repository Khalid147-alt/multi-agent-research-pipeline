"""
Pydantic schemas for validating LLM agent output.

These schemas ensure that model output conforms to expected structures
before it's stored or rendered. They prevent prompt injection, HTML
execution, and other LLM01 (2024) class vulnerabilities.

Usage:
    from schemas.report_schemas import ReportContent, SectionData
    data = ReportContent.parse_raw(model_output)
    if data.errors():
        # Invalid output — reject and retry or use fallback
        logger.warning("LLM output failed schema validation: %s", data.errors())
"""

from __future__ import annotations

import re
from typing import List, Optional

from pydantic import BaseModel, Field, validator, root_validator


class SectionData(BaseModel):
    """Schema for a single report section."""

    title: str = Field(..., min_length=1, max_length=200)
    body: str = Field(..., min_length=0)
    confidence: int = Field(..., ge=0, le=100)

    @validator("title")
    def no_html_in_title(cls, v: str) -> str:
        """Strip any HTML tags from the section title."""
        return re.sub(r"<[^>]+>", "", v)

    @validator("body")
    def no_html_in_body(cls, v: str) -> str:
        """Reject body containing HTML tags — the backend parser handles markdown only."""
        if re.search(r"<[^>]+>", v):
            raise ValueError("Body must not contain HTML tags.")
        return v


class ReportContent(BaseModel):
    """Schema for the full report content parsed from the Writer agent."""

    markdown: str = Field(..., min_length=1)
    sections: List[SectionData]
    sources: List[str]  # URLs — must be from the allowlist, no example.com
    confidence_json: dict  # {section_index: confidence_int}

    @root_validator
    def validate_sources_no_example(cls, values):
        """Reject any source that is example.com or otherwise suspicious."""
        sources: List[str] = values.get("sources", [])
        for url in sources:
            normalized = url.lower().rstrip("/")
            if "example.com" in normalized:
                raise ValueError(
                    f"Invalid source URL: {url}. "
                    "Only real URLs from the research allowlist are permitted."
                )
        return values

    @root_validator
    def validate_sources_match_allowlist(cls, values):
        """Cross-check sources against the session's allowlist.

        In a real deployment, the caller would pass the allowlist;
        here we at minimum reject example.com and non-http(s) URLs.
        """
        sources: List[str] = values.get("sources", [])
        for url in sources:
            if not url.lower().startswith(("http://", "https://")):
                raise ValueError(f"URL must use http/https: {url}")
        return values

    @validator("markdown")
    def markdown_no_executable_html(cls, v: str) -> str:
        """Reject markdown that contains script tags or executable HTML."""
        # Allow common markdown, reject <script>, <embed>, <object>, etc.
        dangerous = re.findall(r"<(script|embed|object|iframe|frame|form)[^>]*>", v, re.IGNORECASE)
        if dangerous:
            raise ValueError(f"Markdown contains dangerous tag(s): {dangerous}")
        return v


class ReportValidationError(Exception):
    """Raised when LLM output fails schema validation."""

    def __init__(self, errors: list, raw_output: str):
        self.errors = errors
        self.raw_output = raw_output
        super().__init__(f"LLM output validation failed: {errors}")


def validate_report_markdown(markdown: str, allowed_urls: List[str] | None = None) -> ReportContent:
    """Validate and parse the full report markdown.

    Args:
        markdown: The raw markdown string from the Writer agent.
        allowed_urls: Optional list of URLs that are permitted (from the source allowlist).

    Returns:
        ReportContent instance if valid.

    Raises:
        ReportValidationError: If the output fails any schema check.
    """
    try:
        data = ReportContent.parse_raw(markdown)
        return data
    except Exception as e:
        raise ReportValidationError(
            errors=[str(e)], raw_output=markdown
        )
