"""Build a deterministic surge scenario (same seed -> identical reports and arrival times)."""
import json
import math
import random
import sys
from pathlib import Path

from corpus import HOTSPOTS, LANG_WEIGHTS, TEMPLATES


def build(n: int = 1200, duration_s: float = 120.0, seed: int = 2017) -> list[dict]:
    rng = random.Random(seed)
    # Arrival curve: ramp up for 20% of the window, peak for 50%, taper for 30% (a storm band coming through).
    weights = []
    steps = 600
    for i in range(steps):
        x = i / steps
        w = x / 0.2 if x < 0.2 else (1.0 if x < 0.7 else max(0.25, 1 - (x - 0.7) / 0.3 * 0.75))
        weights.append(w)
    total = sum(weights)
    times = []
    for _ in range(n):
        r = rng.random() * total
        acc = 0.0
        for i, w in enumerate(weights):
            acc += w
            if acc >= r:
                times.append((i + rng.random()) / steps * duration_s)
                break
    times.sort()

    langs, lw = zip(*LANG_WEIGHTS.items())
    out = []
    for i, t in enumerate(times):
        tpl = rng.choices(TEMPLATES, weights=[0.32 if x["critical"] else 1.0 for x in TEMPLATES])[0]
        lang = rng.choices(langs, weights=lw)[0]
        if lang not in tpl["t"]:
            lang = "es" if "es" in tpl["t"] and rng.random() < 0.5 else "en"
        people = rng.choice([1, 2, 2, 3, 3, 4, 5, 6])
        text = tpl["t"][lang].format(n=people)
        lon0, lat0, spread, _ = rng.choices(HOTSPOTS, weights=[h[3] for h in HOTSPOTS])[0]
        ang, rad = rng.random() * 2 * math.pi, abs(rng.gauss(0, spread * 0.55))
        lon = lon0 + rad * math.cos(ang) / math.cos(math.radians(lat0))
        lat = lat0 + rad * math.sin(ang)
        photo = rng.choice(tpl["photo"]) if tpl["photo"] and rng.random() < 0.45 else None
        # Real people under stress: only ~70% of truly critical reports tick the box; a few non-critical do.
        life = (tpl["critical"] and rng.random() < 0.7) or (not tpl["critical"] and rng.random() < 0.05)
        out.append({
            "scenarioId": f"s{i:05d}",
            "t": round(t, 3),
            "critical": tpl["critical"],
            "category": tpl["cat"],
            "language": lang,
            "body": {
                "text": text,
                "location": {"lat": round(lat, 5), "lon": round(lon, 5)},
                "lifeThreat": life,
                "peopleCount": people,
                "photoKey": f"scenario/photos/{photo}.jpg" if photo else None,
                "wantsAudio": False,
                "source": "surge",
            },
        })
    return out


if __name__ == "__main__":
    n = int(sys.argv[1]) if len(sys.argv) > 1 else 1200
    dur = float(sys.argv[2]) if len(sys.argv) > 2 else 120
    sc = build(n, dur)
    Path("scenario-preview.json").write_text(json.dumps(sc[:5], ensure_ascii=False, indent=1))
    crit = sum(r["critical"] for r in sc)
    print(f"{n} reports over {dur}s, {crit} critical ({crit / n:.0%}), "
          f"{sum(1 for r in sc if r['body']['photoKey'])} with photos, peak rate ~{n / dur * 1.4:.1f}/s")
