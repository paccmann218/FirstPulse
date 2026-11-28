"""Screenshot pages with the locally installed Chrome (Playwright, channel=chrome).

Usage:
  uv run --no-project --with playwright python tools/shots/shoot.py <base_url> <out_dir> [path ...]
Each path is captured at desktop (1280x800) and phone (390x844) widths, full page.
Optional env: FS_EMAIL / FS_PASSWORD to sign in to /console first.
"""
import os
import pathlib
import sys

from playwright.sync_api import sync_playwright

base, out = sys.argv[1].rstrip("/"), pathlib.Path(sys.argv[2])
paths = sys.argv[3:] or ["/"]
out.mkdir(parents=True, exist_ok=True)
full = os.environ.get("FS_FULL", "1") == "1"
wait_ms = int(os.environ.get("FS_WAIT", "2500"))
only = os.environ.get("FS_ONLY")  # "desktop" or "phone"

with sync_playwright() as p:
    browser = p.chromium.launch(channel="chrome", headless=True, args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
    sizes = {"desktop": (1280, 800), "phone": (390, 844)}
    for name, (w, h) in sizes.items():
        if only and only != name:
            continue
        ctx = browser.new_context(viewport={"width": w, "height": h}, device_scale_factor=1,
                                  is_mobile=name == "phone", has_touch=name == "phone",
                                  geolocation={"latitude": 29.6879, "longitude": -95.4655}, permissions=["geolocation"])
        page = ctx.new_page()
        errors = []
        page.on("console", lambda m: errors.append(f"{m.type}: {m.text}") if m.type in ("error",) else None)
        page.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
        if os.environ.get("FS_EMAIL") and any(x.startswith("/console") for x in paths):
            page.goto(base + "/console")
            page.wait_for_timeout(1500)
            page.fill("input[type=email]", os.environ["FS_EMAIL"])
            page.fill("input[type=password]", os.environ["FS_PASSWORD"])
            page.click("button:has-text('Sign in')")
            page.wait_for_timeout(2500)
        for path in paths:
            page.goto(base + path)
            page.wait_for_timeout(wait_ms)
            if full:  # scroll through so in-view animations run before the full-page capture
                height = page.evaluate("document.body.scrollHeight")
                for y in range(0, height, h // 2):
                    page.evaluate(f"window.scrollTo(0, {y})")
                    page.wait_for_timeout(250)
                page.wait_for_timeout(2200)
                page.evaluate("window.scrollTo(0, 0)")
                page.wait_for_timeout(600)
            slug = (path.strip("/").replace("/", "_").replace("?", "_").replace("=", "-") or "home")
            f = out / f"{slug}-{name}.png"
            page.screenshot(path=str(f), full_page=full)
            print("saved", f)
        for e in errors[:15]:
            print("  !", e[:300])
        ctx.close()
    browser.close()
