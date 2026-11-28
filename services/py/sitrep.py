"""POST /sitrep — AI situation report over recent reports (Amazon Bedrock, Amazon Nova Pro)."""
import json
import os
from collections import Counter

import boto3

from common import REPORTS_TABLE, ddb, from_ddb, response

bedrock = boto3.client("bedrock-runtime")
SITREP_MODEL = os.environ.get("SITREP_MODEL", "us.amazon.nova-pro-v1:0")
table = ddb.Table(REPORTS_TABLE)

PROMPT = """You are the planning officer in a hurricane emergency operations center.
Write a situation report for the incident commander from the citizen reports below.
Format (Markdown, max 220 words):
**Situation** (2 sentences) · **Hotspots** (bullets: area — what — how many people) ·
**Unassigned critical** (bullets with report ids) · **Resource asks** (bullets) · **Watch** (1 line).
Only use facts in the reports. Use exact counts."""


def handler(event, _context):
    items, kwargs = [], {}
    while True:
        page = table.scan(**kwargs)
        items.extend(page["Items"])
        if "LastEvaluatedKey" not in page:
            break
        kwargs["ExclusiveStartKey"] = page["LastEvaluatedKey"]
    reports = sorted((from_ddb(i) for i in items), key=lambda r: -r.get("createdAtMs", 0))[:120]
    if not reports:
        return response(200, {"sitrep": "No reports yet.", "counts": {}})
    counts = Counter(r.get("priority", "?") for r in reports)
    lines = [
        f"{r['reportId'][-6:]} | {r.get('priority')} | {r.get('category')} | people {r.get('peopleCount', 0)} | "
        f"{(r.get('address') or '')[:60]} | team {r.get('assignedTeam') or 'UNASSIGNED'} | status {r.get('status')} | "
        f"{(r.get('summary') or '')[:140]}"
        for r in reports
    ]
    resp = bedrock.converse(
        modelId=SITREP_MODEL,
        system=[{"text": PROMPT}],
        messages=[{"role": "user", "content": [{"text": f"Priority counts: {dict(counts)}\n\n" + "\n".join(lines)}]}],
        inferenceConfig={"maxTokens": 700, "temperature": 0.2},
    )
    text = "".join(b.get("text", "") for b in resp["output"]["message"]["content"])
    return response(200, {"sitrep": text, "counts": dict(counts), "basedOn": len(reports), "model": SITREP_MODEL})
