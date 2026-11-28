"""Responder API: list reports, get one, update status. Protected by the Cognito authorizer."""
import json
import time

from boto3.dynamodb.conditions import Key

from common import REPORTS_TABLE, ddb, from_ddb, presign_get, response

table = ddb.Table(REPORTS_TABLE)
PRIORITY_RANK = {"P1": 0, "P2": 1, "P3": 2, "P4": 3}
STATUSES = {"TRIAGED", "ACKNOWLEDGED", "DISPATCHED", "RESOLVED"}


def handler(event, _context):
    method = event["httpMethod"]
    report_id = (event.get("pathParameters") or {}).get("id")
    if method == "GET" and not report_id:
        return list_reports(event)
    if method == "GET":
        return get_report(report_id)
    if method == "PATCH":
        return update_report(report_id, json.loads(event.get("body") or "{}"), event)
    return response(405, {"message": "method not allowed"})


def list_reports(event):
    """Query the time-ordered `byFeed` index (no full-table Scan). Clients pass `since` for incremental polling."""
    qs = event.get("queryStringParameters") or {}
    now = int(time.time() * 1000)
    since = max(int(qs.get("since") or 0), now - 24 * 3600 * 1000)
    items, kwargs = [], {"IndexName": "byFeed", "ScanIndexForward": False,
                         "KeyConditionExpression": Key("feed").eq("all") & Key("createdAtMs").gte(since)}
    while len(items) < 3000:
        page = table.query(**kwargs)
        items.extend(page["Items"])
        if "LastEvaluatedKey" not in page:
            break
        kwargs["ExclusiveStartKey"] = page["LastEvaluatedKey"]
    items = [from_ddb(i) for i in items]
    items.sort(key=lambda r: (PRIORITY_RANK.get(r.get("priority"), 9), -r.get("createdAtMs", 0)))
    slim = [{k: r.get(k) for k in (
        "reportId", "createdAtMs", "status", "priority", "category", "peopleCount", "summary",
        "location", "address", "assignedTeam", "language", "lifeThreat", "photoKey", "vulnerable",
        "recommendedUnit", "source", "needsReview", "triageEngine")} for r in items]
    return response(200, {"reports": slim, "count": len(slim), "serverTimeMs": now})


def get_report(report_id):
    item = table.get_item(Key={"reportId": report_id}).get("Item")
    if not item:
        return response(404, {"message": "not found"})
    r = from_ddb(item)
    r["photoUrl"] = presign_get(r.get("photoKey"))
    r["audioUrl"] = presign_get(r.get("audioKey"))
    r["replyAudioUrl"] = presign_get(f"replies/{report_id}.mp3")
    return response(200, r)


def update_report(report_id, body, event):
    status = body.get("status")
    if status not in STATUSES:
        return response(400, {"message": f"status must be one of {sorted(STATUSES)}"})
    claims = ((event.get("requestContext") or {}).get("authorizer") or {}).get("claims") or {}
    table.update_item(
        Key={"reportId": report_id},
        UpdateExpression="SET #s = :s, updatedAtMs = :t, updatedBy = :u",
        ExpressionAttributeNames={"#s": "status"},
        ExpressionAttributeValues={":s": status, ":t": int(time.time() * 1000), ":u": claims.get("email", "responder")},
    )
    return response(200, {"reportId": report_id, "status": status})
