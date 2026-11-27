"""Website collector — uses Playwright to scrape competitor websites."""

from playwright.async_api import async_playwright

from app.collectors.base import BaseCollector, CollectedItem, CollectorResult
from app.schemas.competitor import normalize_domain

# JS executed in the page to extract readable text
EXTRACT_TEXT_JS = """() => {
    // Remove scripts, styles, nav, footer
    const remove = document.querySelectorAll(
        'script, style, nav, footer, header, .cookie-banner, .popup'
    );
    remove.forEach(el => el.remove());

    // Get text from body
    return document.body ? document.body.innerText.trim() : '';
}"""


class WebsiteCollector(BaseCollector):
    """Scrapes competitor websites for pricing, changelog, and blog content.

    Uses Playwright (async) for JavaScript-rendered pages.
    Target pages: /, /pricing, /changelog, /blog
    """

    source_name = "website"

    # Pages to scrape relative to the competitor's domain
    TARGET_PATHS = [
        ("/", "Homepage"),
        ("/pricing", "Pricing"),
        ("/changelog", "Changelog"),
        ("/blog", "Blog"),
    ]

    def __init__(self) -> None:
        self._playwright = None
        self._browser = None

    async def setup(self) -> None:
        """Launch headless Chromium browser."""
        self._playwright = await async_playwright().start()
        self._browser = await self._playwright.chromium.launch(headless=True)
        self._log("Browser launched")

    async def teardown(self) -> None:
        """Close browser and Playwright."""
        if self._browser:
            await self._browser.close()
            self._browser = None
        if self._playwright:
            await self._playwright.stop()
            self._playwright = None
        self._log("Browser closed")

    async def collect(self, competitor) -> CollectorResult:
        """Scrape target pages from the competitor's website."""
        result = CollectorResult()

        domain = normalize_domain(competitor.domain)
        if not domain:
            self._log("Skipping — no domain configured", competitor=competitor.name)
            return result

        if not self._browser:
            await self.setup()

        context = await self._browser.new_context(
            user_agent=(
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
                "(KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36"
            )
        )
        try:
            for path, page_name in self.TARGET_PATHS:
                url = f"https://{domain}{path}"
                try:
                    item = await self._scrape_page(context, url, competitor.name, page_name)
                    if item:
                        result.items.append(item)
                except Exception as e:
                    error_msg = f"Failed to scrape {url}: {e}"
                    result.errors.append(error_msg)
                    self._log_error(error_msg, competitor=competitor.name)
        finally:
            await context.close()

        return result

    async def _scrape_page(
        self, context, url: str, competitor_name: str, page_name: str
    ) -> CollectedItem | None:
        """Open a single page and extract its text. Always closes the page."""
        page = await context.new_page()
        try:
            response = await page.goto(url, wait_until="domcontentloaded", timeout=15000)

            if not response or not response.ok:
                status = response.status if response else "no response"
                self._log(
                    "Page not accessible",
                    competitor=competitor_name,
                    page=page_name,
                    status=status,
                )
                return None

            title = await page.title()
            content = await page.evaluate(EXTRACT_TEXT_JS)

            # Truncate very large pages to ~10K chars
            if len(content) > 10000:
                content = content[:10000] + "\n\n[... truncated ...]"

            if not content:
                self._log("Empty content", competitor=competitor_name, page=page_name)
                return None

            self._log(
                "Page scraped",
                competitor=competitor_name,
                page=page_name,
                chars=len(content),
            )
            return CollectedItem(
                source=self.source_name,
                source_url=url,
                title=f"{competitor_name} — {page_name}: {title}",
                content=content,
            )
        finally:
            await page.close()
