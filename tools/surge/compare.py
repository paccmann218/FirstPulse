"""Side-by-side before/after comparison of two Surge Lab runs (same seed, same client, same account quotas).

  uv run --no-project --with matplotlib python tools/surge/compare.py evidence/before/surge/<run> evidence/after/surge/<run>
Writes evidence/comparison/{comparison.md, comparison.json, headline.png, outcomes.png}.
"""
import json
import sys
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
INK, RED, GREEN, AMBER, PAPER, MUTED, LINE = "#0E1A2B", "#E5372B", "#1F9D6B", "#F2A33A", "#F7F4EE", "#5B6472", "#E3DDD2"


def load(d):
    d = Path(d)
    res = json.loads((d / "results.json").read_text())
    cw = d / "cloudwatch" / "numbers.json"
    res["cloudwatch"] = json.loads(cw.read_text()) if cw.exists() else {}
    att = [json.loads(l) for l in (d / "attempts.jsonl").read_text().splitlines() if l.strip()]
    ok = sorted(a["latency"] for a in att if a.get("reportId"))
    res["acceptLatencyP50"] = round(ok[len(ok) // 2], 2) if ok else None
    res["acceptLatencyP95"] = round(ok[int(len(ok) * .95) - 1], 2) if ok else None
    return res


def main(before_dir, after_dir):
    b, a = load(before_dir), load(after_dir)
    out = ROOT / "evidence" / "comparison"
    out.mkdir(parents=True, exist_ok=True)
    pct = lambda x, n: f"{x:,} ({100 * x / n:.1f}%)" if n else str(x)
    tt = lambda r, k, p: (r["timeToTriageS"].get(k) or {}).get(p)
    rows = [
        ("Citizens reporting", f"{b['reports']:,}", f"{a['reports']:,}"),
        ("Requests sent (incl. re-taps)", f"{b['requestsSent']:,}", f"{a['requestsSent']:,}"),
        ("**Reports lost** (never stored)", pct(b["lost"], b["reports"]), pct(a["lost"], a["reports"])),
        ("**Critical reports lost**", pct(b["lostCritical"], b["criticalReports"]), pct(a["lostCritical"], a["criticalReports"])),
        ("Duplicates created by re-taps", str(b["duplicates"]), str(a["duplicates"])),
        ("Stored but citizen was told it failed", str(b["silentlyStoredButRejected"]), str(a["silentlyStoredButRejected"])),
        ("Mean attempts per citizen", str(b["meanAttemptsPerCitizen"]), str(a["meanAttemptsPerCitizen"])),
        ("Accepted on first try", pct(b["acceptedFirstTry"], b["reports"]), pct(a["acceptedFirstTry"], a["reports"])),
        ("Accept latency p50 / p95 (client)", f"{b['acceptLatencyP50']} s / {b['acceptLatencyP95']} s", f"{a['acceptLatencyP50']} s / {a['acceptLatencyP95']} s"),
        ("Visible to responders p50 / p95", f"{b['timeToVisibleS']['p50']} s / {b['timeToVisibleS']['p95']} s", f"{a['timeToVisibleS']['p50']} s / {a['timeToVisibleS']['p95']} s"),
        ("Critical time-to-triage p50 / p95", f"{tt(b,'critical','p50')} s / {tt(b,'critical','p95')} s (n={b['timeToTriageS']['critical']['n']})", f"{tt(a,'critical','p50')} s / {tt(a,'critical','p95')} s (n={a['timeToTriageS']['critical']['n']})"),
        ("Standard time-to-triage p50 / p95", f"{tt(b,'standard','p50')} s / {tt(b,'standard','p95')} s (n={b['timeToTriageS']['standard']['n']})", f"{tt(a,'standard','p50')} s / {tt(a,'standard','p95')} s (n={a['timeToTriageS']['standard']['n']})"),
        ("Critical recall (P1/P2) on stored reports", f"{b['criticalRecallP1P2']}%", f"{a['criticalRecallP1P2']}%"),
        ("Triage engine mix", json.dumps(b.get("triageEngine", {})), json.dumps(a.get("triageEngine", {}))),
        ("HTTP outcomes", json.dumps(b["httpOutcomes"]), json.dumps(a["httpOutcomes"])),
        ("API 5XX (CloudWatch)", str(b["cloudwatch"].get("api5xx", "–")), str(a["cloudwatch"].get("api5xx", "–"))),
        ("Lambda throttles (CloudWatch)", str(b["cloudwatch"].get("lambdaThrottles", "–")), str(a["cloudwatch"].get("lambdaThrottles", "–"))),
        ("Bedrock throttles (CloudWatch)", str(b["cloudwatch"].get("bedrockThrottles", "–")), str(a["cloudwatch"].get("bedrockThrottles", "–"))),
        ("Lambda account concurrency limit", str(b["cloudwatch"].get("accountConcurrencyLimit", 10)), str(a["cloudwatch"].get("accountConcurrencyLimit", 10))),
    ]
    md = ["| Metric | v1 (before review) | v2 (after review) |", "|---|---|---|"] + [f"| {m} | {x} | {y} |" for m, x, y in rows]
    (out / "comparison.md").write_text(
        f"# Surge Lab: before vs after\n\nSame scenario (seed 2017, {b['reports']:,} citizens in 120 s), same client behaviour "
        f"(10 s timeout, up to 2 re-taps), same AWS account and quotas.\n\n- before: `{b['runId']}`\n- after: `{a['runId']}`\n\n"
        + "\n".join(md) + "\n", encoding="utf-8")
    (out / "comparison.json").write_text(json.dumps({"before": b, "after": a}, indent=1), encoding="utf-8")

    plt.rcParams.update({"font.family": "DejaVu Sans", "figure.facecolor": PAPER, "axes.facecolor": PAPER, "axes.edgecolor": LINE,
                         "xtick.color": MUTED, "ytick.color": MUTED})
    # headline: reports reaching responders
    fig, ax = plt.subplots(figsize=(12.8, 7.2), dpi=100)
    labels = ["v1 · before review", "v2 · after review"]
    delivered = [b["storedDistinct"], a["storedDistinct"]]
    lost = [b["lost"], a["lost"]]
    ax.barh(labels, delivered, color=GREEN, height=0.5, label="reached responders")
    ax.barh(labels, lost, left=delivered, color=RED, height=0.5, label="lost")
    for i, (d, l) in enumerate(zip(delivered, lost)):
        ax.text(d / 2, i, f"{d:,} delivered", ha="center", va="center", color="white", fontsize=18, weight="bold")
        if l:
            ax.text(d + l / 2, i, f"{l:,} lost", ha="center", va="center", color="white", fontsize=18, weight="bold")
    ax.invert_yaxis()
    ax.set_xlim(0, b["reports"])
    ax.tick_params(axis="y", labelsize=15, colors=INK)
    for s in ("top", "right"):
        ax.spines[s].set_visible(False)
    fig.text(0.06, 0.9, f"{b['reports']:,} citizens report a Harvey-scale emergency in 120 seconds", fontsize=20, color=INK, weight="bold")
    fig.text(0.06, 0.85, f"Critical reports lost: {b['lostCritical']} → {a['lostCritical']}   ·   duplicates: {b['duplicates']} → {a['duplicates']}   ·   "
             f"same account, same quotas (10 concurrent Lambdas, 200 RPM Bedrock)", fontsize=12, color=MUTED)
    fig.subplots_adjust(left=0.2, top=0.78, bottom=0.12)
    fig.savefig(out / "headline.png")
    plt.close(fig)
    print((out / "comparison.md").read_text(encoding="utf-8"))


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
