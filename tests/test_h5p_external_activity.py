"""Exercise the external H5P capture contract without a player or real identities."""

import base64
import copy
import json
from zipfile import ZipFile

import pytest

from scripts.ingest import h5p_external_activity as h5p


def fixture():
    params = {"question": "Sample", "answers": [{"text": "first"}, {"text": "second"}]}
    content = h5p.encode(params).encode()
    material = h5p.fixed_material("k_one", "2" * 64, h5p.digest(content), "quiz-one")
    answered = {"object_id": "urn:local:example:quiz", "verb": h5p.ANSWERED, "interaction_type": "choice",
                "result": {"response": "0", "success": False, "completion": True, "score": {"raw": 0}},
                "actor": {"name": "EXCLUDED-IDENTITY"}}
    capture = {"fixed_extracted_params_sha256": material["params_sha256"],
               "official_source_archive_sha256": material["package_sha256"],
               "original_subcontent_id": "quiz-one", "external_draft_state": {"answers": [1]}, "events": [answered]}
    return material, params, capture


def test_unsubmitted_draft_has_no_inferred_result():
    material, params, capture = fixture()
    capture["events"] = []
    assert h5p.project(capture, material, params) == {
        "external_answered": None, "external_draft_state": {"answers": [1]}}


@pytest.mark.parametrize("change", ["digest", "package", "subcontent", "out_of_range", "duplicate", "mixed",
                                    "unsupported_result", "unknown_response", "bool_index"])
def test_rejects_wrong_material_or_ambiguous_capture(change):
    material, params, capture = fixture()
    if change == "digest":
        capture["fixed_extracted_params_sha256"] = "0" * 64
    if change == "package":
        capture["official_source_archive_sha256"] = "0" * 64
    if change == "subcontent":
        capture["original_subcontent_id"] = "other"
    if change == "out_of_range":
        capture["external_draft_state"] = {"answers": [2]}
    if change == "duplicate":
        capture["events"].append(capture["events"][0])
    if change == "mixed":
        capture["events"].append({"verb": "attempted", "object_id": "urn:another:quiz"})
    if change == "unsupported_result":
        capture["events"][0]["interaction_type"] = "free-text"
    if change == "unknown_response":
        capture["events"][0]["result"]["response"] = "3"
    if change == "bool_index":
        capture["external_draft_state"] = {"answers": [True]}
    with pytest.raises(ValueError):
        h5p.project(capture, material, params)


def test_core_roundtrip_scopes_capture_and_retains_distinct_draft(tmp_path):
    material, params, capture = fixture()
    package = tmp_path / "course.h5p"
    action = {"subContentId": "quiz-one", "library": "H5P.MultiChoice 1.9", "params": params}
    with ZipFile(package, "w") as archive:
        archive.writestr(h5p.CONTENT_JSON, json.dumps({"presentation": {"slides": [
            {"elements": [{"action": action}]},
        ]}}))
    material["package_sha256"] = capture["official_source_archive_sha256"] = h5p.digest(package.read_bytes())
    sources = {}
    for sid, value in (("params", params), ("capture", capture)):
        content = h5p.encode(value).encode()
        sources[sid] = {"source_id": sid, "sha256": h5p.digest(content),
                        "content_base64": base64.b64encode(content).decode()}
    records = {}
    def call(method, path, body=None):
        if path == "/api/v1/knowledge-items/k_one/v3":
            return {"knowledge_id": "k_one", "anchor_id": "anchor", "source_id": "params"}
        if path.startswith("/api/v1/sources/"):
            return sources[path.split("/")[4]]
        if method == "POST" and path == h5p.RECORDS:
            rid = body["record_id"]
            duplicate = rid in records
            item = {"record": copy.deepcopy(body), "scoring_status": "not_scored", "withdrawn": False}
            if duplicate:
                assert records[rid] == item
            records[rid] = item
            return {"item": item, "duplicate": duplicate}
        return records[path.rsplit("/", 1)[1]]
    receipt = h5p.save(call, material, "attempt", "capture", sources["capture"]["sha256"])
    assert not receipt["duplicate"]
    assert h5p.save(call, material, "attempt", "capture", sources["capture"]["sha256"])["duplicate"]
    rid = receipt["record_id"]
    record = records[rid]["record"]
    assert (record["scope"], record["privacy"], record["producer_kind"]) == ("personal", "local_only", "external_material")
    assert record["knowledge_id"] == record["knowledge_version"] == "k_one"
    assert "EXCLUDED-IDENTITY" not in record["content"]
    result = h5p.read(call, material, "attempt")
    assert result["external_answered"]["result"] == capture["events"][0]["result"]
    assert json.loads(result["contentUserData"][0]["state"]) == {"answers": [1]}
    assert result["external_answered"]["result"]["response"] == "0"

    # A desktop-created record retains the same projection despite JSON formatting
    # and integral score representation differences; booleans are still invalid.
    old_content = record["content"]
    projection = json.loads(old_content)
    projection["external_answered"]["result"]["score"]["raw"] = 0.0
    record["content"] = json.dumps(projection, indent=2)
    assert h5p.read(call, material, "attempt") == result
    projection["external_answered"]["result"]["score"]["raw"] = False
    record["content"] = json.dumps(projection)
    with pytest.raises(ValueError, match="does not match retained sources"):
        h5p.read(call, material, "attempt")
    projection["external_answered"]["result"]["score"]["raw"] = 0.0
    projection["external_draft_state"]["answers"][0] = 1.0
    record["content"] = json.dumps(projection)
    with pytest.raises(ValueError, match="does not match retained sources"):
        h5p.read(call, material, "attempt")
    record["content"] = old_content
    resumed = h5p.resume(call, package, "k_one", material["params_sha256"], "quiz-one", "attempt")
    assert resumed == {"record_id": rid, "material": material, "scoring_status": "not_scored",
                       "player": {"name": "h5p-standalone", "version": "3.8.2",
                                  "options": {"saveFreq": 100, "contentUserData": result["contentUserData"]}}}
    with pytest.raises(ValueError, match="differs from retained parameters"):
        h5p.read(call, material, "attempt", package_params={**params, "question": "Different"})
    with pytest.raises(ValueError, match="one identified"):
        h5p.resume(call, package, "k_one", material["params_sha256"], "other-quiz", "attempt")
    records[rid]["withdrawn"] = True
    with pytest.raises(ValueError, match="unavailable"):
        h5p.read(call, material, "attempt")
    records[rid]["withdrawn"] = False
    sources["params"]["content_base64"] = base64.b64encode(b"modified").decode()
    with pytest.raises(ValueError, match="source bytes"):
        h5p.read(call, material, "attempt")


def test_read_for_different_revision_cannot_return_old_state():
    material, _, _ = fixture()
    other = {**material, "params_sha256": "0" * 64}
    for field, value in (("params_sha256", "0" * 64), ("package_sha256", "7" * 64),
                         ("subcontent_id", "other"), ("knowledge_id", "k_two")):
        assert h5p.record_id(material, "same") != h5p.record_id({**material, field: value}, "same")
    assert h5p.record_id(other, "first") != h5p.record_id(other, "second")


def test_cli_rejects_non_loopback_base(capsys):
    args = ["read", "--knowledge", "k", "--package-sha256", "a" * 64, "--params-sha256", "b" * 64,
            "--subcontent", "x", "--attempt", "1"]
    assert h5p.main(args, session=("https://example.invalid", "EXCLUDED-TOKEN")) == 1
    err = capsys.readouterr().err
    assert "local Core" in err and "EXCLUDED-TOKEN" not in err
