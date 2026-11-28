"""Render the Well-Architected score delta (review/01-before vs review/02-after) as a branded chart."""
import json
from pathlib import Path
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt

ROOT = Path(__file__).resolve().parents[2]
b = json.loads((ROOT / "review/01-before/aws-well-architected-review-ledger/stats.json").read_text())
a = json.loads((ROOT / "review/02-after/aws-well-architected-review-ledger/stats.json").read_text())
INK, RED, GREEN, PAPER, MUTED, LINE = "#0E1A2B", "#E5372B", "#1F9D6B", "#F7F4EE", "#5B6472", "#E3DDD2"
P = [("REL", "Reliability"), ("OPS", "Operational\nexcellence"), ("PERF", "Performance"), ("SEC", "Security"), ("COST", "Cost"), ("SUS", "Sustainability")]
plt.rcParams.update({"font.family": "DejaVu Sans", "figure.facecolor": PAPER, "axes.facecolor": PAPER, "axes.edgecolor": LINE, "xtick.color": INK, "ytick.color": MUTED})
fig, ax = plt.subplots(figsize=(12.8, 7.2), dpi=100)
x = range(len(P)); w = 0.36
bv = [b["pillars"][k]["derivedScore"] for k, _ in P]; av = [a["pillars"][k]["derivedScore"] for k, _ in P]
ax.bar([i - w / 2 for i in x], bv, w, color=RED, alpha=0.85, label="v1 · before review")
ax.bar([i + w / 2 for i in x], av, w, color=GREEN, label="v2 · after review")
for i, (p, q) in enumerate(zip(bv, av)):
    ax.text(i - w / 2, p + 0.05, f"{p:.1f}", ha="center", color=INK, fontsize=12)
    ax.text(i + w / 2, q + 0.05, f"{q:.1f}", ha="center", color=INK, fontsize=12, weight="bold")
ax.set_xticks(list(x)); ax.set_xticklabels([n for _, n in P], fontsize=12)
ax.set_ylim(1, 5); ax.set_ylabel("Well-Architected score (1–5)", color=MUTED)
for s in ("top", "right"): ax.spines[s].set_visible(False)
ax.legend(frameon=False, loc="upper right", fontsize=12)
rb, ra = b["riskCounts"], a["riskCounts"]
fig.text(0.06, 0.92, f"Agent Toolkit Well-Architected Review · overall {b['overallMaturityDerived']} → {a['overallMaturityDerived']}", fontsize=20, color=INK, weight="bold")
fig.text(0.06, 0.875, f"Critical findings {rb.get('Critical',0)} → {ra.get('Critical',0)}   ·   High {rb.get('High',0)} → {ra.get('High',0)}   ·   GenAI Lens Critical {b['lens']['risk'].get('Critical',0)} → {a['lens']['risk'].get('Critical',0)}   ·   261 BPs + 51 lens BPs, same scoring", fontsize=12, color=MUTED)
fig.subplots_adjust(top=0.82, bottom=0.12, left=0.08, right=0.97)
out = ROOT / "video/assets/after/score-delta.png"; fig.savefig(out); print("saved", out)
