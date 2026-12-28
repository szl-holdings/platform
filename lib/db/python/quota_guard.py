#!/usr/bin/env python3
"""Service-boundary quota adapter (STAGED).

Calls the atomic PostgreSQL quota functions from migration
0151_evidence_factory_resource_quotas.sql. All limit checks and counter
updates happen inside the database under a per-tenant row lock
(SELECT ... FOR UPDATE on evidence_factory.tenant_quota_usage), so concurrent
requests cannot race past a limit.

Structured codes returned to the API layer:
  OK, IDEMPOTENT_REPLAY, QUOTA_EXCEEDED, TENANT_NOT_FOUND,
  RESERVATION_NOT_FOUND, RESERVATION_RELEASED, IDEMPOTENCY_CONFLICT,
  INVALID_ARGUMENT, DB_ERROR

Uses the psql client with bound variables (-v name=value, referenced as
:'name' so values are quoted as literals). Connection comes from libpq
environment variables; secrets are never printed.
"""
from __future__ import annotations

import json
import os
import subprocess
from dataclasses import dataclass
from typing import Any

QUOTA_EXCEEDED = "QUOTA_EXCEEDED"
TENANT_NOT_FOUND = "TENANT_NOT_FOUND"
DB_ERROR = "DB_ERROR"


@dataclass
class QuotaResult:
    ok: bool
    code: str
    reservation_id: str | None = None
    detail: str = ""

    def to_dict(self) -> dict[str, Any]:
        return {"ok": self.ok, "code": self.code, "reservation_id": self.reservation_id, "detail": self.detail}

    @property
    def http_status(self) -> int:
        if self.ok:
            return 200
        return {
            QUOTA_EXCEEDED: 429,
            TENANT_NOT_FOUND: 404,
            "RESERVATION_NOT_FOUND": 404,
            "RESERVATION_RELEASED": 409,
            "IDEMPOTENCY_CONFLICT": 409,
            "INVALID_ARGUMENT": 400,
        }.get(self.code, 503)


def _run(sql: str, params: dict[str, Any]) -> Any:
    cmd = ["psql", "-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1"]
    for k, v in params.items():
        cmd += ["-v", f"{k}={'NULL' if v is None else v}"]
    # psql interpolates :'name' only for scripts read from stdin/files, not -c.
    cmd += ["-f", "-"]
    env = dict(os.environ)
    env.setdefault("PGCONNECT_TIMEOUT", "5")
    proc = subprocess.run(cmd, input=sql + ";\n", capture_output=True, text=True, timeout=30, env=env)
    if proc.returncode != 0:
        msg = proc.stderr.strip().splitlines()[-1][:200] if proc.stderr.strip() else "psql failed"
        raise RuntimeError(msg)
    out = proc.stdout.strip()
    return json.loads(out) if out else None


def _nullint(name: str) -> str:
    return f"NULLIF(:'{name}', 'NULL')"


def reserve(tenant_id: str, idempotency_key: str, *, job_id: str | None = None,
            concurrent_jobs: int = 1, jobs: int = 1, compute_seconds: int = 0,
            artifact_bytes: int = 0) -> QuotaResult:
    sql = (
        "SELECT row_to_json(r) FROM evidence_factory.quota_reserve("
        ":'tenant', :'idem', " + _nullint("job") + ", "
        + _nullint("conc") + "::int, " + _nullint("jobs") + "::int, "
        + _nullint("comp") + "::bigint, " + _nullint("bytes") + "::bigint) r"
    )
    try:
        row = _run(sql, {"tenant": tenant_id, "idem": idempotency_key, "job": job_id,
                         "conc": concurrent_jobs, "jobs": jobs, "comp": compute_seconds,
                         "bytes": artifact_bytes})
    except Exception as exc:
        return QuotaResult(False, DB_ERROR, None, str(exc))
    return QuotaResult(bool(row["ok"]), row["code"], row.get("reservation_id"), row.get("detail") or "")


def commit(tenant_id: str, reservation_id: str, *, actual_compute_seconds: int | None = None,
           actual_artifact_bytes: int | None = None) -> QuotaResult:
    sql = (
        "SELECT row_to_json(r) FROM evidence_factory.quota_commit("
        ":'tenant', " + _nullint("rid") + "::uuid, "
        + _nullint("comp") + "::bigint, " + _nullint("bytes") + "::bigint) r"
    )
    try:
        row = _run(sql, {"tenant": tenant_id, "rid": reservation_id,
                         "comp": actual_compute_seconds, "bytes": actual_artifact_bytes})
    except Exception as exc:
        return QuotaResult(False, DB_ERROR, reservation_id, str(exc))
    return QuotaResult(bool(row["ok"]), row["code"], reservation_id, row.get("detail") or "")


def release(tenant_id: str, reservation_id: str) -> QuotaResult:
    sql = ("SELECT row_to_json(r) FROM evidence_factory.quota_release("
           ":'tenant', " + _nullint("rid") + "::uuid) r")
    try:
        row = _run(sql, {"tenant": tenant_id, "rid": reservation_id})
    except Exception as exc:
        return QuotaResult(False, DB_ERROR, reservation_id, str(exc))
    return QuotaResult(bool(row["ok"]), row["code"], reservation_id, row.get("detail") or "")
