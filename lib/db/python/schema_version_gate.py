#!/usr/bin/env python3
"""Fail-closed schema version gate for service boot/deploy (STAGED).

Target: szl-holdings/platform PostgreSQL layer.
  drizzle tracker : drizzle.__drizzle_migrations (hash = sha256(file bytes), created_at = journal "when")
  manual tracker  : public.__manual_migrations  (filename, checksum = sha256(file text))

The gate compares the database trackers with a contract manifest shipped with
the service (contracts/schema_contract_manifest.json). It never writes.

Result codes (first failing code wins, checked in this order):
  SCHEMA_MANIFEST_INVALID    manifest unreadable, bad hash, or file on disk differs from manifest
  SCHEMA_TRACKER_MISSING     drizzle or manual tracker table absent
  SCHEMA_CHECKSUM_MISMATCH   an applied migration's recorded checksum differs from the contract
  SCHEMA_BEHIND              one or more contract migrations are not applied (pending)
  SCHEMA_UNKNOWN_AHEAD       database has applied migrations the contract does not know
  SCHEMA_OK                  exact match

Exit status: 0 only for SCHEMA_OK; 3 for any failure (fail closed).

Database access uses the psql client (no Python driver dependency). Connection
comes from libpq environment variables (PGHOST, PGPORT, PGUSER, PGDATABASE,
PGSERVICE). Passwords, if any, stay in PGPASSWORD / ~/.pgpass and are never
printed by this module.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import subprocess
import sys
from dataclasses import dataclass, field
from typing import Any

OK = "SCHEMA_OK"
MANIFEST_INVALID = "SCHEMA_MANIFEST_INVALID"
TRACKER_MISSING = "SCHEMA_TRACKER_MISSING"
CHECKSUM_MISMATCH = "SCHEMA_CHECKSUM_MISMATCH"
BEHIND = "SCHEMA_BEHIND"
UNKNOWN_AHEAD = "SCHEMA_UNKNOWN_AHEAD"


class GateError(Exception):
    def __init__(self, code: str, detail: str):
        super().__init__(f"{code}: {detail}")
        self.code = code
        self.detail = detail


@dataclass
class GateResult:
    ok: bool
    code: str
    contract_id: str | None = None
    contract_sha256: str | None = None
    pending: list[str] = field(default_factory=list)
    mismatched: list[dict[str, Any]] = field(default_factory=list)
    unknown_applied: list[dict[str, Any]] = field(default_factory=list)
    missing_trackers: list[str] = field(default_factory=list)
    detail: str = ""

    def to_dict(self) -> dict[str, Any]:
        return {
            "ok": self.ok,
            "code": self.code,
            "contract_id": self.contract_id,
            "contract_sha256": self.contract_sha256,
            "pending": self.pending,
            "mismatched": self.mismatched,
            "unknown_applied": self.unknown_applied,
            "missing_trackers": self.missing_trackers,
            "detail": self.detail,
            "fail_closed": True,
        }


def sha256_file(path: str) -> str:
    with open(path, "rb") as fh:
        return hashlib.sha256(fh.read()).hexdigest()


def load_manifest(path: str, repo_root: str | None = None) -> tuple[dict[str, Any], str]:
    try:
        with open(path, "rb") as fh:
            raw = fh.read()
        manifest = json.loads(raw.decode("utf-8"))
    except (OSError, ValueError) as exc:
        raise GateError(MANIFEST_INVALID, f"cannot read manifest: {exc.__class__.__name__}")
    for key in ("contract_id", "drizzle", "manual"):
        if key not in manifest:
            raise GateError(MANIFEST_INVALID, f"manifest missing {key}")
    for stream in ("drizzle", "manual"):
        for entry in manifest[stream]:
            if not entry.get("sha256") or len(entry["sha256"]) != 64:
                raise GateError(MANIFEST_INVALID, f"bad sha256 in {stream} entry {entry}")
            if repo_root:
                fp = os.path.join(repo_root, entry["path"])
                if not os.path.isfile(fp):
                    raise GateError(MANIFEST_INVALID, f"contract file missing on disk: {entry['path']}")
                if sha256_file(fp) != entry["sha256"]:
                    raise GateError(MANIFEST_INVALID, f"contract file differs from manifest: {entry['path']}")
    return manifest, hashlib.sha256(raw).hexdigest()


def psql_json(sql: str, timeout: int = 15) -> Any:
    """Run one read-only statement and return its single JSON value."""
    cmd = ["psql", "-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1", "-c",
           "SET default_transaction_read_only = on", "-c", sql]
    env = dict(os.environ)
    env.setdefault("PGCONNECT_TIMEOUT", "5")
    proc = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout, env=env)
    if proc.returncode != 0:
        # Do not echo connection strings; psql errors do not include passwords.
        raise GateError(TRACKER_MISSING, "database query failed: " + proc.stderr.strip().splitlines()[-1][:200]
                        if proc.stderr.strip() else "database query failed")
    out = proc.stdout.strip()
    return json.loads(out) if out else None


def read_db_state() -> dict[str, Any]:
    # Step 1: tracker existence only. A statement that names a missing table
    # fails at parse/plan time even inside a CASE branch, so the table reads
    # are issued separately and only for trackers that exist.
    exists = psql_json(
        "SELECT json_build_object("
        "'drizzle_tracker', to_regclass('drizzle.__drizzle_migrations') IS NOT NULL,"
        "'manual_tracker', to_regclass('public.__manual_migrations') IS NOT NULL)"
    )
    state: dict[str, Any] = {
        "drizzle_tracker": bool(exists.get("drizzle_tracker")),
        "manual_tracker": bool(exists.get("manual_tracker")),
        "drizzle": [],
        "manual": [],
    }
    if state["drizzle_tracker"]:
        state["drizzle"] = psql_json(
            "SELECT COALESCE(json_agg(json_build_object('hash', hash, 'when', created_at)), '[]'::json)"
            " FROM drizzle.__drizzle_migrations"
        )
    if state["manual_tracker"]:
        state["manual"] = psql_json(
            "SELECT COALESCE(json_agg(json_build_object('filename', filename, 'checksum', checksum)), '[]'::json)"
            " FROM public.__manual_migrations"
        )
    return state


def evaluate(manifest: dict[str, Any], manifest_sha: str, db: dict[str, Any]) -> GateResult:
    res = GateResult(ok=False, code=BEHIND, contract_id=manifest["contract_id"], contract_sha256=manifest_sha)
    if not db.get("drizzle_tracker"):
        res.missing_trackers.append("drizzle.__drizzle_migrations")
    if not db.get("manual_tracker"):
        res.missing_trackers.append("public.__manual_migrations")
    if res.missing_trackers:
        res.code = TRACKER_MISSING
        res.detail = "migration tracker missing; refuse to serve"
        return res

    applied_drizzle = list(db.get("drizzle") or [])
    applied_hashes = {r["hash"] for r in applied_drizzle}
    expected_hashes = {e["sha256"] for e in manifest["drizzle"]}
    when_to_expected: dict[int, list[dict[str, Any]]] = {}
    for e in manifest["drizzle"]:
        when_to_expected.setdefault(int(e["journal_when"]), []).append(e)

    for e in manifest["drizzle"]:
        if e["sha256"] in applied_hashes:
            continue
        # Not applied under its contract hash. If a row exists at the same journal
        # "when" whose hash is not any contract hash for that "when", the applied
        # file content drifted.
        same_when = [r for r in applied_drizzle if r["when"] is not None and int(r["when"]) == int(e["journal_when"])]
        expected_same_when = {x["sha256"] for x in when_to_expected[int(e["journal_when"])]}
        foreign = [r for r in same_when if r["hash"] not in expected_same_when]
        if foreign:
            res.mismatched.append({"stream": "drizzle", "file": e["path"], "expected": e["sha256"],
                                   "applied": foreign[0]["hash"]})
        else:
            res.pending.append(e["path"])

    applied_manual = {r["filename"]: r["checksum"] for r in (db.get("manual") or [])}
    expected_manual = set()
    for e in manifest["manual"]:
        expected_manual.add(e["filename"])
        got = applied_manual.get(e["filename"])
        if got is None:
            res.pending.append(e["path"])
        elif got != e["sha256"]:
            res.mismatched.append({"stream": "manual", "file": e["path"], "expected": e["sha256"], "applied": got})

    for r in applied_drizzle:
        if r["hash"] not in expected_hashes:
            # Already reported as a mismatch if it sits at an expected "when".
            if not any(m["applied"] == r["hash"] for m in res.mismatched):
                res.unknown_applied.append({"stream": "drizzle", "hash": r["hash"], "when": r["when"]})
    for fn, cs in applied_manual.items():
        if fn not in expected_manual:
            res.unknown_applied.append({"stream": "manual", "filename": fn, "checksum": cs})

    if res.mismatched:
        res.code = CHECKSUM_MISMATCH
        res.detail = "applied migration checksum differs from contract"
    elif res.pending:
        res.code = BEHIND
        res.detail = "contract migrations pending"
    elif res.unknown_applied and not manifest.get("allow_unknown_ahead", False):
        res.code = UNKNOWN_AHEAD
        res.detail = "database has migrations unknown to this service contract"
    else:
        res.ok = True
        res.code = OK
        res.detail = "schema matches contract"
    return res


def check_schema_version(manifest_path: str, repo_root: str | None = None) -> GateResult:
    """Call on boot/deploy BEFORE serving requests. Never raises for a failed
    check; returns a structured result. Any unexpected error is a failure."""
    try:
        manifest, sha = load_manifest(manifest_path, repo_root)
    except GateError as exc:
        return GateResult(ok=False, code=exc.code, detail=exc.detail)
    try:
        db = read_db_state()
    except GateError as exc:
        return GateResult(ok=False, code=exc.code, contract_id=manifest["contract_id"],
                          contract_sha256=sha, detail=exc.detail)
    except Exception as exc:  # timeout, json error, missing psql
        return GateResult(ok=False, code=TRACKER_MISSING, contract_id=manifest["contract_id"],
                          contract_sha256=sha, detail=f"database unreachable: {exc.__class__.__name__}")
    return evaluate(manifest, sha, db)


def require_schema_version(manifest_path: str, repo_root: str | None = None) -> GateResult:
    """Raise GateError unless the schema matches. Use in app startup."""
    result = check_schema_version(manifest_path, repo_root)
    if not result.ok:
        raise GateError(result.code, result.detail)
    return result


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Fail-closed schema version gate")
    ap.add_argument("--manifest", required=True)
    ap.add_argument("--repo-root", default=None, help="verify contract files on disk against manifest")
    args = ap.parse_args(argv)
    result = check_schema_version(args.manifest, args.repo_root)
    print(json.dumps(result.to_dict(), sort_keys=True))
    return 0 if result.ok else 3


if __name__ == "__main__":
    sys.exit(main())
