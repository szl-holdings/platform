"""Read and write DR records only in the fixed private archive."""

import os
import re
import tempfile
from pathlib import Path

DATASET = "SZLHOLDINGS/readiness-dr-archives"
STORAGE = "private-hub-v1"


def private_client():
    from huggingface_hub import HfApi

    token = os.environ.get("HF_TOKEN")
    if not token or not token.strip():
        raise RuntimeError("archive authority unavailable")
    api = HfApi(endpoint="https://huggingface.co", token=token)
    info = api.dataset_info(DATASET, timeout=15)
    if info.id != DATASET or info.private is not True:
        raise RuntimeError("private archive identity not confirmed")
    return api


def readback(api, path: str, revision: str) -> bytes:
    if not isinstance(revision, str) or not re.fullmatch("[0-9a-f]{40}", revision):
        raise ValueError("invalid archive commit")
    # Avoid a shared Hub cache and require an actual download at the upload commit.
    with tempfile.TemporaryDirectory() as cache:
        local = api.hf_hub_download(DATASET, path, repo_type="dataset", revision=revision,
                                    force_download=True, cache_dir=cache)
        return Path(local).read_bytes()
