# AAOS 后端接口合同（169 个规范 Core 操作 + 1 个原生专用命令 + 26 个未来预留槽）

本文件由 `src-tauri/src/core_bridge.rs`、`packages/contracts/v1/core-command.schema.json`、`crates/archeaxis-api/` 路由与前端响应 DTO 映射派生；任务 A 以此为实现边界，接口变更须先通知合流负责人。

## 1. 调用与信封

- 唯一入口：原生桥 `executeCoreCommand(operation, payload)`；payload 为 `{body?, ...}` 对象，由 `src-tauri/src/core_bridge.rs` 校验后转为 HTTP `method + path + body` 发给 Rust Core。前端不得拼接 URL、不得直连凭据或直接写 SQLite/CAS。
- Schema：`packages/contracts/v1/core-command.schema.json` 与 `packages/contracts/v1/core-document.schema.json`；响应 DTO 使用 JSON Schema 断言（`frontend/src/api/generated/core-contract.ts`）。
- 对象身份：原件以 `(source_id, source_revision)` 与逐字节 SHA-256 固定；派生对象以 `(document_id, version, content_sha256)` 固定；引用锚点保存页/段/字幕时间/单元格坐标；「我的资源」以 `PersonalResourcePin{kind,id,revision}` 与 `workspace_id + restore_epoch` 绑定。
- 错误语义：Core 返回结构化错误码（如 `CORE_COMMAND_*`、`CORE_*_INVALID`、`CORE_*_REQUIRED`、`CORE_RELATION_PROVENANCE_INVALID`、`CORE_SEMANTIC_BINDING_INVALID`）；缺对象/权限不足/版本冲突/恢复代次不匹配分别按 Missing/Forbidden/Conflict/Stale 处理，不把拒绝渲染为成功，也不静默替换对象或版本。
- 权限：普通资料/知识/笔记保存不要求联网或人工事实审批；AI 采纳、上下文包、外发检索与真实模型调用需显式有效授权（版本绑定、可撤回、过期失败）；权限过滤在 `personal_resources_query` 的分页与计数之前完成。
- 幂等与任务状态：写操作携带对象/版本/预期修订（如 `expected_revision`）时冲突返回 Conflict；长任务通过 `job_enqueue`/`job_execute`/`job_execution_status`/`job_execution_cancel`/`job_output`与 `material_question_*`/`conversation_*`/`public_research_cancel` 管理，取消/重试保留原回执，不覆盖历史。
- 数据归属与迁移：Rust Core 为唯一写入者；备份/恢复通过 `workspace_backup(s)`/`project_handoff_*` 绑定`restore_epoch`，恢复后旧读位需重新绑定；不得 dual-write 旧库。
- 测试：`tests/contract/`、`crates/archeaxis-api/tests/`、`tests/workers/`；接口存在不等于叶级业务验收通过。

## 2. 169 个规范可用操作

| 操作 | 方法 | 路径 | 已声明响应 DTO | 状态 |
| --- | --- | --- | --- | --- |
| `ai_asset_packet` | POST | `/api/v1/ai/context-packets` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `ai_assets_list` | GET | `/api/v1/ai/assets` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `anchor_create` | POST | `/api/v1/sources/{}/anchors` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `anchor_resolve` | GET | `/api/v1/sources/{}/anchors/{}/resolve` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `anchors_list` | GET | `/api/v1/sources/{}/anchors` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `assessment_create` | POST | `/api/v1/learning/items/{}/assessment` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `assessment_get` | GET | `/api/v1/learning/items/{}/assessment` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `benchmark_case_create` | POST | `/api/v1/machine/benchmark-cases` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `benchmark_case_get` | GET | `/api/v1/machine/benchmark-cases/{}` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `benchmark_cases_list` | GET | `/api/v1/machine/benchmark-cases` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `benchmark_trial_get` | GET | `/api/v1/machine/benchmark-trials/{}` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `benchmark_trial_plan` | POST | `/api/v1/machine/benchmark-cases` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `benchmark_trials_list` | GET | `/api/v1/machine/benchmark-trials` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `capabilities_list` | GET | `/api/v1/capabilities` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `capability_set_enabled` | PUT | `/api/v1/capabilities/{capability}/enabled` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `capability_template_change` | PUT | `/api/v1/capabilities/template.T3/definition` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `capability_template_read` | GET | `/api/v1/capabilities/template.T3` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `character_memory_apply` | POST | `/api/v1/character-memory` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `character_memory_context` | GET | `/api/v1/character-memory/context` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `character_memory_export` | GET | `/api/v1/character-memory/export` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `character_memory_get` | GET | `/api/v1/character-memory/context` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `collection_query` | GET | `/api/v1/documents/{}/collection?{}` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `configuration_plans_read` | GET | `/api/v1/configuration-plans` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `conversation_cancel` | POST | `/api/v1/conversation/cancel` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `conversation_history` | POST | `/api/v1/conversation/history` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `conversation_request` | POST | `/api/v1/conversation/requests` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `conversation_session_create` | POST | `/api/v1/conversation/sessions` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `conversation_status` | POST | `/api/v1/conversation/status` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `course_from_knowledge` | POST | `/api/v1/courses/from-knowledge` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `course_get` | GET | `/api/v1/courses/{}` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `course_lesson_snapshot_read` | POST | `/api/v1/courses/{}/lesson-snapshot{}` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `course_lesson_snapshot_save` | POST | `/api/v1/courses/{}/lesson-snapshot{}` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `course_list` | GET | `/api/v1/courses{suffix}` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `course_openmaic_interactive_outline_generate` | GET | `/api/v1/learning/items` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `course_openmaic_outline_generate` | GET | `/api/v1/learning/items` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `course_openmaic_package_projection` | GET | `/api/v1/learning/items` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `course_openmaic_pptx_visual_import` | GET | `/api/v1/learning/items` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `course_openmaic_scene_create` | GET | `/api/v1/learning/items` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `course_openmaic_scene_generate` | GET | `/api/v1/learning/items` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `course_render` | POST | `/api/v1/courses/{}/render` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `document_check_execute` | POST | `/api/v1/documents/{}/checks/execute` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `document_check_record` | POST | `/api/v1/documents/{}/checks` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `document_checks` | GET | `/api/v1/documents/{}/checks` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `document_create` | POST | `/api/v1/documents` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `document_draft` | PUT | `/api/v1/documents/{}/draft` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `document_export` | GET | `/api/v1/documents/{}/export?format={format}{bound_files}` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `document_export_save` | GET | `/api/v1/documents/{}/export?format={format}{bound_files}` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `document_get` | GET | `/api/v1/documents/{}` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `document_graph` | GET | `/api/v1/documents/{}/relations{}` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `document_package_export` | GET | `/api/v1/documents/{}/package` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `document_package_import` | POST | `/api/v1/document-packages/import` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `document_restore` | POST | `/api/v1/documents/{}/restore` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `document_version` | GET | `/api/v1/documents/{}/versions/{version}` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `documents_list` | GET | `/api/v1/documents` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `ingest_batch_get` | GET | `/api/v1/ingest-batches` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `ingest_batch_register` | POST | `/api/v1/ingest-batches` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `ingest_batches_list` | GET | `/api/v1/ingest-batches` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `ingest_member_enqueue` | POST | `/api/v1/ingest-batches` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `ingest_member_import` | POST | `/api/v1/ingest-batches` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `ingest_member_relations_apply` | POST | `/api/v1/ingest-batches/{}/members/{ordinal}/relations` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `job_enqueue` | POST | `/api/v1/jobs` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `job_execute` | POST | `/api/v1/jobs/{}/executions` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `job_execution_cancel` | POST | `/api/v1/jobs/{}/executions/{}/cancel` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `job_execution_status` | GET | `/api/v1/jobs/{}/execution-status` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `job_output` | GET | `/api/v1/jobs/{}/outputs/{kind}` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `job_quality` | GET | `/api/v1/jobs/{}/quality` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `jobs_get` | GET | `/api/v1/jobs/{}` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `knowledge_from_research_transform` | POST | `/api/v1/knowledge-items/from-research-transform` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `knowledge_from_transform` | POST | `/api/v1/knowledge-items/from-transform` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `knowledge_get` | GET | `/api/v1/knowledge-items/{}/v3` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `knowledge_ledger_list` | GET | `/api/v1/knowledge-items` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `knowledge_qualification` | GET | `/api/v1/knowledge-items/{}/qualification` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `knowledge_review` | POST | `/api/v1/knowledge/{}/review/versioned` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `layout_read` | GET | `/api/v1/workspace/layout?device_id={device}` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `layout_recover` | PUT | `/api/v1/workspace/layout/recover` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `layout_write` | PUT | `/api/v1/workspace/layout` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `learning_deeptutor_practice_grade` | GET | `/api/v1/learning/items` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `learning_deeptutor_practice_import` | GET | `/api/v1/learning/items` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `learning_deeptutor_question_accept` | GET | `/api/v1/learning/items` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `learning_deeptutor_question_turn` | GET | `/api/v1/learning/items` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `learning_deeptutor_question_turn_cancel` | GET | `/api/v1/learning/items` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `learning_deeptutor_question_turn_status` | GET | `/api/v1/learning/items` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `learning_deeptutor_question_view` | GET | `/api/v1/learning/items` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `learning_deeptutor_teaching_feedback` | GET | `/api/v1/learning/items` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `learning_history` | GET | `/api/v1/learning/events/{}` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `learning_items` | GET | `/api/v1/learning/items` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `learning_provider_activity_create` | POST | `/api/v1/learning/provider-activities` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `learning_provider_activity_get` | GET | `/api/v1/learning/provider-activities/{}` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `learning_provider_answer_draft_read` | GET | `/api/v1/learning/provider-activities/{}/attempts/{}/answer-draft` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `learning_provider_answer_draft_write` | GET | `/api/v1/learning/provider-activities/{}/attempts/{}/answer-draft` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `learning_provider_attempt_cancel` | POST | `/api/v1/learning/provider-activities/{}/attempts/{}/{}` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `learning_provider_attempt_start` | POST | `/api/v1/learning/provider-activities/{}/attempts` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `learning_provider_attempt_submit` | POST | `/api/v1/learning/provider-activities/{}/attempts/{}/{}` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `learning_reference` | POST | `/api/v1/learning/items/{}/references` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `learning_review` | POST | `/api/v1/learning/reviews` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `learning_state` | GET | `/api/v1/learning/items/{}/state` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `machine_answer` | POST | `/api/v1/machine/answers` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `machine_answer_snapshot` | GET | `/api/v1/machine/answers/{}/snapshot` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `machine_configuration` | GET | `/api/v1/machine/configuration` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `machine_contexts_list` | GET | `/api/v1/machine/{path}{suffix}` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `machine_correction` | POST | `/api/v1/machine/corrections` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `machine_evaluation_create` | POST | `/api/v1/machine/evaluations` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `machine_evaluations_list` | GET | `/api/v1/machine/{path}{suffix}` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `machine_inventory` | POST | `/api/v1/machine/inventory` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `machine_retest` | POST | `/api/v1/machine/retests` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `machine_rubric_create` | POST | `/api/v1/machine/rubrics` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `machine_rubrics_list` | GET | `/api/v1/machine/{path}{suffix}` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `machine_task_get` | GET | `/api/v1/machine/tasks/{}` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `machine_tasks_list` | GET | `/api/v1/machine/tasks{}` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `material_context_prepare` | POST | `/api/v1/material/context` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `material_question` | POST | `/api/v1/material/questions` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `material_question_cancel` | POST | `/api/v1/material/questions/cancel` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `material_question_status` | POST | `/api/v1/material/questions/status` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `material_question_submit` | POST | `/api/v1/material/questions/submissions` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `material_review_read` | PUT | `/api/v1/material-reviews/read` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `material_review_record` | PUT | `/api/v1/material-reviews/record` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `mobile_materials` | POST | `/api/v1/mobile/materials` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `model_configuration_get` | GET | `/api/v1/model-configuration` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `model_configuration_put` | PUT | `/api/v1/model-configuration` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `model_configuration_resolve` | POST | `/api/v1/model-configuration/resolve` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `model_provider_resolve` | POST | `/api/v1/model-providers/resolve` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `model_providers_list` | GET | `/api/v1/model-providers` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `operation_failure_log_append` | POST | `/api/v1/workspace/operation-failures/{action}` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `operation_failure_log_clear` | POST | `/api/v1/workspace/operation-failures/{action}` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `operation_failure_log_read` | POST | `/api/v1/workspace/operation-failures/{action}` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `operation_readiness` | POST | `/api/v1/operation-readiness` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `personal_resources_organize` | POST | `/api/v1/personal-resources/organize` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `personal_resources_preview` | POST | `/api/v1/personal-resources/preview` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `personal_resources_query` | POST | `/api/v1/personal-resources/query` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `project_handoff_preview` | POST | `/api/v1/project-handoff/preview` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `project_handoff_snapshot` | POST | `/api/v1/project-handoff/snapshot` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `public_research_cancel` | POST | `/api/v1/research/public/cancel` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `public_research_egress_grant` | POST | `/api/v1/research/public/egress-grants` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `public_research_egress_revoke` | POST | `/api/v1/research/public/egress-grants/revoke` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `public_research_list` | POST | `/api/v1/research/public/list` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `public_research_materialize` | POST | `/api/v1/research/public/materialize` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `public_research_read` | POST | `/api/v1/research/public/read` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `public_research_search` | POST | `/api/v1/research/public/search` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `reading_place_read` | GET | `/api/v1/reading-place` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `reading_place_write` | PUT | `/api/v1/reading-place` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `search` | GET | `/api/v1/search?{query}` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `semantic_search` | POST | `/api/v1/search/semantic` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `source_get` | GET | `/api/v1/sources/{}` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `source_import` | POST | `/api/v1/imports` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `source_job_format_qualification` | GET | `/api/v1/sources/{}/jobs/{}/format-qualification` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `source_job_transform` | GET | `/api/v1/sources/{}/jobs/{}/transform` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `source_jobs` | GET | `/api/v1/sources/{}/jobs` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `source_members` | GET | `/api/v1/sources/{}/members` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `source_original` | GET | `/api/v1/sources/{}/original` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `source_pages` | GET | `/api/v1/sources/{}/pages` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `sources_list` | GET | `/api/v1/sources` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `system_version` | GET | `/api/v1/system/version` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `teaching_create` | POST | `/api/v2/teaching/records` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `teaching_export` | GET | `/api/v2/teaching/records/{}/export` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `teaching_get` | GET | `/api/v2/teaching/records/{}` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `teaching_import` | POST | `/api/v2/teaching/imports` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `teaching_import_preview` | POST | `/api/v2/teaching/imports/preview` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `teaching_list` | GET | `/api/v2/teaching/records{suffix}` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `teaching_withdraw` | POST | `/api/v2/teaching/withdrawals` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `ui_state_cancel_machine` | POST | `/api/v1/workspace/ui-state/cancel-machine` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `ui_state_clear_job` | POST | `/api/v1/workspace/ui-state/clear-job` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `ui_state_clear_machine` | POST | `/api/v1/workspace/ui-state/clear-machine` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `ui_state_clear_saved` | POST | `/api/v1/workspace/ui-state/clear-saved` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `ui_state_machine_status` | POST | `/api/v1/workspace/ui-state/machine-status` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `ui_state_read` | GET | `/api/v1/workspace/ui-state` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `ui_state_recover` | POST | `/api/v1/workspace/ui-state/recover` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `ui_state_write` | PUT | `/api/v1/workspace/ui-state` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `workspace_backup` | POST | `/api/v1/workspace/backups` | `见 core-document.schema.json` | 可用（Core 路由已核） |
| `workspace_backups` | GET | `/api/v1/workspace/backups` | `见 core-document.schema.json` | 可用（Core 路由已核） |

### 原生专用命令（不在 `CoreOperation` 模式中）

- `workspace_restore_preview`：`POST /api/v2/workspace/restore/preview`，通过 `invoke("workspace_restore_preview", {backupId, expectedSha256})` 调用；请求体须含 32 位十六进制 `backup_id` 与 64 位十六进制 `expected_sha256`，返回恢复预览并校验备份摘要，不直接写入工作区。

## 3. 26 个未来预留槽（不可调用）

F01–F26 全部 `PLANNED_NOT_INTEGRATED`：无 Core 操作、无可执行按钮、无已安装/启用/授权状态。注册、启用、授权、执行、验收五者分离；接入时须沿用上述 Core 错误合同与权限边界，详细槽名、容器与拒错条件见[未来扩展槽合同](AAOS-FUTURE-EXTENSION-SLOTS.md)。

## 4. 边界与未夸大项

- 169 个规范操作 + 1 个原生专用命令为接口级可用；535 个权威登记的叶级运行资格仍为 0。
- 27B 模型纠错、真实 Windows 安装生命周期、实体手机与最新上游完整融合不在本接口合同内宣称通过。
- Pillow 13.0.0 / CVE-2026-137940 的正式安全扫描仍为 FAIL，保留原始失败记录，不关闭或降格扫描。
