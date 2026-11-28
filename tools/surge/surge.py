"""Surge Lab load generator: replay a disaster-scale burst of citizen reports against a FirstSignal stage.

Client behaviour mirrors a real phone: 10 s timeout, and if the report doesn't go through the person taps
Send again (up to 2 retries, 2 s apart). The same clientReportId is reused on retries, as the real app does.

  uv run --no-project --with httpx --with rich --with boto3 python tools/surge/surge.py --stage before
"""
import argparse
import asyncio
import json
import sys
import time
from collections import Counter, deque
from pathlib import Path

import httpx
from rich.console import Console
from rich.live import Live
from rich.panel import Panel
from rich.table import Table
from rich.text import Text

sys.path.insert(0, str(Path(__file__).parent))
from scenario import build  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
TIMEOUT_S = 10.0
RETRIES = 2
RETRY_GAP_S = 2.0


def api_url(stage: str) -> str:
    out = json.loads((ROOT / "evidence" / stage / "stack-outputs.json").read_text())
    stack = next(iter(out.values()))
    return stack["ApiUrl"].rstrip("/")


class Stats:
    def __init__(self, n):
        self.n = n
        self.started = 0
        self.attempts = 0
        self.ok = set()
        self.gave_up = set()
        self.codes = Counter()
        self.lat = deque(maxlen=400)
        self.per_sec = Counter()
        self.ok_per_sec = Counter()
        self.fail_per_sec = Counter()
        self.t0 = time.time()


async def send_one(client, url, run_id, item, stats: Stats, log):
    await asyncio.sleep(max(0.0, item["t"] - (time.time() - stats.t0)))
    stats.started += 1
    body = {**item["body"], "runId": run_id, "scenarioId": item["scenarioId"],
            "clientReportId": f"{run_id}-{item['scenarioId']}"}
    for attempt in range(RETRIES + 1):
        t = time.time()
        sec = int(t - stats.t0)
        stats.attempts += 1
        stats.per_sec[sec] += 1
        code, rid, err = None, None, None
        try:
            r = await client.post(f"{url}/reports", json=body, timeout=TIMEOUT_S)
            code = r.status_code
            if 200 <= code < 300:
                rid = (r.json() if r.content else {}).get("reportId") or body["clientReportId"]
        except httpx.TimeoutException:
            code, err = "timeout", "timeout"
        except httpx.HTTPError as e:
            code, err = "neterr", type(e).__name__
        dt = time.time() - t
        stats.codes[str(code)] += 1
        log.write(json.dumps({"scenarioId": item["scenarioId"], "attempt": attempt, "sentAt": t, "latency": round(dt, 3),
                              "status": code, "reportId": rid, "critical": item["critical"], "err": err}) + "\n")
        if rid:
            stats.ok.add(item["scenarioId"])
            stats.lat.append(dt)
            stats.ok_per_sec[sec] += 1
            return
        stats.fail_per_sec[sec] += 1
        if attempt < RETRIES:
            await asyncio.sleep(RETRY_GAP_S)
    stats.gave_up.add(item["scenarioId"])


def render(stats: Stats, stage: str, run_id: str) -> Panel:
    el = time.time() - stats.t0
    t = Table.grid(padding=(0, 3))
    t.add_column(justify="right", style="bold")
    t.add_column()
    acc = len(stats.ok)
    t.add_row("elapsed", f"{el:6.1f} s")
    t.add_row("citizens reporting", f"{stats.started:5d} / {stats.n}")
    t.add_row("requests sent", f"{stats.attempts:5d}  (incl. people re-tapping Send)")
    t.add_row(Text("accepted", style="green"), Text(f"{acc:5d}", style="green"))
    t.add_row(Text("gave up", style="red"), Text(f"{len(stats.gave_up):5d}", style="red"))
    codes = "  ".join(f"{k}:{v}" for k, v in sorted(stats.codes.items()))
    t.add_row("responses", codes)
    if stats.lat:
        lat = sorted(stats.lat)
        t.add_row("latency p50/p95", f"{lat[len(lat) // 2]:.2f} s / {lat[int(len(lat) * .95) - 1]:.2f} s")
    # sparkline of failures per second
    secs = range(max(0, int(el) - 59), int(el) + 1)
    blocks = " ▁▂▃▄▅▆▇█"
    mx = max([stats.per_sec[s] for s in secs] + [1])
    ok_line = "".join(blocks[min(8, round(stats.ok_per_sec[s] / mx * 8))] for s in secs)
    fail_line = "".join(blocks[min(8, round(stats.fail_per_sec[s] / mx * 8))] for s in secs)
    t.add_row(Text("ok/s", style="green"), Text(ok_line, style="green"))
    t.add_row(Text("fail/s", style="red"), Text(fail_line, style="red"))
    return Panel(t, title=f"[b]FirstSignal Surge Lab[/b] · stage [b]{stage}[/b] · run {run_id}", border_style="red" if stats.gave_up else "green")


async def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--stage", required=True, choices=["before", "after"])
    ap.add_argument("--n", type=int, default=1200)
    ap.add_argument("--duration", type=float, default=120)
    ap.add_argument("--seed", type=int, default=2017)
    ap.add_argument("--run-id", default=None)
    a = ap.parse_args()

    url = api_url(a.stage)
    run_id = a.run_id or f"{a.stage}-{time.strftime('%m%d-%H%M%S')}"
    scenario = build(a.n, a.duration, a.seed)
    out_dir = ROOT / "evidence" / a.stage / "surge" / run_id
    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / "scenario.json").write_text(json.dumps(scenario, ensure_ascii=False))
    stats = Stats(len(scenario))
    console = Console()
    limits = httpx.Limits(max_connections=800, max_keepalive_connections=200)
    with open(out_dir / "attempts.jsonl", "w") as log, Live(render(stats, a.stage, run_id), console=console, refresh_per_second=4) as live:
        async with httpx.AsyncClient(limits=limits, http2=False) as client:
            stats.t0 = time.time()
            tasks = [asyncio.create_task(send_one(client, url, run_id, it, stats, log)) for it in scenario]
            while not all(t.done() for t in tasks):
                live.update(render(stats, a.stage, run_id))
                await asyncio.sleep(0.25)
            live.update(render(stats, a.stage, run_id))
    meta = {"runId": run_id, "stage": a.stage, "apiUrl": url, "n": a.n, "duration": a.duration, "seed": a.seed,
            "startedAt": stats.t0, "accepted": len(stats.ok), "gaveUp": len(stats.gave_up), "attempts": stats.attempts,
            "codes": dict(stats.codes), "client": {"timeoutS": TIMEOUT_S, "retries": RETRIES, "retryGapS": RETRY_GAP_S}}
    (out_dir / "run.json").write_text(json.dumps(meta, indent=1))
    console.print(f"[b]run saved:[/b] {out_dir}")


if __name__ == "__main__":
    asyncio.run(main())
