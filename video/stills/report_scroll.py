"""Render a review report (Markdown, as committed) and record a 1920x1080 scroll-through as MP4 B-roll.

The page is the report file rendered with GitHub's Markdown styles. Only the AWS account ID is masked in the
render; the file itself is not touched.

Usage (from the repo root):
  uv run --with playwright --with markdown-it-py python video/stills/report_scroll.py
  uv run --with playwright --with markdown-it-py python video/stills/report_scroll.py review/02-after/aws-well-architected-review-report.md video/assets/review/report-scroll-after.mp4
"""
import asyncio
import html
import math
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from markdown_it import MarkdownIt
from playwright.async_api import async_playwright

ROOT = Path(__file__).resolve().parents[2]
SRC = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("review/01-before/aws-well-architected-review-report.md")
OUT = Path(sys.argv[2]) if len(sys.argv) > 2 else Path("video/assets/review/report-scroll-before.mp4")
FPS = 30
ACCOUNT = "889081505556"

# (heading text prefix to stop at, seconds to travel there, seconds to hold). None = top of page.
STOPS = [
    (None, 0.0, 2.5),
    ("Pillar Scorecard", 1.3, 3.0),
    ("Full BP Ledger", 1.2, 0.8),
    ("Lens Findings", 4.0, 0.0),  # fast run through all 261 ledger rows
    ("RC-1:", 1.2, 2.5),
    ("Prioritize Improvements: Eisenhower Matrix", 1.4, 3.0),
]

PAGE = """<!doctype html><html><head><meta charset="utf-8">
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/github-markdown-css@5.5.1/github-markdown-light.css">
<link href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500&display=swap" rel="stylesheet">
<style>
  html, body {{ margin: 0; background: #ffffff; }}
  .bar {{ position: fixed; top: 0; left: 0; right: 0; height: 58px; z-index: 9; display: flex; align-items: center;
         justify-content: space-between; padding: 0 48px; background: #f6f8fa; border-bottom: 1px solid #d0d7de;
         font: 500 19px 'JetBrains Mono', ui-monospace, monospace; color: #1f2328; }}
  .bar span:last-child {{ color: #59636e; font-weight: 400; font-size: 17px; }}
  .markdown-body {{ box-sizing: border-box; max-width: 1480px; margin: 0 auto; padding: 96px 48px 900px; font-size: 20px; }}
  .markdown-body table {{ font-size: 16px; }}
</style></head><body>
<div class="bar"><span>{path}</span><span>{lines:,} lines · rendered from the committed file · account ID masked</span></div>
<article class="markdown-body">{body}</article></body></html>"""


def ease(t: float) -> float:
    return 0.5 - 0.5 * math.cos(math.pi * t)


async def main() -> None:
    src = (ROOT / SRC).resolve()
    out = (ROOT / OUT).resolve()
    text = src.read_text(encoding="utf-8")
    if "## Score Delta" in text:  # the re-review: hold on its before/after table instead of RC-1
        STOPS[1:2] = [("Pillar Scorecard", 1.3, 2.5), ("Score Delta", 1.0, 3.0)]
        STOPS[:] = [s for s in STOPS if s[0] != "RC-1:"]
    masked = text.replace(ACCOUNT, "••••••••" + ACCOUNT[-4:])
    body = MarkdownIt("commonmark").enable(["table", "strikethrough"]).render(masked)
    page_html = PAGE.format(path=html.escape(src.relative_to(ROOT).as_posix()), lines=len(text.splitlines()), body=body)

    tmp = Path(tempfile.mkdtemp(prefix="report-scroll-"))
    (tmp / "page.html").write_text(page_html, encoding="utf-8")
    frames = tmp / "frames"
    frames.mkdir()
    try:
        async with async_playwright() as p:
            browser = await p.chromium.launch(channel="chrome")
            page = await browser.new_page(viewport={"width": 1920, "height": 1080}, device_scale_factor=1)
            await page.goto((tmp / "page.html").as_uri(), wait_until="networkidle")
            await page.evaluate("document.fonts.ready")
            targets = []
            for label, _, _ in STOPS:
                if label is None:
                    targets.append(0)
                    continue
                y = await page.evaluate(
                    """(label) => {
                        const h = [...document.querySelectorAll('h1,h2,h3')].find(e => e.textContent.trim().startsWith(label));
                        if (!h) throw new Error('heading not found: ' + label);
                        return h.getBoundingClientRect().top + window.scrollY - 82;
                    }""",
                    label,
                )
                targets.append(max(0, int(y)))
            n, pos = 0, 0
            for (label, travel, hold), target in zip(STOPS, targets):
                steps = int(round(travel * FPS))
                for i in range(1, steps + 1):
                    y = pos + (target - pos) * ease(i / steps)
                    await page.evaluate(f"window.scrollTo(0, {y:.1f})")
                    await page.screenshot(path=str(frames / f"f{n:05d}.png"))
                    n += 1
                pos = target
                await page.evaluate(f"window.scrollTo(0, {pos})")
                first = frames / f"f{n:05d}.png"
                await page.screenshot(path=str(first))
                n += 1
                for _ in range(int(round(hold * FPS)) - 1):  # held frames are copies of the first
                    shutil.copyfile(first, frames / f"f{n:05d}.png")
                    n += 1
            await browser.close()
        out.parent.mkdir(parents=True, exist_ok=True)
        subprocess.run(
            ["ffmpeg", "-v", "error", "-y", "-framerate", str(FPS), "-i", str(frames / "f%05d.png"),
             "-c:v", "libx264", "-preset", "slow", "-crf", "16", "-pix_fmt", "yuv420p", str(out)],
            check=True,
        )
        print(f"wrote {out} ({n} frames, {n / FPS:.1f} s)")
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


asyncio.run(main())
