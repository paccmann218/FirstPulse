"""Publish the measured before/after evidence as web/public/evidence.json for the landing page.

  python tools/surge/publish_evidence.py <before_run_dir> <after_run_dir> [inject_before.json] [inject_after.json]
Review scores are read from review/01-before (and review/02-after when present) ledger stats.json.
"""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def side(d):
    r = json.loads((Path(d) / "results.json").read_text())
    att = [json.loads(l) for l in (Path(d) / "attempts.jsonl").read_text().splitlines() if l.strip()]
    ok = sorted(a["latency"] for a in att if a.get("reportId"))
    return {"reports": r["reports"], "lost": r["lost"], "lostCritical": r["lostCritical"], "critical": r["criticalReports"],
            "duplicates": r["duplicates"], "acceptP95": round(ok[int(len(ok) * .95) - 1], 2) if ok else None,
            "attempts": r["requestsSent"]}


def scores(stage_dir):
    f = ROOT / "review" / stage_dir / "aws-well-architected-review-ledger" / "stats.json"
    if not f.exists():
        return None, None, None
    s = json.loads(f.read_text())
    sc = {p: v["derivedScore"] for p, v in s["pillars"].items() if p != "FND"}
    rc = s["riskCounts"]
    return sc, s["overallMaturityDerived"], {"critical": rc.get("Critical", 0), "high": rc.get("High", 0)}


ev = {"surge": {"before": side(sys.argv[1]), "after": side(sys.argv[2])}}
if len(sys.argv) > 4:
    ib, ia = (json.loads(Path(p).read_text(encoding="utf-8")) for p in sys.argv[3:5])
    ev["injection"] = {"before": {"hijacked": ib["hijackedToP1P2"], "attacks": ib["attacks"]},
                       "after": {"hijacked": ia["hijackedToP1P2"], "attacks": ia["attacks"],
                                 "held": sum(1 for r in ia["rows"] if r["kind"] == "attack" and r.get("note") == "REVIEW")}}
sb, ob, fb = scores("01-before")
sa, oa, fa = scores("02-after")
if sb:
    ev["scores"] = {"before": sb, "overallBefore": ob, **({"after": sa, "overallAfter": oa} if sa else {})}
    ev["findings"] = {"before": fb, **({"after": fa} if fa else {})}
out = ROOT / "web" / "public" / "evidence.json"
out.write_text(json.dumps(ev, indent=1), encoding="utf-8")
print(json.dumps(ev, indent=1))
