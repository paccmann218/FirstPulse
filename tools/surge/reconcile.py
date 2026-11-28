"""Reconcile a surge run against what actually landed in DynamoDB, compute metrics and draw charts.

  uv run --no-project --with boto3 --with matplotlib python tools/surge/reconcile.py evidence/before/surge/<runId>
"""
import json
import statistics
import sys
import time
from collections import Counter, defaultdict
from pathlib import Path

import boto3
from boto3.dynamodb.conditions import Attr

ROOT = Path(__file__).resolve().parents[2]


def pct(xs, p):
    if not xs:
        return None
    xs = sorted(xs)
    k = max(0, min(len(xs) - 1, int(round(p / 100 * (len(xs) - 1)))))
    return round(xs[k], 2)


def scan_run(table, run_id):
    items, kw = [], {"FilterExpression": Attr("runId").eq(run_id)}
    while True:
        page = table.scan(**kw)
        items.extend(page["Items"])
        if "LastEvaluatedKey" not in page:
            return items
        kw["ExclusiveStartKey"] = page["LastEvaluatedKey"]


def main(run_dir: Path, settle_s: int = 900, quiet_s: int = 60):
    run = json.loads((run_dir / "run.json").read_text())
    scenario = {s["scenarioId"]: s for s in json.loads((run_dir / "scenario.json").read_text())}
    attempts = [json.loads(l) for l in (run_dir / "attempts.jsonl").read_text().splitlines() if l.strip()]
    outputs = next(iter(json.loads((ROOT / "evidence" / run["stage"] / "stack-outputs.json").read_text()).values()))
    table = boto3.Session(profile_name="homesafe", region_name="us-east-1").resource("dynamodb").Table(outputs["ReportsTable"])

    # Wait until the store stops changing (async pipelines keep triaging after the surge ends).
    t_end, last_sig, last_change = time.time() + settle_s, None, time.time()
    while True:
        items = scan_run(table, run["runId"])
        sig = (len(items), sum(1 for i in items if i.get("priority")), sum(1 for i in items if i.get("assignedTeam")),
               sum(1 for i in items if i.get("status") == "PROVISIONAL"))
        if sig != last_sig:
            last_sig, last_change = sig, time.time()
            print(f"  stored={sig[0]} triaged={sig[1]} routed={sig[2]} provisional={sig[3]}", flush=True)
        untriaged = sig[0] - sig[1]
        provisional = sum(1 for i in items if i.get("status") == "PROVISIONAL")
        if (untriaged == 0 and provisional == 0 and time.time() - last_change > 15) or time.time() - last_change > quiet_s or time.time() > t_end:
            break
        time.sleep(5)

    first_sent = {}
    per_scn_attempts = Counter()
    for a in attempts:
        per_scn_attempts[a["scenarioId"]] += 1
        first_sent[a["scenarioId"]] = min(first_sent.get(a["scenarioId"], 1e18), a["sentAt"])
    accepted = {a["scenarioId"] for a in attempts if a.get("reportId")}
    first_try_ok = {a["scenarioId"] for a in attempts if a.get("reportId") and a["attempt"] == 0}

    by_scn = defaultdict(list)
    for it in items:
        by_scn[it.get("scenarioId")].append(it)
    stored = set(by_scn) - {None}
    n = len(scenario)
    crit_ids = {k for k, s in scenario.items() if s["critical"]}

    ttt = {"critical": [], "standard": []}
    vis = []
    pri = Counter()
    crit_hit = crit_total = 0
    for sid, its in by_scn.items():
        if sid not in scenario:
            continue
        first = min(its, key=lambda i: int(i.get("createdAtMs", 0)))
        t0 = first_sent[sid] * 1000
        vis.append((int(first["createdAtMs"]) - t0) / 1000)
        tri = [i for i in its if i.get("priority") and i.get("triagedAtMs")]
        if tri:
            best = min(tri, key=lambda i: int(i["triagedAtMs"]))
            ttt["critical" if scenario[sid]["critical"] else "standard"].append((int(best["triagedAtMs"]) - t0) / 1000)
            pri[best["priority"]] += 1
            if scenario[sid]["critical"]:
                crit_total += 1
                crit_hit += best["priority"] in ("P1", "P2")

    stored_items = sum(len(v) for k, v in by_scn.items() if k in scenario)
    triaged = len(ttt["critical"]) + len(ttt["standard"])
    p1_items = [i for i in items if i.get("priority") == "P1"]
    res = {
        "runId": run["runId"], "stage": run["stage"], "reports": n, "criticalReports": len(crit_ids),
        "requestsSent": len(attempts), "httpOutcomes": dict(Counter(str(a["status"]) for a in attempts)),
        "acceptedDistinct": len(accepted), "acceptedFirstTry": len(first_try_ok),
        "storedDistinct": len(stored & set(scenario)), "storedItems": stored_items,
        "duplicates": stored_items - len(stored & set(scenario)),
        "lost": n - len(stored & set(scenario)), "lostCritical": len(crit_ids - stored),
        "triaged": triaged, "triagedPct": round(100 * triaged / n, 1),
        "silentlyStoredButRejected": len((stored & set(scenario)) - accepted),
        "timeToTriageS": {k: {"p50": pct(v, 50), "p95": pct(v, 95), "max": pct(v, 100), "n": len(v)} for k, v in ttt.items()},
        "timeToVisibleS": {"p50": pct(vis, 50), "p95": pct(vis, 95)},
        "priorityMix": dict(pri), "criticalRecallP1P2": round(100 * crit_hit / crit_total, 1) if crit_total else None,
        "p1Routed": sum(1 for i in p1_items if i.get("assignedTeam")), "p1Total": len(p1_items),
        "meanAttemptsPerCitizen": round(statistics.mean(per_scn_attempts.values()), 2),
        "finalStatus": dict(Counter(i.get("status") for i in items if i.get("scenarioId") in scenario)),
        "triageEngine": dict(Counter(i.get("triageEngine", "sync-v1") for i in items if i.get("scenarioId") in scenario and i.get("priority"))),
        "reconciledAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
    }
    (run_dir / "results.json").write_text(json.dumps(res, indent=1))
    print(json.dumps(res, indent=1))
    charts(run_dir, run, attempts, res, ttt)


def charts(run_dir, run, attempts, res, ttt):
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    ink, red, green, amber, paper = "#0E1A2B", "#E5372B", "#1F9D6B", "#F2A33A", "#F7F4EE"
    plt.rcParams.update({"font.family": "DejaVu Sans", "axes.edgecolor": "#C9C1B3", "axes.labelcolor": ink,
                         "xtick.color": "#5B6472", "ytick.color": "#5B6472", "figure.facecolor": paper, "axes.facecolor": paper})
    t0 = run["startedAt"]
    secs = int(max(a["sentAt"] for a in attempts) - t0) + 2
    ok, bad = [0] * secs, [0] * secs
    for a in attempts:
        s = int(a["sentAt"] - t0)
        (ok if a.get("reportId") else bad)[s] += 1
    fig, ax = plt.subplots(figsize=(10, 3.6), dpi=150)
    ax.bar(range(secs), ok, color=green, width=1.0, label="accepted")
    ax.bar(range(secs), bad, bottom=ok, color=red, width=1.0, label="rejected / timed out")
    ax.set_xlabel("seconds into the surge")
    ax.set_ylabel("requests / s")
    ax.set_title(f"FirstSignal {run['stage']} — {res['reports']} citizens, {res['requestsSent']} requests", loc="left", color=ink, fontsize=12)
    ax.legend(frameon=False, loc="upper right")
    for s in ("top", "right"):
        ax.spines[s].set_visible(False)
    fig.tight_layout()
    fig.savefig(run_dir / "timeline.png")
    plt.close(fig)

    fig, ax = plt.subplots(figsize=(6, 3.6), dpi=150)
    labels = ["delivered", "lost", "duplicates"]
    vals = [res["storedDistinct"], res["lost"], res["duplicates"]]
    bars = ax.bar(labels, vals, color=[green, red, amber], width=0.6)
    for b, v in zip(bars, vals):
        ax.text(b.get_x() + b.get_width() / 2, b.get_height(), f"{v}", ha="center", va="bottom", color=ink, fontsize=11)
    ax.set_title(f"{run['stage']}: what happened to {res['reports']} reports", loc="left", color=ink, fontsize=12)
    for s in ("top", "right"):
        ax.spines[s].set_visible(False)
    fig.tight_layout()
    fig.savefig(run_dir / "outcomes.png")
    plt.close(fig)


if __name__ == "__main__":
    main(Path(sys.argv[1]), settle_s=int(sys.argv[2]) if len(sys.argv) > 2 else 900)
