#!/usr/bin/env python3
"""Read-only freshness/metadata check for the existing encrypted Platform backup."""
from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import tempfile
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable

MAX_MANIFEST_BYTES = 8 * 1024 * 1024
MANIFEST_KEY = re.compile(
    r"platform/(\d{4}/\d{2}/\d{2})/(platform-(\d{8}T\d{6}Z))/\2\.manifest\.json"
)
HASH = re.compile(r"[0-9a-f]{64}")


class Unavailable(ValueError):
    """Only fixed reason codes are returned to CI, never private metadata."""


def timestamp(value: Any) -> datetime:
    if not isinstance(value, str) or not value:
        raise Unavailable("TIMESTAMP_INVALID")
    try:
        result = datetime.fromisoformat(value.replace("Z", "+00:00"))
        if result.utcoffset() != timezone.utc.utcoffset(None):
            raise ValueError
        return result
    except (ValueError, OverflowError) as exc:
        raise Unavailable("TIMESTAMP_INVALID") from exc


def fresh(value: datetime, now: datetime, max_age: int, code: str) -> int:
    age = (now - value).total_seconds()
    if not 0 <= age <= max_age:
        raise Unavailable(code)
    return int(age)


def integer(value: Any) -> bool:
    return type(value) is int and value > 0


def object_metadata(row: Any) -> tuple[datetime, int, str]:
    if not isinstance(row, dict) or not integer(row.get("Size")):
        raise Unavailable("OBJECT_METADATA_INVALID")
    etag = row.get("ETag")
    if not isinstance(etag, str) or not re.fullmatch(r'"[0-9a-fA-F]+(?:-\d+)?"', etag):
        raise Unavailable("OBJECT_METADATA_INVALID")
    return timestamp(row.get("LastModified")), row["Size"], etag


@dataclass(frozen=True)
class Pair:
    name: str
    snapshot_second: datetime
    manifest_key: str
    artifact_key: str
    manifest: dict[str, Any]
    artifact: dict[str, Any]


def select_pair(listing: Any) -> Pair:
    if not isinstance(listing, dict) or listing.get("NextToken") or listing.get("NextContinuationToken"):
        raise Unavailable("LISTING_INCOMPLETE")
    if listing.get("IsTruncated") is True:
        raise Unavailable("LISTING_INCOMPLETE")
    contents = listing.get("Contents", [])
    if not isinstance(contents, list):
        raise Unavailable("LISTING_INVALID")
    by_key = {}
    for row in contents:
        if not isinstance(row, dict) or not isinstance(row.get("Key"), str):
            raise Unavailable("LISTING_INVALID")
        key = row["Key"]
        if key in by_key:
            raise Unavailable("LISTING_DUPLICATE_KEY")
        by_key[key] = row
    pairs = []
    for key, row in by_key.items():
        matched = MANIFEST_KEY.fullmatch(key)
        if not matched:
            continue
        day, name, stamp = matched.groups()
        try:
            datetime.strptime(day, "%Y/%m/%d")
            snapshot = datetime.strptime(stamp, "%Y%m%dT%H%M%SZ").replace(tzinfo=timezone.utc)
        except ValueError:
            raise Unavailable("BACKUP_KEY_INVALID")
        artifact_key = key.removesuffix(".manifest.json") + ".dump.age"
        if artifact_key in by_key:
            pairs.append(Pair(name, snapshot, key, artifact_key, row, by_key[artifact_key]))
    if not pairs:
        raise Unavailable("NO_COMPLETE_BACKUP_PAIR")
    latest = max(pair.snapshot_second for pair in pairs)
    newest = [pair for pair in pairs if pair.snapshot_second == latest]
    if len(newest) != 1:
        raise Unavailable("BACKUP_PAIR_AMBIGUOUS")
    return newest[0]


def unique_object(pairs: list[tuple[str, Any]]) -> dict[str, Any]:
    out: dict[str, Any] = {}
    for key, value in pairs:
        if key in out:
            raise Unavailable("JSON_DUPLICATE_MEMBER")
        out[key] = value
    return out


def decode(raw: bytes) -> Any:
    try:
        result = json.loads(raw, object_pairs_hook=unique_object)
        json.dumps(result, allow_nan=False)
        return result
    except (UnicodeError, ValueError, OverflowError, RecursionError) as exc:
        raise Unavailable("JSON_INVALID") from exc


def evaluate(pair: Pair, manifest: Any, artifact_head: Any, *, now: datetime,
             max_age: int) -> dict[str, int]:
    manifest_at, _, _ = object_metadata(pair.manifest)
    artifact_at, artifact_bytes, artifact_etag = object_metadata(pair.artifact)
    m_age = fresh(manifest_at, now, max_age, "MANIFEST_OBJECT_STALE_OR_FUTURE")
    a_age = fresh(artifact_at, now, max_age, "ARTIFACT_OBJECT_STALE_OR_FUTURE")
    if (not isinstance(manifest, dict) or manifest.get("format") != "szl-pg-backup/1"
            or manifest.get("name") != pair.name
            or manifest.get("artifact") != pair.name + ".dump.age"
            or not isinstance(manifest.get("encryption"), dict)
            or manifest["encryption"].get("tool") != "age"
            or not integer(manifest.get("ciphertext_bytes")) or manifest["ciphertext_bytes"] != artifact_bytes
            or not integer(manifest.get("plaintext_bytes"))
            or any(not isinstance(manifest.get(field), str) or not HASH.fullmatch(manifest[field])
                   for field in ("plaintext_sha256", "ciphertext_sha256"))):
        raise Unavailable("MANIFEST_BINDING_INVALID")
    snapshot = timestamp(manifest.get("snapshot_taken_at"))
    finish = timestamp(manifest.get("finished_at"))
    if snapshot.replace(microsecond=0) != pair.snapshot_second or finish < snapshot:
        raise Unavailable("MANIFEST_TIME_INVALID")
    snapshot_age = fresh(snapshot, now, max_age, "SNAPSHOT_STALE_OR_FUTURE")
    fresh(finish, now, max_age, "FINISH_STALE_OR_FUTURE")
    # Object timestamps are second-resolution. The data is uploaded before the manifest.
    if ((finish-artifact_at).total_seconds() >= 1 or artifact_at > manifest_at):
        raise Unavailable("UPLOAD_ORDER_INVALID")
    if not isinstance(artifact_head, dict):
        raise Unavailable("ARTIFACT_HEAD_INVALID")
    head_at, head_bytes, head_etag = object_metadata({
        "Size": artifact_head.get("ContentLength"),
        "LastModified": artifact_head.get("LastModified"),
        "ETag": artifact_head.get("ETag"),
    })
    if (head_at, head_bytes, head_etag) != (artifact_at, artifact_bytes, artifact_etag):
        raise Unavailable("ARTIFACT_CHANGED_AFTER_LIST")
    return {"snapshot_age_s": snapshot_age, "manifest_age_s": m_age, "artifact_age_s": a_age}


def run_aws(args: list[str]) -> Any:
    # Existing read/list credentials are inherited only by the AWS CLI.
    try:
        result = subprocess.run(["aws", "s3api", *args, "--output", "json"],
                                capture_output=True, timeout=90, check=True)
        return decode(result.stdout)
    except (OSError, subprocess.SubprocessError, Unavailable) as exc:
        raise Unavailable("R2_READ_UNAVAILABLE") from exc


def check(*, bucket: str, endpoint: str, run_at: str, now: datetime, max_age: int,
          aws: Callable[[list[str]], Any] = run_aws) -> dict[str, int]:
    if not bucket or not endpoint or type(max_age) is not int or max_age <= 0:
        raise Unavailable("CONFIG_INVALID")
    if not run_at:
        raise Unavailable("SUCCESSFUL_BACKUP_RUN_UNAVAILABLE")
    run_age = fresh(timestamp(run_at), now, max_age, "BACKUP_RUN_STALE_OR_FUTURE")
    common = ["--bucket", bucket, "--endpoint-url", endpoint]
    # AWS CLI auto-pagination is deliberately retained; do not limit results/pages.
    listing = aws(["list-objects-v2", *common, "--prefix", "platform/"])
    pair = select_pair(listing)
    manifest_at, manifest_size, manifest_etag = object_metadata(pair.manifest)
    artifact_at, _, _ = object_metadata(pair.artifact)
    fresh(manifest_at, now, max_age, "MANIFEST_OBJECT_STALE_OR_FUTURE")
    fresh(artifact_at, now, max_age, "ARTIFACT_OBJECT_STALE_OR_FUTURE")
    fresh(pair.snapshot_second, now, max_age, "SNAPSHOT_STALE_OR_FUTURE")
    if manifest_size > MAX_MANIFEST_BYTES:
        raise Unavailable("MANIFEST_TOO_LARGE")
    # Read only the small metadata manifest, never the encrypted dump.
    # The conditional GET prevents an unnoticed manifest replacement since listing.
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / "manifest.json"
        aws(["get-object", *common, "--key", pair.manifest_key,
             "--if-match", manifest_etag, "--range", f"bytes=0-{MAX_MANIFEST_BYTES-1}", str(path)])
        if not path.is_file() or path.stat().st_size != manifest_size:
            raise Unavailable("MANIFEST_SIZE_MISMATCH")
        manifest = decode(path.read_bytes())
    head = aws(["head-object", *common, "--key", pair.artifact_key])
    return {"successful_run_age_s":run_age, **evaluate(pair, manifest, head, now=now, max_age=max_age)}


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--run-at", default="")
    args = parser.parse_args()
    try:
        result = check(bucket=os.environ.get("BUCKET",""), endpoint=os.environ.get("ENDPOINT",""),
                       run_at=args.run_at, now=datetime.now(timezone.utc),
                       max_age=int(os.environ.get("MAX_AGE_SECONDS","93600")))
    except (ValueError, OSError) as exc:
        reason = str(exc) if isinstance(exc, Unavailable) else "CHECK_UNAVAILABLE"
        print("FAILED: "+reason)
        return 1
    print("PASS: fresh complete backup pair metadata; " + json.dumps(result, sort_keys=True))
    print("Scope: object metadata and manifest only; ciphertext integrity, decryption and restore not verified.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
