#!/usr/bin/env python3
"""Read-only source PR admission of independently signed public readiness receipts."""
from __future__ import annotations

import argparse
import base64
import binascii
import datetime as dt
import hashlib
import hmac
import json
import math
from pathlib import Path
import re
import sys
import urllib.parse
import urllib.request

from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey

DATASET = "SZLHOLDINGS/readiness-runs"
API = f"https://huggingface.co/api/datasets/{DATASET}/tree/main/"
RAW = f"https://huggingface.co/datasets/{DATASET}/resolve/main/"
PIN = Path(__file__).with_name("fleet_signer.json")
AGENTS = ("readiness-security", "readiness-reliability")
FLAGSHIPS = frozenset(("a11oy", "amaru", "sentra", "killinchu", "rosie"))
SHA = re.compile(r"[0-9a-f]{40}\Z")
REPO = re.compile(r"szl-holdings/[a-z0-9_.-]+", re.ASCII | re.IGNORECASE)
DAY = re.compile(r"20[0-9]{2}-[0-9]{2}-[0-9]{2}\Z")
RECEIPT = re.compile(r"20[0-9]{2}-[0-9]{2}-[0-9]{2}T[0-9]{2}-[0-9]{2}-[0-9]{2}Z-(?P<digest>[0-9a-f]{64})\.json\Z")


class Hold(ValueError):
    """Admission failure: never substitute an optimistic value."""


MAX_PUBLIC_BYTES = 2_000_000


def fetch_bytes(url: str) -> bytes:
    if not url.startswith((API, RAW)):
        raise Hold("untrusted dataset URL")
    req = urllib.request.Request(url, headers={"User-Agent": "SZL-public-receipt-pr/1"})
    try:
        with urllib.request.urlopen(req, timeout=12) as response:
            if response.status != 200:
                raise Hold("unavailable public receipt")
            contents = response.read(MAX_PUBLIC_BYTES + 1)
    except (OSError, TimeoutError):
        raise Hold("unavailable public receipt") from None
    if len(contents) > MAX_PUBLIC_BYTES:
        raise Hold("public receipt exceeds read bound")
    return contents


def _unique_object(pairs: list[tuple[str, object]]) -> dict:
    result = dict(pairs)
    if len(result) != len(pairs):
        raise ValueError("duplicate JSON member")
    return result


def _finite_number(token: str) -> float:
    value = float(token)
    if not math.isfinite(value):
        raise ValueError("nonfinite JSON number")
    return value


def decode_json(contents: bytes) -> object:
    if type(contents) is not bytes or len(contents) > MAX_PUBLIC_BYTES:
        raise Hold("invalid or oversized public receipt bytes")
    try:
        return json.loads(contents.decode("utf-8"), object_pairs_hook=_unique_object,
                          parse_constant=_finite_number, parse_float=_finite_number)
    except (ValueError, UnicodeError, RecursionError):
        raise Hold("invalid public receipt JSON") from None


def fetch_json(url: str) -> object:
    return decode_json(fetch_bytes(url))


def fetch_bound_receipt(path: str, fetch=fetch_bytes) -> object:
    """Bind the selected content-addressed filename to the exact upload bytes.

    The publisher hashes the serialized envelope, not its signed payload.
    Re-serialization cannot reproduce an arbitrary receipt's formatting.
    A matching digest is an additional integrity check, never signer authority.
    """
    parts = path.split("/")
    if (len(parts) != 4 or parts[0] != "receipts" or parts[1] not in AGENTS
            or not DAY.fullmatch(parts[2])):
        raise Hold("invalid public receipt path")
    match = RECEIPT.fullmatch(parts[3])
    if not match:
        raise Hold("invalid public receipt filename")
    contents = fetch(RAW + urllib.parse.quote(path, safe="/"))
    if type(contents) is not bytes or len(contents) > MAX_PUBLIC_BYTES:
        raise Hold("invalid or oversized public receipt bytes")
    if not hmac.compare_digest(hashlib.sha256(contents).hexdigest(), match.group("digest")):
        raise Hold("public receipt filename digest mismatch")
    return decode_json(contents)


def latest_receipt_path(agent: str, fetch=fetch_json) -> str:
    if agent not in AGENTS:
        raise Hold("unsupported receipt type")
    root = f"receipts/{agent}"
    directory = fetch(API + urllib.parse.quote(root, safe="/") + "?recursive=false&limit=1000")
    if not isinstance(directory, list) or len(directory) >= 1000:
        raise Hold("incomplete public day listing")
    days = [v["path"] for v in directory if isinstance(v, dict)
            and v.get("type") == "directory" and isinstance(v.get("path"), str)
            and v["path"].startswith(root + "/")
            and DAY.fullmatch(v["path"][len(root) + 1:])]
    if not days:
        raise Hold("no dated readiness receipt")
    day = max(days)
    listing = fetch(API + urllib.parse.quote(day, safe="/") + "?recursive=false&limit=1000")
    if not isinstance(listing, list) or len(listing) >= 1000:
        raise Hold("incomplete public receipt listing")
    paths = [v["path"] for v in listing if isinstance(v, dict)
             and v.get("type") == "file" and isinstance(v.get("path"), str)
             and v["path"].startswith(day + "/")
             and RECEIPT.fullmatch(v["path"][len(day) + 1:])]
    if not paths:
        raise Hold("no complete signed readiness receipt")
    return max(paths)


def authenticate(envelope: object, agent: str, public: bytes, now: dt.datetime,
                 max_age_minutes: int = 180) -> dict:
    if not isinstance(envelope, dict) or envelope.get("signed") is not True:
        raise Hold("unsigned readiness receipt")
    if envelope.get("payloadType") != "application/vnd.szl.khipu+json":
        raise Hold("invalid receipt type")
    signatures = envelope.get("signatures")
    if not isinstance(signatures, list) or len(signatures) != 1:
        raise Hold("invalid signature count")
    sign = signatures[0]
    if not isinstance(sign, dict) or sign.get("alg") != "ed25519":
        raise Hold("invalid signature algorithm")
    if sign.get("keyid") != hashlib.sha256(public).hexdigest()[:16]:
        raise Hold("wrong pinned signer")
    try:
        claimed = base64.b64decode(envelope["publicKeyB64"], validate=True)
        body_bytes = base64.b64decode(envelope["payload"], validate=True)
        signature = base64.b64decode(sign["sig"], validate=True)
        if claimed != public or envelope.get("payloadSha256") != hashlib.sha256(body_bytes).hexdigest():
            raise Hold("signed receipt identity or digest mismatch")
        Ed25519PublicKey.from_public_bytes(public).verify(signature, body_bytes)
        body = decode_json(body_bytes)
    except (ValueError, KeyError, TypeError, binascii.Error) as exc:
        if isinstance(exc, Hold):
            raise
        raise Hold("malformed signed receipt") from None
    except Exception:
        raise Hold("invalid signed receipt signature") from None
    if not isinstance(body, dict) or body.get("schema") != "szl.readiness.receipt/v1" or body.get("agent") != agent:
        raise Hold("signed receipt schema or agent mismatch")
    try:
        observed = dt.datetime.strptime(body["emitted_at_utc"], "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=dt.timezone.utc)
    except (TypeError, KeyError, ValueError):
        raise Hold("invalid signed observation timestamp") from None
    age = (now - observed).total_seconds()
    if not 0 <= age <= max_age_minutes * 60:
        raise Hold("future or expired signed readiness evidence")
    return body


def admit(agent: str, body: dict, base_sha: str) -> None:
    if not isinstance(base_sha, str) or not SHA.fullmatch(base_sha):
        raise Hold("invalid exact protected-base SHA")
    payload = body.get("payload")
    if not isinstance(payload, dict):
        raise Hold("missing signed readiness payload")
    if agent == "readiness-security":
        rows = payload.get("repos")
        if (payload.get("inventory") != {"status": "OBSERVED"}
                or not isinstance(rows, list) or not rows
                or type(payload.get("repo_count")) is not int or payload["repo_count"] != len(rows)
                or payload.get("meta_verdict") != "GREEN" or payload.get("overall_verdict") != "GREEN"):
            raise Hold("signed security inventory not GREEN")
        if any(not isinstance(r, dict) or r.get("verdict") != "GREEN" or r.get("missing_controls") != []
               for r in rows):
            raise Hold("incomplete or RED security coverage")
        repos = [r.get("repo") for r in rows]
        if (any(not isinstance(repo, str) or not REPO.fullmatch(repo) for repo in repos)
                or len({repo.lower() for repo in repos}) != len(rows)):
            raise Hold("invalid or duplicate signed repository identities")
        platform = [r for r in rows if r["repo"] == "szl-holdings/platform"]
        if len(platform) != 1 or platform[0].get("evidence_state") != "GREEN":
            raise Hold("platform signed security control unavailable")
        head = platform[0].get("head")
        if (not isinstance(head, dict) or head.get("default_branch") != "main"
                or head.get("status") != "OBSERVED" or head.get("head_sha") != base_sha):
            raise Hold("signed platform source does not match protected PR base")
    elif agent == "readiness-reliability":
        flagships = payload.get("flagships")
        if not isinstance(flagships, list) or len(flagships) != len(FLAGSHIPS):
            raise Hold("incomplete signed flagship coverage")
        names = [x.get("flagship") for x in flagships if isinstance(x, dict)]
        if (len(names) != len(FLAGSHIPS) or any(not isinstance(name, str) for name in names)
                or set(names) != FLAGSHIPS):
            raise Hold("missing signed flagship identities")
        if any(x.get("verdict") != "GREEN" or not isinstance(x.get("endpoints"), dict) or not x["endpoints"]
               for x in flagships):
            raise Hold("RED, SKIPPED or unavailable flagship readiness")
    else:
        raise Hold("unsupported readiness agent")


def verify(agent: str, base_sha: str, *, fetch=fetch_json, fetch_receipt_bytes=fetch_bytes,
           now: dt.datetime | None = None, max_age_minutes: int = 180) -> str:
    if agent not in AGENTS or max_age_minutes < 1 or max_age_minutes > 180:
        raise Hold("invalid source PR admission options")
    path = latest_receipt_path(agent, fetch)
    envelope = fetch_bound_receipt(path, fetch=fetch_receipt_bytes)
    pin = json.loads(PIN.read_text(encoding="utf-8"))
    public = base64.b64decode(pin["public_key_b64"], validate=True)
    if pin.get("keyid") != hashlib.sha256(public).hexdigest()[:16]:
        raise Hold("pinned signing key identity mismatch")
    body = authenticate(envelope, agent, public, now or dt.datetime.now(dt.timezone.utc),
                        max_age_minutes)
    if path.split("/")[2] != body["emitted_at_utc"][:10]:
        raise Hold("receipt directory disagrees with signed date")
    admit(agent, body, base_sha)
    return body["emitted_at_utc"]


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--agent", choices=AGENTS, required=True)
    parser.add_argument("--expected-base-sha", required=True)
    parser.add_argument("--max-age-minutes", type=int, default=180)
    options = parser.parse_args()
    try:
        observed = verify(options.agent, options.expected_base_sha, max_age_minutes=options.max_age_minutes)
    except Hold as exc:
        print(f"HOLD {options.agent}: {exc}", file=sys.stderr)
        return 1
    except Exception:
        print(f"HOLD {options.agent}: verification unavailable", file=sys.stderr)
        return 1
    print(f"PASS {options.agent}: signed, fresh GREEN receipt at {observed}; not deployment admission")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
