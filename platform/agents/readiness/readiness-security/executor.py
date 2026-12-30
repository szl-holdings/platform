#!/usr/bin/env python3
"""Read-only, fail-closed security evidence for public szl-holdings repos.

GREEN requires an observed inventory, a default-branch head, required workflow
files and successful runs at that exact head, a readable SECURITY.md with a
contact, and cryptographically verified release signatures. Release assets of
the latest release are downloaded and verified with keyless cosign verify-blob,
pinned to the repository's own GitHub Actions OIDC identity; VERIFIED is
emitted only on cryptographic success (fail-closed). Archived repositories are
excluded from the inventory and recorded as archived_excluded, because GitHub
cannot run workflow controls on archived repositories. The Khipu receipt is a
separate signature.
"""
from __future__ import annotations

import base64
import binascii
import hashlib
import json
import os
import re
import subprocess
import sys
import tempfile
import time
from datetime import date, datetime, timedelta, timezone
from urllib.parse import quote

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "_lib"))
import khipu  # noqa: E402

AGENT = "readiness-security"
REQUIRED_WORKFLOWS = {"sbom": ["sbom"], "trivy": ["trivy"], "gitleaks": ["gitleaks"]}
# Generic secret health, availability, rotation and reader audits are not
# committed-secret scanners. Outside Platform this remains filename discovery,
# not verification of arbitrary workflow contents or scanner execution.
SECRET_SCANNER_NAME = re.compile(r"(?:^|[-_.])(?:gitleaks|secrets?[-_]scan(?:ning)?)(?:[-_.]|$)")
API_PAGE_SIZE = 100
API_LIST_LIMIT = 1000
# GitHub caps filtered Actions run queries at 1,000 results. When the
# whole head-bound run query reaches that ceiling, collection continues
# as disjoint single-day `created` windows bounded by this budget; a day
# window at the ceiling or budget exhaustion keeps the fail-closed
# RUN_LIST_LIMIT_REACHED/HOLD instead of passing partial evidence.
RUN_WINDOW_MAX_DAYS = 45
PLATFORM_REPO = "szl-holdings/platform"
REPO_NAME = re.compile(r"szl-holdings/[a-z0-9_.-]+", re.ASCII | re.IGNORECASE)
PLATFORM_SECRET_WORKFLOW = "security.yml"
PLATFORM_SECRET_JOB = "Secret Scan (Gitleaks)"
PLATFORM_SECRET_STEP = "Run Gitleaks — detect committed secrets"
# Reviewed named step at platform aaa5417bd9a1fe755a5eaaa4e45bb29c8940370c.
# It binds the environment, detect arguments, nonzero-status capture and final
# exit propagation. This is source admission, not a general YAML/shell parser;
# an edited step must be reviewed before its new identity can be admitted.
PLATFORM_SCANNER_STEP_SHA256 = "dd607271606705264ac96c6c855f5c5f60ea0e36f6afd04ac54a61be529599c1"
SHA40 = re.compile(r"^[0-9a-fA-F]{40}$")
CONTACT_EMAIL = re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b")
PRIVATE_ADVISORY = re.compile(r"https://github\.com/[^\s/]+/[^\s/]+/security/advisories/new\b")
INVENTORY_LIMIT = 1000
RUN_MAX_AGE = timedelta(days=30)
RUN_FUTURE_TOLERANCE = timedelta(minutes=5)
RUN_TIMESTAMP = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$")
_RATE_LIMITED = False
# Keyless release verification: assets are downloaded from the latest public
# release and verified with cosign verify-blob against the repository's own
# GitHub Actions OIDC identity. Asset presence alone is never verification;
# every unavailable or non-zero outcome stays fail-closed.
COSIGN_BINARY = "cosign"
COSIGN_TIMEOUT_SECONDS = 30
ASSET_TIMEOUT_SECONDS = 30
ASSET_MAX_BYTES = 16 * 1024 * 1024
COSIGN_OIDC_ISSUER = "https://token.actions.githubusercontent.com"
COSIGN_IDENTITY_PREFIX = "^https://github[.]com/"
COSIGN_IDENTITY_SUFFIX = "/[.]github/workflows/[A-Za-z0-9._-]+@refs/(heads/main|tags/[^@]+)$"


def _is_rate_limit(message: str) -> bool:
    lowered = (message or "").lower()
    return "http 429" in lowered or ("rate limit" in lowered and "http 403" in lowered)


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _run_created_at(value: object, now: datetime) -> datetime | None:
    if not isinstance(value, str) or not RUN_TIMESTAMP.fullmatch(value):
        return None
    try:
        created = datetime.fromisoformat(value.replace("Z", "+00:00")).astimezone(timezone.utc)
    except (ValueError, OverflowError):
        return None
    return created if created <= now + RUN_FUTURE_TOLERANCE else None


def gh(*args: str) -> tuple[int, str]:
    global _RATE_LIMITED
    if _RATE_LIMITED:
        return 1, "RATE_LIMITED"
    env = dict(os.environ, GH_HOST="github.com")
    try:
        p = subprocess.run(
            ["gh", "api", *args], capture_output=True, text=True, env=env, timeout=30,
        )
    except subprocess.TimeoutExpired:
        return 1, "GH_READ_TIMEOUT"
    except OSError:
        return 1, "GitHub read unavailable"
    if p.returncode != 0 and _is_rate_limit(p.stderr):
        _RATE_LIMITED = True
        return 1, "RATE_LIMITED"
    return p.returncode, (p.stdout if p.returncode == 0 else p.stderr)


def list_repos() -> dict:
    global _RATE_LIMITED
    env = dict(os.environ, GH_HOST="github.com")
    try:
        p = subprocess.run(
            ["gh", "repo", "list", "szl-holdings", "--visibility", "public",
             "--limit", str(INVENTORY_LIMIT), "--json", "nameWithOwner,isArchived"],
            capture_output=True, text=True, env=env, timeout=60,
        )
    except (OSError, subprocess.TimeoutExpired):
        return {"status": "READ_FAILED", "repos": []}
    if p.returncode != 0:
        if _is_rate_limit(p.stderr):
            _RATE_LIMITED = True
            return {"status": "RATE_LIMITED", "repos": []}
        return {"status": "READ_FAILED", "repos": []}
    try:
        rows = json.loads(p.stdout)
        if not isinstance(rows, list) or not rows:
            return {"status": "EMPTY_OR_INVALID", "repos": []}
        if len(rows) >= INVENTORY_LIMIT:
            return {"status": "LIMIT_REACHED", "repos": []}
        names = [row["nameWithOwner"] for row in rows]
        if any(not isinstance(name, str) or not REPO_NAME.fullmatch(name) for name in names):
            return {"status": "EMPTY_OR_INVALID", "repos": []}
        # GitHub identities are case-insensitive, including across archive states.
        if len({name.lower() for name in names}) != len(names):
            return {"status": "EMPTY_OR_INVALID", "repos": []}
        # Archived repositories can never run workflow controls (GitHub freezes
        # Actions for archived repositories), so they are excluded from the
        # scanned inventory and reported separately instead of staying
        # structurally RED forever. Rows without an archive flag stay included.
        archived = sorted({row["nameWithOwner"] for row in rows
                            if row.get("isArchived") is True})
        active = sorted(name for name in names if name not in archived)
        if not active:
            return {"status": "EMPTY_OR_INVALID", "repos": []}
        return {"status": "OBSERVED", "repos": active, "archived": archived}
    except (KeyError, TypeError, ValueError):
        return {"status": "EMPTY_OR_INVALID", "repos": []}


def _head_failure(output: str) -> dict:
    """Retain fixed categories only; CLI stderr can contain private details."""
    if output == "RATE_LIMITED" or _is_rate_limit(output):
        return {"status": "RATE_LIMITED"}
    if output == "GH_READ_TIMEOUT":
        return {"status": "READ_FAILED", "reason": "TIMEOUT"}
    statuses = re.findall(r"\bHTTP ([1-5][0-9]{2})\b", output)
    if len(statuses) == 1:
        return {"status": "READ_FAILED", "reason": f"HTTP_{statuses[0]}"}
    return {"status": "READ_FAILED", "reason": "UNCLASSIFIED"}


def repo_head(repo: str) -> dict:
    rc, out = gh(f"repos/{repo}")
    if rc != 0:
        return _head_failure(out)
    try:
        branch = json.loads(out)["default_branch"]
        if not isinstance(branch, str) or not branch:
            raise ValueError("missing default branch")
    except (KeyError, TypeError, ValueError):
        return {"status": "INVALID_RESPONSE"}
    rc, out = gh(f"repos/{repo}/branches/{quote(branch, safe='')}")
    if rc != 0:
        return {**_head_failure(out), "default_branch": branch}
    try:
        sha = json.loads(out)["commit"]["sha"]
        if not isinstance(sha, str) or not SHA40.fullmatch(sha):
            raise ValueError("invalid branch head")
    except (KeyError, TypeError, ValueError):
        return {"status": "INVALID_RESPONSE", "default_branch": branch}
    return {"status": "OBSERVED", "default_branch": branch, "head_sha": sha.lower()}


def _unavailable_workflows(status: str) -> dict:
    return {
        "listing_status": status, "runs_status": "NOT_READ",
        "present": {ctrl: None for ctrl in REQUIRED_WORKFLOWS},
        "recent_success": {ctrl: None for ctrl in REQUIRED_WORKFLOWS},
        "controls": {ctrl: {"status": status} for ctrl in REQUIRED_WORKFLOWS},
    }


def _platform_secret_workflow_status(repo: str, head_sha: str, names: list[str]) -> str:
    """Validate the platform's Gitleaks job inside security.yml at the observed head."""
    if PLATFORM_SECRET_WORKFLOW not in names:
        return "MISSING_WORKFLOW"
    rc, out = gh(f"repos/{repo}/contents/.github/workflows/{PLATFORM_SECRET_WORKFLOW}?ref={head_sha}")
    if rc != 0:
        return "RATE_LIMITED" if out == "RATE_LIMITED" else "READ_FAILED"
    try:
        file = json.loads(out)
        if not isinstance(file, dict) or file.get("type") != "file" or file.get("encoding") != "base64":
            raise ValueError("invalid workflow file response")
        if not isinstance(file.get("content"), str) or not file["content"]:
            raise ValueError("missing workflow content")
        content = base64.b64decode("".join(file["content"].split()), validate=True).decode("utf-8")
        content = content.replace("\r\n", "\n")
    except (KeyError, TypeError, ValueError, UnicodeError, binascii.Error):
        return "INVALID_RESPONSE"
    jobs_sections = list(re.finditer(r"(?m)^jobs:[ \t]*(?:#.*)?$", content))
    if len(jobs_sections) != 1:
        return "MISSING_WORKFLOW"
    jobs = jobs_sections[0]
    job_lines = content[jobs.end():].splitlines()
    job_starts = [i for i, line in enumerate(job_lines)
                  if re.fullmatch(r"  secret-scan:[ \t]*(?:#.*)?", line)]
    if len(job_starts) != 1:
        return "MISSING_WORKFLOW"
    job_start = job_starts[0]
    job_end = next((i for i in range(job_start + 1, len(job_lines))
                    if re.match(r"^(?:  [A-Za-z0-9_-]+:|[A-Za-z_][A-Za-z0-9_-]*:)", job_lines[i])),
                   len(job_lines))
    job = "\n".join(job_lines[job_start:job_end])
    if re.search(r"(?m)^\s+continue-on-error:", job):
        return "MISSING_WORKFLOW"
    lines = job.splitlines()
    starts = [i for i, line in enumerate(lines)
              if line == f"      - name: {PLATFORM_SECRET_STEP}"]
    if len(starts) != 1:
        return "MISSING_WORKFLOW"
    start = starts[0]
    end = next((i for i in range(start + 1, len(lines))
                if re.match(r"^      -(?:\s|$)", lines[i])), len(lines))
    # Normalize line endings and trailing separator whitespace only. Retain all
    # step content, including the env mapping and the complete run block.
    step = "\n".join(lines[start:end]).rstrip() + "\n"
    if hashlib.sha256(step.encode("utf-8")).hexdigest() != PLATFORM_SCANNER_STEP_SHA256:
        return "MISSING_WORKFLOW"
    return "SUCCESS"


def _paged_github_list(endpoint: str, key: str, prefix: str) -> tuple[str, list[dict], int]:
    """Read a bounded, complete list; never return affirmative partial evidence.
    Returns the last observed total_count as the third element (-1 when
    no count was observed).

    Actions filtered run queries expose at most 1,000 results. Reaching that
    ceiling is ambiguous, even if total_count is exactly the ceiling. Stable
    counts and unique IDs also detect common concurrent pagination drift.
    """
    rows: list[dict] = []
    seen: set[int] = set()
    expected = None
    for page in range(1, API_LIST_LIMIT // API_PAGE_SIZE + 1):
        url = endpoint if page == 1 else f"{endpoint}&page={page}"
        rc, out = gh(url)
        if rc != 0:
            return ("RATE_LIMITED" if out == "RATE_LIMITED" else "READ_FAILED"), [], -1
        try:
            response = json.loads(out)
            batch = response[key]
            count = response["total_count"]
            if (type(count) is not int or count < 0 or not isinstance(batch, list)
                    or len(batch) > API_PAGE_SIZE
                    or any(not isinstance(row, dict) or type(row.get("id")) is not int
                           or row["id"] <= 0 for row in batch)):
                raise ValueError("invalid page")
            if expected is not None and count != expected:
                return f"{prefix}_CHANGED", [], -1
            expected = count
            if count >= API_LIST_LIMIT:
                return f"{prefix}_LIMIT_REACHED", [], count
            for row in batch:
                if row["id"] in seen:
                    return f"{prefix}_DUPLICATE", [], -1
                seen.add(row["id"])
            rows.extend(batch)
            if len(rows) > count:
                raise ValueError("page exceeds total count")
            if len(rows) == count:
                return "OBSERVED", rows, count
            if len(batch) != API_PAGE_SIZE:
                return f"{prefix}_INCOMPLETE", [], -1
        except (KeyError, TypeError, ValueError):
            return "INVALID_RESPONSE", [], -1
    return f"{prefix}_LIMIT_REACHED", [], -1


def _platform_secret_job_status(repo: str, run_id: int) -> tuple[str, dict]:
    """Require the named Gitleaks job and its scan step to finish successfully."""
    status, jobs, _ = _paged_github_list(
        f"repos/{repo}/actions/runs/{run_id}/jobs?per_page={API_PAGE_SIZE}",
        "jobs", "JOB_LIST")
    if status != "OBSERVED":
        return status, {}
    try:
        matching = [job for job in jobs if job.get("name") == PLATFORM_SECRET_JOB]
        if not matching:
            return "MISSING_JOB", {}
        for job in matching:
            if type(job.get("id")) is not int or job["id"] <= 0 or not isinstance(job.get("steps"), list):
                raise ValueError("invalid Gitleaks job")
            scan_steps = [step for step in job["steps"]
                          if isinstance(step, dict) and step.get("name") == PLATFORM_SECRET_STEP]
            if len(scan_steps) != 1:
                return "MISSING_SCAN_STEP", {}
            if job.get("status") != "completed" or scan_steps[0].get("status") != "completed":
                return "JOB_IN_PROGRESS", {}
            if job.get("conclusion") != "success" or scan_steps[0].get("conclusion") != "success":
                return "JOB_NOT_SUCCESS", {}
        return "SUCCESS", {"job_ids": [job["id"] for job in matching],
                           "scan_step": PLATFORM_SECRET_STEP}
    except (KeyError, TypeError, ValueError):
        return "INVALID_RESPONSE", {}


def _head_commit_day(repo: str, head_sha: str, now: datetime) -> tuple[str, date | None]:
    """Provable lower bound for head-bound runs: the head commit's own day.

    A workflow run bound to this head SHA cannot predate the commit, so day
    windows from the commit's day to the observation day cover every
    head-bound run. The committer date is read through the same gh() helper;
    any read failure, rate limit or malformed timestamp is fail-closed.
    """
    rc, out = gh(f"repos/{repo}/commits/{head_sha}")
    if rc != 0:
        return ("RATE_LIMITED" if out == "RATE_LIMITED" else "READ_FAILED"), None
    try:
        committed = json.loads(out)["commit"]["committer"]["date"]
    except (KeyError, TypeError, ValueError):
        return "INVALID_RESPONSE", None
    created = _run_created_at(committed, now)
    if created is None:
        return "INVALID_RESPONSE", None
    return "OBSERVED", created.date()


def _head_bound_runs(repo: str, branch: str, head_sha: str) -> tuple[str, list[dict]]:
    """Collect the complete head-bound run list, windowed at the API ceiling.

    The whole-query read stays exactly as before: branch and observed head
    SHA, pages of 100, stable counts, unique IDs. Only when its total_count
    reaches API_LIST_LIMIT -- where GitHub's filtered Actions queries cannot
    prove completeness -- collection continues as disjoint single-day
    `created` windows from the head commit's own day to the observation day.
    Each window must independently pass the same page/count/ID checks; the
    union is OBSERVED only when every window is complete, no run ID repeats
    across the disjoint windows, and the collected size is not below the
    whole-query count. A day window at the ceiling, a window-budget
    exhaustion, a commit-read failure, or any count drift returns the same
    fail-closed status as before; partial evidence is never observed.
    """
    endpoint = (f"repos/{repo}/actions/runs?branch={quote(branch, safe='')}"
                f"&head_sha={head_sha}&per_page={API_PAGE_SIZE}")
    status, runs, unwindowed_count = _paged_github_list(
        endpoint, "workflow_runs", "RUN_LIST")
    if status != "RUN_LIST_LIMIT_REACHED":
        return status, runs
    now = _utcnow()
    commit_status, first_day = _head_commit_day(repo, head_sha, now)
    if commit_status != "OBSERVED":
        return commit_status, []
    last_day = now.date()
    if last_day < first_day:
        return "INVALID_RESPONSE", []
    if (last_day - first_day).days + 1 > RUN_WINDOW_MAX_DAYS:
        return "RUN_LIST_LIMIT_REACHED", []
    collected: list[dict] = []
    seen: set[int] = set()
    day = first_day
    while day <= last_day:
        window = (f"repos/{repo}/actions/runs?branch={quote(branch, safe='')}"
                  f"&head_sha={head_sha}&created={day.isoformat()}..{day.isoformat()}"
                  f"&per_page={API_PAGE_SIZE}")
        status, batch, _ = _paged_github_list(window, "workflow_runs", "RUN_LIST")
        if status != "OBSERVED":
            return status, []
        for row in batch:
            if row["id"] in seen:
                return "RUN_LIST_DUPLICATE", []
            seen.add(row["id"])
        collected.extend(batch)
        day += timedelta(days=1)
    if unwindowed_count >= 0 and len(collected) < unwindowed_count:
        return "RUN_LIST_CHANGED", []
    return "OBSERVED", collected


def workflow_status(repo: str, branch: str, head_sha: str) -> dict:
    rc, out = gh(f"repos/{repo}/contents/.github/workflows?ref={head_sha}")
    if rc != 0:
        return _unavailable_workflows("RATE_LIMITED" if out == "RATE_LIMITED" else "READ_FAILED")
    try:
        entries = json.loads(out)
        if not isinstance(entries, list):
            raise ValueError("workflow directory is not a list")
        names = [entry["name"].lower() for entry in entries
                 if isinstance(entry, dict) and entry.get("type") == "file"
                 and isinstance(entry.get("name"), str)
                 and entry["name"].lower().endswith((".yml", ".yaml"))]
    except (TypeError, ValueError, KeyError):
        return _unavailable_workflows("INVALID_RESPONSE")

    files = {ctrl: [name for name in names if any(n in name for n in needles)]
             for ctrl, needles in REQUIRED_WORKFLOWS.items()}
    files["gitleaks"] = [name for name in names if SECRET_SCANNER_NAME.search(name)]
    discovery_status = {ctrl: "SUCCESS" if matches else "MISSING_WORKFLOW"
                        for ctrl, matches in files.items()}
    if repo.lower() == PLATFORM_REPO:
        discovery_status["gitleaks"] = _platform_secret_workflow_status(repo, head_sha, names)
        files["gitleaks"] = [PLATFORM_SECRET_WORKFLOW] if PLATFORM_SECRET_WORKFLOW in names else []
    present = {ctrl: (True if discovery_status[ctrl] == "SUCCESS" else
                      False if discovery_status[ctrl] == "MISSING_WORKFLOW" else None)
               for ctrl in REQUIRED_WORKFLOWS}
    read_status, runs = _head_bound_runs(repo, branch, head_sha)
    if read_status != "OBSERVED":
        return {
            "listing_status": "OBSERVED", "runs_status": read_status, "present": present,
            "recent_success": {ctrl: None for ctrl in REQUIRED_WORKFLOWS},
            "controls": {ctrl: {"status": read_status if discovery_status[ctrl] == "SUCCESS"
                                else discovery_status[ctrl],
                                "workflow_files": files[ctrl]} for ctrl in REQUIRED_WORKFLOWS},
        }
    controls = {}
    recent_ok = {}
    for ctrl, workflow_files in files.items():
        if discovery_status[ctrl] != "SUCCESS":
            controls[ctrl] = {"status": discovery_status[ctrl], "workflow_files": workflow_files}
            recent_ok[ctrl] = None
            continue
        candidates = [run for run in runs
                      if isinstance(run.get("path"), str)
                      and run["path"].split("@", 1)[0].split("/")[-1].lower() in workflow_files
                      and run.get("head_branch") == branch]
        bound = [run for run in candidates
                 if isinstance(run.get("head_sha"), str)
                 and run["head_sha"].lower() == head_sha
                 and type(run.get("id")) is int and run["id"] > 0]
        if not bound:
            controls[ctrl] = {
                "status": "WRONG_HEAD_RUN" if candidates else "NO_CURRENT_HEAD_RUN",
                "workflow_files": workflow_files,
            }
            recent_ok[ctrl] = None
            continue
        now = _utcnow()
        timed = [(run, _run_created_at(run.get("created_at"), now)) for run in bound]
        if any(created is None for _, created in timed):
            controls[ctrl] = {"status": "INVALID_RUN_TIMESTAMP", "workflow_files": workflow_files}
            recent_ok[ctrl] = None
            continue
        latest, created = max(timed, key=lambda pair: (pair[1], pair[0]["id"]))
        assert created is not None
        completed = latest.get("status") == "completed"
        passed = completed and latest.get("conclusion") == "success"
        job_evidence = {}
        if ctrl == "gitleaks" and repo.lower() == PLATFORM_REPO:
            # security.yml also runs dependency and license jobs. Their failures
            # do not erase an observed successful Gitleaks job at this head.
            status = ("RUN_IN_PROGRESS" if not completed else
                      "STALE_RUN" if now - created > RUN_MAX_AGE else "SUCCESS")
            if status == "SUCCESS":
                status, job_evidence = _platform_secret_job_status(repo, latest["id"])
        else:
            status = ("RUN_IN_PROGRESS" if not completed else
                      "RUN_NOT_SUCCESS" if not passed else
                      "STALE_RUN" if now - created > RUN_MAX_AGE else "SUCCESS")
        controls[ctrl] = {
            "status": status,
            "workflow_files": workflow_files,
            "run_id": latest.get("id"),
            "run_head_sha": latest.get("head_sha"),
            "run_conclusion": latest.get("conclusion"),
            "run_created_at": latest.get("created_at"),
            **job_evidence,
        }
        recent_ok[ctrl] = True if status == "SUCCESS" else False if status in (
            "RUN_NOT_SUCCESS", "JOB_NOT_SUCCESS") else None
    return {"listing_status": "OBSERVED", "runs_status": "OBSERVED", "present": present,
            "recent_success": recent_ok, "controls": controls}


def security_md(repo: str, head_sha: str) -> dict:
    rc, out = gh(f"repos/{repo}/contents/SECURITY.md?ref={head_sha}")
    if rc != 0:
        status = "RATE_LIMITED" if out == "RATE_LIMITED" else "MISSING" if "HTTP 404" in out else "READ_FAILED"
        return {"status": status, "present": False if status == "MISSING" else None,
                "has_contact": None}
    try:
        file = json.loads(out)
        if not isinstance(file, dict) or file.get("type") != "file" or file.get("encoding") != "base64":
            raise ValueError("invalid SECURITY.md file response")
        if not isinstance(file.get("content"), str) or not file["content"]:
            raise ValueError("missing SECURITY.md content")
        content = base64.b64decode("".join(file["content"].split()), validate=True).decode("utf-8")
    except (KeyError, TypeError, ValueError, UnicodeError, binascii.Error):
        return {"status": "INVALID_RESPONSE", "present": None, "has_contact": None}
    stale = any(re.search(rf"\b{re.escape(marker)}\b", content, re.IGNORECASE)
                for marker in khipu.STALE_DOCTRINE_MARKERS)
    has_contact = bool(CONTACT_EMAIL.search(content) or PRIVATE_ADVISORY.search(content))
    return {"status": "OBSERVED", "present": True, "has_contact": has_contact,
            "mentions_stale_doctrine": stale}


def _download_asset(repo: str, asset_id: int, dest: str) -> bool:
    # Download one public release asset. Any failure is unavailable evidence.
    env = dict(os.environ, GH_HOST="github.com")
    try:
        p = subprocess.run(
            ["gh", "api", f"repos/{repo}/releases/assets/{asset_id}",
             "-H", "Accept: application/octet-stream"],
            capture_output=True, env=env, timeout=ASSET_TIMEOUT_SECONDS,
        )
    except (OSError, subprocess.TimeoutExpired):
        return False
    if p.returncode != 0 or not p.stdout or len(p.stdout) > ASSET_MAX_BYTES:
        return False
    try:
        with open(dest, "wb") as handle:
            handle.write(p.stdout)
    except OSError:
        return False
    return True


def _cosign_identity_regexp(repo: str) -> str:
    # Keyless identity: this repository's own GitHub Actions workflows, on the
    # default branch or a tag. No other signer can satisfy verification.
    return COSIGN_IDENTITY_PREFIX + re.escape(repo) + COSIGN_IDENTITY_SUFFIX


def _cosign_verify_blob(repo: str, blob: str, sig: str, cert: str) -> int | None:
    # None means cosign itself was unavailable (fail-closed, never optimistic).
    command = [COSIGN_BINARY, "verify-blob",
               "--certificate", cert,
               "--certificate-identity-regexp", _cosign_identity_regexp(repo),
               "--certificate-oidc-issuer", COSIGN_OIDC_ISSUER,
               "--signature", sig,
               blob]
    try:
        p = subprocess.run(command, capture_output=True, text=True,
                           timeout=COSIGN_TIMEOUT_SECONDS)
    except (OSError, subprocess.TimeoutExpired):
        return None
    return p.returncode


def cosign_latest(repo: str) -> dict:
    rc, out = gh(f"repos/{repo}/releases/latest")
    if rc != 0:
        status = "RATE_LIMITED" if out == "RATE_LIMITED" else "NO_RELEASE" if "HTTP 404" in out else "READ_FAILED"
        return {"status": status, "release": False if status == "NO_RELEASE" else None,
                "verified": None}
    try:
        rel = json.loads(out)
        if not isinstance(rel, dict) or not isinstance(rel.get("tag_name"), str):
            raise ValueError("invalid release")
        if not isinstance(rel.get("assets"), list):
            raise ValueError("invalid release assets")
        names = sorted({a["name"] for a in rel["assets"] if isinstance(a, dict)
                        and isinstance(a.get("name"), str)})
        asset_ids = {a["name"]: a["id"] for a in rel["assets"] if isinstance(a, dict)
                     and isinstance(a.get("name"), str)
                     and type(a.get("id")) is int and a["id"] > 0}
    except (KeyError, TypeError, ValueError):
        return {"status": "INVALID_RESPONSE", "release": None, "verified": None}
    has_sig = any(a.endswith(".sig") for a in names)
    has_crt = any(a.endswith(".crt") or a.endswith(".pem") for a in names)
    if not has_sig:
        return {"status": "MISSING_SIGNATURE", "release": True, "tag": rel["tag_name"],
                "has_cosign_sig": False, "has_cert": has_crt, "verified": None}
    triple = None
    for sig_name in [a for a in names if a.endswith(".sig")]:
        base = sig_name[:-4]
        if base not in names:
            continue
        cert_name = base + ".crt" if base + ".crt" in names else (
            base + ".pem" if base + ".pem" in names else None)
        if cert_name:
            triple = (base, sig_name, cert_name)
            break
    if triple is None:
        status = "MISSING_CERTIFICATE" if not has_crt else "MISSING_BLOB"
        return {"status": status, "release": True, "tag": rel["tag_name"],
                "has_cosign_sig": True, "has_cert": has_crt, "verified": None}
    base, sig_name, cert_name = triple
    result = {"status": "UNVERIFIED", "release": True, "tag": rel["tag_name"],
              "has_cosign_sig": True, "has_cert": True, "signed_blob": base,
              "signature_asset": sig_name, "certificate_asset": cert_name,
              "verified": None}
    with tempfile.TemporaryDirectory(prefix="readiness-cosign-") as work:
        paths = {}
        for label, asset_name in (("blob", base), ("sig", sig_name), ("cert", cert_name)):
            if asset_ids.get(asset_name) is None:
                result["status"] = "DOWNLOAD_FAILED"
                return result
            dest = os.path.join(work, label + ".asset")
            if not _download_asset(repo, asset_ids[asset_name], dest):
                result["status"] = "DOWNLOAD_FAILED"
                return result
            paths[label] = dest
        code = _cosign_verify_blob(repo, paths["blob"], paths["sig"], paths["cert"])
        if code is None:
            result["status"] = "COSIGN_UNAVAILABLE"
        elif code == 0:
            result["status"] = "VERIFIED"
            result["verified"] = True
        else:
            result["status"] = "SIGNATURE_INVALID"
            result["verified"] = False
    return result


def repo_verdict(head: dict, wf: dict, sec: dict, cs: dict) -> tuple[str, list[str]]:
    missing = []
    red = False
    if head.get("status") != "OBSERVED":
        missing.append(f"head:{head.get('status', 'UNAVAILABLE')}")
    for ctrl in REQUIRED_WORKFLOWS:
        status = wf.get("controls", {}).get(ctrl, {}).get("status", "UNAVAILABLE")
        if status != "SUCCESS":
            missing.append(f"workflow:{ctrl}:{status}")
            red = red or status in ("MISSING_WORKFLOW", "RUN_NOT_SUCCESS", "MISSING_JOB",
                                    "MISSING_SCAN_STEP", "JOB_NOT_SUCCESS")
    if sec.get("status") != "OBSERVED":
        missing.append(f"SECURITY.md:{sec.get('status', 'UNAVAILABLE')}")
        red = red or sec.get("status") == "MISSING"
    else:
        if not sec.get("has_contact"):
            missing.append("SECURITY.md:NO_CONTACT")
            red = True
        if sec.get("mentions_stale_doctrine"):
            missing.append("SECURITY.md:STALE_DOCTRINE")
            red = True
    if cs.get("status") != "VERIFIED" or cs.get("verified") is not True:
        missing.append(f"cosign:{cs.get('status', 'UNVERIFIED')}")
        red = red or cs.get("status") in ("MISSING_SIGNATURE", "MISSING_CERTIFICATE",
                                          "MISSING_BLOB", "SIGNATURE_INVALID")
    return ("RED" if red else "AMBER" if missing else "GREEN"), missing


def _awaiting_first_runs(wf: dict, head_sha: str) -> set[str]:
    """Return absent controls only after complete, unambiguous discovery."""
    absent = set()
    if wf.get("listing_status") != "OBSERVED" or wf.get("runs_status") != "OBSERVED":
        return set()
    for name in REQUIRED_WORKFLOWS:
        control = wf.get("controls", {}).get(name, {})
        if wf.get("present", {}).get(name) is not True or not control.get("workflow_files"):
            return set()
        if control.get("status") == "NO_CURRENT_HEAD_RUN" and "run_id" not in control:
            absent.add(name)
        elif (control.get("status") not in ("SUCCESS", "RUN_IN_PROGRESS")
              or control.get("run_head_sha") != head_sha
              or type(control.get("run_id")) is not int or control["run_id"] <= 0):
            return set()
    return absent


def _recheck_unsettled(report: list[dict], deadline: float) -> None:
    """One bounded second observation, never a retry of failed controls."""
    eligible = {f"workflow:{name}:{state}" for name in REQUIRED_WORKFLOWS
                for state in ("RUN_IN_PROGRESS", "RUN_LIST_CHANGED")}
    remaining = 6
    for row in report:
        if _RATE_LIMITED or not remaining or time.monotonic() >= deadline:
            break
        reasons = row["missing_controls"]
        if row["verdict"] != "AMBER" or not reasons:
            continue
        first_runs = _awaiting_first_runs(row["workflows"], row.get("head", {}).get("head_sha"))
        if first_runs:
            # An absent first run can coexist with visible, still-running
            # siblings. Keep every observed ID bound across both reads.
            expected = {f"workflow:{name}:NO_CURRENT_HEAD_RUN" for name in first_runs}
            expected.update(f"workflow:{name}:RUN_IN_PROGRESS" for name in REQUIRED_WORKFLOWS
                            if row["workflows"]["controls"][name]["status"] == "RUN_IN_PROGRESS")
            if set(reasons) != expected:
                continue
        elif not eligible.issuperset(reasons):
            continue

        remaining -= 1
        repo, head = row["repo"], row["head"]
        audit = {"initial": reasons, "status": "HEAD_UNCONFIRMED"}
        row["workflow_recheck"] = audit
        if repo_head(repo) != head or _RATE_LIMITED or time.monotonic() >= deadline:
            continue
        # Start over at page one. Never combine partial pages or copy an
        # earlier success into this observation.
        fresh = workflow_status(repo, head["default_branch"], head["head_sha"])
        verdict, missing = repo_verdict(head, fresh, row["security_md"], row["cosign"])
        if verdict == "RED":
            audit["status"] = "FAILURE_OBSERVED"
        elif _RATE_LIMITED or time.monotonic() >= deadline or repo_head(repo) != head:
            continue
        elif verdict == "GREEN":
            # A disappearing run must not let an older success win. Never
            # substitute another ID for a run seen in the first observation.
            previous = row["workflows"]["controls"]
            if first_runs:
                # Each late run needs independently bound evidence. Existing
                # IDs must also survive the comparison below.
                controls = fresh["controls"]
                if (fresh.get("listing_status") != "OBSERVED"
                        or fresh.get("runs_status") != "OBSERVED"
                        or any(fresh.get("present", {}).get(name) is not True
                               or controls[name].get("run_head_sha") != head["head_sha"]
                               or type(controls[name].get("run_id")) is not int
                               or controls[name]["run_id"] <= 0
                               or controls[name].get("workflow_files") != previous[name]["workflow_files"]
                               for name in REQUIRED_WORKFLOWS)):
                    audit["status"] = "FIRST_RUNS_UNCONFIRMED"
                    continue
            if any("run_id" in old and old["run_id"] != fresh["controls"][name].get("run_id")
                   for name, old in previous.items()):
                audit["status"] = "RUN_ID_CHANGED"
                continue
            audit["status"] = "CONFIRMED"
        else:
            audit["status"] = "UNSETTLED"
        row.update(workflows=fresh, verdict=verdict, missing_controls=missing,
                   evidence_state="HOLD" if verdict == "AMBER" else verdict)


def main() -> int:
    global _RATE_LIMITED
    _RATE_LIMITED = False
    started = time.monotonic()
    inventory = list_repos()
    head_retries = 2
    report = []
    for repo in inventory["repos"]:
        head_retry = None
        if _RATE_LIMITED:
            head = {"status": "NOT_ATTEMPTED_RATE_LIMIT"}
            wf = _unavailable_workflows("NOT_ATTEMPTED_RATE_LIMIT")
            sec = {"status": "NOT_ATTEMPTED_RATE_LIMIT", "present": None,
                   "has_contact": None}
            cs = {"status": "NOT_ATTEMPTED_RATE_LIMIT", "release": None,
                  "verified": None}
        else:
            head = repo_head(repo)
            # Re-read the entire source identity before collecting any evidence.
            # Never retry the head brackets around a workflow recheck.
            if (head["status"] == "READ_FAILED"
                    and head.get("reason") in ("TIMEOUT", "HTTP_500", "HTTP_502", "HTTP_503", "HTTP_504")
                    and inventory["status"] == "OBSERVED" and not _RATE_LIMITED
                    and head_retries and time.monotonic() < started + 23 * 60):
                head_retries -= 1
                initial = head
                head = repo_head(repo)
                head_retry = {"initial": initial["reason"], "status": head["status"],
                              "stage": "branch" if "default_branch" in initial else "repository"}
                if ("default_branch" in initial and head["status"] == "OBSERVED"
                        and head["default_branch"] != initial["default_branch"]):
                    head = {"status": "DEFAULT_BRANCH_CHANGED"}
                    head_retry["status"] = head["status"]
            if head["status"] == "OBSERVED":
                wf = workflow_status(repo, head["default_branch"], head["head_sha"])
                sec = security_md(repo, head["head_sha"])
            else:
                wf = _unavailable_workflows("NOT_CHECKED_NO_HEAD")
                sec = {"status": "NOT_CHECKED_NO_HEAD", "present": None,
                       "has_contact": None}
            cs = cosign_latest(repo)
        v, missing = repo_verdict(head, wf, sec, cs)
        report.append({"repo": repo, "verdict": v,
                       "evidence_state": "HOLD" if v == "AMBER" else v,
                       "missing_controls": missing,
                       "head": head, "workflows": wf, "security_md": sec, "cosign": cs})
        if head_retry is not None:
            report[-1]["head_retry"] = head_retry
    if inventory["status"] == "OBSERVED":
        # No sleep, workflow dispatch or additional publication. Leave time
        # for the ordinary receipt path under the 30-minute job timeout.
        _recheck_unsettled(report, min(started + 23 * 60, time.monotonic() + 60))
    if any(row["verdict"] == "RED" for row in report):
        meta_verdict = "RED"
    elif inventory["status"] != "OBSERVED" or not report or any(
        row["verdict"] == "AMBER" for row in report
    ):
        meta_verdict = "AMBER"
    else:
        meta_verdict = "GREEN"
    payload = {"inventory": {"status": inventory["status"]},
               "archived_excluded": inventory.get("archived", []),
               "repo_count": len(report),
               "repos": report, "meta_verdict": meta_verdict,
               "overall_verdict": "HOLD" if meta_verdict == "AMBER" else meta_verdict}
    emitted = khipu.emit(AGENT, payload)
    if os.environ.get("GITHUB_ACTIONS") == "true" and not emitted["receipt"].get("signed"):
        print("READINESS-SECURITY receipt is unsigned", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
