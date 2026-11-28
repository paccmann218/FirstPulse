"""Scheduled self-healing (EventBridge Scheduler, every 2 minutes).

Finds reports that were accepted but are still RECEIVED (stuck) or PROVISIONAL (rules-based triage while the AI tier
was throttled) and puts them back on the right SQS lane so the model re-triages them once capacity returns.
"""
import json
import os
import time

import boto3
from boto3.dynamodb.conditions import Attr, Key

table = boto3.resource("dynamodb").Table(os.environ["REPORTS_TABLE"])
sqs = boto3.client("sqs")
CRITICAL_QUEUE = os.environ["CRITICAL_QUEUE_URL"]
STANDARD_QUEUE = os.environ["STANDARD_QUEUE_URL"]
STUCK_AFTER_MS = int(os.environ.get("STUCK_AFTER_MS", "300000"))


def handler(_event, _context):
    now = int(time.time() * 1000)
    since = now - 6 * 3600 * 1000
    items, kw = [], {"IndexName": "byFeed", "KeyConditionExpression": Key("feed").eq("all") & Key("createdAtMs").gte(since),
                     "FilterExpression": Attr("status").is_in(["PROVISIONAL", "RECEIVED"])}
    while True:
        page = table.query(**kw)
        items.extend(page["Items"])
        if "LastEvaluatedKey" not in page:
            break
        kw["ExclusiveStartKey"] = page["LastEvaluatedKey"]
    sent = {"critical": 0, "standard": 0}
    for it in items:
        if it.get("status") == "RECEIVED" and now - int(it.get("createdAtMs", now)) < STUCK_AFTER_MS:
            continue  # normal in-flight work, not stuck
        lane = "critical" if it.get("lifeThreat") or it.get("priority") == "P1" else "standard"
        sqs.send_message(QueueUrl=CRITICAL_QUEUE if lane == "critical" else STANDARD_QUEUE,
                         MessageBody=json.dumps({"reportId": it["reportId"], "lane": lane, "retriage": True}))
        sent[lane] += 1
    print(json.dumps({"msg": "retriage sweep", "candidates": len(items), **sent}))
    return sent
