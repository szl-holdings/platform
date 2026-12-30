#!/usr/bin/env python3
"""edge_store_export.py — age-encrypted export of Cloudflare D1 / KV into same-account R2 prefixes.

Implements the edge-store plan (docs/operations/cloudflare-edge-store-backup-plan.md, platform#1132)
for these stores:
  - D1  szl-asset-registry          -> r2://<bucket>/d1/szl-asset-registry/<stamp>/
  - KV  szl-outside-monitor-state   -> r2://<bucket>/kv/szl-outside-monitor-state/<stamp>/
  - Workers Analytics Engine datasets x402_revenue and szl_guard_events (the only record of
    inference-guard payment decisions and revenue-tracker requests). Analytics Engine keeps rows for
    about three months, so these are copied out as one file per complete UTC day:
                                    -> r2://<bucket>/ae/<dataset>/YYYY/MM/DD/<dataset>-day-YYYYMMDD/
    Each run re-exports the last EDGE_AE_DAYS complete UTC days (default 2) under deterministic keys,
    so a missed run is covered by the next one and re-runs overwrite rather than duplicate.
    Rows are written exactly as the SQL API returns them, including _sample_interval.
szl-agents-studio-store is deliberately NOT supported here (needs a data-sharing decision first).

Safety:
  - Plaintext exists only in memory: source bytes are piped straight into `age --encrypt --recipient`,
    and only the ciphertext file is written to disk. Only ciphertext (+ a metadata-only manifest) is uploaded.
  - Refuses to upload unless every artifact starts with the age header.
  - The workflow that calls this is gated by repository variable EDGE_STORE_BACKUP_ENABLED (default off).
  - D1 export (POST .../export) can make that D1 database briefly unavailable while it runs; schedule it
    off-peak. KV export is read-only (list keys + bulk get).

Required env (names only):
  CLOUDFLARE_API_TOKEN        token with D1 read + Workers KV Storage read (export only)
  CF_AE_READ_API_TOKEN        token with Account Analytics read only (needed only for ae: stores)
  CF_ACCOUNT_ID
  BACKUP_AGE_RECIPIENT        age public key (age1...)
  R2_BACKUP_ACCESS_KEY_ID / R2_BACKUP_SECRET_ACCESS_KEY   R2 S3 credentials for the backup bucket
  EDGE_BACKUP_BUCKET          e.g. szl-platform-db-backups
Optional:
  EDGE_STORES                 comma list of: d1:szl-asset-registry, kv:szl-outside-monitor-state,
                              ae:x402_revenue, ae:szl_guard_events (default: the D1 and KV stores)
  EDGE_AE_DAYS                complete UTC days to (re-)export per ae: store, 1-7 (default 2)
  EDGE_BACKUP_OUT_DIR         local dir for ciphertext + manifest (default: temp dir)
  EDGE_BACKUP_UPLOAD          'false' = export + encrypt only, write nothing to R2 (local test). Default 'true'.
"""
import datetime, hashlib, hmac, json, os, subprocess, sys, tempfile, time, urllib.parse, urllib.request

CF_API = "https://api.cloudflare.com/client/v4"
AGE_HEADER = b"age-encryption.org/v1\n"
STORES = {
    "d1:szl-asset-registry": {"kind": "d1", "name": "szl-asset-registry", "id": "a6a4e23d-2406-4e3e-8575-3d566800203a", "prefix": "d1/szl-asset-registry"},
    "kv:szl-outside-monitor-state": {"kind": "kv", "name": "szl-outside-monitor-state", "id": "e6dc4856a8084f65a32efe257e91c52a", "prefix": "kv/szl-outside-monitor-state"},
    "ae:x402_revenue": {"kind": "ae", "name": "x402_revenue", "prefix": "ae/x402_revenue"},
    "ae:szl_guard_events": {"kind": "ae", "name": "szl_guard_events", "prefix": "ae/szl_guard_events"},
}
DEFAULT_STORES = ["d1:szl-asset-registry", "kv:szl-outside-monitor-state"]
AE_CHUNK_HOURS = 6


def log(msg):
    print(f"[edge-backup] {msg}", file=sys.stderr, flush=True)


def need(name):
    v = os.environ.get(name, "").strip()
    if not v:
        raise SystemExit(f"[edge-backup] missing required env: {name}")
    return v


def http(method, url, headers=None, body=None, timeout=120):
    data = None if body is None else (body if isinstance(body, bytes) else json.dumps(body).encode())
    req = urllib.request.Request(url, data=data, method=method, headers=headers or {})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.status, r.read()


def cf(method, path, body=None):
    tok = need("CLOUDFLARE_API_TOKEN")
    st, raw = http(method, CF_API + path, {"Authorization": f"Bearer {tok}", "Content-Type": "application/json"}, body)
    j = json.loads(raw)
    if not j.get("success"):
        raise SystemExit(f"[edge-backup] Cloudflare API error on {path.split('?')[0]}: {[e.get('message') for e in j.get('errors', [])]}")
    return j


# ---------- sources (return plaintext bytes held in memory only) ----------

def export_d1(acct, db_id, poll_seconds=3, max_wait=1800):
    body = {"output_format": "polling"}
    waited = 0
    while True:
        j = cf("POST", f"/accounts/{acct}/d1/database/{db_id}/export", body)
        res = j.get("result") or {}
        status = res.get("status")
        if status == "complete":
            url = res["result"]["signed_url"]
            _, sql = http("GET", url, timeout=600)
            return sql
        if status == "error":
            raise SystemExit(f"[edge-backup] D1 export failed: {res.get('error')}")
        bm = res.get("at_bookmark")
        if bm:
            body = {"output_format": "polling", "current_bookmark": bm}
        time.sleep(poll_seconds)
        waited += poll_seconds
        if waited > max_wait:
            raise SystemExit("[edge-backup] D1 export timed out")


def export_kv(acct, ns_id):
    keys, cursor = [], ""
    while True:
        q = "?limit=1000" + (f"&cursor={urllib.parse.quote(cursor)}" if cursor else "")
        j = cf("GET", f"/accounts/{acct}/storage/kv/namespaces/{ns_id}/keys{q}")
        keys.extend(j.get("result") or [])
        cursor = ((j.get("result_info") or {}).get("cursor")) or ""
        if not cursor:
            break
    lines = []
    names = [k["name"] for k in keys]
    meta = {k["name"]: k for k in keys}
    for i in range(0, len(names), 100):
        chunk = names[i:i + 100]
        j = cf("POST", f"/accounts/{acct}/storage/kv/namespaces/{ns_id}/bulk/get", {"keys": chunk, "type": "text", "withMetadata": True})
        values = (j.get("result") or {}).get("values") or {}
        for name in chunk:
            v = values.get(name)
            if isinstance(v, dict) and "value" in v:
                val, md = v.get("value"), v.get("metadata")
            else:
                val, md = v, meta[name].get("metadata")
            lines.append(json.dumps({"key": name, "value": val, "metadata": md, "expiration": meta[name].get("expiration")},
                                    ensure_ascii=False, separators=(",", ":")))
    data = ("\n".join(lines) + ("\n" if lines else "")).encode()
    return data, len(names)


def ae_sql(acct, query):
    tok = need("CF_AE_READ_API_TOKEN")
    st, raw = http("POST", f"{CF_API}/accounts/{acct}/analytics_engine/sql",
                   {"Authorization": f"Bearer {tok}", "Content-Type": "text/plain"}, query.encode(), timeout=300)
    if st != 200:
        raise SystemExit(f"[edge-backup] Analytics Engine SQL returned HTTP {st}")
    return raw


def export_ae_day(acct, dataset, day):
    """All rows of one complete UTC day, fetched in fixed chunks; fails closed if any chunk is short."""
    if not dataset.replace("_", "").isalnum():
        raise SystemExit("[edge-backup] refusing unexpected Analytics Engine dataset name")
    out, total = [], 0
    start = datetime.datetime(day.year, day.month, day.day, tzinfo=datetime.timezone.utc)
    for i in range(0, 24, AE_CHUNK_HOURS):
        a = (start + datetime.timedelta(hours=i)).strftime("%Y-%m-%d %H:%M:%S")
        b = (start + datetime.timedelta(hours=i + AE_CHUNK_HOURS)).strftime("%Y-%m-%d %H:%M:%S")
        where = f"timestamp >= toDateTime('{a}') AND timestamp < toDateTime('{b}')"
        n = int(json.loads(ae_sql(acct, f"SELECT count() AS n FROM {dataset} WHERE {where} FORMAT JSONEachRow"))["n"])
        if n == 0:
            continue
        rows = [ln for ln in ae_sql(acct, f"SELECT * FROM {dataset} WHERE {where} ORDER BY timestamp FORMAT JSONEachRow").splitlines() if ln.strip()]
        if len(rows) != n:
            raise SystemExit(f"[edge-backup] {dataset} {a}..{b}: expected {n} rows, got {len(rows)}; refusing a partial export")
        out.extend(rows)
        total += n
    return (b"\n".join(out) + (b"\n" if out else b"")), total


# ---------- encryption ----------

def age_encrypt(plaintext: bytes, recipient: str) -> bytes:
    p = subprocess.run(["age", "--encrypt", "--recipient", recipient], input=plaintext, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    if p.returncode != 0:
        raise SystemExit(f"[edge-backup] age failed: {p.stderr.decode()[:300]}")
    if not p.stdout.startswith(AGE_HEADER):
        raise SystemExit("[edge-backup] age output is not ciphertext; refusing")
    return p.stdout


# ---------- R2 (SigV4, S3 API) ----------

def _sign(k, m):
    return hmac.new(k, m.encode(), hashlib.sha256).digest()


def r2_put(acct, bucket, key, payload: bytes):
    ak, sk = need("R2_BACKUP_ACCESS_KEY_ID"), need("R2_BACKUP_SECRET_ACCESS_KEY")
    host = f"{acct}.r2.cloudflarestorage.com"
    now = datetime.datetime.now(datetime.timezone.utc)
    amz, ds = now.strftime("%Y%m%dT%H%M%SZ"), now.strftime("%Y%m%d")
    path = "/" + bucket + "/" + urllib.parse.quote(key, safe="/")
    ph = hashlib.sha256(payload).hexdigest()
    ch = f"host:{host}\nx-amz-content-sha256:{ph}\nx-amz-date:{amz}\n"
    sh = "host;x-amz-content-sha256;x-amz-date"
    creq = "\n".join(["PUT", path, "", ch, sh, ph])
    scope = f"{ds}/auto/s3/aws4_request"
    sts = "\n".join(["AWS4-HMAC-SHA256", amz, scope, hashlib.sha256(creq.encode()).hexdigest()])
    k = _sign(_sign(_sign(_sign(("AWS4" + sk).encode(), ds), "auto"), "s3"), "aws4_request")
    sig = hmac.new(k, sts.encode(), hashlib.sha256).hexdigest()
    auth = f"AWS4-HMAC-SHA256 Credential={ak}/{scope}, SignedHeaders={sh}, Signature={sig}"
    st, _ = http("PUT", f"https://{host}{path}", {"Authorization": auth, "x-amz-date": amz, "x-amz-content-sha256": ph}, payload, timeout=600)
    return st


def sha256(b):
    return hashlib.sha256(b).hexdigest()


def main():
    acct = need("CF_ACCOUNT_ID")
    recipient = need("BACKUP_AGE_RECIPIENT")
    if not (recipient.startswith("age1") and len(recipient) == 62):
        raise SystemExit("[edge-backup] BACKUP_AGE_RECIPIENT is not an age public key")
    bucket = need("EDGE_BACKUP_BUCKET")
    stores = [s.strip() for s in (os.environ.get("EDGE_STORES", "").strip() or ",".join(DEFAULT_STORES)).split(",") if s.strip()]
    unknown = [s for s in stores if s not in STORES]
    if unknown:
        raise SystemExit(f"[edge-backup] refusing unsupported store(s): {unknown} (supported: {list(STORES)})")
    out_dir = os.environ.get("EDGE_BACKUP_OUT_DIR") or tempfile.mkdtemp(prefix="edge-backup-")
    os.makedirs(out_dir, mode=0o700, exist_ok=True)
    stamp = datetime.datetime.now(datetime.timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    y, m, d = stamp[:4], stamp[4:6], stamp[6:8]
    try:
        ae_days = int(os.environ.get("EDGE_AE_DAYS", "2"))
    except ValueError:
        raise SystemExit("[edge-backup] EDGE_AE_DAYS must be an integer")
    if not 1 <= ae_days <= 7:
        raise SystemExit("[edge-backup] EDGE_AE_DAYS must be between 1 and 7")
    today = datetime.datetime.now(datetime.timezone.utc).date()
    jobs = []  # (store, spec, base, prefix, exporter, extra manifest fields)
    for s in stores:
        spec = STORES[s]
        if spec["kind"] == "ae":
            for back in range(ae_days, 0, -1):
                day = today - datetime.timedelta(days=back)
                ds = day.strftime("%Y%m%d")
                base = f"{spec['name']}-day-{ds}"
                window = {"window_start": f"{day.isoformat()}T00:00:00Z",
                          "window_end": f"{(day + datetime.timedelta(days=1)).isoformat()}T00:00:00Z"}
                jobs.append((s, spec, base, f"{spec['prefix']}/{ds[:4]}/{ds[4:6]}/{ds[6:8]}/{base}",
                             (lambda spec=spec, day=day: export_ae_day(acct, spec["name"], day)), window))
        else:
            base = f"{spec['name']}-{stamp}"
            jobs.append((s, spec, base, f"{spec['prefix']}/{y}/{m}/{d}/{base}", None, {}))
    summary = []
    for s, spec, base, prefix, exporter, extra in jobs:
        t0 = time.time()
        if spec["kind"] == "d1":
            plain = export_d1(acct, spec["id"])
            count = sum(1 for ln in plain.splitlines() if ln.startswith(b"CREATE TABLE"))
            ext, count_label = "sql", "create_table_statements"
        elif spec["kind"] == "kv":
            plain, count = export_kv(acct, spec["id"])
            ext, count_label = "jsonl", "key_count"
        else:
            plain, count = exporter()
            ext, count_label = "jsonl", "row_count"
        plain_sha, plain_len = sha256(plain), len(plain)
        cipher = age_encrypt(plain, recipient)
        del plain
        artifact = f"{base}.{ext}.age"
        cpath = os.path.join(out_dir, artifact)
        fd = os.open(cpath, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, "wb") as f:
            f.write(cipher)
        manifest = {
            "format": "szl-edge-backup/1",
            "store": s,
            "name": base,
            "exported_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
            "artifact": artifact,
            **extra,
            count_label: count,
            "plaintext_bytes": plain_len,
            "plaintext_sha256": plain_sha,
            "ciphertext_bytes": len(cipher),
            "ciphertext_sha256": sha256(cipher),
            "encryption": {"tool": "age", "recipient": recipient},
            "duration_ms": int((time.time() - t0) * 1000),
        }
        mpath = os.path.join(out_dir, f"{base}.manifest.json")
        with open(mpath, "w") as f:
            f.write(json.dumps(manifest, indent=2) + "\n")
        if os.environ.get("EDGE_BACKUP_UPLOAD", "true").strip().lower() == "false":
            log(f"{s}: {count_label}={count}, {plain_len} bytes -> {len(cipher)} encrypted bytes, upload skipped (EDGE_BACKUP_UPLOAD=false)")
            summary.append({"store": s, "prefix": None, "artifact": artifact, count_label: count, "ciphertext_sha256": manifest["ciphertext_sha256"]})
            continue
        # data first, manifest last: a manifest in R2 implies its artifact is complete
        for p, key in ((cpath, f"{prefix}/{artifact}"), (mpath, f"{prefix}/{base}.manifest.json")):
            with open(p, "rb") as f:
                blob = f.read()
            if p == cpath and not blob.startswith(AGE_HEADER):
                raise SystemExit("[edge-backup] refusing to upload non-ciphertext artifact")
            r2_put(acct, bucket, key, blob)
        log(f"{s}: {count_label}={count}, {plain_len} bytes -> {len(cipher)} encrypted bytes, uploaded to {bucket}/{prefix}/")
        summary.append({"store": s, "prefix": prefix, "artifact": artifact, count_label: count, "ciphertext_sha256": manifest["ciphertext_sha256"]})
    print(json.dumps(summary))


if __name__ == "__main__":
    main()
