# 最终验证回执（有效 LOCAL_PASS，绑定集成提交）

**候选代码提交**：`31f0480b284fea3550b9928dca4e5d35b704faa3`，tree `033fa71bf73512a4c25f93202089e8fe26b09c4d`，分支 `work/aaos-dsh-backend-20261225`，父提交 `77bb2f9f`（`origin/integration/aaos-current`）。本文件与同目录证据是后续文档/证据提交，不改变上述代码。

**环境**：Windows；Cargo/rustc `1.97.1`；Node `v24.21.0`；`ARCHEAXIS_PYTHON = D:\All projects\OS External Configuration\ArcheAxis-Knowledge-OS-ci-venv\Scripts\python.exe`（Python 3.12.13 / pytest 9.1.1 / PyYAML 6.0.3 / fsrs 可用）。所有 pytest/cargo 均经 `scripts/runtime/dev.py` 分配 run 与 `CARGO_TARGET_DIR=.project-local/build/cargo`；cargo 经 `scripts/ci/cargo_test.bat` 初始化 MSVC。

**回执状态**：下表 dev.py 回执均为 `LOCAL_PASS`、`source_consistent=true`、`source_patch_sha256=e3b0c442…b855`（空差异，工作树干净）、`child_exit_code=0`。原始 `execution.json` 与执行日志已复制到 `evidence-final/`；活的 run 根为 `.project-local/runs/be268a2d33/<run-id>/`。

## 1. 通过项（本轮最终树实跑）

| run-id | 目标 | 实际读数 | 退出码 |
| --- | --- | --- | --- |
| `dsh-final-01-capability` | `capability_fail_closed` 9、`capability_settings_process` 2、`contract_capability_registry` 17、`contract_general_course` 8、`contract_machine_answer` 22 | **58 passed / 0 failed / 0 ignored** | 0 |
| `dsh-final-02-fsrs` | `contract_review_writer_isolation` 4、`contract_review_cost` 1 | **5 passed / 0 failed / 0 ignored** | 0 |
| `dsh-final-03a-retest` | `contract_machine_retest` | **9 passed / 0 failed / 0 ignored**（含 R19c 后当前授权语义；旧原题/显式模型/lineage 断言保留） | 0 |
| `dsh-final-03b-benchmark-domain` | `archeaxis-domain --test blind_benchmark` | **7 passed / 0 failed / 0 ignored** | 0 |
| `dsh-final-03c-benchmark-api` | `archeaxis-api --test blind_benchmark_api` | **1 passed / 0 failed / 0 ignored** | 0 |
| `dsh-final-04a-b02b03` | `format_location_anchor_api` 7、`fixed_material` 2、`protected_document_restore` 4、`provider_learning_retake` 1、`learning_state_api` 8、`ui_working_state_api` 6、`deeptutor_learning_journey` 1 | **29 passed / 0 failed / 0 ignored** | 0 |
| `dsh-final-04b-mobile-example` | `archeaxis-api --example mobile`（真实 Core + SQLite，手机固定读位/SRT 双版本/重放/撤销） | **7 passed / 0 failed / 0 ignored** | 0 |
| `dsh-final-05-pytest` | `test_project_storage`、`test_runtime_growth_serialization`、`test_linked_runtime_stage_boundary`、`test_local_ci_profiles`、`test_tauri_portable_candidate`、`test_mfx001_supply_chain_ledger`、`test_resource_catalog_projection`、`test_contract_route_inventory`、`test_contract_verification_map`、`test_mcp_surface`、`test_mcp_probe_paths` | **207 passed / 0 failed / 0 skipped**，1 warning（newspaper 的 nltk 未装；测试通过） | 0 |
| `dsh-final-07b-mobile-build` | `cargo build --offline --locked -p archeaxis-api --example mobile`（debug，供真实协议测试） | 构建成功 | 0 |
| `dsh-final-07-static` | `verify_ui_authority.py`（全量） | `reference_integrity=PASS`、`formal_source_routing=PASS`、`runtime_or_visual_acceptance=NOT_ASSERTED`；230 参考、22 页、535 入口 | 0 |
| `dsh-final-07-static` | `node mobile/check-authority.mjs` | **20/20 PASS**；`state=PENDING_DOT_MUSE`（6 视觉槽待 DOT/MUSE）；`visual_browser_or_device_acceptance=NOT_VERIFIED` | 0 |
| `dsh-final-07-static` | `node --test mobile/check-lifecycle.mjs` | **6 passed / 0 failed** | 0 |
| `dsh-final-07-static` | `node mobile/server.mjs` | **exit 1，`MOBILE ASSETS UNVERIFIED [MOBILE_VISUALS_PENDING]`**（有意 fail-closed；不监听、不使用旧 r6） | 1（预期） |
| `dsh-final-07b-mobile` | `node mobile/check-desk.mjs` | PASS（真实 Core 菜单流；实际路径见日志） | 0 |
| `dsh-final-07b-mobile` | `node mobile/check-protocol.mjs` | PASS（真实 Core + Chromium IndexedDB：66 条字幕第 65 条、撤销、低配额、离线冷启；仅合成） | 0 |

说明：`cargo` 各目标测试数相加为 **116 passed**（9+2+17+8+22+5+9+7+1+29+7），另有 pytest **207 passed**、Node 合同 **20/20 用例**、生命周期 **6/6** 等；不同 run 的目标不重复计为“独立测试总数”。这些都是 A1/A2 隔离合成/源级证据，不是原生 Tauri、真实模型、真机或 Owner 视觉验收。

## 2. 已知红（本轮前已存在，未掩盖）

| run-id | 测试 | 读数 | 根因（详见 B10 报告） |
| --- | --- | --- | --- |
| `dsh-final-06-oss-manifest-red` | `tests/workflow/test_oss_reuse_artifact_manifest.py` | **3 failed / 13 passed**；`source_consistent=true`、`source_dirty=false`，dev exit 1 | `b619341f`（2026-12-18）把 `CAPABILITY_ABSORPTION_REGISTRY.yaml` 11→23 条后，`config/provenance/oss-reuse-crosswalk.json` 仍记录 11-15 的 729 条/旧摘要；现输入重生成 741 条、JSON/CSV 摘要与字节数均不符，5 项 pairing 失败。本轮未改该台账/生成件，避免与 DOT/生成件再生混在一起；详见 `B10-SUPPLY-CHAIN-AND-GOVERNANCE.md`。 |

另有 `scripts/ci/check_document_authority.py` **exit 1**，为基线同样的 3 条既有 drift（`docs/current/AAOS-VISUAL-SOURCE-INDEX.json`、`AAOS-SIDEGLASS-FINAL-DESIGN-MANIFEST.json`、`AAOS-CAPABILITY-INTERFACE-PLACEMENT.json` 未在 live entry 登记 document identity route），本轮前 `evidence/b00-document-authority-gate.log` 已记录同样输出；非本轮引入，未改。

## 3. 未执行 / 不计通过

- 未跑全量 `cargo test --workspace`、全量 pytest、全量前端 Vitest/build；未构建/启动正式 Tauri Windows/WebView2 宿主，未做安装版/全屏/默认窗口视觉验收。
- 未调用真实模型、付费 API、公网检索或真实专业软件；B04 真实模型盲评/真人盲评为 `NOT_INVOKED` / `NOT_EXECUTED`；`deeptutor_learning_journey` 仅是 loopback 合成模型 1 次（报告已标 `LOCAL_MODEL_UNVERIFIED`，不是真实模型 A3）。
- 未做真机、系统分享、P2 直连/配对/撤权/冲突、Owner 视觉签收。
- `mobile/check.mjs`、`mobile/check-portable.mjs` 因 6 个 DOT/MUSE 手机视觉槽位未交付而按设计被 `MOBILE_VISUALS_PENDING` 阻断；不得计通过。
- 前端 `frontend/node_modules` 缺 `@radix-ui/react-select`、`@floating-ui/react-dom` 等 10 个 select 相关包（源码与 lock 有，未安装，归 DOT/安装授权）；相关前端测试/构建未跑，B03 组件证据中 4 套件因此未执行。
- B05/B06/B08/B09/B11/B13 本轮未完整实施或未验收，矩阵标 `PENDING_RECHECK` / 部分，不宣称通过。

## 4. 复跑入口

```powershell
$env:ARCHEAXIS_PYTHON = 'D:\All projects\OS External Configuration\ArcheAxis-Knowledge-OS-ci-venv\Scripts\python.exe'
# 示例：能力 fail-closed；完整命令见各 run 的 execution.json / 报告
& $env:ARCHEAXIS_PYTHON -B scripts/runtime/dev.py --run-id <new-id> --task "rerun" -- `
  cmd /c scripts\ci\cargo_test.bat test --release --offline --locked -p archeaxis-api `
  --test capability_fail_closed --test contract_capability_registry
# pytest 示例
& $env:ARCHEAXIS_PYTHON -B scripts/runtime/dev.py --run-id <new-id> --task "rerun" --pytest -- tests/test_project_storage.py -q
```

运行期间不要修改工作树，否则 dev.py 会把回执标 `INVALIDATED`（退出码 3）。本轮开发期由 6 个并发 teammate 产生的旧 run 均为 `INVALIDATED`，**本文件列出的最终 run 才是绑定上述提交的 `LOCAL_PASS`**；旧 run 仅保留失败/过程证据，详见各专项证据文件。

## 5. 文档更新后的结构门禁（同一代码提交，文档提交前）

代码提交 `31f0480b` 之后仅追加文档/证据（`README.md`、`FINAL-VERIFICATION.md`、`04-TASK-MATRIX.csv`、两份 `docs/current` 记录/指针、`evidence-final/`）。在该文档状态下运行：

- `dsh-final-08-docs`：`tests/test_documentation_authority_index.py tests/test_truth_authority_supersession.py` → **17 passed**，exit 0（run 在提交前，`source_dirty=true` 是未提交文档改动；`source_consistent=true`）。日志 `evidence-final/dsh-final-08-docs.log`。
- 新交接文档相对链接检查：0 broken；`check_document_authority.py` 仍为前述 3 条既有 drift（未因本轮新增文档增加）。

因此：**代码与测试回执绑定 `31f0480b`；此后文档/证据提交只增说明与日志，不改可执行代码。**
