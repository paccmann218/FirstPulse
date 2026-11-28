"""Render a surge run as a branded, video-ready replay (MP4, 1280x720) from attempts.jsonl + results.json.

Left: live counters (citizens reporting, delivered, rejected, re-taps). Right: requests per second,
green = accepted, red = rejected/timed out. Deterministic, so before and after can sit side by side.

  uv run --no-project --with matplotlib python tools/surge/replay.py <run_dir> [speed]
"""
import bisect
import json
import subprocess
import sys
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
from matplotlib.animation import FFMpegWriter  # noqa: E402

INK, RED, GREEN, AMBER, PAPER, MUTED, LINE = "#0E1A2B", "#E5372B", "#1F9D6B", "#F2A33A", "#F7F4EE", "#5B6472", "#E3DDD2"


def main(run_dir: Path, speed: float = 2.0, fps: int = 30):
    run = json.loads((run_dir / "run.json").read_text())
    res = json.loads((run_dir / "results.json").read_text()) if (run_dir / "results.json").exists() else {}
    att = [json.loads(l) for l in (run_dir / "attempts.jsonl").read_text().splitlines() if l.strip()]
    t0 = run["startedAt"]
    for a in att:
        a["t"] = a["sentAt"] - t0
        a["done"] = a["t"] + a["latency"]
    total_t = max(a["done"] for a in att) + 1.5
    secs = int(total_t) + 1
    n = run["n"]
    label = "BEFORE  ·  v1, synchronous MVP" if run["stage"] == "before" else "AFTER  ·  v2, surge-proof intake"

    plt.rcParams.update({"font.family": "DejaVu Sans", "figure.facecolor": PAPER, "axes.facecolor": PAPER,
                         "axes.edgecolor": LINE, "xtick.color": MUTED, "ytick.color": MUTED})
    fig = plt.figure(figsize=(12.8, 7.2), dpi=100)
    ax = fig.add_axes([0.40, 0.14, 0.56, 0.62])
    for s in ("top", "right"):
        ax.spines[s].set_visible(False)
    ok_s, bad_s = [0] * secs, [0] * secs
    by_sec = [[] for _ in range(secs)]
    for a in att:
        (ok_s if a.get("reportId") else bad_s)[int(a["t"])] += 1
        by_sec[int(a["t"])].append(a)
    ymax = max(o + b for o, b in zip(ok_s, bad_s)) * 1.15 + 1
    ax.set_xlim(0, secs)
    ax.set_ylim(0, ymax)
    ax.set_xlabel("seconds into the surge", color=MUTED)
    ax.set_ylabel("requests per second", color=MUTED)
    bars_ok = ax.bar(range(secs), [0] * secs, color=GREEN, width=1.0)
    bars_bad = ax.bar(range(secs), [0] * secs, bottom=[0] * secs, color=RED, width=1.0)

    fig.text(0.04, 0.90, "FirstSignal Surge Lab", fontsize=13, color=MUTED)
    fig.text(0.04, 0.84, label, fontsize=22, color=RED if run["stage"] == "before" else GREEN, weight="bold")
    fig.text(0.40, 0.80, f"{n:,} citizens report in {run['duration']:.0f} s  ·  same seed, same client, same account quotas",
             fontsize=11, color=MUTED)
    big = {k: fig.text(0.04, y, "", fontsize=34, color=c, weight="bold") for k, y, c in
           [("sent", 0.66, INK), ("ok", 0.50, GREEN), ("bad", 0.34, RED), ("retap", 0.18, AMBER)]}
    small = {k: fig.text(0.04, y - 0.045, s, fontsize=11, color=MUTED) for k, y, s in
             [("sent", 0.66, "citizens reporting"), ("ok", 0.50, "reports accepted"),
              ("bad", 0.34, "gave up after 3 tries"), ("retap", 0.18, "extra re-taps of Send")]}
    clock = fig.text(0.96, 0.90, "", fontsize=11, color=MUTED, ha="right", family="DejaVu Sans Mono")
    foot = fig.text(0.40, 0.03, "", fontsize=12, color=INK)

    frames = int(total_t / speed * fps) + fps * 3
    first_attempt = {}
    for a in att:
        first_attempt.setdefault(a["scenarioId"], a["t"])
    accepted_at = {}
    for a in att:
        if a.get("reportId"):
            accepted_at[a["scenarioId"]] = min(accepted_at.get(a["scenarioId"], 1e9), a["done"])
    gave_up_at = {}
    last_by_scn = {}
    for a in att:
        last_by_scn[a["scenarioId"]] = max(last_by_scn.get(a["scenarioId"], 0), a["done"])
    for sid, tdone in last_by_scn.items():
        if sid not in accepted_at:
            gave_up_at[sid] = tdone

    fa_sorted = sorted(first_attempt.values())
    acc_sorted = sorted(accepted_at.values())
    gu_sorted = sorted(gave_up_at.values())
    retap_sorted = sorted(a["t"] for a in att if a["attempt"] > 0)

    def draw(i):
        t = min(total_t, i / fps * speed)
        sec = int(t)
        for s in range(secs):
            if s <= sec:
                ok = sum(1 for a in by_sec[s] if a.get("reportId") and a["done"] <= t) if s >= sec - 30 else ok_s[s]
                bad = sum(1 for a in by_sec[s] if not a.get("reportId") and a["done"] <= t) if s >= sec - 30 else bad_s[s]
            else:
                ok = bad = 0
            bars_ok[s].set_height(ok)
            bars_bad[s].set_height(bad)
            bars_bad[s].set_y(ok)
        sent = bisect.bisect_right(fa_sorted, t)
        okc = bisect.bisect_right(acc_sorted, t)
        badc = bisect.bisect_right(gu_sorted, t)
        retap = bisect.bisect_right(retap_sorted, t)
        big["sent"].set_text(f"{sent:,}")
        big["ok"].set_text(f"{okc:,}")
        big["bad"].set_text(f"{badc:,}")
        big["retap"].set_text(f"{retap:,}")
        clock.set_text(f"t = {t:5.1f} s   ·   replay {speed:.0f}× speed")
        if t >= total_t - 0.01 and res:
            foot.set_text(f"Lost: {res.get('lost', 0):,}   ·   duplicates: {res.get('duplicates', 0):,}   ·   "
                          f"critical lost: {res.get('lostCritical', 0):,} of {res.get('criticalReports', 0):,}")
        return []

    out = run_dir / f"replay-{run['stage']}.mp4"
    writer = FFMpegWriter(fps=fps, bitrate=4000, codec="libx264", extra_args=["-pix_fmt", "yuv420p"])
    with writer.saving(fig, str(out), dpi=100):
        for i in range(frames):
            draw(i)
            writer.grab_frame()
    print("saved", out)


if __name__ == "__main__":
    main(Path(sys.argv[1]), float(sys.argv[2]) if len(sys.argv) > 2 else 2.0)
