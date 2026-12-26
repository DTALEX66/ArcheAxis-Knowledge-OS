# B04 · 旧 `run_retest` 回归红灯核对与陈旧夹具修复（task-7）

日期：2026-12-25。基线：`work/aaos-dsh-backend-20261225` @ `77bb2f9fccc7c4b235f715d0e7543436c93d8ccd`，主检出 `D:\All projects\ArcheAxis-Knowledge-OS`。
只改 `crates/archeaxis-api/tests/contract_machine_retest.rs`（以及本目录证据），未改产品源码、未 commit/push/stash/reset。

## 1. 结论

- 基线 6 failed / 3 passed（run `dsh-capgate-03`）的 403 **不是** `capabilities` 改动导致，也不在基线之后才出现；根因是 R19c 提交 `ad59bd89`（2026-12-20，HEAD 祖先，`git merge-base --is-ancestor ad59bd89 HEAD` = 0）把机器消费改为必须携带显式 `context_grant`，同步更新了 `contract_machine_answer.rs`，却漏了 `contract_machine_retest.rs` 的测试夹具。
- 夹具修复后 **9 passed / 0 failed**（run `dsh-retest-a4`，`contract_machine_retest` 全部 9 个用例）。
- 其中 7 个用例是纯夹具补全（断言未改）；**2 个用例的旧期望与 R19c 权限语义冲突，按 lead 裁决更新为现行合同**（见 §5），核心保证未削弱。
- `run_retest` 产品代码未改；HTTP contract 文档 R11 段仍写旧语义，属另一工作项（lead 另行处理）。

## 2. 根因证据（文件行号 / commit）

1. R19c `ad59bd89ac09b1204605a271a98234e2fddb37d1`（`fix(aaos): integrate R19c reading positions, review gates, fixed lessons and AI grants`）改动：
   - `crates/archeaxis-api/src/runtime/colearning.rs`：`consume_grant` 去掉“无 grant 的 legacy 放行”，改为
     `let grant = grant.ok_or(archeaxis_domain::document::Error::Invalid("machine consumption requires an explicit current context grant"))`（现 `colearning.rs:112-117`）；新增 `check_claim_context` 并在 retest 的 claim 前调用（现 `colearning.rs:1167-1175`）。
   - `crates/archeaxis-api/tests/contract_machine_answer.rs`（+78 行改动）：新增 `authorize()`（现 `:500-514`），全部 machine 请求带 `context_grant`；并把 answer 的未知知识用例改为非披露
     `an_unauthorized_request_does_not_disclose_unknown_knowledge`（现 `:549-561`，断言 403 且 `!body.contains("no knowledge item")`）。
   - **没有改** `crates/archeaxis-api/tests/contract_machine_retest.rs`：`git log --follow --oneline -- crates/archeaxis-api/tests/contract_machine_retest.rs` 在本次改动前仅 `bc2ffe37`（更早的主检出快照），`git show --stat ad59bd89 -- ...contract_machine_retest.rs` 为空。
2. 现 `run_retest`（`colearning.rs:934-1323`）校验顺序：
   - `:944-957` 模型选择 / 预算 / question / retest_of 的 422（在 grant 之前，故 3 个旧用例仍绿）；
   - `:970-993` 读取 prior 失败任务，不存在返回 404（在 grant 之前）；
   - `:994-1000` 原题不一致 409（在 grant 之前）；
   - `:1015-1024` asset 与 context grant 组合校验；
   - `:1067-1076` restored-grant 拒绝检查；
   - `:1082` `consume_grant(... Operation::Retest ...)`，**先于** `:1083-1086` 的 `context()` 查询（无可用知识才 404 "no knowledge item with current retest eligibility"）；
   - `:1155-1157` `capabilities::refusal("machine.answer")`；
   - `:1167-1175` claim 前 `check_claim_context` 再次消费 grant。
   - 注释 `:112-113`：“Historical executions remain available through task history. A generation or replay request always needs its own current, scoped authorization.”
3. 为什么旧夹具在基线必红：请求体由 `body()` 生成，只有 `knowledge_id/retest_of/question/timeout_s`，没有任何 `context_grant`；而 `run_retest` 在到达业务断言（409/404/409/200）前先 `consume_grant`，缺失 grant 即 `403 "context grant does not authorize current consumption"`（`permission_error`，`colearning.rs:269-280`）。与 capabilities 的 fail-closed 无关；基线 `dsh-capgate-03` 时 `contract_machine_answer` 22/22 已绿，正因它带了 grant。
4. 基线原始日志：`.project-local/runs/be268a2d33/dsh-capgate-03/logs/execution.log`（6 failed：`different_question...` 第 271 行得 403 期 409、`an_unknown_knowledge...` 得 403 期 404、`a_disabled_capability...` 得 403 期 409、`a_recorded_retest...` 得 403 期 200、`concurrent_retests...` 得 403 期 200、`a_reviewed_successor...` 得 403 期 200）。

## 3. 夹具更新（`crates/archeaxis-api/tests/contract_machine_retest.rs`）

- 新增 `body_with_grant()`（`:98-112`）：在 `body()` 同字段上附 `context_grant`（`timeout_s: 120` 不变）。
- 新增 `authorize(router, id)`（`:116-130`，参照 `contract_machine_answer.rs:500-514`）：经真实 `POST /api/v1/documents` 创建 canonical、版本化的
  `archeaxis.context-grant/v1` 文档，`state=granted`、`consumer=local-machine`、`knowledge_id=被复测知识`、`operations=["answer","retest"]`、`purpose="isolated retest contract"`、`expires_at=null`；断言创建返回 201，并把 `{document_id, version, content_sha256, purpose}` 作为 `context_grant` 回传。没有伪造数据库行、没有跳过权限检查。
- 各用例的授权对象：
  - `a_retest_must_name_what_it_retests`、`a_retest_needs_a_question`：为 fixture 知识建 grant 后发无效请求，仍断言 422（证明参数校验不因“已授权”而改变）。
  - `retesting_a_task_that_does_not_exist_is_a_not_found_before_any_model_call`：带 fixture 的有效 grant，仍断言 404 "no machine task"（证明 prior 404 先于 grant 消费）。
  - `a_disabled_capability_refuses_before_the_model_runs`：带有效 grant，先 PUT 禁用能力（200），retest 仍断言 409。
  - `a_recorded_retest_links_to_the_task_it_retests`：带有效 grant，原 200/503 分支与全部字段断言保持。
  - `different_question_and_unrelated_knowledge_are_rejected_before_inference`：第一发带原知识 grant、原题不符 → 409；`other` 知识经 domain 创建并 `drop(conn)` 后经真实文档路由授权 → 409；仍断言 `answer.count` 不存在。
  - `concurrent_retests_and_restart_replay_one_persisted_answer`：带 grant 的同一请求并发两发、重启后 replay，仍断言 200、回执相同、`answer.count == "1"`。
  - `a_reviewed_successor_remains_comparable_to_the_original`：为 successor 建 grant 后首 POST，详见 §5。

## 4. 中间实测（修改期望前）

`dsh-retest-a2`（仅夹具补全，2 个冲突期望尚未改）：**7 passed / 2 failed**；未过的是 `an_unknown_knowledge_item_is_a_not_found`（实得 403 期 404）与 `a_reviewed_successor_remains_comparable_to_the_original`（deprecate 后 replay 实得 403 期 200）。
日志副本：`evidence/b04-retest-dsh-retest-a2-7of9.log`。

## 5. 按 lead 裁决更新的 2 个过期期望（仅此 2 处断言改动，均有 R19c 依据）

1. `an_unknown_knowledge_item_is_a_not_found` → 改名 `an_unauthorized_retest_does_not_disclose_unknown_knowledge`（`:205-223`）
   - 旧：`assert_eq!(status, 404)` + `text.contains("no knowledge item")`；新：`assert_eq!(status, 403)` + `!text.contains("no knowledge item")` + `assert!(!...answer.count.exists())`（未调用模型）。
   - 依据：`knowledge_id="k_does_not_exist"` 无法先建合法 grant——`context_grant.rs:95-107` 要求 grant 的 `knowledge_id` 可解析，`object_reference.rs:117-118` 对不存在知识返回 `NotFound`；`colearning.rs:1082` 在 `:1083-1086` 查询知识之前就拒绝无 grant 请求，故实际 403 且不泄露知识是否存在。R19c 对 answer 同场景正是改为 `403` + 非披露（`contract_machine_answer.rs:549-561`）。
2. `a_reviewed_successor_remains_comparable_to_the_original`（`:397-483`）
   - 保留：首 POST 200；并显式断言回执 `schema=archeaxis.machine-retest/v1`、`retest_of=原失败基线`、`prior.outcome=failed`、`prior.model_version=some-model`、`retest_task_id` 以 `retest_` 开头（保证“可与原失败基线比较”）。
   - 保留/加强：deprecate **前** replay 同请求，断言 `first == replay`（当前授权有效时同回执不改写）。
   - 更新：`UPDATE knowledge SET status='deprecated'` 后 replay，由“等于首回执（200）”改为断言 `403`（`replay.0 == 403`），且 `answer.count` 仍为 `"1"`（不重新推断）。
   - 新增只读回执验证：`GET /api/v1/machine/tasks/{retest_task_id}` 返回 200，解析 `conditions` 与首回执 JSON 完全相等（历史记录不被改写、仍可读）。
   - 依据：R19c 删除 grant-less 的旧 cached-answer 早退分支，replay 前先 `consume_grant`（`colearning.rs:1082`），`context_grant::consume` 要求知识当前 active/accepted（`context_grant.rs:155-171`）；deprecated 知识没有“当前有效授权”，任何夹具都无法满足旧的 200 断言。旧行为“replay 免当前授权”已被 R19c 明确取消（`colearning.rs:112-113`）；历史证据仍可经 GET 读回。
   - 未改 `run_retest` 产品代码；未放宽原题/显式模型/lineage 断言。

除以上 2 个用例外，其余 7 个用例的断言文本未改；未 skip/ignore 任何用例，未删除测试。

## 6. 运行与真实读数

环境：`ARCHEAXIS_PYTHON=D:\All projects\OS External Configuration\ArcheAxis-Knowledge-OS-ci-venv\Scripts\python.exe`（该 venv 有 PyYAML；PATH 里的 `python` 无 PyYAML，`dev.py` 直接用会 exit 1，所以用 CI venv 的 python 启动 `dev.py`，`ARCHEAXIS_PYTHON` 同时指向它）。
命令（均在主检出）：

```
python -B scripts/runtime/dev.py --run-id dsh-retest-a4 --task B04-retest-contract -- cmd /c scripts\ci\cargo_test.bat test --release --offline --locked -p archeaxis-api --test contract_machine_retest -- --nocapture
```

| 项 | 实际读数 |
| --- | --- |
| 首次夹具修复（2 个期望未改）`dsh-retest-a2` | 7 passed / 2 failed；`dev.py` exit 3；`receipt_status=INVALIDATED`（测试期间源补丁哈希变化：`ba80e7…` → `842acf…`，并发改动所致） |
| 更新 2 个期望后 `dsh-retest-a3` | 9 passed / 0 failed；`dev.py` exit 3；`child_exit_code=0`；`INVALIDATED`（源补丁 `358410…` → `032727…`） |
| rustfmt 后最终 `dsh-retest-a4` | 9 passed / 0 failed；`dev.py` exit 3；`child_exit_code=0`；`status=INVALIDATED`（`source_patch_sha256` `8801a1…` → `04cd1c…`，其他队友并发改文件） |
| `dsh-retest-a4` 日志 | `.project-local/runs/be268a2d33/dsh-retest-a4/logs/execution.log`（2490 bytes，sha256 `9810127f1420456377b466dc3f9223621a375ac4f18eeb3ac744c7067d828dae`）；副本 `evidence/b04-retest-dsh-retest-a4.log`、`evidence/b04-retest-dsh-retest-a4-execution.json` |
| 格式 | `rustfmt --edition 2024 --check crates/archeaxis-api/tests/contract_machine_retest.rs` → exit 0 |

`dsh-retest-a4` 的 9 个结果（按日志）：9 `ok`、0 failed、0 ignored：

1. `a_retest_must_name_what_it_retests` ... ok
2. `a_retest_needs_a_question` ... ok
3. `retesting_a_task_that_does_not_exist_is_a_not_found_before_any_model_call` ... ok
4. `an_unauthorized_retest_does_not_disclose_unknown_knowledge` ... ok
5. `a_disabled_capability_refuses_before_the_model_runs` ... ok
6. `a_recorded_retest_links_to_the_task_it_retests` ... ok
7. `different_question_and_unrelated_knowledge_are_rejected_before_inference` ... ok
8. `concurrent_retests_and_restart_replay_one_persisted_answer` ... ok
9. `a_reviewed_successor_remains_comparable_to_the_original` ... ok

**INVALIDATED 说明**：`dev.py` 以源补丁前后哈希不一致判 `INVALIDATED`（exit 3）是并发队友改 `capabilities.rs`、`runtime/mod.rs`、`contract_review_cost.rs`、`benchmark*`、`mobile/*`、docs 等所致（`artifacts/execution.json` 记录前后哈希不同）；测试子进程 `child_exit_code=0` 且日志 9/9 passed。属“并发编辑导致的失效读数，非测试失败”；最终整合树需由 lead 重跑一次生成有效回执。

## 7. 剩余风险与未验项

- **HTTP contract R11 文档滞后**：`docs/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md:233` 仍写 `POST /api/v1/machine/retests` 的 Body 无 `context_grant`、unknown/unqualified knowledge 为 404、identical requests replay；与 R19c 实现（必须显式当前 grant；无 grant 先 403；deprecated 后 replay 403）不一致。lead 已表示另行处理，不在本次改动内。
- **R11 中 “unknown/unqualified → 404” 在当前顺序下几乎不可达**：只有 `check_research_claim` 失败而 status 仍 accepted 等边角状态才可能到 404；对未知 id 只能 403 非披露（无合法 grant 可指向不存在的知识）。依赖 404 的旧客户端/旧测试需按 R19c 合同更新。
- **deprecated/superseded 后 replay 行为变化**：旧测试假设“缓存 replay 免当前授权”，R19c 已取消；客户端若需读历史应走 `GET /api/v1/machine/tasks/{id}`（只读），不能依赖 POST 重放。若产品希望保留旧行为则需另立任务改 `run_retest` 校验顺序（会重新引入免授权 replay / 404 泄露问题，本次未做）。
- 本次只运行 `contract_machine_retest`（9/9）；未全量运行 `archeaxis-api` 其他测试文件（其他队友/lead 覆盖）。`dsh-retest-a4` 的 `INVALIDATED` 需在最终树重跑成有效证据。
- 未做真实模型调用（合成 worker，仅合同证据）；未涉及手机/DOT 视觉。
