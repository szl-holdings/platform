#!/usr/bin/env python3
"""PROMOTION-GATE executor: assemble the exact-SHA promotion receipt (issue #1175).

For one exact protected-main head this executor observes, read-only:

  1. Source identity: the checkout commit and tree, plus dependency lock
     hashes computed from the checked-out lockfiles.
  2. CI evidence: the required workflows' runs at that exact head, fetched
     from the GitHub API, success-only.
  3. Runtime evidence: the Hugging Face Space revision and the manifest bytes
     at the exact source commit (never from a floating ref).
  4. Live probes: liveness, build identity, and storage status endpoints,
     recorded verbatim. Liveness is never readiness.
  5. Rollback: the previous promotion receipt's source commit (or an
     operator-declared target), verified read-only — revision resolution
     only, never a restart or redeploy.

The receipt is then signed and published with the fleet Khipu machinery. The
claim ladder is built by ``promotion_gate.build_receipt`` and cannot exceed
its evidence; ``PROMOTED`` is unreachable here because an offline owner
decision is required and this executor never holds, signs, or forges one.
"""
from __future__ import annotations

import hashlib
import json
import os
import sys
import urllib.request

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "readiness", "_lib"))
import khipu  # noqa: E402
import promotion_gate as pg  # noqa: E402

AGENT = "promotion-gate"
GITHUB_API = "https://api.github.com"
MANIFEST_PATH = "docs/huggingface-ecosystem-manifest.json"
LOCKFILES = ("pnpm-lock.yaml", "package-lock.json")
DEFAULT_HF_SPACE = "SZLHOLDINGS/a11oy"


def http_get(url: str, token: str | None = None, timeout: float = 20.0) -> bytes | None:
    """Read-only GET; returns None on any failure. Never raises."""
    headers = {"User-Agent": "szl-promotion-gate/1", "Accept": "application/json"}
    if token:
        headers["Authorization"] = f"token {token}"
    try:
        request = urllib.request.Request(url, headers=headers)
        with urllib.request.urlopen(request, timeout=timeout) as response:
            if 200 <= response.status < 300:
                return response.read()
    except Exception:
        return None
    return None


def json_bytes(raw: bytes | None) -> dict | None:
    if raw is None:
        return None
    try:
        value = json.loads(raw.decode("utf-8"))
    except (ValueError, UnicodeDecodeError):
        return None
    return value if isinstance(value, dict) else None


def source_identity() -> dict:
    repository = os.environ.get("GITHUB_REPOSITORY", "")
    commit = os.environ.get("GITHUB_SHA", "")
    if not repository or not pg.GIT_SHA_RE.fullmatch(commit):
        return {"state": "UNAVAILABLE", "reason": "no exact checkout identity"}
    tree = None
    commit_payload = json_bytes(http_get(f"{GITHUB_API}/repos/{repository}/commits/{commit}",
                                         os.environ.get("GH_TOKEN") or None))
    if commit_payload:
        tree = (commit_payload.get("commit", {}).get("tree", {}) or {}).get("sha")
        if not (isinstance(tree, str) and pg.GIT_SHA_RE.fullmatch(tree)):
            tree = None
    locks = {}
    for name in LOCKFILES:
        try:
            with open(name, "rb") as handle:
                locks[name] = hashlib.sha256(handle.read()).hexdigest()
        except OSError:
            continue
    return {
        "state": "OBSERVED" if tree and locks else "UNAVAILABLE",
        "repository": repository,
        "source_commit": commit,
        "source_tree": tree,
        "dependency_locks": locks,
        "reason": None if (tree and locks) else
                  "tree or lockfiles unavailable at this checkout",
    }


def ci_evidence() -> tuple[list[dict], list[str]]:
    """Successful runs of every required workflow at the exact head, plus gaps."""
    required = [name.strip() for name in
                os.environ.get("PROMOTION_REQUIRED_WORKFLOWS", "").split(",") if name.strip()]
    repository = os.environ.get("GITHUB_REPOSITORY", "")
    commit = os.environ.get("GITHUB_SHA", "")
    if not required or not repository or not pg.GIT_SHA_RE.fullmatch(commit):
        return [], list(required) if required else ["PROMOTION_REQUIRED_WORKFLOWS unset"]
    entries: list[dict] = []
    missing: list[str] = []
    for workflow in required:
        raw = http_get(
            f"{GITHUB_API}/repos/{repository}/actions/workflows/{workflow}/runs"
            f"?head_sha={commit}&per_page=5",
            os.environ.get("GH_TOKEN") or None,
        )
        payload = json_bytes(raw) or {}
        runs = payload.get("workflow_runs")
        if not isinstance(runs, list):
            missing.append(workflow)
            continue
        successful = [run for run in runs
                      if run.get("conclusion") == "success" and run.get("head_sha") == commit]
        if not successful:
            missing.append(workflow)
            continue
        latest = max(successful, key=lambda run: run.get("run_number", 0))
        entries.append({
            "workflow": workflow,
            "run_id": latest.get("id"),
            "conclusion": latest.get("conclusion"),
            "head_sha": latest.get("head_sha"),
        })
    return entries, missing


def runtime_evidence() -> dict:
    repo_id = os.environ.get("PROMOTION_HF_SPACE", DEFAULT_HF_SPACE)
    repository = os.environ.get("GITHUB_REPOSITORY", "")
    commit = os.environ.get("GITHUB_SHA", "")
    space = json_bytes(http_get(f"https://huggingface.co/api/spaces/{repo_id}"))
    revision = space.get("sha") if space else None
    served = None
    runtime_block = space.get("runtime") if space else None
    if isinstance(runtime_block, dict):
        for candidate in (runtime_block.get("sha"), runtime_block.get("revision")):
            if isinstance(candidate, str) and pg.GIT_SHA_RE.fullmatch(candidate):
                served = candidate
                break
    manifest_raw = http_get(
        f"https://raw.githubusercontent.com/{repository}/{commit}/{MANIFEST_PATH}"
    ) if pg.GIT_SHA_RE.fullmatch(commit) else None
    manifest_sha = hashlib.sha256(manifest_raw).hexdigest() if manifest_raw else None
    manifest_observed_at = None
    if manifest_raw:
        manifest = json_bytes(manifest_raw)
        if manifest and isinstance(manifest.get("observedAt"), str):
            manifest_observed_at = manifest["observedAt"].replace("+00:00", "Z")
    observed = (space is not None
                and isinstance(revision, str) and pg.GIT_SHA_RE.fullmatch(revision) is not None
                and manifest_sha is not None
                and manifest_observed_at is not None)
    return {
        "state": "OBSERVED" if observed else "UNAVAILABLE",
        "provider": "huggingface",
        "repo_id": repo_id,
        "revision": revision if observed else None,
        "served_revision": served,
        "manifest_path": MANIFEST_PATH,
        "manifest_sha256": manifest_sha,
        "manifest_observed_at": manifest_observed_at,
    }


def probe_entry(url: str, kind: str, name: str, endpoint_claim: str) -> dict | None:
    raw = http_get(url)
    if raw is None:
        return None
    payload = json_bytes(raw)
    return {
        "kind": kind,
        "name": name,
        "url": url,
        "observed_at": khipu.utcnow_iso(),
        "response_sha256": hashlib.sha256(raw).hexdigest(),
        "status": payload.get("status") if payload else None,
        "production_ready": payload.get("production_ready") if payload else None,
        "scope": payload.get("scope") if payload else None,
        "endpoint_claim": endpoint_claim,
    }


def probe_evidence() -> dict:
    base = os.environ.get("PROMOTION_PROBE_URL", "").rstrip("/")
    if not base:
        return {"state": "SKIPPED", "reason": "PROMOTION_PROBE_URL not set"}
    entries = []
    for url, kind, name, claim in (
        (f"{base}/api/livez", "liveness", "liveness", "LIVENESS_ONLY"),
        (f"{base}/api/build-info", "build_identity", "build-identity", "BUILD_IDENTITY"),
        (f"{base}/api/a11oy/v1/storage/status", "storage", "storage-status", "STORAGE_STATUS"),
    ):
        entry = probe_entry(url, kind, name, claim)
        if entry is not None:
            entries.append(entry)
    return {"state": "OBSERVED" if entries else "UNAVAILABLE", "entries": entries}


def rollback_evidence() -> dict:
    now = khipu.utcnow_iso()
    declared = os.environ.get("PROMOTION_ROLLBACK_TARGET", "").strip()
    target = None
    method = None
    if declared:
        if not pg.GIT_SHA_RE.fullmatch(declared):
            return {"state": "UNAVAILABLE", "target_source_commit": None,
                    "reason": "declared rollback target is not a 40-character SHA"}
        target, method = declared, "operator-declared rollback target"
    else:
        target, method = _previous_receipt_target()
        if target is None:
            return {"state": "NONE_DECLARED", "target_source_commit": None,
                    "reason": "no prior promotion receipt found and no declared target",
                    "owner_action": "declare PROMOTION_ROLLBACK_TARGET for the next run"}
    repository = os.environ.get("GITHUB_REPOSITORY", "")
    commit_payload = json_bytes(http_get(f"{GITHUB_API}/repos/{repository}/commits/{target}",
                                         os.environ.get("GH_TOKEN") or None))
    if not commit_payload or (commit_payload.get("sha") != target):
        return {"state": "UNAVAILABLE", "target_source_commit": None,
                "reason": f"rollback target {target} did not resolve on GitHub"}
    return {
        "state": "VERIFIED",
        "target_source_commit": target,
        "verified_at": now,
        "method": f"{method}; read-only revision resolution (no restart, no redeploy)",
    }


def _previous_receipt_target() -> tuple[str | None, str]:
    """Read the latest prior promotion receipt from the runs dataset (read-only)."""
    token = os.environ.get("HF_TOKEN") or None
    try:
        from huggingface_hub import HfApi  # type: ignore

        files = HfApi(token=token).list_repo_files(
            repo_id=khipu.HF_DATASET, repo_type="dataset")
        prior = sorted(path for path in files
                       if path.startswith("receipts/promotion-gate/") and path.endswith(".json"))
    except Exception:
        return None, "prior receipt listing unavailable"
    if not prior:
        return None, "no prior receipt"
    from huggingface_hub import hf_hub_download  # type: ignore

    for path in reversed(prior):
        try:
            local = hf_hub_download(repo_id=khipu.HF_DATASET, repo_type="dataset",
                                    filename=path, token=token)
            with open(local, "rb") as handle:
                envelope = json.load(handle)
            signature_error = khipu.receipt_signature_error(AGENT, envelope)
            if signature_error:
                continue
            body = json.loads(__import__("base64").b64decode(envelope["payload"]))
            payload = body.get("payload") if isinstance(body, dict) else None
            receipt = payload.get("receipt") if isinstance(payload, dict) else None
            if not isinstance(receipt, dict):
                continue
            verified = pg.verify_receipt(receipt, now=khipu.utcnow_iso())
        except Exception:
            continue
        commit = pg.rollback_target_of(receipt) or (verified.get("source_commit"))
        if isinstance(commit, str) and pg.GIT_SHA_RE.fullmatch(commit):
            return commit, "verified prior promotion receipt " + path.rsplit("/", 1)[-1]
    return None, "no verifiable prior receipt"


def main() -> int:
    identity = source_identity()
    if identity["state"] != "OBSERVED":
        print(json.dumps({"error": "promotion receipt requires an exact checkout identity",
                          "reason": identity["reason"]}))
        return 1
    entries, missing = ci_evidence()
    runtime = runtime_evidence()
    probes = probe_evidence()
    rollback = rollback_evidence()
    required_names = [name.strip() for name in
                      os.environ.get("PROMOTION_REQUIRED_WORKFLOWS", "").split(",") if name.strip()]
    try:
        receipt = pg.build_receipt(
            subject={
                "repository": identity["repository"],
                "source_commit": identity["source_commit"],
                "source_tree": identity["source_tree"],
                "dependency_locks": identity["dependency_locks"],
                "required_ci": {
                    "required": required_names,
                    "unobserved": sorted(set(missing) & set(required_names)),
                } if required_names else None,
            },
            ci=entries,
            runtime=runtime,
            probes=probes,
            rollback=rollback,
            owner_approval={
                "state": "REQUIRED",
                "note": "offline owner approval is required for PROMOTED; "
                        "this executor never holds, signs, or forges it",
            },
            generated_at=khipu.utcnow_iso(),
        )
    except pg.PromotionGateError as error:
        print(json.dumps({"error": "promotion receipt failed closed", "reason": str(error)}))
        return 1
    payload = {
        "receipt": receipt,
        "ci_required_but_unobserved": missing,
        "boundaries": [
            "Read-only observation; no Space, dataset, deployment, or store mutation.",
            "Liveness is never readiness; production_ready is recorded verbatim.",
            "PROMOTED requires a separately verified offline owner decision.",
        ],
    }
    khipu.emit(AGENT, payload)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
