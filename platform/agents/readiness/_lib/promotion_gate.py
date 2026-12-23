"""Exact-SHA promotion receipt: build, verify, replay, tamper, rollback target.

Issue szl-holdings/platform#1175. One deterministic artifact binds, for one
exact protected-main head:

* the source commit SHA, head tree, and dependency lock hashes;
* the exact CI workflow/run IDs and conclusions observed at that head;
* the Hugging Face runtime revision and manifest hash;
* the live liveness/build-identity/storage probe observations, recorded
  verbatim and never upgraded into readiness or production claims;
* the rollback target and its read-only verification;
* the generated-at timestamp and a freshness expiry;
* the owner approval state, which this module can record but never grant.

Fail-closed rules: a receipt missing any required field, carrying a stale or
contradictory field, or claiming a rung its evidence does not support is
invalid. Source-green is never runtime-ready, and no rung is ever derived
from HTTP liveness alone. There is deliberately no way to build a PROMOTED
receipt here: promotion requires a separately verified offline owner
decision, which the executor can never fabricate or hold.

Pure stdlib. No network in this module; executors fetch evidence and pass it
in, and tests run fully offline.
"""
from __future__ import annotations

import datetime as dt
import hashlib
import json
import re
from typing import Any, Mapping

SCHEMA = "szl.promotion-receipt/v1"
GIT_SHA_RE = re.compile(r"^[0-9a-f]{40}$")
SHA256_RE = re.compile(r"^[0-9a-f]{64}$")
REPO_ID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.-]*/[A-Za-z0-9][A-Za-z0-9_.-]*$")
RFC3339_UTC_RE = re.compile(
    r"^\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])"
    r"T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?Z$"
)
DEFAULT_FRESHNESS_SECONDS = 24 * 3600
MIN_FRESHNESS_SECONDS = 60
MAX_FRESHNESS_SECONDS = 7 * 24 * 3600

# The claim ladder. UNPROVEN is the honest floor; PROMOTED is unreachable by
# this module and only ever recorded from a separately verified owner decision.
CLAIM_UNPROVEN = "UNPROVEN"
CLAIM_SOURCE_GREEN_ONLY = "SOURCE_GREEN_ONLY"
CLAIM_RUNTIME_READY_CANDIDATE = "RUNTIME_READY_CANDIDATE"
CLAIM_PROMOTED = "PROMOTED"
CLAIM_LADDER = (
    CLAIM_UNPROVEN,
    CLAIM_SOURCE_GREEN_ONLY,
    CLAIM_RUNTIME_READY_CANDIDATE,
    CLAIM_PROMOTED,
)

# Probe kinds a runtime-ready candidate must have observed. Liveness is
# liveness: no rung is ever derived from it alone.
PROBE_KIND_LIVENESS = "liveness"
PROBE_KIND_BUILD_IDENTITY = "build_identity"
PROBE_KIND_STORAGE = "storage"
REQUIRED_RUNTIME_PROBE_KINDS = (
    PROBE_KIND_LIVENESS,
    PROBE_KIND_BUILD_IDENTITY,
    PROBE_KIND_STORAGE,
)

PROBE_STATE_UNAVAILABLE = "UNAVAILABLE"
PROBE_STATE_SKIPPED = "SKIPPED"
PROBE_STATE_OBSERVED = "OBSERVED"

CI_CONCLUSION_SUCCESS = "success"
CI_STATE_UNAVAILABLE = "UNAVAILABLE"

ROLLBACK_NONE_DECLARED = "NONE_DECLARED"
ROLLBACK_VERIFIED = "VERIFIED"
ROLLBACK_UNAVAILABLE = "UNAVAILABLE"

APPROVAL_REQUIRED = "REQUIRED"
APPROVAL_GRANTED = "GRANTED"


class PromotionGateError(ValueError):
    """A receipt cannot be built or trusted; the reason code says why."""


def canonical_bytes(value: Any) -> bytes:
    return json.dumps(value, sort_keys=True, separators=(",", ":"),
                      ensure_ascii=False, allow_nan=False).encode("utf-8")


def parse_rfc3339_utc(value: Any, *, field: str) -> dt.datetime:
    if not isinstance(value, str) or not RFC3339_UTC_RE.fullmatch(value):
        raise PromotionGateError(f"{field}_NOT_RFC3339_UTC")
    parsed = dt.datetime.strptime(value, "%Y-%m-%dT%H:%M:%S.%fZ" if "." in value else "%Y-%m-%dT%H:%M:%SZ")
    return parsed.replace(tzinfo=dt.timezone.utc)


def rfc3339_utc(moment: dt.datetime) -> str:
    return moment.astimezone(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def sha256_bytes(raw: bytes) -> str:
    return hashlib.sha256(raw).hexdigest()


def _require(condition: Any, code: str) -> None:
    if not condition:
        raise PromotionGateError(code)


def _safe_relative(value: Any) -> bool:
    """True only for a plain relative path with no traversal or absolute root."""
    if not isinstance(value, str) or not value or value.startswith("/"):
        return False
    parts = tuple(part for part in re.split(r"[\\/]", value) if part != "")
    return bool(parts) and ".." not in parts and ":" not in value


def _check_mapping(value: Any, code: str) -> Mapping[str, Any]:
    _require(isinstance(value, Mapping), code)
    return value


def _validate_ci_entry(entry: Any, source_commit: str) -> None:
    entry = _check_mapping(entry, "CI_ENTRY_NOT_OBJECT")
    workflow = entry.get("workflow")
    _require(isinstance(workflow, str) and workflow.strip() == workflow and workflow, "CI_WORKFLOW_INVALID")
    run_id = entry.get("run_id")
    _require(type(run_id) is int and run_id > 0, "CI_RUN_ID_INVALID")
    head_sha = entry.get("head_sha")
    _require(isinstance(head_sha, str) and GIT_SHA_RE.fullmatch(head_sha) is not None, "CI_HEAD_SHA_INVALID")
    _require(head_sha == source_commit, "CI_HEAD_SHA_NOT_SUBJECT")
    _require(entry.get("conclusion") == CI_CONCLUSION_SUCCESS, "CI_CONCLUSION_NOT_SUCCESS")


def _validate_probe_entry(entry: Any, generated_at: dt.datetime) -> None:
    entry = _check_mapping(entry, "PROBE_ENTRY_NOT_OBJECT")
    kind = entry.get("kind")
    _require(kind in (PROBE_KIND_LIVENESS, PROBE_KIND_BUILD_IDENTITY, PROBE_KIND_STORAGE), "PROBE_KIND_INVALID")
    name = entry.get("name")
    _require(isinstance(name, str) and bool(name.strip()) and name.strip() == name, "PROBE_NAME_INVALID")
    url = entry.get("url")
    _require(isinstance(url, str) and url.startswith("https://"), "PROBE_URL_NOT_HTTPS")
    observed_at = parse_rfc3339_utc(entry.get("observed_at"), field=f"probe[{name}].observed_at")
    _require(observed_at <= generated_at, "PROBE_OBSERVED_AFTER_GENERATED_AT")
    response_sha256 = entry.get("response_sha256")
    _require(isinstance(response_sha256, str) and SHA256_RE.fullmatch(response_sha256) is not None,
             "PROBE_RESPONSE_DIGEST_INVALID")
    if "production_ready" in entry:
        _require(entry["production_ready"] is None or type(entry["production_ready"]) is bool,
                 "PROBE_PRODUCTION_READY_INVALID")
    if "status" in entry:
        _require(entry["status"] is None or isinstance(entry["status"], str), "PROBE_STATUS_INVALID")
    if "scope" in entry:
        _require(entry["scope"] is None or isinstance(entry["scope"], str), "PROBE_SCOPE_INVALID")
    _require(entry.get("endpoint_claim") is None or entry["endpoint_claim"] in
             (None, "LIVENESS_ONLY", "BUILD_IDENTITY", "STORAGE_STATUS"), "PROBE_ENDPOINT_CLAIM_INVALID")


def build_receipt(
    *,
    subject: Mapping[str, Any],
    ci: Any,
    runtime: Any,
    probes: Any,
    rollback: Any,
    owner_approval: Any,
    generated_at: str,
    freshness_seconds: int = DEFAULT_FRESHNESS_SECONDS,
) -> dict[str, Any]:
    """Assemble a receipt; every required field must be present and valid.

    Raises PromotionGateError (never silently omits a field) when anything is
    absent or malformed. The receipt digest is computed over the exact
    canonical bytes of the returned structure, so replay is byte-identical.
    """
    subject = dict(_check_mapping(subject, "SUBJECT_NOT_OBJECT"))
    repository = subject.get("repository")
    _require(isinstance(repository, str) and REPO_ID_RE.fullmatch(repository) is not None,
             "SUBJECT_REPOSITORY_INVALID")
    source_commit = subject.get("source_commit")
    _require(isinstance(source_commit, str) and GIT_SHA_RE.fullmatch(source_commit) is not None,
             "SUBJECT_SOURCE_COMMIT_INVALID")
    source_tree = subject.get("source_tree")
    _require(isinstance(source_tree, str) and GIT_SHA_RE.fullmatch(source_tree) is not None,
             "SUBJECT_SOURCE_TREE_INVALID")
    locks = subject.get("dependency_locks")
    _require(isinstance(locks, Mapping) and len(locks) > 0, "DEPENDENCY_LOCKS_REQUIRED")
    for name, digest in locks.items():
        _require(isinstance(name, str) and _safe_relative(name), "DEPENDENCY_LOCK_NAME_INVALID")
        _require(isinstance(digest, str) and SHA256_RE.fullmatch(digest) is not None,
                 "DEPENDENCY_LOCK_DIGEST_INVALID")
    required_ci = subject.get("required_ci")
    if required_ci is not None:
        required_ci = _check_mapping(required_ci, "REQUIRED_CI_NOT_OBJECT")
        required_list = required_ci.get("required")
        unobserved = required_ci.get("unobserved")
        _require(isinstance(required_list, list)
                 and all(isinstance(name, str) and bool(name.strip()) for name in required_list),
                 "REQUIRED_CI_LIST_INVALID")
        _require(isinstance(unobserved, list)
                 and all(isinstance(name, str) and bool(name.strip()) for name in unobserved),
                 "REQUIRED_CI_LIST_INVALID")
        _require(set(unobserved) <= set(required_list), "REQUIRED_CI_UNOBSERVED_NOT_SUBSET")

    _require(isinstance(ci, list) and len(ci) > 0, "CI_EVIDENCE_REQUIRED")
    seen_ci = set()
    for entry in ci:
        _validate_ci_entry(entry, source_commit)
        key = (entry["workflow"], entry["run_id"])
        _require(key not in seen_ci, "CI_DUPLICATE_RUN")
        seen_ci.add(key)
    # Source-green needs the complete required workflow set, never a subset;
    # incomplete required CI degrades the claim to UNPROVEN below.
    ci_complete = True
    if required_ci is not None:
        ci_complete = not required_ci["unobserved"]

    generated = parse_rfc3339_utc(generated_at, field="generated_at")
    _require(type(freshness_seconds) is int
             and MIN_FRESHNESS_SECONDS <= freshness_seconds <= MAX_FRESHNESS_SECONDS,
             "FRESHNESS_SECONDS_OUT_OF_RANGE")
    freshness_expiry = rfc3339_utc(generated + dt.timedelta(seconds=freshness_seconds))

    runtime = dict(_check_mapping(runtime, "RUNTIME_NOT_OBJECT"))
    runtime_state = runtime.get("state")
    _require(runtime_state in (PROBE_STATE_OBSERVED, PROBE_STATE_SKIPPED, PROBE_STATE_UNAVAILABLE),
             "RUNTIME_STATE_INVALID")
    if runtime_state == PROBE_STATE_OBSERVED:
        _require(runtime.get("provider") == "huggingface", "RUNTIME_PROVIDER_INVALID")
        repo_id = runtime.get("repo_id")
        _require(isinstance(repo_id, str) and REPO_ID_RE.fullmatch(repo_id) is not None, "RUNTIME_REPO_ID_INVALID")
        revision = runtime.get("revision")
        _require(isinstance(revision, str) and GIT_SHA_RE.fullmatch(revision) is not None,
                 "RUNTIME_REVISION_INVALID")
        manifest_path = runtime.get("manifest_path")
        _require(_safe_relative(manifest_path), "RUNTIME_MANIFEST_PATH_INVALID")
        manifest_sha256 = runtime.get("manifest_sha256")
        _require(isinstance(manifest_sha256, str) and SHA256_RE.fullmatch(manifest_sha256) is not None,
                 "RUNTIME_MANIFEST_DIGEST_INVALID")
        manifest_observed_at = parse_rfc3339_utc(runtime.get("manifest_observed_at"),
                                                 field="runtime.manifest_observed_at")
        _require(manifest_observed_at <= generated, "RUNTIME_MANIFEST_OBSERVED_AFTER_GENERATED_AT")
        served_revision = runtime.get("served_revision")
        if served_revision is not None:
            _require(isinstance(served_revision, str) and GIT_SHA_RE.fullmatch(served_revision) is not None,
                     "RUNTIME_SERVED_REVISION_INVALID")

    probes = dict(_check_mapping(probes, "PROBES_NOT_OBJECT"))
    probe_state = probes.get("state")
    _require(probe_state in (PROBE_STATE_OBSERVED, PROBE_STATE_SKIPPED, PROBE_STATE_UNAVAILABLE),
             "PROBES_STATE_INVALID")
    if probe_state == PROBE_STATE_OBSERVED:
        entries = probes.get("entries")
        _require(isinstance(entries, list) and len(entries) > 0, "PROBES_ENTRIES_REQUIRED")
        seen_kinds = set()
        seen_names = set()
        for entry in entries:
            _validate_probe_entry(entry, generated)
            _require(entry["name"] not in seen_names, "PROBE_DUPLICATE_NAME")
            seen_names.add(entry["name"])
            _require(entry["kind"] not in seen_kinds, "PROBE_DUPLICATE_KIND")
            seen_kinds.add(entry["kind"])

    rollback = dict(_check_mapping(rollback, "ROLLBACK_NOT_OBJECT"))
    rollback_state = rollback.get("state")
    _require(rollback_state in (ROLLBACK_NONE_DECLARED, ROLLBACK_VERIFIED, ROLLBACK_UNAVAILABLE),
             "ROLLBACK_STATE_INVALID")
    target = rollback.get("target_source_commit")
    if rollback_state == ROLLBACK_VERIFIED:
        _require(isinstance(target, str) and GIT_SHA_RE.fullmatch(target) is not None,
                 "ROLLBACK_TARGET_INVALID")
        _require(target != source_commit, "ROLLBACK_TARGET_IS_SUBJECT")
        verified_at = parse_rfc3339_utc(rollback.get("verified_at"), field="rollback.verified_at")
        _require(verified_at <= generated, "ROLLBACK_VERIFIED_AFTER_GENERATED_AT")
        _require(isinstance(rollback.get("method"), str) and rollback["method"].strip() != "",
                 "ROLLBACK_METHOD_REQUIRED")
    else:
        _require(target is None, "ROLLBACK_TARGET_WITHOUT_VERIFICATION")

    approval = dict(_check_mapping(owner_approval, "OWNER_APPROVAL_NOT_OBJECT"))
    approval_state = approval.get("state")
    _require(approval_state in (APPROVAL_REQUIRED, APPROVAL_GRANTED), "OWNER_APPROVAL_STATE_INVALID")

    probes_state = probe_state
    runtime_ok = runtime_state == PROBE_STATE_OBSERVED
    probes_ok = probes_state == PROBE_STATE_OBSERVED
    rollback_ok = rollback_state == ROLLBACK_VERIFIED

    if approval_state == APPROVAL_GRANTED:
        # An authorization can never silently degrade: promoting without the
        # full runtime evidence set is a contradiction, not a lower rung.
        _require(ci and ci_complete, "OWNER_APPROVAL_WITHOUT_CI_EVIDENCE")
        _require(runtime_ok and probes_ok and rollback_ok,
                 "OWNER_APPROVAL_WITHOUT_RUNTIME_EVIDENCE")
        _require(all(kind in seen_kinds for kind in REQUIRED_RUNTIME_PROBE_KINDS),
                 "OWNER_APPROVAL_WITHOUT_REQUIRED_PROBES")
        claim = CLAIM_PROMOTED
    elif ci and ci_complete and runtime_ok and probes_ok and rollback_ok \
            and all(kind in seen_kinds for kind in REQUIRED_RUNTIME_PROBE_KINDS):
        claim = CLAIM_RUNTIME_READY_CANDIDATE
    elif ci and ci_complete:
        claim = CLAIM_SOURCE_GREEN_ONLY
    else:
        claim = CLAIM_UNPROVEN

    receipt = {
        "schema": SCHEMA,
        "subject": {
            "repository": repository,
            "source_commit": source_commit,
            "source_tree": source_tree,
            "dependency_locks": {name: locks[name] for name in sorted(locks)},
            **({"required_ci": {
                "required": sorted(required_ci["required"]),
                "unobserved": sorted(required_ci["unobserved"]),
            }} if required_ci is not None else {}),
        },
        "ci": sorted(
            ({k: entry[k] for k in sorted(entry)} for entry in ci),
            key=lambda entry: (entry["workflow"], entry["run_id"]),
        ),
        "runtime": {k: runtime[k] for k in sorted(runtime)},
        "probes": {k: probes[k] for k in sorted(probes)},
        "rollback": {k: rollback[k] for k in sorted(rollback)},
        "owner_approval": {k: approval[k] for k in sorted(approval)},
        "generated_at": generated_at,
        "freshness_expiry": freshness_expiry,
        "claim_status": claim,
        "claim_boundary": (
            "SOURCE_GREEN_ONLY is not runtime-ready. RUNTIME_READY_CANDIDATE "
            "is not production authorization. PROMOTED is only recorded from a "
            "separately verified offline owner decision. Liveness is never "
            "readiness; no rung is derived from HTTP liveness alone."
        ),
    }
    receipt["receipt_sha256"] = sha256_bytes(canonical_bytes(receipt))
    return receipt


def verify_receipt(
    receipt: Any,
    *,
    now: str,
    expected_subject: Mapping[str, Any] | None = None,
) -> dict[str, Any]:
    """Re-verify a receipt's structure, binding and freshness; fail closed.

    Rebuilds the expected claim from the evidence and rejects any receipt
    whose recorded claim_status exceeds it, whose digest does not match its
    canonical bytes, or whose freshness window has passed.
    """
    receipt = _check_mapping(receipt, "RECEIPT_NOT_OBJECT")
    _require(receipt.get("schema") == SCHEMA, "RECEIPT_SCHEMA_MISMATCH")
    stored_digest = receipt.get("receipt_sha256")
    recomputed = sha256_bytes(canonical_bytes({k: v for k, v in receipt.items() if k != "receipt_sha256"}))
    _require(isinstance(stored_digest, str) and stored_digest == recomputed, "RECEIPT_DIGEST_MISMATCH")

    now_dt = parse_rfc3339_utc(now, field="now")
    generated_at = parse_rfc3339_utc(receipt.get("generated_at"), field="generated_at")
    expiry = parse_rfc3339_utc(receipt.get("freshness_expiry"), field="freshness_expiry")
    _require(expiry > generated_at, "FRESHNESS_EXPIRY_BEFORE_GENERATED_AT")
    _require(now_dt <= expiry, "RECEIPT_STALE")

    subject = receipt.get("subject")
    _require(isinstance(subject, Mapping), "SUBJECT_NOT_OBJECT")
    source_commit = subject.get("source_commit")
    _require(isinstance(source_commit, str) and GIT_SHA_RE.fullmatch(source_commit) is not None,
             "SUBJECT_SOURCE_COMMIT_INVALID")
    if expected_subject is not None:
        expected_subject = _check_mapping(expected_subject, "EXPECTED_SUBJECT_NOT_OBJECT")
        expected_commit = expected_subject.get("source_commit")
        _require(isinstance(expected_commit, str) and expected_commit == source_commit,
                 "RECEIPT_SUBJECT_MISMATCH")
        expected_repository = expected_subject.get("repository")
        if expected_repository is not None:
            _require(expected_repository == subject.get("repository"), "RECEIPT_REPOSITORY_MISMATCH")

    ci = receipt.get("ci")
    _require(isinstance(ci, list) and len(ci) > 0, "CI_EVIDENCE_REQUIRED")
    for entry in ci:
        _validate_ci_entry(entry, source_commit)
    required_ci = subject.get("required_ci")
    if required_ci is not None:
        _require(isinstance(required_ci, Mapping), "REQUIRED_CI_NOT_OBJECT")
        _require(isinstance(required_ci.get("required"), list)
                 and isinstance(required_ci.get("unobserved"), list), "REQUIRED_CI_LIST_INVALID")
        _require(set(required_ci["unobserved"]) <= set(required_ci["required"]),
                 "REQUIRED_CI_UNOBSERVED_NOT_SUBSET")
    ci_complete = True
    if required_ci is not None:
        ci_complete = not required_ci["unobserved"]

    claim = receipt.get("claim_status")
    _require(claim in CLAIM_LADDER, "CLAIM_STATUS_INVALID")

    runtime = receipt.get("runtime")
    _require(isinstance(runtime, Mapping), "RUNTIME_NOT_OBJECT")
    runtime_ok = runtime.get("state") == PROBE_STATE_OBSERVED
    if runtime_ok:
        _require(runtime.get("provider") == "huggingface", "RUNTIME_PROVIDER_INVALID")
        _require(isinstance(runtime.get("revision"), str)
                 and GIT_SHA_RE.fullmatch(runtime["revision"]) is not None, "RUNTIME_REVISION_INVALID")

    probes = receipt.get("probes")
    _require(isinstance(probes, Mapping), "PROBES_NOT_OBJECT")
    probes_ok = probes.get("state") == PROBE_STATE_OBSERVED
    observed_kinds = set()
    if probes_ok:
        entries = probes.get("entries")
        _require(isinstance(entries, list) and len(entries) > 0, "PROBES_ENTRIES_REQUIRED")
        for entry in entries:
            _validate_probe_entry(entry, generated_at)
            observed_kinds.add(entry["kind"])

    rollback = receipt.get("rollback")
    _require(isinstance(rollback, Mapping), "ROLLBACK_NOT_OBJECT")
    rollback_ok = rollback.get("state") == ROLLBACK_VERIFIED
    if rollback_ok:
        _require(isinstance(rollback.get("target_source_commit"), str)
                 and GIT_SHA_RE.fullmatch(rollback["target_source_commit"]) is not None,
                 "ROLLBACK_TARGET_INVALID")

    approval = receipt.get("owner_approval")
    _require(isinstance(approval, Mapping), "OWNER_APPROVAL_NOT_OBJECT")

    # Rebuild the ladder independently; a recorded claim above its evidence is
    # an unauthorized readiness inference and fails closed.
    if approval.get("state") == APPROVAL_GRANTED and ci_complete \
            and runtime_ok and probes_ok and rollback_ok:
        expected_claim = CLAIM_PROMOTED
    elif ci_complete and runtime_ok and probes_ok and rollback_ok \
            and set(REQUIRED_RUNTIME_PROBE_KINDS) <= observed_kinds:
        expected_claim = CLAIM_RUNTIME_READY_CANDIDATE
    elif ci_complete:
        expected_claim = CLAIM_SOURCE_GREEN_ONLY
    else:
        expected_claim = CLAIM_UNPROVEN
    _require(claim == expected_claim, "CLAIM_STATUS_EXCEEDS_EVIDENCE")

    return {
        "decision": "VALID",
        "claim_status": claim,
        "source_commit": source_commit,
        "receipt_sha256": stored_digest,
    }


def rollback_target_of(receipt: Mapping[str, Any]) -> str | None:
    """Return the verified rollback target of a receipt, or None."""
    rollback = receipt.get("rollback")
    if isinstance(rollback, Mapping) and rollback.get("state") == ROLLBACK_VERIFIED:
        target = rollback.get("target_source_commit")
        if isinstance(target, str) and GIT_SHA_RE.fullmatch(target):
            return target
    return None

