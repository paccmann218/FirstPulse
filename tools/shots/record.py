"""Record the responder console (or any page) as video with the local Chrome, for the demo film.

  uv run --no-project --with playwright python tools/shots/record.py <url> <out.mp4> <seconds> [--login]
Uses FS_EMAIL / FS_PASSWORD for --login. Converts Playwright's webm to mp4 with ffmpeg.
"""
import os
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

url, out, seconds = sys.argv[1], Path(sys.argv[2]), float(sys.argv[3])
login = "--login" in sys.argv
w, h = int(os.environ.get("FS_W", "1280")), int(os.environ.get("FS_H", "800"))
out.parent.mkdir(parents=True, exist_ok=True)
tmp = Path(tempfile.mkdtemp())

with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome", headless=True, args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
    if login:  # sign in without recording, then reuse the storage state
        c0 = b.new_context(viewport={"width": w, "height": h})
        pg = c0.new_page()
        base = url.split("/console")[0]
        pg.goto(base + "/console")
        pg.wait_for_timeout(1500)
        pg.fill("input[type=email]", os.environ["FS_EMAIL"])
        pg.fill("input[type=password]", os.environ["FS_PASSWORD"])
        pg.click("button:has-text('Sign in')")
        pg.wait_for_timeout(2500)
        state = c0.storage_state()
        c0.close()
    else:
        state = None
    ctx = b.new_context(viewport={"width": w, "height": h}, record_video_dir=str(tmp), record_video_size={"width": w, "height": h},
                        storage_state=state, geolocation={"latitude": 29.6879, "longitude": -95.4655}, permissions=["geolocation"])
    page = ctx.new_page()
    page.goto(url)
    print(f"recording {url} for {seconds}s", flush=True)
    t0 = time.time()
    while time.time() - t0 < seconds:
        page.wait_for_timeout(500)
    vid = page.video.path()
    ctx.close()
    b.close()

subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", vid, "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "20", "-r", "30", str(out)], check=True)
shutil.rmtree(tmp, ignore_errors=True)
print("saved", out)
