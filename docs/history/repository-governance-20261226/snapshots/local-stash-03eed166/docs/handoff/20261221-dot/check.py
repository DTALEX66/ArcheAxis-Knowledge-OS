"""Read-only validation for the DOT checkout after restoring SUP-042."""
import csv
import hashlib
import json
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def load(path):
    return json.loads(path.read_bytes())


def rows(path):
    with path.open(encoding="utf-8-sig", newline="") as stream:
        return list(csv.DictReader(stream))


def require(ok, label):
    if not ok:
        raise SystemExit(f"UNVERIFIED {label}")


ui = load(ROOT / "docs/current/AAOS-UI-AUTHORITY.json")
require(ui["version"] == "20261221-tide-liquid-r6" and
        sha(ROOT / ui["entry"]) == ui["sha256"] ==
        "82d5a13b930343dfff69d036f4ca389b343edea3f2ea3e6ad715340bbb1d24d1", "r6")
require(sha(ROOT / "frontend/src/assets/brand/AAOS-2.svg") ==
        "07d3a4e5aea9ff7db4f76b28c0bc18d3ff196eadb526650c265c5904df057fcb", "brand")
for number, count in [(1, 30), (3, 535), (4, 156), (5, 255), (6, 21), (7, 21)]:
    path, = (HERE / "ledger").glob(f"{number:02d}-*.csv")
    table = rows(path)
    require(len(table) == count, path.name)
    if number == 3:
        index = ROOT / ".project-local/archives/frontend-ui/records" / ui["version"] / "能力与方向索引.csv"
        require(Counter(v["来源"] for v in table) == {
            "原始能力": 186, "兼容方向": 185, "平台特色": 72, "未来扩展": 26,
            "页面职责": 22, "调研补充": 20, "蓝图交叉项": 13, "教学情境": 11,
        }, "entry groups")
        ids = {v["编号"] for v in table}
        require(len(ids) == 535 and ids == {v["编号"] for v in rows(index)}, "entry ids")
        require(len({v["锚点"] for v in table}) == 535, "anchors")
mf = HERE / "minimax"
review = rows(mf / "review-1018.csv")
require(len({v["batch"] for v in review}) == 90 and
        len({v["key"] for v in review}) == len(review) == 1018, "review")
mapping = load(mf / "merge.json")["sources"]
require(len(mapping) == 28 and sum(bool(v["integrated"]) for v in mapping.values()) == 10, "source list")
for name, record in mapping.items():
    require(sha(mf / "original" / (name + ".source")) == record["source"], name)
    if record["integrated"]:
        require((ROOT / name).is_file(), name)
evidence = HERE / "evidence"
for name, digest in load(evidence / "checks.json")["images"].items():
    require(sha(evidence / name) == digest, name)
print("PASS handoff inventory only | r6 | 30 groups | 535 entries | 90 batches | 1018 rows | 28 originals")
