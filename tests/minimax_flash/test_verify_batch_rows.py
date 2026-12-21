"""Static receipt checks use only synthetic tables and a tiny local source tree."""

import csv

import pytest

from scripts.maintenance.minimax_flash import verify_batch_rows as verify


def write_csv(path, columns, rows):
    with path.open("w", encoding="utf-8-sig", newline="") as stream:
        csv.writer(stream).writerows([columns, *rows])


def batch_row(key, evidence, level="STATIC"):
    return [f"04/{key}", key, level, evidence, "trace", "expected", "negative", "read", "gap", "owner"]


@pytest.fixture
def review(tmp_path):
    root = tmp_path / "repo"
    source = root / "frontend/src"
    source.mkdir(parents=True)
    (source / "api.ts").write_text("let alpha = 0;\nlet alphabet = 1;\n", encoding="utf-8")
    queue = tmp_path / "queue.csv"
    write_csv(queue, ["batch", "key", "id"], [["ALIAS-01", "04/alpha", "alpha"]])
    out = tmp_path / "artifacts"
    out.mkdir()
    return root, queue, out


def cli(review, *extra):
    root, queue, out = review
    return verify.main([
        "--root", str(root), "--queue", str(queue), "--artifacts", str(out), *extra,
    ])


def test_queue_excludes_reports_and_separates_coordinates_from_symbols(review):
    _, _, out = review
    rows = [batch_row("alpha", "api.ts:1,2 | api.ts:1-2 | api.ts:1(alpha) | api.ts::alpha/alphabet")]
    write_csv(out / "ALIAS-01.csv", verify.RESULT_FIELDS, rows)
    for extra in ("new-files.csv", "batch-row-verification.csv"):
        write_csv(out / extra, ["field"], [["api.ts:999"]])
    result = verify.verify_batches(*review, all_rows=True)
    assert result["batches"] == result["picks_checked"] == result["rows_checked"] == 1
    assert result["status_counts"] == {"RANGE_ONLY": 3, "SYMBOL_MATCH": 3}
    assert not result["problems"]
    assert cli(review, "--all-rows") == 0


@pytest.mark.parametrize(("citation", "status"), [
    ("api.ts:1-3", "STALE"),
    ("api.ts:2-1", "STALE"),
    ("api.ts:0", "STALE"),
    ("api.ts:2(alpha)", "SYMBOL_MISMATCH"),
    ("api.ts::alpha:2", "SYMBOL_MISMATCH"),
    ("api.ts::absent", "SYMBOL_MISMATCH"),
    ("wrong/api.ts:1", "MISSING"),
    ("../api.ts:1", "OUTSIDE_SCOPE"),
    ("C:\\outside\\api.ts:1", "OUTSIDE_SCOPE"),
    ("/outside/api.ts:1", "OUTSIDE_SCOPE"),
    (".project-local/runs/offline/api.ts:1", "OUTSIDE_SCOPE"),
])
def test_ref_failures_have_nonzero_exit(review, citation, status):
    _, _, out = review
    write_csv(out / "ALIAS-01.csv", verify.RESULT_FIELDS, [batch_row("alpha", citation)])
    result = verify.verify_batches(*review)
    assert result["status_counts"] == {status: 1}
    assert result["problems"][0]["key"] == "04/alpha"
    assert cli(review) == 1


def test_bare_name_must_be_unique_and_explicit_path_must_match(review):
    root, _, out = review
    (root / "scripts").mkdir()
    (root / "scripts/api.ts").write_text("let foo = 0;", encoding="utf-8")
    tide = root / verify.TIDE
    tide.mkdir(parents=True)
    (tide / "workspace.js").write_text("let name = 1;", encoding="utf-8")
    row = batch_row("alpha", "api.ts:1 | frontend/src/api.ts:1 | workspace.js:1")
    write_csv(out / "ALIAS-01.csv", verify.RESULT_FIELDS, [row])
    result = verify.verify_batches(*review)
    assert result["status_counts"] == {"AMBIGUOUS": 1, "RANGE_ONLY": 2}


def test_no_explicit_reference_is_not_positive_evidence(review):
    _, _, out = review
    write_csv(out / "ALIAS-01.csv", verify.RESULT_FIELDS, [batch_row("alpha", "Historical", "HISTORICAL")])
    result = verify.verify_batches(*review)
    assert result["picks_without_refs"] == 1
    assert result["refs_checked"] == 0
    assert cli(review) == 1


def test_empty_directory_and_duplicate_or_missing_rows_are_incomplete(review):
    _, _, out = review
    assert cli(review) == 2
    row = batch_row("alpha", "api.ts:1")
    for rows in ([], [row, row], [batch_row("other", "api.ts:1")], [row[:-1]],
                 [batch_row("alpha", "api.ts:1", "PASS")], [batch_row("alpha", " ")]):
        write_csv(out / "ALIAS-01.csv", verify.RESULT_FIELDS, rows)
        assert cli(review) == 2


def test_queue_checks_all_keys_even_in_sample_mode(review):
    _, queue, out = review
    keys = ["alpha", "beta", "gamma", "delta"]
    write_csv(queue, ["batch", "key", "id"], [["ALIAS-01", "04/" + k, k] for k in keys])
    rows = [batch_row(k, "api.ts:1") for k in keys]
    rows[1][2] = "UNVERIFIED"
    write_csv(out / "ALIAS-01.csv", verify.RESULT_FIELDS, rows)
    result = verify.verify_batches(*review)
    assert result["rows_checked"] == 4
    assert result["picks_checked"] == 3
    assert [r["key"] for r in result["detail"][0]["checks"]] == ["04/alpha", "04/delta", "04/beta"]
    rows[2][1] = "wrong"
    write_csv(out / "ALIAS-01.csv", verify.RESULT_FIELDS, rows)
    assert cli(review) == 2


def test_missing_duplicate_and_escaping_queue_entries_are_rejected(review):
    _, queue, _ = review
    row = ["ALIAS-01", "04/alpha", "alpha"]
    for rows in ([], [row, row], [["../ALIAS-01", *row[1:]]]):
        write_csv(queue, ["batch", "key", "id"], rows)
        with pytest.raises(ValueError):
            verify.read_queue(queue)
