"""Join the private R468 crosswalk to this checkout without granting runtime qualification.

Run via scripts/runtime/dev.py -- python -B scripts/maintenance/audit_unified_coverage.py <zip>.
No extraction, network, worktree writes, edits to source registries or inferred feature passes.
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import html
import json
import re
import sys
import zipfile
from collections import Counter, defaultdict
from pathlib import Path
from urllib.parse import urlsplit

import yaml

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
from scripts import release_sbom  # noqa: E402
from scripts.runtime import dev  # noqa: E402

ARCHIVE = "49457ba67d54c1c747aec8e321898b2a91aa24f71954993e0a4d105c8a6a1564"
RESEARCH = "reports/history/aaos-research-20261225/"
SCOPE = {
    "FAMILY_DECLARATION_ONLY": "仅能力族有实现声明，细项未核",
    "PLANNED_NO_EXECUTION": "规划或尚未执行",
    "REFERENCE_ONLY": "仅参考",
    "DESIGN_INTENT_ONLY": "仅设计意图",
    "FORMAL_ROUTE_ONLY": "已接页面路由，业务未核",
    "HISTORICAL_DIRECTION_PARTIAL": "历史部分，待同版复验",
    "HISTORICAL_DIRECTION_NOT_EXECUTED": "历史未执行",
}


def check(condition, message):
    if not condition:
        raise ValueError(message)


def load(path):
    return json.loads((ROOT / path).read_bytes())


def sha(path):
    return hashlib.sha256((ROOT / path).read_bytes()).hexdigest()


def blob(path):
    data = (ROOT / path).read_bytes()
    return hashlib.sha1(f"blob {len(data)}\0".encode() + data).hexdigest()


def indexed(rows, key):
    result = {row[key]: row for row in rows}
    check(len(rows) == len(result), f"重复标识 {key}")
    return result


def read_archive(path):
    check(sha(path.resolve()) == ARCHIVE, "交叉表 ZIP 指纹不符")
    with zipfile.ZipFile(path) as archive:
        check(archive.testzip() is None, "ZIP CRC")
        members = json.loads(archive.read("artifact-integrity.json"))["members"]
        result = {}
        for name, expected in members.items():
            data = archive.read(name)
            check(len(data) == expected["bytes"] and hashlib.sha256(data).hexdigest() == expected["sha256"], name)
            if name.endswith(".json"):
                result[name.split("-")[0]] = json.loads(data)
        return result


def verify_projection(placement, source):
    """Decode generated TypeScript data, never execute the downloaded code."""
    code = (ROOT / "frontend/src/api/generated/capability-placement.ts").read_text("utf-8")
    check(f'sha256: "{sha(source)}"' in code, "P17 源指纹")
    fields = json.loads(re.search(r"const fieldNames = (\[.+\]) as const", code)[1])
    check(len(set(fields)) == 8, "P17 投影字段")
    strings = code.split("const strings: readonly string[] = [\n")[1].split("\n];")[0]
    table = code.split("const rows: readonly PlacementRow[] = [\n")[1].split("\n];")[0]
    values = [json.loads(line.removesuffix(",")) for line in strings.splitlines()]
    decoded = [json.loads(line.removesuffix(",")) for line in table.splitlines()]
    for (key, *indices), entry in zip(decoded, placement, strict=True):
        check(key == entry["id"] and all(0 <= i < len(values) for i in indices)
              and [values[i] for i in indices] == [entry[f] for f in fields], f"P17 {key}")


def verify_directory(entries):
    text = (ROOT / "frontend/src/spaces/capabilityTaskGroups.ts").read_text("utf-8")
    tasks, platforms = text.split("export const platformHistory:")
    task_ids = re.findall(r'^\s*\["([^"]+)",', tasks, re.MULTILINE)
    history, directions = platforms.split("const directions =")
    axes = re.findall(r'\["([a-z_]+)",', directions)
    matrix = load("docs/current/AAOS-KNOWLEDGE-COMPATIBILITY-MATRIX.json")
    check(axes == matrix["directions"], "兼容方向")
    current = {p["platform_key"] + "/" + axis: p["direction_results"][axis]["state"]
               for p in matrix["platforms"] for axis in axes}
    platform_rows = [json.loads(line.removesuffix(",")) for line in history.splitlines()
                     if line.strip().startswith('["')]
    projected = {key + "/" + axis: state for key, _, states in platform_rows
                 for axis, state in zip(axes, states, strict=True)}
    check(projected == current and len(current) == 185, "兼容矩阵与前端状态不同步")
    check(Counter(task_ids + list(current)) == Counter(row["id"] for row in entries), "P17 条目")
    for row in entries:
        if row["source"] == "兼容方向":
            check(current[row["id"]] == row["entryState"], row["id"])


def coverage(data):
    source = data["535"]["source"]
    check(blob(source) == data["535"]["sourceBlob"], source)
    entries = load(source)["entries"]
    check(len(indexed(entries, "id")) == 535, "能力范围")
    verify_projection(entries, source)
    verify_directory(entries)
    pages = indexed(data["22"]["pages"], "page")
    routes = (ROOT / "frontend/src/presentation/uiPages.ts").read_text("utf-8")
    route_ids = set(re.findall(r'page\("(\d\d)", [^\n]+?, true,', routes))
    check({"P" + key for key in route_ids} == set(pages) - {"Q", "GLOBAL", "GLOBAL-COLLAB"}, "页面")
    future = indexed(data["26"]["rows"], "id")
    check(set(future) == {e["id"] for e in entries if e["source"] == "未来扩展"}, "未来槽")
    families = indexed(load("config/capability-map.v1.json")["capabilities"], "capability_id")
    workers = load("services/python-workers/routes.json")["routes"]
    check(set(workers) == {key for f in families.values() for key in f["runtime_capabilities"]}, "工作器")
    for worker in workers.values():
        check((ROOT / "services/python-workers" / worker[0]).is_file(), worker[0])
    keys = ("id label source entryState familyId familyImplementationDeclaration evidenceBoundary "
            "landingPage navigationPrimary navigationSecondary").split()
    catalog = "originalIndexArea originalIndexStep catalogPage catalogRow".split()
    context = "displayContext discoveryMethod sourcePlacementEvidence crossEntryPoints".split()
    learning = load("docs/current/AAOS-LEARNING-ABSORPTION.json")
    routes = {}
    check(learning["decision"] == "SUP-047", "课堂与伴学范围")
    for upstream in learning["upstream"]:
        check((ROOT / upstream["retained_manifest"]).is_file(), upstream["repository"])
    for group in learning["groups"]:
        check((ROOT / group["owner"]).is_file() and group["remaining"], group["task"])
        for key in group["ids"]:
            check(key not in routes, f"重复学习归属 {key}")
            routes[key] = group
    check(routes.keys() <= indexed(entries, "id").keys(), "学习条目必须复用在册 ID")
    for entry, row in zip(entries, data["535"]["rows"], strict=True):
        route = routes.get(entry["id"], {})
        entry.update(learningTask=route.get("task"), learningOwner=route.get("owner"),
                     learningObjects=route.get("objects"), learningGap=route.get("remaining"))
        key = entry["id"]
        check([entry[k] for k in keys] == row[:10] and [entry[k] for k in catalog] == row[10][:4]
              and [entry[k] for k in context] == row[11:15], key)
        check(entry["actualLeafExecutionQualified"] is False, f"运行资格需独立回执 {key}")
        if key in future:
            check(future[key]["landingPage"] == entry["landingPage"], key)
        family = families.get(entry["familyId"], {})
        check(family.get("state") == entry["familyImplementationDeclaration"], key)
        page = pages[entry["landingPage"]]
        entry.update(scope=SCOPE[entry["evidenceBoundary"]], runtime="U", workflow=page["workflow"],
                     recoveryCheck=page["requiredAdverseStateAndFixedObject"], researchLinks=row[15],
                     familyRoutes=family.get("runtime_capabilities", []),
                     sourceSha256=sha(entry["sourcePlacementEvidence"]))
    return entries


def research(data):
    files = {}
    for row in data["132"]["rows"]:
        path = RESEARCH + row["sourcePath"]
        if path not in files:
            with (ROOT / path).open(encoding="utf-8-sig", newline="") as stream:
                files[path] = (blob(path), list(csv.reader(stream)))
        identity, records = files[path]
        check(identity == row["sourceBlob"] and row["product"] in records[row["sourceDataRow"]],
              row["researchKey"])
        reuse = row.get("actualReuseClarification") or {}
        row.update(currentSourceHashes={p: sha(p) for p in reuse.get("paths", [])},
                   scope=reuse.get("state", "仅调研"), limits=reuse.get("limits", "无已接入凭证"))
    images = load("docs/current/AAOS-SIDEGLASS-FINAL-DESIGN-MANIFEST.json")["images"]
    keys = "screen_id archive_id member sha256 bytes width height responsibility state_label_reference".split()
    check([[image[k] for k in keys] for image in images] == data["230"]["rows"], "视觉参考清单")
    return images


def openmaic(packages):
    base = ROOT / "services/learning-providers/openmaic/vendor"
    covered = {path for spec in release_sbom.SOURCE_ONLY_COMPONENTS for path in spec.get("manifests", {})}
    results = []
    for path in sorted(base.rglob("ORIGINALS.json")):
        info = load(path)
        members = info.get("originals") or info["files"]
        for key, item in members.items():
            target = (path.parent / key).resolve()
            check(target.is_relative_to(base) and sha(target) == (item if isinstance(item, str) else item["sha256"]),
                  f"OpenMAIC {key}")
        for dep in info.get("dependencies", []):
            lock = packages[dep["lock_key"]]
            check(lock["version"] == dep["version"] and lock["integrity"] == dep["npm_integrity"]
                  and lock["license"] == dep["license"], dep["name"])
        results.append(dict(path=path.relative_to(base).as_posix(), count=len(members),
                            license=info.get("license", "详见各依赖声明"),
                            sbomManifest=path.relative_to(ROOT).as_posix() in covered,
                            dependencies=info.get("dependencies", info.get("declared_dependencies",
                                                                          info.get("runtime_dependencies", {})))))
    return results


def verify_components(data, packages, imports):
    markers = {
        "react-colorful": "<HexColorPicker ",
        "LiquiKit": "function GlassSegmentedControl",
        "creativoma/liquid-glass": "<LiveNavBackdrop",
        "Neural Creator geometric subset": "function stableSeed",
        "JSON Canvas": "function CanvasDocumentPanel",
        "DeepTutor": "function DeepTutorLearningPanel",
        "OpenMAIC": "function OpenMaicScenePanel",
        "py-fsrs": "scheduler.review(",
        "H5P narrow continuation": "function H5pContinuationPanel",
    }
    for expected in data["mature"]["currentActualSourceSubset"]:
        expected["currentSourceHashes"] = {p: sha(p) for p in expected["sourceBlobs"]}
        dependency = expected.get("package")
        source = expected["source"].split(";")[0]
        name = expected["name"]
        code = (ROOT / source).read_text("utf-8")
        if dependency:
            locked = packages["node_modules/" + dependency]
            if dependency == "driver.js":
                check('from "../presentation/firstUseTour"' in code and "beginFirstUseTour(" in code, name)
                source = "frontend/src/presentation/firstUseTour.ts"
            check(expected["lockedVersion"] == locked["version"] and expected["integrity"] == locked["integrity"]
                  and expected["license"] == locked["license"] and source in imports[dependency], name)
            expected["check"] = f"锁定版本、许可字段、SRI 和导入位置一致 · {source}"
        elif name == "tsParticles":
            expected["check"] = "直接导入" if any(k.startswith("@tsparticles/") for k in imports) else "未检出直接导入"
        else:
            check(markers[name] in code, name)
            expected["check"] = f"局部源码定位 · {markers[name]}"


def supply(data):
    old = indexed(data["mature"]["supply"], "id")
    ledger = load("docs/truth/SUPPLY_CHAIN_LEDGER.json")
    items = indexed(ledger["components"], "id")
    check(old.keys() <= items.keys() and len(items) == ledger["component_count"], "供应链登记")
    for key, item in items.items():
        fields = ("name", "version", "disposition", "code_license")
        previous = old.get(key, {})
        item["delta"] = ("新增" if not previous else "更新" if
                         [item.get(k) for k in fields] != [previous.get(k) for k in (*fields[:3], "license")]
                         else "名称、版本、处置和许可声明一致")
    registry = yaml.safe_load((ROOT / "docs/truth/CAPABILITY_ABSORPTION_REGISTRY.yaml").read_bytes())
    check(indexed(registry["entries"], "capability_id").keys() == indexed(data["mature"]["abs"], "id").keys(),
          "吸收登记")
    packages = load("frontend/package-lock.json")["packages"]
    direct = load("frontend/package.json")["dependencies"]
    check(direct == packages[""]["dependencies"], "直接依赖与锁文件不一致")
    imports = defaultdict(list)
    for source in sorted((ROOT / "frontend/src").rglob("*.ts*")):
        if "__tests__" in source.parts or ".test." in source.name or source.name.endswith(".d.ts"):
            continue
        code = source.read_text("utf-8")
        for path in re.findall(r"""(?:\bfrom\s+|\bimport\s*\(?\s*)['"]([@\w][^'"\s]*)['"]""", code):
            key = "/".join(path.split("/")[:2]) if path.startswith("@") else path.split("/")[0]
            imports[key].append(source.relative_to(ROOT).as_posix())
    verify_components(data, packages, imports)
    dependencies = []
    for key, item in packages.items():
        if not key:
            continue
        name = key.split("node_modules/")[-1]
        dependency = key == "node_modules/" + name and name in direct
        check(item["integrity"].startswith("sha512-") and item["license"]
              and urlsplit(item["resolved"]).scheme == "https", key)
        dependencies.append(dict(key=key, name=name, version=item["version"], license=item["license"],
                                 origin=urlsplit(item["resolved"]).hostname, integrity=item["integrity"],
                                 direct=dependency, imports=sorted(set(imports[name])) if dependency else [],
                                 installScript=item.get("hasInstallScript", False)))
    # Keep public inventory fields. Historical observations include private local paths.
    fields = ("id name version code_license model_license canonical_url disposition qualification "
              "product_path decision delta").split()
    inventory = [{k: row.get(k) for k in fields} for row in items.values()]
    sbom = release_sbom.collect_components(ROOT)
    for component in sbom:
        if "path" in component and Path(component["path"]).is_absolute():
            component["path"] = Path(component["path"]).relative_to(ROOT).as_posix()
    return dict(supply=inventory, absorption=registry["entries"], frontend=dependencies,
                sbom=sbom, openmaic=openmaic(packages))


def render(result):
    def display(value):
        if isinstance(value, list):
            value = " · ".join(map(str, value))
        return html.escape(str(value if value is not None else "—"))

    headings = {
        "能力": "编号 能力 来源 当前证据 页面 一级导航 二级导航 操作情境 前提及权限 异常复验 缺少资格时 源码位置 学习任务 主路径 关联对象 仍需验证",
        "研究": "研究编号 对标产品 归档版本 许可边界 原始落点 建议落点 证据范围 局限 归档文件 行号",
        "未来接入": "编号 页面 候选方案 接入条件 运行资格",
        "设计参考": "图号 页面 文件 宽度 高度 SHA-256",
        "职业流程": "职业 涉及页面 连续步骤 夹具 同版验收",
        "供应链": "编号 组件 变更 处置 版本 许可 接入位置 决定",
        "吸收登记": "编号 复用方式 登记状态 许可 验证条件 回退",
        "组件定位": "组件 来源 现场核对 用途",
        "前端锁文件": "名称 版本 许可 镜像站 直接依赖 安装脚本 源码导入",
        "OpenMAIC": "清单 成员数 声明许可 sbomManifest",
    }
    sections = {
        "能力": ("entries", "id label source scope landingPage navigationPrimary navigationSecondary "
                "displayContext prerequisites recoveryCheck ifUnavailable sourcePlacementEvidence "
                "learningTask learningOwner learningObjects learningGap"),
        "研究": ("research", "researchKey product versionAsObserved licenseBoundary landingHints "
                "proposedBusinessSlots scope limits sourcePath sourceDataRow"),
        "未来接入": ("future", "id landingPage researchCandidate acceptanceCondition currentExecutionQualification"),
        "设计参考": ("design", "screen_id responsibility member width height sha256"),
        "职业流程": ("roles", "role pages steps fixture runtime"),
        "供应链": ("supply", "id name delta disposition version code_license product_path decision"),
        "吸收登记": ("absorption", "capability_id absorption_mode status license benchmark fallback"),
        "组件定位": ("components", "name source check use"),
        "前端锁文件": ("frontend", "key version license origin direct installScript imports"),
        "OpenMAIC": ("openmaic", "path count license sbomManifest"),
    }
    content = ['<!doctype html><html lang="zh-CN"><meta charset=utf-8><title>星环知识系统 · 合流核对</title>',
               '<style>body{font:15px/1.55 system-ui;margin:2rem;color:#1f303b}a{color:#075f70}'
               'div{overflow:auto;max-height:65vh;border:1px solid #cddddd}table{border-spacing:0}'
               'th,td{text-align:left;vertical-align:top;padding:9px;min-width:9em;overflow-wrap:anywhere}'
               'th{position:sticky;top:0;background:#103649;color:white}tr:nth-child(even){background:#eff5f7}'
               'h2{margin-top:2em}</style><h1>星环知识系统 · 合流核对</h1>',
               '<p>本表只核对登记、源码、锁文件与历史范围。细项同版运行资格和七职业实测均标为 U。'
               '运行、视觉、权限与发布以独立回执为准。设计图仅核索引。按 Ctrl+F 查找编号或名称。</p>',
               '<p>' + display("。".join(result["limits"])) + '。</p>']
    for title, (key, _) in sections.items():
        content.append(f'<a href="#{key}">{title} ({len(result[key])})</a>　')
    for title, (key, columns) in sections.items():
        fields = columns.split()
        content.append(f'<h2 id="{key}">{title}</h2><div><table><thead><tr>')
        content.extend(f"<th title='{field}'>{label}</th>" for field, label in
                       zip(fields, headings[title].split(), strict=True))
        content.append("</tr></thead><tbody>")
        for row in result[key]:
            content.append("<tr>" + "".join(f"<td>{display(row.get(f))}</td>" for f in fields) + "</tr>")
        content.append('</tbody></table></div><a href="#">回到目录</a>')
    return "\n".join(content) + "</html>"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("crosswalk", type=Path)
    data = read_archive(parser.parse_args().crosswalk)
    result = dict(archiveSha256=ARCHIVE, entries=coverage(data), design=research(data),
                  research=data["132"]["rows"], future=data["26"]["rows"], pages=data["22"]["pages"],
                  roles=[dict(row, runtime="U") for row in data["7"]["roles"]],
                  components=data["mature"]["currentActualSourceSubset"],
                  limits=["OpenMAIC 互动后处理的移植来源待核，PPTX 导入器内嵌依赖的精确版本待核",
                          "OpenMAIC 的 sbomManifest 只标示原 SBOM 是否直接引用该清单",
                          "锁定依赖、源码导入与声明许可未证明实际发行物的内容和安全性，未联网查漏洞"],
                  **supply(data))
    counts = {key: len(rows) for key, rows in result.items() if isinstance(rows, list)}
    counts["roleSteps"] = sum(len(row["steps"]) for row in result["roles"])
    check(counts["roleSteps"] == 21 and counts["research"] == 132 and counts["design"] == 230, "核对范围")
    serialized = json.dumps(result, ensure_ascii=False, indent=2)
    check(not re.search(r'(?<!\w)[a-zA-Z]:[/\\]+', serialized), "报告含机器路径")
    output = dev.artifact_directory(ROOT, "coverage")
    (output / "coverage.html").write_text(render(result), encoding="utf-8")
    (output / "coverage.json").write_text(serialized, encoding="utf-8")
    print(output, counts, Counter(e["scope"] for e in result["entries"]))


if __name__ == "__main__":
    main()
