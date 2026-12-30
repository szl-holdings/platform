#!/usr/bin/env python3
"""
READINESS-DR (disaster recovery) executor.

For each flagship with GET <base>/unay/dump:
  1. Validate a non-empty UTF-8 NDJSON response of unique key/value records.
  2. Load those records into fresh in-memory SQLite and compare every row.
  3. Archive only validated bytes privately and restore the exact revision again.
  4. Publish a separate receipt and fail the job for incomplete coverage.

This checks only the supplied key/value records' local SQLite round-trip.
It does not establish source completeness, authenticity, LMDB recovery, or
production disaster recovery. Binary LMDB exports are not supported here.

Emits backup-and-restore proof receipts (signed). Flagships without an Unay
endpoint are reported SKIPPED (honest), never GREEN.

Author: Yachay <yachay@szlholdings.dev>
"""
from __future__ import annotations

import contextlib
import datetime as dt
import hashlib
import http.client
import json
import os
import sqlite3
import sys
import urllib.error
import urllib.request

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "_lib"))
import dr_archive  # noqa: E402
import khipu  # noqa: E402

AGENT = "readiness-dr"


def fetch(url: str, timeout: float = 20.0) -> bytes | None:
    try:
        with urllib.request.urlopen(url, timeout=timeout) as resp:
            if 200 <= resp.status < 300:
                return resp.read()
    except urllib.error.HTTPError as exc:
        if exc.code == 404:
            return None
        raise
    raise OSError("unexpected dump response")


def _unique_json_object(pairs: list[tuple[str, object]]) -> dict:
    obj = {}
    for key, value in pairs:
        if key in obj:
            raise ValueError("duplicate JSON field")
        obj[key] = value
    return obj


def _reject_nonfinite(value: str) -> None:
    raise ValueError("non-finite JSON number")


def restore_proof(dump: bytes) -> dict:
    """Validate supplied NDJSON key/value records and round-trip all in SQLite."""
    try:
        text = dump.decode("utf-8")
    except UnicodeDecodeError:
        return {"restored": False, "reason": "dump is not valid UTF-8"}

    rows = []
    keys = set()
    for line_number, line in enumerate(text.split("\n"), start=1):
        line = line.strip(" \t\r")
        if not line:
            continue
        try:
            obj = json.loads(line, object_pairs_hook=_unique_json_object,
                             parse_constant=_reject_nonfinite)
        except (ValueError, RecursionError):
            return {"restored": False, "reason": "invalid JSON record", "line": line_number}
        if not isinstance(obj, dict) or not isinstance(obj.get("key"), str) \
                or not obj["key"] or "value" not in obj:
            return {"restored": False, "reason": "record requires a nonempty string key and value field",
                    "line": line_number}
        if obj["key"] in keys:
            return {"restored": False, "reason": "duplicate record key", "line": line_number}
        try:
            value = json.dumps(obj["value"], sort_keys=True, allow_nan=False)
        except (ValueError, RecursionError):
            return {"restored": False, "reason": "invalid JSON value", "line": line_number}
        keys.add(obj["key"])
        rows.append((obj["key"], value))
    if not rows:
        return {"restored": False, "reason": "empty dump"}
    try:
        with contextlib.closing(sqlite3.connect(":memory:")) as con:
            con.execute("CREATE TABLE unay(k TEXT PRIMARY KEY, v TEXT NOT NULL)")
            con.executemany("INSERT INTO unay(k, v) VALUES(?, ?)", rows)
            con.commit()
            restored = con.execute("SELECT k, v FROM unay ORDER BY k").fetchall()
    except (sqlite3.Error, UnicodeError):
        return {"restored": False, "reason": "SQLite restore failed"}
    if restored != sorted(rows):
        return {"restored": False, "reason": "SQLite key/value integrity mismatch",
                "expected_rows": len(rows), "observed_rows": len(restored)}
    return {"restored": True, "rows": len(restored),
            "verified_rows": len(restored), "restore_target": "in-memory SQLite"}


def dr_flagship(fl: dict) -> dict:
    base = khipu.flagship_url(fl)
    if not base:
        return {"flagship": fl["name"], "verdict": "SKIPPED",
                "reason": f"{fl['url_env']} not set"}
    base = base.rstrip("/")
    try:
        dump = fetch(f"{base}/unay/dump")
    except (OSError, ValueError, http.client.HTTPException):
        return {"flagship": fl["name"], "verdict": "RED", "reason": "dump fetch failed"}
    if dump is None:
        return {"flagship": fl["name"], "verdict": "SKIPPED", "reason": "dump endpoint returned 404"}
    proof = restore_proof(dump)
    upload = archive(fl["name"], dump, proof) if proof["restored"] else None
    return {"flagship": fl["name"], "verdict": "GREEN" if upload and upload.get("verified") is True else "RED",
            "dump_bytes": len(dump), "readable": bool(dump), "restore_proof": proof, "upload": upload}


def archive(name: str, dump: bytes, proof: dict) -> dict:
    ts = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H-%M-%SZ")
    path = f"dr-dumps/{name}/{ts}.ndjson"
    result = {"uploaded": False, "verified": False, "storage": dr_archive.STORAGE,
              "path": path, "bytes": len(dump), "sha256": hashlib.sha256(dump).hexdigest()}
    try:
        api = dr_archive.private_client()
        commit = api.upload_file(path_or_fileobj=dump, path_in_repo=path,
                                 repo_id=dr_archive.DATASET, repo_type="dataset",
                                 commit_message=f"DR dump {name} {ts}")
        result["uploaded"] = True
        revision = commit.oid
        stored = dr_archive.readback(api, path, revision)
        if stored != dump or restore_proof(stored) != proof:
            return {**result, "reason": "archive integrity mismatch"}
        return {**result, "revision": revision, "verified": True}
    except Exception:
        # The public receipt must not contain SDK diagnostics, URLs or record contents.
        return {**result, "reason": "private archive write or readback failed"}


def verified(row: dict) -> bool:
    proof, upload = row.get("restore_proof") or {}, row.get("upload") or {}
    return (row.get("verdict") == "GREEN" and proof.get("restored") is True
            and type(proof.get("rows")) is int and proof["rows"] > 0
            and type(proof.get("verified_rows")) is int and proof["verified_rows"] == proof["rows"]
            and upload.get("uploaded") is True and upload.get("verified") is True)


def main() -> int:
    out = [dr_flagship(fl) for fl in khipu.FLAGSHIPS]
    count = sum(verified(row) for row in out)
    complete = bool(out) and count == len(out) == len({row["flagship"] for row in out})
    payload = {"flagships": out, "verified_backups": count,
               "meta_verdict": "GREEN" if complete else "RED"}
    khipu.emit(AGENT, payload)
    # Always emit the failures before enforcing the publication and coverage gates.
    uploads = [row.get("upload") or {"uploaded": False, "reason": "archive missing"}
               for row in out if (row.get("restore_proof") or {}).get("restored") is True]
    khipu.require_published(uploads, what="DR dump")
    return 0 if complete else 1


if __name__ == "__main__":
    raise SystemExit(main())
