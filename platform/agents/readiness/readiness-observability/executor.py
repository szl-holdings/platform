#!/usr/bin/env python3
"""
READINESS-OBSERVABILITY executor.

For each flagship:
  - Send a sample request carrying a unique W3C `traceparent` header.
  - Poll the OTel collector `/recent` endpoint to confirm the trace landed
    (Wire D continuity — does the trace context propagate end to end?).
  - Curl /metrics and confirm the required counters are exposed.

Emits a signed trace-continuity matrix: for each flagship, whether Wire D
propagated and which required counters are present.

Honest behaviour: missing flagship URL or collector URL -> SKIPPED, never
GREEN. No fabricated trace IDs claimed as "landed".

Author: Yachay <yachay@szlholdings.dev>
"""
from __future__ import annotations

import http.client
import json
import math
import os
import re
import sys
import time
import urllib.error
import urllib.request
import uuid

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "_lib"))
import khipu  # noqa: E402

AGENT = "readiness-observability"
OTEL_COLLECTOR_URL = os.environ.get("OTEL_COLLECTOR_URL")
REQUIRED_COUNTERS = [
    "khipu_receipts_signed_total",
    "khipu_receipts_verified_total",
    "gate_decisions_total",
    "http_requests_total",
]

# Parse sample lines, not HELP/TYPE comments or arbitrary mentions. These fixed
# ASCII counter names support both ordinary and quoted Prometheus text syntax.
_QUOTED = r'"(?:[^"\\\n]|\\[\\"n])*"'
_LABEL_NAME = rf'(?:[a-zA-Z_][a-zA-Z0-9_]*|{_QUOTED})'
_LABEL = rf'{_LABEL_NAME}[ \t]*=[ \t]*{_QUOTED}'
_LABELS = rf'(?:{_LABEL}(?:[ \t]*,[ \t]*{_LABEL})*[ \t]*,?)?'
_NAMES = '|'.join(re.escape(name) for name in REQUIRED_COUNTERS)
_NUMBER = r'[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?'
_SAMPLE = re.compile(
    rf'[ \t]*(?:(?P<name>{_NAMES})(?:\{{[ \t]*(?P<labels>{_LABELS})[ \t]*\}})?'
    rf'|\{{[ \t]*"(?P<quoted>{_NAMES})"(?:[ \t]*,[ \t]*(?P<quoted_labels>{_LABELS}))?[ \t]*\}})'
    rf'[ \t]+(?P<value>{_NUMBER})(?:[ \t]+(?P<timestamp>[+-]?[0-9]+))?[ \t]*'
)
_LABEL_PAIR = re.compile(rf'(?P<name>{_LABEL_NAME})[ \t]*=[ \t]*{_QUOTED}')


def observed_counters(body: str) -> dict[str, bool]:
    """Report complete, finite nonnegative samples for required exact names.

    This bounded text check does not establish metric type, freshness,
    monotonicity or collector continuity. Unsupported/malformed lines provide
    no positive evidence. A final unterminated line may be a truncated read.
    """
    found = {name: False for name in REQUIRED_COUNTERS}
    # Prometheus separates samples with LF only; splitlines() also splits
    # valid Unicode label characters and can turn embedded prose into samples.
    for line in body.split('\n')[:-1]:
        match = _SAMPLE.fullmatch(line)
        if not match:
            continue
        labels = match['labels'] or match['quoted_labels'] or ''
        label_names = [json.loads(p['name'], strict=False) if p['name'].startswith('"') else p['name']
                       for p in _LABEL_PAIR.finditer(labels)]
        if len(label_names) != len(set(label_names)) or '__name__' in label_names:
            continue
        value = float(match['value'])
        if not math.isfinite(value) or value < 0:
            continue
        timestamp = match['timestamp']
        if timestamp is not None:
            try:
                if not -(2 ** 63) <= int(timestamp) < 2 ** 63:
                    continue
            except ValueError:
                # Python may reject extremely long integer strings before
                # conversion. Untrusted exposition must not abort the probe.
                continue
        found[match['name'] or match['quoted']] = True
    return found


def _traceparent() -> tuple[str, str]:
    trace_id = uuid.uuid4().hex + uuid.uuid4().hex[:0]  # 32 hex chars
    trace_id = (trace_id + "0" * 32)[:32]
    span_id = uuid.uuid4().hex[:16]
    return trace_id, f"00-{trace_id}-{span_id}-01"


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def _get(url: str, headers: dict | None = None, timeout: float = 6.0,
         echo: list[str] | None = None, metrics: bool = False) -> tuple[int, str]:
    try:
        req = urllib.request.Request(url, headers=headers or {})
        with urllib.request.build_opener(_NoRedirect()).open(req, timeout=timeout) as resp:
            data = resp.read(65537)
            if metrics:
                # Only complete LF-terminated samples in the bounded prefix count.
                return resp.status, data[:65536].decode('utf-8', 'replace')
            if echo is not None:
                echo.extend(resp.headers.get_all('traceparent', []))
            if len(data) > 65536 or (resp.length is not None and resp.length != 0):
                return resp.status, ''
            try:
                return resp.status, data.decode('utf-8')
            except UnicodeDecodeError:
                return resp.status, ''
    except urllib.error.HTTPError as exc:
        exc.close()
        return exc.code, ''
    except (OSError, ValueError, http.client.HTTPException):
        return 0, ''


def _object(pairs):
    obj = dict(pairs)
    if len(obj) != len(pairs):
        raise ValueError('duplicate JSON field')
    return obj


def _finite(raw):
    value = float(raw)
    if not math.isfinite(value):
        raise ValueError('nonfinite JSON number')
    return value


def _parse(body):
    return json.loads(body, object_pairs_hook=_object, parse_constant=_finite, parse_float=_finite)


def _items(obj, key):
    values = obj[key]
    if not isinstance(values, list) or not all(isinstance(v, dict) for v in values):
        raise ValueError('expected array of objects')
    return values


def _organ_child(body, echoes, service, trace_id, parent):
    if len(echoes) != 1:
        return None
    match = re.fullmatch(rf'00-{trace_id}-([0-9a-f]{{16}})-01', echoes[0])
    if not match or match[1] in (parent, '0' * 16):
        return None
    try:
        data = _parse(body)
        if (isinstance(data, dict) and data.get('schema') == 'szl.organ.healthz/v2'
                and data.get('organ') == service and data.get('status') == 'ok'
                and data.get('trace_context') is True and data.get('span_exported') is True):
            return match[1]
    except (ValueError, RecursionError):
        pass
    return None


def _nanos(value):
    # OTLP JSON uses decimal strings. The organ exporters also send integers.
    if isinstance(value, str) and re.fullmatch(r'[1-9][0-9]{0,19}', value):
        value = int(value)
    if type(value) is not int or not 0 < value < 2**64:
        raise ValueError('invalid timestamp')
    return value


def _health_span(span, service):
    prefixed = service in ('a11oy', 'killinchu')
    if span['name'] != (f'{service} GET /healthz' if prefixed else 'GET /healthz'):
        return False
    strings = {'http.method': 'GET', 'http.request.method': 'GET',
               'http.route': '/healthz', 'url.path': '/healthz', 'szl.service': service}
    seen = set()
    for attr in _items(span, 'attributes') if 'attributes' in span else []:
        key, value = attr['key'], attr['value']
        if not isinstance(key, str) or key in seen:
            return False
        seen.add(key)
        if key in strings and value != {'stringValue': strings[key]}:
            return False
        if key in ('http.status_code', 'http.response.status_code'):
            if not isinstance(value, dict) or set(value) != {'intValue'}:
                return False
            code = value['intValue']
            if not ((type(code) is int and code == 200) or code == '200'):
                return False
    return True


def _observed(body, service, trace_id, parent, child, started):
    """Require one fresh OTLP health span, with all evidence on the same record."""
    try:
        data = _parse(body)
        if not isinstance(data, dict) or set(data) != {'resourceSpans'}:
            return False
        matches = 0
        for group in _items(data, 'resourceSpans'):
            attrs = _items(group['resource'], 'attributes')
            names = [a['value'] for a in attrs if a['key'] == 'service.name']
            organs = [a['value'] for a in attrs if a['key'] == 'szl.organ']
            for scope in _items(group, 'scopeSpans'):
                for span in _items(scope, 'spans'):
                    if span['traceId'] != trace_id:
                        continue
                    matches += 1
                    expected = [{'stringValue': service}]
                    if names != expected or (organs and organs != expected):
                        return False
                    sid = span['spanId']
                    if (not re.fullmatch('[0-9a-f]{16}', sid) or sid in (parent, '0' * 16)
                            or (child is not None and sid != child)
                            or span['parentSpanId'] != parent or not _health_span(span, service)
                            or type(span['kind']) is not int or span['kind'] != 2):
                        return False
                    status = span.get('status', {})
                    if not isinstance(status, dict) or 'error' in status:
                        return False
                    code = status.get('code', 0)
                    if type(code) is not int or code not in (0, 1):
                        return False
                    if not (started <= _nanos(span['startTimeUnixNano'])
                            <= _nanos(span['endTimeUnixNano']) <= time.time_ns()):
                        return False
        return matches == 1
    except (KeyError, TypeError, ValueError, RecursionError):
        return False


def check_flagship(base: str, service: str | None = None) -> dict:
    trace_id, tp = _traceparent()
    parent = tp.split('-')[2]
    echoes = []
    started = time.time_ns()
    status, health = _get(f"{base}/healthz", headers={"traceparent": tp}, echo=echoes)
    landed = None
    if OTEL_COLLECTOR_URL:
        landed = False
        organ = service in ('amaru', 'rosie', 'sentra')
        child = _organ_child(health, echoes, service, trace_id, parent) if organ else None
        if status == 200 and health and service and (not organ or child):
            for _ in range(10):
                time.sleep(1.0)
                st, body = _get(f"{OTEL_COLLECTOR_URL.rstrip('/')}/recent")
                if st == 200 and _observed(body, service, trace_id, parent, child, started):
                    landed = True
                    break
    # metrics counters
    ms, mbody = _get(f"{base}/metrics", metrics=True)
    counters = observed_counters(mbody) if ms == 200 else \
        {c: False for c in REQUIRED_COUNTERS}
    return {
        "request_status": status,
        "traceparent": tp,
        "wire_d_propagated": landed,
        "metrics_status": ms,
        "required_counters": counters,
    }


def main() -> int:
    matrix = []
    for fl in khipu.FLAGSHIPS:
        base = khipu.flagship_url(fl)
        if not base:
            matrix.append({"flagship": fl["name"], "status": "SKIPPED",
                           "reason": f"{fl['url_env']} not set"})
            continue
        res = check_flagship(base.rstrip("/"), service=fl["name"])
        matrix.append({"flagship": fl["name"], **res})
    payload = {
        "otel_collector": OTEL_COLLECTOR_URL or "(unset)",
        "required_counters": REQUIRED_COUNTERS,
        "trace_continuity_matrix": matrix,
    }
    khipu.emit(AGENT, payload)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
