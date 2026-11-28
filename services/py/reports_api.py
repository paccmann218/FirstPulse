"""Responder API: list reports, get one, update status. Protected by the Cognito authorizer."""
import json
import time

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
    qs = event.get("queryStringParameters") or {}
    since = int(qs.get("since") or 0)
    items, kwargs = [], {}
    while True:
        page = table.scan(**kwargs)
        items.extend(page["Items"])
        if "LastEvaluatedKey" not in page:
            break
        kwargs["ExclusiveStartKey"] = page["LastEvaluatedKey"]
    items = [from_ddb(i) for i in items if int(i.get("createdAtMs", 0)) >= since]
    items.sort(key=lambda r: (PRIORITY_RANK.get(r.get("priority"), 9), -r.get("createdAtMs", 0)))
    slim = [{k: r.get(k) for k in (
        "reportId", "createdAt", "createdAtMs", "status", "priority", "category", "peopleCount", "summary",
        "location", "address", "assignedTeam", "language", "lifeThreat", "photoKey", "audioKey", "vulnerable",
        "recommendedUnit", "source")} for r in items]
    return response(200, {"reports": slim, "count": len(slim), "serverTimeMs": int(time.time() * 1000)})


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
