"""Web scraping tool with SSRF protection.

Only http/https URLs are fetched. Hostnames are resolved and private /
loopback / link-local / reserved IP ranges are blocked. Redirects are
followed manually (max 5) with a re-validation of every hop. Response size
is capped at 64KB and every request has a 10 second timeout.
"""

import ipaddress
import socket
from urllib.parse import urlparse

import httpx
from bs4 import BeautifulSoup
from crewai.tools import BaseTool

ALLOWED_SCHEMES = {"http", "https"}
MAX_REDIRECTS = 5
MAX_RESPONSE_SIZE = 64 * 1024  # 64 KB
TIMEOUT = 10.0
USER_AGENT = "Mozilla/5.0 (compatible; ResearchPipelineBot/1.0)"


def _is_private_ip(host: str) -> bool:
    """Return True if host is (or resolves to) a non-public IP address.

    Fails closed: a hostname that cannot be resolved is treated as unsafe.
    """
    if not host:
        return True

    # Literal IP address
    try:
        ip = ipaddress.ip_address(host)
        return not ip.is_global
    except ValueError:
        pass

    try:
        infos = socket.getaddrinfo(host, None)
    except (socket.gaierror, UnicodeError, OSError):
        return True

    if not infos:
        return True

    for info in infos:
        addr = info[4][0]
        try:
            ip = ipaddress.ip_address(addr)
        except ValueError:
            return True
        if not ip.is_global:
            return True
    return False


def _validate_url(url: str) -> tuple[bool, str]:
    try:
        parsed = urlparse(url)
    except ValueError:
        return False, "malformed URL"
    if parsed.scheme.lower() not in ALLOWED_SCHEMES:
        return False, "only http/https URLs are allowed"
    host = parsed.hostname or ""
    if not host:
        return False, "URL has no hostname"
    if _is_private_ip(host):
        return False, "access to private/internal addresses is blocked"
    return True, ""


class ScraperTool(BaseTool):
    name: str = "scrape_url"
    description: str = (
        "Scrape readable text from a public URL. Only http/https. Private IPs, "
        "loopback and link-local addresses are blocked. Max 5 redirects, 64KB "
        "response, 10s timeout."
    )

    def _run(self, url: str) -> str:
        if not url or not isinstance(url, str):
            return "Scrape failed: URL is empty."

        url = url.strip()
        ok, err = _validate_url(url)
        if not ok:
            return f"Scrape failed: {err}"

        try:
            with httpx.Client(
                timeout=TIMEOUT,
                follow_redirects=False,
                headers={"User-Agent": USER_AGENT},
            ) as client:
                current = url
                response = None
                for _ in range(MAX_REDIRECTS + 1):
                    response = client.get(current)
                    if response.is_redirect:
                        location = response.headers.get("Location")
                        if not location:
                            return "Scrape failed: redirect without Location header."
                        current = str(response.url.join(location))
                        ok, err = _validate_url(current)
                        if not ok:
                            return f"Scrape failed: unsafe redirect blocked ({err})."
                        continue
                    break
                else:
                    return "Scrape failed: too many redirects (max 5)."

                if response.status_code != 200:
                    return f"Scrape failed: HTTP {response.status_code}"

                raw = response.content
                if len(raw) > MAX_RESPONSE_SIZE:
                    return (
                        "Scrape failed: response too large "
                        f"({len(raw)} bytes, max {MAX_RESPONSE_SIZE})."
                    )

                soup = BeautifulSoup(raw, "html.parser")
                for tag in soup(["script", "style", "nav", "footer", "header", "noscript"]):
                    tag.decompose()
                text = soup.get_text(separator="\n", strip=True)
                return text[:3000]

        except httpx.TimeoutException:
            return "Scrape failed: request timed out (10s)."
        except httpx.HTTPError as e:
            return f"Scrape failed: HTTP error — {str(e)[:100]}"
        except Exception as e:  # noqa: BLE001
            return f"Scrape failed: {str(e)[:100]}"
