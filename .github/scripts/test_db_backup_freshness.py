#!/usr/bin/env python3
"""Credential-free tests for manifest-pair freshness (never accesses R2)."""
import copy
import json
import pathlib
import unittest
from datetime import datetime, timedelta, timezone

import check_db_backup_freshness as gate

NOW = datetime(2026, 12, 24, 18, tzinfo=timezone.utc)
MAX_AGE = 93600


def stamp(d):
    return d.isoformat().replace("+00:00", "Z")


def fixture(hours=2):
    start = NOW - timedelta(hours=hours)
    finished = start + timedelta(minutes=2)
    uploaded = finished + timedelta(seconds=3)
    name = "platform-" + start.strftime("%Y%m%dT%H%M%SZ")
    prefix = "platform/" + uploaded.strftime("%Y/%m/%d") + "/" + name + "/" + name
    manifest = {
        "format": "szl-pg-backup/1", "name": name, "artifact":name+".dump.age",
        "snapshot_taken_at": stamp(start), "finished_at": stamp(finished),
        "encryption": {"tool":"age"}, "plaintext_bytes":200, "ciphertext_bytes":300,
        "plaintext_sha256":"a"*64, "ciphertext_sha256":"b"*64,
        "database":"synthetic_do_not_log", "row_counts":{"synthetic.private":10},
    }
    raw = json.dumps(manifest).encode()
    m = {"Key":prefix+".manifest.json","Size":len(raw),"LastModified":stamp(uploaded+timedelta(seconds=1)),"ETag":'"'+"1"*32+'"'}
    a = {"Key":prefix+".dump.age","Size":300,"LastModified":stamp(uploaded),"ETag":'"'+"2"*32+'"'}
    return m,a,manifest


class FreshnessTests(unittest.TestCase):
    def setUp(self):
        self.m, self.a, self.manifest = fixture()
        self.listing={"Contents":[self.m,self.a]}
        self.head = {"ContentLength":self.a["Size"],"ETag":self.a["ETag"],"LastModified":self.a["LastModified"]}
        self.calls = []
        self.override_raw = None

    def aws(self,args):
        self.calls.append(args)
        if args[0] == "list-objects-v2":
            return self.listing
        if args[0] == "get-object":
            self.assertEqual(args[args.index("--key")+1],self.m["Key"])
            self.assertEqual(args[args.index("--if-match")+1],self.m["ETag"])
            self.assertIn("--range",args)
            pathlib.Path(args[-1]).write_bytes(self.override_raw if self.override_raw is not None else json.dumps(self.manifest).encode())
            return {}
        if args[0] == "head-object":
            self.assertEqual(args[args.index("--key")+1],self.a["Key"])
            return self.head
        raise AssertionError("non-read-only or unknown request")

    def check(self, run_at=None):
        return gate.check(bucket="fixture",endpoint="https://fixture.invalid",run_at=stamp(NOW-timedelta(hours=2)) if run_at is None else run_at,
                          now=NOW,max_age=MAX_AGE,aws=self.aws)

    def fail_reason(self,reason,run_at=None):
        with self.assertRaisesRegex(gate.Unavailable,"^"+reason+"$"):
            self.check(run_at)

    def mutate(self, **fields):
        self.manifest.update(fields)
        self.m["Size"]=len(json.dumps(self.manifest).encode())

    def test_complete_pair(self):
        result=self.check()
        self.assertEqual(result["snapshot_age_s"],7200)
        self.assertEqual([c[0] for c in self.calls],["list-objects-v2","get-object","head-object"])
        self.assertNotIn("synthetic",json.dumps(result))
        self.assertNotIn("--no-paginate",self.calls[0])
        self.assertNotIn("--max-items",self.calls[0])

    def test_recent_unrelated_object_cannot_mask_stale_pair(self):
        self.m,self.a,self.manifest=fixture(30)
        self.listing={"Contents":[self.m,self.a,{"Key":"platform/unrelated.txt","Size":1,"LastModified":stamp(NOW),"ETag":'"aaa"'}]}
        self.fail_reason("MANIFEST_OBJECT_STALE_OR_FUTURE")
        self.assertEqual(len(self.calls),1)

    def test_recent_orphan_manifest_cannot_mask_stale_pair(self):
        self.m,self.a,self.manifest=fixture(30)
        orphan,_,_=fixture(1)
        self.listing={"Contents":[self.m,self.a,orphan]}
        self.fail_reason("MANIFEST_OBJECT_STALE_OR_FUTURE")

    def test_missing_dump(self):
        self.listing={"Contents":[self.m]}
        self.fail_reason("NO_COMPLETE_BACKUP_PAIR")

    def test_missing_manifest(self):
        self.listing={"Contents":[self.a]}
        self.fail_reason("NO_COMPLETE_BACKUP_PAIR")

    def test_artifact_stale_even_if_manifest_fresh(self):
        self.a["LastModified"]=stamp(NOW-timedelta(hours=40))
        self.fail_reason("ARTIFACT_OBJECT_STALE_OR_FUTURE")

    def test_old_snapshot_with_fresh_reuploaded_objects(self):
        self.m,self.a,self.manifest=fixture(30)
        self.m["LastModified"]=stamp(NOW-timedelta(seconds=1))
        self.a["LastModified"]=stamp(NOW-timedelta(seconds=2))
        self.listing={"Contents":[self.m,self.a]}
        self.fail_reason("SNAPSHOT_STALE_OR_FUTURE")

    def test_newest_complete_pair(self):
        older_m,older_a,_=fixture(20)
        self.listing={"Contents":[older_m,self.a,older_a,self.m]}
        self.assertEqual(self.check()["snapshot_age_s"],7200)

    def test_missing_or_future_run(self):
        self.fail_reason("SUCCESSFUL_BACKUP_RUN_UNAVAILABLE","")
        self.fail_reason("BACKUP_RUN_STALE_OR_FUTURE",stamp(NOW+timedelta(seconds=1)))
        self.assertEqual(self.calls,[])

    def test_incomplete_listing_rejected(self):
        for field in ("NextToken","NextContinuationToken","IsTruncated"):
            self.listing[field]=True
            self.fail_reason("LISTING_INCOMPLETE")
            del self.listing[field]

    def test_duplicate_listing_rejected(self):
        self.listing["Contents"].append(copy.copy(self.m))
        self.fail_reason("LISTING_DUPLICATE_KEY")

    def test_invalid_manifest_binding(self):
        for key,value in (("ciphertext_bytes",301),("ciphertext_bytes",True),("artifact","another.dump.age"),
                          ("ciphertext_sha256","invalid"),("format","other"),("name","wrong")):
            with self.subTest(key=key,value=value):
                old=self.manifest[key]
                self.mutate(**{key:value})
                self.fail_reason("MANIFEST_BINDING_INVALID")
                self.mutate(**{key:old})

    def test_malformed_manifest(self):
        self.override_raw=b'{'
        self.m["Size"]=1
        self.fail_reason("JSON_INVALID")

    def test_wrong_manifest_size(self):
        self.m["Size"]+=1
        self.fail_reason("MANIFEST_SIZE_MISMATCH")

    def test_manifest_bound(self):
        self.m["Size"]=gate.MAX_MANIFEST_BYTES+1
        self.fail_reason("MANIFEST_TOO_LARGE")
        self.assertEqual(len(self.calls),1)

    def test_head_replacement(self):
        self.head["ETag"]='"'+("3"*32)+'"'
        self.fail_reason("ARTIFACT_CHANGED_AFTER_LIST")

    def test_snapshot_name_mismatch(self):
        self.mutate(snapshot_taken_at=stamp(NOW-timedelta(hours=3)))
        self.fail_reason("MANIFEST_TIME_INVALID")

    def test_future_object_rejected(self):
        self.m["LastModified"]=stamp(NOW+timedelta(seconds=1))
        self.fail_reason("MANIFEST_OBJECT_STALE_OR_FUTURE")

    def test_manifest_before_artifact(self):
        self.m["LastModified"]=stamp(gate.timestamp(self.a["LastModified"])-timedelta(seconds=1))
        self.fail_reason("UPLOAD_ORDER_INVALID")

    def test_other_filename_never_selected(self):
        self.listing={"Contents":[self.m|{"Key":"platform/2026/12/24/a.manifest.json"},self.a]}
        self.fail_reason("NO_COMPLETE_BACKUP_PAIR")


if __name__=="__main__":
    unittest.main()
