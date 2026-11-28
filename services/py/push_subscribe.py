"""POST /push/subscribe — register a responder device (phone -> Galaxy Watch) for a team's wrist alerts."""
import json
import os
import time

from common import ddb, response

table = ddb.Table(os.environ["SUBSCRIPTIONS_TABLE"])
TEAMS = set(os.environ.get("TEAM_IDS", "").split(",")) | {"all"}


def handler(event, _context):
    body = json.loads(event.get("body") or "{}")
    team = body.get("team")
    sub = body.get("subscription") or {}
    if team not in TEAMS or not sub.get("endpoint") or not (sub.get("keys") or {}).get("p256dh"):
        return response(400, {"message": "team and a valid PushSubscription are required"})
    claims = ((event.get("requestContext") or {}).get("authorizer") or {}).get("claims") or {}
    table.put_item(Item={
        "team": team,
        "endpoint": sub["endpoint"],
        "keys": {"p256dh": sub["keys"]["p256dh"], "auth": sub["keys"]["auth"]},
        "label": (body.get("label") or "device")[:60],
        "owner": claims.get("email", "responder"),
        "createdAtMs": int(time.time() * 1000),
    })
    return response(200, {"subscribed": True, "team": team})
