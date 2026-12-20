# 固定资料联调合同

供 Dot 接线。先按本文声明增量，运行证据与未验项查唯一执行记录。旧接口与旧对象 ID 保留。所有路径以 /api/v1 为前缀，写操作只接受 human，不能用打开或定位代替人工确认。

| 用途 | HTTP 与桥操作 | 输入 |
|---|---|---|
| 续点 | GET /reading-place，reading_place_read | {} |
| 显式保存 | PUT /reading-place，reading_place_write | {"body":{"workspace_id":"w","restore_epoch":"e","expected_revision":0,"place":{"kind":"source","source_id":"s","source_revision":"sha","anchor_id":"a"}}} |
| 查询疑点 | POST /material-reviews/read，material_review_read | {"body":{"document_id":"d","version":1,"issue_id":"i"}} |
| 登记或人工处理 | POST /material-reviews/record，material_review_record | 见下文 |

桥用 body 包裹，HTTP 只发内部对象。续点文档形态为 {"kind":"document","document_id":"d","version":1,"content_sha256":"sha","block_id":"b"}。原件锚或文档块为空时只打开固定版。没有旧版续点时不自动搬客户端偏好。

校对首次登记示意，sha 用实际 64 位十六进制值，issue_id 为稳定疑点 ID，subject 和 unit 取自待校对摘录。

```json
{"workspace_id":"w","restore_epoch":"e","expected_revision":0,"document_id":"d","version":1,"content_sha256":"sha","issue_id":"i","subject":"泵压","unit":"kPa","target":{"source_id":"s","source_revision":"sha","anchor_id":"a","quote":"泵压 10 kPa","origin":"plant.example"},"evidence":[],"action":"pending"}
```

人工核对和决定分开。待复核允许零份证据。每项证据与 target 同形，正文定位取服务器回读；origin 为人工辨认的原始出版方域名，转载须沿用原始出版方。只能声明可核范围，不作网络事实保真承诺。

## 接线约定

路由定义在 `crates/archeaxis-api/src/{lib.rs,runtime/mod.rs}`，下文 API 文件均相对该 src。桥入口为 `src-tauri/src/core_bridge.rs` 的 Operation 与 execute。四个新操作走原有命令，`payload` 为上表输入，原生回包形如 `{"status":200,"body":{"status":"resumable"}}`。前端类型入口 `frontend/src/api/core.ts` 由 Dot 接，若旧桥不识别操作，保留原有浏览功能并显示未接入。不要写第二份业务状态。

示例保留原生字段名，长 ID 和 SHA 用短符号占位，响应只列消费字段。实际调用从上一次读取原样带入完整 ID、版本和摘要。三种 revision 分别属于续点、单个疑点和模型设置，禁止互换。恢复后先重新查询。409 重新读回并提示冲突，422 保留输入，超时或结果未知按原标识查状态，禁止自动重发。完整请求与回执、测试层级、源码指纹及未覆盖项见[唯一执行记录](../../../docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#aaos-core-link-1219)。

## A　工作台与单篇阅读

| 接口与类型 | 输入及响应摘录 | 消费规则 |
|---|---|---|
| 新增 `reading_place.rs` 的 Place、Write、Saved | GET → `{"revision":0,"status":"no_place","place":null,"saved_at":null,"locator":null}` | 空库为 empty。仅在用户点保存时 PUT，成功后 GET 比对，不依赖列表排序。 |
| 固定文档或原件 | PUT 见上表 → `{"revision":2,"status":"resumable","locator":{"type":"paragraph","paragraph":2,"block_id":"b"}}` | 回包还含 workspace_id、restore_epoch、place 与 saved_at。旧记录不存在时不推断。fixed_only 只打开原版，source_unavailable、version_unavailable、locator_invalid 不跳转到最新版。 |
| 沿用 `GET /documents/{id}/versions/{version}`、`GET /sources/{id}/anchors/{anchor}/resolve` | `{"status":"CURRENT"}` | 只表示引用定位，不能替代校对。读回无续点副作用。 |

Markdown text 是原始 UTF-8 字节半开区间。time 使用 cue_index、start_ms、end_ms。format_location 的 odf_table_cell 路径 `Beta/r14c3` 为 Beta 表 C14。pdf_line 使用物理页、全局行、字符区间和结构摘要，禁止推断印刷页码。计算结果保留 job_id、attempt 及各自校验字段，以回包为准。原件续点检查最多读取 64 MiB，原始文本定位最多 4 MiB。超出当前读取范围不要宣称原件丢失。

## B　资料库的检索与校对

| 接口与类型 | 输入及响应摘录 | 消费规则 |
|---|---|---|
| 沿用 POST /imports、GET /jobs/{id}、GET /sources/{id}/original | `{"name":"pump.md","content_base64":"..." }` → 202 `{"source_id":"s","sha256":"sha","duplicate":false}` | 接收、解析状态、可读原件、搜索命中独立。未冻结的链接不能充当固定证据。沿用 /search 和 runtime/public_research.rs，不将离线数据标成联网结果。 |
| 新增 `material_reviews.rs` 的 Key、Decision、Pin | read → `{"status":"unreviewed","revision":0,"record":null,"locations":[],"human_checked":false,"confirmed_for_course":false}` | 以 document_id、version、issue_id 读，首次保存带作用域和 expected_revision=0。每次 record 后 read 同一键。 |
| 同一疑点的人工决定 | record 见上文 → `{"status":"confirmed","revision":3,"human_checked":true,"confirmed_for_course":true}` | 顶栏用 record.decision，摘录与右栏按 locations 中同一 source_id、source_revision、anchor_id 的 quote、position 渲染。禁止拼入最近选择。 |

pending 可无证据。checked 要已有登记和至少一份证据。confirmed 或 revised 要求紧邻的 checked、完全相同的至少两份合格证据。revised 必须带 note，只追加决定，不自动建新版、替换原件或解锁建课。重新提交 pending 可退回待复核。恢复后 needs_review / restore_epoch_changed 不继承确认。仅当前决定可通过此读口取得。

当前独立性检查基于人工标注的出版域、固定摘要、归一摘录、原文锚、主题与单位。证据快照须为不超过 4 MiB 的 UTF-8，并含以空白分隔的 `https://原始域名/` 开头的地址。域名合并是保守规则。不同域转载、语义等价、真假或双方意见一致性仍要人工判断。unit 为空表示不检查单位。示例拒绝为 422 `{"error":"unrelated_evidence"}` 或 `{"error":"duplicate_origin_or_excerpt"}`。

## C　学习库

| 接口与类型 | 输入及响应摘录 | 消费规则 |
|---|---|---|
| `runtime/courses.rs` 的 ConfirmedReview，增量字段 | POST /courses/openmaic/{outlines/generate、outlines/generate-interactive、scenes/generate} 原请求加 `{"source":{"document_id":"d","version":1,"content_sha256":"sha"},"confirmed_review":{"issue_id":"pressure","revision":3}}` | 明示使用已确认资料时必须带此字段。失效 409 `{"code":"MATERIAL_REVIEW_REQUIRED","stage":"material_selection","worker_invoked":false,"retryable":false}`。省略保持旧流程，不能据此显示已确认。此检查仅针对入场时的单一疑点。 |
| 现有离线 POST /courses/openmaic/scenes | `{"create_request_id":"r","request":{"schema":"archeaxis.openmaic-scene-build/v1","source":{"document_id":"d","version":1,"content_sha256":"sha"},"stage_id":"stage_pump","scene_id":"scene_pump"}}` 为字段摘录，另须原有 outline、content、actions、request_id、attempt。返回 `{"worker_invoked":true,"document":{"document_id":"course","version":1},"human_review_required":true}` | 固定候选文档独立 GET。worker_document.source 是资料，activity.material 是保存的课件。保留 client_declared_unverified 证据等级。大纲、场景、整课分别显示。 |
| `provider_learning.rs` 与 Domain 同名文件，沿用 POST /learning/provider-activities | `{"activity_id":"openmaic_…","material":{"document_id":"course","version":1,"content_sha256":"sha"},"provider":{"id":"openmaic","version":"1.3.0"},"question":{"question_id":"q_…","question_version":"hash"},"grant":null}` | 由 importedCourseAttempts.ts 的 courseActivity 计算。首次创建也核对 64 位摘要形式的活动 ID，短旧 ID 维持兼容。证明绑定一致性，不替客户端判题。 |
| 同路径 /{id}/attempts 和 /{id}/attempts/{turn}/submit | POST `{"attempt_id":"pump0"}` 再提交 `{"client_event_id":"e","answer":"{\"schema\":\"archeaxis.openmaic-response/v1\",\"question_type\":\"single\",\"values\":[\"12\"]}","provider_correct":null,"self_report":false,"rating":null}` | GET /learning/provider-activities/{id} → `{"activity":{"material":{"version":1}},"attempts":[{"attempt_id":"pump0","state":"submitted","origin_restore_epoch":"initial"}]}`。同事件重放 200，重做换 attempt 与 event。provider_correct=null 不显示为已评分。 |

## D　研究库

| 接口与类型 | 输入及响应摘录 | 消费规则 |
|---|---|---|
| POST /documents，GET /documents/{id}/versions/{version}，Domain research::Research | editor_json.attrs.archeaxis_research 采用 `{"schema":"archeaxis.research/v1","question":"What pressure was recorded?","hypotheses":[],"methods":[],"experiments":[],"counterevidence":[],"unresolved":[],"conclusions":[],"materials":[]}` → `{"document_id":"topic","version":1,"content_sha256":"sha"}` | 新专题从空集合开始。materials[].reference 如 `{"kind":"source","source_id":"s","sha256":"sha"}`。专题、材料和插件结果按各自 ID 取。 |
| GET /sources/{sid}/jobs/{job}/transform | → `{"transform_id":3}` | 由已成功任务查转换 ID，不能从 job 状态推断。停用能力后保留旧产物。没有独立的全插件跨专题投影。 |
| POST /knowledge-items/from-research-transform，Domain knowledge::KnowledgeResearchOrigin | `{"knowledge_type":"FACTUAL_CLAIM","body":"The record reports 10 kPa.","source_id":"s","job_id":"j","transform_id":3,"selection_start_utf16":0,"selection_end_utf16":21,"quote":"Pump pressure 10 kPa.","research_origin":{"document_id":"topic","version":1,"content_sha256":"sha","conclusion_id":"claim"}}` → 201 `{"knowledge_id":"k","status":"candidate","requires_human_review":true}` | 缺主张、空主张、题目复述、错专题或摘要拒绝 400。结构检查不证明主张真实。 |

## E　AI 库

| 接口与类型 | 输入及响应摘录 | 消费规则 |
|---|---|---|
| POST /knowledge-items/{id}/review-decisions、GET /knowledge-items/{id}/v3 | `{"action":"accepted","reviewer":"human","note":"已核对"}`，GET → `{"knowledge_id":"k","status":"accepted","source_id":"s","anchor_id":"a"}` | 先展示来源与固定证据。modified 携 new_body 生成另一 knowledge_id，重新确认与授权。 |
| POST /documents 创建授权。PUT /documents/{id}/draft 撤回 | editor_json.attrs.archeaxis_context_grant 为 `{"schema":"archeaxis.context-grant/v1","purpose":"exercise","consumer":"local-machine","operations":["answer","retest"],"knowledge_id":"k","provenance":[],"authorization_basis":"explicit","expires_at":null,"state":"granted"}` | 撤回用 expected_version 与同一授权内容，state 改为 revoked。409 后 GET 同一文档仍 granted 才显示“撤回未保存，原授权仍有效”。未知结果先读回。 |
| `runtime/colearning.rs` POST /machine/answers 与 /machine/retests | `{"knowledge_id":"k","question":"压力？","client_request_id":"r","context_grant":{"document_id":"g","version":1,"content_sha256":"sha","purpose":"exercise"}}`，另带冻结的 model_configuration 和预算 → `{"answer_id":"a","context_authorization":{"document_id":"g","version":1}}` | 行为收紧，含历史缓存的 POST 需要当前授权，缺少或撤回返回 403。GET /machine/tasks/{id} 的 conditions 是历史 JSON 字符串，不代表现行权限。 |
| POST /machine/corrections | `{"answer_id":"a","knowledge_id":"k","question":"压力？","machine_answer":"12 kPa.","corrected_answer":"10 kPa.","error_note":"原件为 10"}` → `{"corrects_knowledge_id":"k","failed_task_id":"f"}` | 保留原回答 ID，复测提交 retest_of=f、新知识 ID、新授权和该任务的模型快照。独立返回 retest_task_id。 |

## F　设置和诊断

| 设置 | 已有入口及消费约束 |
|---|---|
| 通用与外观 | 仍由原偏好与工作区负责，本次未加外观字段。 |
| 模型与匹配 | GET /model-configuration，PUT 带 expected_revision 与 configuration，POST /model-configuration/resolve 输入 `{"purpose":"answer","lane":"deep"}`。未绑定 422 `{"error":"MODEL_PURPOSE_UNBOUND"}`。不得自动选模型。配置、库存、推理和材料外发分别展示。 |
| 资料处理与连接 | 沿用已有 worker 和 public_research。未加自动重跑和隐式联网。 |
| 扩展与插件 | PUT /capabilities/text.extract/enabled 输入 `{"enabled":false}`，GET /capabilities/text.extract → `{"capability":{"enabled":false}}`。422 后复读实际值，不删除历史。 |
| 数据与备份 | POST /workspace/backups 输入 `{}` → 201 `{"backup_id":"b","sha256":"sha"}`。POST **/api/v2/workspace/restore/preview** 输入 `{"backup_id":"b","expected_sha256":"sha"}` → `{"verified":true,"compatible":true,"source_count":9}`。摘要不符 409。真正恢复使用独立维护进程和新目录。 |
| 隐私与权限 | 单条授权仍在 AI 库。凭据只用现有引用。云端只保留原有逐次确认的材料问答范围。 |
| 系统与诊断 | 只传任务标识与受控字段，例如 503 `{"reason_code":"WORKER_FAILED","execution_state":"UNVERIFIED","answer_published":false}`。未知结果不自动补发，不复制路径、密钥、正文或原始异常。 |

## 固定生成课正文

单来源原生课程的明确保存用 `course_lesson_snapshot_save` 对应 `POST /api/v1/courses/{course_id}/lesson-snapshot`。独立读回用 `course_lesson_snapshot_read` 对应同路径追加 `/read` 的 POST。桥入参为 `{course_id,body}`。HTTP 正文只传 `workspace_id`、`restore_epoch`、`artifact_id`、`knowledge_id`、`source_id`、`source_revision`，不接受客户端指定课时正文。两者均限人类身份，读取时复核原件、固定绑定及已存快照摘要。旧版不能重新渲染来补正文。

`saved` 按 `snapshot_sha256` 读回保存时的内容。历史缺失正文为 `summary_only`，不能把新课当作旧课。读取不创建学习事件，不调用 Worker。身份无权 403，课程不存在 404，绑定或快照冲突 409。答卷仍走原学习历史，按课程与制品组成的 item_key、评估、知识与问题版本匹配。
