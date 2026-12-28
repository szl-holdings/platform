"""
SZL Agentic-GPU — vllm_backend.py
=================================
The endpoint ADAPTER the resident daemon can flip to when the betterwithage
RTX 5000 is upgraded from **Ollama** to **vLLM** (Agent.xpu STEP 1 — the
throughput server). It chooses which OpenAI-compatible endpoint the daemon
talks to and probes liveness honestly, keeping Ollama as a fallback.

Both servers speak the same OpenAI-compatible wire protocol, so the scheduler
and the daemon's reactive/proactive logic do NOT change — this module only
decides *which base URL* the daemon's injectable `endpoint=`/`probe=` point at:

  - **vLLM**   `$SZL_VLLM_ENDPOINT` (e.g. `https://gpu.example/v1`) — preferred
               when it serves; exposes `/health` (liveness) + `/metrics`.
  - **Ollama** `$SZL_OLLAMA_ENDPOINT` — honest fallback; current open-weight,
               no-key server. Liveness via `GET /v1/models`.

Endpoints are configuration, never source constants. Accepted: `https://`, or
`http://` to a loopback host. Plaintext `http://` to a private or tailnet IP
needs `SZL_ALLOW_INSECURE_LAN=1`; plaintext to anything else is refused. An
unset endpoint is "not configured": it is never probed and cannot serve.

DOCTRINE (v11/v12):
  - **No box access inferred here.** This control plane runs OFF-box today; the
    probes never raise, send no key, and a probe miss is reported honestly (not
    masked). Real serving + the `vllm serve …` bring-up is a Forge/box step.
  - **open-weight only; never commit a key.** `qwen2.5-coder:32b` is open; both
    endpoints are no-key on the LAN.
  - **`sovereign:true` ONLY when a local endpoint actually serves.** The adapter
    reports which endpoint answered (or that NEITHER did → router fallback); it
    never claims sovereignty for an endpoint that didn't respond. The half-state
    (banner sovereign while a router serves) is the only unacceptable outcome.
  - **An answering Ollama is not proof the model is local.** Ollama proxies
    `:cloud` models (e.g. `kimi-k3.1-pro:cloud` → `https://ollama.com`) through
    the same `/v1` API. Ollama is sovereign only when its native `/api/tags`
    lists the model with no `remote_host`; cloud, missing or unreadable is not.
  - Pure stdlib (urllib). No scheduler change. Reactive is never gated here.

Pattern + motivation: **Agent.xpu** (Han et al., arXiv:2506.24045, 2025) —
keep inference local on the device; vLLM is the throughput-flow server that the
slack signal (`vllm_metrics.py`) reads to fill idle GPU cycles with proactive
work without starving reactive turns.
"""
from __future__ import annotations

import functools
import ipaddress
import json
import os
import urllib.error
import urllib.request
from dataclasses import dataclass, asdict
from typing import Callable, Mapping, Optional
from urllib.parse import urlsplit

# OpenAI-compatible base URLs come from the environment (no-key servers).
VLLM_ENDPOINT_ENV = "SZL_VLLM_ENDPOINT"        # vLLM (throughput upgrade)
OLLAMA_ENDPOINT_ENV = "SZL_OLLAMA_ENDPOINT"    # Ollama (honest fallback)
INSECURE_LAN_ENV = "SZL_ALLOW_INSECURE_LAN"    # "1" admits plaintext to private IPs

_TAILNET = ipaddress.ip_network("100.64.0.0/10")


def _is_loopback(host: str) -> bool:
    if host.lower() == "localhost":
        return True
    try:
        return ipaddress.ip_address(host).is_loopback
    except ValueError:
        return False


def _is_private_address(host: str) -> bool:
    """True only for a private or tailnet IP literal; hostnames never qualify."""
    try:
        ip = ipaddress.ip_address(host)
    except ValueError:
        return False
    return ip.is_private or (ip.version == 4 and ip in _TAILNET)


def _insecure_lan_allowed(environ: Optional[Mapping[str, str]] = None) -> bool:
    env = os.environ if environ is None else environ
    return env.get(INSECURE_LAN_ENV, "").strip() == "1"


def validate_endpoint(url: str, *, allow_insecure_lan: bool = False) -> str:
    """Return `url` without a trailing slash, or raise ValueError (fail closed)."""
    url = url.strip()
    parts = urlsplit(url)
    if parts.scheme not in ("https", "http") or not parts.hostname:
        raise ValueError(f"endpoint must be an https:// or http:// URL with a host: {url!r}")
    if parts.username is not None or parts.password is not None:
        raise ValueError("endpoint must not carry credentials in the URL")
    if parts.scheme == "http" and not _is_loopback(parts.hostname):
        if not (allow_insecure_lan and _is_private_address(parts.hostname)):
            raise ValueError(
                f"plaintext http:// is allowed only to loopback, or to a private IP with "
                f"{INSECURE_LAN_ENV}=1: {url!r}")
    return url.rstrip("/")


def endpoint_from_env(name: str,
                      environ: Optional[Mapping[str, str]] = None) -> Optional[str]:
    """The validated endpoint in env var `name`, None when unset; raises if invalid."""
    env = os.environ if environ is None else environ
    raw = env.get(name, "").strip()
    if not raw:
        return None
    return validate_endpoint(raw, allow_insecure_lan=_insecure_lan_allowed(env))


def _configured_or_none(name: str) -> Optional[str]:
    try:
        return endpoint_from_env(name)
    except ValueError:
        return None


# Endpoints configured at import, for callers that read them (None when unset or
# invalid). select_backend() re-reads the environment and raises on bad values.
VLLM_ENDPOINT = _configured_or_none(VLLM_ENDPOINT_ENV)
OLLAMA_ENDPOINT = _configured_or_none(OLLAMA_ENDPOINT_ENV)

# Default open-weight model served on the RTX 5000 (no key, open license).
DEFAULT_MODEL = "qwen2.5-coder:32b"

# Probe is liveness-only: short timeout, never raises, no key, no body sent.
_PROBE_TIMEOUT_S = 2.0


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    """A different resource cannot attest the configured probe's health."""

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def _http_get(url: str, timeout: float) -> Optional[int]:
    """GET `url`, return the HTTP status code, or None on any failure.

    Never raises. Sends no auth header and does not follow redirects.
    Callers distinguish successful probes from errors and unavailable routes.
    """
    try:
        req = urllib.request.Request(url, method="GET")
        opener = urllib.request.build_opener(_NoRedirect())
        with opener.open(req, timeout=timeout) as resp:
            return int(resp.status)
    except urllib.error.HTTPError as e:        # answered, but non-2xx
        try:
            return int(e.code)
        finally:
            e.close()
    except Exception:                          # noqa: BLE001 - DNS/conn/timeout
        return None


_MAX_JSON_BYTES = 1 << 20


def _http_get_json(url: str, timeout: float) -> Optional[object]:
    """GET `url` and parse its JSON body, or None on any failure.

    Same rules as `_http_get`: no auth header, no redirects, never raises. A
    non-2xx status, an oversized body or invalid JSON is None, not evidence.
    """
    try:
        req = urllib.request.Request(url, method="GET")
        opener = urllib.request.build_opener(_NoRedirect())
        with opener.open(req, timeout=timeout) as resp:
            if not 200 <= int(resp.status) < 300:
                return None
            raw = resp.read(_MAX_JSON_BYTES + 1)
    except Exception:                          # noqa: BLE001 - HTTP/DNS/conn/timeout
        return None
    if len(raw) > _MAX_JSON_BYTES:
        return None
    try:
        return json.loads(raw)
    except ValueError:
        return None


def probe_vllm_health(base: Optional[str] = None,
                      timeout: float = _PROBE_TIMEOUT_S) -> bool:
    """True iff the vLLM server answers liveness on `base`.

    vLLM exposes a bare `/health` at the SERVER root (sibling of `/v1`), so we
    strip a trailing `/v1` before probing. Only an unavailable `/health` route
    (404/405) falls back to `GET {base}/models`. Authentication failures,
    overload and unhealthy engines must not be masked by a model listing.
    Only a direct 2xx response counts as live; never raises. An unconfigured
    (None) endpoint is never probed.
    """
    if not base:
        return False
    base = base.rstrip("/")
    root = base[:-3] if base.endswith("/v1") else base
    status = _http_get(f"{root}/health", timeout)
    if status in (404, 405):
        status = _http_get(f"{base}/models", timeout)
    return status is not None and 200 <= status < 300


def probe_ollama(base: Optional[str] = None,
                 timeout: float = _PROBE_TIMEOUT_S) -> bool:
    """True iff the Ollama server answers on `base` (via `GET /v1/models`).

    Only a direct successful model-list response is live. An unrelated root
    page, redirect or HTTP error is not evidence of the model API. Never
    raises. An unconfigured (None) endpoint is never probed.
    """
    if not base:
        return False
    status = _http_get(f"{base.rstrip('/')}/models", timeout)
    return status is not None and 200 <= status < 300


def _server_root(base: str) -> str:
    return base.rstrip("/").removesuffix("/v1")


def _has_cloud_tag(name: str) -> bool:
    """Ollama names cloud-offloaded models `<name>:cloud` or `<name>:<size>-cloud`."""
    tag = name.rpartition(":")[2] if ":" in name else "latest"
    return tag == "cloud" or tag.endswith("-cloud")


def ollama_inventory(base: Optional[str],
                     timeout: float = _PROBE_TIMEOUT_S) -> Optional[dict]:
    """Ollama's model list split by where each model runs, from `GET /api/tags`.

    Returns `{"local": [names], "remote": {name: host}}`, or None when the
    endpoint does not report model locality (not Ollama, error, redirect, bad
    JSON). A model with `remote_host`/`remote_model` or a cloud tag is remote.
    """
    if not base:
        return None
    data = _http_get_json(f"{_server_root(base)}/api/tags", timeout)
    models = data.get("models") if isinstance(data, dict) else None
    if not isinstance(models, list):
        return None
    local: list = []
    remote: dict = {}
    for entry in models:
        if not isinstance(entry, dict):
            return None
        name = entry.get("name") or entry.get("model")
        if not isinstance(name, str) or not name:
            return None
        host = entry.get("remote_host")
        if host or entry.get("remote_model") or _has_cloud_tag(name):
            remote[name] = host if isinstance(host, str) and host else "ollama cloud tag"
        else:
            local.append(name)
    return {"local": local, "remote": remote}


def ollama_model_locality(base: Optional[str], model: str,
                          timeout: float = _PROBE_TIMEOUT_S) -> str:
    """Where `model` runs on the Ollama at `base`.

    `"local"` (installed weights), `"remote:<host>"` (cloud offload), `"absent"`
    (not installed) or `"unknown"` (locality not reported). A cloud-tagged name
    is remote without asking the server. Never raises.
    """
    if _has_cloud_tag(model):
        inv = ollama_inventory(base, timeout)
        host = (inv or {}).get("remote", {}).get(model)
        return f"remote:{host or 'ollama cloud tag'}"
    inv = ollama_inventory(base, timeout)
    if inv is None:
        return "unknown"
    names = {model, model + ":latest"} if ":" not in model else {model}
    for name, host in inv["remote"].items():
        if name in names:
            return f"remote:{host}"
    if names & set(inv["local"]):
        return "local"
    return "absent"


def probe_ollama_model(base: Optional[str], model: str,
                       timeout: float = _PROBE_TIMEOUT_S) -> bool:
    """True iff Ollama answers on `base` AND serves `model` from local weights."""
    return (probe_ollama(base, timeout)
            and ollama_model_locality(base, model, timeout) == "local")


@dataclass
class BackendChoice:
    """The honestly-resolved serving backend for the daemon to use.

    `sovereign` is True ONLY when a LOCAL endpoint actually answered (for Ollama,
    with `model` installed there: see `model_locality`). When both
    probes miss, `backend == "router-fallback"`, `endpoint is None`, and
    `sovereign is False` — the daemon must then report router fallback, never a
    sovereign banner.
    """
    backend: str                 # "vllm" | "ollama" | "router-fallback"
    endpoint: Optional[str]      # the /v1 base the daemon should call, or None
    sovereign: bool              # True only when a local endpoint served
    vllm_live: bool              # did the vLLM /health probe answer?
    ollama_live: bool            # did the Ollama probe answer?
    model: str                   # open-weight model name (no key)
    has_metrics: bool            # vLLM exposes /metrics; Ollama does not
    note: str
    model_locality: Optional[str] = None   # Ollama only: local|remote:<host>|absent|unknown

    def as_dict(self) -> dict:
        return asdict(self)


# Injectable probe types (for deterministic tests / replay; default to live HTTP).
ProbeFn = Callable[[], bool]


def select_backend(prefer_vllm: bool = True,
                   vllm_base: Optional[str] = None,
                   ollama_base: Optional[str] = None,
                   vllm_probe: Optional[ProbeFn] = None,
                   ollama_probe: Optional[ProbeFn] = None,
                   model: str = DEFAULT_MODEL,
                   environ: Optional[Mapping[str, str]] = None,
                   ollama_locality: Optional[Callable[[], str]] = None) -> BackendChoice:
    """Pick the serving backend honestly: vLLM if it serves, else Ollama, else
    router fallback.

    The daemon wires the result straight into its injectable seams:
        choice = select_backend()
        daemon = ResidentDaemon(endpoint=choice.endpoint,
                                probe=lambda ep: probe_vllm_health(ep))
    Probes are injectable so tests need no network. When `prefer_vllm` is False
    the order flips (Ollama-first), used to pin the current pre-upgrade default.

    Bases default to `$SZL_VLLM_ENDPOINT` / `$SZL_OLLAMA_ENDPOINT` (read from
    `environ`, else the process environment). An unconfigured base is never
    probed and cannot serve; an invalid one raises ValueError.

    An answering Ollama is sovereign only when `model` is installed there
    (`ollama_model_locality`, injectable as `ollama_locality`). A cloud-offloaded,
    missing or unreported model still selects Ollama, with `sovereign=False`.
    """
    lan = _insecure_lan_allowed(environ)
    vllm_base = (endpoint_from_env(VLLM_ENDPOINT_ENV, environ) if vllm_base is None
                 else validate_endpoint(vllm_base, allow_insecure_lan=lan))
    ollama_base = (endpoint_from_env(OLLAMA_ENDPOINT_ENV, environ) if ollama_base is None
                   else validate_endpoint(ollama_base, allow_insecure_lan=lan))
    v_probe = vllm_probe or (lambda: probe_vllm_health(vllm_base))
    o_probe = ollama_probe or (lambda: probe_ollama(ollama_base))

    vllm_live = vllm_base is not None and bool(v_probe())
    ollama_live = ollama_base is not None and bool(o_probe())

    order = ["vllm", "ollama"] if prefer_vllm else ["ollama", "vllm"]
    for which in order:
        if which == "vllm" and vllm_live:
            return BackendChoice(
                backend="vllm", endpoint=vllm_base, sovereign=True,
                vllm_live=vllm_live, ollama_live=ollama_live, model=model,
                has_metrics=True,
                note=("vLLM serving locally; /metrics available for slack-aware "
                      "piggybacking. sovereign:true (local endpoint answered)."))
        if which == "ollama" and ollama_live:
            locate = ollama_locality or (lambda: ollama_model_locality(ollama_base, model))
            locality = locate()
            local = locality == "local"
            if local:
                why = "sovereign:true (model is installed on this Ollama)."
            elif locality.startswith("remote:"):
                why = (f"sovereign:false (model {model!r} is served by "
                       f"{locality[len('remote:'):]}, not this machine).")
            elif locality == "absent":
                why = f"sovereign:false (model {model!r} is not installed on this Ollama)."
            else:
                why = "sovereign:false (Ollama did not report where the model runs)."
            return BackendChoice(
                backend="ollama", endpoint=ollama_base, sovereign=local,
                vllm_live=vllm_live, ollama_live=ollama_live, model=model,
                has_metrics=False, model_locality=locality,
                note=("Ollama fallback answered; no /metrics (slack falls back to "
                      "SAMPLE model). " + why))

    return BackendChoice(
        backend="router-fallback", endpoint=None, sovereign=False,
        vllm_live=vllm_live, ollama_live=ollama_live, model=model,
        has_metrics=False,
        note=("Neither local endpoint answered — honest router fallback. "
              "sovereign:false; do NOT show a sovereign banner."))


def daemon_kwargs(choice: Optional[BackendChoice] = None,
                  prefer_vllm: bool = True) -> dict:
    """Build the `endpoint=`/`probe=` kwargs for `daemon.ResidentDaemon`.

    Endpoint-agnostic: the scheduler/daemon need no change, we just point the
    daemon's injectable seams at the resolved backend. When the choice is a
    router fallback we still hand back the vLLM base as the *target* but a probe
    that reports the box is unreachable, so the daemon's posture stays honest
    (`sovereign:false`) rather than silently claiming a local serve.
    """
    c = choice or select_backend(prefer_vllm=prefer_vllm)
    target = c.endpoint or VLLM_ENDPOINT
    # daemon.ResidentDaemon expects `probe(endpoint) -> bool`; both probes take
    # the endpoint as their first argument, so they are passed directly.
    if c.backend == "vllm":
        probe = probe_vllm_health
    elif c.backend == "ollama":
        # Re-checks model locality every step: a cloud or missing model is never
        # a local serve, and installing it locally is picked up without reselecting.
        probe = functools.partial(probe_ollama_model, model=c.model)
    else:
        # Recovery requires a new selection, not an Ollama probe against the
        # fallback vLLM target that silently changes the selected posture.
        probe = lambda _ep: False
    return {"endpoint": target, "probe": probe, "_backend": c.backend,
            "_sovereign": c.sovereign}


# ===========================================================================
# SELF-TEST — no network. Probes are injected so the resolution logic is
# exercised deterministically across all three states.
#   - vLLM up                  -> backend "vllm", /metrics available, sovereign
#   - vLLM down, Ollama up      -> backend "ollama" fallback, no /metrics, sovereign
#   - both down                 -> router-fallback, endpoint None, NOT sovereign
#   - prefer_vllm=False         -> Ollama-first ordering honored
# Prints {"ok": true} iff every assertion holds.
# ===========================================================================
_SELFTEST_VLLM = "http://127.0.0.1:8000/v1"
_SELFTEST_OLLAMA = "http://127.0.0.1:11434/v1"


def _selftest() -> dict:
    out: dict = {"checks": []}

    def check(name, cond):
        out["checks"].append({name: bool(cond)})
        assert cond, f"FAILED: {name}"

    up = lambda: True
    down = lambda: False
    # Explicit loopback bases: the self-test never depends on the environment.
    bases = {"vllm_base": _SELFTEST_VLLM, "ollama_base": _SELFTEST_OLLAMA}

    # --- vLLM up: preferred, exposes /metrics, sovereign ------------------
    c_vllm = select_backend(vllm_probe=up, ollama_probe=up, **bases)
    check("vllm_preferred_when_up", c_vllm.backend == "vllm")
    check("vllm_endpoint_is_8000", c_vllm.endpoint == _SELFTEST_VLLM)
    check("vllm_has_metrics", c_vllm.has_metrics is True)
    check("vllm_sovereign", c_vllm.sovereign is True)

    # --- vLLM down, Ollama up: honest fallback, no /metrics, sovereign only
    # when the model is installed locally (locality injected: no network).
    local = lambda: "local"
    c_olla = select_backend(vllm_probe=down, ollama_probe=up,
                            ollama_locality=local, **bases)
    check("ollama_fallback_when_vllm_down", c_olla.backend == "ollama")
    check("ollama_endpoint_is_11434", c_olla.endpoint == _SELFTEST_OLLAMA)
    check("ollama_no_metrics", c_olla.has_metrics is False)
    check("ollama_sovereign_when_local_serves", c_olla.sovereign is True)

    # --- Ollama up but the model is cloud-offloaded: serves, NOT sovereign --
    c_cloud = select_backend(vllm_probe=down, ollama_probe=up,
                             ollama_locality=lambda: "remote:https://ollama.com",
                             model="kimi-k3.1-pro:cloud", **bases)
    check("ollama_cloud_model_selected", c_cloud.backend == "ollama")
    check("ollama_cloud_model_not_sovereign", c_cloud.sovereign is False)

    # --- both down: router fallback, NOT sovereign, no endpoint -----------
    c_none = select_backend(vllm_probe=down, ollama_probe=down, **bases)
    check("router_fallback_when_both_down", c_none.backend == "router-fallback")
    check("no_endpoint_when_both_down", c_none.endpoint is None)
    check("not_sovereign_when_both_down", c_none.sovereign is False)

    # --- prefer_vllm=False pins Ollama-first even when vLLM is up ----------
    c_pin = select_backend(prefer_vllm=False, vllm_probe=up, ollama_probe=up,
                           ollama_locality=local, **bases)
    check("ollama_first_when_not_preferring_vllm", c_pin.backend == "ollama")

    # --- daemon_kwargs hands back an endpoint + a probe -------------------
    kw = daemon_kwargs(choice=c_vllm)
    check("daemon_kwargs_endpoint", kw["endpoint"] == _SELFTEST_VLLM)
    check("daemon_kwargs_probe_callable", callable(kw["probe"]))
    kw_none = daemon_kwargs(choice=c_none)
    check("daemon_kwargs_not_sovereign_on_fallback",
          kw_none["_sovereign"] is False)

    # --- integration with the real daemon IF present (endpoint-agnostic) ---
    # The daemon takes injectable `endpoint=`/`probe=` (probe(endpoint)->bool),
    # so flipping to vLLM is a kwargs change with NO scheduler change.
    daemon_checked = False
    try:
        from daemon import ResidentDaemon  # type: ignore
    except ModuleNotFoundError as exc:
        if exc.name != "daemon":
            raise
        check("daemon_wiring_skipped_cleanly", True)
    else:
        # Inject a deterministic live probe (no network in the self-test); the
        # real bring-up uses daemon_kwargs(choice).probe → probe_vllm_health.
        d = ResidentDaemon(endpoint=c_vllm.endpoint, probe=lambda _ep: True)
        check("daemon_accepts_vllm_endpoint",
              getattr(d, "endpoint", None) == _SELFTEST_VLLM)
        d._update_posture()
        # Posture tracks the probe honestly: live probe → sovereign.
        check("daemon_posture_sovereign_when_probe_live",
              d.serving_local is True)
        # And a dead probe → honest router fallback (no fabricated sovereignty).
        d_dead = ResidentDaemon(endpoint=c_vllm.endpoint, probe=lambda _ep: False)
        d_dead._update_posture()
        check("daemon_posture_fallback_when_probe_dead",
              d_dead.serving_local is False)
        daemon_checked = True

    out["daemon_integration_exercised"] = daemon_checked
    out["model"] = DEFAULT_MODEL
    out["ok"] = True
    out["doctrine"] = ("vLLM preferred, Ollama honest fallback, router fallback "
                       "when neither local endpoint serves; sovereign:true ONLY "
                       "when a local endpoint answered; open-weight, no key; "
                       "scheduler unchanged (endpoint-agnostic).")
    return out


if __name__ == "__main__":
    print(json.dumps(_selftest(), indent=2))
