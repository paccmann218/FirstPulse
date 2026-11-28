"""Render element(s) of a local HTML file to PNG with the local Chrome.
  uv run --no-project --with playwright python tools/shots/render_html.py <html> <selector>=<out.png> [...]"""
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright
html = Path(sys.argv[1]).resolve()
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome", headless=True)
    pg = b.new_page(viewport={"width": 1700, "height": 1000}, device_scale_factor=1)
    pg.goto(html.as_uri()); pg.wait_for_timeout(1500)
    for spec in sys.argv[2:]:
        sel, out = spec.split("=", 1)
        Path(out).parent.mkdir(parents=True, exist_ok=True)
        pg.locator(sel).screenshot(path=out); print("saved", out)
    b.close()
