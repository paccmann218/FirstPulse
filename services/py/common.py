"""Shared helpers for FirstSignal Lambda functions."""
import json
import os
import secrets
import time
from decimal import Decimal

import boto3

REGION = os.environ.get("AWS_REGION", "us-east-1")

ddb = boto3.resource("dynamodb")
s3 = boto3.client("s3")

REPORTS_TABLE = os.environ.get("REPORTS_TABLE", "")
MEDIA_BUCKET = os.environ.get("MEDIA_BUCKET", "")

CORS_HEADERS = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type,Authorization",
    "Access-Control-Allow-Methods": "GET,POST,PATCH,OPTIONS",
}

_CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"


def new_report_id() -> str:
    """Time-sortable id (ULID-style, 26 chars)."""
    ms = int(time.time() * 1000)
    t = ""
    for _ in range(10):
        t = _CROCKFORD[ms % 32] + t
        ms //= 32
    r = "".join(secrets.choice(_CROCKFORD) for _ in range(16))
    return t + r


def now_iso() -> str:
    return time.strftime("%Y-%m-%dT%H:%M:%S", time.gmtime()) + f".{int(time.time() * 1000) % 1000:03d}Z"


def to_ddb(value):
    """Convert floats to Decimal recursively for DynamoDB."""
    if isinstance(value, float):
        return Decimal(str(value))
    if isinstance(value, dict):
        return {k: to_ddb(v) for k, v in value.items() if v is not None}
    if isinstance(value, list):
        return [to_ddb(v) for v in value]
    return value


def from_ddb(value):
    if isinstance(value, Decimal):
        return int(value) if value == value.to_integral_value() else float(value)
    if isinstance(value, dict):
        return {k: from_ddb(v) for k, v in value.items()}
    if isinstance(value, list):
        return [from_ddb(v) for v in value]
    return value


def response(status: int, body) -> dict:
    return {"statusCode": status, "headers": {**CORS_HEADERS, "Content-Type": "application/json"},
            "body": json.dumps(body, default=str)}


def presign_get(key: str | None, expires: int = 3600) -> str | None:
    if not key:
        return None
    return s3.generate_presigned_url("get_object", Params={"Bucket": MEDIA_BUCKET, "Key": key}, ExpiresIn=expires)
