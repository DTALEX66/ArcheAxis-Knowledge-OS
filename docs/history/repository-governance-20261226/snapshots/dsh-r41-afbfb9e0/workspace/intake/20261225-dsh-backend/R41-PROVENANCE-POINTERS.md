# R4.1 `oss-reuse-crosswalk` 公开指针与哈希标记报告（2026-12-26）

**任务**：`task-26`（R4.1 用户新增要求：`config/provenance/oss-reuse-crosswalk.json` 仍有指向未公开私有 intake 报告和本机运行证据的旧路径；改为已公开验收索引及明确哈希标记，同步生成目录/台账；不上传私人原报告，不因缺链重跑全部测试）。**工作树**：`work/aaos-dsh-backend-20261225`，HEAD `5e671eef`。**未 commit / push / stash / reset**；未改 `docs/current` 索引本体、`docs/history` 旧归档、私有封存件、UI/Rust/Tauri。

## 1. 结论

- `config/provenance/oss-reuse-crosswalk.json` 中 3 个私有证据路径（私有 intake 报告、本机 run artifact 路径、`.project-local` 布局/政策字面）已移除或改写；`refresh_20261225.report` 改为公开验收索引锚点 `docs/current/AAOS-DSH-PUBLIC-ACCEPTANCE-INDEX.md#b10`。
- 新增 `publication`、`public_acceptance_index`、`public_evidence_hashes` 三个显式公开块与 `publication_updated_at`；`artifact_root.published=false`、`refresh_20261225.private_evidence_published=false` 明确原报告/本机证据**不发布**；`verify.checks` 文案改为真实断言（不再声称检查本机 artifact root）。
- **生成目录/台账无需改**：`docs/truth/SUPPLY_CHAIN_LEDGER.json` 的 `current_crosswalk` 仍正确指向本 manifest（ledger 字节未变）；`frontend/src/api/generated/resource-catalog.ts` 不嵌入本 manifest，ledger 字节未变，故无需再生；生成器 `scripts/audit/build_oss_reuse_inventory.py` 不读写本 manifest，未改（SHA 不变）。
- 数据指纹未变：745 记录、369 历史池、6 个 inputs 计数与哈希、generator 哈希、JSON/CSV 的 `sha256_portable` 全部与改前一致；旧 `audit_20261112`（729/457/148）与 `docs/history` 归档保留不改。
- 定向验证：`test_oss_reuse_artifact_manifest.py` **25 passed**（原 16 + 新增 9）；`test_resource_catalog_projection.py` **16 passed**；`test_mfx001_supply_chain_ledger.py` **6 passed**；`check_document_authority.py` **exit 0**；`generate_resource_catalog.py --check` **exit 0**。新增公开指针检查对旧 manifest 为 **14 条失败原因（红）**，对新 manifest **0（绿）**。

## 2. 改前 → 改后字段对照

| 字段 | 改前（HEAD `3881fd1d…`） | 改后（`4790b6a3…`） |
| --- | --- | --- |
| `decision.authority` | `…use the ignored <repo>/.project-local/ root; …` | `…stay in the ignored project-local run root; …`（去掉 `.project-local` 字面，保留政策含义） |
| `artifact_root.layout_rule` | `.project-local/runs/<identity>/<run-id>/artifacts/ (scripts/runtime/dev.py layout())` | `ignored project-local runs/<identity>/<run-id>/artifacts/ root (scripts/runtime/dev.py layout()); local-only and never tracked` |
| `artifact_root.relative_path_at_recording` | `.project-local/runs/<identity>/dsh-r2-b10-crosswalk/artifacts`（具体本机路径） | **字段删除**；以 `local_path_published:false`、`local_path_note` 说明已从公开 provenance 移除 |
| `artifact_root.published` / `availability` | 无 | `false` / `LOCAL_ONLY_NOT_PUBLISHED`（新增） |
| `refresh_20261225.report` | `workspace/intake/20261225-dsh-backend/B10-R2-SUPPLY-CHAIN-REPAIR.md`（私有 intake） | `docs/current/AAOS-DSH-PUBLIC-ACCEPTANCE-INDEX.md#b10`（公开锚点） |
| `refresh_20261225.report_kind` / `private_evidence_published` | 无 | `public_acceptance_index_anchor` / `false`（新增） |
| `refresh_20261225.regenerated_by` | `…; artifact at artifact_root.relative_path_at_recording` | `…; generated tables are local-only and not published; public digest markers are under public_evidence_hashes` |
| `refresh_20261225.source_state` | `HEAD 398a1eeb plus uncommitted B10 repair edits …; no commit/push performed by task-10` | 同一历史事实，前缀 `Historical recording basis:`，并注明不是对后续提交、exact-HEAD/CI 或运行时资格的声明（`source_commit` 等其余子字段未动） |
| `publication` | 无 | 新增：`private_evidence_published=false`、`local_artifact_root_published=false`、`generated_tables_published=false`、`public_pointers`、`note` |
| `public_acceptance_index` | 无 | 新增：`path`/`anchor=b10`/`locator`/`section_title`/`published=true`；`section_sha256_recorded=50f82b3c…`（`RECORDED_NOT_GATED`、`section_sha256_recorded_at=2026-12-26`、范围与 `recompute_command`） |
| `public_evidence_hashes` | 无 | 新增：`algorithm=sha256`、`published=true`、generator/JSON/CSV portable 标记、`record_count=745`、6 个 input 哈希、`contract` |
| `verify.checks` | 含 `a payload present at the recorded artifact root matches the manifest byte for byte`（实际测试未断言本机 artifact） | 改为：public hash markers 与 generator/inputs/outputs 一致；公开索引 B10 锚点存在且 manifest 无私有 intake/本机路径；本机 run root 标为不发布且验证不要求其存在；保留其余原检查 |
| `not_proved_by_this_manifest` | 4 条 | 追加：本机 run artifacts / 私有 intake 报告不在其他机器存在或发布，两者 local-only 且验证不需要 |
| `publication_updated_at` | 无 | `2026-12-26`（`recorded_at` 仍为 `2026-12-25`，即 payload 刷新日期） |

**未改字段（逐项与 HEAD 比对为 `True`）**：`schema`、`artifact_name`、`recorded_at`、`generator`、`producing_command`、`producing_command_note`、`inputs`、`outputs`、`portability`、`decisions_input`、`verification_input`、`previous_manifest`、`refresh_reason`、`audit_20261112`、`tracked_pointer_replacements`、`paths_removed_from_git`；`refresh_20261225` 的 `source_commit`、`status`、`prior`、`current`、`identity_groups`、`multi_source_groups`、`historical_pool_unique_normalized_names`、`candidate_recommendations`。`refresh_20261225.report` / `regenerated_by` / `source_state` 为有意改写项。

## 3. 哈希与一致性读数

| 对象 | 改前 | 改后 | 结论 |
| --- | --- | --- | --- |
| `config/provenance/oss-reuse-crosswalk.json` | `3881fd1dee6c1281d5546f833bbc84dc89d72b400ad17f0fd240d888ca7d5d11`（10,757 B） | `4790b6a3895c080ccffc843a07695b9200a7334f351f9f21ee90f36f24a3db85`（15,688 B） | 预期变更（指针/公开块） |
| `tests/workflow/test_oss_reuse_artifact_manifest.py` | `fa5416af4bc86b1757a0fb83c7357497b211c95410a627d70ce71f5fe98ee11b`（18,810 B） | `1b3230ee2a6ad90fc2d88713801791c5d18b28bfaaccbb47a6e8d0c4f5510d86`（30,062 B） | 预期变更（新增 9 个用例与公开指针检查） |
| 生成器 `scripts/audit/build_oss_reuse_inventory.py` | `fd7c0fba44eae10175defdadc3285358ac5b13abc741560db9c2fedceb981dbf`（8,604 B） | 同左 | **未改** |
| `docs/truth/SUPPLY_CHAIN_LEDGER.json` | `80be81bd9f3d7e99b4eda5a70df3b57bf0dff1fa3e46efd086c06a00d20d0541`（141,926 B） | 同左 | **未改** |
| `frontend/src/api/generated/resource-catalog.ts` | `c2dbcd22cc5b72a34ab7bf9f7e711e2d524c4b18c4d16675ec0243708dd2115d`（732,346 B） | 同左 | **未改** |
| 公开索引 B10 节的 LF 规范化 SHA-256 | `50f82b3cd188c9d448456d7b018d986c62bc0992ebb8f7df54e484cdfa1192a2`（2,363 字符） | 同左（在并行文档改动后复核仍一致） | 仅记录、非门禁；其他节被其他 agent 修改不影响本节 |

- **输出指纹（未变）**：JSON `sha256_portable=e030a537298c0ecfe4ed53d9cc0ac230bd8e22367bf45c59e12739c7d22e90e1`（`record_count=745`、`line_count=23890`、`bytes=1177079`）；CSV `sha256_portable=199b7b8b506475c04250c545d6118207656f008ed96cf1426d2c463f95acc4ee`（`data_rows=745`、`line_count=746`、`bytes=325986`）。
- **输入指纹（未变）**：6 个 `inputs` 均 `matches_current_file=true`，`recorded_rows` = 369/58/23/83/106/106；`generator.sha256=fd7c0fba44eae10175defdadc3285358ac5b13abc741560db9c2fedceb981dbf`。
- **公开标记自洽**：`public_evidence_hashes.generator_sha256` = `generator.sha256`；`outputs_json_sha256_portable` / `outputs_csv_sha256_portable` = `outputs.*.sha256_portable`；`record_count` = `outputs.json.record_count` = `outputs.csv.data_rows` = 745；`source_input_sha256` = 6 个 `inputs.*.sha256_of_bytes_read_by_generator`（测试逐项交叉断言）。
- **私有 token 扫描（新 manifest 原文）**：`workspace/intake` = False、`.project-local` = False、`B10-R2-SUPPLY-CHAIN-REPAIR` = False。`workspace/intake` 等旧路径只在本报告与旧私有记录中作为“改前”说明出现；未复制私有报告正文，未上传/发布。
- **B10 节哈希重算**：`public_acceptance_index.recompute_command` 从 manifest 读出实跑，退出 0，输出 `50f82b3c…`，与 `section_sha256_recorded` 相等。范围：从 `<a id="b10"></a>` 行到 `<a id="b11"></a>` 行之前（不含），LF 规范化。

## 4. 生成目录 / 台账同步结论

1. **`docs/truth/SUPPLY_CHAIN_LEDGER.json`**：`current_crosswalk = "config/provenance/oss-reuse-crosswalk.json"`，该路径仍正确、manifest 仍为 tracked 公开文件；ledger 未改（哈希 `80be81bd…` 未变）。`test_oss_reuse_artifact_manifest.py::test_the_pointers_do_not_send_a_reader_to_a_file_that_is_no_longer_there` 继续断言 ledger 的 `current_crosswalk` 解析到该 manifest（通过）。
2. **`frontend/src/api/generated/resource-catalog.ts`**：生成器 `scripts/contracts/generate_resource_catalog.py` 的 `sources` 是吸收面 crosswalk、qualification、`SUPPLY_CHAIN_LEDGER.json`、freeze register，**不含** `config/provenance/oss-reuse-crosswalk.json`；ledger 字节未变，因此无需再生。`python -B scripts/contracts/generate_resource_catalog.py --check` **exit 0**，catalog 文件哈希不变。
3. **`scripts/audit/build_oss_reuse_inventory.py`**：实读确认它只读取 6 个 tracked inputs 并把 JSON/CSV 写入 `--output` 与同级 `.csv`，不读也不写本 manifest；本任务未改它（哈希不变），无需重新生成表。
4. **`docs/history` 归档**：`docs/history/repository-consolidation-20261019/current/OSS-REUSE-CROSSWALK-20261008.manifest.json` 与历史归档保留原样，未改、未重写；`previous_manifest` 仍指向它，归档字节哈希测试继续通过。
5. **`docs/current` 索引本体**：未由本任务修改（并行其他 agent 的 R4.1 改动不属于本任务）；仅在 manifest 中以 `#b10` 锚点引用。
6. 除本 manifest 与测试外，**无其他 tracked 生成目录/台账需要更新**；全仓 `*.py` 中无脚本读取本 manifest，profiles/registry 中也无其哈希绑定。

## 5. 定向验证真实读数

解释器：`<repo>/.project-local/build/be268a2d33/venv/Scripts/python.exe`（pytest 9.1.1）；`TMP/TEMP/TMPDIR=<repo>/.project-local/tmp/r41-provenance`；pytest 加 `-B -q -p no:cacheprovider`。所有命令 cwd 均为仓库根。

| 命令 | exit | 读数 |
| --- | ---: | --- |
| `python -B -m pytest tests/workflow/test_oss_reuse_artifact_manifest.py -q -p no:cacheprovider`（改前基线） | 0 | **16 passed**, 1 warning |
| `python -B -m pytest tests/workflow/test_oss_reuse_artifact_manifest.py -q -p no:cacheprovider`（改后） | 0 | **25 passed**, 1 warning |
| `python -B -m pytest tests/contract/test_resource_catalog_projection.py -q -p no:cacheprovider` | 0 | **16 passed**, 1 warning |
| `python -B -m pytest tests/test_mfx001_supply_chain_ledger.py -q -p no:cacheprovider` | 0 | **6 passed**, 1 warning |
| `python -B scripts/ci/check_document_authority.py` | 0 | `document authority: single current record, root references resolve, in-repository hashes checked (external sources remain UNVERIFIED), coverage complete`（`input hashes: verified 7, outside/private UNVERIFIED 4`） |
| `python -B scripts/contracts/generate_resource_catalog.py --check` | 0 | 无输出（无 stale） |
| `python -B -m json.tool config/provenance/oss-reuse-crosswalk.json` | 0 | JSON 合法 |
| `git diff --check -- config/provenance/oss-reuse-crosswalk.json tests/workflow/test_oss_reuse_artifact_manifest.py` | 0 | 无空白错误 |

- 1 warning 是既有 `PytestConfigWarning: Unknown config option: cache_dir`（改前基线同样出现，因 `-p no:cacheprovider` 与项目 `cache_dir` 配置；非本任务引入、非失败）。
- 未运行全量测试套件；未重跑与本改动无关的旧切片；未因本机 artifact root 不存在而重跑生成表。

## 6. 反例（新检查按下过）

- 将 `git show HEAD:config/provenance/oss-reuse-crosswalk.json` 写入 `.project-local/tmp/r41-provenance/old-manifest.json`（未改仓库文件），调用新检查 `public_pointer_failures(old)`：**14 条原因**，包含 3 条 `private-evidence-locator-present`（`workspace/intake`、`.project-local`、`B10-R2-SUPPLY-CHAIN-REPAIR.md`）、`publication-missing`、`publication-flag-not-false[*]`、`public-index-missing`、`public-index-pointer-drift[refresh_20261225.report]`、`refresh-report-kind-drift`、`refresh-private-evidence-flag`、`artifact-root-publication-flag`、`artifact-root-local-path-present`、`public-hash-markers-missing`；对新 manifest 返回 **0**。
- 测试文件内另有 6 个新 control 用例（共 7 个参数化 case）覆盖：旧私有路径（`workspace/intake`、`.project-local`）被拒、伪造 public 输出哈希标记被拒、`private_evidence_published=true` / `artifact_root.published=true` 被拒、缺失 `public_acceptance_index` 被拒、缺失 B10 锚点被拒、非法 section hash 被拒。原 16 个断言全部保留，未削弱、未 skip、未 mock。

## 7. 变更文件与回滚

**本任务改动（2 个 tracked 文件 + 本报告）**：
- `config/provenance/oss-reuse-crosswalk.json`（65 insertions / 8 deletions，`git diff --numstat`）
- `tests/workflow/test_oss_reuse_artifact_manifest.py`（191 insertions / 0 deletions）
- `workspace/intake/20261225-dsh-backend/R41-PROVENANCE-POINTERS.md`（本报告，未提交）

**回滚**：`git checkout -- config/provenance/oss-reuse-crosswalk.json tests/workflow/test_oss_reuse_artifact_manifest.py`（本任务未执行回滚，未 commit/push/stash/reset）。

## 8. 遗留与边界

1. **未发布私有证据**：私有 intake 报告、本机 run artifact、原始日志、封存件均未删除、未移动、未复制到公开位置、未上传；公开 manifest 不再指向它们。验证不依赖本机 artifact root 存在（`pairing_failures` 本来也不检查它；`verify.checks` 文案已同步为真实断言）。
2. **section hash 为记录值**：`section_sha256_recorded` 带 `RECORDED_NOT_GATED`；若后续 lead 在 R4.1 最终同步中改写 **B10 节文本本身**（例如把 `16 passed` 更新为 `25 passed`、追记 R4.1 读数），用 `public_acceptance_index.recompute_command` 重算并更新 `section_sha256_recorded` / `section_sha256_recorded_at` 即可；只改索引其他节不会造成漂移，测试也不把该记录值当硬门禁。
3. **索引 B10 现有读数为 R2 历史**：当前公开索引 B10 节仍写 `test_oss_reuse_artifact_manifest` 的 R2 读数 `16 passed`；本任务按写范围未改索引本体，R4.1 的 25 passed 与公开指针说明由 lead 在索引更新时并入（`#b10` 锚点不变）。
4. **不是运行时/CI 资格**：本次只验证 tracked 输入可复现的 portable 摘要、公开指针结构与测试配对；不是 exact-HEAD/CI、安装态、真实运行时或 Owner 验收；不改变任何 B10 既有阻断（`check_authority_sha_consistency.py` 分支级 FAIL、Radix 10 包缺装、Motion 通知缺口）。
5. **工作树有并行改动**：`git status --short` 还显示其他 agent 的 R4.1 模型 provider / 公开文档等改动；本任务只改了上述 2 个 tracked 文件与本报告，未触碰它们。
