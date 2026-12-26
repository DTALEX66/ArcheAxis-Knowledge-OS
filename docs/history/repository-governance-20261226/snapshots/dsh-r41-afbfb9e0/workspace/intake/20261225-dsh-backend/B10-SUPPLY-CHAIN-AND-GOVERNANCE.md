# B10 · 供应链台账补充与治理门禁实测（2026-12-25）

任务：`task-4` / teammate `governance-trace`。基线 `work/aaos-dsh-backend-20261225` @ `77bb2f9fccc7c4b235f715d0e7543436c93d8ccd`（tree `06fac0a79a73753c139f707e8621b22a31bc8eed`）。工作树在测试期间有其它 teammate 的并发改动；本任务只写 `workspace/intake/20261225-dsh-backend/`，未改任何产品源码、台账或生成件。

## 0. 结论先行

- **5 个指定治理门禁测试文件全部通过**：`10 + 18 + 2 + 1 + 57 = 88 passed`，0 failed / 0 skipped，pytest 子进程 exit 0。但其中 5 个运行（及另 1 个投影测试）被 `dev.py` 记为 `INVALIDATED` / dev exit 3，原因是**运行期间其它 teammate 改了受跟踪/未跟踪公开文件**，不是测试失败；lead 会在最终提交后重跑。原始读数与日志见 §1。
- **额外供应链相关门禁**：`tests/test_mfx001_supply_chain_ledger.py` 6 passed；`tests/contract/test_resource_catalog_projection.py` 16 passed；`tests/workflow/test_oss_reuse_artifact_manifest.py` **3 failed / 13 passed（既有红）**，根因是 `CAPABILITY_ABSORPTION_REGISTRY.yaml` 从 11 条扩到 23 条后 crosswalk manifest 未同步（§3），不是本轮改动引入。
- **供应链台账未直接改**（按 lead 决策）。已交付机器可读提案 `B10-SUPPLY-CHAIN-SUPPLEMENT.json`：建议新增 `C059`–`C062` 四行、替换 `C058` 一行、`A054` 无需修改；若合并，供应链台账 79→83 行、`CURRENT` 23→27，**不增加任何能力数/吸收登记数**。合并必须连同 `config/provenance/oss-reuse-crosswalk.json` 与 `frontend/src/api/generated/resource-catalog.ts` 一起再生（§2.4）。
- **真实缺口**：主检出 `frontend/node_modules` 缺 `@radix-ui/react-select` 与 `@floating-ui/react-dom` 及 9 个 select 传递包（源码+lock 有、安装环境缺；未安装，归 DOT/安装授权）。Motion 无受跟踪许可/通知文件。详见 §4、§5。

## 1. 治理门禁实测

统一环境：`ARCHEAXIS_PYTHON=D:\All projects\OS External Configuration\ArcheAxis-Knowledge-OS-ci-venv\Scripts\python.exe`（Python 3.12.13 / pytest 9.1.1），经 `scripts/runtime/dev.py --pytest`；Node v24.21.0。

| 目标 | run-id | pytest 读数（真实） | 子进程 exit | dev exit / status | 日志 |
| --- | --- | --- | ---: | --- | --- |
| `tests/test_local_ci_profiles.py` | `dsh-b10-gov-local-ci-profiles` | 10 passed in 1.48s | 0 | 3 / INVALIDATED | `.project-local/runs/be268a2d33/dsh-b10-gov-local-ci-profiles/logs/execution.log` |
| `tests/test_project_storage.py` | `dsh-b10-gov-project-storage` | 18 passed in 25.82s | 0 | 3 / INVALIDATED | `.project-local/runs/be268a2d33/dsh-b10-gov-project-storage/logs/execution.log` |
| `tests/test_runtime_growth_serialization.py` | `dsh-b10-gov-runtime-growth` | 2 passed in 11.38s | 0 | 3 / INVALIDATED | `.project-local/runs/be268a2d33/dsh-b10-gov-runtime-growth/logs/execution.log` |
| `tests/test_linked_runtime_stage_boundary.py` | `dsh-b10-gov-linked-stage` | 1 passed in 2.36s | 0 | 3 / INVALIDATED | `.project-local/runs/be268a2d33/dsh-b10-gov-linked-stage/logs/execution.log` |
| `tests/test_tauri_portable_candidate.py` | `dsh-b10-gov-tauri-portable` | 57 passed in 1.11s | 0 | 3 / INVALIDATED | `.project-local/runs/be268a2d33/dsh-b10-gov-tauri-portable/logs/execution.log` |
| `tests/test_mfx001_supply_chain_ledger.py` | `dsh-b10-gov-ledger-schema` | 6 passed, 1 warning in 6.08s | 0 | 0 / LOCAL_PASS | `.project-local/runs/be268a2d33/dsh-b10-gov-ledger-schema/logs/execution.log` |
| `tests/workflow/test_oss_reuse_artifact_manifest.py` | `dsh-b10-gov-oss-manifest` | **3 failed, 13 passed** in 1.00s | 1 | 1 / FAIL（`source_consistent=True`） | `.project-local/runs/be268a2d33/dsh-b10-gov-oss-manifest/logs/execution.log` |
| `tests/contract/test_resource_catalog_projection.py` | `dsh-b10-gov-resource-catalog` | 16 passed in 14.95s | 0 | 3 / INVALIDATED | `.project-local/runs/be268a2d33/dsh-b10-gov-resource-catalog/logs/execution.log` |

- 命令模板：`<python> -B scripts/runtime/dev.py --run-id <run-id> --task "<task>" --pytest -- <target>`；完整 `execution.json` 字段（`source_patch_sha256` 前后、`dirty`、`status`、`output_summary`）汇入 `evidence-governance/b10-run-receipts.json`。
- 0 skipped。`test_mfx001` 的 1 条 warning 是依赖 `newspaper` 的“nltk 未安装、NLP 功能不可用”，与断言无关。
- **INVALIDATED 解释**：`dev.py` 在测试前后比对 `HEAD` 与工作树 patch 指纹；运行期间其它 teammate 正在改 `crates/`、`mobile/`、`docs/` 等公开文件，指纹变化即以 exit 3 标 `INVALIDATED`/`DIAGNOSTIC_PRESERVE`。上表 child exit 0 与 passed 行来自真实 pytest 输出；**不能当作提交后最终门禁结论**，lead 需在最终提交上重跑。
- 未运行整个 pytest 套件，也未重跑历史 Cargo/前端/真实运行验收。

### 1.1 只读存储租约状态

`<python> -B scripts/runtime/project_storage.py status`，捕获时间 `2026-12-25T22:09:16.9942591+08:00`，exit 0；原始输出 `evidence-governance/b10-storage-status.txt`。

- counts：`{"expired":15,"active":3,"failed":26,"finished":2}`。
- 当下 active 3 个：`runs/be268a2d33/dadafdca7c60`、`runs/be268a2d33/dsh-core-b02-subtitles-01`、`runs/be268a2d33/dsh-fsrs-b01-02`（均由并发 teammate 运行产生）。
- 本任务 6 个 INVALIDATED 运行在账本中列 `failed / DIAGNOSTIC_PRESERVE / lease=released`，仍 `exists=True` 保留；1 个 LOCAL_PASS 运行列 `finished / REGENERABLE_RUN_SCRATCH`。
- **未执行 reap / reclaim / 删除 / 改租约**；没有改动任何运行目录或 `.vite/` 缓存。

## 2. 供应链补充（提案，未应用）

> SUP-044（2026-12-25，`OWNER-SIDEGLASS-AUTHORITY-20261225`，`docs/current/AAOS-OSS-INTEGRATION-DECISION-20261019.md:566-579`）只选定视觉依据与正式 React/Tauri 源，不授予新依赖安装、许可结论或运行资格；本地 UI 权威与视觉验收归 DOT，本轮只登记供应链事实、补充提案与缺口。

### 2.1 核对结果（以实际 `package.json` / `package-lock.json` / vendor / `node_modules` 字节为准）

| 组件 | 实际读数 | 许可 | 现台账状态 | 建议动作 |
| --- | --- | --- | --- | --- |
| Radix Primitives | `dialog 1.2.0 / tabs 1.1.22 / select 2.3.8`（`frontend/package-lock.json`，lockfileVersion 3）；`select 2.3.8` 由 `package.json` 直接声明，仅源码+lock，未安装 | MIT | `C058` 版本只写 dialog/tabs，`product_path` 仅 `frontend/package.json` | **替换 C058**，补 select、`@floating-ui` 传递链、实际使用/通知路径 |
| react-colorful | `5.8.0` 真 vendored；上游 commit `d914e7647c40a8bbdb286985176e769d76061732`；`frontend/src/vendor/react-colorful` 16 files / 27,346 bytes；不是 npm 包（package/lock/node_modules 均无） | MIT | **缺失** | 新增 `C059` |
| LiquiKit GlassControls | 本地选择性适配源码，上游 commit `78ade0b99c46001f568cd1e4870c07d7d43bdafc`；`GlassControls.tsx` + `glass-controls.css`；非 npm 包 | MIT | **缺失** | 新增 `C060` |
| Floating UI | `@floating-ui/react-dom 2.1.9 / dom 1.8.0 / core 1.8.0 / utils 0.2.12`（lock，SRI 见补充 JSON）；经 `@radix-ui/react-select 2.3.8 → @radix-ui/react-popper 1.3.8 → @floating-ui/react-dom 2.1.9` 传递引入；`react-dom` 未安装，dom/core/utils 已安装 | MIT | **缺失** | 新增 `C061` |
| Motion | `motion 14.6.0 / framer-motion 14.6.0`（`package.json` 直接依赖 `motion 14.6.0`；lock 含 integrity；node_modules 已装） | MIT | **缺失** | 新增 `C062`；另记通知缺口（§5） |
| lucide-react | `1.61.0`；lock integrity `sha512-v2SQPPPNjnr+BlhL9Spuzmo5yR+hLkftfuE4E3jaxdNPgSH0hJKPcLJBP7yAta87jQNPsSERS59PJjCJ/CorBA==`；`AaosIcon.tsx` 适配 + 22 个 import 文件 | ISC AND MIT（继承 Feather） | `A054` 已准确登记版本/SRI/许可哈希 | **不改 A054**；仅补充“product_path 为代表性列举、实际 22 文件使用”说明 |

关键 SHA-256（本任务实算；完整逐文件/逐包值见 `B10-SUPPLY-CHAIN-SUPPLEMENT.json`）：

- `frontend/package.json` `156e6f8871af98bc8b3cb18cabe47e98e026fd4adcac5d01448303d8ab733741`（1,514 B）；`frontend/package-lock.json` `7e373baa1ccd39795a19322eaa2f7f1cb41820d7e3ba79c491ad056540456b7f`（213,619 B）。
- react-colorful：vendor tree digest `fbdf56a33f0205b220fb4988650aa0b60c3824a60fbc282b2ae0c79b4ae9559a`（定义：把排序后的 `相对路径:文件sha256` 各行加 `\n` 后再 sha256）；`frontend/src/vendor/react-colorful/LICENSE` = `c779efe5dfb04b7b7cac35c4898725e4d22e98b86bc81c9556311d067bf97af5`（与 `frontend/public/ReactColorful-LICENSE.txt` 同字节）；notice `6097e98d677524d3b9ca22bee0235d79ccf9d325ecf543a0851e6291c0e1921f`。
- LiquiKit：`frontend/src/design-system/GlassControls.tsx` `78190411b5427c1eca235f527469c8b1bea9c3c9b8780ce16b5e4ef1e7ee207b`（12,160 B）；`frontend/src/styles/glass-controls.css` `951ae2a0fe25ad0d1ce0eb53ba3f8ac8163cb3e0835a6d18a12d99025214f9c0`（11,757 B）；`frontend/public/LiquiKit-controls-NOTICE.txt` `473241a23f1daffa1c09bd2b9912b697049c877cdc74bbc43c9f90ffae6dbc3b`（含完整 MIT 文本；`THIRD_PARTY_NOTICES.md:395-427` 同文）。
- Radix Select：`frontend/public/RadixSelect-LICENSE.txt` `0e80a2d229d2fd4fc7e8636142ec5d0ff0bc031f14c15b682e2ac01dfd5b5138`（1,063 B）；`RadixSelect-NOTICE.md` `a8d2bfd9544274b35f916e72bd3d7f32d9ec30748c8747d80fd2dd3753e27864`；`FloatingUIReactDOM-LICENSE.txt` `0e4c9a9b6c71019cbbea3bdc20b01223110a9035700f9c960c8fcbf78c2325ce`（与已安装 `@floating-ui/{dom,core,utils}/LICENSE` 同字节）。
- Motion：node_modules 内 `motion/LICENSE.md` `1bf0dc3f7727723e5a032ed12164a47cf92c05204cb1a3485f123c24e2833ed1`、`framer-motion/LICENSE.md` `5ff46083b88563822b0560dd6221ab89d2f74bc97a52d4c97a75020fd62c6f32`（**未受跟踪**）。
- lucide：`frontend/src/components/lucide-NOTICE.txt` `b495047bd93a9b06913511076f504daba17d5bbeb3e0650f3bb53a4220329c57`，与 A054 `evidence.license_sha256` 一致。

使用/接口（供追溯；非新能力）：

- `C059` react-colorful：`frontend/src/components/SharedColorPicker.tsx` 导入 `vendor/react-colorful/.../HexColorPicker` 与上游 CSS；`AppearanceEditor.tsx` 使用 `SharedColorPicker`/`ColorPickerTrigger`，`MaterialControls.tsx` 使用 `ColorPickerTrigger`。接口：`HexColorPicker` 的 HSV/饱和度-色相交互、颜色转换与 hooks；AAOS 保持严格六位 HEX、Radix Dialog、预览/取消/保存语义。
- `C060` LiquiKit：导出 `GlassSegmentedControl`、`GlassRangeControl`；用于 `AppearanceEditor.tsx`、`MaterialControls.tsx`、`SurfaceAppearanceEditor.tsx`、`ConversationPanel.tsx`（另有 `GlassControls.test.tsx`）。只移植选中 pill/按压/拖拽机制与弹簧常量，渲染仍由现有 `OpticalLayer` 所有。
- `C061` Floating UI：不是直接业务依赖，仅 Radix Popper→Select 的定位引擎；使用点在 `AaosSelect.tsx`。
- `C062` Motion：`GlassControls.tsx`、`StitchWorkspaceChrome.tsx` 导入 `motion, useReducedMotion`（`motion/react`）；`frontend/src/app/App.tsx` 使用 `MotionConfig`。
- `C058` Radix Select：`frontend/src/design-system/AaosSelect.tsx` 使用 `@radix-ui/react-select` 的 Root/Trigger/Value/Icon/Portal/Content/Scroll* /Viewport/Item/ItemText/ItemIndicator；`AaosSelect` 已在 `MaterialControls.tsx`、`ThemePicker.tsx`、`CapabilityTaskIndex.tsx`、`CompatibilityDirectionDirectory.tsx` 使用。`AaosPrimitives.tsx` 仍承载 dialog/tabs。

### 2.2 提案条目（机器可读）

`B10-SUPPLY-CHAIN-SUPPLEMENT.json`（47,079 B，sha256 `506ba7b786e382ccd9e0d06aa99db3a740ab74f416f04f9e65a33190b6ee4ee0`）包含：

- `recommendations.replace_rows[0]`：完整 `C058` 新行（保留 `audit_20261112`，并加 `history` 保存原记录；版本、`product_path`、`evidence` 更新）。
- `recommendations.append_rows`：`C059` react-colorful、`C060` LiquiKit GlassControls、`C061` Floating UI、`C062` Motion 完整可并入行；每行按现有 schema（`id/name/version/canonical_url/capability/code_license/model_license/disposition/qualification/product_path/evidence/decision/upstream_note`），`qualification` 一律只写 `["source"]`，不夸大 installed/release。
- `recommendations.unchanged_existing_rows`：`A054` 核验详情与“无需改”结论。
- `recommendations.top_level_after_merge`：`updated:"2026-12-25"`、`component_count:83`、`disposition_summary.CURRENT:27`（其余不变）。
- `regen_if_ledger_merged`：受影响生成件、必须更新的 manifest 字段、命令与预期计数。
- `governance_findings`：既有红、node_modules 缺口、通知缺口。
- `unverified_or_skipped`：边界清单。

**已做的内存校验**（未写台账）：将提案行套入当前 ledger 副本后，83 个 ID 唯一、全部 disposition 属于允许集合、全部有 `code_license`、`disposition_summary` 与 83 行实际计数一致（`CURRENT=27`）；满足 `test_mfx001` 的断言形状。因未应用，仓库内台账测试仍只证明现台账（79 行）未坏。

### 2.3 为什么没直接改台账

1. `docs/truth/SUPPLY_CHAIN_LEDGER.json` 是 `scripts/audit/build_oss_reuse_inventory.py` 的输入：新增 4 行会使 crosswalk 记录数 729→（先修既有漂移后的 741）→745，CSV/JSON 摘要与 `config/provenance/oss-reuse-crosswalk.json` 全部需要重写；manifest 是手工维护、没有生成器。
2. 它还是 `scripts/contracts/generate_resource_catalog.py` 的输入：`frontend/src/api/generated/resource-catalog.ts` 内嵌 ledger sha 与 68 条投影行，须同步再生（现 `--check`/测试通过）。
3. manifest 已经因 `CAPABILITY_ABSORPTION_REGISTRY.yaml` 漂移而红（§3）；单独改 ledger 会把部分红扩大，且生成件需 DOT 共审。
4. lead 明确决策：本轮不触发 crosswalk/resource-catalog/manifest 再生链，先交提案与证据。故两处跟踪生成件均**未动**。

### 2.4 若 lead 决定并入，需一起执行的再生链（未执行）

1. 合并行与 top-level 字段到 `docs/truth/SUPPLY_CHAIN_LEDGER.json`，跑 `tests/test_mfx001_supply_chain_ledger.py`。
2. 用 `scripts/audit/build_oss_reuse_inventory.py` 按 manifest 的 `producing_command` 重生成两张 OSS reuse 表（输出到忽略的 run 目录；JSON 同目录自动写 CSV）。
3. 手工更新 `config/provenance/oss-reuse-crosswalk.json`：ledger 输入 sha/`recorded_rows` 83、registry 输入 sha/`recorded_rows` 23（既有漂移一并修）、`outputs.json`/`outputs.csv` 的 `sha256`、`sha256_portable`、`bytes`、`bytes_portable`、`line_count`、`record_count`/`data_rows`、`audit_20261112.record_count`、`recorded_at`/`refresh_reason`。
4. 执行 `<python> -B scripts/contracts/generate_resource_catalog.py` 再生 `frontend/src/api/generated/resource-catalog.ts`，再 `--check`。
5. 在最终干净树上重跑：`tests/test_mfx001_supply_chain_ledger.py`、`tests/workflow/test_oss_reuse_artifact_manifest.py`、`tests/contract/test_resource_catalog_projection.py`。

预期计数（仅算术，**未**在提案态重生成）：六输入行 `369+106+106+83+23+58 = 745`；crosswalk 记录 745、pool 369；若只修既有漂移、不并台账则为已验证的 741。

## 3. 既有红：OSS reuse manifest 与输入漂移（未修）

- 测试：`tests/workflow/test_oss_reuse_artifact_manifest.py`，run-id `dsh-b10-gov-oss-manifest`；**3 failed, 13 passed**；child exit 1，dev exit 1，status `FAIL`，`source_consistent=True`（运行时无并发漂移）。日志 `.project-local/runs/be268a2d33/dsh-b10-gov-oss-manifest/logs/execution.log`。
- 失败测试：`test_the_checker_is_not_vacuous_and_the_recorded_generator_is_the_tracked_one`、`test_regenerating_from_tracked_inputs_reproduces_the_recorded_digest`、`test_no_input_is_recorded_at_a_digest_no_committed_revision_has`。
- 根因（实查）：`b619341f`（2026-12-18，“unify Orbit views and guard source, learning and authorization readback”）把 `docs/truth/CAPABILITY_ABSORPTION_REGISTRY.yaml` 从 11 条扩到 23 条（+247/-10），但 `config/provenance/oss-reuse-crosswalk.json` 最后仍停在 `da56e2a8`（2026-11-15；`recorded_at` 2026-11-12，`record_count` 729）。
- 当前实际：registry sha `a133b785baaf36428fee05ab0a83642d55897b5321db2cf609bea0455ea456dc`（23 条）vs manifest 记录 `4fc30ad27f0fd88de0bb37984a3b3c9dcf80316f90ec02384597e174f3606272`（11 条）。ledger 输入未漂移（`16520288…`，79 条）。
- 用当前 tracked 输入重生成（仅诊断，写在忽略目录 `.project-local/runs/be268a2d33/dsh-b10-gov-oss-manifest/artifacts/verify-regenerated/`）：**741 记录**、pool 369 不变；JSON portable sha `a644fdda941945592daa9080b43531527c0aceefd8de13e093e71853181b5d6e`（1,123,485 B）vs 记录 `0cc9bb4e85bf591b…`（1,093,332 B）；CSV portable sha `7fde258f8fd80a803a0ed9781c5c852b321f758e3e2f8540e67d354363a0bb48`（323,536 B）vs `1b392f076ed3f8c5…`（318,660 B）。`pairing_failures` 共 5 条（2 digest + 2 size + 1 input-drift），详见 `evidence-governance/b10-governance-evidence.json`。
- **不是本轮引入**（本轮基线未提交任何此类改动；`source_consistent=True`）；按 lead 决策只记录，不修 manifest/crosswalk。

## 4. 安装环境缺口：Radix Select/Floating UI（未安装）

- `frontend/package.json` 声明 `@radix-ui/react-select: 2.3.8`，`frontend/package-lock.json` 记录 `@radix-ui/react-select 2.3.8`、`@radix-ui/react-popper 1.3.8`、`@floating-ui/react-dom 2.1.9` 等完整 SRI；`frontend/src/design-system/AaosSelect.tsx` 实际 `import * as RadixSelect from "@radix-ui/react-select"`。
- 但在 `frontend/` 下用 Node v24.21.0 `require.resolve` 实测：**下面 10 个包全部 `MODULE_NOT_FOUND`**：`@radix-ui/react-select`、`@radix-ui/number`、`@radix-ui/react-arrow`、`@radix-ui/react-popper`、`@radix-ui/react-use-previous`、`@radix-ui/react-use-rect`、`@radix-ui/react-use-size`、`@radix-ui/react-visually-hidden`、`@radix-ui/rect`、`@floating-ui/react-dom`。`frontend/node_modules/.package-lock.json` 也无这些条目。`@floating-ui/dom` 1.8.0、`core` 1.8.0、`utils` 0.2.12 可解析（存在但不是 select 的 top-level 路径）。
- 同查两份只读 worktree（`aaos-frontend-first-20261222`、`dot-aaos-recovery-1223`）同样缺 `@radix-ui/react-select`。
- 影响：该 checkout 上 `AaosSelect` 相关 Vitest/Vite 构建在当前 node_modules 下预计无法解析依赖（本任务未运行前端测试/构建，未实际验证失败）；**只能记为 source+lock 已在、安装/运行未建立**，台账 `qualification` 保持 `["source"]`。
- 未安装、未联网拉包、未改 node_modules/lock；按 lead 归 DOT/安装授权处理，或后续用现有 lock 的 `npm ci` 重新安装（需另行授权）。

## 5. 通知/许可缺口（未改）

- **Motion 无受跟踪 MIT 通知**：`frontend/public/` 无 Motion 许可/通知文件，`THIRD_PARTY_NOTICES.md` 也无 Motion 条目；MIT 文本只在未跟踪的 `frontend/node_modules/{motion,framer-motion}/LICENSE.md`。若发行物打包 Motion，需补受跟踪上游 MIT 通知（超出 task-4 写入范围）。
- `THIRD_PARTY_NOTICES.md` 仍只写旧 Radix dialog/tabs（2026-10-07 段），未写 Radix Select 2.3.8、Floating UI、Motion 新条目。
- `frontend/public/` 已有 RadixSelect-LICENSE/NOTICE、FloatingUIReactDOM-LICENSE、ReactColorful-LICENSE/NOTICE、LiquiKit-controls-NOTICE；`frontend/src`/`vite.config.ts` 没有代码引用它们，但 Vite 默认 `publicDir` 会把 `public/` 原样复制进构建输出（未构建验证）。`THIRD_PARTY_NOTICES.md:429-453` 有 react-colorful 全文、`:395-427` 有 LiquiKit 全文。

## 6. 未验证 / 跳过

- 未改 `SUPPLY_CHAIN_LEDGER.json`、未改/再生 manifest、crosswalk、`resource-catalog.ts`；未安装任何依赖；未跑前端 Vitest/Vite build、视觉/像素/键盘/减动效/原生/发布验收。
- 治理门禁仅跑上述 8 个文件（5 指定 + 3 供应链相关），不是全套 pytest；6 个 run 的 child 读数来自并发脏树，lead 须在最终提交后重跑。
- 未调用真实模型/付费服务；未写真实库；未 commit/push/stash/reset；未 reap/reclaim/删除；未动其它 worktree、`.vite/` 或 `.project-local` 运行目录。

## 7. 证据索引

- 提案：`workspace/intake/20261225-dsh-backend/B10-SUPPLY-CHAIN-SUPPLEMENT.json`（生成脚本 `evidence-governance/build_b10_supplement.py`）。
- 原始运行收据（8 run 的 status/exit/patch hash/日志 sha）：`workspace/intake/20261225-dsh-backend/evidence-governance/b10-run-receipts.json`。
- 治理原始证据（manifest 漂移、node_modules 解析、源包 4+24 校验、132 记录计数、租约快照）：`workspace/intake/20261225-dsh-backend/evidence-governance/b10-governance-evidence.json`。
- 只读租约输出：`workspace/intake/20261225-dsh-backend/evidence-governance/b10-storage-status.txt`。
- 交付文件 SHA-256（改任何文件后需重算）：`workspace/intake/20261225-dsh-backend/evidence-governance/b10-deliverable-sha256.txt`。
- B12 追溯摘要：`workspace/intake/20261225-dsh-backend/B12-TRACEABILITY-EVIDENCE.md`；04 矩阵建议 `04-MATRIX-20261225-suggested.csv`。
