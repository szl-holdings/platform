#!/usr/bin/env python3
"""
SZL readiness receipt-digest: a read-only auditor renderer for Khipu receipts.

Renders one published readiness receipt envelope (the SZLHOLDINGS/readiness-runs
family; payloadType application/vnd.szl.khipu+json; body schema
szl.readiness.receipt/v1) into a deterministic, human/auditor-readable text
digest that shows identity, subject, decision, timestamps and verification
references.

Boundaries (EVOLVE US master plan row 21 / TOP-10 adoption 9):
- READ-ONLY. The renderer reads bytes and prints text. It never signs,
  re-signs, rewrites, uploads or mutates a receipt; it changes no receipt or
  DSSE format and no signature-verification path.
- NO CRYPTOGRAPHIC VERIFICATION, AND NONE ADDED. Signature material is
  rendered strictly as the envelope's own claim and is labelled UNVERIFIED.
  Real verification belongs to the fleet verifier (readiness-audit-rift) and
  the PR admission gate, against the pinned fleet key in _lib/fleet_signer.json.
- FAIL-CLOSED. A malformed receipt is refused with one bounded reason; no
  partial, guessed or fabricated digest is printed. The only integrity check
  performed is recomputing the payload SHA-256 and comparing it with the
  envelope's payloadSha256 claim: a mismatch means the bytes being rendered
  are not the bytes the envelope describes, so rendering fails closed.

Doctrine v11 (LOCKED): 749 declarations / 14 unique axioms / 163 tracked sorries.
"""
from __future__ import annotations

import base64
import datetime as _dt
import hashlib
import json
import sys
from typing import Any

DIGEST_SCHEMA = "szl.readiness.receipt-digest/v1"
ENVELOPE_PAYLOAD_TYPE = "application/vnd.szl.khipu+json"
RECEIPT_SCHEMA = "szl.readiness.receipt/v1"
TIMESTAMP_FORMAT = "%Y-%m-%dT%H:%M:%SZ"
MAX_PAYLOAD_BYTES = 8 * 1024 * 1024
MAX_SUBJECT_LINES = 40
MAX_VALUE_CHARS = 200
FLEET_KEY_PIN = "platform/agents/readiness/_lib/fleet_signer.json"
VERIFY_VIA = ("readiness-audit-rift (peer verification)",
              "the readiness-pr-admission gate")


class ReceiptDigestError(ValueError):
    """A receipt cannot be rendered. The message is a bounded, fixed reason."""


def _clean(value: Any, limit: int = MAX_VALUE_CHARS) -> str:
    text = "" if value is None else str(value)
    text = "".join(char if char.isprintable() else "?" for char in text)
    if len(text) > limit:
        text = text[: limit - 3] + "..."
    return text


def _unique_object(pairs: list[tuple[str, Any]]) -> dict[str, Any]:
    obj: dict[str, Any] = {}
    for key, value in pairs:
        if key in obj:
            raise ValueError("duplicate JSON key")
        obj[key] = value
    return obj


def _reject_constant(value: str) -> Any:
    raise ValueError("non-finite JSON value")


def _loads_exact(text: str) -> Any:
    return json.loads(text, object_pairs_hook=_unique_object,
                      parse_constant=_reject_constant)


def _bounded(prefix: str, detail: Any = "") -> str:
    return _clean(prefix + (" " + str(detail) if detail else ""), 160)


def digest_error(envelope: Any) -> str | None:
    """Return a bounded reason when a receipt cannot be rendered, else None."""
    if not isinstance(envelope, dict):
        return "receipt envelope is not a JSON object"
    payload_type = envelope.get("payloadType")
    if not isinstance(payload_type, str) or not payload_type:
        return "missing payloadType"
    if payload_type != ENVELOPE_PAYLOAD_TYPE:
        return _bounded("unsupported payloadType", payload_type)
    payload_b64 = envelope.get("payload")
    if not isinstance(payload_b64, str) or not payload_b64:
        return "missing payload"
    if len(payload_b64) > MAX_PAYLOAD_BYTES * 4 // 3 + 4:
        return "payload too large"
    try:
        payload_bytes = base64.b64decode(payload_b64, validate=True)
    except Exception:
        return "payload is not valid base64"
    if not payload_bytes:
        return "payload is empty"
    claim = envelope.get("payloadSha256")
    if not isinstance(claim, str) or len(claim) != 64:
        return "payloadSha256 claim is missing or malformed"
    if hashlib.sha256(payload_bytes).hexdigest() != claim:
        return "payload digest mismatch (envelope claim does not match payload bytes)"
    try:
        body = _loads_exact(payload_bytes.decode("utf-8"))
    except UnicodeDecodeError:
        return "payload is not UTF-8"
    except (ValueError, TypeError):
        return "payload is not canonical-decodable JSON"
    if not isinstance(body, dict):
        return "payload is not a JSON object"
    if body.get("schema") != RECEIPT_SCHEMA:
        return _bounded("unsupported receipt schema", body.get("schema"))
    agent = body.get("agent")
    if not isinstance(agent, str) or not agent or not agent.isprintable() or len(agent) > 100:
        return "receipt agent is missing or malformed"
    emitted_at = body.get("emitted_at_utc")
    if not isinstance(emitted_at, str):
        return "receipt timestamp is missing"
    try:
        _dt.datetime.strptime(emitted_at, TIMESTAMP_FORMAT)
    except ValueError:
        return "receipt timestamp is malformed"
    signed = envelope.get("signed")
    if not isinstance(signed, bool):
        return "signed claim is not a boolean"
    signatures = envelope.get("signatures", [])
    if not isinstance(signatures, list):
        return "signatures claim is not a list"
    if signed:
        if len(signatures) != 1 or not isinstance(signatures[0], dict):
            return "signed claim has no single signature entry"
        signature = signatures[0]
        if signature.get("alg") != "ed25519":
            return _bounded("unsupported signature algorithm", signature.get("alg"))
        if not isinstance(signature.get("keyid"), str) or not signature["keyid"]:
            return "signature keyid claim is missing"
        if not isinstance(signature.get("sig"), str) or not signature["sig"]:
            return "signature value claim is missing"
        if not isinstance(envelope.get("publicKeyB64"), str) or not envelope["publicKeyB64"]:
            return "public key claim is missing"
    elif signatures:
        return "inconsistent signature claim (unsigned envelope carries signatures)"
    return None


def _doctrine_line(body: dict[str, Any]) -> str:
    doctrine = body.get("doctrine")
    if not isinstance(doctrine, dict):
        return "not recorded"
    version = _clean(doctrine.get("version"), 40)
    numbers = _clean(doctrine.get("numbers"), 40)
    if version and numbers:
        return f"{version} ({numbers})"
    return version or numbers or "not recorded"


def _flagship_lines(rows: list[Any]) -> list[str]:
    lines: list[str] = []
    for row in rows:
        if not isinstance(row, dict):
            lines.append("flagship (?)")
            continue
        name = _clean(row.get("flagship") or row.get("name") or "?", 80)
        verdict = _clean(row.get("verdict") or "?", 40)
        line = f"flagship {name}: {verdict}"
        reason = row.get("reason")
        if isinstance(reason, str) and reason:
            line += f" — {_clean(reason, 120)}"
        endpoints = row.get("endpoints")
        if isinstance(endpoints, dict) and endpoints:
            summary = []
            for endpoint in ("healthz", "khipu_sign", "khipu_verify", "metrics"):
                entry = endpoints.get(endpoint)
                if not isinstance(entry, dict):
                    continue
                summary.append(f"{endpoint} {_clean(entry.get('success_rate'), 12)}")
            if summary:
                line += " (" + ", ".join(summary) + ")"
        lines.append(line)
    return lines


def _repo_summary(repos: list[Any]) -> list[str]:
    counts: dict[str, int] = {}
    non_green: list[str] = []
    for row in repos:
        if not isinstance(row, dict):
            counts["(malformed row)"] = counts.get("(malformed row)", 0) + 1
            continue
        verdict = _clean(row.get("verdict") or "?", 40)
        counts[verdict] = counts.get(verdict, 0) + 1
        if verdict.upper() not in ("GREEN", "OBSERVED"):
            name = _clean(row.get("repo") or "?", 100)
            line = f"repo {name}: {verdict}"
            state = row.get("evidence_state")
            if isinstance(state, str) and state:
                line += f" [evidence_state {_clean(state, 40)}]"
            missing = row.get("missing_controls")
            if isinstance(missing, list) and missing:
                line += " missing: " + ", ".join(_clean(item, 80) for item in missing[:4])
                if len(missing) > 4:
                    line += f" (+{len(missing) - 4} more)"
            non_green.append(line)
    tally = ", ".join(f"{key} {value}" for key, value in sorted(counts.items()))
    lines = [f"repos observed: {len(repos)} ({tally})" if tally
             else f"repos observed: {len(repos)}"]
    lines.extend(non_green[:MAX_SUBJECT_LINES])
    if len(non_green) > MAX_SUBJECT_LINES:
        lines.append(f"... and {len(non_green) - MAX_SUBJECT_LINES} more non-green repos")
    return lines


def _detail_lines(payload: dict[str, Any], skip: set[str]) -> list[str]:
    lines: list[str] = []
    for key in sorted(k for k in payload if k not in skip):
        value = payload[key]
        if isinstance(value, (dict, list)):
            if isinstance(value, list):
                rendered = f"{len(value)} entries"
            elif (value and len(value) <= 6
                  and all(not isinstance(item, (dict, list)) for item in value.values())):
                rendered = ", ".join(f"{_clean(sub, 40)}={_clean(item, 40)}"
                                     for sub, item in sorted(value.items()))
            else:
                rendered = ", ".join(_clean(sub, 60) for sub in sorted(value)[:6])
                if len(value) > 6:
                    rendered += ", ..."
            lines.append(f"{_clean(key, 80)}: {rendered}")
        else:
            lines.append(f"{_clean(key, 80)}: {_clean(value)}")
        if len(lines) >= MAX_SUBJECT_LINES:
            lines.append(f"... and {len(payload) - len(skip) - len(lines)} more payload keys")
            break
    return lines


def _subject_decision(body: dict[str, Any]) -> list[str]:
    payload = body.get("payload")
    if not isinstance(payload, dict):
        return ["(receipt payload is not an object)"]
    lines: list[str] = []
    for key in ("overall_verdict", "meta_verdict", "verdict"):
        if isinstance(payload.get(key), str):
            lines.append(f"{key}: {_clean(payload[key], 60)}")
    used: set[str] = {"overall_verdict", "meta_verdict", "verdict"}
    rows = payload.get("flagships")
    if isinstance(rows, list) and rows and all(isinstance(r, dict) for r in rows[:1]):
        lines.extend(_flagship_lines(rows)[:MAX_SUBJECT_LINES])
        used.add("flagships")
    repos = payload.get("repos")
    if isinstance(repos, list) and repos:
        lines.extend(_repo_summary(repos)[:MAX_SUBJECT_LINES + 2])
        used.add("repos")
    if "flagged_agents" in payload and isinstance(payload.get("flagged_agents"), list):
        lines.append(f"flagged_agents: {len(payload['flagged_agents'])} "
                     + ", ".join(_clean(a, 60) for a in payload["flagged_agents"][:6]))
        used.add("flagged_agents")
    lines.extend(_detail_lines(payload, used))
    return lines or ["(no decision fields recorded)"]


def render_digest(envelope: Any) -> str:
    """Render one receipt envelope into its auditor digest text."""
    reason = digest_error(envelope)
    if reason is not None:
        raise ReceiptDigestError(reason)
    payload_bytes = base64.b64decode(envelope["payload"], validate=True)
    body = _loads_exact(payload_bytes.decode("utf-8"))
    signed = envelope["signed"]
    lines: list[str] = []
    lines.append("SZL readiness receipt digest (" + DIGEST_SCHEMA + ")")
    lines.append("Read-only rendering of the envelope's own claims; this digest verifies nothing.")
    lines.append("")
    lines.append("identity")
    lines.append(f"  agent:          {_clean(body['agent'], 100)}")
    lines.append(f"  receipt schema: {RECEIPT_SCHEMA}")
    lines.append(f"  doctrine:       {_doctrine_line(body)}")
    lines.append("")
    lines.append("timestamps")
    lines.append(f"  emitted_at_utc: {_clean(body['emitted_at_utc'], 40)}")
    lines.append("")
    lines.append("verification references (claims as recorded; UNVERIFIED here)")
    lines.append(f"  payloadType:    {_clean(envelope['payloadType'], 80)}")
    lines.append(f"  payloadSha256:  {_clean(envelope['payloadSha256'], 64)} (recomputed over payload bytes: match)")
    lines.append(f"  signed:         {str(signed).lower()}" + ("  [claim only]" if signed else "  (honest unsigned envelope)"))
    if signed:
        signature = envelope["signatures"][0]
        lines.append(f"  signature:      alg={_clean(signature.get('alg'), 20)} "
                     f"keyid={_clean(signature.get('keyid'), 32)}  [claim only]")
        lines.append(f"  publicKeyB64:   {_clean(envelope.get('publicKeyB64'), 24)}... (claimed signer key; untrusted)")
    lines.append(f"  fleet key pin:  {FLEET_KEY_PIN}")
    lines.append("  verify via:     " + "; ".join(VERIFY_VIA))
    lines.append("")
    lines.append("subject and decision (as claimed by the receipt payload)")
    lines.extend(f"  {line}" for line in _subject_decision(body))
    lines.append("")
    return "\n".join(lines)


def render_receipt_bytes(data: bytes) -> str:
    """Parse receipt bytes (UTF-8 JSON) and render; fail closed with bounded reasons."""
    try:
        envelope = _loads_exact(data.decode("utf-8"))
    except UnicodeDecodeError:
        raise ReceiptDigestError("receipt file is not UTF-8") from None
    except (ValueError, TypeError):
        raise ReceiptDigestError("receipt file is not JSON") from None
    return render_digest(envelope)


def main(argv: list[str] | None = None) -> int:
    args = list(sys.argv[1:] if argv is None else argv)
    if not args or args[0] in ("-h", "--help"):
        print("usage: renderer.py RECEIPT.json [RECEIPT.json ...]")
        print("Render Khipu readiness receipts into auditor-readable digests (read-only).")
        return 0 if args else 2
    failures = 0
    for index, path in enumerate(args):
        if index:
            print("")
        try:
            with open(path, "rb") as handle:
                data = handle.read(MAX_PAYLOAD_BYTES * 2)
        except OSError:
            print(f"receipt-digest: cannot read receipt file: {_clean(path, 160)}",
                  file=sys.stderr)
            failures += 1
            continue
        try:
            sys.stdout.write(render_receipt_bytes(data))
        except ReceiptDigestError as error:
            print(f"receipt-digest: refused: {error}", file=sys.stderr)
            failures += 1
    return 1 if failures else 0


if __name__ == "__main__":
    raise SystemExit(main())
