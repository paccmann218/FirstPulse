"""Scripted, recorded demo of the citizen flow at phone size (and a screenshot of each step).

  uv run --no-project --with playwright python tools/shots/demo_flow.py <base_url> <out_dir> [label]
Types a Spanish distress message, ticks "trapped", attaches a photo, holds the SOS button, waits for the reply.
"""
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from playwright.sync_api import sync_playwright

base, out_dir = sys.argv[1].rstrip("/"), Path(sys.argv[2])
label = sys.argv[3] if len(sys.argv) > 3 else "citizen-flow"
out_dir.mkdir(parents=True, exist_ok=True)
ROOT = Path(__file__).resolve().parents[2]
PHOTO = ROOT / "scenario" / "photos" / "hoist-rescue-houston.jpg"
TEXT = ("Por favor ayuda, el agua está subiendo muy rápido. Estamos en el segundo piso con mi abuela "
        "que no puede caminar y dos niños pequeños.")
tmp = Path(tempfile.mkdtemp())

with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome", headless=True, args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
    ctx = b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True,
                        record_video_dir=str(tmp), record_video_size={"width": 390, "height": 844},
                        geolocation={"latitude": 29.6905, "longitude": -95.4620}, permissions=["geolocation"], locale="es-US")
    page = ctx.new_page()
    page.goto(base + "/report")
    page.wait_for_timeout(2500)
    page.screenshot(path=str(out_dir / f"{label}-1-form.png"))
    page.click("textarea")
    page.keyboard.type(TEXT, delay=18)
    page.wait_for_timeout(500)
    page.click("button[aria-pressed]")  # someone is trapped
    page.wait_for_timeout(400)
    for _ in range(3):
        page.click("button:has(svg.lucide-plus)")
        page.wait_for_timeout(150)
    page.set_input_files("input[type=file]", str(PHOTO))
    page.wait_for_timeout(900)
    page.mouse.wheel(0, 500)
    page.wait_for_timeout(900)
    page.screenshot(path=str(out_dir / f"{label}-2-filled.png"))
    btn = page.locator("button:has-text('Hold to send SOS')").first
    box = btn.bounding_box()
    page.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
    page.mouse.down()
    page.wait_for_timeout(1500)
    page.mouse.up()
    page.wait_for_timeout(1800)
    page.screenshot(path=str(out_dir / f"{label}-3-sending.png"))
    page.wait_for_selector("text=Your signal got through", timeout=40000)
    page.wait_for_timeout(1200)
    page.screenshot(path=str(out_dir / f"{label}-4-result.png"))
    # v2 accepts instantly and triages asynchronously: keep filming until the triage + reply land.
    try:
        page.wait_for_selector("text=Immediate", timeout=60000)
        page.wait_for_timeout(1500)
        page.screenshot(path=str(out_dir / f"{label}-5-triaged.png"))
    except Exception:
        pass
    page.wait_for_timeout(2500)
    page.mouse.wheel(0, 400)
    page.wait_for_timeout(2000)
    vid = page.video.path()
    ctx.close()
    b.close()

subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", vid, "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "18",
                "-r", "30", str(out_dir / f"{label}.mp4")], check=True)
shutil.rmtree(tmp, ignore_errors=True)
print("saved", out_dir / f"{label}.mp4")
