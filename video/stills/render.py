"""Render the review stills (1920x1080 PNGs) into video/assets/review/.

Usage (from the repo root):  uv run --with playwright python video/stills/render.py
"""
import asyncio
from pathlib import Path

from playwright.async_api import async_playwright

HERE = Path(__file__).resolve().parent
OUT = HERE.parent / "assets" / "review"
SLIDES = ["verdict-before", "finding-rc1", "eisenhower-plan", "code-before-after", "injection", "rereview-delta", "proof-of-run"]


async def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    async with async_playwright() as p:
        browser = await p.chromium.launch(channel="chrome")
        page = await browser.new_page(viewport={"width": 1920, "height": 1080}, device_scale_factor=1)
        await page.goto((HERE / "review-stills.html").as_uri(), wait_until="networkidle")
        await page.evaluate("document.fonts.ready")
        for i, slide in enumerate(SLIDES, 1):
            el = page.locator(f"#{slide}")
            await el.screenshot(path=str(OUT / f"{i:02d}-{slide}.png"))
            print("wrote", OUT / f"{i:02d}-{slide}.png")
        await browser.close()


asyncio.run(main())
