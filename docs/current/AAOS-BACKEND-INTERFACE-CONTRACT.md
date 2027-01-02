# AAOS 后端接口合同（171 个规范 Core 操作 + 1 个桥附加项 + 26 个未来预留槽）

本文件由 `src-tauri/src/core_bridge.rs`（逐操作符号求值 `route` 分支，含 `providers.rs`）、`packages/contracts/v1/core-command.schema.json`、`crates/` Axum 路由与 `frontend/src/api/core.ts` 派生。前端不得凭同组其他命令猜测 method/path。以下每行 method/path 均已在 Rust 路由核验。

## 1. 调用与信封

- 前端代码入口：`import { coreCommand } from "./api/core"` → `coreCommand<T>(operation, payload = {})`。该导出函数内部调用同模块未导出的 `executeCoreCommand`，再执行 `window.__TAURI__.core.invoke("core_command", { request: { operation, payload } })`。
- 前端响应断言覆盖：171 个规范操作中 **99** 个在 `core.ts` 有 DTO/专用回读断言；其余 **72** 个由 `core.ts` 直返 `response.body`（无前端 DTO 断言），A 消费这些命令时必须按 Core schema/类型自行防御式读取（清单见接线交付 JSON `canonical_operations_without_frontend_response_assertion`）。
- `payload` 必须是 JSON object（否则桥拒绝 `CORE_COMMAND_PAYLOAD_OBJECT_REQUIRED`）。顶层放路径/查询参数；当桥要求 `body()` 时须携带唯一或要求的 `"body"` 对象键。部分命令严格要求 `payload` 只有 `{"body": ...}` 一个键（下表「仅 body」列标 `是`），多放顶层字段会在桥层被 `CORE_*_PAYLOAD_INVALID` 拒绝。
- 对象身份：原件以 `(source_id, source_revision)` 与逐字节 SHA-256 固定；派生对象以 `(document_id, version, content_sha256)` 固定；锚点保存页/段/字幕时间/单元格坐标；「我的资源」以 `PersonalResourcePin{kind,id,revision}`（`revision = "<version>:<content_sha256>"`）与 `workspace_id + restore_epoch` 绑定。
- 错误与拒绝：`core_command` Tauri 层字符串拒绝（如 `CORE_COMMAND_BODY_REQUIRED`、`CORE_*_PAYLOAD_INVALID`、`CORE_COMMAND_BODY_TOO_LARGE`）被 `core.ts` 捕获并映射为 `ApiError(502, ..., "unavailable")`（除模型预览与公开检索前缀特例映射 422 `"incompatible"`）；Core HTTP 非 2xx 返回 `Reply{status, body}`，一般映射 `401/403 → code="unauthorized"`、其余 `"unavailable"`，409 提示版本冲突，`job_execute` 409 满足 `jobAdmissionRefusal` 时附带 `jobAdmission` 回执。详见接线说明第 5 节。
- 预算：下表「超时s / 请求B / 响应B」来自 `core_bridge.rs` 的 `transport_timeout`、`request_byte_limit`、`response_byte_limit`（作用在内部 JSON body 序列化字节上）。

## 2. 171 个规范可用操作（逐一 method + path 核验）

| 操作 | 方法 | 路径模板 | 顶层 payload 键（粗体=必填 body） | 仅 body | 响应校验 / DTO | 超时s | 请求B | 响应B |
| --- | --- | --- | --- | --- | --- | ---: | ---: | ---: |
| `ai_asset_packet` | POST | `/api/v1/ai/context-packets` | **`body`** | 否 | 专用断言 `assertAiAssetDto("AssetPacketResponse")` | 30 | 8388608 | 25165824 |
| `ai_assets_list` | GET | `/api/v1/ai/assets` | `cursor` | 否 | 专用断言 `assertAiAssetDto("AiAssetsPage")` | 30 | 8388608 | 25165824 |
| `anchor_create` | POST | `/api/v1/sources/{source_id}/anchors` | **`body`**、`source_id` | 否 | `AnchorDto`（assertCoreDto） | 30 | 8388608 | 25165824 |
| `anchor_resolve` | GET | `/api/v1/sources/{source_id}/anchors/{anchor_id}/resolve` | `anchor_id`、`source_id` | 否 | `AnchorResolutionDto`（assertCoreDto） | 30 | 8388608 | 25165824 |
| `anchors_list` | GET | `/api/v1/sources/{source_id}/anchors` | `source_id` | 否 | `AnchorsListDto`（assertCoreDto） | 30 | 8388608 | 25165824 |
| `assessment_create` | POST | `/api/v1/learning/items/{item_key}/assessment` | **`body`**、`item_key` | 否 | 无前端 DTO 断言（直返 response.body，A 需按 Core schema 校验） | 30 | 8388608 | 25165824 |
| `assessment_get` | GET | `/api/v1/learning/items/{item_key}/assessment` | `item_key` | 否 | 无前端 DTO 断言（直返 response.body，A 需按 Core schema 校验） | 30 | 8388608 | 25165824 |
| `benchmark_case_create` | POST | `/api/v1/machine/benchmark-cases` | **`body`** | 否 | 无前端 DTO 断言（直返 response.body，A 需按 Core schema 校验） | 30 | 8388608 | 25165824 |
| `benchmark_case_get` | GET | `/api/v1/machine/benchmark-cases/{case_id}` | `case_id` | 否 | 无前端 DTO 断言（直返 response.body，A 需按 Core schema 校验） | 30 | 8388608 | 25165824 |
| `benchmark_cases_list` | GET | `/api/v1/machine/benchmark-cases` | `cursor` | 否 | 无前端 DTO 断言（直返 response.body，A 需按 Core schema 校验） | 30 | 8388608 | 25165824 |
| `benchmark_trial_get` | GET | `/api/v1/machine/benchmark-trials/{trial_id}` | `trial_id` | 否 | 无前端 DTO 断言（直返 response.body，A 需按 Core schema 校验） | 30 | 8388608 | 25165824 |
| `benchmark_trial_plan` | POST | `/api/v1/machine/benchmark-trials` | **`body`** | 否 | 无前端 DTO 断言（直返 response.body，A 需按 Core schema 校验） | 30 | 8388608 | 25165824 |
| `benchmark_trials_list` | GET | `/api/v1/machine/benchmark-trials` | `case_id`、`cursor` | 否 | 无前端 DTO 断言（直返 response.body，A 需按 Core schema 校验） | 30 | 8388608 | 25165824 |
| `capabilities_list` | GET | `/api/v1/capabilities` | `{}`（空对象） | 否 | 无前端 DTO 断言（直返 response.body，A 需按 Core schema 校验） | 30 | 8388608 | 25165824 |
| `capability_set_enabled` | PUT | `/api/v1/capabilities/{capability}/enabled` | **`body`**、`capability`、`enabled` | 否 | 无前端 DTO 断言（直返 response.body，A 需按 Core schema 校验） | 30 | 8388608 | 25165824 |
| `capability_template_change` | PUT | `/api/v1/capabilities/template.T3/definition` | `action`、**`body`**、`expected_epoch`、`sha256`、`version` | 否 | 无前端 DTO 断言（直返 response.body，A 需按 Core schema 校验） | 30 | 8388608 | 25165824 |
| `capability_template_read` | GET | `/api/v1/capabilities/template.T3` | `{}`（空对象） | 否 | 无前端 DTO 断言（直返 response.body，A 需按 Core schema 校验） | 30 | 8388608 | 25165824 |
| `character_memory_apply` | POST | `/api/v1/character-memory` | **`body`** | 否 | `CharacterMemoryReceipt`（assertCoreDto） | 30 | 8388608 | 25165824 |
| `character_memory_context` | GET | `/api/v1/character-memory/context` | `{}`（空对象） | 否 | `CharacterContext`（assertCoreDto） | 30 | 8388608 | 25165824 |
| `character_memory_export` | GET | `/api/v1/character-memory/export` | `{}`（空对象） | 否 | `CharacterMemoryExport`（assertCoreDto） | 30 | 8388608 | 25165824 |
| `character_memory_get` | GET | `/api/v1/character-memory` | `{}`（空对象） | 否 | `CharacterProfile`（assertCoreDto） | 30 | 8388608 | 25165824 |
| `collection_query` | GET | `/api/v1/documents/{document_id}/collection` | `document_id`、`version`、`view_id` | 否 | 专用断言 `assertCollectionDto("CollectionQueryDto")` | 30 | 8388608 | 25165824 |
| `configuration_plans_read` | GET | `/api/v1/configuration-plans` | `{}`（空对象） | 否 | `ConfigurationPlanCatalog`（assertCoreDto） | 30 | 8388608 | 25165824 |
| `conversation_cancel` | POST | `/api/v1/conversation/cancel` | **`body`** | 否 | 无前端 DTO 断言（直返 response.body，A 需按 Core schema 校验） | 30 | 8388608 | 25165824 |
| `conversation_history` | POST | `/api/v1/conversation/history` | **`body`** | 否 | 无前端 DTO 断言（直返 response.body，A 需按 Core schema 校验） | 30 | 8388608 | 25165824 |
| `conversation_request` | POST | `/api/v1/conversation/requests` | **`body`** | 否 | 无前端 DTO 断言（直返 response.body，A 需按 Core schema 校验） | 135 | 8388608 | 25165824 |
| `conversation_session_create` | POST | `/api/v1/conversation/sessions` | **`body`** | 否 | 无前端 DTO 断言（直返 response.body，A 需按 Core schema 校验） | 30 | 8388608 | 25165824 |
| `conversation_status` | POST | `/api/v1/conversation/status` | **`body`** | 否 | 无前端 DTO 断言（直返 response.body，A 需按 Core schema 校验） | 30 | 8388608 | 25165824 |
| `course_from_knowledge` | POST | `/api/v1/courses/from-knowledge` | **`body`** | 否 | 无前端 DTO 断言（直返 response.body，A 需按 Core schema 校验） | 60 | 8388608 | 25165824 |
| `course_get` | GET | `/api/v1/courses/{course_id}` | `course_id` | 否 | 无前端 DTO 断言（直返 response.body，A 需按 Core schema 校验） | 30 | 8388608 | 25165824 |
| `course_lesson_snapshot_read` | POST | `/api/v1/courses/{course_id}/lesson-snapshot/read` | **`body`**、`course_id` | 否 | 无前端 DTO 断言（直返 response.body，A 需按 Core schema 校验） | 30 | 8388608 | 25165824 |
| `course_lesson_snapshot_save` | POST | `/api/v1/courses/{course_id}/lesson-snapshot` | **`body`**、`course_id` | 否 | 无前端 DTO 断言（直返 response.body，A 需按 Core schema 校验） | 60 | 8388608 | 25165824 |
| `course_list` | GET | `/api/v1/courses` | `cursor` | 否 | 无前端 DTO 断言（直返 response.body，A 需按 Core schema 校验） | 30 | 8388608 | 25165824 |
| `course_openmaic_interactive_outline_generate` | POST | `/api/v1/courses/openmaic/outlines/generate-interactive` | **`body`** | 是 | 无前端 DTO 断言（直返 response.body，A 需按 Core schema 校验） | 210 | 8388608 | 25165824 |
| `course_openmaic_outline_generate` | POST | `/api/v1/courses/openmaic/outlines/generate` | **`body`** | 是 | 无前端 DTO 断言（直返 response.body，A 需按 Core schema 校验） | 210 | 8388608 | 25165824 |
| `course_openmaic_package_projection` | POST | `/api/v1/courses/openmaic/package-projection` | **`body`** | 是 | 无前端 DTO 断言（直返 response.body，A 需按 Core schema 校验） | 30 | 8388608 | 25165824 |
| `course_openmaic_pptx_visual_import` | POST | `/api/v1/courses/openmaic/pptx-visual-import` | **`body`** | 是 | 无前端 DTO 断言（直返 response.body，A 需按 Core schema 校验） | 110 | 8388608 | 25165824 |
| `course_openmaic_scene_create` | POST | `/api/v1/courses/openmaic/scenes` | **`body`** | 是 | 无前端 DTO 断言（直返 response.body，A 需按 Core schema 校验） | 60 | 8388608 | 25165824 |
| `course_openmaic_scene_generate` | POST | `/api/v1/courses/openmaic/scenes/generate` | **`body`** | 是 | 无前端 DTO 断言（直返 response.body，A 需按 Core schema 校验） | 830 | 8388608 | 25165824 |
| `course_render` | POST | `/api/v1/courses/{course_id}/render` | **`body`**、`course_id` | 否 | 无前端 DTO 断言（直返 response.body，A 需按 Core schema 校验） | 60 | 8388608 | 25165824 |
| `document_check_execute` | POST | `/api/v1/documents/{document_id}/checks/execute` | **`body`**、`document_id` | 否 | `DocumentCheckDto`（assertCoreDto） | 160 | 8388608 | 25165824 |
| `document_check_record` | POST | `/api/v1/documents/{document_id}/checks` | **`body`**、`document_id` | 否 | `DocumentCheckDto`（assertCoreDto） | 30 | 8388608 | 25165824 |
| `document_checks` | GET | `/api/v1/documents/{document_id}/checks` | `document_id`、`offset`、`version` | 否 | `DocumentChecksDto`（assertCoreDto） | 30 | 8388608 | 25165824 |
| `document_create` | POST | `/api/v1/documents` | **`body`** | 否 | `DocumentDto`（assertCoreDto） | 30 | 8388608 | 25165824 |
| `document_draft` | PUT | `/api/v1/documents/{document_id}/draft` | **`body`**、`document_id` | 否 | `DocumentDto`（assertCoreDto） | 30 | 8388608 | 25165824 |
| `document_export` | GET | `/api/v1/documents/{document_id}/export` | `document_id`、`format` | 否 | `DocumentExportDto`（assertCoreDto） | 30 | 8388608 | 25165824 |
| `document_export_save` | GET | `/api/v1/documents/{document_id}/export` | `document_id`、`expected_content_sha256`、`expected_version`、`format` | 否 | 无前端 DTO 断言（直返 response.body，A 需按 Core schema 校验） | 30 | 8388608 | 41943040 |
| `document_get` | GET | `/api/v1/documents/{document_id}` | `document_id` | 否 | `DocumentDto`（assertCoreDto） | 30 | 8388608 | 25165824 |
| `document_graph` | GET | `/api/v1/documents/{document_id}/relations` | `cursor`、`document_id`、`provenance`、`version` | 否 | 专用断言 `payload.provenance===true 时 checkRelationProvenance(response.body)` | 30 | 8388608 | 25165824 |
| `document_package_export` | GET | `/api/v1/documents/{document_id}/package` | `document_id`、`version` | 否 | `DocumentPackageDto`（assertCoreDto） | 30 | 8388608 | 41943040 |
| `document_package_import` | POST | `/api/v1/document-packages/import` | **`body`** | 否 | `DocumentPackageImportDto`（assertCoreDto） | 30 | 42008576 | 25165824 |
| `document_restore` | POST | `/api/v1/documents/{document_id}/restore` | **`body`**、`document_id` | 否 | `DocumentDto`（assertCoreDto） | 30 | 8388608 | 25165824 |
| `document_version` | GET | `/api/v1/documents/{document_id}/versions/{version}` | `document_id`、`version` | 否 | `DocumentDto`（assertCoreDto） | 30 | 8388608 | 25165824 |
| `documents_list` | GET | `/api/v1/documents` | `cursor`、`include_research` | 否 | `DocumentsListDto`（assertCoreDto） | 30 | 8388608 | 25165824 |
| `ingest_batch_get` | GET | `/api/v1/ingest-batches/{batch_id}` | `after_ordinal`、`batch_id`、`limit` | 否 | `IngestBatchDto`（assertCoreDto） | 30 | 8388608 | 25165824 |
| `ingest_batch_register` | POST | `/api/v1/ingest-batches` | **`body`** | 否 | `IngestBatchDto`（assertCoreDto） | 30 | 8388608 | 25165824 |
| `ingest_batches_list` | GET | `/api/v1/ingest-batches` | `cursor`、`limit` | 否 | `IngestBatchesDto`（assertCoreDto） | 30 | 8388608 | 25165824 |
| `ingest_member_enqueue` | POST | `/api/v1/ingest-batches/{batch_id}/jobs` | `batch_id`、**`body`** | 否 | `IngestMemberJobDto`（assertCoreDto） | 30 | 8388608 | 25165824 |
| `ingest_member_import` | POST | `/api/v1/ingest-batches/{batch_id}/imports` | `batch_id`、**`body`** | 否 | `IngestMemberImportDto`（assertCoreDto） | 30 | 94371840 | 25165824 |
| `ingest_member_relations_apply` | POST | `/api/v1/ingest-batches/{batch_id}/members/{ordinal}/relations` | `batch_id`、**`body`**、`ordinal` | 否 | `IngestRelationsDto`（assertCoreDto） | 30 | 8388608 | 25165824 |
| `job_enqueue` | POST | `/api/v1/jobs` | **`body`** | 否 | 无前端 DTO 断言（直返 response.body，A 需按 Core schema 校验） | 30 | 8388608 | 25165824 |
| `job_execute` | POST | `/api/v1/jobs/{job_id}/executions` | **`body`**、`job_id` | 否 | 无前端 DTO 断言（直返 response.body，A 需按 Core schema 校验） | 320 | 8388608 | 25165824 |
| `job_execution_cancel` | POST | `/api/v1/jobs/{job_id}/executions/{request_id}/cancel` | `job_id`、`request_id` | 否 | `JobExecutionCancelDto`（assertCoreDto） | 30 | 8388608 | 25165824 |
| `job_execution_status` | GET | `/api/v1/jobs/{job_id}/execution-status` | `job_id` | 否 | `JobExecutionStatusDto`（assertCoreDto） | 30 | 8388608 | 25165824 |
| `job_output` | GET | `/api/v1/jobs/{job_id}/outputs/{kind}` | `job_id`、`kind` | 否 | 无前端 DTO 断言（直返 response.body，A 需按 Core schema 校验） | 30 | 8388608 | 25165824 |
| `job_quality` | GET | `/api/v1/jobs/{job_id}/quality` | `job_id` | 否 | 无前端 DTO 断言（直返 response.body，A 需按 Core schema 校验） | 30 | 8388608 | 25165824 |
| `jobs_get` | GET | `/api/v1/jobs/{job_id}` | `job_id` | 否 | 无前端 DTO 断言（直返 response.body，A 需按 Core schema 校验） | 30 | 8388608 | 25165824 |
| `knowledge_from_research_transform` | POST | `/api/v1/knowledge-items/from-research-transform` | **`body`** | 否 | 无前端 DTO 断言（直返 response.body，A 需按 Core schema 校验） | 30 | 8388608 | 25165824 |
| `knowledge_from_transform` | POST | `/api/v1/knowledge-items/from-transform` | **`body`** | 否 | 无前端 DTO 断言（直返 response.body，A 需按 Core schema 校验） | 30 | 8388608 | 25165824 |
| `knowledge_get` | GET | `/api/v1/knowledge-items/{id}/v3` | `id` | 否 | `KnowledgeDto`（assertCoreDto） | 30 | 8388608 | 25165824 |
| `knowledge_ledger_list` | GET | `/api/v1/knowledge-items` | `cursor`、`include_research` | 否 | `KnowledgeLedgerDto`（assertCoreDto） | 30 | 8388608 | 25165824 |
| `knowledge_qualification` | GET | `/api/v1/knowledge-items/{id}/qualification` | `id` | 否 | 无前端 DTO 断言（直返 response.body，A 需按 Core schema 校验） | 30 | 8388608 | 25165824 |
| `knowledge_review` | POST | `/api/v1/knowledge/{id}/review/versioned` | **`body`**、`id` | 否 | 无前端 DTO 断言（直返 response.body，A 需按 Core schema 校验） | 30 | 8388608 | 25165824 |
| `layout_read` | GET | `/api/v1/workspace/layout` | `device_id` | 否 | 专用断言 `assertLayoutDto("Snapshot", response.body)` | 30 | 8388608 | 25165824 |
| `layout_recover` | POST | `/api/v1/workspace/layout/recover` | **`body`** | 是 | 专用断言 `assertLayoutDto("Snapshot", response.body)` | 30 | 1100000 | 25165824 |
| `layout_write` | PUT | `/api/v1/workspace/layout` | **`body`** | 是 | 专用断言 `assertLayoutDto("Snapshot", response.body)` | 30 | 1100000 | 25165824 |
| `learning_deeptutor_practice_grade` | POST | `/api/v1/learning/deeptutor/practice-grade` | **`body`** | 是 | 无前端 DTO 断言（直返 response.body，A 需按 Core schema 校验） | 95 | 8388608 | 25165824 |
| `learning_deeptutor_practice_import` | POST | `/api/v1/learning/deeptutor/practice-import` | **`body`** | 是 | 无前端 DTO 断言（直返 response.body，A 需按 Core schema 校验） | 95 | 8388608 | 25165824 |
| `learning_deeptutor_question_accept` | POST | `/api/v1/learning/deeptutor/question-candidates/accept` | **`body`** | 是 | `DeepTutorQuestionAcceptReceiptDto`（assertCoreDto） | 30 | 8388608 | 25165824 |
| `learning_deeptutor_question_turn` | POST | `/api/v1/learning/deeptutor/question-turn` | **`body`** | 是 | `DeepTutorQuestionTurnReceiptDto`（assertCoreDto） | 300 | 8388608 | 25165824 |
| `learning_deeptutor_question_turn_cancel` | POST | `/api/v1/learning/deeptutor/question-turn/cancel` | **`body`** | 是 | `DeepTutorQuestionTurnCancelDto`（assertCoreDto） | 30 | 8388608 | 25165824 |
| `learning_deeptutor_question_turn_status` | POST | `/api/v1/learning/deeptutor/question-turn/status` | **`body`** | 是 | `DeepTutorQuestionTurnStatusDto`（assertCoreDto） | 30 | 8388608 | 25165824 |
| `learning_deeptutor_question_view` | POST | `/api/v1/learning/deeptutor/question-view` | **`body`** | 是 | 无前端 DTO 断言（直返 response.body，A 需按 Core schema 校验） | 30 | 8388608 | 25165824 |
| `learning_deeptutor_teaching_feedback` | POST | `/api/v1/learning/deeptutor/teaching-feedback` | **`body`** | 是 | `DeepTutorTeachingFeedbackReceiptDto`（assertCoreDto） | 95 | 8388608 | 25165824 |
| `learning_history` | GET | `/api/v1/learning/events/{item_key}` | `item_key` | 否 | 无前端 DTO 断言（直返 response.body，A 需按 Core schema 校验） | 30 | 8388608 | 25165824 |
| `learning_items` | GET | `/api/v1/learning/items` | `{}`（空对象） | 否 | `LearningItemsDto`（assertCoreDto） | 30 | 8388608 | 25165824 |
| `learning_provider_activity_create` | POST | `/api/v1/learning/provider-activities` | **`body`** | 否 | 无前端 DTO 断言（直返 response.body，A 需按 Core schema 校验） | 30 | 8388608 | 25165824 |
| `learning_provider_activity_get` | GET | `/api/v1/learning/provider-activities/{activity_id}` | `activity_id`、`after_attempt_id` | 否 | 无前端 DTO 断言（直返 response.body，A 需按 Core schema 校验） | 30 | 8388608 | 25165824 |
| `learning_provider_answer_draft_read` | GET | `/api/v1/learning/provider-activities/{activity_id}/attempts/{attempt_id}/answer-draft` | `activity_id`、`attempt_id` | 否 | 无前端 DTO 断言（直返 response.body，A 需按 Core schema 校验） | 30 | 8388608 | 25165824 |
| `learning_provider_answer_draft_write` | PUT | `/api/v1/learning/provider-activities/{activity_id}/attempts/{attempt_id}/answer-draft` | `activity_id`、`attempt_id`、**`body`** | 否 | 无前端 DTO 断言（直返 response.body，A 需按 Core schema 校验） | 30 | 24576 | 25165824 |
| `learning_provider_attempt_cancel` | POST | `/api/v1/learning/provider-activities/{activity_id}/attempts/{attempt_id}/cancel` | `activity_id`、`attempt_id`、**`body`** | 否 | 无前端 DTO 断言（直返 response.body，A 需按 Core schema 校验） | 30 | 8388608 | 25165824 |
| `learning_provider_attempt_start` | POST | `/api/v1/learning/provider-activities/{activity_id}/attempts` | `activity_id`、**`body`** | 否 | 无前端 DTO 断言（直返 response.body，A 需按 Core schema 校验） | 30 | 8388608 | 25165824 |
| `learning_provider_attempt_submit` | POST | `/api/v1/learning/provider-activities/{activity_id}/attempts/{attempt_id}/submit` | `activity_id`、`attempt_id`、**`body`** | 否 | 无前端 DTO 断言（直返 response.body，A 需按 Core schema 校验） | 30 | 8388608 | 25165824 |
| `learning_reference` | POST | `/api/v1/learning/items/{item_key}/references` | **`body`**、`item_key` | 否 | 无前端 DTO 断言（直返 response.body，A 需按 Core schema 校验） | 30 | 8388608 | 25165824 |
| `learning_review` | POST | `/api/v1/learning/reviews` | **`body`** | 否 | 无前端 DTO 断言（直返 response.body，A 需按 Core schema 校验） | 30 | 8388608 | 25165824 |
| `learning_state` | GET | `/api/v1/learning/items/{item_key}/state` | `item_key` | 否 | `LearningStateDto`（assertCoreDto） | 30 | 8388608 | 25165824 |
| `machine_answer` | POST | `/api/v1/machine/answers` | **`body`** | 否 | 无前端 DTO 断言（直返 response.body，A 需按 Core schema 校验） | 135 | 8388608 | 25165824 |
| `machine_answer_snapshot` | GET | `/api/v1/machine/answers/{task_id}/snapshot` | `task_id` | 否 | `MachineAnswerSnapshotDto`（assertCoreDto） | 30 | 8388608 | 25165824 |
| `machine_configuration` | GET | `/api/v1/machine/configuration` | `{}`（空对象） | 否 | `MachineConfigurationDto`（assertCoreDto） | 30 | 8388608 | 25165824 |
| `machine_contexts_list` | GET | `/api/v1/machine/contexts` | `cursor` | 否 | `MachineDocumentsPageDto`（assertCoreDto） | 30 | 8388608 | 25165824 |
| `machine_correction` | POST | `/api/v1/machine/corrections` | **`body`** | 否 | 无前端 DTO 断言（直返 response.body，A 需按 Core schema 校验） | 30 | 8388608 | 25165824 |
| `machine_evaluation_create` | POST | `/api/v1/machine/evaluations` | **`body`** | 否 | `DocumentDto`（assertCoreDto） | 30 | 8388608 | 25165824 |
| `machine_evaluations_list` | GET | `/api/v1/machine/evaluations` | `cursor` | 否 | `MachineDocumentsPageDto`（assertCoreDto） | 30 | 8388608 | 25165824 |
| `machine_inventory` | POST | `/api/v1/machine/inventory` | **`body`** | 否 | `MachineInventoryDto`（assertCoreDto） | 30 | 8388608 | 25165824 |
| `machine_retest` | POST | `/api/v1/machine/retests` | **`body`** | 否 | `MachineRetestDto`（assertCoreDto） | 135 | 8388608 | 25165824 |
| `machine_rubric_create` | POST | `/api/v1/machine/rubrics` | **`body`** | 否 | `DocumentDto`（assertCoreDto） | 30 | 8388608 | 25165824 |
| `machine_rubrics_list` | GET | `/api/v1/machine/rubrics` | `cursor` | 否 | `MachineDocumentsPageDto`（assertCoreDto） | 30 | 8388608 | 25165824 |
| `machine_task_get` | GET | `/api/v1/machine/tasks/{task_id}` | `task_id` | 否 | 无前端 DTO 断言（直返 response.body，A 需按 Core schema 校验） | 30 | 8388608 | 25165824 |
| `machine_tasks_list` | GET | `/api/v1/machine/tasks` | `cursor`、`limit` | 否 | `MachineTasksPageDto`（assertCoreDto） | 30 | 8388608 | 25165824 |
| `material_context_prepare` | POST | `/api/v1/material/context` | **`body`** | 否 | 无前端 DTO 断言（直返 response.body，A 需按 Core schema 校验） | 30 | 8388608 | 25165824 |
| `material_question` | POST | `/api/v1/material/questions` | **`body`** | 否 | 无前端 DTO 断言（直返 response.body，A 需按 Core schema 校验） | 135 | 8388608 | 25165824 |
| `material_question_cancel` | POST | `/api/v1/material/questions/cancel` | **`body`** | 否 | 无前端 DTO 断言（直返 response.body，A 需按 Core schema 校验） | 30 | 8388608 | 25165824 |
| `material_question_status` | POST | `/api/v1/material/questions/status` | **`body`** | 否 | 无前端 DTO 断言（直返 response.body，A 需按 Core schema 校验） | 30 | 8388608 | 25165824 |
| `material_question_submit` | POST | `/api/v1/material/questions/submissions` | **`body`** | 否 | 专用断言 `HTTP 202: assertMaterialQuestionDto("MaterialQuestionAdmissionDto")` | 30 | 8388608 | 25165824 |
| `material_review_read` | POST | `/api/v1/material-reviews/read` | **`body`** | 是 | 无前端 DTO 断言（直返 response.body，A 需按 Core schema 校验） | 30 | 8388608 | 25165824 |
| `material_review_record` | POST | `/api/v1/material-reviews/record` | **`body`** | 是 | 无前端 DTO 断言（直返 response.body，A 需按 Core schema 校验） | 30 | 8388608 | 25165824 |
| `mobile_materials` | POST | `/api/v1/mobile/materials` | **`body`** | 是 | `MobileMaterialResponse`（assertCoreDto） | 30 | 16781312 | 25165824 |
| `model_configuration_get` | GET | `/api/v1/model-configuration` | `{}`（空对象） | 否 | `ModelConfiguration`（assertCoreDto） | 30 | 8388608 | 25165824 |
| `model_configuration_probe` | POST | `/api/v1/model-configuration/probe` | **`body`** | 是 | 专用断言 `assertModelConfigurationDto("ModelProbeReceipt", response.body)` | 160 | 2048 | 8388608 |
| `model_configuration_probe_cancel` | POST | `/api/v1/model-configuration/probe/cancel` | **`body`** | 是 | 专用断言 `assertModelConfigurationDto("ModelProbeCancelReceipt", response.body)` | 30 | 2048 | 4096 |
| `model_configuration_put` | PUT | `/api/v1/model-configuration` | **`body`** | 否 | `ModelConfiguration`（assertCoreDto） | 30 | 8388608 | 25165824 |
| `model_configuration_resolve` | POST | `/api/v1/model-configuration/resolve` | **`body`** | 否 | `ResolvedModel`（assertCoreDto） | 30 | 8388608 | 25165824 |
| `model_provider_resolve` | POST | `/api/v1/model-providers/resolve` | **`body`** | 是 | 无前端 DTO 断言（直返 response.body，A 需按 Core schema 校验） | 30 | 16384 | 25165824 |
| `model_providers_list` | GET | `/api/v1/model-providers` | `{}`（空对象） | 否 | 无前端 DTO 断言（直返 response.body，A 需按 Core schema 校验） | 30 | 8388608 | 25165824 |
| `operation_failure_log_append` | POST | `/api/v1/workspace/operation-failures/append` | **`body`** | 是 | `FailureLogSnapshot`（assertCoreDto） | 30 | 8388608 | 25165824 |
| `operation_failure_log_clear` | POST | `/api/v1/workspace/operation-failures/clear` | **`body`** | 是 | `FailureLogSnapshot`（assertCoreDto） | 30 | 8388608 | 25165824 |
| `operation_failure_log_read` | POST | `/api/v1/workspace/operation-failures/read` | **`body`** | 是 | `FailureLogSnapshot`（assertCoreDto） | 30 | 8388608 | 25165824 |
| `operation_readiness` | POST | `/api/v1/operation-readiness` | **`body`** | 否 | 无前端 DTO 断言（直返 response.body，A 需按 Core schema 校验） | 30 | 8388608 | 25165824 |
| `personal_resources_organize` | POST | `/api/v1/personal-resources/organize` | **`body`** | 是 | `PersonalResourceReceipt`（assertCoreDto） | 30 | 65536 | 25165824 |
| `personal_resources_preview` | POST | `/api/v1/personal-resources/preview` | **`body`** | 是 | `PersonalResourceDetail`（assertCoreDto） | 30 | 65536 | 25165824 |
| `personal_resources_query` | POST | `/api/v1/personal-resources/query` | **`body`** | 是 | `PersonalResourcePage`（assertCoreDto） | 30 | 65536 | 25165824 |
| `project_handoff_preview` | POST | `/api/v1/project-handoff/preview` | **`body`** | 否 | 专用断言 `assertHandoffDto("Preview", response.body)` | 3 | 65536 | 65536 |
| `project_handoff_snapshot` | POST | `/api/v1/project-handoff/snapshot` | **`body`** | 否 | 专用断言 `assertHandoffDto("Snapshot", response.body)` | 3 | 65536 | 25165824 |
| `public_research_cancel` | POST | `/api/v1/research/public/cancel` | **`body`** | 否 | `PublicResearchCancelDto`（assertCoreDto） | 30 | 8388608 | 25165824 |
| `public_research_egress_grant` | POST | `/api/v1/research/public/egress-grants` | **`body`** | 是 | 无前端 DTO 断言（直返 response.body，A 需按 Core schema 校验） | 30 | 8192 | 25165824 |
| `public_research_egress_revoke` | POST | `/api/v1/research/public/egress-grants/revoke` | **`body`** | 是 | 无前端 DTO 断言（直返 response.body，A 需按 Core schema 校验） | 30 | 2048 | 25165824 |
| `public_research_list` | POST | `/api/v1/research/public/list` | **`body`** | 否 | `PublicResearchJournalDto`（assertCoreDto） | 30 | 8388608 | 25165824 |
| `public_research_materialize` | POST | `/api/v1/research/public/materialize` | **`body`** | 否 | `PublicResearchSelectionDto`（assertCoreDto） | 30 | 8388608 | 25165824 |
| `public_research_read` | POST | `/api/v1/research/public/read` | **`body`** | 否 | `PublicResearchReceiptDto`（assertCoreDto） | 30 | 8388608 | 25165824 |
| `public_research_search` | POST | `/api/v1/research/public/search` | **`body`** | 是 | `PublicResearchReceiptDto`（assertCoreDto） | 135 | 8388608 | 25165824 |
| `reading_place_read` | GET | `/api/v1/reading-place` | `{}`（空对象） 或 `source_id`、`source_revision` | 否 | 无前端 DTO 断言（直返 response.body，A 需按 Core schema 校验） | 30 | 8388608 | 25165824 |
| `reading_place_write` | PUT | `/api/v1/reading-place` | **`body`** | 是 | 无前端 DTO 断言（直返 response.body，A 需按 Core schema 校验） | 30 | 8388608 | 25165824 |
| `search` | GET | `/api/v1/search` | `active_only`、`q` | 否 | `SearchDto`（assertCoreDto） | 30 | 8388608 | 25165824 |
| `semantic_search` | POST | `/api/v1/search/semantic` | **`body`** | 否 | 专用断言 `checkSemanticReadback(response.body, payload.body)` | 135 | 8388608 | 25165824 |
| `source_get` | GET | `/api/v1/sources/{source_id}` | `source_id` | 否 | `SourceDto`（assertCoreDto） | 30 | 8388608 | 25165824 |
| `source_import` | POST | `/api/v1/imports` | **`body`** | 否 | 无前端 DTO 断言（直返 response.body，A 需按 Core schema 校验） | 30 | 94371840 | 25165824 |
| `source_job_format_qualification` | GET | `/api/v1/sources/{source_id}/jobs/{job_id}/format-qualification` | `job_id`、`source_id` | 否 | `FileFormatQualificationDto`（assertCoreDto） | 30 | 8388608 | 25165824 |
| `source_job_transform` | GET | `/api/v1/sources/{source_id}/jobs/{job_id}/transform` | `job_id`、`source_id` | 否 | 无前端 DTO 断言（直返 response.body，A 需按 Core schema 校验） | 30 | 8388608 | 25165824 |
| `source_jobs` | GET | `/api/v1/sources/{source_id}/jobs` | `source_id` | 否 | `SourceJobsDto`（assertCoreDto） | 30 | 8388608 | 25165824 |
| `source_members` | GET | `/api/v1/sources/{source_id}/members` | `source_id` | 否 | `SourceMembersDto`（assertCoreDto） | 30 | 8388608 | 25165824 |
| `source_original` | GET | `/api/v1/sources/{source_id}/original` | `source_id` | 否 | `OriginalDto`（assertCoreDto） | 30 | 8388608 | 94371840 |
| `source_pages` | GET | `/api/v1/sources/{source_id}/pages` | `source_id` | 否 | `SourcePagesDto`（assertCoreDto） | 30 | 8388608 | 25165824 |
| `sources_list` | GET | `/api/v1/sources` | `{}`（空对象） | 否 | `SourcesListDto`（assertCoreDto） | 30 | 8388608 | 25165824 |
| `system_version` | GET | `/api/v1/system/version` | `{}`（空对象） | 否 | 无前端 DTO 断言（直返 response.body，A 需按 Core schema 校验） | 30 | 8388608 | 25165824 |
| `teaching_create` | POST | `/api/v2/teaching/records` | **`body`** | 否 | `WriteReceipt`（assertCoreDto） | 30 | 8388608 | 25165824 |
| `teaching_export` | GET | `/api/v2/teaching/records/{record_id}/export` | `record_id` | 否 | `ExchangeBundle`（assertCoreDto） | 30 | 8388608 | 25165824 |
| `teaching_get` | GET | `/api/v2/teaching/records/{record_id}` | `record_id` | 否 | `RecordView`（assertCoreDto） | 30 | 8388608 | 25165824 |
| `teaching_import` | POST | `/api/v2/teaching/imports` | **`body`** | 否 | `ImportReceipt`（assertCoreDto） | 30 | 8388608 | 25165824 |
| `teaching_import_preview` | POST | `/api/v2/teaching/imports/preview` | **`body`** | 否 | `ImportPreview`（assertCoreDto） | 30 | 8388608 | 25165824 |
| `teaching_list` | GET | `/api/v2/teaching/records` | `cursor` | 否 | `RecordPage`（assertCoreDto） | 30 | 8388608 | 25165824 |
| `teaching_withdraw` | POST | `/api/v2/teaching/withdrawals` | **`body`** | 否 | `WithdrawalReceipt`（assertCoreDto） | 30 | 8388608 | 25165824 |
| `ui_state_cancel_machine` | POST | `/api/v1/workspace/ui-state/cancel-machine` | **`body`** | 是 | `MachineCancelDto`（assertCoreDto） | 30 | 1100000 | 25165824 |
| `ui_state_clear_job` | POST | `/api/v1/workspace/ui-state/clear-job` | **`body`** | 是 | 专用断言 `assertUiWorkingState("Read", response.body)` | 30 | 1100000 | 25165824 |
| `ui_state_clear_machine` | POST | `/api/v1/workspace/ui-state/clear-machine` | **`body`** | 是 | 专用断言 `assertUiWorkingState("Read", response.body)` | 30 | 1100000 | 25165824 |
| `ui_state_clear_saved` | POST | `/api/v1/workspace/ui-state/clear-saved` | **`body`** | 是 | 专用断言 `assertUiWorkingState("Read", response.body)` | 30 | 1100000 | 25165824 |
| `ui_state_machine_status` | POST | `/api/v1/workspace/ui-state/machine-status` | **`body`** | 是 | `MachineJournalStatusDto`（assertCoreDto） | 30 | 1100000 | 25165824 |
| `ui_state_read` | GET | `/api/v1/workspace/ui-state` | `{}`（空对象） | 否 | 专用断言 `assertUiWorkingState("Read", response.body)` | 30 | 8388608 | 25165824 |
| `ui_state_recover` | POST | `/api/v1/workspace/ui-state/recover` | **`body`** | 是 | 专用断言 `assertUiWorkingState("Read", response.body)` | 30 | 1100000 | 25165824 |
| `ui_state_write` | PUT | `/api/v1/workspace/ui-state` | **`body`** | 是 | 专用断言 `assertUiWorkingState("Read", response.body)` | 30 | 1100000 | 25165824 |
| `workspace_backup` | POST | `/api/v1/workspace/backups` | **`body`** | 否 | 无前端 DTO 断言（直返 response.body，A 需按 Core schema 校验） | 120 | 8388608 | 25165824 |
| `workspace_backups` | GET | `/api/v1/workspace/backups` | `{}`（空对象） | 否 | `BackupsListDto`（assertCoreDto） | 30 | 8388608 | 25165824 |

### 2.1 原生专用命令与桥附加项（与 `core_command` 区分）

Windows Host `main.rs` 的 Tauri `generate_handler!` 共注册 23 个命令（Mac Host 有独立注册与实现，不在此表认定）：`core_command`（承载上表 171 个 `CoreOperation`）以及 22 个原生专用命令。调用原生专用命令使用 `invoke(command_name, camelCaseArgs)`（Tauri 默认将 Rust `snake_case` 参数名转为 camelCase），其返回/错误不走 `coreCommand` 的 `Reply{status, body}` HTTP 信封。

`workspace_restore_preview` 特殊在：桥枚举与 `route()` 也含它（`POST /api/v2/workspace/restore/preview`），但它不在 `CoreOperation` schema 内，`core.ts` 的类型 `CoreOperation` 不含该值。前端应使用现有包装 `frontend/src/api/workspaceRestore.ts` 的专用 `invoke("workspace_restore_preview", { backupId, expectedSha256 })`。

| 原生专用命令（不含 core_command） | 调用方参数（Rust 命名，不含宿主注入项） | 源码文件 |
| --- | --- | --- |
| `application_close_request` | `无调用方参数` | `src-tauri/src/main.rs` |
| `application_close_response` | `request_id: String, dirty: bool` | `src-tauri/src/main.rs` |
| `backend_info` | `无调用方参数` | `src-tauri/src/main.rs` |
| `chatgpt_account` | `request: Request` | `src-tauri/src/siwc_auth.rs` |
| `enter_safe_mode` | `无调用方参数` | `src-tauri/src/main.rs` |
| `exit_application` | `无调用方参数` | `src-tauri/src/main.rs` |
| `model_credential_create` | `secret: String` | `src-tauri/src/main.rs` |
| `model_credential_remove` | `reference: String` | `src-tauri/src/main.rs` |
| `model_inventory_read` | `request: model_inventory::Request` | `src-tauri/src/main.rs` |
| `open_canvas_web_link` | `address: String` | `src-tauri/src/canvas_link.rs` |
| `open_openmaic_html_preview` | `html: String` | `src-tauri/src/openmaic_html_preview.rs` |
| `recovery_log_tail` | `无调用方参数` | `src-tauri/src/main.rs` |
| `recovery_status` | `无调用方参数` | `src-tauri/src/main.rs` |
| `restore_backup` | `name: String` | `src-tauri/src/main.rs` |
| `retry_backend` | `无调用方参数` | `src-tauri/src/main.rs` |
| `stop_xiaoqi_voice` | `id: String` | `src-tauri/src/xiaoqi_voice.rs` |
| `ui_host_command` | `request: ui_host_bridge::contract::Request` | `src-tauri/src/main.rs` |
| `wait_for_core_exit` | `无调用方参数` | `src-tauri/src/main.rs` |
| `workspace_restore_confirm` | `backup_id: String, expected_sha256: String` | `src-tauri/src/main.rs` |
| `workspace_restore_preview` | `backup_id: String, expected_sha256: String` | `src-tauri/src/main.rs` |
| `workspace_storage` | `view: StorageView` | `src-tauri/src/main.rs` |
| `xiaoqi_voice` | `id: String, text: String` | `src-tauri/src/xiaoqi_voice.rs` |

## 3. 26 个未来预留槽（不可调用）

F01–F26 全部 `PLANNED_NOT_INTEGRATED`（已含于 535 个权威 ID 内，不重复相加）：无自有 Core 操作、无可执行按钮、无已安装/启用/授权状态。注册、启用、授权、执行、验收五者分离；槽名、容器与拒错条件见[未来扩展槽合同](AAOS-FUTURE-EXTENSION-SLOTS.md)。

## 4. 边界与未夸大项

- 171 个规范操作 + 原生专用命令为接口级可用；535 个权威登记的 `leaf_runtime_qualified` 全为 `false`（0 叶级验收通过）。
- Windows 内测包已验证安装、重启、同版覆盖、卸载保留与重装读回。禁用拒绝、启用不自动执行和同一请求显式重试已验证。模型提炼、纠错与独立复测未在这段实装流程中执行。
- 27B 模型纠错真实通过率、真实外部软件互通全 PASS 不在本接口合同内宣称。
- Pillow 13.0.0 的 `pip-audit` 失败保留。仅限可信材料、隔离内测。公开发布安全门未通过。
