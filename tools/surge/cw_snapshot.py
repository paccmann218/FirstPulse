"""Snapshot CloudWatch graphs for a surge window as PNGs (GetMetricWidgetImage), plus the raw numbers.

  uv run --no-project --with boto3 python tools/surge/cw_snapshot.py <run_dir> [extra_minutes]
"""
import json
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

import boto3

ROOT = Path(__file__).resolve().parents[2]


def main(run_dir: Path, extra_min: int = 6):
    run = json.loads((run_dir / "run.json").read_text())
    out = next(iter(json.loads((ROOT / "evidence" / run["stage"] / "stack-outputs.json").read_text()).values()))
    s = boto3.Session(profile_name="homesafe", region_name="us-east-1")
    cw, lam = s.client("cloudwatch"), s.client("lambda")
    start = datetime.fromtimestamp(run["startedAt"] - 60, tz=timezone.utc)
    end = start + timedelta(minutes=4 + extra_min)
    fn = out.get("IntakeFunction")
    api_name = f"firstsignal-{run['stage']}-api"

    widgets = {
        "lambda-throttles": {
            "title": "Lambda: invocations vs throttles (account limit = 10 concurrent)",
            "metrics": [["AWS/Lambda", "Invocations", {"stat": "Sum", "color": "#1F9D6B", "label": "invocations (all functions)"}],
                        [".", "Throttles", {"stat": "Sum", "color": "#E5372B", "label": "throttled"}]],
        },
        "lambda-concurrency": {
            "title": "Lambda: concurrent executions (account)",
            "metrics": [["AWS/Lambda", "ConcurrentExecutions", {"stat": "Maximum", "color": "#0E1A2B"}]],
        },
        "api-errors": {
            "title": "API Gateway: requests vs 5XX",
            "metrics": [["AWS/ApiGateway", "Count", "ApiName", api_name, {"stat": "Sum", "color": "#2F6FEB", "label": "requests"}],
                        [".", "5XXError", ".", ".", {"stat": "Sum", "color": "#E5372B", "label": "5XX"}],
                        [".", "4XXError", ".", ".", {"stat": "Sum", "color": "#F2A33A", "label": "4XX"}]],
        },
        "bedrock-throttles": {
            "title": "Amazon Bedrock: invocations vs throttles",
            "metrics": [["AWS/Bedrock", "Invocations", {"stat": "Sum", "color": "#1F9D6B"}],
                        [".", "InvocationThrottles", {"stat": "Sum", "color": "#E5372B"}]],
        },
    }
    if fn:
        widgets["intake-errors"] = {
            "title": "Intake function: errors and duration",
            "metrics": [["AWS/Lambda", "Errors", "FunctionName", fn, {"stat": "Sum", "color": "#E5372B"}],
                        [".", "Throttles", ".", ".", {"stat": "Sum", "color": "#F2A33A"}],
                        [".", "Duration", ".", ".", {"stat": "p95", "yAxis": "right", "color": "#0E1A2B", "label": "p95 duration (ms)"}]],
        }
    snap = run_dir / "cloudwatch"
    snap.mkdir(exist_ok=True)
    for name, w in widgets.items():
        body = {"title": w["title"], "metrics": w["metrics"], "view": "timeSeries", "stacked": False, "period": 60,
                "region": "us-east-1", "start": start.isoformat(), "end": end.isoformat(), "width": 900, "height": 360,
                "legend": {"position": "bottom"}}
        img = cw.get_metric_widget_image(MetricWidget=json.dumps(body))["MetricWidgetImage"]
        (snap / f"{name}.png").write_bytes(img)
        print("saved", snap / f"{name}.png")

    def total(ns, metric, dims=None, stat="Sum"):
        r = cw.get_metric_statistics(Namespace=ns, MetricName=metric, Dimensions=dims or [], StartTime=start, EndTime=end,
                                     Period=60, Statistics=[stat])
        vals = [p[stat] for p in r["Datapoints"]]
        return (sum(vals) if stat == "Sum" else max(vals, default=0)) if vals else 0
    nums = {
        "window": [start.isoformat(), end.isoformat()],
        "lambdaInvocations": total("AWS/Lambda", "Invocations"),
        "lambdaThrottles": total("AWS/Lambda", "Throttles"),
        "lambdaMaxConcurrent": total("AWS/Lambda", "ConcurrentExecutions", stat="Maximum"),
        "apiRequests": total("AWS/ApiGateway", "Count", [{"Name": "ApiName", "Value": api_name}]),
        "api5xx": total("AWS/ApiGateway", "5XXError", [{"Name": "ApiName", "Value": api_name}]),
        "bedrockInvocations": total("AWS/Bedrock", "Invocations"),
        "bedrockThrottles": total("AWS/Bedrock", "InvocationThrottles"),
        "accountConcurrencyLimit": lam.get_account_settings()["AccountLimit"]["ConcurrentExecutions"],
    }
    (snap / "numbers.json").write_text(json.dumps(nums, indent=1))
    print(json.dumps(nums, indent=1))


if __name__ == "__main__":
    main(Path(sys.argv[1]), int(sys.argv[2]) if len(sys.argv) > 2 else 6)
