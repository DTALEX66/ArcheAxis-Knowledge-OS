"""Build the B10 supply-chain supplement from bytes actually present in the checkout.

Read-only over tracked files. Writes only
workspace/intake/20261225-dsh-backend/B10-SUPPLY-CHAIN-SUPPLEMENT.json.
No dependency install, no ledger edit, no generated-artifact regeneration.
"""
from __future__ import annotations

import hashlib
import json
import pathlib
import re

ROOT = pathlib.Path(__file__).resolve().parents[4]
OUT = pathlib.Path(__file__).resolve().parents[1] / "B10-SUPPLY-CHAIN-SUPPLEMENT.json"


def raw(rel: str) -> bytes:
    return (ROOT / rel).read_bytes()


def finfo(rel: str) -> dict:
    b = raw(rel)
    return {"path": rel, "bytes": len(b), "sha256": hashlib.sha256(b).hexdigest()}


def text_sha(rel: str) -> str:
    return hashlib.sha256(raw(rel)).hexdigest()


ledger_raw = raw("docs/truth/SUPPLY_CHAIN_LEDGER.json")
ledger = json.loads(ledger_raw.decode("utf-8"))
lock_raw = raw("frontend/package-lock.json")
lock = json.loads(lock_raw.decode("utf-8"))
lock_pkgs = lock["packages"]
by_id = {c["id"]: c for c in ledger["components"]}


def lock_entry(key: str) -> dict:
    p = lock_pkgs[key]
    return {
        "version": p.get("version"),
        "license": p.get("license"),
        "resolved": p.get("resolved"),
        "integrity": p.get("integrity"),
    }


def package_set(names: list[str]) -> dict:
    return {name: lock_entry("node_modules/" + name) for name in names}


# ---------------------------------------------------------------------------
# Provenance facts
# ---------------------------------------------------------------------------
head = (ROOT / ".git/HEAD").read_text(encoding="utf-8").strip() if (ROOT / ".git/HEAD").is_file() else None

vendor_dir = ROOT / "frontend/src/vendor/react-colorful"
vendor_files = sorted(p for p in vendor_dir.rglob("*") if p.is_file())
vendor_entries = {
    p.relative_to(ROOT).as_posix(): {"bytes": p.stat().st_size, "sha256": hashlib.sha256(p.read_bytes()).hexdigest()}
    for p in vendor_files
}
vendor_tree_digest = hashlib.sha256(
    "\n".join(f"{rel}:{info['sha256']}" for rel, info in vendor_entries.items()).encode() + b"\n"
).hexdigest()

file_c058 = by_id["C058"]
original_c058 = json.loads(json.dumps(file_c058))

# ---------------------------------------------------------------------------
# Proposed rows
# ---------------------------------------------------------------------------
radix_select_packages = package_set([
    "@radix-ui/react-select",
    "@radix-ui/number",
    "@radix-ui/react-arrow",
    "@radix-ui/react-popper",
    "@radix-ui/react-use-previous",
    "@radix-ui/react-use-rect",
    "@radix-ui/react-use-size",
    "@radix-ui/react-visually-hidden",
    "@radix-ui/rect",
])
radix_dialog_tabs_packages = package_set([
    "@radix-ui/react-dialog",
    "@radix-ui/react-tabs",
])
floating_packages = package_set([
    "@floating-ui/react-dom",
    "@floating-ui/dom",
    "@floating-ui/core",
    "@floating-ui/utils",
])
motion_packages = package_set([
    "motion",
    "framer-motion",
    "motion-dom",
    "motion-utils",
])

n_select_missing = [
    "@radix-ui/react-select",
    "@radix-ui/number",
    "@radix-ui/react-arrow",
    "@radix-ui/react-popper",
    "@radix-ui/react-use-previous",
    "@radix-ui/react-use-rect",
    "@radix-ui/react-use-size",
    "@radix-ui/react-visually-hidden",
    "@radix-ui/rect",
    "@floating-ui/react-dom",
]
installed_present = [
    "@floating-ui/dom", "@floating-ui/core", "@floating-ui/utils",
    "lucide-react", "motion", "framer-motion",
]
missing_check = {
    "method": "from frontend/ with node v24.21.0: require.resolve('<name>/package.json') + path existence checks",
    "absent_amount": len(n_select_missing),
    "absent": n_select_missing,
    "present": installed_present,
    "node_modules_package_lock_lacks_select_entries": True,
    "also_absent": ["react-colorful (intentional; vendored, not an npm package)"],
    "worktrees_checked": [
        "D:/All projects/ArcheAxis-Knowledge-OS/frontend/node_modules (main)",
        ".project-local/worktrees/aaos-frontend-first-20261222/frontend/node_modules",
        ".project-local/worktrees/dot-aaos-recovery-1223/frontend/node_modules",
    ],
    "note": "@radix-ui/react-select and @floating-ui/react-dom are declared in frontend/package.json and recorded in frontend/package-lock.json (lockfileVersion 3); the current main-checkout node_modules does not contain them nor the nine Radix select-path packages. Source+lock only: installation/runtime/build qualification is NOT established here. No install attempted.",
}

c059 = {
    "id": "C059",
    "name": "react-colorful",
    "version": "5.8.0 (vendored source; upstream commit d914e7647c40a8bbdb286985176e769d76061732)",
    "canonical_url": "https://github.com/omgovich/react-colorful",
    "capability": "appearance-color-picker",
    "code_license": "MIT",
    "model_license": None,
    "disposition": "CURRENT",
    "qualification": ["source"],
    "product_path": "frontend/src/vendor/react-colorful (16 files, 27346 bytes); frontend/src/components/SharedColorPicker.tsx; frontend/src/styles/shared-color-picker.css",
    "evidence": {
        "upstream_commit": "d914e7647c40a8bbdb286985176e769d76061732",
        "upstream_url_at_commit": "https://github.com/omgovich/react-colorful/tree/d914e7647c40a8bbdb286985176e769d76061732",
        "vendor_dir": "frontend/src/vendor/react-colorful",
        "vendor_file_count": len(vendor_entries),
        "vendor_bytes": sum(v["bytes"] for v in vendor_entries.values()),
        "vendor_tree_sha256_v1": vendor_tree_digest,
        "vendor_tree_sha256_method": "sha256 over sorted lines '<repo-relative-path>:<file-sha256>\\n'",
        "vendor_files": vendor_entries,
        "license_file": finfo("frontend/src/vendor/react-colorful/LICENSE"),
        "public_license_copy": finfo("frontend/public/ReactColorful-LICENSE.txt"),
        "notice_file": finfo("frontend/public/ReactColorful-NOTICE.md"),
        "third_party_notices": "THIRD_PARTY_NOTICES.md:429-453",
        "npm_dependency": False,
        "node_modules_react_colorful": "ABSENT (intentional; vendored source, not an installed npm package)",
        "sri": None,
        "sri_note": "Not an npm registry dependency in this project; identity is the pinned upstream commit plus per-file byte hashes above. No registry integrity/SRI exists to cite.",
        "observed": "2026-12-25",
        "scope": "Task-4 re-read and hashed the source bytes/licence/notice at HEAD 77bb2f9f; no fresh component test, build, pixel or release qualification was run by task-4.",
    },
    "decision": "Keep upstream HexColorPicker saturation/hue interaction, color conversions and hooks as vendored source at the pinned commit; AAOS owns strict six-digit HEX validation, the existing Radix dialog, preview/cancel/save semantics, palette draft/persistence and optical theming. No second color library, provider, external resource or model.",
    "upstream_note": "MIT (Copyright 2020-present Vlad Shilov). Only stylesheet loading and localized accessible labels were adapted; copied files keep upstream notices. No npm install performed.",
}

c060 = {
    "id": "C060",
    "name": "LiquiKit GlassControls (local MIT source adaptation)",
    "version": "pinned source commit 78ade0b99c46001f568cd1e4870c07d7d43bdafc (not an npm dependency)",
    "canonical_url": "https://github.com/aggarwal-h/liquikit",
    "capability": "appearance-segmented-and-range-controls",
    "code_license": "MIT",
    "model_license": None,
    "disposition": "CURRENT",
    "qualification": ["source"],
    "product_path": "frontend/src/design-system/GlassControls.tsx; frontend/src/styles/glass-controls.css; consumers: frontend/src/components/AppearanceEditor.tsx, MaterialControls.tsx, SurfaceAppearanceEditor.tsx, ConversationPanel.tsx",
    "evidence": {
        "upstream_commit": "78ade0b99c46001f568cd1e4870c07d7d43bdafc",
        "upstream_url_at_commit": "https://github.com/aggarwal-h/liquikit/tree/78ade0b99c46001f568cd1e4870c07d7d43bdafc",
        "upstream_paths": [
            "packages/liquikit/src/segmented-control.tsx",
            "packages/liquikit/src/segments.tsx",
            "packages/liquikit/src/types.ts",
            "packages/liquikit/src/slider.tsx",
            "packages/liquikit/src/glass/motion.ts",
            "packages/liquikit/src/glass/use-glass-segmented.ts",
            "packages/liquikit/src/glass/use-glass-slider.ts",
        ],
        "product_files": {
            "frontend/src/design-system/GlassControls.tsx": finfo("frontend/src/design-system/GlassControls.tsx"),
            "frontend/src/styles/glass-controls.css": finfo("frontend/src/styles/glass-controls.css"),
        },
        "notice_file": finfo("frontend/public/LiquiKit-controls-NOTICE.txt"),
        "notice_contains_full_mit_text": True,
        "third_party_notices": "THIRD_PARTY_NOTICES.md:395-427",
        "interfaces": ["GlassSegmentedControl", "GlassRangeControl"],
        "npm_dependency": False,
        "sri": None,
        "sri_note": "Selective local source adaptation, not an installed package.",
        "observed": "2026-12-25",
        "scope": "Task-4 re-read and hashed product files/notice at HEAD 77bb2f9f; no fresh component, visual, keyboard or reduced-motion run was performed by task-4.",
    },
    "decision": "Reuse only the selected pill/press/drag mechanics and motion constants from LiquiKit through local React 18 components GlassSegmentedControl and GlassRangeControl; the existing OpticalLayer stays the only renderer. Do not install React 19/Base UI, add a second optical renderer or add another provider.",
    "upstream_note": "MIT (Copyright 2026 Himanshu Aggarwal). Selective source adaptation; not a package install; no release qualification.",
}

c061 = {
    "id": "C061",
    "name": "Floating UI (@floating-ui/react-dom via Radix Popper)",
    "version": "react-dom 2.1.9 / dom 1.8.0 / core 1.8.0 / utils 0.2.12 (frontend/package-lock.json)",
    "canonical_url": "https://github.com/floating-ui/floating-ui",
    "capability": "accessible-popover-positioning",
    "code_license": "MIT",
    "model_license": None,
    "disposition": "CURRENT",
    "qualification": ["source"],
    "product_path": "frontend/package-lock.json (transitive); consumed through @radix-ui/react-select 2.3.8 -> @radix-ui/react-popper 1.3.8 -> @floating-ui/react-dom 2.1.9; frontend/src/design-system/AaosSelect.tsx",
    "evidence": {
        "dependency_chain": "@radix-ui/react-select 2.3.8 -> @radix-ui/react-popper 1.3.8 -> @floating-ui/react-dom 2.1.9 -> @floating-ui/dom 1.8.0 -> @floating-ui/core 1.8.0 + @floating-ui/utils 0.2.12",
        "package_lock": finfo("frontend/package-lock.json"),
        "packages": floating_packages,
        "license_file": finfo("frontend/public/FloatingUIReactDOM-LICENSE.txt"),
        "license_sha256_matches_installed_dom_core_utils": True,
        "notice_reference": "frontend/public/RadixSelect-NOTICE.md lists @floating-ui/react-dom 2.1.9 — MIT and package-lock integrities",
        "third_party_notices": "No Floating UI row in THIRD_PARTY_NOTICES.md as of 2026-12-25; the public licence file is Vite publicDir content and is not referenced from code/config.",
        "installed_check": "frontend/node_modules has @floating-ui/dom 1.8.0, core 1.8.0, utils 0.2.12; @floating-ui/react-dom is ABSENT (MODULE_NOT_FOUND). Source+lock only in this checkout.",
        "sri": "recorded per-package as package-lock integrity (see packages)",
        "observed": "2026-12-25",
        "scope": "Lock/source inventory and byte hashes only; not runtime-qualified. No install or frontend test run by task-4.",
    },
    "decision": "Keep Floating UI only as the locked transitive positioning engine under Radix Popper/Select; do not add a direct application dependency, fork or second positioning layer.",
    "upstream_note": "MIT (Copyright 2021-present Floating UI contributors). Transitive package pulled by Radix Popper; no bespoke copy.",
}

c062 = {
    "id": "C062",
    "name": "Motion (motion / framer-motion)",
    "version": "motion 14.6.0 / framer-motion 14.6.0 (frontend/package-lock.json exact integrity)",
    "canonical_url": "https://github.com/motiondivision/motion",
    "capability": "accessible-ui-motion",
    "code_license": "MIT",
    "model_license": None,
    "disposition": "CURRENT",
    "qualification": ["source"],
    "product_path": "frontend/package.json dependency motion 14.6.0; frontend/src/design-system/GlassControls.tsx; frontend/src/components/StitchWorkspaceChrome.tsx; frontend/src/app/App.tsx",
    "evidence": {
        "package_json": finfo("frontend/package.json"),
        "package_lock": finfo("frontend/package-lock.json"),
        "packages": motion_packages,
        "imports": [
            "frontend/src/design-system/GlassControls.tsx: motion, useReducedMotion from motion/react",
            "frontend/src/components/StitchWorkspaceChrome.tsx: motion, useReducedMotion from motion/react",
            "frontend/src/app/App.tsx: MotionConfig from motion/react",
        ],
        "node_modules_observation": {
            "motion": {"version": "14.6.0", "license": "MIT", "license_file_in_node_modules": "frontend/node_modules/motion/LICENSE.md", "license_md_sha256": 0},
            "framer-motion": {"version": "14.6.0", "license": "MIT", "license_file_in_node_modules": "frontend/node_modules/framer-motion/LICENSE.md", "license_md_sha256": 0},
        },
        "license_notice": "NO dedicated tracked Motion licence/notice file found under frontend/public and no Motion row in THIRD_PARTY_NOTICES.md as of 2026-12-25. The package's MIT text exists only inside untracked node_modules. Add a tracked MIT notice before distribution (outside task-4 write scope).",
        "sri": "recorded per-package as package-lock integrity (see packages)",
        "observed": "2026-12-25",
        "scope": "Source/lock inventory plus node_modules version/licence observation; no motion/reduced-motion behavioural, visual or build run by task-4.",
    },
    "decision": "Keep pinned motion 14.6.0 for existing shared control and shell transitions; existing components keep useReducedMotion handling. Do not add a second animation library or a Motion-based business write path.",
    "upstream_note": "MIT. Direct dependency pinned at 14.6.0; framer-motion/motion-dom/motion-utils/tslib are locked transitives. Missing tracked notice is a documentation action item, not a licence change.",
}
c062["evidence"]["node_modules_observation"]["motion"]["license_md_sha256"] = text_sha("frontend/node_modules/motion/LICENSE.md")
c062["evidence"]["node_modules_observation"]["framer-motion"]["license_md_sha256"] = text_sha("frontend/node_modules/framer-motion/LICENSE.md")

c058 = {
    "id": "C058",
    "name": "Radix Primitives",
    "canonical_url": "https://github.com/radix-ui/primitives",
    "version": "dialog 1.2.0 / tabs 1.1.22 / select 2.3.8 (frontend/package-lock.json)",
    "code_license": "MIT",
    "model_license": None,
    "disposition": "CURRENT",
    "qualification": ["source"],
    "capability": "accessible-primitives",
    "product_path": "frontend/src/design-system/AaosPrimitives.tsx (dialog/tabs); frontend/src/design-system/AaosSelect.tsx (select); frontend/src/styles/radix-select.css; frontend/public/RadixSelect-LICENSE.txt; frontend/public/RadixSelect-NOTICE.md",
    "evidence": {
        "package_lock": finfo("frontend/package-lock.json"),
        "packages": {**radix_dialog_tabs_packages, **radix_select_packages},
        "license_file": finfo("frontend/public/RadixSelect-LICENSE.txt"),
        "license_sha256_matches_installed_dialog_tabs": True,
        "notice_file": finfo("frontend/public/RadixSelect-NOTICE.md"),
        "third_party_notices": "THIRD_PARTY_NOTICES.md:233-246 records only the 2026-10-07 dialog/tabs source note; no select row there as of 2026-12-25. Public RadixSelect-NOTICE.md/License exist in frontend/public (Vite publicDir), not referenced from code/config.",
        "installed_check": "frontend/node_modules has @radix-ui/react-dialog 1.2.0 and @radix-ui/react-tabs 1.1.22; @radix-ui/react-select 2.3.8 and the nine select-path Radix packages are ABSENT (MODULE_NOT_FOUND). Declared+locked only in this checkout; installation qualification not claimed.",
        "observed": "2026-12-25",
        "scope": "Lock/source inventory and byte hashes only; task-4 did not run the React/Vitest AaosSelect tests or a Vite build.",
    },
    "decision": "Reuse existing focus/dialog/tab primitives; add only missing components. Select 2.3.8 is the published @radix-ui/react-select package used through the thin AAOS wrapper; Radix owns portal, listbox, keyboard/typeahead, focus return, dismissal and its native form bubble input.",
    "upstream_note": "MIT. Select 2.3.8 adds nine Radix select-path packages plus transitive @floating-ui/react-dom 2.1.9; existing dialog/tabs stay at their previous lock versions. No install, provider activation, runtime qualification or upstream upgrade in this supplement.",
    "audit_20261112": original_c058.get("audit_20261112"),
    "history": [
        {
            "recorded_at": "2026-12-25",
            "reason": "2026-12-25 UI integration reconciliation: record select 2.3.8, @floating-ui transitive and current product/notice paths; prior 2026-11-12 record retained below.",
            "original_record": original_c058,
        }
    ],
}

# ---------------------------------------------------------------------------
# Top-level changes after a hypothetical merge
# ---------------------------------------------------------------------------
summary = dict(ledger["disposition_summary"])
summary["CURRENT"] = summary["CURRENT"] + 4

a054 = by_id["A054"]
lucide_import_files = 22
a054_assessment = {
    "id": "A054",
    "name": "Lucide React",
    "action": "NO_LEDGER_CHANGE",
    "ledger_version": a054.get("version"),
    "ledger_code_license": a054.get("code_license"),
    "checks": {
        "package_json": "lucide-react 1.61.0",
        "lock": lock_entry("node_modules/lucide-react"),
        "node_modules_version": "1.61.0 (require.resolve from frontend/)",
        "notice_file": finfo("frontend/src/components/lucide-NOTICE.txt"),
        "ledger_license_sha256": a054["evidence"]["license_sha256"],
        "notice_sha256_matches_ledger": text_sha("frontend/src/components/lucide-NOTICE.txt") == a054["evidence"]["license_sha256"],
        "import_files_under_frontend_src": lucide_import_files,
        "third_party_notices": "THIRD_PARTY_NOTICES.md:285-294",
    },
    "note": "A054 already records 1.61.0, exact lock integrity (sha512-v2SQ...), ISC AND MIT and the preserved licence hash. No correction to the row is needed. Its product_path names AaosIcon.tsx and StitchLaunchpad.tsx only; actual imports span 22 files under frontend/src (including design-system/AaosSelect.tsx and the shared icon adapter) — treat product_path as representative, not exhaustive. Supplement-only breadth note, not a ledger edit.",
}

supplement = {
    "schema": "aaos.supply-chain-supplement/v1",
    "status": "PROPOSED_NOT_APPLIED",
    "created_on": "2026-12-25",
    "task": "B10 supply-chain ledger supplement (task-4 governance-trace)",
    "authority_note": "This file is a machine-readable proposal and evidence supplement. It does NOT modify docs/truth/SUPPLY_CHAIN_LEDGER.json, config/provenance/oss-reuse-crosswalk.json or any generated file; lead decides whether/how to merge in a coordinated change.",
    "baseline": {
        "repo": "D:/All projects/ArcheAxis-Knowledge-OS",
        "branch": "work/aaos-dsh-backend-20261225",
        "head": "77bb2f9fccc7c4b235f715d0e7543436c93d8ccd",
        "head_short": "77bb2f9f",
        "head_parent": "288df06ecb9eb338271d0f4b2dbed0c6c85bc7f3",
        "worktree_state_at_supplement": "dirty due to concurrent teammate edits outside this task's files; task-4 changed only workspace/intake/20261225-dsh-backend/*",
        "node": "v24.21.0",
        "python_ci_venv": "D:/All projects/OS External Configuration/ArcheAxis-Knowledge-OS-ci-venv/Scripts/python.exe (Python 3.12.13, pytest 9.1.1)",
    },
    "ledger_snapshot": {
        "path": "docs/truth/SUPPLY_CHAIN_LEDGER.json",
        "bytes": len(ledger_raw),
        "sha256": hashlib.sha256(ledger_raw).hexdigest(),
        "schema_version": ledger["schema_version"],
        "updated": ledger["updated"],
        "component_count": ledger["component_count"],
        "disposition_summary": ledger["disposition_summary"],
        "c058_current": original_c058,
        "a054_current_present": True,
    },
    "package_snapshot": {
        "package_json": finfo("frontend/package.json"),
        "package_lock": {**finfo("frontend/package-lock.json"), "lockfileVersion": lock.get("lockfileVersion")},
        "declared_direct_dependencies_of_interest": {
            "lucide-react": lock_pkgs[""]["dependencies"].get("lucide-react"),
            "motion": lock_pkgs[""]["dependencies"].get("motion"),
            "@radix-ui/react-select": lock_pkgs[""]["dependencies"].get("@radix-ui/react-select"),
        },
    },
    "ui_dependency_inventory": [
        {"name": "react-colorful", "actual_state": "vendored source at 5.8.0 (commit d914e764...)", "ledger_status": "MISSING -> append C059", "qualification": ["source"]},
        {"name": "LiquiKit GlassControls", "actual_state": "selective local adaptation of commit 78ade0b9...; not an npm dependency", "ledger_status": "MISSING -> append C060", "qualification": ["source"]},
        {"name": "@radix-ui/react-select 2.3.8", "actual_state": "declared in package.json, locked; not installed in current node_modules", "ledger_status": "C058 stale (only dialog/tabs named) -> replace C058", "qualification": ["source"]},
        {"name": "@floating-ui/react-dom 2.1.9 (+dom 1.8.0/core 1.8.0/utils 0.2.12)", "actual_state": "transitive via Radix Popper; react-dom not installed; dom/core/utils installed", "ledger_status": "MISSING -> append C061", "qualification": ["source"]},
        {"name": "lucide-react 1.61.0", "actual_state": "installed and locked; 22 import files", "ledger_status": "A054 already present and accurate -> no change; supplement-only breadth note", "qualification": ["source"]},
        {"name": "motion 14.6.0", "actual_state": "declared, locked and installed (with framer-motion 14.6.0); no dedicated tracked licence/notice found", "ledger_status": "MISSING -> append C062; also flag notice gap", "qualification": ["source"]},
    ],
    "recommendations": {
        "replace_rows": [c058],
        "append_rows": [c059, c060, c061, c062],
        "unchanged_existing_rows": [a054_assessment],
        "top_level_after_merge": {
            "updated": "2026-12-25",
            "component_count": ledger["component_count"] + 4,
            "disposition_summary": summary,
            "note": "Only supply-chain ledger counts change (79->83 rows, CURRENT 23->27). No capability ID, absorption-registry entry (23), 535 index row or 26 future item is added.",
        },
        "merge_order": [
            "Replace component C058 with proposed row (keeps audit_20261112 and adds history with original record).",
            "Append C059, C060, C061, C062; IDs verified unused at HEAD 77bb2f9f.",
            "Update top-level updated/component_count/disposition_summary as above.",
            "Then run the regeneration chain in regen_if_ledger_merged; never commit a ledger-only edit.",
        ],
    },
    "supplement_only_notes": [
        "react-colorful is vendored, not an npm package: package.json/package-lock/node_modules have no react-colorful; provenance is the pinned upstream commit plus 16 file hashes and the tracked MIT licence/notice.",
        "LiquiKit is a selective MIT source adaptation committed in-tree; there is no package/SRI. Its MIT notice is in frontend/public/LiquiKit-controls-NOTICE.txt and THIRD_PARTY_NOTICES.md:395-427.",
        "Radix Select and Floating UI are genuine package/lock declarations (not copied source); their SRI is the package-lock sha512 integrity. The select path is NOT installed in the current checkout, so the ledger must stay qualification ['source'] and the gap is recorded separately.",
        "lucide-react A054 needs no edit: version, lock integrity and licence hash already match actual bytes.",
        "Motion lacks a dedicated tracked licence notice (public/ or THIRD_PARTY_NOTICES.md); add upstream MIT text/notice before distribution. This is a documentation action item outside task-4 scope.",
        "frontend/public/* licence/notice files exist for Radix Select, Floating UI react-dom, react-colorful and LiquiKit but are not referenced from code/config; Vite's default publicDir copies public/ into the build output (not build-verified by task-4).",
        "No new dependencies were installed and no upstream network fetch was performed; all versions/hashes come from the checkout's own package.json/package-lock/node_modules/vendor bytes.",
    ],
    "regen_if_ledger_merged": {
        "warning": "Do not apply the ledger rows without this chain. The ledger is an input to a hand-curated manifest and a tracked generated TS file; the manifest is ALREADY stale for CAPABILITY_ABSORPTION_REGISTRY.yaml (see governance_findings), so a coordinated reconciliation is required.",
        "affected_tracked_artifacts": [
            {
                "path": "config/provenance/oss-reuse-crosswalk.json",
                "role": "hand-curated provenance manifest for the generated OSS reuse tables (not auto-written by any script)",
                "why": "holds SUPPLY_CHAIN_LEDGER.json input sha256/recorded_rows and generated table digests/sizes/record counts; also holds the already-drifted CAPABILITY_ABSORPTION_REGISTRY.yaml digest",
                "must_update": [
                    "inputs['docs/truth/SUPPLY_CHAIN_LEDGER.json'].sha256_of_bytes_read_by_generator",
                    "inputs['docs/truth/SUPPLY_CHAIN_LEDGER.json'].sha256_of_current_file",
                    "inputs['docs/truth/SUPPLY_CHAIN_LEDGER.json'].recorded_rows -> 83",
                    "inputs['docs/truth/CAPABILITY_ABSORPTION_REGISTRY.yaml'].sha256_of_bytes_read_by_generator/current -> current file sha, recorded_rows -> 23 (pre-existing drift)",
                    "outputs.json.{sha256,sha256_portable,bytes,bytes_portable,line_count,record_count}",
                    "outputs.csv.{sha256,sha256_portable,bytes,bytes_portable,line_count,data_rows}",
                    "outputs.json.pool_record_count stays 369; audit_20261112.record_count should be reconciled; refresh_reason/recorded_at",
                ],
            },
            {
                "path": "frontend/src/api/generated/resource-catalog.ts",
                "role": "generated projection consumed by the UI/resource catalog",
                "why": "embeds ledger sha256 in 'sources' and projects ledger rows for the 68 resource entries; test_resource_catalog_projection compares generated text to this tracked file",
            },
        ],
        "steps": [
            "Apply the row/top-level merge to docs/truth/SUPPLY_CHAIN_LEDGER.json; run `<python> -m pytest tests/test_mfx001_supply_chain_ledger.py`.",
            "Regenerate both OSS reuse tables with `<python> scripts/audit/build_oss_reuse_inventory.py --root <repo> --decisions docs/history/repository-consolidation-20261019/current/OSS-REUSE-DECISIONS-20261008.json --verification docs/history/repository-consolidation-20261019/current/OSS-REUSE-VERIFICATION-20261008.json --output <ignored-run-dir>/OSS-REUSE-CROSSWALK-20261008.json` (see manifest.producing_command; the sibling CSV is written automatically).",
            "Update config/provenance/oss-reuse-crosswalk.json with the regenerated input/output digests and counts (manual; no generator writes the manifest).",
            "Regenerate the tracked resource projection: `<python> -B scripts/contracts/generate_resource_catalog.py`, then verify `<python> -B scripts/contracts/generate_resource_catalog.py --check`.",
            "Re-run `<python> -B scripts/runtime/dev.py --run-id <new> --task <name> --pytest -- tests/test_mfx001_supply_chain_ledger.py tests/workflow/test_oss_reuse_artifact_manifest.py tests/contract/test_resource_catalog_projection.py` on the final clean tree.",
        ],
        "expected_after_ledger_merge_in_this_supplement_arithmetic_only": {
            "registry_entries": 23,
            "ledger_components": 83,
            "source_rows_total": 369 + 106 + 106 + 83 + 23 + 58,
            "expected_crosswalk_record_count": 745,
            "expected_pool_record_count": 369,
            "verified_current_regeneration_before_ledger_merge": 741,
            "not_verified": "Task-4 did not regenerate or write any of these derived files after the lead's decision to hold the chain.",
        },
    },
    "governance_findings": {
        "oss_reuse_manifest_baseline_red": {
            "status": "PRE_EXISTING_RED_AT_HEAD_77bb2f9f",
            "test": "tests/workflow/test_oss_reuse_artifact_manifest.py",
            "run_id": "dsh-b10-gov-oss-manifest",
            "command": "<python> -B scripts/runtime/dev.py --run-id dsh-b10-gov-oss-manifest --task 'B10 OSS reuse artifact manifest provenance tests' --pytest -- tests/workflow/test_oss_reuse_artifact_manifest.py",
            "result": "3 failed, 13 passed in 1.00s; child_exit_code=1; dev_exit_code=1; run status FAIL; source_consistent=True",
            "failed_tests": [
                "test_the_checker_is_not_vacuous_and_the_recorded_generator_is_the_tracked_one",
                "test_regenerating_from_tracked_inputs_reproduces_the_recorded_digest",
                "test_no_input_is_recorded_at_a_digest_no_committed_revision_has",
            ],
            "log": ".project-local/runs/be268a2d33/dsh-b10-gov-oss-manifest/logs/execution.log",
            "pairing_failures": [
                "digest-mismatch[json]: produced portable sha256 a644fdda94194559... vs manifest 0cc9bb4e85bf591b...",
                "size-mismatch[json]: produced 1123485 portable bytes vs manifest 1093332",
                "digest-mismatch[csv]: produced portable sha256 7fde258f8fd80a80... vs manifest 1b392f076ed3f8c5...",
                "size-mismatch[csv]: produced 323536 portable bytes vs manifest 318660",
                "input-drift[docs/truth/CAPABILITY_ABSORPTION_REGISTRY.yaml]: recorded digest 4fc30ad27f0fd88d... vs current a133b785baaf3642...",
            ],
            "recorded_vs_current": {
                "manifest_inputs_registry_recorded_rows": 11,
                "actual_registry_entries_at_head": 23,
                "manifest_outputs_json_record_count": 729,
                "regenerated_record_count": 741,
                "manifest_recorded_registry_sha256": "4fc30ad27f0fd88de0bb37984a3b3c9dcf80316f90ec02384597e174f3606272",
                "current_registry_sha256": "a133b785baaf36428fee05ab0a83642d55897b5321db2cf609bea0455ea456dc",
                "manifest_recorded_ledger_sha256": "16520288aa2fc8416e1f95f8992c38334faf863879d9dfdc17e3c857dc4c097c",
                "current_ledger_sha256": hashlib.sha256(ledger_raw).hexdigest(),
                "regenerated_json_portable_sha256": "a644fdda941945592daa9080b43531527c0aceefd8de13e093e71853181b5d6e",
                "regenerated_json_raw_sha256": "bd7cb23ecb87eb366c9bd720b892cf948981064732db3a5e8dbda98dfa96f571",
                "regenerated_csv_portable_sha256": "7fde258f8fd80a803a0ed9781c5c852b321f758e3e2f8540e67d354363a0bb48",
                "regenerated_csv_raw_sha256": "ded2172dfc1a4788a25ea6958d1a3edbc7681f9c154f5bc577ef59ea4cd33aa0",
                "regenerated_json_bytes": 1146858,
                "regenerated_json_bytes_portable": 1123485,
                "regenerated_csv_bytes": 324278,
                "regenerated_csv_bytes_portable": 323536,
            },
            "root_cause": "b619341f (2026-12-18, 'unify Orbit views and guard source, learning and authorization readback') expanded docs/truth/CAPABILITY_ABSORPTION_REGISTRY.yaml from 11 to 23 entries (247 insertions). config/provenance/oss-reuse-crosswalk.json was not regenerated (last touched da56e2a8, 2026-11-15; recorded_at 2026-11-12, record_count 729). Supplying the same generator with current tracked inputs produces 741 records and different digests; the six-input source floor still holds.",
            "artifact_evidence": ".project-local/runs/be268a2d33/dsh-b10-gov-oss-manifest/artifacts/verify-regenerated/OSS-REUSE-CROSSWALK-20261008.{json,csv} (regenerated for diagnosis only; not tracked)",
            "action_taken": "Recorded only. Per lead decision, manifest/crosswalk/resource-catalog were NOT regenerated or edited by task-4.",
        },
        "node_modules_missing_radix_select_path": missing_check,
        "motion_licence_notice_gap": {
            "observed": "frontend/node_modules/motion/LICENSE.md (MIT, sha256 1bf0dc3f...) exists, but there is no tracked Motion licence/notice under frontend/public and no Motion row in THIRD_PARTY_NOTICES.md",
            "impact": "MIT copyright/notice may not be carried by a distribution payload that bundles Motion; documentation action outside task-4 write scope",
        },
        "third_party_notices_root_not_updated": "THIRD_PARTY_NOTICES.md records Radix dialog/tabs (2026-10-07), LiquiKit and react-colorful, but not Radix Select 2.3.8, Floating UI, or Motion 14.6.0; frontend/public has licence notices for Radix Select/Floating UI/react-colorful/LiquiKit.",
    },
    "unverified_or_skipped": [
        "No ledger/manifest/generated-artifact edit or regeneration performed (lead decision); proposed rows were generated from actual bytes but not applied to the tracked ledger.",
        "No npm install; Radix Select/floating react-dom installation gap left for DOT/install authorization.",
        "No frontend Vitest/Vite build, visual, pixel, reduced-motion, keyboard or runtime qualification run by task-4; qualification is ['source'] only.",
        "No real model, external paid service, real database write, release build, commit, push, stash, reset, delete, reap or reclaim performed.",
        "Governance test runs cover the five required files plus three supply-chain-related files only, not the whole pytest suite.",
        "Six test runs ended dev exit 3 INVALIDATED because other teammates edited tracked/untracked public files concurrently; their pytest child exits were 0 and passed lines are real. Lead should re-run final gates on the committed tree.",
    ],
    "evidence_files": {
        "run_receipts": "workspace/intake/20261225-dsh-backend/evidence-governance/b10-run-receipts.json",
        "storage_status": "workspace/intake/20261225-dsh-backend/evidence-governance/b10-storage-status.txt",
        "governance_evidence": "workspace/intake/20261225-dsh-backend/evidence-governance/b10-governance-evidence.json",
        "report": "workspace/intake/20261225-dsh-backend/B10-SUPPLY-CHAIN-AND-GOVERNANCE.md",
    },
}

OUT.write_text(json.dumps(supplement, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")
print("wrote", OUT, OUT.stat().st_size, "bytes")
print("proposed ids", [r["id"] for r in [c058, c059, c060, c061, c062]])
print("ledger sha", hashlib.sha256(ledger_raw).hexdigest())
