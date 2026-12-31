import re
from datetime import datetime, timedelta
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
        cutoff = datetime.now() - timedelta(days=547)

        results = client.search(
            query=query,
            max_results=settings.max_search_results,
            include_raw_content=True,
        )

        # Recency filter: keep results that mention 2024 or 2025
        recent_results = []
        other_results = []
        for r in results.get("results", []):
            content = r.get("content", "") or ""
            title = r.get("title", "") or ""
            if re.search(r"20[2-5]\d", content + title):
                recent_results.append(r)
            else:
                other_results.append(r)

        all_results = recent_results + other_results

        # If too few recent results, supplement with a wider search
        if len(recent_results) < 3:
            wider_query = query + " 2024"
            wider_results = client.search(
                query=wider_query,
                max_results=settings.max_search_results,
                include_raw_content=True,
            )
            for r in wider_results.get("results", []):
                content = r.get("content", "") or ""
                title = r.get("title", "") or ""
                if re.search(r"20[2-5]\d", content + title):
                    recent_results.append(r)
                else:
                    other_results.append(r)
            all_results = recent_results + other_results

        output = []
        for r in all_results[: settings.max_search_results]:
            output.append(
                f"SOURCE: {r['url']}\nTITLE: {r['title']}\n"
                f"CONTENT: {r.get('content', '')[:800]}\n"
            )

        recency_note = ""
        all_original = results.get("results", [])
        if len(recent_results) < len([r for r in all_original if r.get("content") or r.get("title")]):
            recency_note = (
                "\nNote:部分源较老（非2024/2025），建议在提示词中注明需近年来源。"
            )

        return "\n---\n".join(output) + recency_note
