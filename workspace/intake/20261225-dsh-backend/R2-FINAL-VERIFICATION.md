# 第二轮最终验证回执（2026-12-25，绑定代码提交）

**代码/文档候选提交**：`34bbe6e66ef0494d8960c04a68cade05b925fc1f`，tree `ff9d647f9e1d30a9d982ef08523dace6b5d2f7d8`，分支 `work/aaos-dsh-backend-20261225`；其后 `f0ace3ec` 只为最终回执/文档与封存脚本修正（不改产品代码）。可合流 clean merge 分支 `work/aaos-dsh-backend-20261225-merge` 头为 `2842f53f`（与 `f0ace3ec` 的非 workspace 文件一致，含 112 个非证据路径）。
**保留历史**：`31f0480b`、`f066be4d` 保留；`398a1eeb` 为合并最新 `integration/aaos-current`（`6f32dc8b`，含 SUP-045）的 merge commit。**未 push、未合并 main、未发布**。
**环境**：Windows；Cargo/rustc 1.97.1；Node 24.21.0；`ARCHEAXIS_PYTHON=D:\All projects\OS External Configuration\ArcheAxis-Knowledge-OS-ci-venv\Scripts\python.exe`（3.12.13 / pytest 9.1.1 / PyYAML 6.0.3）。
**回执性质**：下列 run 均在上述已提交、干净树上运行；dev.py `status=LOCAL_PASS`、`source_consistent=true`、`source_dirty=false`、`source_patch_sha256=e3b0c442…b855`；原始 `execution.json`/日志在 `.project-local/runs/be268a2d33/<run-id>/`。

## 1. 最终通过项

| run-id | 范围 | 真实读数 | exit |
| --- | --- | --- | ---: |
| `dsh-r2-final-01-api` | 13 个 API 目标：`capability_withdrawal_jobs` 3、`public_research_egress` 9、`capability_fail_closed` 9、`public_research_api` 6、`research_state_api` 2、`runtime_jobs` 12、`contract_machine_retest` 9、`contract_machine_answer` 22、`benchmark_backup_restore` 1、`blind_benchmark_api` 1、`contract_vault_members_workerless` 2、`reproducible_experiment_api` 2、`extensions_api` 3 | **81 passed / 0 failed / 0 ignored** | 0 |
| `dsh-r2-final-02-app` | `capability_commit_fence` 5、`capability_claim_errors` 1、`attempts` 5、`executor` 9、`job_atomicity` 16、`media_artifact_custody` 4、`public_research_health` 4、`route_capabilities` 9 | **53 passed / 0 failed** | 0 |
| `dsh-r2-final-03-domain` | `blind_benchmark` 7、`public_research_runs` 15、`reproducible_experiment` 10 | **32 passed / 0 failed** | 0 |
| `dsh-r2-final-04-pytest` | benchmark/extension/reproducible schema + examples + bulk matrix；route inventory / number consistency / verification map；oss-reuse manifest；supply ledger；resource catalog；documentation authority；truth supersession；authority sha consistency unit；project storage；runtime growth；linked stage；local ci profiles；tauri portable；MCP surface/typed/probe | **363 passed / 0 failed / 0 skipped**（5 warnings；pytest 70.66s） | 0 |
| `dsh-r2-final-05-build` | 规范命令 `scripts/ci/cargo_test.bat build --release --locked --offline -p archeaxis-api`（`--qualify-core-build`） | `LOCAL_PASS`；`core_build` 绑定 exe `9e3b567e345e7b9cc21663db37e10b8751a33ace220ea66422a883653b35a081`，27,982,336 B | 0 |
| `dsh-r2-final-06-lifecycle` | 真实 release Core 进程：冷启→`/system/version` 200→错 session 409→machine token 403→`/system/shutdown` 202→退出 0→重启读回一致→二次退出 0；`core_build_binding.artifact_matches_executed_binary=true` | `PASS_SYNTHETIC_LIFECYCLE` | 0 |
| `dsh-r2-final-07-sevenrole` | 真实 release Core+HTTP+合成夹具七角色后端旅程（`student/industry/expert/scholar/scientist/engineer/designer`）；161 steps；28/28 重启探针一致；`artifact_matches_executed_binary=true` | `PASS_BACKEND_SYNTHETIC_WITH_GAPS`；7 角色 6 全过 + scientist 带缺口（复算仅驱动侧） | 0 |
| `dsh-r2-final-08-b09-probe` | 真实 Core（text_worker 注册 18 worker + 内置）+ MCP `CoreHttpPort`/dispatch；extensions list/detail schema 校验、worker SHA 匹配、ghost 404、边界拒绝；MCP SDK 未装 → `stdio_exercised=false` | `ok:true`，`verdict:REAL_CORE_READBACK` | 0 |
| `dsh-r2-final-09-b05-wrapper` | B05 真实 Obsidian Vault↔AAOS 纵切（真实 release Core + CLI + 合成 Vault） | **1 wrapper passed**（内部 **219/219 checks**；两轮增量/冲突/导出新 Core 重导入/worker-less R14=200） | 0 |
| `dsh-r2-final-10-node` | Node 24.21.0：`check-lifecycle` 15/15；`check-authority` 25/25（PENDING_DOT_MUSE）；`check-protocol` 真 Core+Chromium 通过；`check_document_authority.py` PASS；`verify_ui_authority.py` 全量 PASS（reference/formal routing） | 通过 | 0 |
| `dsh-r2-final-11-tauri` | `src-tauri --bin ArcheAxis benchmark_routes`（2 tests） | **2 passed；165 filtered out** | 0 |

合计本轮最终：**Cargo 166 passed（81+53+32）+ Tauri 2 passed；pytest 363 passed；B05 219 checks；Node 15+25+protocol；真实 Core 生命周期/七角色各 1**。不同测试文件/run 有重叠，不能相加当独立用例总数；均为 A1/A2 合成或源级证据，不是原生宿主/真实模型/真机/Owner 验收。

## 2. 关键行为实证（本轮）

- **B01 在跑 Job 撤回**：`disable` 写成功后取消匹配 `Active.capability` 的 jobs 并有界等待（≤5s）；慢 worker 被取消 → `jobs/job_attempts=cancelled`、零输出/transform/staging；其它 capability 不受影响；历史成功输出只读；re-enable 不复活已取消 request（`capability_withdrawal_jobs` 3/3）。
- **B01 提交围栏**：`attempts::finish_inner` 在最终 `IMMEDIATE` 事务复查 `is_enabled`；disabled/读取失败拒绝任何成功写入（含 `finish_with_artifacts`/media.video）；`capability_commit_fence` 5/5（含双连接并发 disable/finish 12 轮、`media.video` 不 adopt 帧/不落 `core_artifact_adoption`）。
- **B01 事务竞态**：移除 start 预检 settings 读，claim 为唯一 authority；不可读 → `503 AAK-CAP-002`、disabled → `409 AAK-CAP-001`、其它冲突 → `409 AAK-CON-003`；503 零 attempt/staging（`capability_claim_errors` 1/1、`capability_withdrawal_jobs` 3/3）。
- **B01 每次外发守门**：`POST /api/v1/research/public/egress-grants`（human）签发一次性 grant（绑定 workspace/restore_epoch/query/有序 families/limit/community_site/purpose/destination/expires_at + `binding_sha256`）；`.../revoke` 撤销并取消在跑 lease；`search` 需 `purpose` + `egress_grant`；begin CAS 消费并复核，publish 再验（撤权/过期/旧 epoch/跨查询/迟回拒绝落 failed receipt）；旧 receipt read/list/materialize 不变；同 request_id 已终态重放无需新 grant 且不发新网络（`public_research_egress` 9/9、`public_research_runs` 15/15、`public_research_api` 6/6）。
- **B04 合同/备份**：`packages/contracts/v1/benchmark.schema.json`（31 `$defs`，11 正例/9 负例）、OpenAPI 4 路径/6 方法；`benchmark-contract.ts` 同源生成 + Node 校验器；Tauri 6 命令（只读+human 创建/规划；`benchmark_routes` 2/2，另有 `core-command.schema.json` 与 `core-contract.ts` 同步）；`benchmark_backup_restore` 1/1（真实 online backup→preview→maintenance-restore→HTTP 读回+5 trigger 负向+旧 epoch 迟回拒绝+旧 unused grant fence）。
- **B07 协议/资产**：并入并 review 的 DOT 未提交手机协议补丁（BOM/头部缩进/空字幕保持原序号、5001 长 SRT 窗口、receive 全量计数/拒跳段/正文一致、PDF path 严格性）；`mobile/build-assets-manifest.mjs` 供 DOT 一步生成/校验；退役 r6 原字节拒绝；25/25 authority 合同；15/15 lifecycle；真实 Core+Chromium 协议通过；**真实手机视觉 0/6 → `MOBILE_VISUALS_PENDING` fail-closed**；真机未执行（详见 `B07-DEVICE-ACCEPTANCE-HANDOFF.md`）。
- **B05 Obsidian**：真实双向/增量/冲突纵切 219/219；修复 worker-less Core `POST /api/v1/vault/members` 404（`contract_vault_members_workerless` 2/2、`projections_base` 挂载）。
- **B06 F09**：真实 `pendulum.rk4` v1：显式单位/初始条件/冻结定义/输入输出轨迹 SHA/追加版本/同条件一致/坏单位缺输入 422 零写入/触发器只读/旧 epoch 拒写/读回重算与篡改可见；独立 Python RK4 对齐 `trajectory_sha256`、`definition_sha256`；`float_roundtrip` 修 1 ULP 规范 JSON 根因；10+2+5 test。
- **B08/B09**：typed worker extension manifest（从真实路由/worker SHA/routes.json/capability-map/worker-protocol/uv.lock 派生；拒绝重复/缺 worker/未声明/错配/坏 hash/错宿主/伪造 CAP/越权声明）；MCP 新增 `archeaxis_capability`/`archeaxis_extension` 严格 typed 只读工具；真实 Core 读回 19 admitted、schema 校验、ghost 404、边界拒绝。
- **B10**：供应链 ledger 79→83（C058 更新 + C059 react-colorful 5.8.0 + C060 LiquiKit GlassControls + C061 Floating UI + C062 Motion 14.6.0）；tracked 生成器再生 crosswalk manifest（745 记录）与 resource-catalog 生成绑定；3 条文档 identity drift 修复（3 JSON 专用非导航 role，未改被 UI 哈希钉住的字节）；`test_oss_reuse_artifact_manifest` 16/16、`check_document_authority` PASS。

## 3. 真实未完成/阻断（不冒通过）

1. **B11 原生宿主未建**：前端 `frontend/node_modules` 缺 `@radix-ui/react-select`（`AaosSelect.tsx` TS2307）导致前端 build 与 Tauri `beforeBuildCommand` 失败；`src-tauri` 离线缓存缺 `serde_json=1.0.157`；无新 `ArcheAxis.exe`/便携/安装版。本轮只完成 Core release 构建/生命周期（LOCAL_PASS）。
2. **真实模型/付费/公网未调用**：B04 真实模型 `NOT_INVOKED`、真人盲评 `NOT_EXECUTED`；B09 MCP 官方 SDK stdio 未验（venv 无 `mcp`）；B13 七角色是合成夹具；B05 未启动真实 Obsidian 应用；B06 只有单摆合成例。
3. **B04 JSONL archive** 未覆盖 benchmark 表（`SCHEMA_VERSION` 仍 15、`archeaxis-archive::EXPORT_TABLES` 无 benchmark_*）；本轮只证明在线 SQLite backup + authorized restore。
4. **B04 结果写入器/真实模型调用** 未实现；无 outcome 路由；benchmark 授权目前绑定资产 grant，未绑知识级 context_grant；citation/hallucination/leakage 无自动判分。
5. **B07 手机视觉 0/6**：DOT/MUSE 尚未交付 6 张 WebP；整页/单文件/真机/系统分享/P1 未验；当前服务按设计 fail-closed。
6. **B01 其它外发/模型路径**：material cloud 有每请求双同意+模型绑定但无 grant-id/revoke；caption/非 material 模型 lane 的 operator 端点覆盖无 per-query grant；云计费 `NOT_IMPLEMENTED`。旧前端/Tauri 搜索需按新 `purpose`/`egress_grant` 合同适配（未碰 `frontend/src`；`src-tauri` 未加 egress 命令，仅文档合同）。
7. **B13 科学家复算仅在驱动侧**（B06 已有 Core 复算能力，但七角色脚本未接）；工程师 worker 是夹具；设计师无真实设计/无障碍评审；与 DOT 同候选真实前端联动未做。
8. **B10**：Motion 无受跟踪 MIT 通知、THIRD_PARTY_NOTICES 未补；`frontend/node_modules` 缺 Radix Select/Floating 等 10 包（未装）；`check_authority_sha_consistency.py` 在功能分支必然失败（HEAD≠origin/main、overlay 非 main），属分支级条件，不冒通过。
9. **B05 未修缺口**：AAOS 新建文档 `--add-document` 推出的 `[[wikilink]]` 在 Core `edge_count=0`（仅字面 Markdown，不生成 document relation；重导入后才解析）；冲突整文件二选一；Anki 及其余 36 平台未做；104/81 旧账不变。
10. **B06 其余 F01–F08/F10** 未做；潮位 ODS 输入、多方法/评估者/误差/RO-Crate、跨平台 libm 逐位一致、并发压测未做。

## 4. 复跑入口

- 最终产物/日志：`.project-local/runs/be268a2d33/dsh-r2-final-*`（本地，不随公开包推送）；可读回执在 `workspace/intake/20261225-dsh-backend/evidence-r2/`（仅本地，已排除出 Git；封存副本见 `.project-local/sealed/`）。
- 命令模式：`ARCHEAXIS_PYTHON=<ci-venv> python -B scripts/runtime/dev.py --run-id <new> --task ... -- cmd /c scripts\ci\cargo_test.bat test --release --offline --locked ...`；Tauri 用 `.project-local/tmp/run_tauri_benchmark_test.cmd`；B05/B11/B13 探针见 `B05-*`/`B11-B13-*` 与脚本头。
- 运行期间不要改工作树，否则 dev.py 会把回执标 `INVALIDATED`（exit 3）；本轮开发期并发 run 的旧证据保留但**不代最终回执**。
