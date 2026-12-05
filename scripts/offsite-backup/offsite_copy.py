#!/usr/bin/env python3
"""offsite_copy.py — copy the newest age-encrypted Platform Postgres backup from R2 to an off-account destination.

Destination implemented here: GitHub Release assets in the EXISTING private repository
szl-holdings/alloyscape-estate-backup (a different provider from Cloudflare R2, $0, no new signup).
One release per UTC month (tag `platform-db-offsite-YYYY-MM`) collects that month's daily ciphertexts.
The destination is Stephen's call: the workflow is gated by repository variable
PLATFORM_BACKUP_OFFSITE_ENABLED (default off) and nothing here enables it.

Guarantees:
  - Never decrypts. Reads the R2 object and manifest, checks ciphertext sha256 against the manifest,
    and checks the age header (`age-encryption.org/v1`). Refuses anything that is not age ciphertext.
  - Refuses to upload if the destination repository is not private.
  - Uploads only `<name>.dump.age` and the manifest `<name>.manifest.json` (sizes, hashes, counts; no data).
  - Idempotent: an asset with the same name already present is left alone.

Required env (names only):
  R2_ACCOUNT_ID, R2_BACKUP_ACCESS_KEY_ID, R2_BACKUP_SECRET_ACCESS_KEY, PLATFORM_BACKUP_BUCKET
  OFFSITE_GITHUB_TOKEN     token with Contents: write on the destination private repo only
Optional env:
  OFFSITE_GITHUB_REPO      default szl-holdings/alloyscape-estate-backup
  OFFSITE_SOURCE_PREFIX    default platform/
  OFFSITE_DRY_RUN          'true' = verify and report only, no upload
"""
import datetime, hashlib, hmac, json, os, sys, urllib.error, urllib.parse, urllib.request
import xml.etree.ElementTree as ET

AGE_HEADER = b"age-encryption.org/v1\n"
GH = "https://api.github.com"
GH_UPLOADS = "https://uploads.github.com"


def log(msg):
    print(f"[offsite] {msg}", file=sys.stderr, flush=True)


def need(name):
    v = os.environ.get(name, "").strip()
    if not v:
        raise SystemExit(f"[offsite] missing required env: {name}")
    return v


def _sign(k, m):
    return hmac.new(k, m.encode(), hashlib.sha256).digest()


def r2(method, bucket, key="", query=None):
    acct = need("R2_ACCOUNT_ID")
    ak, sk = need("R2_BACKUP_ACCESS_KEY_ID"), need("R2_BACKUP_SECRET_ACCESS_KEY")
    host = f"{acct}.r2.cloudflarestorage.com"
    now = datetime.datetime.now(datetime.timezone.utc)
    amz, ds = now.strftime("%Y%m%dT%H%M%SZ"), now.strftime("%Y%m%d")
    path = "/" + bucket + ("/" + urllib.parse.quote(key, safe="/") if key else "")
    q = urllib.parse.urlencode(sorted((query or {}).items()), quote_via=urllib.parse.quote)
    ph = hashlib.sha256(b"").hexdigest()
    ch = f"host:{host}\nx-amz-content-sha256:{ph}\nx-amz-date:{amz}\n"
    sh = "host;x-amz-content-sha256;x-amz-date"
    creq = "\n".join([method, path, q, ch, sh, ph])
    scope = f"{ds}/auto/s3/aws4_request"
    sts = "\n".join(["AWS4-HMAC-SHA256", amz, scope, hashlib.sha256(creq.encode()).hexdigest()])
    k = _sign(_sign(_sign(_sign(("AWS4" + sk).encode(), ds), "auto"), "s3"), "aws4_request")
    sig = hmac.new(k, sts.encode(), hashlib.sha256).hexdigest()
    auth = f"AWS4-HMAC-SHA256 Credential={ak}/{scope}, SignedHeaders={sh}, Signature={sig}"
    url = f"https://{host}{path}" + (f"?{q}" if q else "")
    req = urllib.request.Request(url, method=method, headers={"Authorization": auth, "x-amz-date": amz, "x-amz-content-sha256": ph})
    with urllib.request.urlopen(req, timeout=600) as r:
        return r.read()


def list_r2(bucket, prefix):
    keys, token = [], None
    while True:
        q = {"list-type": "2", "prefix": prefix}
        if token:
            q["continuation-token"] = token
        root = ET.fromstring(r2("GET", bucket, "", q))
        ns = {"s": root.tag.split("}")[0].strip("{")} if root.tag.startswith("{") else {}
        find = (lambda el, t: el.find(f"s:{t}", ns)) if ns else (lambda el, t: el.find(t))
        for c in (root.findall("s:Contents", ns) if ns else root.findall("Contents")):
            keys.append(find(c, "Key").text)
        trunc = find(root, "IsTruncated")
        if trunc is not None and trunc.text == "true":
            token = find(root, "NextContinuationToken").text
        else:
            return keys


def gh_token():
    tok = os.environ.get("OFFSITE_GITHUB_TOKEN", "").strip()
    if tok:
        return tok
    # Local dry runs only: fall back to the gh CLI's own login (never printed).
    if os.environ.get("OFFSITE_DRY_RUN", "false").strip().lower() == "true":
        import subprocess
        p = subprocess.run(["gh", "auth", "token"], capture_output=True, text=True)
        if p.returncode == 0 and p.stdout.strip():
            return p.stdout.strip()
    raise SystemExit("[offsite] missing required env: OFFSITE_GITHUB_TOKEN")


def gh(method, url, body=None, ctype="application/json"):
    tok = gh_token()
    headers = {"Authorization": f"Bearer {tok}", "Accept": "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28"}
    data = None
    if body is not None:
        data = body if isinstance(body, bytes) else json.dumps(body).encode()
        headers["Content-Type"] = ctype
    req = urllib.request.Request(url, data=data, method=method, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=600) as r:
            raw = r.read()
            return r.status, (json.loads(raw) if raw else None)
    except urllib.error.HTTPError as e:
        return e.code, None


def main():
    bucket = need("PLATFORM_BACKUP_BUCKET")
    repo = os.environ.get("OFFSITE_GITHUB_REPO", "szl-holdings/alloyscape-estate-backup").strip()
    prefix = os.environ.get("OFFSITE_SOURCE_PREFIX", "platform/")
    dry = os.environ.get("OFFSITE_DRY_RUN", "false").strip().lower() == "true"

    keys = list_r2(bucket, prefix)
    manifests = sorted(k for k in keys if k.endswith(".manifest.json"))
    if not manifests:
        raise SystemExit("[offsite] no backup manifest found in R2")
    mkey = manifests[-1]
    manifest = json.loads(r2("GET", bucket, mkey))
    artifact = manifest["artifact"]
    akey = mkey.rsplit("/", 1)[0] + "/" + artifact
    if not artifact.endswith(".age"):
        raise SystemExit(f"[offsite] refusing: artifact {artifact} is not an .age file")
    cipher = r2("GET", bucket, akey)
    if not cipher.startswith(AGE_HEADER):
        raise SystemExit("[offsite] refusing: artifact does not start with the age header (not ciphertext)")
    got = hashlib.sha256(cipher).hexdigest()
    if got != manifest.get("ciphertext_sha256"):
        raise SystemExit("[offsite] refusing: ciphertext sha256 does not match manifest")
    log(f"newest backup {manifest.get('name')}: {len(cipher)} ciphertext bytes, sha256 matches manifest")

    st, info = gh("GET", f"{GH}/repos/{repo}")
    if st != 200 or not info:
        raise SystemExit(f"[offsite] cannot read destination repo {repo} (HTTP {st})")
    if not info.get("private"):
        raise SystemExit(f"[offsite] refusing: destination repo {repo} is not private")

    day = datetime.datetime.now(datetime.timezone.utc)
    tag = f"platform-db-offsite-{day:%Y-%m}"
    st, rel = gh("GET", f"{GH}/repos/{repo}/releases/tags/{tag}")
    if st == 404 and not dry:
        st, rel = gh("POST", f"{GH}/repos/{repo}/releases", {
            "tag_name": tag, "name": f"Platform DB off-account copies {day:%Y-%m}", "draft": False, "prerelease": True,
            "body": "Age-encrypted Platform Postgres backups copied from R2 szl-platform-db-backups. Ciphertext only."})
    if st == 404 and dry:
        log(f"dry run: release {tag} does not exist yet (would be created)")
        rel = {"assets": []}
    if not rel:
        raise SystemExit(f"[offsite] cannot get/create release {tag} (HTTP {st})")
    existing = {a["name"] for a in rel.get("assets", [])}
    manifest_bytes = json.dumps(manifest, indent=2).encode() + b"\n"
    uploads = [(artifact, cipher, "application/octet-stream"), (mkey.rsplit("/", 1)[1], manifest_bytes, "application/json")]
    results = []
    for name, blob, ctype in uploads:
        if name in existing:
            log(f"already present: {name}")
            results.append({"asset": name, "status": "present"})
            continue
        if dry:
            log(f"dry run: would upload {name} ({len(blob)} bytes) to {repo} release {tag}")
            results.append({"asset": name, "status": "would-upload"})
            continue
        st, asset = gh("POST", f"{GH_UPLOADS}/repos/{repo}/releases/{rel['id']}/assets?name={urllib.parse.quote(name)}", blob, ctype)
        if st != 201:
            raise SystemExit(f"[offsite] upload failed for {name} (HTTP {st})")
        if asset.get("size") != len(blob):
            raise SystemExit(f"[offsite] size mismatch after upload for {name}")
        log(f"uploaded {name} ({len(blob)} bytes)")
        results.append({"asset": name, "status": "uploaded"})
    print(json.dumps({"source": akey, "destination_repo": repo, "release_tag": tag, "ciphertext_sha256": got, "assets": results}))


if __name__ == "__main__":
    main()
