import re
from datetime import datetime
from crewai.tools import BaseTool
from tavily import TavilyClient

from config import get_settings


class TavilySearchTool(BaseTool):
    name: str = "tavily_search"
    description: str = (
        "Search the web for current information. Returns URLs, titles, content."
    )

    def _run(self, query: str) -> str:
        settings = get_settings()
        client = TavilyClient(api_key=settings.tavily_api_key)

        results = client.search(
            query=query,
            max_results=settings.max_search_results,
            include_raw_content=True,
        )

        items = results.get("results", []) or []
        year = datetime.now().year

        def _is_recent(r: dict) -> bool:
            blob = f"{r.get('title', '')} {r.get('content', '')}"
            return bool(re.search(rf"\b({year}|{year - 1})\b", blob))

        recent = [r for r in items if _is_recent(r)]
        older = [r for r in items if not _is_recent(r)]

        # If too few recent hits, run one supplementary search biased to the
        # current year and merge (dedupe by URL).
        if len(recent) < 3:
            try:
                wider = client.search(
                    query=f"{query} {year}",
                    max_results=settings.max_search_results,
                    include_raw_content=True,
                )
                seen = {r.get("url") for r in recent}
                for r in wider.get("results", []) or []:
                    if r.get("url") and r.get("url") not in seen:
                        seen.add(r.get("url"))
                        if _is_recent(r):
                            recent.append(r)
                        else:
                            older.append(r)
            except Exception:
                pass

        ordered = recent + older
        output = []
        for r in ordered[: settings.max_search_results]:
            output.append(
                f"SOURCE: {r.get('url', '')}\nTITLE: {r.get('title', '')}\n"
                f"CONTENT: {r.get('content', '')[:800]}\n"
            )
        return "\n---\n".join(output)
