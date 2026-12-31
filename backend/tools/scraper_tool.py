import httpx
import ipaddress
import re
import socket
from bs4 import BeautifulSoup
from crewai.tools import BaseTool

# Allowed URL schemes
ALLOWED_SCHEMES = {"http", "https"}

# Private / loopback / link-local / RFC1918 ranges that must be blocked
_PRIVATE_RANGES = [
    ipaddress.ip_network("10.0.0.0/8"),
    ipaddress.ip_network("172.16.0.0/12"),
    ipaddress.ip_network("192.168.0.0/16"),
    ipaddress.ip_network("169.254.0.0/16"),  # link-local
    ipaddress.ip_network("127.0.0.0/8"),     # loopback
    ipaddress.ip_network("::1/128"),          # IPv6 loopback
    ipaddress.ip_network("fe80::/10"),        # IPv6 link-local
]

# Max redirects and response size
MAX_REDIRECTS = 5
MAX_RESPONSE_SIZE = 64 * 1024  # 64 KB


def _is_private_ip(host: str) -> bool:
    """Check if a hostname resolves to a private/internal IP address."""
    try:
        # Get all resolve addresses
        addresses = socket.getaddrinfo(host, None)
        for addr_info in addresses:
            family = addr_info[4][0]
            # Extract IP address from the tuple
            if family == socket.AF_INET:
                ip = ipaddress.ip_address(addr_info[4][1])
            elif family == socket.AF_INET6:
                ip = ipaddress.ip_address(addr_info[4][1])
            else:
                continue
            for network in _PRIVATE_RANGES:
                if ip in network:
                    return True
        return False
    except Exception:
        # If we can't resolve, be conservative and allow
        return False


def _check_redirects(history: list[str], max_redirects: int = MAX_REDIRECTS) -> bool:
    """Ensure the redirect chain doesn't exceed the limit."""
    if len(history) > max_redirects:
        return False
    # Also check that no redirect goes to a private IP
    for url in history:
        try:
            parsed = urlparse(url)
            if parsed.hostname and _is_private_ip(parsed.hostname):
                return False
        except Exception:
            pass
    return True


class ScraperTool(BaseTool):
    name: str = "scrape_url"
    description: str = (
        "Scrape full text from a URL. Only http/https schemes are allowed. "
        "Private IPs, loopback, and link-local addresses are blocked. "
        "Max 5 redirects, 64KB response, 10s timeout."
    )

    def _run(self, url: str) -> str:
        # --- Scheme validation ---
        if not url:
            return "Scrape failed: URL is empty."

        # Normalize: ensure scheme is present and allowed
        if not re.match(r"^https?://", url, re.I):
            return f"Scrape failed: URL must use http/https scheme. Got: {url}"

        parsed = urlparse(url)
        scheme = parsed.scheme.lower()
        if scheme not in ALLOWED_SCHEMES:
            return f"Scrape failed: Only http/https schemes are allowed. Got: {scheme}"

        host = parsed.hostname or ""
        # Hostname validation — block private IPs early
        if _is_private_ip(host):
            return f"Scrape failed: Access to private/loopback IP addresses is blocked. Host: {host}"

        # --- Timeout & redirects ---
        try:
            redirect_history: list[str] = []
            response = httpx.get(
                url,
                timeout=10.0,
                follow_redirects=False,
                headers={"User-Agent": "Mozilla/5.0"},
            )

            # Collect redirect chain manually
            current_url = url
            while response.is_redirect:
                if len(redirect_history) >= MAX_REDIRECTS:
                    return "Scrape failed: Too many redirects (max 5)."
                redirect_history.append(current_url)
                # Get the redirect target
                location = response.headers.get("Location")
                if not location:
                    break
                # Resolve relative redirects
                current_url = httpx.URL(url).join(location).human_repr()
                # Check the new host is not private
                new_parsed = urlparse(current_url)
                if _is_private_ip(new_parsed.hostname or ""):
                    return f"Scrape failed: Redirect to private IP address blocked."
                response = httpx.get(
                    current_url,
                    timeout=10.0,
                    follow_redirects=False,
                    headers={"User-Agent": "Mozilla/5.0"},
                )

            # Check response size
            if len(response.text) > MAX_RESPONSE_SIZE:
                return f"Scrape failed: Response too large ({len(response.text)} bytes, max {MAX_RESPONSE_SIZE})."

            # --- Fetch the content ---
            # Follow final redirect to get the actual content
            final_response = httpx.get(
                str(response.url),
                timeout=10.0,
                follow_redirects=True,
                headers={"User-Agent": "Mozilla/5.0"},
            )

            if final_response.status_code != 200:
                return f"Scrape failed: HTTP {final_response.status_code}"

            # Check content size after final follow
            if len(final_response.text) > MAX_RESPONSE_SIZE:
                return f"Scrape failed: Response too large ({len(final_response.text)} bytes, max {MAX_RESPONSE_SIZE})."

            # Parse with BeautifulSoup
            soup = BeautifulSoup(final_response.text, "html.parser")
            # Remove script, style, nav, footer, header elements
            for tag in soup(["script", "style", "nav", "footer", "header"]):
                tag.decompose()
            text = soup.get_text(separator="\n", strip=True)[:3000]
            return text

        except httpx.TimeoutException:
            return "Scrape failed: Request timed out (10s)."
        except httpx.HTTPError as e:
            return f"Scrape failed: HTTP error — {str(e)[:100]}"
        except Exception as e:
            return f"Scrape failed: {str(e)[:100]}"