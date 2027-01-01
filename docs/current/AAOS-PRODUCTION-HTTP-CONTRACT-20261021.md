# AAOS Production HTTP Contract (maintained derivative) — 2026-10-21

Contract id: `archeaxis.production-http/v1`
Status: `PARTIAL` — this is the maintained derivative contract for the current source route inventory, not a new execution grant or runtime acceptance receipt. §§3/6 reflect the 2026-12-21 source inventory; the dated §16 count and historical observations retain their own scope. The current Rust storage declaration is `SCHEMA_VERSION = 15` (`crates/archeaxis-store-sqlite/src/lib.rs`); storage schema 15 is not a new HTTP contract or launch-protocol version.

本文件是派生维护合同：保留[2026-10-01 冻结合同](../history/repository-consolidation-20261019/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261001.md)的历史语义，维护本轮现行完整路由及调用约束。历史原字节和归档 manifest 不变；原文中的 `OBSERVED`、收据、SHA、机器路径与响应示例只属于各自日期和版本，不迁为当前源码、CI、已安装版本或 Owner 验收资格。后续 source inventory 段落同样不是运行通过声明。

任务范围、单写者、安全边界与实施状态仍由[活动指针](AAOS-ACTIVE-EXECUTION.json)、[Authority 路由](AAOS-AUTHORITY-ROUTES.json)及其既有权威解析；本文件不新增任务权限，不另建进度表。该路径由 `docs/current/**` 的 `DATED_SCOPED_RECORD_NOT_AUTOMATIC_AUTHORITY` 现有规则覆盖。

The historical UI hand-off was written for `codex/aaos-ui-phase2-20261001`. Its source artifact `packages/contracts/v1/openapi-outline.yaml` declared `status: reference-not-implementation`; that outline is not the maintained production inventory. Preserve the historical hand-off and evidence identities below without treating them as current authorization.

Historical identity for the original 2026-10-01 observations below (not the current expanded inventory):

| Item | Value |
| --- | --- |
| Source commit | `1a981a4482b01f31989074e79c82a63400aa07a7` |
| Worktree | `.project-local/worktrees/dsh-backend-loop-20261001` |
| Core binary SHA-256 | `a2d2746edb752fd7034940f129e874093fd71c35eea5aa65ac718eeeefeb8e29` |
| Storage schema version | `6` (`archeaxis_store_sqlite::SCHEMA_VERSION`) |
| Contract string reported by Core | `0.1.0-outline` |
| Launch protocol | `archeaxis.desktop-launch/v2` |

Current-source inventory was extended on 2026-10-05 to 61 method/path pairs,
including version-bound document checks and optional-source original documents.
It was extended again on 2026-10-07 to 62 method/path pairs by
`GET /api/v1/sources/{source_id}/pages`, the R15/F06 read-back of a rendered page's own
recognised text; the 61 above stays as the 2026-10-05 measurement rather than being rewritten.
Schema11 and actual local Core persistence/restart/restore proofs are recorded in
`docs/history/repository-consolidation-20261019/current/AAOS01-Q00-Q15-LEDGER-FINAL-20261005.md`; those dirty-tree results are not the
historical SHA above or installed qualification. The formal host now follows
SUP-022 Tauri/React; retained Avalonia reader observations are donor history.

## 0. What the UI may do with this document

`docs/LANGUAGE_BOUNDARY_AUTHORITY_INDEX.md` fixes what each layer owns, and the UI's side of that
boundary is a constraint on how this contract is used, not decoration:

| Layer | Owns | Must not |
| --- | --- | --- |
| Tauri/React desktop (`src-tauri/`, `frontend/`) | the UI and the finite Core supervisor bridge | execute SQL, or **duplicate business rules** |
| Rust (`crates/`) | the vNext domain, jobs, storage and API; **the one authoritative writer** | write the legacy database |
| Python (`services/python-workers/`) | parsing, OCR, ASR, model and scheduling computation | hold a main-database handle, or grant human approval |

So this document is a **surface to call, not a specification to reimplement**. Concretely:

* the UI reads state through these routes and renders it; when it needs a decision — whether an
  item is assessable, whether a job settled, whether a schedule exists — the answer comes from the
  Core, and the UI must not recompute it from the fields it happens to see. §4 lists the fields
  that exist precisely so a reader does not have to guess which of them is authoritative.
* the UI never opens the workspace database, and never writes to the legacy one. There is no
  dual-write path and no live synchronization.
* the UI verifies readiness, `system/version`, session and workspace identity before using the
  business routes, and re-checks workspace identity after a restart rather than treating a
  successful response from another database as recovery.
* credentials stay out of the UI's logs, screenshots, public receipts and Git; the Core overwrites
  a wire-supplied actor, so sending one is never a way to widen access.
* a language or framework choice is **not** evidence that a capability is absorbed. Nothing in
  this document, and no directory layout, substitutes for R6 A13 / M0 P5 migration acceptance or
  for the P6 Owner gate on Green replacement.

## 1. Process model and launch handshake

The Core is a child process owned by the desktop Supervisor. It is **not** a service the
UI may start, restart or connect to on its own terms.

```
archeaxis-api <workspace-db-path> [port]
```

* `port` defaults to argv, then env `ARCHAXIS_VNEXT_PORT`, then `47831`. `0` asks the OS
  for a loopback port — the real desktop passes `0` and reads the chosen port from stdout.
  *Observed:* all three resolutions, including an argv port winning while the environment
  named a different one.
* Binding is **IPv4 loopback only**. There is no remote or LAN surface. *Observed:* an IPv4
  connection on `127.0.0.1` succeeds, a connection to `::1` on the same port is refused, and
  the host's own LAN address is not served. This is the claim with the most consequence for a
  client: a UI that resolved `localhost` to IPv6 would appear to fail while the Core is
  healthy, and a successful IPv6 connection would be a surface §1 says does not exist.
* Before binding, the parent must write **one** JSON line to the Core's stdin (≤4096 bytes)
  and close it within 5 s, or the Core exits `2`. *Observed:* an empty document, an unknown
  field, a v2 document with no `machine_token`, one whose `machine_token` equals
  `launch_token`, and a document over 4096 bytes all exit `2`, as does a call with no
  workspace argument.
* On success the Core writes one line to stdout:
  `archeaxis-api ready on http://127.0.0.1:<port>`. *Observed*, including the port chosen
  when `0` was passed.

Exit codes: `2` = usage / launch-input / launch-identity failure; `1` = workspace open,
executor init, identity protect, or bind failure.

All of the above is asserted by `crates/archeaxis-api/tests/contract_process_model.rs`, which
drives the real binary.

### Launch document (v2)

```json
{
  "protocol": "archeaxis.desktop-launch/v2",
  "actor": "human",
  "launch_token": "<64 hex>",
  "machine_token": "<64 hex, different from launch_token>",
  "session_id": "<32 hex>",
  "text_worker": {
    "python": "<absolute path to interpreter>",
    "script": "<absolute path to services/python-workers/transport/text_ndjson.py>",
    "staging": "<absolute writable directory>"
  }
}
```

Field rules (enforced, `crates/archeaxis-api/src/launch.rs`):

* `deny_unknown_fields` — an unknown key rejects the launch.
* v2 **requires** `actor:"human"` and a `machine_token` distinct from `launch_token`.
* v1 (no `protocol`) is a single-principal session and **rejects** `machine_token`.
* Each of `python` / `script` / `staging` must be absolute, must not be `e:`, `//` or
  contain `..`, must not traverse a reparse point, and `python` and `script` must be files.

`text_worker` is optional. Its presence decides the router (see §6) — this is the single
most consequential fact for UI behaviour.

**`text_worker` may also carry a `routes` list**, and the Core registers exactly what a launch
declares (`crates/archeaxis-api/src/launch.rs`: `#[serde(default)] pub routes: Vec<WorkerRoute>`;
`main.rs` passes `extra_routes()` to `Executor::open_routes`). Each entry is `{"capability": ...,
"script": ...}`, with the script resolved relative to the profile.

Both readers now accept and forward it:

| Reader | Accepts `routes` | Forwards it |
| --- | --- | --- |
| `scripts/release/backend_launcher.py` (staged runtime) | yes | yes, since `deb2238a` |
| `apps/ArcheAxis.Desktop/WorkerProfile.cs` + `CoreSupervisor.cs` | yes | yes |

The desktop's reader used to require **exactly four fields** (`WorkerProfile.cs:37`, `:42`) and its
`CoreTextWorker` record carried only `Python/Script/Staging` (`CoreSupervisor.cs:13`, `:92`), so a
desktop launch sent no routes and the launched Core registered **only the built-in `text.extract`**:
every other capability - PDF, OCR, Office, media, canvas, and the co-learning `machine.answer` route -
was unreachable when the product was launched the way the product is launched. `deb2238a` had fixed
this pattern in the Python launcher and left the desktop's copy untouched. Both are fixed now, and
`tests/test_desktop_launch.py` asserts that a prepared desktop launch declares its routes, that every
declared script exists, and that every script is inside `services/python-workers`. The seven measured
facts that established the defect are recorded in `AAOS-FINDING-DESKTOP-CAPABILITY-ROUTES-20261002.json`.

## 2. Authentication and identity

Every claim below was exercised against a live Core and is asserted by
`crates/archeaxis-api/tests/contract_auth_boundaries.rs`. The observations are recorded with
each line, because two of them are easy to get wrong in a client.

* Every request to every route must carry **exactly one** `x-archeaxis-launch-token`
  header. Duplicate headers are rejected. *Observed:* a duplicated header answers
  `401 AAK-AUTH-001`, as does no header at all.
* The value is compared (constant time) against `launch_token` **or** `machine_token`.
  No match → `401 `AAK-AUTH-001``. *Observed:* a value of the right length with the wrong
  content, a value of the wrong length, and an empty value all answer the same `401`.
* **Both principals use that same header.** There is no second header for the machine token.
  *Observed:* sending the machine token in `x-archeaxis-launch-token` answers `200`, while the
  otherwise-plausible `x-archeaxis-machine-token` and `x-machine-token` both answer `401` —
  a client that names the machine header gets a credential error rather than a machine request.
* **The actor is derived server-side from which token matched.** Matching `machine_token`
  makes the request a machine request; otherwise it is human. *Observed on a machine-only
  route:* the machine token succeeds even when the request also claims `x-archeaxis-actor:
  human`, and the human token is refused with `403 machine task receipts are written by a
  machine principal only` even when it claims `x-archeaxis-actor: machine`.
* The Core **overwrites** `x-archeaxis-actor` before dispatch, so a client cannot escalate
  by sending that header. Wire-supplied `x-archeaxis-actor` / `x-archeaxis-scopes` are
  ignored in production.
* Any request carrying an `origin` header → `403 `AAK-AUTH-002` browser origin not allowed`.
  The formal desktop is a native client; a browser is deliberately not a valid client.
  *Observed:* refused with a valid token, and `origin: null` is refused too.
* There is **no** `x-archeaxis-machine-token` header in this protocol.
* Human-only and machine-only routes refuse the other actor: *observed* the machine token on
  a human-only review route answers `403 machine principal cannot perform human review
  actions`.

> Defect fixed in this branch: `scripts/release/backend_launcher.py` published the machine
> token under `x-archeaxis-machine-token`, which the Core never reads. A machine call made
> with those credentials was therefore authenticated as the **human** actor — a silent
> identity downgrade rather than a visible error. The launcher now selects the credential
> by role and sends the machine token in `x-archeaxis-launch-token`.

### Health and identity readback (OBSERVED)

`GET /api/v1/system/version` is answered by the auth middleware before route dispatch, so
it is the only route that reports the session identity the Supervisor should verify.

```json
{
  "runtime": "archeaxis-api",
  "contract": "0.1.0-outline",
  "schema_version": 6,
  "session_id": "dddddddddddddddddddddddddddddddd",
  "workspace_db": "\\\\?\\D:\\...\\workspace.sqlite",
  "launch_protocol": "archeaxis.desktop-launch/v2",
  "actor": "human"
}
```

`launch_protocol` and `actor` appear **only** for a v2 launch. The Supervisor compares
`runtime`, `contract`, `launch_protocol`, `actor`, `session_id` and `workspace_db`
against what it launched; a mismatch means it is talking to a different Core.

`runtime` and `contract` are hard-coded string literals, not derived from the crate
version. Do not use them to infer a build.

## 3. Route inventory (196 pairs common to a `text_worker` launch)

macOS-private pairs: 4; all-platform source union: 200. The 196 numbered common pairs remain
the portable runtime inventory; the four N-numbered private rows below compile and mount only
on macOS with the worker runtime, never in a projection-only launch. None is a new public UI,
browser, mobile or remote integration endpoint. Source registration is not native acceptance.

`PROD` identifies a route mounted in the current source for the specified production launch shape.
Whether the UI can rely on it also depends on the applicable capability/provider availability,
authorization and qualification of the candidate being used. Prior runtime evidence retains its
own candidate and date; source registration alone does not establish a new runtime acceptance.
All paths are relative to the loopback base URL.

### Session and workspace

| # | Method + path | Auth | Notes |
| --- | --- | --- | --- |
| 1 | `GET /api/v1/system/version` | any token | Session/identity readback. See §2. |
| 26 | `GET /api/v1/workspaces/info` | any token | Workspace projection. |
| 279 | `POST /api/v1/personal-resources/query` | Local human only | P23. List visible personal resources for the exact workspace and restore epoch. Apply access checks and filters before counting and paging. The cursor is bound to the ordered snapshot. Read-only, 65536-byte request limit. |
| 280 | `POST /api/v1/personal-resources/preview` | Local human only | P23. Recheck a fixed kind, ID and revision in the current workspace and restore epoch. Respond with the exact readable version or 404. Preview does not record a view or grant machine access. 65536-byte request limit. |
| 281 | `POST /api/v1/personal-resources/organize` | Local human only | P23. Explicitly update a favorite, collection, saved filter or viewed marker. Require workspace ID, restore epoch and expected revision. A stale write returns 409. The operation does not copy originals, grant permissions or start learning. 65536-byte request limit. |
| 275 | `POST /api/v1/mobile/materials` | **human only** | P16 offline transfer of materials. `status` reads six entries per page. `issue` and `revoke` manage a local file target. `receive` accepts up to 12 MiB of original wire bytes and 8 MiB of decoded attachments in quarantine. `receipt`, `admit` and `reconcile` are explicitly scoped. Only `admit` registers sources. Local snapshots retain the journal, but a restored epoch invalidates its tickets. The JSONL export excludes the private journal. No device connection, model grant or reading-position write. See `MobileMaterialRequest` and `MobileMaterialResponse`. |
| 257 | `GET /api/v1/reading-place` | **human only** | Returns the current workspace and restore epoch, revision and saved place. Without a current record the status is `empty` or `no_place`. Core verifies the pinned source or document version on every read. Only `resumable` includes a verified locator. A fixed object without an anchor or block is `fixed_only`. Unavailable objects and invalid locators retain their failure status. |
| 258 | `PUT /api/v1/reading-place` | **human only** | Explicit save, at most 4,096 bytes. Supply `workspace_id`, `restore_epoch`, `expected_revision` and `place`. A source place pins `source_id`, `source_revision` and optional `anchor_id`. A document place pins `document_id`, `version`, `content_sha256` and optional `block_id`. Use `kind` of `source` or `document`. A stale scope or revision returns 409. An invalid place returns 422. Neither refusal moves the bookmark. Success returns the saved place with its new revision. |

### Capability registry (R7/G1)

| # | Method + path | Auth | Notes |
| --- | --- | --- | --- |
| R5 | `GET /api/v1/capabilities` | any token | The routes the Core actually registered, one record each: `capability`, `provider` (kind, worker path, whether the worker and interpreter files exist, whether the route may import site packages), `enabled`, `health`, `is_default`, `fallback`. **Left with the executor rather than the projections because it reads the registered routes**, and now also reads the Core capability row for bundled `template.T3`; unavailable template state makes the whole read fail with 503. |
| R6 | `GET /api/v1/capabilities/{capability}` | any token | One capability by its **exact** dot-separated name. A near miss is `404` with a plain-text body rather than the nearest match, because a registry that guesses is worse than one that says it does not know. |
| R7 | `PUT /api/v1/capabilities/{capability}/enabled` | any token | Body `{"enabled": true\|false}`. **`enabled` is a required boolean and unknown fields are `422`** — `{}` must not be read as "disable", which would make the most destructive action the default. Answers with the record re-read from the workspace, not echoed from the request. A capability that is not registered is `404`; a capability the workspace has turned off is refused by the execute path with `409 AAK-CAP-001` and by the claim transaction, so no attempt row is created. |
| R14 | `POST /api/v1/vault/members` | any token | Body `{"members":[...]}` of relative paths. Classifies each member of a vault **without reading any of them**: `note` (`.md`/`.markdown`), `app_config` (anything under `.obsidian/` or `.trash/`), `attachment` (an extension this project has a route for), `canvas`, or `unknown`. Each member carries a `disposition`: `import_as_knowledge`, `import_as_source`, `exclude_application_state`, `needs_a_human_decision`, or `refuse`. **The reason this exists:** nothing previously distinguished a person's notes from the vault's own `.obsidian/`, and `workspace.json` records which notes a person had open **with absolute paths on their disk** - importing it would file a private path as a claim about the world. An **unsafe path is refused rather than classified**: an absolute path, a drive letter, a UNC path, a `..` segment or a NUL byte is reported with its reason and given no role, because deciding what an out-of-tree path *is* would suggest it might be read. An unrecognised file is `needs_a_human_decision` rather than guessed as an attachment. Every member is reported, including the refused ones, so a caller sees what it offered. The response carries `not_done_here`, stating that it does not read `.obsidian/app.json` and does not walk a directory. An empty `members` list is `422`, as is an unknown field: **there is no `vault_root`**. Asserted by `crates/archeaxis-api/tests/contract_vault_members.rs` and by the unit tests in `crates/archeaxis-domain/src/vault_members.rs`. |
| R13 | `POST /api/v1/vault/links/record` | any token | Body `{"knowledge_id","markdown"?,"resolutions"?}`. **Stores** the link graph of one note in the `vault_links` table, which is the half `obsidian_vault_roundtrip.rs` recorded as missing. `resolutions` maps a target as written to a knowledge item, and is supplied by the caller because only whoever walked the vault knows which note a link names; the Core neither guesses it nor reads a directory. **A target absent from the map is stored as an unresolved link rather than dropped**, because a vault routinely links to a note that is not imported and a dangling link is how a reader learns the vault is incomplete. A resolution naming a knowledge item that does not exist is ignored rather than honoured, so a typo cannot manufacture a link to nothing. Re-recording a note replaces its previous rows, so re-parsing after an edit does not accumulate stale relationships. An unknown `knowledge_id` is `404`; the response carries `not_done_here` naming the two things it still does not do. |
| R12 | `POST /api/v1/vault/links` | any token | Body `{"markdown"}` or `{"knowledge_id"}`. Parses the **Obsidian-style link graph** of one note: `[[Target]]`, `[[Target|label]]`, `[[Target#Heading]]`, `[[Target#^block]]`, `![[embed]]` and internal `[text](note.md)` links. An external URL is **not** a vault relationship and is not reported. Either field is required and giving neither is `422`, as is an unknown field: **there is no `vault_root`**, because the Core does not walk a directory and this must not be the route that starts to. The response carries `not_done_here`, naming that **the graph is not persisted** - no table stores a link or embed relationship - and every link reads `resolved: false` because nothing checks that a named target exists. Asserted by `crates/archeaxis-api/tests/contract_vault_links.rs` and, for the parser, by the unit tests in `crates/archeaxis-domain/src/vault.rs`. |
| R11 | `POST /api/v1/machine/retests` | any token | Body `{retest_of, knowledge_id, question, context_grant, max_tokens?, timeout_s?, model?}`. R19c: every new call **and every replay** must carry its own current `archeaxis.context-grant/v1` admitting `retest` for this knowledge. A missing, invalid, expired, cross-object or revoked grant is `403` before inference; unknown knowledge without a grant is also `403` and the error does not disclose whether it exists. With a current grant, exact original question and original/corrected knowledge lineage are enforced before inference (`409` mismatch), and a granted request naming unknown/unqualified knowledge is refused (`404`/`409` as applicable). Requires R10 failed_task_id tied to a persisted original answer. Persists the full response with `outcome: unmeasured`. Identical requests with a still-current grant replay without inference, including concurrent requests and after restart; effective max_tokens and explicit model are part of identity. A replay after the knowledge is deprecated or superseded is `403` (it is no longer currently eligible), while the stored answer snapshot stays readable through `GET /api/v1/machine/tasks/{id}`. Failed worker is `503` and writes no retest. A human must evaluate whether correction helped. A restored context grant is refused with `403 RESTORED_GRANT_FENCED` before execution for the current invocation. [Installed restore evidence](AAOS-UI-FIRST-EXECUTION-20261009.md#installed-owner-retest-restore) |
| R10 | `POST /api/v1/machine/corrections` | **human only** | Body `{answer_id?, knowledge_id, question, machine_answer, corrected_answer, error_note, reviewer?}`. Prefer the answer_id returned by R8 or R11 (a retest also returns answer_id equal to retest_task_id). Legacy omission requires an exact stored knowledge/question/answer tuple; no persisted answer is `404`, explicit-id mismatch is `409`. Blank text is `422`, machine principal is `403`. Atomically creates an OBSERVATION candidate, review event and failed evaluation. Returns `answer_id`, `failed_task_id`, `correction_candidate_id`. Independent answers receive independent correction candidate IDs even when the correction text matches. Identical retry replays; conflicting judgement is `409`. Evaluation of a stored answer remains possible after its original knowledge is deprecated or superseded; new inference still requires active knowledge. Acceptance requires separate human review. Scripted human credentials do not establish real human judgement. |
| R9 | `POST /api/v1/ask` | any token | Body `{"question","limit"?}`. Answers from **accepted material only**, and every answer is the cited excerpts themselves rather than a Core-composed paraphrase, so a claim with no citation cannot appear. Each citation carries the knowledge id, status, an excerpt, its **anchor** (id, source id, revision, position) and the **source** file name, so a reader can open the thing being quoted; an item with no anchor says so instead of inventing provenance. Each citation also separates the immutable identity from its use: `active`, `currentness` (`current`/`superseded`/`not_current`/`unavailable`) and `superseded_by`, because an excerpt quoted from a replaced revision must be visible as such rather than silently substituted. A blank question or an unknown field is `422`. **No match is `answered: false` with `answer: null`**, not an empty string, because "the workspace says nothing" and "nothing matched" are different facts. `authority` is `projection_of_accepted_knowledge`, and the route writes nothing. |
| R8 | `POST /api/v1/machine/answers` | any token | Body `{knowledge_id, question, context_grant, max_tokens?, timeout_s?, model?, client_request_id?}`. R19c: a current `archeaxis.context-grant/v1` admitting `answer` for this knowledge is required. A missing, invalid, expired or cross-object grant is `403` before inference, and unknown knowledge without a grant is `403` without disclosing whether it exists. With a current grant, active accepted/personal canonical knowledge only; candidate non-personal, deprecated, rejected and superseded items are refused before inference. Persists the full worker response as a Core-owned `runtime.answer` machine receipt with `outcome: unmeasured`; response adds `answer_id`. Blank question is `422`, disabled capability `409`, failed/empty worker response `503`. Replay requires its own current grant; a historical answer stays readable through `GET /api/v1/machine/tasks/{id}`. No automatic knowledge promotion. |

Three limits are part of the contract, not caveats on it:

* `health` is `declared`, `worker_missing` or `interpreter_missing` — **file existence only**. A
  passing entry is not evidence a capability works; only a job is. The body says so in
  `health_basis` and `declared_only`.
* `enabled` comes from the workspace's own `capability_settings` record, where **an absent row means
  enabled** so the table records decisions rather than restating the launch. When that record cannot
  be read the state is **unknown**, not enabled: the record reports `enabled: false` with
  `enabled_known: false` (and the list carries `enabled_known: false` at top level), and the
  execution path refuses with `503 AAK-CAP-002` (`capability_state: "UNKNOWN"`, `retryable: true`)
  instead of falling back to registration state or treating an unreadable record as permission.
  Unknown state is not counted in the list's `disabled` total.
* `is_default`, `default_provider` and `fallback` describe **which registered route would answer**.
  `is_default` is true only for the provider the Core actually chooses — the first registered route
  whose worker and interpreter files both exist — and `default_provider` names it. Reporting
  `is_default` true on every row, as this contract first did, described a registry that cannot say
  who answers. `fallback` names a second registered route, and is reported **only on the default's
  record** because naming one on every row would leave a reader unable to tell which provider runs.
* **No capability has a second provider in a production launch yet**, so `fallback` reads `null`
  there. The field becomes meaningful as soon as a launch declares two routes for one capability, and
  the tests cover that case rather than leaving it to the future: a route whose worker is missing is
  skipped in favour of a usable one, because registering a broken route is a configuration mistake
  rather than a provider choice.

Disabling is a real barrier, not a label: `attempts::claim` reads the record inside the claim
transaction, so a disabled capability leaves behind no attempt row, no staging copy and no partial
output. The `409` is produced before the worker starts, and an attempt to disable a capability that
is not registered is a `404` rather than a row about nothing.

### Source intake and conversion

| # | Method + path | Auth | Notes |
| --- | --- | --- | --- |
| 2 | `POST /api/v1/imports` | any token | Body `{name, content_base64}`. `202` + `source_id` is **acceptance, not conversion**. |
| 3 | `POST /api/v1/jobs` | any token | Body `{job_id, kind, input_ref}`. `kind` selects the route (§6). |
| R2 | `POST /api/v1/jobs/{job_id}/executions` | any token | Requires header `idempotency-key` and `deadline_ms` (1..300000). Transcribe accepts optional booleans `split` and `words`. `202` follows a durable claim, not completion. |
| R1 | `GET /api/v1/jobs/{job_id}` | any token | `{job_id, state, attempt, request_id, error}`. `state` ∈ `queued`/`running`/`succeeded`/`failed`/`cancelled`. |
| R3 | `POST /api/v1/jobs/{job_id}/executions/{request_id}/cancel` | any token | Requesting a cancel is not the same as observing `cancelled`; re-read the job. |
| R4 | `GET /api/v1/jobs/{job_id}/outputs/{kind}` | any token | `200` with `{content, metadata}`; `metadata` carries `kind`, `schema`, `sha256`, `byte_length` and `authority_effect: "candidate_or_measurement_only"`. A text job writes `text`, `document_structure` and `loss_report`. **Every other answer is `404 AAK-VAL-004` "output not found"** — a kind this job never writes, a kind no route writes, a job that does not exist, *and* a job that has not finished. The status cannot distinguish those, so resolve with the job's own state: `running`/`queued` → retry, `succeeded` → it will never appear. Reads the **latest attempt's** rows, so a replay does not blank them. |
| 22 | `GET /api/v1/jobs/{job_id}/quality` | any token | Aggregate projection; not a typed loss receipt. |
| 5 | `GET /api/v1/sources/{source_id}/jobs/{job_id}/transform` | any token | The succeeded job's stored projection, whatever its kind: every extraction route writes its projection to `transforms.text`, so a PDF, OCR, Office, HTML, canvas, subtitle, archive, media or ASR transform reads back here. A job with no stored projection is `404`, and the `source_id` binding is enforced rather than the job id alone. On a host without the text worker, a human session reading a subtitle transform also receives `subtitle_readback` (saved job identity, text metadata and verified loss report, or null if the attestation cannot be checked). No job is executed and no derived download is implied. |
| 24 | `GET /api/v1/sources/{source_id}/members` | any token | The members imported from one container: `member_count`, `readable_count`, `custody_only_count`, `nesting_limited_count`, and per member its `source_id`, name, origin reference, digest, `readable` (a transform exists) and `job_id`. An unknown source is a `404` and an unexpanded container is empty rather than absent. `nesting_limited` true (field added 2026-10-07) means the member is itself a container whose own expansion stopped at the Core's stated nesting budget - its route exists, so a consumer must not read it as custody-only. |
| 25 | `GET /api/v1/sources/{source_id}/jobs` | any token | Jobs for a source. |
| 43 | `GET /api/v1/sources/{source_id}/pages` | any token | The pages a PDF was rendered into, each with the text its own OCR job produced; `recognised` false and no text means the page has not been read, and a PDF whose own text layer was readable has no pages here. |

### Evidence and knowledge

| # | Method + path | Auth | Notes |
| --- | --- | --- | --- |
| 4 | `POST /api/v1/sources/{source_id}/anchors` | any token | Anchor creation. `position` is a bounded JSON object; when a `checksum` is supplied it is verified against the immutable source through one of the known locator types - `text` (a byte range of the stored object), `time` (a verified ASR cue), `epub` (a chapter paragraph named by the attempt's own receipt), `worker_structure` (added 2026-10-07: the semantic path a route reported for itself - paragraph, heading, sheet row, slide, canvas node, cue or page - accepted only when that attempt is the latest succeeded one for this source revision, the receipt names the path exactly once, and the text at its recorded character span hashes to the checksum) and `format_location` (added the same day: a position the route reported in its format facts - JSON or XML path, mail part or header, ODF heading, paragraph, table cell or page, RTF paragraph, Python symbol - where the receipt names the kind and path exactly once, optionally narrowed by an exact match on fields the receipt already carries, and the reported value must both appear in that attempt's projection and hash to the checksum). An unknown type, a path the receipt cannot name unambiguously, a superseded attempt or a mismatched digest is `400`; a location without a `checksum` is stored and says `unverified`. |
| 23 | `GET /api/v1/evidence/anchors` | any token | Anchor listing. Not a complete cross-domain evidence service. |
| 6 | `POST /api/v1/knowledge-items/from-transform` | any token | Body carries `knowledge_type` and `body` (both **required**, no defaults), plus `source_id`, `job_id`, `transform_id`, UTF-16 selection range and `quote`. Core validates the **persisted** transform and selection. Returns a **candidate** + anchor. |
| 252 | `POST /api/v1/knowledge-items/from-research-transform` | **human only** | Creates a candidate and quote anchor from a persisted conversion selection and a fixed research conclusion. Requires `research_origin` with the Document ID, version, content SHA-256 and conclusion ID. Core verifies the selected material against the conclusion. |
| 7 | `POST /api/v1/knowledge-items` | any token | Direct candidate creation. Body `{knowledge_type, body, status, created_by, v3?}` — all four are **required**. **There is no `review_state` field**, and an unknown field is silently ignored, so sending `review_state:"accepted"` leaves the item at whatever `status` you sent; to make an item assessable, send `status:"accepted"`. See the request-body table in §4. |
| 8 | `GET /api/v1/knowledge-items/{id}/v3` | any token | Knowledge V3 projection (`schema_version: "3.0.0"`). |
| 249 | `GET /api/v1/knowledge-items` | **human only** | Reads up to 50 knowledge versions in reverse insertion order. Pass the opaque `cursor` from the previous response as the only optional query parameter. Response `archeaxis.knowledge-ledger/v1` contains `items`, `next_cursor` and `snapshot_count`. Summary rows contain the fixed knowledge identity, currentness, status, creation time and up to 60 characters of body. Later inserts are omitted from an existing traversal. Review and currentness reflect the read. Invalid cursors return 400. A cursor from another workspace or restore epoch returns 409. The existing lexical search and individual knowledge reads keep their contracts. |
| 9 | `GET /api/v1/knowledge-items/{id}/qualification` | any token | Qualification projection. Reports the immutable identity separately from its use: `{knowledge_id, exists, active, status, currentness, superseded_by, successor_count, valid_to}`, where `currentness` is `current`, `superseded` (a successor revision exists) or `not_current` (deprecated/rejected). A superseded or deprecated row stays readable and addressable: `exists`/`active` alone do not mean "still a current basis", and the successor is reported rather than substituted. |
| 10 | `POST /api/v1/knowledge-items/{id}/review-decisions` | **human only** | Body `{action, reviewer, new_body?, note?}`; `action` ∈ `accepted`/`rejected`/`deprecated`/`modified`. Machine principal → `403`. This is the knowledge review and promotion path; R10 separately records machine-answer corrections; `modified` creates a successor revision. |

### Native content and versioned review (AAOS-01 current source slice)

These additions reflect the current Rust handlers and generated `core-document.schema.json` DTOs; they do not upgrade historical observations to a new exact-SHA CI or Owner qualification. Native UI calls the finite host bridge; credentials remain in the host. Document mutations reject unknown request fields and machine actors (`403`); stale `expected_version` is `409`, never a silent overwrite.

| # | Method + path | Auth | Notes |
| --- | --- | --- | --- |
| 27 | `GET /api/v1/sources` | any token | `SourcesListDto`; immutable source revisions and original SHA. |
| 28 | `GET /api/v1/sources/{source_id}/original` | any token | `OriginalDto`; bounded original bytes in `content_base64`, name, media type and SHA. |
| 29 | `GET /api/v1/sources/{source_id}/anchors` | any token | `AnchorsListDto`; `located`, `unverified` and `revision_mismatch` remain distinct. |
| 30 | `GET /api/v1/documents` | any token | `DocumentsListDto` returns up to 500 summaries. Pass `next_cursor` as `cursor` to continue. Optional `include_research=true` adds the schema and up to 120 Unicode code points of question preview for supported research documents on the requested page. The default omits that summary. Membership and `snapshot_count` cover all documents. Use the returned version for a fixed read. |
| 259 | `POST /api/v1/material-reviews/read` | **human only** | Read the latest decision by `document_id`, `version` and `issue_id` in a body of at most 4,096 bytes. The reply includes workspace scope and revision. An absent decision is `unreviewed`. A changed scope or failed evidence check preserves the record as `needs_review` and clears both `human_checked` and `confirmed_for_course`. |
| 260 | `POST /api/v1/material-reviews/record` | **human only** | At most 65,536 bytes. Supply the read key, `workspace_id`, `restore_epoch`, `expected_revision`, `content_sha256`, `subject`, `unit`, `target`, `evidence`, `action` and optional `note`. Each pin binds a quote and origin to a source revision and anchor. Start with `pending`. A subsequent `checked` needs evidence. Both `confirmed` and `revised` require a preceding check of the same evidence with at least two qualifying pins. Revision also requires a note. Returning to `pending` withdraws confirmation. Success returns the new revision and checked locations. Scope or revision conflicts return 409 and failed evidence or transitions return 422. |
| 31 | `POST /api/v1/documents` | **human only** | Body `{title, editor_json}` with optional source_id/source_revision pair; real source revision required. Returns `DocumentDto`, stable block IDs; unknown node JSON preserved. |
| 32 | `GET /api/v1/documents/{document_id}` | any token | Current `DocumentDto`, editor JSON, blocks and derived text in one version. |
| 33 | `PUT /api/v1/documents/{document_id}/draft` | **human only** | Body `{expected_version, editor_json}`; atomic save returns new `DocumentDto`; stale version `409`. |
| 34 | `GET /api/v1/documents/{document_id}/versions/{version}` | any token | Immutable historical `DocumentDto`; unknown document/version `404`. |
| 35 | `POST /api/v1/documents/{document_id}/restore` | **human only** | Body `{expected_version, restore_version}`; restore creates a new version, does not rewrite historical content. |
| 36 | `GET /api/v1/documents/{document_id}/export?format=` | any token | Formats are `markdown`, `obsidian` and `canvas`. Markdown and Obsidian return `document.md` and `manifest.json` with the text projection, exact editor snapshot and declared losses. Canvas projects saved text onto the fixed original structure or exports a static authored expression. With `include_bound_files=true`, Markdown and Canvas may also return `resources` with portable relative paths and Base64 bytes, plus `bound_dependencies` and `dependency_omissions` in the manifest. Markdown includes local embed paths whose label and source name match a unique pinned source. The output keeps the original relative references. Canvas includes available direct pinned file-node dependencies. Native `document_export_save` requests these files for Markdown and Canvas. It checks the second response against `expected_version` and `expected_content_sha256`, verifies each companion path, byte count and SHA-256, and verifies `canvas_sha256` for Canvas. It writes the fixed root files and verified companions into one product-owned export directory. External application acceptance is scoped to the paths and formats tested. |
| 37 | `POST /api/v1/knowledge/{id}/review/versioned` | **human only** | Body `{action, reviewer, expected_version, note?, new_body?}`; expected knowledge version required; stale `409` with `current_version`; machine `403`. Successful `{knowledge_id, version}` does not supply a human identity on behalf of the user. |
| 38 | `GET /api/v1/workspace/backups` | any token | `BackupsListDto`; product-owned backup artifacts with SHA, bytes, schema/SQLite version and original source hashes. |
| 39 | `POST /api/v1/workspace/backups` | **human only** | No caller path; creates a consistent product-owned backup and returns its manifest. Independent restore/readback remains a separate assertion. |
| 40 | `GET /api/v1/documents/{document_id}/checks?version=&offset=` | any token | Actual version/hash bound records, 1000-row pages with next_offset. Current versions do not inherit old conclusions. |
| 41 | `POST /api/v1/documents/{document_id}/checks` | **human only** | Independent recognition_fidelity / professional_basis. Manual reports are explicit; cloud request is pending/not_executed until a real authorized worker executes. |
| 42 | `POST /api/v1/documents/{document_id}/checks/execute` | **human only** | Version/hash-bound attempt or withdrawal; strict check_id, expected_content_sha256, optional retry_of_task_id, preview, selected_text, confirmed_egress_sha256, withdraw; no caller-supplied model/provider. Unconfigured legacy execution may persist a failed/not_configured attempt. With saved model settings the deep document_check binding is authoritative: supported structured cloud OpenAI-compatible text route, explicit HTTPS destination and vault reference, visual originals additionally require declared vision; missing, disabled or unsupported selection returns 409 without launching the old provider. The old launch-owned checker is retained only before the first model settings save. Preview freezes model identity, workspace/restore epoch/revision/configuration digest and exact scope into the existing egress plan, then Core rechecks configuration and consent before worker admission, each external dispatch and successful terminal publication; stale plan or different response model may not publish as success. Existing search and original-fidelity dimension, bounded material prep, explicit unknown-usage/cost confirmation, retries and withdrawal remain independent of saving the document. Real external account and model quality are not established by synthetic transport fixtures. |

`AnchorBody` is `{revision, position, checksum?}`. For a UTF-8 text locator, `start`/`end` are byte offsets and `checksum` identifies the selected slice; Core validates the bytes and boundaries. A source revision alone is not proof of a located page or text range.

Document-check cloud dispatch (2026-10-13): each search, public-result fetch and model operation requires a bounded, one-use Core dispatch approval, bound to attempt, confirmed material plan, operation sequence, destination and outgoing material digest. Core rechecks the current version/hash, withdrawal and local-only constraints before approving. Missing, stale, mismatched or timed-out handshakes fail closed; no SDK retry or automatic local-to-cloud fallback is added. The approval decision is the authorization linearization point: withdrawal committed before that decision prevents the operation; an already approved in-flight network operation cannot be recalled. Withdrawal blocks subsequent dispatch decisions and prevents a successful result being published. This does not claim physical atomicity between approval and the first network byte. Basic saving and final human knowledge selection remain independent. Synthetic transport tests establish this protocol behavior, not live cloud-provider acceptance.

The confirmed plan includes `retrieval_scope` (`public_search_results_only`, GET, bounded page count, no document body, redirects refused). Search query and encoded search URL are checked exactly by Core. Before the model call, a bounded Core-owned temporary handshake carries the actual prompt/images and source text: Core recalculates its canonical JSON digest and reconstructs the entire prompt from the confirmed saved text, original bytes, recognition output and approved public-fetch sources; changed or additional saved/private text is refused. PNG/JPEG attachments must match original bytes exactly. PDF raster pixels and public search parsing/extraction remain trusted worker transformations; Core checks their input binding, raster byte/count bounds, actual image digests and source association without claiming independent fidelity or fact verification. The owned temporary frames are removed with the owned child staging directory and are not published or logged. Provider SDK transport behavior remains provider-specific and unverified until actual authorized provider qualification; `num_retries=0` does not certify every SDK's internal network behavior.

### Search

| # | Method + path | Auth | Notes |
| --- | --- | --- | --- |
| 21 | `GET /api/v1/search?q=&active_only=` | any token | Lexical **FTS5 only**. Returns `count`, `items[]`, `transforms[]`. `count=0` is a successful empty result. Each item carries `knowledge_id`, the persisted `status`, a 60-character `head`, and the separated use view `active`, `currentness` (`current`/`superseded`/`not_current`/`unavailable`), `superseded_by`, `successor_count` and `valid_to`: a hit is not automatically a current basis. `active_only=true` filters on `active`. This route itself uses no vector or reranker; the graded route is R15. |
| R15 | `POST /api/v1/search/semantic` | Legacy any token; explicit model/classifier selection human only | Strict body `{q,model_selection?}` or legacy `{q,reranker:"local-classifier"}`; they are mutually exclusive, only a workspace with no saved configuration permits legacy ranking. The saved selection pins workspace_id, restore_epoch, revision and lane; missing or mismatched selection, disabled/unbound legs or no valid configured retrieval model cannot silently select the legacy model. Bounded query-time ranking over **accepted** canonical knowledge in batches, 90 s ceiling; no persisted index. Returns `archeaxis.semantic-search/v1` with status, completeness, candidate identities, ranking provenance, and selected model_selection/model_bindings for configured requests (selection is not proof of actual execution); unbound legs cannot return rank. EMPTY means no accepted knowledge, not model success. User may independently choose ordinary text search. |

### Human learning

Rows 234–241 record source mounts, not proof that the current candidate has run
or passed provider integration, installed-runtime or Owner acceptance. For these
rows, the production launch middleware authenticates the launch token and sets
the actor; each handler requires `human`. In-process routers without that
middleware default a missing actor header to human, so they are not independently
a token-authentication boundary.

| # | Method + path | Auth | Notes |
| --- | --- | --- | --- |
| 234 | `POST /api/v1/learning/deeptutor/question-view` | **human only** | Reads a limited question view for a specified Document snapshot. It neither authorizes nor invokes DeepTutor. Ordinary Document reads and exports may still contain the answer; this view is not workspace-wide answer secrecy. With optional `review_attempt` containing the activity, attempt and client event IDs, returns the fixed reference and explanation only when the stored submitted result and completed local grading evidence bind the same question snapshot. The review reads existing state without scheduling or scoring. |
| 235 | `POST /api/v1/learning/provider-activities` | **human only** | Creates an activity bound to the supplied material snapshot, provider/version and question identity. A new DeepTutor 1.7.1 activity requires its material-bound grant; OpenMAIC 1.3.0 uses a null grant. An identical existing activity returns a duplicate; a changed request under the same ID conflicts. |
| 236 | `GET /api/v1/learning/provider-activities/{activity_id}` | **human only** | Reads the activity and up to 100 attempts; `after_attempt_id` is an optional cursor. Provider identity and ordinary client-submitted result remain unverified claims. An attempt that has a durable grading claim also carries a read-only `grade_disposition` object (`state`, and `dispatched_at_unix` when a dispatch second was recorded). It never launches, retries or changes a claim. |
| 237 | `POST /api/v1/learning/provider-activities/{activity_id}/attempts` | **human only** | Starts or re-reads an attempt by `attempt_id`. Admission and pending retry check the material and applicable grant; a pending attempt from an earlier restore epoch cannot be resumed. |
| 238 | `POST /api/v1/learning/provider-activities/{activity_id}/attempts/{attempt_id}/submit` | **human only** | Records a caller-declared answer, `provider_correct`, self-report and optional rating. The ordinary submit does not invoke the provider grader or establish independent mastery; it is not an FSRS review. |
| 239 | `POST /api/v1/learning/provider-activities/{activity_id}/attempts/{attempt_id}/cancel` | **human only** | Records cancellation by `client_cancel_id`; the returned provider stop state is `unknown`, not proof that a provider process stopped. |
| 253 | `GET /api/v1/learning/provider-activities/{activity_id}/attempts/{attempt_id}/answer-draft` | **human only** | Reads a pending OpenMAIC draft bound to the workspace, restore epoch, activity, attempt, material and question version. Before any save, returns revision 0 and null values. |
| 254 | `PUT /api/v1/learning/provider-activities/{activity_id}/attempts/{attempt_id}/answer-draft` | **human only** | Saves that draft with `binding`, `expected_revision`, `request_id` and `values`. Retrying an acknowledged payload returns its revision. A concurrent update returns 409. Successful submission or cancellation clears the draft. Saving requests no model and creates no score or review. |
| 240 | `POST /api/v1/learning/deeptutor/practice-import` | **human only** | Text-worker launch only; request body at most 65,536 bytes. Core prepares from an existing source and material snapshot, invokes the private practice worker, and rechecks the bound request and cancellation at commit before returning a limited view. Ordinary local import does not require a provider grant; this route is not automatic grading or a model call. |
| 245 | `POST /api/v1/learning/deeptutor/question-turn` | **human only** | Formal native operation `learning_deeptutor_question_turn` accepts only `{body: object}` and uses this fixed POST route (300 s finite host timeout). Text-worker launch only; request body at most 65,536 bytes. Body `{create_request_id, material:{document_id,version,content_sha256}, requirement, model?}`. Core freezes one currently valid deeptutor grant snapshot for exactly that material and durably reserves the request in the existing workspace_meta before any worker/model stage; each new stage and the final commit recheck that same grant, material, workspace/restore epoch and execution token. It captures DeepTutor 1.7.1's single-question prompt through the pinned private worker, calls the declared loopback-only local text model (`course.openmaic.outline-model`, `timeout_s` 110 with a 120 s Core ceiling), and replays the reply through the same worker. Only a `CANDIDATE` is persisted, as an ordinary candidate Document whose attributes record `generation_route: deeptutor_question_turn_local_model`, `model_call: INVOKED`, the model identity and reply digest, the capture prompt digest, the material snapshot, `response_origin: LOCAL_MODEL_UNVERIFIED`, `human_review_required: true`, `active_content_executed: false`, `rendering_authorized: false` and `answer_secrecy: not_established`. First completion returns `201`; a completed repeated `create_request_id` returns `200` and the stored candidate without rerunning the model or worker, including older completed Documents without a claim. An unfinished/failed/unknown/corrupt durable claim refuses the same ID with `409`; different content under the same ID also answers `409`. Claim refusal distinguishes prior execution as UNVERIFIED and current invocation as worker/model not invoked. DISPATCHED means recorded dispatch intent with unresolved outcome, not proof the process is still alive. All failures report `retryable:false`; there is no timeout release or automatic same-ID retry. Candidate and COMPLETED are committed atomically. HTTP cancellation closes publication under the same gate as commit and preserves the execution barrier; capture/replay and the request-scoped local model worker receive cancellation. Child wait and output-drain observations are bounded; uncertain cleanup retains UNKNOWN and private staging and may leave a detached reaper. The shared model service is not stopped; this is not a strict all-resource cleanup guarantee. Explicit user cancellation uses the separate fixed cancel route below; the original generation call remains distinct and its request ID is never released. Model failures stay named: `MODEL_UNAVAILABLE`→`503`, `MODEL_TIMEOUT`/`NO_FINAL_ANSWER`→`504`, `MODEL_REJECTED`/`INVALID_MODEL_OUTPUT`→`422`; worker `UNAVAILABLE`→`503`, `INVALID_REQUEST`/`REJECTED`→`422`, and no failure writes a partial candidate. It does not grade, start an activity/attempt or establish answer secrecy. |
| R245 | `POST /api/v1/learning/deeptutor/question-turn/status` | **human only** | Exact original request body, at most 65,536 bytes. Read-only status: request ID/SHA, NOT_FOUND/DISPATCHED/FAILED/UNKNOWN/COMPLETED and nullable fixed result Document snapshot; current invocation worker/model flags are false. Does not select a new grant, execute a provider or release a claim. DISPATCHED is unresolved intent, NOT_FOUND is absence of a record, neither proves provider liveness or safe replay. Corrupt records answer 409 unresolved; changed payload answers 409 conflict. Native operation `learning_deeptutor_question_turn_status` has a 30 s ceiling. |
| R246 | `POST /api/v1/learning/deeptutor/question-turn/cancel` | **human only** | Exact original request body and 65,536-byte bound. The status projection additionally returns `cancel_requested` and `provider_stop_state:UNKNOWN`. DISPATCHED becomes durable UNKNOWN and true; existing UNKNOWN is idempotent true; NOT_FOUND/FAILED/COMPLETED return false. True acknowledges a publication barrier, never provider stop or permission to retry. The same Store writer and per-request publication gate order cancellation against final commit. A bounded 64-entry registry signals only the matching active request; absence after restart still preserves the durable barrier. Corrupt identity/restore/owner yields 409 unresolved, changed payload 409 conflict; no new grant is selected or consumed. Native operation `learning_deeptutor_question_turn_cancel` has a separate 30 s ceiling and can run while the 300 s generation bridge is pending. |
| 247 | `POST /api/v1/learning/deeptutor/question-candidates/accept` | **human only** | Formal native operation `learning_deeptutor_question_accept` accepts only `{body: object}` and uses this fixed POST route (30 s finite host timeout). Text-worker launch only; request body at most 65,536 bytes. Body `{create_request_id, candidate:{document_id,version,content_sha256}, correct_answer, explanation?, question_text?}`. Core reads one current question-turn candidate and turns it into an ordinary graded-question Document only when the caller supplies the answer key: `correct_answer` must be one of the candidate's options, the model's own answer is never reused as the key, and the acceptance record (`archeaxis_deeptutor_question_acceptance`) keeps the candidate snapshot, generation route and model reply digest. The new Document carries the ordinary `archeaxis_deeptutor_question` contract and is revalidated through the same read path the grading chain uses, so a `question_view` hides the key and explanation. A repeated `create_request_id` answers `201` with `duplicate: true` and the same Document; a changed candidate or content answers `409`, an unaccepting shape `422`, a missing candidate `404`. It does not grade, start an activity or establish provider identity or mastery. |
| 246 | `POST /api/v1/learning/deeptutor/teaching-feedback` | **human only** | Formal native operation `learning_deeptutor_teaching_feedback` accepts only `{body: object}` and uses this fixed POST route (95 s finite host timeout). Text-worker launch only; request body at most 131,072 bytes (the donor worker's own 128 KiB input bound). Body `{create_request_id, session_id, turn_id, profile?:{document_id,version,content_sha256}, current_message, objective_ids, focus_objective_id, updates, include_history}`. Core reads the named candidate Document as the base profile snapshot (no profile means the donor's empty default), runs the pinned DeepTutor 1.7.1 teaching-rules worker exactly once, and persists the resulting profile and guidance as an ordinary candidate Document whose attributes record `generation_route: deeptutor_teaching_feedback_donor_rules`, `model_call: NOT_INVOKED`, `response_origin: DONOR_RULES_UNVERIFIED`, the base snapshot, the worker document verbatim, `human_review_required: true`, `active_content_executed: false`, `rendering_authorized: false` and `independent_mastery: not_established`. A repeated `create_request_id` reads the stored candidate without rerunning the worker; different content under the same ID, or a stale base snapshot, answers `409`. Worker failures stay named: `UNAVAILABLE`→`503`, `INVALID_REQUEST`→`422`, and no failure writes a partial candidate. It writes no activity, attempt, review or mastery and establishes no evidence authentication; the profile is a reviewable candidate, not a validated learner state. |
| 242 | `POST /api/v1/learning/deeptutor/practice-grade` | **human only** | Text-worker launch only; request body at most 32,768 bytes. Core reserves the exact client event and attempt together, rechecks both material grants, attempt state and restore epoch, runs the fixed private DeepTutor 1.7.1 grader, and persists an observed result — including `provider_correct = null` as an unscored terminal observation — or refuses. Interrupted or indeterminate worker outcomes are recorded `UNKNOWN` and are never retried automatically. A retry of the same event after the recorded dispatch second plus the 60-second grading budget and a 30-second margin finalizes a stale `DISPATCHED` claim as `UNKNOWN` before admission; it is never relaunched, and a claim without a recorded dispatch second is not proven stale and is left unchanged. Additionally, Core startup finalizes `DISPATCHED` claims whose recorded second is older than the 150-second maximum budget plus margin once, because a restarted process has no live bridge from the previous one; younger dispatches and damaged or trust-unproven metadata are left untouched, and this never relaunches a worker. A duplicate event with a committed receipt replays its stored receipt. This is an observed provider result, not an independent mastery or learning-improvement claim. |
| 243 | `POST /api/v1/learning/deeptutor/practice-grade/reconcile` | **human only** | Explicit operator trigger for the same terminal-only reconciliation, with no request body. A `DISPATCHED` claim whose recorded dispatch second is older than the 150-second budget plus margin becomes terminal `UNKNOWN`; younger claims, claims without a recorded second and damaged metadata are left unchanged. It never starts, re-sends or retries a worker, and repeating it is a no-op once claims are terminal. The response (`archeaxis.grade-dispatch-reconcile/v1`) reports `window_seconds` and `abandoned`/`recent`/`skipped` counts of this call only, with `worker_relaunches: 0`; the Core also runs this same bounded sweep every five minutes. `UNKNOWN` stays terminal: only a new attempt or client event can ask again. |
| 244 | `POST /api/v1/courses/openmaic/package-projection` | **human only** | Read-only projection over already persisted OpenMAIC scene candidate Documents; body `{document_ids}` at most 65,536 bytes with 1–64 unique bounded IDs. It reports `scene_count`, `by_scene_type`, `playable_scene_count`/`not_playable_scene_count`/`unknown_scene_count` and `all_playable`, per-scene recorded `lossless`/`omitted_field_count`/`unsupported_count`, plus fixed `server_validation: NONE`, `renderer_executed: false`, `rendering_authorized: false`. Quotes only the recorded projection and render reports, rechecked against the persisted scene: a legacy v1 candidate, an edited report, a non-candidate Document or a missing ID is reported as playability unknown rather than guessed. It parses no course payload, renders nothing, rejects no course and writes nothing. The response (`archeaxis.openmaic-course-package-projection/v1`) is not a claim that a multi-scene course is complete or runnable.  Recorded scene rows include document_version and document_content_sha256, binding a later fixed-version reader despite concurrent edits. The optional source_snapshot contains only document_id, version and content_sha256 from the original frame and matching worker receipt, or null when not corroborated. This list hint grants no access. The reader checks the selected scene and material again. Native `course_openmaic_package_projection` is a bounded read-only operation; the product reader separately admits text/quiz and inert narration/focus, never HTML execution. |
| 15 | `POST /api/v1/learning/items/{item_key}/references` | any token | Links an accepted knowledge id. **No actor guard** — a machine principal may call it. |
| 17 | `POST /api/v1/learning/items/{item_key}/assessment` | any token | Body `{knowledge_id}`. **No actor guard.** Returns `assessment_id` + `knowledge_version`. |
| 16 | `GET /api/v1/learning/items/{item_key}/assessment` | any token | Latest assessment. It carries `knowledge_state` (the separated `status`/`active`/`currentness`/`superseded_by`/`successor_count`/`valid_to` view of the revision it bound) beside `knowledge_id`/`knowledge_version`, because an assessment binding is not evidence that the revision is still current. |
| 12 | `POST /api/v1/learning/reviews` | **human only** | Body `{item_key, client_event_id, exposure_id?, assessment_id, knowledge_version, answer, correct, rating?, now?}`. `rating` is a **number**, not a label, and is optional. `assessment_id` is required **whenever `answer` is submitted**, and `knowledge_version` must equal the one the assessment reports or the Core answers `400`. `client_event_id` is the idempotency identity — retry replays the original receipt. Machine → `403`. Never falls back to the placeholder ladder. The response carries `mastery_projection`. |
| 11 | `POST /api/v1/learning/events` | **human only** | Legacy keyed path. With no `schedule_state`, authority is `placeholder_ladder` and `next_review` is `null`. With `schedule_state`, the reused FSRS worker decides. Machine → `403`. |
| 13 | `GET /api/v1/learning/events/{item_key}` | any token | Event history. Each `references` row reports the revision the item was built from as an immutable identity plus `active`, `status`, `currentness` (`current`/`superseded`/`not_current`/`unavailable`), `superseded_by`, `successor_count` and `valid_to`; a superseded revision stays named and is never rewritten to the successor. |
| 14 | `GET /api/v1/learning/items` | any token | Queue; one latest deadline per item. |
| 18 | `GET /api/v1/learning/items/{item_key}/state` | any token | Learner state + a **fixed** `machine` block (§4). Its `learner.references` rows carry the same separated identity/`currentness` view as the event history. |

### Machine loop

Current G4 contract updated on 2026-10-03; implementation: `crates/archeaxis-api/src/runtime/colearning.rs`.
Current synthetic journey stages: **28**. Historical receipts below retain their tested counts.
Current local readback (2026-10-03): **28/28 stages ran**, `chain_stages_verified: true`, `validation_errors: []`, `ok: true`, `evidence_level: SYNTHETIC`, `real_m0_verified: false`. Receipt: `.project-local/runs/2611ed9ca1/c754e3f67b64/artifacts/m0loop/169af82a95be4093b655bc6873611a71/m0-loop-receipt.json` under the common repository. 2026-10-24 引用核验：该 2026-10-03 运行目录未保留，回执字节不可读取；此行只保留历史测试结论，不构成当前验收，也不是可点击的当前证据。 This is a local dirty-tree run, not exact-SHA CI, a deployed Green, or a human acceptance receipt. The synthetic worker now exercises R8/R10/R11 and preserves a shared answer_id through correction and retest.
A successful model process leaves evaluation `unmeasured`; it does not prove answer correctness.

| # | Method + path | Auth | Notes |
| --- | --- | --- | --- |
| 19 | `POST /api/v1/machine/tasks` | **machine only** | Body `{task_id, conditions, knowledge_version, method_version, tool_version, model_version, scope, outcome, failure?, retest_of?}`. `outcome` ∈ `succeeded`/`failed`/`unmeasured`. Receipts are immutable. The `runtime.` scope prefix is Core-owned and rejected here (`403`). Human → `403`. |
| 20 | `GET /api/v1/machine/tasks/{task_id}` | any token | Readback projection; Core runtime receipts carry the serialized original response in `conditions`. |

### Courses (General)

| # | Method + path | Auth | Notes |
| --- | --- | --- | --- |
| 241 | `POST /api/v1/courses/openmaic/scenes` | **human only** | Text-worker launch only; request body at most 262,144 bytes. An existing matching candidate may be returned without invoking the worker; a new candidate requires the configured, enabled provider and checks its admission generation and source snapshot before commit. The result requires human review and does not authorize rendering or establish answer secrecy. |
| 245 | `POST /api/v1/courses/openmaic/outlines` | **human only** | Offline outline replay only; body `{create_request_id, request}` at most 262,144 bytes. `request` is exactly `archeaxis.openmaic-outline-replay/v1` (`schema`, `request_id`, `requirement`, `source_text`, `reply`) with `reply` either `{kind: synthetic_error}` or `{kind: synthetic_response, value}`; the 1–30 emitted outlines must be `slide`/`quiz` with bounded id, title, description and key points. No model and no network are invoked. The outline worker is the sibling `outline-replay-worker.mjs` of the configured scene script; a missing sibling is `503`. An identical `create_request_id` replays the stored candidate without running the worker, and changed content under the same ID is `409`. A new candidate persists the exact request frame, its SHA-256 and the worker reply as an ordinary Document whose `response_origin` is `CALLER_DECLARED_UNVERIFIED`, `model_call` is `NOT_INVOKED`, `active_content_executed`/`rendering_authorized` are `false` and `human_review_required` is `true`. A non-candidate worker outcome is `422` carrying the worker's own `status`/`reason` and its recorded `differences`/`transformations` rule names (kind, entry index and field names; no reply text crosses the route); this is not an executable or render-authorized course. |
| 246 | `POST /api/v1/courses/openmaic/outlines/generate` | **human only** | Local-model generation; body `{create_request_id, requirement, source_text, model?, source?}` at most 262,144 bytes. When `source` is supplied, Core reads its exact `{document_id, version, content_sha256}` snapshot, requires byte-identical `source_text` before dispatch, and saves the reference in `request_frame.source`. A mismatched snapshot or projection returns 409. No caller-supplied reply exists: Core captures the donor prompts through the Node outline worker (`stage: capture`, `PROMPT_CAPTURED` + prompt binding), dispatches the declared Python capability `course.openmaic.outline-model` (loopback-only local model; an unregistered or disabled capability is `503` naming the reason, never a fabricated reply), then replays the model text with the captured binding (`stage: replay`). Only a replayed `CANDIDATE` persists, reusing the same Document writer; the stored attributes record `generation_route: local_model`, `model_call: INVOKED`, `model`, `model_reply_sha256`, the prompt binding (`input_sha256`, `system_sha256`, `user_sha256` and the donor/bundle digests) and the exact capture/replay frames, while `response_origin` is `LOCAL_MODEL_UNVERIFIED`, `human_review_required` stays `true` and `active_content_executed`/`rendering_authorized` stay `false`. A repeated `create_request_id` reads the stored candidate without re-running the prompt, the model or the worker; changed content under that ID is `409`. Failures are named per stage: `MODEL_UNAVAILABLE` is `503`, `MODEL_TIMEOUT`/`NO_FINAL_ANSWER` are `504`, `INVALID_MODEL_OUTPUT` and every non-candidate replay outcome (`BINDING_MISMATCH`, `INVALID_RESPONSE`, `UPSTREAM_FAILURE`, …) are `422` with the worker's own `status`/`reason` and its recorded `differences`/`transformations` rule names (kind, entry index and field names; no reply text crosses the route), and no stage writes a partial candidate. |
| 248 | `POST /api/v1/courses/openmaic/outlines/generate-interactive` | **human only** | Local-model interactive-mode outline generation; body `{create_request_id, requirement, source_text, model?, source?}` at most 262,144 bytes. When `source` is supplied, Core reads its exact `{document_id, version, content_sha256}` snapshot, requires byte-identical `source_text` before dispatch, and saves the reference in `request_frame.source`. A mismatched snapshot or projection returns 409. Core renders the donor `interactive-outlines` prompt through the private adapter (`stage: capture`, `PROMPT_CAPTURED` with an `archeaxis.openmaic-interactive-outline-binding/v1` binding), dispatches the same declared `course.openmaic.outline-model` capability as the standard route, then replays the model text through the same adapter (`stage: replay`). Only a replayed `CANDIDATE` persists, as one inert Document under `archeaxis_openmaic_interactive_outline_generate_candidate` with `generation_route: local_model_interactive_outline`, `model_call: INVOKED`, the model and prompt identities, the exact capture/replay frames, `response_origin: LOCAL_MODEL_UNVERIFIED`, `human_review_required: true` and `active_content_executed`/`rendering_authorized` `false`. Admitted outlines are `slide` or ordinary `interactive` scenes (`simulation`/`diagram`/`code`/`game`/`visualization3d`) with bounded widget outlines; `procedural-skill`, quiz/pbl entries, object-form diagram nodes and unknown fields are refused with `UNSUPPORTED_OUTPUT`. A repeated `create_request_id` reads the stored candidate without rerunning the prompt, the model or the adapter; changed content under that ID is `409`. Stage failures keep the worker's own status and its recorded `differences`/`transformations` rule names (kind, entry index and field names; no reply text crosses the route) (422 for an unadmitted reply, 503 for an unavailable provider or model, 504 for a model timeout), and no stage writes a partial candidate. |
| 247 | `POST /api/v1/courses/openmaic/scenes/generate` | **human only** | Outline-to-scene generation; body `{create_request_id, outline_document_id, outline_index, source, model?, outline?}` at most 262,144 bytes. `source` and optional `outline` use `{document_id, version, content_sha256}`. Core returns 409 before dispatch if the supplied outline reference differs from the selected candidate or the scene source differs from the source stored by a pinned outline. Core reads the current persisted outline candidate (any outline route's Document), requires `candidate_document_status` current, and dispatches on the selected outline's `type`: `slide` runs the slide chain, `quiz` runs the quiz chain and `interactive` runs the interactive chain; any other type is `422` with `refusal.reason: UNSUPPORTED_OUTLINE_TYPE` and is never rewritten into another kind. The response keeps the same envelope and adds `scene_route` (`slide`, `quiz` or `interactive`) naming the dispatched chain; a repeated `create_request_id` reads the stored candidate without running any stage; changed content under that ID is `409`. A missing fixed sibling script names the stage it belongs to in a `503`, and no stage failure writes a partial candidate. **Slide chain**: donor `slide-prompt-worker.mjs` (`include_private: true`, prompt digests recorded), the declared local model (`course.openmaic.outline-model`, `timeout_s` 110 with a 120 s Core bound; a missing/disabled route is `503`, `MODEL_TIMEOUT`/`NO_FINAL_ANSWER` are `504`), donor `slide-reply-worker.mjs` (a `QUARANTINED`/`REJECTED` receipt is `422` with the worker's own `status`/`reason` and its recorded `differences`/`transformations` rule names (kind, entry index and field names; no reply text crosses the route), never repaired), donor `slide-normalize-worker.mjs`, and the existing `course.openmaic.scene-build` builder; its attrs record `derived_metadata` (`generation_route: outline_slide_local_model`, `model_call: INVOKED`, `model`, `model_reply_sha256`, the prompt binding's `system_sha256`/`user_sha256`, `outline_document_id`, `outline_index`, `reply` and `normalize` stage summaries). **Quiz chain**: the donor `quiz-replay-worker.mjs` capture stage (`PROMPT_CAPTURED` + prompt binding including the outline/quiz manifest, excerpt, npm, worker and guard digests), the same declared local model, the adapter's replay stage (a non-candidate is `422` with the worker's own `status`/`reason` and its recorded `differences`/`transformations` rule names (kind, entry index and field names; no reply text crosses the route); a donor-repaired non-exact JSON is admitted only after the same bounded structural checks and records `exact_json_output: false` with `UPSTREAM_JSON_REPAIRED`/`UPSTREAM_NORMALIZATIONS_UNRECONSTRUCTED`), then the existing scene builder; its attrs record `derived_metadata` (`generation_route: outline_quiz_local_model`, `model_call: INVOKED`, model/reply hashes, the prompt binding digests, `outline_document_id`, `outline_index`, and the `replay` summary). **Interactive chain**: donor `interactive-prompt-worker.mjs` over the selected outline's widget (`include_private: true`), the same declared local model, donor `interactive-normalize-worker.mjs` (three extraction strategies; classic inline scripts are compiled but never executed; a reply without an HTML document is `422` `INVALID_MODEL_HTML`; the donor post-processor rewrites library URLs and injects KaTeX), and the existing scene builder whose content is `{html, widgetType}` with empty `actions`; its attrs record `derived_metadata` (`generation_route: outline_interactive_local_model`, `model_call: INVOKED`, `widget_type`, `html_execution: NOT_PERFORMED` and the prompt/normalize summaries). All three chains persist only through the existing v2 scene Document, with `response_origin: LOCAL_MODEL_UNVERIFIED`, `human_review_required: true` and `active_content_executed`/`rendering_authorized` `false`; the interactive render contract reports `playable: false` because this backend neither executes nor serves the HTML. |
| R16 | `POST /api/v1/courses` | **human only** | Stores a course the caller supplies through the `course.general` donor worker. A machine principal is refused, and a malformed body is refused before a write. Asserted by `crates/archeaxis-api/tests/contract_general_course.rs`. |
| R17 | `POST /api/v1/courses/from-knowledge` | **human only** | Builds a candidate course from **active accepted** canonical knowledge that carries an anchor. The Core re-checks the worker's manifest against the canonical knowledge and answers `502` when the worker rewrote the body, id or title, so a tampered lesson never reaches the store. Knowledge without an anchor is refused rather than guessed. Asserted by `contract_general_course.rs`. |
| R18 | `GET /api/v1/courses/{id}` | any token | Course readback. Each binding reports `stale` plus its `knowledge_state` (`status`, `active`, `currentness`, `superseded_by`, `successor_count`, `valid_to`), so a stale course says which knowledge changed and what replaced it; the historical `knowledge_id` is never rewritten to the successor. |
| R19 | `POST /api/v1/courses/{id}/render` | any token | Renders the stored course. |
| 261 | `POST /api/v1/courses/{id}/lesson-snapshot` | **human only** | Explicitly capture one noninteractive native lesson for a current single-source candidate. Supply only `workspace_id`, `restore_epoch`, `artifact_id`, `knowledge_id`, `source_id` and `source_revision`. Core requires enabled `course.general`, verifies the accepted knowledge and source binding, and reuses a matching snapshot. A first capture invokes the render worker and rechecks the binding before committing up to 1 MiB. The derived lesson still requires human review. |
| 262 | `POST /api/v1/courses/{id}/lesson-snapshot/read` | **human only** | Send the same six fields. Core independently verifies the stored identity and digest without invoking a worker. A valid binding with no saved lesson returns `summary_only` with a null lesson. A verified snapshot returns `saved`, `snapshot_sha256` and `stale`. Superseded knowledge can retain historical access. Rejection, retirement or expiry blocks lesson access. An unknown course returns 404 and a mismatched pin returns 409. |

### 3.1. 2026-10-21 successor: durable folder batches and explicit public research

Current-source boundary check commands (local execution and exact-SHA CI remain separate evidence):

```text
cargo test -p archeaxis-api --test ingest_batches_api --offline
cargo test -p archeaxis-api --test public_research_api --offline
```

These checks cover the current successor API fixtures and guards; listing a command is not a PASS receipt and does not replay external queries. Use the project canonical `scripts/runtime/dev.py` → `scripts/ci/cargo_test.bat` wrapper on Windows; runtime receipts retain their own tested source identity.

These ten method/path additions are current source declarations. They do not relabel
the historical `OBSERVED` receipts or establish a new installed-runtime qualification.
All requests retain the production launch-token authentication in §2. Rust Core remains
the sole business writer; the worker cannot write the workspace database.

| # | Method + path | Auth | Notes |
| --- | --- | --- | --- |
| R201 | `GET /api/v1/ingest-batches` | any token | Query `{cursor?, limit?}`; `limit` 1..200, default 200. Returns `archeaxis.ingest-batches/v1`, current workspace/restore identity, durable batch summaries and `next_cursor`. No directory traversal or job execution. |
| R202 | `POST /api/v1/ingest-batches` | any token | Strict body `{workspace_id, restore_epoch, batch_id, folder_label, expected_members, members}`; each member is `{ordinal, relative_path, byte_length, disposition}`. Returns `archeaxis.ingest-batch/v1` with registered count, `complete`, member page and `next_ordinal`. Registers at most 200 members per request toward a fixed 1..10000-member manifest; identical members replay, conflicting manifest identity or membership is `409`. |
| R203 | `GET /api/v1/ingest-batches/{batch_id}` | any token | Query `{after_ordinal?, limit?}`; reads an ordinal page and current workspace/restore identity. Returns persisted source revision and job linkage plus each job's current state; missing batch/member is `404`. |
| 250 | `GET /api/v1/ingest-batches/{batch_id}/members/{ordinal}/siyuan-blocks/{native_block_id}/assets` | any token | Lists attachment references for an already converted native block in the selected batch. Resolved references carry their original source identity and checksum. See §38. |
| 255 | `PUT /api/v1/ingest-batches/{batch_id}/members/{ordinal}/relations` | **human only** | Applies a connected Markdown member's incoming editor and WikiLink projection together using `vault_pull`. See §30 for the document, source and restore bindings. |
| 256 | `PUT /api/v1/ingest-batches/{batch_id}/documents/{document_id}/vault-relations` | **human only** | Applies the connected Vault update for a Document added after the original manifest. Requires `vault_pull` and checks the source origin and fixed v1 Document. See §30. |
| 251 | `POST /api/v1/courses/openmaic/pptx-visual-import` | **human only** | Accepts `{create_request_id,source:{source_id,sha256}}` for a preserved PPTX of at most 8 MiB. HTTP body limit is 8,192 bytes. The fixed native operation `course_openmaic_pptx_visual_import` accepts `{body}` with a 1,024-byte body and 110 s transport timeout. Core runs the app-local OpenMAIC importer worker with a 90 s deadline. The worker projects up to 64 ordered slides as bounded text boxes and tables with geometry and loss reports. Core checks the source, request, importer identity and active provider generation. The result `archeaxis.visual-pptx-course-persistence/v1` returns `{status,document,projection:{source_id,sha256},worker_invoked}`. The owned course document and the JSON CAS projection commit together. A completed retry returns the same document and projection without starting a worker. An unavailable provider returns 503, an unprojectable input returns 422 and a conflicting binding returns 409. The original remains available on refusal. Reopen uses document and original GETs for both bound objects. The visual view renders plain text and cells and records omitted media, formatting, notes and merges as applicable. |

**Visual PPTX embedded-image profile.** The request may specify `profile: "embedded-images/v1"` with the profile-bound deterministic request ID. The importer emits bounded PNG/JPEG attachments, placement, rotation, flips and rectangular crop. The private worker response is capped at 2 MiB for this operation. Core stores at most 32 verified images with 1 MiB aggregate original image bytes and persists a digest-only projection plus local source bindings. Existing requests without the profile retain the text/table projection. The editor consumes the images as local Blob URLs after verified source reads.

**Visual PPTX chart profile.** The request may specify `profile: "embedded-images-and-charts/v1"` with its deterministic request ID. The worker checks chart relationships, positions and cached data against the preserved OOXML before admitting regular single-plot bar and column charts. A chart stores ordered categories (up to 50), series (up to 8) and bounded finite values. Unsupported or incomplete chart shapes appear in the loss report. Chart names and values participate in document search. Chart data is included in the fixed JSON projection and shares the existing read-only and portable exchange routes. The previous profiles remain readable.

**Visual PPTX media profile.** The classroom now requests `profile: "embedded-media-and-charts/v1"` for new imports, retaining the previous profiles for reopening. This profile adds locally embedded MP4 video, MP3 audio and supported 16-bit mono PCM WAV. The worker checks that admitted bytes match a local OOXML media part. The fixed projection records placement and hashes, with a separate JPEG poster hash where available. Core binds the original media bytes to the saved document under `media` and the poster under `images`. The learner starts playback with the local media controls. Links and unsupported elements remain in the preserved original with a loss entry.

| R204 | `POST /api/v1/ingest-batches/{batch_id}/imports` | any token | Strict body `{workspace_id, restore_epoch, ordinal, expected_sha256, content_base64}`. Requires a complete manifest and executable member; decoded bytes must match declared length and SHA. `202` returns `archeaxis.ingest-member-import/v1` with `source_id`, `sha256`, `duplicate`; original source import and member linkage commit together. |
| R205 | `POST /api/v1/ingest-batches/{batch_id}/jobs` | any token | Strict body `{workspace_id, restore_epoch, ordinal, source_id, source_revision, kind}`. Exact persisted source binding and supported kind required; `202` returns `archeaxis.ingest-member-job/v1`, durable `job_id` and current `state`. This enqueues only; it does not execute or prove conversion. |
| R206 | `POST /api/v1/research/public/search` | **human only** | Strict body `{request_id, workspace_id, restore_epoch, query, families, limit, purpose, egress_grant, community_site?}`. `query` is explicit public text: Rust-trim non-empty, at most 1000 Unicode code points and 4000 UTF-8 bytes, no C0/C1 controls (U+0000-U+001F, U+007F-U+009F) and no lone UTF-16 surrogates; legal leading/trailing/interior Unicode White_Space is kept. Unique `families` are `encyclopedia`, `community`, `research` (1..3); `limit` 1..3. Every new request identity also requires `purpose` (free-form bounded reason: nonblank, equal to its own Rust trim, at most 128 UTF-8 bytes, no C0/C1 controls or lone surrogates; legal interior whitespace allowed) and `egress_grant` (`eg_` + 32 lowercase hex from R275, bound to this exact plan/purpose/current scope); missing `purpose`/`egress_grant` is `403 public_query_egress_required` before any run row or worker. Invalid query/purpose/plan is `422 public_query_bounds` (the search route validates the request before egress admission); returns durable `archeaxis.public-research-receipt/v1` with channel outcomes or explicit failure/unknown state. |
| R207 | `POST /api/v1/research/public/read` | **human only** | Strict body `{workspace_id, restore_epoch, request_id}`. Reads the frozen persisted receipt; unfinished executions read as `unknown`. It never retries a query or infers provider termination. |
| R208 | `POST /api/v1/research/public/list` | **human only** | Strict body `{workspace_id, restore_epoch}`. Returns `archeaxis.public-research-journal/v1`, at most 16 latest receipts and `scope: latest_requests_only`; this is a bounded journal, not a complete-history pagination promise. |
| R209 | `POST /api/v1/research/public/cancel` | **human only** | Strict body `{workspace_id, restore_epoch, request_id}`. Returns `archeaxis.public-research-cancel/v1`, `cancel_requested`, `execution_state: unknown`, `provider_stop_state: unknown`. Only a currently accepting request in the same restore epoch can receive cancellation; the response does not certify completed cleanup or remote stop. |
| R210 | `POST /api/v1/research/public/materialize` | **human only** | Strict body `{workspace_id, restore_epoch, request_id, family, hit_id}`. Selects an existing hit from a complete/partial frozen receipt, verifies its stored raw-source revision/bytes, and returns `archeaxis.public-research-selection/v1` with derived `reference`, `raw_reference`, representation and truncation. No new network request and `knowledge_admission: not_executed`; human knowledge review stays separate. |
| R275 | `POST /api/v1/research/public/egress-grants` | **human only** | Strict body `{workspace_id, restore_epoch, query, families, limit, purpose, destination, ttl_seconds, community_site?}`. Issues a one-time, revocable egress authorization bound to the exact query plan (`workspace_id`, `restore_epoch`, `query`, ordered `families`, `limit`, effective `community_site`, `purpose`, fixed `destination: "public_research"`) and to a Core-clock deadline (`ttl_seconds` 1..=3600). `201` returns `archeaxis.public-research-egress-grant/v1` with `grant_id` (`eg_` + 32 hex), `binding_sha256`, `issued_at`, `expires_at` (Unix seconds), `state: "granted"` and `request_id: null`. Only `destination: "public_research"` is accepted. Invalid destination/TTL/purpose is `422 public_egress_destination_unsupported` / `public_egress_ttl_invalid` / `public_egress_purpose_invalid`; an invalid query/plan is `422 public_query_bounds`; stale workspace/restore scope is `409 workspace_identity_or_restore_changed`; a malformed body is `422 public_egress_grant_body_invalid`; storage failure is `503 public_egress_grant_unavailable` / `public_egress_grant_write_failed` / `workspace_read_unavailable`. `query` and `purpose` follow the same R206 control/Unicode/UTF-8 bounds. Issuing a grant sends no query and starts no worker. Desktop finite command `public_research_egress_grant` accepts only `{body: …}` with those whitelisted fields and forwards the exact body; `url`, `endpoint`, `headers`, unknown fields, wrong types/lengths and unsupported destination/TTL are refused before any HTTP request. |
| R276 | `POST /api/v1/research/public/egress-grants/revoke` | **human only** | Strict body `{grant_id}`. Revokes a `granted` or `consumed` grant (`state: "revoked"`, `revoked_at`) and returns `200` with the `archeaxis.public-research-egress-grant/v1` record (`request_id` is the consumed query, if any; `consumed_at` is present only for a consumed grant). Revocation is monotonic: re-enabling `research.public` never revives a revoked grant. If the grant was consumed by a currently running request in the same restore epoch, its cancellation token is signalled, and a late result is refused again inside the publication transaction. Unknown/malformed grant id is `404 public_query_egress_unknown`; malformed body is `422 public_egress_revoke_body_invalid`; an unreadable or racing grant is `503 public_query_egress_unavailable` and a store callback failure is `503 public_egress_revoke_unavailable`. Revocation never alters old receipts. Desktop finite command `public_research_egress_revoke` accepts only `{body: {grant_id}}` with the `eg_` + 32 lowercase hex shape and forwards it unchanged. |

Batch recovery uses the persisted Core manifest, immutable source revision and linked job;
reads report the current `workspace_id` / `restore_epoch`, and every register/import/enqueue
write rejects an old identity with `409`. Member paths are relative slash-separated names,
not filesystem authority: absolute/drive/UNC/traversal/control/private-state names are refused,
hidden or excluded directories retain an explicit disposition, and members over 64 MiB are
`too_large`. A partial manifest cannot publish member bytes or schedule jobs. Register/import/
enqueue are atomic Store callbacks, not a long-running batch process. There is no batch cancel
route; actual conversion and its cancellation use the existing job execution/cancel routes.
Reopening a batch reads durable progress and must not auto-execute pending members or send
their bytes to an external provider. Invalid member/shape is `400` or extractor `422`,
identity/manifest/source conflict is `409`, and storage failure is `500`. Batch domain errors
are plain text. Public-research handler errors use JSON `{reason_code, knowledge_admission}`;
extractor failures retain Axum's extraction status/body rather than that handler envelope.

Public research has an independent egress boundary. Only the explicit query, selected
families and finite limit enter the launch-owned `research.public` worker; no document,
source/block/anchor text, caller URL, executable path, credential or model fallback is accepted
as search material. The registered worker uses the fixed Wikipedia/Stack Exchange/OpenAlex
public channels, with DBpedia Lookup as the Wikipedia fallback and Crossref as the OpenAlex
fallback for eligible failures. An optional launch-owned `ARCHEAXIS_PUBLIC_RESEARCH_PROXY`
uses an HTTP numeric-loopback route. The proxy accepts only the fixed provider endpoints,
including `https://lookup.dbpedia.org/api/search`. Both requests retain their channel-specific
outcome. A well-formed proxy CONNECT 502 or 503 retains an offline primary channel
with `network_unavailable`. A well-formed 504 uses `proxy_timeout`. These statuses
follow the existing cross-provider fallback rule. Authentication refusals, redirects
and invalid CONNECT responses retain their proxy error. A successful CONNECT still
requires a body-free response before TLS starts. Generic proxy/auth environment variables
are not inherited.
[Installed fallback evidence](AAOS-UI-FIRST-EXECUTION-20261009.md#installed-dbpedia-proxy-fallback) · [Three-family installed recovery](AAOS-UI-FIRST-EXECUTION-20261009.md#installed-three-family-research-gateway-restore)

**Per-query egress authorization (2026-12-25, B01 R6).** R206 `search` now also requires
`purpose` and `egress_grant` on every new request identity; the old body alone is refused `403`
with `{reason_code:"public_query_egress_required", knowledge_admission:"not_executed"}` before
any run row or worker exists. The grant is issued through R275 and is one-time: the admission
transaction compares the grant's binding hash with the exact plan, requires `state:"granted"`,
`now < expires_at` and the current scope, then writes `state:"consumed"` plus `request_id`
atomically with the pending run. Missing/unknown, wrong scope
(`public_query_egress_scope_changed`), wrong destination, wrong plan
(`public_query_egress_binding_mismatch`), revoked, consumed and expired grants are `403` with
`{reason_code, knowledge_admission}`; an unreadable grant record is `503`. The publication
transaction re-verifies the same grant after the worker returns: a revocation or expiry committed
while the query was running refuses publication (the durable receipt becomes `state:"failed"`,
`channels:null`, `reason_code` `public_query_egress_revoked` or `public_query_egress_expired`,
zero raw/derived sources), while earlier successful receipts remain readable. A terminal
request-id replay returns the stored receipt (`200`) without a new grant only because it performs
no new network I/O and starts no worker; R207 read, R208 list, R209 cancel and R210 materialize
keep their existing bodies and semantics and never require a grant. A legacy stored receipt whose
`request_json` has no `purpose`/`egress_grant` remains readable through R207/R208.

**Unified egress contract and finite Tauri commands (2026-12-25, B01 R3).** The grant
create/revoke bodies, the issued/revoked records, the `{purpose, egress_grant}` search
extension and the complete grant/revoke/search `{reason_code, knowledge_admission}` refusals (R4.1 below) are frozen
in `packages/contracts/v1/public-research-egress.schema.json` (Draft 2020-12; every object
is `additionalProperties:false`; `EgressGrantCreateRequest`, `EgressGrantIssued`,
`EgressGrantRevoked`, `EgressGrantRevokeRequest`, `EgressGrantRecord`,
`PublicResearchSearchEgressExtension`, `PublicResearchEgressRefusal`).
`scripts/contracts/generate_public_research_egress_contract.py` generates
`packages/contracts/generated/public-research-egress.ts` (types plus the strict
`assertPublicResearchEgressDto` validator; the header binds the source-schema SHA-256 and
`--check` detects drift). `purpose` is a bounded free-form reason, not an enumerated
vocabulary; the schema mirrors Core's nonblank/trim/no-control rules and the OpenAPI
128-character bound; R4.1 adds the explicit control/Unicode patterns and the
`x-aaos-max-utf8-bytes` / `x-aaos-well-formed-unicode` annotations enforced by the generated
validator. The OpenAPI
R206/R275/R276 entries carry `x-tauri-operation` and `x-contract-schema`.
The finite desktop commands are `public_research_egress_grant` and
`public_research_egress_revoke` (listed in `packages/contracts/v1/core-command.schema.json`
and the regenerated `CoreOperation` union), mapping to the unchanged R275/R276 paths. They
accept only `{body: …}` with the whitelisted fields; outer or body-level `url`, `endpoint`,
`headers`, extra keys, wrong types/lengths, unsupported destination/TTL and malformed grant
ids are refused before any HTTP request. `public_research_search` now preflights `purpose`
and `egress_grant` in the bridge: absent/null/blank is
`CORE_COMMAND_PUBLIC_RESEARCH_EGRESS_REQUIRED`, malformed is
`CORE_COMMAND_PUBLIC_RESEARCH_EGRESS_INVALID`, and other payload/plan violations are
`CORE_COMMAND_PUBLIC_RESEARCH_PAYLOAD_INVALID`; a refused command opens no connection and
calls no Core route. A valid body is forwarded unchanged with the existing 135 s bound.
R207/R208/R209/R210 keep their existing bodies and paths; R207 read, R208 list and R210
materialize still read old receipts/citations without any grant. Error codes are the
existing Core refusals: `public_query_egress_required`, `public_query_egress_unknown`,
`public_query_egress_scope_changed`, `public_query_egress_destination_mismatch`,
`public_query_egress_binding_mismatch`, `public_query_egress_revoked`,
`public_query_egress_consumed`, `public_query_egress_expired`,
`public_query_egress_purpose_invalid` (`403`) and `public_query_egress_unavailable` (`503`)
for search; `public_egress_grant_body_invalid`, `public_egress_destination_unsupported`,
`public_egress_ttl_invalid`, `public_egress_purpose_invalid`, `public_query_bounds` (`422`),
stale scope `workspace_identity_or_restore_changed` (`409`), and
`public_egress_grant_unavailable`/`public_egress_grant_write_failed` for grant creation;
`public_query_egress_unknown` (`404`), `public_query_egress_unavailable` (`503`) and
`public_egress_revoke_body_invalid`/`public_egress_revoke_unavailable` for revocation.
Evidence: `crates/archeaxis-api/tests/public_research_egress.rs` (real Core HTTP) and the
`core_bridge.rs` unit tests (bridge-level only; no real Tauri window), plus
`tests/contract/test_public_research_egress_contract.py` (`--check`, Node validator, Core
field/code alignment and command-name alignment). Core egress semantics and the route
inventory are unchanged; this slice adds no HTTP route.

**R4.1 control/Unicode/UTF-8 bounds and refusal alignment (2026-12-26).**
`EgressQueryText` and `EgressPurpose` in `public-research-egress.schema.json` (and the verbatim
copies embedded in `public-research-p05.schema.json`) no longer use `\S`, which matches NUL/C0/C1
characters and treats U+FEFF as whitespace. Their patterns explicitly reject C0/C1 controls
(U+0000-U+001F, U+007F-U+009F) and lone UTF-16 surrogates in every position, list the Unicode
White_Space set explicitly to mirror Rust `str::trim`, and end with `$(?!\n)` so Python `re`
(where a bare `$` also matches before a trailing newline) and JavaScript `RegExp("u")` agree.
The annotations `x-aaos-well-formed-unicode` and `x-aaos-max-utf8-bytes` (query 4000, purpose
128) are enforced by the generated DTO validators (`assertPublicResearchEgressDto` /
`assertPublicResearchP05Dto`) and by the extended Python contract validators; plain Draft
2020-12 validators ignore `x-*` annotations. Rust Core (`Request::validate`, `valid_purpose`)
and the Tauri preflight remain the runtime authority and were not changed: query is Rust-trim
non-empty, at most 1000 code points and 4000 UTF-8 bytes, no control; purpose equals its own
trim, is nonblank, at most 128 UTF-8 bytes, no control. Legal whitespace is accepted (for
example `"  spaced repetition  "`, interior U+00A0/U+3000, and U+FEFF which Rust does not
trim); all-whitespace and any control are refused. `PublicResearchEgressRefusal` is now the
exact 34-code union of the grant create (10), revoke (5) and search admission (26) handler
sets, adding `public_query_bounds`, `workspace_identity_or_restore_changed`,
`workspace_read_unavailable` and 12 other reachable grant/search codes that the earlier
19-code representative list omitted. It is a strict subset of `P05RefusalReasonCode` (49),
the seven-route authority. `read`/`list`/`cancel`/`materialize` refusals (for example
`public_query_not_found`, `public_hit_not_found`, `public_selection_bounds`) are covered only
by `P05Refusal`; consumers must not use the R3 envelope for those routes. Unknown reason codes
and `public_query_egress_not_admitted` (a durable failed-receipt reason only) are rejected by
both envelopes (fail-closed, never coerced to success). `public_query_egress_purpose_invalid`
stays in the 34-code union as a defensive domain-boundary code, but the search HTTP route
currently shadows it: `Request::validate` returns `422 public_query_bounds` for an invalid
purpose before egress admission. OpenAPI R206/R275/R276 carry the same patterns and
`x-aaos-*` extensions, and the R206 `request_id` regex is aligned with Core's `finite_id`
(no dot). No route, body field, status mapping or authorization rule changed; the route
inventory stays 190. Evidence: `crates/archeaxis-api/tests/public_research_egress.rs`
(`control_unicode_and_utf8_boundaries_are_refused_before_any_worker`), the `core_bridge.rs`
unit tests, and `tests/contract/test_public_research_egress_contract.py` +
`tests/contract/test_public_research_p05_contract.py`.

**Complete P05 consumer contract (2026-12-25, R4).** The full P05 public-research surface is
frozen in `packages/contracts/v1/public-research-p05.schema.json` (Draft 2020-12; every object
`additionalProperties:false`): R206 search (`P05SearchRequest` with required `purpose` and
`egress_grant`, plus `P05LegacyPublicResearchSearchReplayRequest` for Core's exact terminal
legacy replay), R207 read, R208 list, R209 cancel, R210 materialize, R275 grant create and R276
revoke, with the `P05ReceiptDto`/`P05JournalDto`/`P05CancelDto`/`P05SelectionDto` responses
(copied unchanged from `core-document.schema.json`), the R3 `Egress*` grant/revoke definitions
embedded verbatim and the complete `P05Refusal` handler refusal envelope (`P05RefusalReasonCode`,
49 real Core codes). R4.1 tightened the shared R3 egress definitions together with the embedded
P05 copies (control/Unicode/UTF-8 bounds and the 34-code grant/revoke/search refusal subset);
both schemas, their generated DTOs and both contract test files are regenerated and kept in
lockstep, with `--check` current.
`scripts/contracts/generate_public_research_p05_contract.py` generates
`packages/contracts/generated/public-research-p05.ts` (types plus the strict
`assertPublicResearchP05Dto`; the header binds the source-schema SHA-256 and `--check` detects
drift). The seven finite desktop commands are `public_research_egress_grant`,
`public_research_egress_revoke`, `public_research_search`, `public_research_read`,
`public_research_list`, `public_research_cancel` and `public_research_materialize`; all seven are
listed in `core-command.schema.json` and the generated `CoreOperation` union. The existing
preflight rules stay: grant/revoke/search accept only a single `{body: …}` key with their
whitelisted fields; `public_research_search` refuses a legacy/missing/malformed
`purpose`/`egress_grant` before any HTTP with
`CORE_COMMAND_PUBLIC_RESEARCH_EGRESS_REQUIRED` / `CORE_COMMAND_PUBLIC_RESEARCH_EGRESS_INVALID` /
`CORE_COMMAND_PUBLIC_RESEARCH_PAYLOAD_INVALID`; the old read/list/cancel/materialize commands
keep their body pass-through and fixed paths. **Grant → search order:** read the current
`ui_state_read` scope (refuse when `recovery_requires_confirmation`), issue a grant for the exact
plan (`public_research_egress_grant`), then send the same plan plus `purpose`/`egress_grant`
through `public_research_search`; a grant is one-time, bound to workspace / restore epoch / query
/ ordered families / limit / effective community_site / purpose / destination and to
`ttl_seconds` 1..3600, so any change needs a new grant. **Revocation and expiry:**
`public_research_egress_revoke` is monotonic; a revoked or expired grant refuses a new search
`403` (`public_query_egress_revoked` / `public_query_egress_expired`), a late worker result
becomes a failed receipt (`channels:null`) with that reason and zero sources, and re-enabling
`research.public` never revives the grant. Revoking a consumed grant signals cancellation of the
running request; the cancel response still reports `execution_state:unknown`. **Old history:**
R207 read, R208 list, R209 cancel and R210 materialize never need or consume a grant; old
receipts (including rows whose stored request_json has no `purpose`/`egress_grant`) stay
readable/listable/materializable, and cancel on a terminal request returns
`cancel_requested:false`. An exact terminal request-id replay returns the stored receipt with no
new grant, worker or network I/O; Tauri refuses the legacy replay body, so the desktop UI must
use read/list for old history. **Refusals vs receipts:** handler refusals are
`{reason_code, knowledge_admission:"not_executed"}` (403/404/409/422/503 as documented per
route), but malformed JSON, missing fields or unknown body keys on
search/read/list/cancel/materialize are Axum extractor rejections (plain 400/422, not that
envelope); grant/revoke map malformed bodies to `public_egress_grant_body_invalid` /
`public_egress_revoke_body_invalid`. `public_query_egress_not_admitted` is a durable
failed-receipt `reason_code` only, never an HTTP refusal. **UI boundary:** the desktop UI has not
yet been wired to create/revoke grants or to pass `purpose`/`egress_grant`; P05 UI linkage is
still pending (this contract does not claim it), and the current DOT search path is fail-closed
at the Tauri preflight until that wiring lands. Evidence: real Core HTTP capture in
`crates/archeaxis-api/tests/public_research_egress.rs` with
`tests/contract/fixtures/public_research_p05_core_capture.json`, and
`tests/contract/test_public_research_p05_contract.py` (schema, Node validator, `--check`, captured
responses and command alignment). No HTTP route was added or renamed; the route inventory stays
190.

The executor bounds JSON stdin to 16 KiB, stdout to 1 MiB and total execution to
90 seconds including admission; it drains stderr without exposing its body, rechecks the
capability decision and waits for its owned child on cancellation/timeout. Cleanup or task
uncertainty returns `503 public_query_result_unknown_retain_request`, retains the durable
pending request as `unknown`, and never publishes late JSON or fabricates stopped-provider
status. A terminal receipt may replay under its identical request id; a conflicting payload
or an unresolved prior execution is `409` and cannot silently repeat egress. Offline, empty,
limited, metadata-only and truncated channel results retain their explicit states; an empty
result is not proof of falsehood. Restore changes the execution fence: historical receipts
remain readable under fresh current scope, while an old epoch cannot execute or cancel a new
request. Fresh confirmation is required for new search after restore; read/list/materialize
do not restart historical queries. These declarations are checked by route/number maintenance
tests; behavioral qualification remains in `ingest_batches_api.rs`, `public_research_api.rs`
and the domain/worker/executor tests, not in the route count.

#### Sources in a Markdown research export

`GET /api/v1/documents/{id}/export?format=markdown` includes the saved research materials under **Evidence records**. Each material carries its reference. A cited Source also carries its pinned quote and anchor, with the stored position when the anchor matches that Source and revision. For a selection from a registered public search, the exporter looks up the original result in the saved search receipt and writes its HTTPS link and locator. Raw API snapshots and local sources retain their fixed identities. The lookup works offline. A research document with materials and no single backing Source uses its document ID, version and digest for its identity. [Windows research and course evidence](AAOS-UI-FIRST-EXECUTION-20261009.md#research-links-and-retained-course)

#### Candidates from a saved research conclusion

Human actors can use `POST /api/v1/knowledge-items/from-research-transform` with the existing transform selection body and required `research_origin: {document_id, version, content_sha256, conclusion_id}`. Core verifies the specified research snapshot and the selected conclusion. The source revision must occur in both the research materials and the conclusion's sources or basis. The candidate, quote anchor and research origin are written together. An exact repeat returns the same candidate and anchor with their current review state. `GET /api/v1/knowledge-items/{id}/v3` verifies and returns the optional origin, which identifies the original evidence, counterevidence and unresolved entries even after the research is edited. The candidate starts with no support rating and stays subject to ordinary human review.

The existing `archeaxis.research-citation/v1` field accepts a verified `pdf_line` anchor as well as a raw text range. `source_sha256` and `read_snapshot_sha256` continue to identify the pinned original. `anchor_position_sha256` hashes the saved locator including the extraction attempt and structure hash. The saved quote matches the locator checksum and the PDF character span. Document-package export retains the locator in `historical_anchors[].pdf_line_position`. Import validates the locator digest and retains it with the historical quote. Resolving the saved anchor as current requires its original Core workspace or a full workspace restore, which also carries the extraction job. [PDF citation and restore](AAOS-UI-FIRST-EXECUTION-20261009.md#pdf-research-line-citation)

### macOS private native-host control (source only)

The native fixed-text diagnostic is mounted by `runtime/native_probe.rs` solely through
the macOS cfg-gated runtime builder. Core's existing launch protection requires the primary
human launch credential (machine and Observer credentials denied), and the handlers require
the internal native-host authorization marker. These are private host-to-Core messages, not
frontend CoreOperations or reference OpenAPI paths. The bound request body is 2048 bytes.
Actual installed macOS qualification is not established by this table.

| # | Method + path | Auth | Notes |
| --- | --- | --- | --- |
| N1 | `POST /api/v1/native-host/model-probe/begin` | Native host, primary human only | Strict ProbeRequest; fixed text inference only, explicit external/usage consent, current configuration, capability enabled, one admitted claim and bounded lease. Returns private host grant metadata, not an inference result or a credential value. |
| N2 | `POST /api/v1/native-host/model-probe/check` | Same private boundary | Strict operation/request identity and stage; rechecks current authorization, lease and ordered lifecycle. No new claim. |
| N3 | `POST /api/v1/native-host/model-probe/status` | Same private boundary | Strict existing operation/request identity; returns active remaining lease time only, not proof of provider execution or stop. |
| N4 | `POST /api/v1/native-host/model-probe/finish` | Same private boundary | Strict operation/request identity and terminal outcome; validates lifecycle, current configuration, capability permission and receipt through the single writer; failure/unknown does not authorize replay. |

## 4. Fields that are constants, not data

The UI must not render these as measured values.

* `GET /learning/items/{item_key}/state` → `machine` is the fixed literal
  `{"status":"not_recorded","note":"machine capability receipts are written by the machine
  loop; learner progress is never presented as machine competence"}`. It is
  `not_recorded` **even when machine receipts exist**, because no route writes the machine
  competence ledger — so a UI must not present `not_recorded` as "the machine has done
  nothing". Both states are driven by `crates/archeaxis-api/tests/contract_constant_fields.rs`.
* `learner.recording` is a fixed explanatory string.
* Fixed `note` literals are appended to real data on machine readback, job quality and
  source members. The notes at those three routes are asserted to be present by
  `crates/archeaxis-api/tests/contract_constant_fields.rs`.
* `mastery_projection.closed` is a **constant `false`** and `mastery_projection.status` is the
  constant `"projection"` — mastery is deliberately an open projection, never a closed claim, and
  the projection is not Knowledge Truth. The projection's keys are exactly
  `basis`, `closed`, `correct_streak`, `review_state`, `stability`, `status`. `correct_streak` is
  re-derived on every read. **Where to
  find it:** the projection travels with a `POST /learning/reviews` response and reaches
  `GET /learning/items/{item_key}/state` under `learner.latest_review.mastery_projection` —
  **not** at the response's top level, which is `null` until a review exists. The same test
  checks that `correct_streak` equals the correct events on record.
* An event's `outcome` in `GET /learning/events/{item_key}` is a **JSON document carried as a
  string** (`"{\"outcome\": \"correct\"}"`), not a bare word. A UI that compares it to
  `"correct"` directly will see every event as unknown.
* `POST /learning/events` without `schedule_state` reports
  `schedule_authority:"placeholder_ladder"` and `next_review:null`. That is the 1/2/4/7/14
  stub, **not** FSRS. Distinguish it from `"fsrs"` and from `"unavailable"`.
* **`schedule_authority` has three values, and `POST /learning/reviews` can only produce two of
  them.** Which one appears depends on the interpreter the Core was launched with, so it is a
  property of the launch, not of the request:

  | `ARCHEAXIS_PYTHON` points at | `schedule_authority` | `next_review` | `next_review_days` |
  | --- | --- | --- | --- |
  | an interpreter with `fsrs` | `"fsrs"` | a real timestamp | `0` |
  | no such variable, or a path that does not exist | `"unavailable"` | `null` | `-2` |

  Observed all three cases against the real binary. `"placeholder_ladder"` does **not** appear on
  this route in either case — it belongs to `POST /learning/events` with no `schedule_state`. A UI
  that renders `unavailable` as "scheduled" is making a claim the Core explicitly declined to
  make, which is why the launch injects `ARCHEAXIS_PYTHON` rather than asking a user to set it.
* `mastery_projection.schedule` is `null` on a review even when `schedule_authority` is `"fsrs"`,
  so the schedule must be read from the top-level fields, not from the projection.
* When no `knowledge_v3_metadata` row exists, the V3 projection invents
  `confidence:null`, `risk_level:"low"` and a `support_level`.

The following legacy-route observations and table retain their historical scope. The new
batch/public-research bodies described in §3 instead reject unknown fields.

**Request bodies ignore unknown fields.** Every body struct is deserialised with serde's default
behaviour, so a misspelled or renamed field is **silently dropped** — the request still succeeds,
just not doing what the caller meant. This has cost real time on this branch three times
(`review_state`, `review_state` again on a different route, and `body` where the field is
`new_body`), so the exact field names are listed here and asserted against the source by
`tests/maintenance/test_request_body_fields.py`.

| Route | Body fields (`?` = optional) |
| --- | --- |
| `POST /api/v1/imports` | `name`, `content_base64`, `origin_kind?`, `origin_ref?`, `origin_name?`, `received_at?` |
| `POST /api/v1/jobs` | `job_id`, `kind`, `input_ref` |
| `POST /api/v1/jobs/{job_id}/executions` | *(no body fields; needs the `idempotency-key` header)* |
| `POST /api/v1/sources/{source_id}/anchors` | `revision`, `position` |
| `POST /api/v1/knowledge-items` | `knowledge_type`, `body`, **`status`**, **`created_by`**, `v3?` |
| `POST /api/v1/knowledge-items/from-transform` | `knowledge_type`, `body`, `source_id`, `job_id`, `transform_id`, `selection_start_utf16`, `selection_end_utf16`, `quote` |
| `POST /api/v1/knowledge-items/{id}/review-decisions` | `action`, `reviewer`, `note?`, **`new_body?`** |
| `POST /api/v1/learning/items/{item_key}/references` | `knowledge_id` |
| `POST /api/v1/learning/items/{item_key}/assessment` | `knowledge_id` |
| `POST /api/v1/learning/events` | `item_key`, `kind`, **`correct`**, `client_event_id?`, `schedule_state?`, `now?` |
| `POST /api/v1/learning/reviews` | `item_key`, `client_event_id`, `correct`, `rating?`, `now?`, `answer?`, `assessment_id?`, `question_version?`, `knowledge_version?`, `exposure_id?`, `assist_strategy?`, `rating_version?`, `correction_id?` |
| `POST /api/v1/machine/tasks` | `task_id`, `conditions`, `model_version`, `scope`, `outcome`, `knowledge_version?`, `method_version?`, `tool_version?`, `failure?`, `retest_of?` |
| `POST /jobs/{id}/receipts` (out of contract) | `state`, `engine?`, `text?`, `loss_receipt?`, `error?` |

The `v3` sub-object is `POST /api/v1/knowledge-items`'s nested body: `source_type`, `owner`,
`support_level`, `confidence?`, `risk_level`, `valid_from?`, `valid_to?`, `external_evidence`,
`requires_human_review`.

`GET /api/v1/search` takes **only** `q` and `active_only`. There is **no** `limit`, `offset`,
`sort` or `page` parameter, and no filtering beyond `active_only` — the result limit is a
hardcoded 20 in `crates/archeaxis-api/src/lib.rs`. A UI wanting paging has to do it client-side
and cannot ask for more than that many matches.

## 5. Idempotency, conflicts and errors

**Error bodies are not uniform, and the groups are not the ones a reader would guess.** Measured
with `crates/archeaxis-api/tests/contract_absent_surfaces.rs`: the auth middleware **and the two
job routes** answer JSON; every other family answers **plain text**.

| Error | Status | Content-Type | Body |
| --- | --- | --- | --- |
| missing / duplicated / unmatched credential | `401` | `application/json` | `{"code":"AAK-AUTH-001","message":"invalid launch credentials","retryable":false}` |
| any `origin` header | `403` | `application/json` | `{"code":"AAK-AUTH-002","message":"browser origin not allowed","retryable":false}` |
| unknown job (`GET /jobs/{id}`) | `404` | `application/json` | `{"code":"AAK-VAL-004","message":"job not found","retryable":false}` |
| unknown job outputs (`GET /jobs/{id}/outputs/{kind}`) | `404` | `application/json` | `{"code":"AAK-VAL-004", …}` |
| unknown job quality | `404` | `text/plain` | `unknown job` |
| unknown source members | `404` | `text/plain` | `source not found` |
| unknown knowledge (`GET /knowledge-items/{id}/v3`) | `404` | `text/plain` | `knowledge not found` |
| unknown machine task | `404` | `text/plain` | `unknown machine task` |
| unknown `knowledge_type` | `400` | `text/plain` | `Invalid parameter name: unknown knowledge_type: NOPE` |
| missing required body field | `422` | `text/plain` | `Failed to deserialize the JSON body into the target type: missing field \`knowledge_type\` …` |
| the other actor's route | `403` | `text/plain` | `machine principal cannot record human reviews` |

**Consequence for the UI:** parse the body as JSON for the auth middleware and the job routes; for
every other error the body is plain text, so a client that unconditionally parses JSON fails there.
Reading a `code` field gives a stable value (`AAK-AUTH-00x`, `AAK-VAL-004`) only on the JSON
group, and the same `AAK-VAL-004` covers both "no such job" and "no such output", so the message
is what distinguishes them.

The table below names the status meanings; the shapes above are what actually arrives.

| Status | Meaning | Real examples |
| --- | --- | --- |
| `200` / `201` / `202` | Accepted or returned. `202` on import/execute is **not** completion. | import `202`, knowledge create `201`, review `201` |
| `400` | Malformed identity or request field (e.g. a bad `now`, an unknown `retest_of`). | |
| `401` | `AAK-AUTH-001` — missing, duplicate or unmatched credential header. | `{"code":"AAK-AUTH-001","message":"invalid launch credentials","retryable":false}` |
| `403` | `AAK-AUTH-002` browser origin; or a principal calling a route guarded to the other actor. | `{"code":"AAK-AUTH-002","message":"browser origin not allowed","retryable":false}` |
| `404` | Unknown object, or a route that is not registered in this launch. | |
| `409` | Idempotency key reused with a different payload, or a disallowed state transition. | |
| `422` | A field the route validates (e.g. a machine principal injecting `schedule_state`). | |
| `503` | Runtime or terminal storage unavailable. | |

Conflict semantics the UI must honour:

* Re-POSTing `/jobs/{id}/executions` with the **same** `idempotency-key` and the same
  payload replays; a **different** payload under the same key is `409`.
* Re-POSTing a review with the same `client_event_id` returns `duplicate: true` and the
  original receipt; it does not schedule twice.
* A job that has settled `succeeded` is not re-executed.

For `transcribe`, `words: true` requests word-level alignment. Omitting it keeps
segment-only processing. Use a separate queued job and idempotency key on the
same source to produce a word-aligned result after a successful segment-only
job. Check the loss report for the returned alignment and use its digest when
pinning a time locator. [Installed WAV example](AAOS-UI-FIRST-EXECUTION-20261009.md#installed-wav-word-timing-restore)

UI states to map explicitly: `loading / empty / error / offline / permission / conflict /
unavailable`. `200` with `count=0` is a successful **empty** state, not an error.

Each of those states was then **exercised against a live Core** rather than assumed, and the
`empty` state did not hold: see *Search query semantics* below. After that fix, ten probes
across the states report no mismatch:

| State | How it was provoked | Observed |
| --- | --- | --- |
| `empty` | a search for text that cannot occur, an empty `q`, a query of only operators | `200`, `count: 0` |
| `permission` | no `x-archeaxis-launch-token`; an unknown token; a browser `origin` header | `401 AAK-AUTH-001`; `401 AAK-AUTH-001`; `403 AAK-AUTH-002` |
| `error` | a job body with neither `job_id` nor `input_ref`; an import with no name | `422` |
| `unavailable` | a `pdf` job on a launch that declares no route for it | job settles `failed` |
| `conflict` | an execution replayed under a different `idempotency-key`, and under the same one | see *Idempotency* above |
| `offline` | any remote-sync surface | `404` — the Core has none, which is the contract's claim |

`loading` has no server representation: it is the interval before the first response, so the
UI owns it.

### What a review costs, and why the UI should not block its own thread on it

`POST /learning/reviews` still waits for a real FSRS worker, but no longer inside the single-writer
callback. `record_stateful_review` (`crates/archeaxis-api/src/lib.rs`) runs in three phases: a short
writer read snapshots the prior FSRS card and the effective review instant; the scheduler subprocess
is asked **outside** the writer (one wait, bounded at 20 s); and a short writer transaction
re-checks access, verifies that the snapshotted card is still the current
`latest_fsrs_state_json`, validates the worker answer and commits. The single writer is held only
by the two short database steps, not for the subprocess round trip, so unrelated canonical writes
can complete while a slow scheduler is running - see
`crates/archeaxis-api/tests/contract_review_writer_isolation.rs`. The earlier statement that this
route waited for FSRS inside `with_store` is no longer true.

Measured on this host, five reviews each way (recorded with the original contract; the
end-to-end route still pays the subprocess round trip):

| Launch | `schedule_authority` | `POST /learning/reviews` median | a projection read, for scale |
| --- | --- | --- | --- |
| no usable scheduler interpreter | `unavailable` | **3.0 ms** | 14.7 ms |
| interpreter with `fsrs` | `fsrs` | **83.1 ms** | 15.0 ms |

The 83 ms is the subprocess round trip; the 3 ms case does not spawn one. The UI consequence is
unchanged: a review is roughly **6× a projection read** when scheduling is real, so keep review
submissions off the render thread and expect a noticeable pause rather than treating this route as
a fast call. What changed is the blast radius: the wait no longer occupies the one writer, so other
writes and reads are not serialised behind a slow scheduler. Concurrency semantics that follow
from the three-phase route:

* two reviews computed from the same prior FSRS state do not both commit - one is `201`, the stale
  one is `409` with `schedule basis conflict: review state moved during scheduling`, and the stored
  event and schedule remain the winner's;
* replaying one `client_event_id` with the same payload returns the original receipt (`200`,
  `duplicate: true`) and adds no event; the same key with a changed payload is `409` with
  `event_key conflict`;
* a worker that is unavailable, rejects, or exceeds the 20 s scheduler horizon still records the
  review, but reports `schedule_authority: "unavailable"`, `next_review: null`,
  `next_review_days: -2` and keeps the previous FSRS state - never a placeholder interval and no
  longer a blocked writer.

Numbers are from a debug build with an empty workspace, so treat them as a shape (fast read, slow
review that still pays for a real subprocess) rather than as production timings; they were not
re-measured for this correction.

### Search query semantics

The knowledge branch also matches literal Han substrings, including single characters. With
Han query terms, it ranks by the number of matched terms before whole-token preference
and score. Non-Han queries retain their previous FTS5 rank order. The
`active_only=true` constraint applies to knowledge results before the 20-item limit.
Document and extracted-text matching keep their existing paths.

`GET /api/v1/search?q=` treats `q` as **text a person typed**, not as a query expression. The
core tokenises it on whitespace and matches rows containing **any** of the tokens, with
ranking ordering rows that match more of them first. Consequences the UI can rely on:

* `q` may contain anything — punctuation, quotes, hyphens, `AND`/`OR`/`NOT`, or be empty. None
  of these is an operator, and none produces an error. A `q` with nothing searchable in it is
  `200` with `count: 0`.
* **No phrase or boolean syntax is available.** A quoted string is not a phrase request and
  `OR` is not an operator; they are words like any other. A UI that wants "all of these words"
  must not express it as `AND`.
* A hyphen is a token separator: `radius-6371` matches text containing those tokens adjacent,
  and does not match them apart.

Before the fix this endpoint answered `500` with a raw FTS5 parser message for
`zzz-no-such-term`, an empty `q`, `zzz OR` and an unterminated quote.

## 6. Launch shape decides the router — the critical integration fact

| Launch | Routes served | Consequence for the UI |
| --- | --- | --- |
| **no** `text_worker` | 114 addresses: 113 projection method/path pairs (97 unconditional mounts plus one session-control pair) | Production excludes manual legacy `/jobs/{id}/receipts`. Reading places, material reviews, batch operations and bounded problem-history metadata remain available. Lesson snapshots, public research, job execution and capability management require the runtime router. |
| **with** `text_worker` | 196 addresses (112 base projection method/path pairs + 83 runtime method/path pairs on 78 runtime mounts + one session-control pair) | Access depends on launch registration, authorization and each handler's availability checks. Worker qualification requires separate evidence. |
| **with** `text_worker`, macOS only | 200 addresses (196 common pairs + 4 native-host pairs on 4 private mounts) | Same common runtime plus the private native-host control boundary in §3. No added browser/public surface or native qualification claim. |

The runtime router holds the executor and can inspect its registered capabilities.
It supplies the document-check execution handler at the same method and path used by
the projection-only launch for an unconfigured check. The inventory counts that pair once.
The course lesson capture and independent read both use the runtime router.
The manual legacy `/jobs/{id}/receipts` remains absent from the production inventory: it is mounted only when the router is built with `manual_receipts=true`, which the shipped binary never does (the same reason the route-inventory maintenance test records as `KNOWN_CONDITIONAL`). The B04 blind-benchmark family in §71 contributes six runtime method/path pairs on four runtime mounts and no projection pair; manual result writing is deliberately not part of it.

Historical launch shapes were started from the real binary and asked over HTTP; the 2026-10-19 additions below are source inventory only. Launch-shape behavior is asserted by
`crates/archeaxis-api/tests/contract_launch_shape.rs`. **How to tell "absent" from "no such
object":** ask the path with the *wrong* method. A mounted path answers `405 Method Not Allowed`;
an absent one answers `404`. The four **job-execution** runtime paths answer `405` with a worker and
`404` without one; the tested version, workspace and evidence read paths answer `200` in both
shapes. Other projection responses depend on their method, actor and input. This matters because
with a worker the *correct*-method answer for an unknown job is also `404`, so a UI cannot
conclude from a `404` alone that the runtime routes are missing.

The three **capability registry** paths are mounted by the runtime router, not the projection
router. The production launch without `text_worker` uses projections and does not mount them;
the launch with `text_worker` uses the runtime router. An in-process runtime-router test may use
an executor without extra worker routes, which is not the same as the production no-worker launch.

`POST /api/v1/jobs/{job_id}/receipts` is **not** in the production surface. It is mounted
only when the in-process router is built with `manual_receipts=true`, which the shipped
binary never does; a test asserts it answers `404` in the runtime router. Do not call it.

### Format reachability in a production launch (OBSERVED — see §7)

The production binary registers exactly **one** capability route, `text.extract`
(`Executor::open`). Every other format route exists only in test code
(`Executor::open_routes`). The configured worker script advertises only
`["text.extract"]`. Measured against the verified golden corpus:

| Fixture | Declared `kind` | Observed result |
| --- | --- | --- |
| `golden-text-anchor.txt` | `text` | **succeeded** |
| `golden-journey-evidence.pdf` | `pdf` | failed — `Core execution ended without a terminal receipt` |
| `golden-screenshot-ocr.png` | `image` | failed — same |
| `golden-docx-anchor.docx` | `office` | failed — same |
| `golden-pptx-anchor.pptx` | `office` | failed — same |
| `golden-xlsx-anchor.xlsx` | `office` | failed — same |
| `golden-web-anchor.html` | `html` | failed — same |
| `learning-evidence.canvas` | `canvas` | failed — same |
| `golden-audio-anchor.wav` | `media` | failed — same |
| `golden-video-anchor.mp4` | `media` | failed — same |

**Contract obligation for the UI:** until the Core registers the format routes, a non-text
job settles `failed` after being accepted with `202`. The UI must present that as
`unavailable` for the format, not as a conversion error, and must not offer a retry that
cannot succeed. Formats with no route at all (video decode, webpage fetch) must be reported
`unavailable` rather than `error`. ASR transcription now has a route and reaches the Core; its
engine must be present on the runtime, and the readiness check in §7 says so per route.

**A local model runtime is present, and this changes why some things are unavailable.** This
document previously said caption/VL needed "an absent local engine". A real vision model is served
locally and produced a real caption from a real fixture, and real text generation was measured too —
see the runbook for the receipts. So for `image.caption`, and for the machine loop, the blocker is
**wiring rather than a missing model**. A UI should still render those surfaces as not connected,
because no route reaches the model yet, but it should not be told the capability is impossible:

## 7. Evidence

| Claim | Command | Result |
| --- | --- | --- |
| Route inventory and auth model | source read of `crates/archeaxis-api/src/{main.rs,lib.rs,launch.rs,runtime/mod.rs}` | matches table above |
| Historical continuous M0 loop (before the 2026-10-03 G4 provenance fix) | `ARCHEAXIS_CORE_BIN=<built core> python -B scripts/probes/m0_full_loop_smoke.py` | **27/27 stages ran**, `chain_stages_verified: true`, **`validation_errors: []`**, `ok: true`, `evidence_level: SYNTHETIC`. `answer_recorded.schedule_authority = "fsrs"`; `learning_event` (no card state) `= "placeholder_ladder"` in the same run, which is the two-route split §4 describes; restart readback identical on both `learning_state` and `knowledge_v3`; `machine_retest.retest_of` points at the failed task; online backup `exit_code 0` and restore `verified true` with `counts_after == counts_before`. **Re-run on this branch** rather than quoted: an earlier reading of this row said the sole validation error was `legacy migration not verified`, which was true of that environment and is not true of this one |
| Format reachability, **historical measured 13-route runtime** | `python -B scripts/probes/staged_format_matrix_smoke.py <core> <runtime-python>` | readiness `total 13 / ready 13 / not_ready 0`; `verdict_counts: {CONVERTED: 9}` on real course material; `accepted: true`. `total` is the number of routes the staged profile declares, measured rather than derived: the built-in `text.extract` is not one of them, so nothing is subtracted. `verdict_counts` is 9 because the matrix exercises nine *import formats*, several of which are not capability routes at all. The two numbers measure different things, which is why they are not expected to be equal |
| Format reachability, superseded measurement | `python -B scripts/probes/production_format_coverage_smoke.py` | `{REACHABLE: 1, FAILED_AT_ROUTE: 9}` — the state before route enablement; kept as the record of what was found |
| Format reachability, independently reproduced (at that time) | a separate direct launch of the same Core, `kind=pdf` vs `kind=text` control | PDF settled `failed` with the same error and its `job_attempts` row showed `capability=pdf.extract` never terminated; the `text` control `succeeded` |
| Real user material, superseded measurement | `python -B scripts/probes/real_material_conversion_smoke.py` | `{CONVERTED: 1, FAILED_AT_ROUTE: 5}` against a real Obsidian knowledge base. Superseded by the staged matrix above, which measures ten routes on real course material; this probe has not been re-run since and no newer figure is claimed for it |
| Engines present and working with declared paths | `worker_transcribe.py --probe`/transcribe, `worker_ocr.py` | real ASR of a real 5.8 MB Chinese MP3 → 3,362 chars / 295 segments; real OCR of a Chinese image → `三命通会` read correctly, `covered 3/3`. ASR is additionally reachable through the Core now (`media.transcribe`) |
| Route count in a production launch | the staged profile's own `routes` | **18** capabilities declared in `routes.json`: **12 import/transform** routes (including `media.transcribe`, `media.video` and `media.diarize`), **one content-detection** route `document.detect`, plus **five derived** routes, `machine.answer`, `search.semantic`, `course.general`, `course.openmaic.outline-model` and `research.public`. Derived capabilities are declared in the staged profile and have their own request contracts; they are not ordinary job-table aliases. This count describes the current declaration, not an actual served/readiness result. The historical 13-route readiness measurement above remains unchanged; readiness of the current 18-route candidate must be measured separately. `media.diarize` is declared, and its supply changed state on 2026-10-07: the two ONNX assets are now in the shared model library (`sherpa-onnx/speaker-diarization/`, each with a recomputed SHA-256, a licence reading and a provenance record), where a 16 kHz mono clip comes back with real segments and `probe` reports the capability. That is a **host** fact, not a candidate fact: the assets are not declared in `config/environment/capability-requirements.yaml`, so the route still resolves its model directory from the environment, and a candidate that holds no such files answers with the exact missing artifact names - which the job contract requires to be a failure, never an empty success. Readiness of this route therefore still has to be measured per candidate. `document.detect` is the F04 case: it is the only route a source whose extension names no media type can be claimed by, and it reports a model judgement (label, group, the model's own score, the vendored model's SHA) over the bytes - never a media type, because the vendored Magika config carries no mime table and inventing one here would be the guess F04 refuses. |
| Rust API suite | `cargo test -p archeaxis-api --no-fail-fast` with `ARCHEAXIS_PYTHON` set | all targets pass |
| Rust application (per-format) suite | `cargo test -p archeaxis-application --no-fail-fast` | all targets pass |
| Contract conflict rules | `cargo test -p archeaxis-api --test contract_conflict_rules`, and a live-Core probe | replay is `202 replayed:true`; a different deadline or a different job under one key is `409 AAK-CON-002`; a settled job is `409 AAK-CON-003`; no conflict path leaves a second attempt |
| **Local model runtime, measured** | `http://127.0.0.1:1234/v1` (LM Studio) with the shared library at `D:\\All projects\Model library` | six models served; `qwen3.5-4b` answered `AAOS-LOCAL-MODEL-OK` (`finish_reason: stop`, 4.5 s); `qwen2.5-vl-7b-instruct` captioned the real fixture `golden-screenshot-ocr.png` correctly; embedding and reranker models served. This **replaces** the earlier false claim that no real model exists |

Evidence level for this document: **REAL** for the route inventory, authentication model
and format-reachability measurements (real binary, real HTTP, real verified fixture bytes);
**SYNTHETIC** for the M0 loop receipt, which the probe itself labels as such because the
source, the human actions and the model failure are fixtures.

### What the M0 receipt's 27th stage does and does not mean

The chain's last stage reports `legacy_migration: status "ok"`, and it is worth being exact about
it, because it sits next to a frozen boundary. The stage migrates a **temporary copy** of
`data/cognitive_os.sqlite` — it copies the file, records the original's `sha256` before and
after, and asserts `original_untouched`. So the run demonstrates that the migration *capability*
works and that it left the source alone; it does **not** migrate any user data, does not replace
anything in place, and does not publish. Production legacy migration, in-place Green replacement
and release remain **`NOT_EXECUTED`** by the Owner's decision, and nothing here changes that.

The probe skips the stage when that file is absent, which leaves `status` unset and makes the
chain's own validation fail with `legacy migration not verified`. That is the message an earlier
reading of this document recorded; on this host the file is present and the stage runs.

## 8. Explicitly out of contract

Everything in this section is a **route family a UI might reasonably try and must not**, because
it does not exist. "Does not exist" is checked the only way that distinguishes it from "exists but
has no such object": `404` to the family's own method **and** `404` to a wrong method. A mounted
path answers `405` to a wrong method, so the wrong-method probe is what makes the claim testable.
Asserted by `crates/archeaxis-api/tests/contract_absent_surfaces.rs`.

**G4 status, stated plainly.** A real local model works here: `POST`ing to `/chat/completions` on the
OpenAI-compatible server at `127.0.0.1:1234` returns an answer with `finish_reason: stop`, and the
worker `services/python-workers/machine/worker_machine_answer.py` wraps that with endpoint
resolution, a capability probe, a token budget it reports, and a receipt labelling the answer a
**candidate**. Its identity is registered, so a launch may declare it.

What does **not** exist is a Core route that drives it. A route in the worker transport is validated
against the job protocol, and that protocol requires `parameters` to be empty, so there is no way to
carry the question the worker needs. Declaring a route there anyway would be a route that fails its
own validation. **The missing piece is a Core route that accepts a question**, and until it exists a
UI must show machine answering as not connected rather than calling anything.

| Attempted route | Observed | Meaning for the UI |
| --- | --- | --- |
| `GET/POST /api/v1/research`, `/research/tasks` | `404` in both methods | no research surface; show "not connected", never a success state |
| `GET/POST /api/v1/plugins` | `404` in both methods | no plugin surface; never render "plugin active" |
| `GET/POST /api/v1/models`, `/models/providers` | `404` in both methods | no model or provider surface; never render a provider or model version |
| `GET /api/v1/embeddings/search` | `404` in both methods | there is no embedding route |
| `GET /api/v1/graph/search` | `404` in both methods | there is no graph route |

* Legacy copy migration, in-place Green replacement, release/tagging — **paused by the
  Owner**. Not available through this API and not to be assumed by the UI.
* **`GET /api/v1/search` is lexical, not semantic.** It does not represent embedding, hybrid or
  graph retrieval, and a UI must not label it as such. `count: 0` is a **successful empty
  result**, not an error — see §5.
* Vector/semantic/hybrid search, rerankers, graph APIs — **do not exist** in the Core.
* A machine-competence write route — **does not exist**; `machine.status` stays
  `not_recorded`.
* Distillation approve/reject/revoke over HTTP — **does not exist**.
* **There is no typed loss receipt.** `GET /api/v1/jobs/{job_id}/quality` is a summary
  projection; for an unknown job it answers `404` with the literal body `unknown job`. A UI must
  not parse a two-layer JSON payload out of it or invent `fallback: true`.
* Offline multi-client sync, accounts, or any remote surface — out of scope; the Core is
  an IPv4-loopback single-writer child process.
* **This contract describes the Rust Core, not the Python backend wheel.** The packaged
  `archeaxis_workspace-0.6.14-py3-none-any.whl` is a *different* backend with its **own schema
  baseline** (`python_compatibility`, 97 tables, including `kb_attachment_facts`), which is **not
  the same database** as the Rust vNext Core's `workspace_meta` baseline. A UI must not treat the
  two as one source of truth and must not write both. The wheel also does **not** contain
  `services/python-workers/**`, so "run the full M0 loop from the wheel" is not currently possible;
  the M0 loop is carried by the source-built Core plus workers.
* Nothing here is a migration plan. Migration acceptance is R6 A13 / M0 P5 — a nonempty legacy-copy
  export, a staged import, semantic difference/loss accounting, identity-preserving restart and
  readback, and then the **separate** P6 Owner gate for Green replacement and rollback. A language
  decision, a build, a fixture or a directory move is not evidence that a capability was absorbed,
  and no directory move substitutes for migration.

## 9. Open items this contract does not close

1. ~~**Format routes are not wired into the production binary.**~~ **RESOLVED.** A launch
   now declares its routes, the staged runtime publishes the ones whose workers are present,
   and the Core registers exactly what is declared; a packaging-time readiness check answers
   per route. Measured on real course material: readiness 9 of 9, cases converted 9 of 9.
   See `docs/current/AAOS-BACKEND-LOOP-EVIDENCE-20261001.md` §7.
2. ~~The **open-format JSONL archive** (`archeaxis-archive` `EXPORT_TABLES`) silently omits
   four live data tables.~~ **RESOLVED.** `knowledge_v3_metadata`, `learning_assessments`,
   `card_references` and `machine_tasks` are exported, and `CURRENT_LAYOUTS` accepts both the
   sixteen-table and twenty-table shapes so genuine older archives still restore. The two that
   were created on demand (`card_references`, `machine_tasks`) are now created with the rest of
   the schema, because the export refuses a table it cannot account for and an exported set
   that depends on usage history cannot be identified from a manifest. The online backup path
   was never affected: `--maintenance-backup`/`--maintenance-restore` use the SQLite Online
   Backup API (`crates/archeaxis-domain/src/backup.rs`) and were measured to preserve all four.
   Verified by `crates/archeaxis-archive/tests/omitted_tables_roundtrip.rs`.
3. ~~`GET /sources/{id}/jobs/{job_id}/transform` filters `kind='text'`, so non-text transforms
   are unreadable through the source-scoped route.~~ **RESOLVED.** Every extraction route stores
   its projection in `transforms.text`, so the filter excluded readable content on the basis of
   the job's kind; a PDF transform was answered `404`. Verified by
   `crates/archeaxis-api/tests/source_transform_readback.rs`, which also checks that a job
   without a stored projection is still `404` and that the source binding is still enforced.
4. ~~ASR, video decode and webpage fetch have no sidecar mode and no declared capability.~~
   **ASR RESOLVED**: `media.transcribe` is declared, and a real Chinese recording reaches the
   Core (import → enqueue → execute → `succeeded`, `zh` at 0.9983, covered 2 of 2). Video
   decode and webpage fetch **remain open**, for the reasons the reachability record gives:
   `media/worker_video.py` returns no projected text at all, so it needs an
   artifact-and-measurement contract rather than a parameters field, and
   `web/worker_webpage.py` is a fetch client that no route may point at the network.
5. ~~The **path resolver that A02 specifies does not exist**.~~ **RESOLVED.**
   `services/python-workers/tool_paths.py` resolves engines from the declared capability
   registry, and the workers use it; an engine that is installed and declared is now found
   even when it is not on `PATH`. A manifest that cannot be read is a named failure rather
   than a silent "engine not found". The resource-root schema question itself is still the
   Owner's (`A02` remains `BLOCKED`), which is a decision, not a missing implementation.
   `worker_video.py` now resolves ffmpeg through the declaration as well as `PATH`.
6. ~~`DSH-BACKEND-GAP-MAP-20260927` §2C records the search filter/paging/sort/empty-result
   semantics and the index behaviour after a knowledge revision as still unverified.~~
   **RESOLVED, and two of the four do not exist to verify.** `GET /api/v1/search` takes only
   `q` and `active_only`: there is no `limit`, `offset`, `sort` or `page`, and the result limit
   is a hardcoded 20. `active_only=true` excludes a superseded revision and keeps its successor;
   the unfiltered call still lists the superseded revision with `active: false`. Empty results and
   escaping were already covered. Insert, update and delete triggers maintain the search
   indexes. The explicit reindex operation rebuilds derived indexes from `knowledge`.
   After correction, the revised wording resolves under the successor, the superseded wording
   remains under the old revision, and an untouched sibling retains its result.
   Worth recording because it misled this branch: the corrected text goes in **`new_body`**, and
   sending `body` instead is silently ignored, so the successor is created as a clone of the old
   revision and the correction appears to vanish. The request-body table in §4 names every field
   for this reason.

The projection-only launch retains its explicit unconfigured document-check execution handler. A text-worker launch instead mounts that same method/path once in the runtime builder; its 92 base projection pairs plus 58 runtime pairs plus one native session-control pair total 151. This does not add a second endpoint or imply cloud configuration.

## 10. 2026-10-10 current-source inventory refresh

The 27 additional method/path pairs below are registered in the current router source. This is source inspection, not runtime or installed qualification. Historical 2026-10-01/05/07 receipts above retain their measured counts. Authentication guards, request bodies and responses remain defined by the handler and generated Core contract; no new permission is granted by this index. Current projection/runtime counts are 61/42 mounts and 72/116 method/path pairs for projection-only/text-worker launches.

| # | Method + path | Auth | Notes |
| --- | --- | --- | --- |
| 100 | `GET /api/v1/ai/assets` | Existing handler guard; no inferred role permission | Current-source route registration; inspect `crates/archeaxis-api/src/` and generated Core contract for payload and errors. Runtime acceptance UNVERIFIED. |
| 101 | `GET /api/v1/courses` | Existing handler guard; no inferred role permission | Current-source route registration; inspect `crates/archeaxis-api/src/` and generated Core contract for payload and errors. Runtime acceptance UNVERIFIED. |
| 102 | `GET /api/v1/documents/{id}/collection` | Existing handler guard; no inferred role permission | Current-source route registration; inspect `crates/archeaxis-api/src/` and generated Core contract for payload and errors. Runtime acceptance UNVERIFIED. |
| 103 | `GET /api/v1/documents/{id}/relations` | Existing handler guard; no inferred role permission | Current-source route registration; inspect `crates/archeaxis-api/src/` and generated Core contract for payload and errors. Runtime acceptance UNVERIFIED. |
| 104 | `GET /api/v1/jobs/{id}/execution-status` | Existing handler guard; no inferred role permission | Current-source route registration; inspect `crates/archeaxis-api/src/` and generated Core contract for payload and errors. Runtime acceptance UNVERIFIED. |
| 105 | `GET /api/v1/machine/answers/{id}/snapshot` | Existing handler guard | Read-only original answer, task identity under `task_id`, `original_answer_sha256` and fixed task receipt. Four recorded answers were read from a verified restored Windows workspace. [Installed readback](AAOS-UI-FIRST-EXECUTION-20261009.md#installed-owner-retest-restore) |
| 106 | `GET /api/v1/machine/contexts` | Existing handler guard; no inferred role permission | Current-source route registration; inspect `crates/archeaxis-api/src/` and generated Core contract for payload and errors. Runtime acceptance UNVERIFIED. |
| 107 | `GET /api/v1/machine/evaluations` | Existing handler guard; no inferred role permission | Current-source route registration; inspect `crates/archeaxis-api/src/` and generated Core contract for payload and errors. Runtime acceptance UNVERIFIED. |
| 108 | `GET /api/v1/machine/rubrics` | Existing handler guard; no inferred role permission | Current-source route registration; inspect `crates/archeaxis-api/src/` and generated Core contract for payload and errors. Runtime acceptance UNVERIFIED. |
| 109 | `GET /api/v1/machine/tasks` | Existing handler guard; no inferred role permission | Current-source route registration; inspect `crates/archeaxis-api/src/` and generated Core contract for payload and errors. Runtime acceptance UNVERIFIED. |
| 110 | `GET /api/v2/teaching/records` | Existing handler guard; no inferred role permission | Current-source route registration; inspect `crates/archeaxis-api/src/` and generated Core contract for payload and errors. Runtime acceptance UNVERIFIED. |
| 111 | `GET /api/v2/teaching/records/{id}` | Existing handler guard; no inferred role permission | The teaching and working-state contracts accept an optional `knowledge_state` with `knowledge_id`, `status`, `active`, `currentness`, `superseded_by`, `successor_count` and `valid_to`. A knowledge revision updates that projection independently of the saved text, checksum and scoring status. Older record views can omit the projection. For local Core observations see the 2026-11-21 entry in the current execution record. |
| 112 | `GET /api/v2/teaching/records/{id}/export` | Existing handler guard; no inferred role permission | Current-source route registration; inspect `crates/archeaxis-api/src/` and generated Core contract for payload and errors. Runtime acceptance UNVERIFIED. |
| 113 | `POST /api/v1/ai/context-packets` | Existing handler guard; no inferred role permission | Each item carries `scope`, `provenance` and `reference_states`. A knowledge reference reports readability, status, currentness, successor and validity. A fixed document/source reference reports `currentness: not_applicable`. The Windows `f405d7be` Core accepted scoped manual preparation, rejected reuse of the old request ID after packet inputs changed, and returned the same new receipt on exact replay after restart. Prior packet audit remained stable. Peer delivery and installed UI acceptance are tracked separately. [Runtime receipt](AAOS-UI-FIRST-EXECUTION-20261009.md#logseq-teaching-consumer-readback) |
| 114 | `POST /api/v1/machine/evaluations` | Existing handler guard; no inferred role permission | Current-source route registration; inspect `crates/archeaxis-api/src/` and generated Core contract for payload and errors. Runtime acceptance UNVERIFIED. |
| 115 | `POST /api/v1/machine/rubrics` | Existing handler guard; no inferred role permission | Current-source route registration; inspect `crates/archeaxis-api/src/` and generated Core contract for payload and errors. Runtime acceptance UNVERIFIED. |
| 116 | `POST /api/v2/teaching/imports` | Existing handler guard; no inferred role permission | Current-source route registration; inspect `crates/archeaxis-api/src/` and generated Core contract for payload and errors. Runtime acceptance UNVERIFIED. |
| 117 | `POST /api/v2/teaching/imports/preview` | Existing handler guard; no inferred role permission | Current-source route registration; inspect `crates/archeaxis-api/src/` and generated Core contract for payload and errors. Runtime acceptance UNVERIFIED. |
| 118 | `POST /api/v2/teaching/records` | Existing handler guard; no inferred role permission | Ordinary `archeaxis.teaching-record/v2` content remains a string. A JSON object in that string declaring the `archeaxis.pbl-practice-requirement/` namespace invokes the strict v1 contract in [teaching.schema.json](../../packages/contracts/v2/teaching.schema.json) for a personal, local-only root requirement. Core verifies the exact preparation Document ID, version and SHA-256 in the teaching write transaction. Normal document writes validate the preparation marker against the exact admitted PBL scene and material Document versions and SHA-256 values, the scene's saved material pin, and the named milestone. The teaching transaction rechecks these relationships and verifies the selected Knowledge origin. An admitted research origin must name the exact material snapshot. Otherwise the fixed anchor must match the material’s immutable Source revision. For a source-less material consisting of a single plain paragraph, the UTF-8 bytes must match the original SHA-256 at the Knowledge anchor. Existing child records inherit the fixed origin through their saved parent chain. Scoring remains `not_scored`. |
| 119 | `POST /api/v2/teaching/withdrawals` | Existing handler guard; no inferred role permission | Current-source route registration; inspect `crates/archeaxis-api/src/` and generated Core contract for payload and errors. Runtime acceptance UNVERIFIED. |
| 120 | `POST /api/v2/workspace/restore/preview` | Existing handler guard; no inferred role permission | Current-source route registration; inspect `crates/archeaxis-api/src/` and generated Core contract for payload and errors. Runtime acceptance UNVERIFIED. |

| 121 | `GET /api/v1/sources/:source_id/anchors/:anchor_id/resolve` | Existing human/machine read guard; invalid actors rejected | Read-only locator revalidation: CURRENT/STALE/UNSUPPORTED/MISSING. Original source and attempt identity retained; no professional validity claim. Runtime acceptance UNVERIFIED. |
| 122 | `GET /api/v1/workspace/ui-state` | Human-only | Core-owned working-state identity/revision and restore quarantine readback. Initialization through the canonical writer; no Document commit. Runtime acceptance UNVERIFIED. |
| 123 | `PUT /api/v1/workspace/ui-state` | Human-only | Bounded typed working-state CAS by workspace/restore epoch/revision; retained draft and pending-create request. Runtime acceptance UNVERIFIED. |
| 124 | `POST /api/v1/workspace/ui-state/clear-saved` | Human-only | Core verifies saved Document version and exact draft digest before conditional deletion. Runtime acceptance UNVERIFIED. |
| 125 | `POST /api/v1/workspace/ui-state/recover` | Human-only | Explicit preserve/discard of restore-quarantined working-state candidates. Runtime acceptance UNVERIFIED. |
| 126 | `POST /api/v1/workspace/ui-state/clear-job` | Human-only | Body binds workspace_id, restore_epoch, state_revision and request_id; action is terminal or abandon_unadmitted. Admission/active guards and the canonical Store transaction verify the exact frozen request and terminal or unadmitted status before journal CAS clearance; abandonment retains a bounded tombstone. Never cancels a worker. Runtime acceptance UNVERIFIED. |

## 11. 2026-10-12 current-source machine inventory refresh

These four current-source routes extend the text-worker inventory to 93 pairs. This index does not qualify runtime or Owner acceptance; historical measurements retain their original identities.

| # | Method + path | Auth | Notes |
| --- | --- | --- | --- |
| 127 | `GET /api/v1/machine/configuration` | any token | Launch policy only; no discovery, network request or inference. Loaded state remains UNKNOWN. |
| 128 | `POST /api/v1/machine/inventory` | any token | Empty input; bounded local inventory observation without inference or loading. Listing does not qualify inference; failed counts remain unknown. |
| 129 | `POST /api/v1/workspace/ui-state/clear-machine` | Human-only | Exact frozen journal and workspace/epoch/revision CAS; admission and active-execution guards retain unresolved claims. |
| 130 | `POST /api/v1/workspace/ui-state/machine-status` | Human-only | Read exact frozen journal and current attempt-bound failure audit. UNKNOWN does not permit repeat inference or clearance. |


## 12. 2026-10-13 bounded ordinary-document package

Current-source inventory is 116 method/path pairs. The two-file Markdown projection remains reference-only; this separate package includes the bound source and canonical expression media CAS bytes, with a combined 2 MiB original-byte / 16 MiB JSON / 128-object limit. It is not a workspace archive, live permission migration, engine execution or knowledge approval.

| # | Method/path | Actor | Contract |
| --- | --- | --- | --- |
| 131 | `GET /api/v1/documents/{document_id}/package` | any token | Optional integer `version` selects a fixed snapshot. Omit it for the current version. Invalid query parameters return 400 and an unknown version returns 404. The package includes unknown editor nodes and attributes, canonical bound source/media bytes and historical anchor metadata. Every object is hash-verified before export. Missing or over-budget data fails explicitly. |
| 132 | `POST /api/v1/document-packages/import` | Human-only | Explicit request_id/package; all bytes and structure validated. Single Store transaction registers sources and a new version-1 ordinary Document, never overwrites an existing document or admits knowledge. Same request/package returns its original receipt; changed package on that request is rejected. Historical anchors remain inert metadata; source IDs are mapped to local CAS identity. Active grant/AI-governance document namespaces are rejected. Rollback can leave immutable unregistered CAS bytes, never partial registered sources/documents. |

**2026-12-03 current portable limits and visual PPTX.** The current aggregate original/media budget is 8 MiB, the package JSON budget is 40 MiB, and the object limit remains 128. A bound visual PPTX classroom adds up to 512 KiB for its validated JSON projection. Profiles with fixed attachments add up to 1 MiB for at most 32 objects across PNG/JPEG images, JPEG posters and the media types enabled by the selected profile. Export includes their exact bytes. Import verifies the producer binding and objects before the transaction, rebinds the local source IDs and preserves the first producer document/source identity and fixed projection bytes for subsequent exports. The destination creates its own document and tracks its own reading position. Missing, invalid or type-incompatible objects fail explicitly.

## 13. 2026-10-13 current-source owned worker cancellation

Current projection/runtime counts are 61/42 mounts and 72/116 method/path pairs. Earlier dated counts remain historical. Cancellation reception is not proof of provider termination; no model service is stopped. The current attempt must produce a durable failure audit after owned worker cleanup before `CANCELLED_LOCAL_WORKER` permits explicit journal clearance. Dropped transports or unconfirmed cleanup retain the unfinished claim as UNKNOWN.

| # | Method + path | Auth | Notes |
| --- | --- | --- | --- |
| 133 | `POST /api/v1/workspace/ui-state/cancel-machine` | Human-only | Exact frozen journal CAS and restore epoch selects the current attempt's owned Cancellation token. Response is only cancel_requested; provider_stop_state and execution_state remain UNKNOWN until separate terminal readback. |


## 14. 2026-10-14 source inventory reconciliation

The following 21 method/path pairs record the 2026-10-14 source reconciliation; the 2026-10-16 addition follows in §15. This is source inspection, not an extension of historical OBSERVED receipts, installed qualification or actor permission. At the dated reconciliation, projection-only: 62 unconditional mounts / 73 pairs; text-worker runtime: 43 mounts / 46 pairs, merging 72 base projection pairs for 118 unique production pairs. Manual receipts remain conditional and excluded.

| # | Method + path | Auth | Notes |
| --- | --- | --- | --- |
| 200 | `GET /api/v1/character-memory` | Existing handler guard; no inferred role permission | Current-source registration. Handler, canonical request DTO and response define the contract; runtime/installed qualification UNVERIFIED. |
| 201 | `GET /api/v1/character-memory/context` | Existing handler guard; no inferred role permission | Current-source registration. Handler, canonical request DTO and response define the contract; runtime/installed qualification UNVERIFIED. |
| 202 | `GET /api/v1/character-memory/export` | Existing handler guard; no inferred role permission | Current-source registration. Handler, canonical request DTO and response define the contract; runtime/installed qualification UNVERIFIED. |
| 203 | `GET /api/v1/model-configuration` | Existing handler guard; no inferred role permission | Current-source registration. Handler, canonical request DTO and response define the contract; runtime/installed qualification UNVERIFIED. |
| 204 | `GET /api/v1/workspace/layout` | Existing handler guard; no inferred role permission | Current-source registration. Handler, canonical request DTO and response define the contract; runtime/installed qualification UNVERIFIED. |
| 205 | `POST /api/v1/character-memory` | Existing handler guard; no inferred role permission | Current-source registration. Handler, canonical request DTO and response define the contract; runtime/installed qualification UNVERIFIED. |
| 206 | `POST /api/v1/conversation/cancel` | Existing handler guard; no inferred role permission | Current-source registration. Handler, canonical request DTO and response define the contract; runtime/installed qualification UNVERIFIED. |
| 207 | `POST /api/v1/conversation/history` | Existing handler guard; no inferred role permission | Current-source registration. Handler, canonical request DTO and response define the contract; runtime/installed qualification UNVERIFIED. |
| 208 | `POST /api/v1/conversation/requests` | **human only** | Finite companion or material-learning conversation; exact preview and confirmed plan SHA; uses the saved purpose binding. For compatible structured external endpoints, preview is local-only and returns the exact bounded context for review, including authorized memories/history and any fixed material. Submission requires explicit per-request upload confirmation and cloud unknown-cost confirmation; consent is stored with the admitted request, not a reusable grant. The isolated provider validates fixed purpose/prompt/model/destination/context, no automatic retries, no cross-provider fallback, no tool execution. Core rechecks journal, configuration, memory/material and epoch before dispatch and publication; answer is candidate, not adopted knowledge. Legacy local path and prior journal replay remain; real external accounts not proven by synthetic transport. |
| 209 | `POST /api/v1/conversation/sessions` | Existing handler guard; no inferred role permission | Current-source registration. Handler, canonical request DTO and response define the contract; runtime/installed qualification UNVERIFIED. |
| 210 | `POST /api/v1/conversation/status` | Existing handler guard; no inferred role permission | Current-source registration. Handler, canonical request DTO and response define the contract; runtime/installed qualification UNVERIFIED. |
| 211 | `POST /api/v1/material/context` | Existing handler guard; no inferred role permission | Current-source registration. Handler, canonical request DTO and response define the contract; runtime/installed qualification UNVERIFIED. |
| 212 | `POST /api/v1/material/questions` | Existing handler guard; no inferred role permission | Current-source registration. Handler, canonical request DTO and response define the contract; runtime/installed qualification UNVERIFIED. |
| 213 | `POST /api/v1/material/questions/cancel` | Existing handler guard; no inferred role permission | Current-source registration. Handler, canonical request DTO and response define the contract; runtime/installed qualification UNVERIFIED. |
| 214 | `POST /api/v1/material/questions/status` | Existing handler guard; no inferred role permission | Current-source registration. Handler, canonical request DTO and response define the contract; runtime/installed qualification UNVERIFIED. |
| 215 | `POST /api/v1/model-configuration/resolve` | Existing handler guard; no inferred role permission | Current-source registration. Handler, canonical request DTO and response define the contract; runtime/installed qualification UNVERIFIED. |
| R282 | `POST /api/v1/model-configuration/probe` | human only | Strict ModelProbeRequest, frozen workspace/restore epoch/configuration revision/profile, single-use request ID; inventory or fixed synthetic inference, external destination and unknown usage confirmation as applicable. Requires machine.answer permission; no user material or automatic retry. Returns validated ModelProbeReceipt, directory does not prove inference. Stale/replayed admission 409, consent or permission rejected 403, invalid request 422, provider rate 429/timeout 504/unavailable 502 or 503. No private credential value in claim or receipt. |
| R283 | `POST /api/v1/model-configuration/probe/cancel` | human only | Strict `{request_id}` for the same probe; returns ModelProbeCancelReceipt with request_id, cancel_requested, execution_state and provider_stop_state UNKNOWN. Cancellation does not assert external service stopped, does not start a new probe. Invalid ID 422, unauthorized 403. |
| 216 | `POST /api/v1/operation-readiness` | Existing handler guard; no inferred role permission | Current-source registration. Handler, canonical request DTO and response define the contract; runtime/installed qualification UNVERIFIED. |
| 217 | `POST /api/v1/workspace/layout/recover` | Existing handler guard; no inferred role permission | Current-source registration. Handler, canonical request DTO and response define the contract; runtime/installed qualification UNVERIFIED. |
| 218 | `PUT /api/v1/model-configuration` | Existing handler guard; no inferred role permission | Current-source registration. Handler, canonical request DTO and response define the contract; runtime/installed qualification UNVERIFIED. |
| 219 | `PUT /api/v1/workspace/layout` | Existing handler guard; no inferred role permission | Current-source registration. Handler, canonical request DTO and response define the contract; runtime/installed qualification UNVERIFIED. |

| 220 | `GET /api/v1/configuration-plans` | Read only; no execution grant | Current workspace configuration revision/hash and registered-module enable decisions. No service probe, worker launch, download, installation, credential read or configuration write. Existing services are numeric loopback only; remote services unsupported. Download source/version/artifact hash/size remain unknown. All plans non-executable; installation needs a separately implemented engine, formal plan and authorization receipt. Tests: `crates/archeaxis-api/tests/configuration_plans_api.rs`. Native/installed acceptance UNVERIFIED. |

## 15. 2026-10-16 per-file format qualification

| # | Method + path | Auth | Notes |
| --- | --- | --- | --- |
| 221 | `GET /api/v1/sources/{source_id}/jobs/{job_id}/format-qualification` | any token; read only | Bound source/job/latest attempt projection. Returns separate store, preview, extract, edit, export and roundtrip status, engine/version, output hashes and loss reference. Unknown or mismatched source/job returns 404. Successful execution remains independent from qualification: missing, malformed, oversized or truncated evidence yields UNVERIFIED. QUALIFIED requires valid text metadata and a readable, hash/length-verified loss receipt with nonempty engine/version. Unknown loss count stays unknown. Store is CAS reference only, export is original-byte availability, native edit and native format roundtrip remain UNVERIFIED. Schema: `packages/contracts/v1/file-format-qualification.schema.json`; tests: `crates/archeaxis-api/tests/file_format_qualification.rs`. No new worker execution, native visual fidelity, installed or Owner qualification. |

## 16. 2026-10-19 local-human handoff reads

Current-source inventory (2026-10-21 successor update): **137** unique production method/path pairs. Projection-only: **72** unconditional mounts / **84** pairs (twelve dual-method mounts); text-worker: **83** base projection pairs + **53** runtime pairs on **50** runtime mounts. One native session-control mount/pair is added to both launch shapes (85/137 pairs). The one conditional manual receipt remains excluded. Dated counts in §§10–15 and historical OBSERVED receipts retain their original measurement scope; §3 and §6 are current-source counts, not new runtime qualification.

| # | Method + path | Auth | Notes |
| --- | --- | --- | --- |
| 222 | `POST /api/v1/project-handoff/preview` | Local human only; machine/Observer denied | Strict context proposal, no query, 64 KiB request. Same read transaction binds existing workspace/restore epoch and original reference; returns metadata CURRENT/STALE/NOT_FOUND and canonical proposal digest. Source/selection remain UNVERIFIED. No body, execution, acceptance, delivery or canonical writes. Queue expiry rejects. Schema: `packages/contracts/v2/project-handoff-preview.schema.json`. |
| 223 | `POST /api/v1/project-handoff/snapshot` | Local human only; machine/Observer denied | Explicit fixed-version read: same transaction rechecks workspace/restore epoch, exact version and original-byte hash. STALE may return the requested old version, never substitutes current. Missing pinned version 404; identity/hash/corruption/queued expiry 409; request/raw body/response bounds 413; unavailable read 503. Editor JSON limit 8 MiB, encoded response 24 MiB. No writes or upgraded source/selection/execution/knowledge acceptance. Schema: `packages/contracts/v2/project-handoff-snapshot.schema.json`. |

Both requests use `packages/contracts/v2/project-handoff.schema.json`, restricted to `payload.kind=context`; dynamic TTL is checked by the handler. OpenAPI: `packages/contracts/v1/openapi-outline.yaml`; implementation: `crates/archeaxis-api/src/project_handoff_preview.rs`; finite native bridge and local-human scope: `docs/contracts/project-handoff-preview-v1.md`. Repeated reads are read-only and confer no persistent deduplication or exactly-once delivery guarantee. These rows do not extend Observer body access, share a human credential with another product, register an OS URI handler, or claim external-product/native/installed/Owner acceptance.

## 17. Original-CAS directory link consumer (API slice)

| # | Method + path | Auth | Notes |
| --- | --- | --- | --- |
| 224 | `POST /api/v1/ingest-batches/{batch_id}/members/{ordinal}/relations` | Human only; machine denied | Strict `IngestRelationsApplyInput`; 256 KiB request. Single Immediate writer transaction checks workspace/restore epoch, complete manifest, imported source/hash/bytes, source-bound Document expected version/content hash and all supplied same-batch target bindings. Parses immutable original UTF-8 Markdown (256 KiB), not current edited body or worker output. Appends only validated fixed Document/Source references to existing canonical relations. Original editor content, unrelated attributes and manual relations remain unchanged. Up to 200 target bindings, 256 combined relations, 2 MiB per source and 8 MiB aggregate input. An existing note job must be succeeded and source-bound; no-job raw Markdown is allowed and is not a conversion-success claim. Returns `IngestRelationsDto`, including original provenance and individual unresolved/loss statuses. Old expected version is always 409, including replay; refreshed identical bindings no-op without another version. Missing identity 404, malformed binding 400/422, actor 403, body budget 413. No filesystem read, worker/model call, external URL follow, knowledge admission or Vault registry. |

This source inventory adds one pair (130 → 131), not J3 acceptance. Wikilinks and inline Markdown links/images form a bounded adapter. Code spans, fenced/indented code and escaped links do not create edges. Missing, ambiguous/case-colliding, unsafe/external, unbound and heading/block-fragment references retain their original CAS bytes and report unresolved; embeds produce navigable references only, never embedded rendering. Relations identify their original CAS hash explicitly even if the Document body was edited.

The same route accepts a bounded original JSON Canvas member linked to its saved Canvas document. For a file node, `input_kind` is `immutable_original_canvas`, `syntax` is `canvas_file`, and `canvas_node_id` names the original node. An exact, case-unambiguous batch-root path may resolve to an explicitly selected fixed Markdown document version or non-Markdown original from the same batch. A simple Markdown `#Heading` or `#^block-id` requires a unique definition in the original and an explicit `fragment_bindings` selection in the fixed saved version. Unsupported subpaths and missing targets remain unresolved. The relation key is `canvas_file_` followed by SHA-256 of the compact UTF-8 JSON pair `[source_revision, node_id]`. Export preserves both file and subpath declarations, and the source CAS retains the exact original bytes. The Canvas receipt records `canvas_file_nodes_to_exact_batch_members_only`. Markdown requests retain their existing result shape. [JSON Canvas 1.0](https://jsoncanvas.org/spec/1.0/) · [Obsidian internal links](https://obsidian.md/help/links)

Portable Document packages now include and remap declared canonical Source relation references. Unbundled Document/Knowledge relation references are refused before destination writes, even if their IDs coincide with local objects. Existing historical research-citation closure remains unchanged. Ordinary Markdown/Obsidian projection export is not a native-Vault roundtrip; API qualification is not installed-host, UI-consumer or Owner acceptance.

Research document packages may include a `public_research_hit` historical entry for a selected public result. It carries the saved locator, the selected material's digest and the bound raw response with its own digest. The importer checks the exact derived snapshot and the locator in the bundled API response. Export keeps the existing document, declared original sources and historical citations when an older response cannot substantiate a portable locator. Version 1 packages without these entries remain readable. On Markdown export, `upstream_provenance: portable_snapshot` identifies a link retained from the imported package. Historical quotes remain separate from active local anchors and the operation does not execute a new public search.

An ordinary document package can carry a saved template with its original fields and a validated historical T3 definition. Import preserves the template snapshot and records the package origin on the first version without changing the destination's template state. Applying a template to a new document still follows the destination's current version and enablement. Import rejects template references and learning-item IDs because they belong to the source workspace. Use a workspace backup to transfer those dependencies alongside the document.


## 18. Material async admission (2026-10-21, phase 1)

| Id | Method/path | Authority | Contract |
| --- | --- | --- | --- |
| 225 | `POST /api/v1/material/questions/submissions` | Local human only | Confirmed async material plan, durable claim and one Core-owned admission slot; 202 is admission only. Existing status/cancel and all 120-second/model-purpose budgets remain. |

`POST /api/v1/material/questions/submissions` (`material_question_submit`) accepts only a confirmed frozen material plan with `execution_mode: "async"`. Preview remains `POST /api/v1/material/questions`. Absent mode preserves synchronous behavior. Both modes retain the existing 1–120 second budget, model-purpose caps, provider/model/endpoint and default thinking settings.

A 202 `archeaxis.material-question-admission/v1` acknowledges a durable claim and a registered Core-owned task, not an answer or a provider stop. One existing model admission slot is held until execution and postchecks finish; excess async requests receive 429 without a claim. Matching active retries acknowledge the same request, terminal retries read the stored receipt, and an unfinished claim without a live owner remains UNKNOWN and is never automatically repeated. The submitting HTTP/UI waiter does not own the accepted task.

Existing human-only material status/cancel routes retain the frozen request ID. Status distinguishes a registered async Core task (RUNNING), stored terminal answer/failure, and an unfinished unowned claim (UNKNOWN). Explicit cancel stops only the owned worker; provider stop remains UNKNOWN. Core restart/restore does not replay inference. Source/version/configuration/restore checks precede admission and follow execution. The UI can explicitly select async and poll that same request, stop waiting on navigation or UNKNOWN, and explicitly recover status without submitting another inference. The canonical DTOs are in `packages/contracts/v2/material-question.schema.json`; no new general runtime or conversion job kind is introduced.

Current successor checks: `cargo test -p archeaxis-api --test ingest_relations --offline` and `cargo test -p archeaxis-api --test material_question_api --offline`. These commands qualify only their explicit local test scope.


## 19. Single retained source identity consumer

| # | Method + path | Authorization | Contract |
| --- | --- | --- | --- |
| 226 | `GET /api/v1/sources/{source_id}` | Existing read token | Returns the exact canonical `SourceDto` (source_id, source_revision=sha256, original_name, imported_at); missing identity is 404. No capped listing, title matching, source creation or write. Finite Core operation `source_get`. |

The folder source opener binds this row to the selected member SHA before opening original bytes. It does not automatically choose a Document. The explicit relation consumer requires a current source-bound saved Document and selected same-batch targets; dirty state and an outstanding write block submission. Original Markdown CAS, current body, manual relations and unresolved loss remain distinct. One frozen apply is sent; an absent or inconsistent ACK remains UNKNOWN, with read-only reconciliation and no automatic resend/version rebase. This is source-contract wiring, not native-host or Owner acceptance. The current combined inventory has 137 method/path pairs.

## 20. Native session shutdown and writer drain

| No. | Method/path | Authority | Behavior |
| --- | --- | --- | --- |
| 227 | `POST /api/v1/system/shutdown` | Current human launch credential only; machine/observer refused | Strict `{session_id}` must match this launch. Returns 202 `archeaxis.session-shutdown/v1`, same session ID, state `draining`; this ACK is not proof of exit. |

This fixed native control route is installed in both launch shapes before launch authentication wraps the router. Bootstrap stdin remains EOF-delimited v2/v3, with no second stdin protocol. Unknown body fields are rejected; wrong session is 409, wrong credentials 401, machine/observer 403. Once closing begins, new business requests on existing connections are 503 and cannot write. Axum drains admitted HTTP responses, then the sole Store waits for existing Runtime/Executor holders, drains queued callbacks and checks the actual writer-thread result. Writer panic/join failure exits nonzero; an unfinished background owner cannot be reported as exit0.

The native host applies an eight-second graceful budget and a one-second forced-reap fallback. The window close button, Alt+F4 and the menu exit command enter the same draft-confirmation path. After confirmation the host waits off the event thread for its owned Core before calling `app.exit`. A direct OS exit can still enter the native cleanup fallback. When written, `core-shutdown-result.json` carries the PID, method, ACK, forced attempt, actual exit code and reap state. `GRACEFUL` requires a matching ACK and observed exit code 0 without force. Other outcomes include `FORCED`, `ERROR`, `ALREADY_EXITED` and `UNKNOWN`. Accepted background work has its own durable terminal result. Current-candidate native window and installed qualification are recorded separately.

The standalone backend launcher uses the same session shutdown API after its health check and on terminal Ctrl+C. It owns the console interrupt while Core drains. Run `start-backend.cmd --data-root <workspace-directory> --smoke` to check the packaged backend. Its JSON reports both health statuses, the shutdown acknowledgement, the termination method and the actual Core exit code. Smoke acceptance requires both HTTP 200 responses and a graceful close. An interrupted interactive launch retains the conventional exit status 130 and prints its Core shutdown result separately. The launcher regressions run with `python -m pytest tests/test_backend_runtime_safety.py -k smoke_requires_a_matching_shutdown -q`.

Checks: `cargo test -p archeaxis-api --test session_shutdown_process --offline`; `cargo test -p archeaxis-api --lib session_shutdown --offline`; `cargo test -p archeaxis-store-sqlite --test writer --offline`. The native backend's explicit-Core-path test is opt-in and is not an installed-runtime claim.

## 21. Bundled T3 definition lifecycle

| # | Method + path | Auth | Notes |
| --- | --- | --- | --- |
| 228 | `PUT /api/v1/capabilities/template.T3/definition` | Current human actor, workspace credential and restore epoch | Strict `{expected_epoch, action, version, sha256}`; actions install/enable/disable/update/rollback/uninstall use only bundled MIT first-party inert definitions v1/v2. Stale state is 409; unknown version/hash/transition is 400; nonhuman actor is 403. No package download or external execution. |

The existing capability list/detail includes `template.T3` with installed/enabled, selected definition/hash/snapshot and state_epoch. Generic enable/disable also advances this epoch and cannot enable an uninstalled template. New T3 applications must use the selected compiled definition and epoch; old unpinned clients may create only enabled installed v1. Disable/uninstall blocks new applications while existing versioned/unversioned documents, references, knowledge and learning remain readable and editable without new approval. Existing definition pins are immutable; their saved fields drive the editor independently of the current global definition. T1/T2 and ordinary saves retain existing behavior.

Schema 14 adds installed (default 1), definition_version (default 1), and state_epoch (default 0) to the existing capability_settings row. Restoring schema 13 first verifies its original snapshot/CAS, then migrates only the owned destination transactionally with the authorization fence. All previous rows must remain exact; only these default columns, schema number and authorized fence differ. Original schema-13 backups stay unchanged; rollback requires the original backup/Core rather than a schema-14 downgrade. Logical archives enforce the shipped schema-13 inventory and reject injected new columns.

Directed SQLite/archive/API tests use authored fixtures (SYNTHETIC); frontend commands are mocked and native bridge source is exercised in a harness. Actual 31-Source schema-13 upgrade, installed GUI, same-candidate full chain and exact-SHA CI remain separate qualification.

Directed checks: `cargo test -p archeaxis-api --test template_lifecycle --offline --locked`; `cargo test -p archeaxis-domain --test template_lifecycle --offline --locked`; `cargo test -p archeaxis-archive --test template_lifecycle_archive --offline --locked`.


## 22. Offline external-context candidate intake (2026-10-24)

| # | Method + path | Authorization | Contract |
| --- | --- | --- | --- |
| 229 | `GET /api/v1/machine/external-context/status` | Existing launch token; no actor-specific gate | Fixed status shape: provider `NOT_CONNECTED`, `provider_id: null`, and `raw_context_capture`, `network_fetch`, and `automatic_recall` all false. This is local configuration evidence, not provider connectivity. |
| 230 | `POST /api/v1/machine/external-context/candidates` | Human actor only; machine/Observer denied | Strict candidate-import JSON, at most 65,536 request bytes. Both `material_authorized` and `redaction_confirmed` must be true; provider/project namespace and `knowledge_candidate:import` scope must match the candidate. Only `AVAILABLE` source status is accepted. Returns 201 with the existing `DocumentDto`, containing a versioned AI-asset candidate with `UNVERIFIED_EXTERNAL` evidence assessment and no source payload. Repeated candidate identity is idempotent. Invalid semantic bounds return 400; wrong actor 403; oversized body 413; malformed JSON syntax 400; invalid typed data or unknown fields 422. No provider fetch, session/context capture, external URL follow, automatic recall, or knowledge adoption. |

Request bounds: candidate and nested UTF-8 byte limits, enums, and strict field sets are specified in `packages/contracts/v1/openapi-outline.yaml`; the serialized candidate is capped at 48,000 bytes inside the 65,536-byte HTTP envelope. The response reuses `packages/contracts/v1/core-document.schema.json#/$defs/DocumentDto`. Source: `crates/archeaxis-api/src/external_context.rs` and `crates/archeaxis-domain/src/external_context.rs`; directed API tests: `crates/archeaxis-api/tests/external_context_api.rs`. Source contract only; provider integration, installed runtime and Owner acceptance remain unqualified.

Directed offline checks: `cargo test -p archeaxis-api --test external_context_api --offline --locked`; `cargo test -p archeaxis-domain --test external_context_candidates --offline --locked`. Route/schema inventory: `python -m pytest tests/maintenance/test_contract_route_inventory.py -q`. These commands identify evidence artifacts; listing them is not a new execution claim.

## 23. Bounded persistent problem history (2026-10-28)

| # | Method + path | Authorization | Contract |
| --- | --- | --- | --- |
| 231 | `POST /api/v1/workspace/operation-failures/read` | Existing launch token and human actor only | Strict workspace/restore scope, at most 2,048 request bytes. Returns `FailureLogSnapshot`; the first read may initialize the independent metadata record through the canonical Store writer. Corrupt stored history is reported as `corrupt: true`, `log_generation: null` and no entries; it is not silently overwritten. |
| 232 | `POST /api/v1/workspace/operation-failures/append` | Existing launch token and human actor only | Strict scope, matching log generation and finite operation/code/reason metadata. Optional `status` may be absent or null, otherwise integer 0..599. Only the Core supplies entry identity, timestamps and counts. At most 50 entries and 65,536 stored bytes; matching failures less than 30 seconds apart may form one accumulated count. No arbitrary message, request body, business object ID, endpoint, credential or stack is accepted. |
| 233 | `POST /api/v1/workspace/operation-failures/clear` | Existing launch token and human actor only | Explicit clear with workspace/restore scope and matching generation. `log_generation` may be absent or null only for missing/corrupt history; healthy history requires its current generation. A successful transaction installs a fresh generation, so delayed old append/clear requests cannot repopulate or erase the new history. |

All three request objects reject unknown fields and use the 2,048-byte HTTP envelope. Workspace identity is 32 lowercase hex characters; restore epoch is `initial` or 32 lowercase hex characters. Generation, when present and non-null, is 32 lowercase hex characters. Request schemas are in `packages/contracts/v1/openapi-outline.yaml`; all 200 responses reuse `packages/contracts/v1/core-document.schema.json#/$defs/FailureLogSnapshot`.

Malformed JSON syntax returns 400; launch authentication failure 401; a nonhuman actor 403; stale scope/generation or an append against corrupt history 409; oversized body 413; typed JSON, unknown fields or invalid metadata 422; Store unavailability 503. Handler-mapped failures use `{error: "FAILURE_LOG_*"}`, rather than the generic reference error shape; extraction/authentication failures may have a different body. Unknown append or clear results remain unconfirmed until explicit readback; logging never proves business execution or permits automatic business replay.

The bounded record lives in `workspace_meta`, independently of working-state CAS, draft budgets and saved documents. Saved metadata survives Store reopen and is included in workspace backups; restored entries retain their earlier epoch, while new operations must use the current epoch. Manually opened raw diagnostic payloads remain session-local. Source contract and controlled SQLite/HTTP checks do not qualify a packaged application, installed runtime or Owner acceptance.

Directed offline check: `cargo test -p archeaxis-api --test operation_failure_log_api --offline --locked`. Route/schema inventory: `python -m pytest tests/maintenance/test_contract_route_inventory.py -q`. Sources: `crates/archeaxis-api/src/failure_log.rs` and `crates/archeaxis-domain/src/failure_log.rs`; frontend persistence races are covered separately in `frontend/src/__tests__/FailureLogPersistence.test.tsx`. These are check entry points, not a claim that this documentation update ran them.

## 24. Joplin JEX and RAW exchange (2026-11-22)

The shared native tag and attachment regression is runnable with `python -m pytest tests/test_joplin_exchange_tags.py -q`.

Import a `.jex` through the regular source import, then execute an `archive` job. Core selects the internal media type `application/x-joplin-jex`. The source-bound transform carries the note text. The archive worker 0.2.0 loss report stores native notes, notebooks, tags, note-tag relations and resource digests under `params.structure.joplin`. Body ranges are Unicode code-point offsets into the transform. The source members endpoint exposes the original bytes admitted within the standard archive limits.

The backend exchange command uses the launch session's `ARCHEAXIS_CORE_BASE` and `ARCHEAXIS_CORE_TOKEN`. From the repository root:

```text
python -m scripts.ingest.joplin_exchange save-notes JOB_ID
python -m scripts.ingest.joplin_exchange import-raw RAW_FOLDER
python -m scripts.ingest.joplin_exchange export JOB_ID --document DOCUMENT_ID --output edited.jex
python -m scripts.ingest.joplin_exchange export JOB_ID --document DOCUMENT_ID --version 2 --output selected-v2.jex
```

`save-notes` returns the document IDs. Repeating it reuses the initial note versions and preserves subsequent edits. `import-raw` reads Joplin item files and resource bytes from the selected directory, packages them for the same bounded archive route, and reports excluded paths. Documents carry the archive revision, original item ID, notebook path, timestamps and tag names.

`save-notes` resolves native Markdown note links against notes in the same selected archive. It saves the resolved relationships in a second source version pinned to each target's initial version, using the initial source version as the write precondition. The `note_links` result reports bound notes and any unresolved or omitted relationship projection. Resource and image references and code spans keep their original meaning. JEX export preserves the native Markdown link syntax.

An ordinary document draft save can edit the Markdown body or change the `tags` list in the leading `joplin-metadata` paragraph. A native tag title can contain spaces, Unicode and punctuation. The document and list APIs expose those titles as tags. Inline hashtags remain part of the note body.

`export` writes a new JEX for one or more `--document` selections. Without `--version`, each selection uses its latest saved version. A positive `--version` pins one selected document and uses its saved body and native tag selections. A changed Markdown body updates its two native update timestamps. Tag changes reuse existing native tag IDs where possible and create a shared tag for a new title. Removing a tag from a note removes only the corresponding native note-tag links. An edit confined to relationships preserves the note bytes and timestamps. The result lists changed, added and removed member names. An unchanged selection reproduces the original archive. Other generated metadata edits, rich-text formatting changes and edited HTML-source bodies require other writeback support. Client versions, actual directions and synchronization evidence are tracked in the [compatibility matrix](AAOS-KNOWLEDGE-COMPATIBILITY-MATRIX.json).

## 25. Folder CLI recovery

Run the cross-port interruption case with `python -m pytest tests/test_directory_batch.py -k interruption_preserves -q`.

`python -m scripts.ingest.directory_batch --root FOLDER --core URL` reads the Core workspace identity from `GET /api/v1/ingest-batches?limit=1`. The default JSONL journal belongs to the source folder, workspace ID and restore epoch. The CLI appends each completed file's outcome before moving to the next file. Starting Core on a different port can resume the same journal. Restoring the database gives the new epoch its own journal.

On first use of a workspace journal, the driver checks completed rows from an older URL journal against the source digest and, for enqueued members, the Core job's source and kind. `--manifest PATH` still selects a journal explicitly. An offline `--dry-run` uses the last observed binding for the URL. Older servers that return 404 for the identity route use URL journals. A job conflict counts as already enqueued only when the existing job names the requested source and kind.

## 26. Packaged course rendering

Check the packaged course donors with `python -m pytest tests/test_stage_backend_runtime_routes.py -k prebuilt_course_stage -q`.

When `course.general` is present, the backend stager copies the course contracts, lesson renderer and projection helpers from the selected checkout into `workers/course/donors/`. The locked desktop interpreter supplies Pydantic. For a prebuilt interpreter, `--dep-source` can supply its missing Pydantic distributions from an independent installation for the same Python ABI. Before publishing the manifest the stager loads the contracts and renderer with the packaged interpreter in isolated mode.

`POST /api/v1/courses/{id}/render` accepts the stored `artifact_id`. The lesson’s `frontmatter.knowledge_ids` references course components. The response’s `course.bindings` maps each `component_id` to the Core `knowledge_id`, `knowledge_version`, `source_id` and `source_revision`. The response’s `canonical_bindings_verified` is set after Core checks current bindings. The derived lesson can be saved through the ordinary document API.

To reuse an existing DeepTutor choice question as an OpenMAIC quiz, post to `/api/v1/courses/openmaic/scenes` with `create_request_id`, `source_question` and `request`. The `source_question` object contains `document_id`, `version` and `content_sha256` for the saved question. In `request`, select the `quiz` outline type and omit `source` and `content`. Core verifies the selected question and its material reference, then maps the stored prompt, options, key and explanation into one scene question. A new candidate requires the selected question to remain current through the commit. An exact retry can read a stored result without dispatching Node. The response reports `source_derivation: core_mapped_question_snapshot`. A suggested outline count remains part of the outline record. Once persisted, the actual count comes from the scene. Caller-authored and model-generated scenes retain their existing request forms. [Public guide validation](AAOS-UI-FIRST-EXECUTION-20261009.md#openmaic-selected-question-and-trilium)

To generate a new quiz from selected material, pass `ground_in_source: true` to `/api/v1/courses/openmaic/scenes/generate` with a quiz outline and a current `source` Document snapshot. Core reuses the outline's saved `source_text` only when the exact nonblank text occurs in the selected document's text projection and occupies at most 8,192 UTF-8 bytes. The excerpt enters the local model's user message, with the same input and prompt hashes checked in capture and replay. The persisted quiz record includes the source snapshot, excerpt digest and byte count. The prompt asks the model to explain correct and excluded choices using the excerpt. Invalid choice structure returns a bounded rule such as `QUIZ_ANSWER_ARITY` or `QUIZ_ANSWER_DUPLICATE` with position and counts. A candidate still requires review. [Real model validation](AAOS-UI-FIRST-EXECUTION-20261009.md#openmaic-grounded-generation-and-appflowy)

Slide, quiz and interactive generation share a durable dispatch record. Core reserves the request ID after prompt and provider admission and before the first model call. A request ID already bound to a different outline, scene type or request returns `409`. For a matching request with current source and outline snapshots, an unresolved dispatch returns `409` with `worker_outcome.status: UNKNOWN`. Slide and quiz report `SCENE_MODEL_DISPATCH_UNRESOLVED`, and the interactive response retains `INTERACTIVE_MODEL_DISPATCH_UNRESOLVED`. A known bounded failure, including a model timeout, replays the original status and response after restart with `retryable: false`. A retained claim from an earlier restore epoch suppresses dispatch and reports an unknown result. A fresh model attempt requires an explicit new request ID. A proved pre-dispatch failure leaves the original ID available. When a candidate is already saved, a matching request reads it back with `worker_invoked: false`.

To save a structured diagram through `POST /api/v1/courses/openmaic/scenes`, use the ordinary source snapshot, set `request.outline.type` to `interactive`, and pass `request.content` with `widgetType: "diagram"` and the donor `widgetConfig` with `type: "diagram"`, `diagramType`, `nodes` and `edges`. Omit `content.html`. Core supplies a fixed empty shell for the existing Worker. The desktop validates the graph before opening the optional preview. The preview can replay `widget_reveal`, `widget_highlight` and `widget_annotation` against saved node IDs and show `speech` as text. Use a node ID or `#` followed by the ID as the action target. The persisted rendering authorization remains false and the response retains the ordinary candidate and exact-retry semantics. [Local save and installed playback validation](AAOS-UI-FIRST-EXECUTION-20261009.md#openmaic-diagram-action-closure-20261201)

To include a fixed local PNG when saving a slide through `POST /api/v1/courses/openmaic/scenes`, set `request.outline.type` to `slide` and include one `image` element in `request.content.elements` with `source_reference: {kind: "source", source_id, sha256}`. The ordinary material snapshot still belongs in `request.source`. Core checks the registered source digest and the PNG bytes before dispatch and commit. This path accepts PNGs up to 8 MiB with dimensions of 1–4,096 pixels on each axis. The desktop reads the fixed original and displays it after checking its digest, media type and dimensions. The donor `src` field is preserved as data and never fetched by this reader. [Installed slide validation](AAOS-UI-FIRST-EXECUTION-20261009.md#j5-openmaic-bound-local-image-20261202)

The same slide route accepts one fixed local MP4 as a `video` element with the same `source_reference` and bounded canvas geometry, `autoplay: false`, and optional `ext: "mp4"`. Use an MP4 or M4V Source up to 8 MiB with a supported MP4 container and a video track. Include a single `{id, type: "play_video", elementId}` action targeting that element. The saved reader waits for the browser and a manual play request. The end event releases the next step. The user can also skip or stop the attempt without marking it complete. Reading position can be restored with playback paused. The donor `src` remains an opaque value. [Installed video validation](AAOS-UI-FIRST-EXECUTION-20261009.md#j5-openmaic-bound-local-video-20261202)

## 27. Anki package and edited field exchange

The note type and field writeback regression runs with `python -m pytest tests/test_anki_apkg_readback.py -k edited_field_export -q`.

Folder import and the host conversion selector route `.apkg` and `.colpkg` through `archive.inventory`. The archive result exposes `loss_receipt.params.structure.anki`. It includes note GUIDs, literal field HTML, note types and field names, tags, deck IDs/names, card IDs and imported scheduling values. Media child sources carry the original file names and decoded bytes. The parent’s `/original` response retains the exact native package. For `.colpkg` and the historical filename `collection.apkg`, `native_import_semantics` is `replace_collection`. For other `.apkg` files it is `merge_deck`. AAOS reads a snapshot in both cases. Anki’s own collection replacement is a separate operation.

After executing the archive job, `python -m scripts.ingest.anki_exchange --core URL save-notes JOB` saves source-linked ordinary documents. Each native field has a stable paragraph block. Edits use the regular document draft and version endpoints. `python -m scripts.ingest.anki_exchange --core URL export-fields JOB --document DOC --output edited.txt` writes selected saved fields for Anki text import with existing-note updates enabled. It uses the original note GUID and numeric note type ID so editing the first field, or an Anki display-name collision, preserves identity. The exchange targets a collection that already has these notes, types and media. Card scheduling, deck configuration and media changes are outside the text file. The complete native package remains available for backup.

New archive results project note type CSS and front, back and browser template markup as text. `python -m scripts.ingest.anki_exchange --core URL preview-card JOB --document DOC --version 1 --template-ordinal 0` expands basic fields and `FrontSide` from the selected saved document. The JSON response labels the representation `literal_markup`. The command supports standard note types and reports unsupported conditions, cloze, filters or missing older projections explicitly.

The normal sidecar input limit applies. The archive decoder reads a collection image up to 64 MiB and offers up to 50 media files within a 64 MiB decoded media budget. A capped extraction is reported in the loss receipt. The structured scheduling values describe the source. `anki.source_review_history` reports whether the source contains a review log, the total for included cards, and up to 5,000 recent entries using Anki’s native `id`, `cid`, `ease`, `ivl`, `lastIvl`, `factor`, `time` and `type` values. These are imported observations. The original package retains the full history, deck options and native template definitions. [Anki package manual](https://docs.ankiweb.net/manual/exporting) · [Anki text imports](https://docs.ankiweb.net/manual/importing/text-files)

## 28. Zotero public library and bibliography exchange

The web-record metadata projection is checked by `python -m pytest tests/test_adapters_longterm.py -k zotero_web_api -q`. The exchange and independent reader observations are in the compatibility matrix.

The backend CLI reads selected public Web API v3 group items or a collection. It stores the exact API replies and original bibliography files through the Core import API. Each bibliographic record becomes a source-linked, searchable Core document with editable title and abstract paragraphs. The original document version retains the CSL data, Zotero item data when available, and the source identity.

```text
python -m scripts.ingest.zotero_exchange --core URL import-public --group 415096 --item 44EYA42D
python -m scripts.ingest.zotero_exchange --core URL import-public --group 415096 --collection BJIVYRQM --page-size 50
python -m scripts.ingest.zotero_exchange --core URL --pandoc PANDOC import-file references.bib
python -m scripts.ingest.zotero_exchange --core URL --translator http://127.0.0.1:1969 export --document DOC_ID --format biblatex --output revised.bib
```

Use the existing Core launch token through `ARCHEAXIS_CORE_TOKEN`. A selected key addresses the record directly and reports `trashed_at_source`. Collection selection follows the published next-page links. The response lists collection ancestry, child metadata, and standalone non-bibliographic entries excluded from the document list. Exact pages and independently addressed child objects keep the same document usable across different page sizes. Attachment metadata includes its parent, native key, version and link mode. Downloaded attachment bytes need their own source receipt. [Zotero Web API v3](https://www.zotero.org/support/dev/web_api/v3/basics)

To associate an explicitly selected local file with a stored Zotero attachment, select that child key and the current version of its saved bibliography document.

```powershell
start-backend.cmd exchange --workspace $WorkspaceDb zotero attach-local --document $DocumentId --from-version 2 --attachment $AttachmentKey .\Selected.pdf
```

The command reads the pinned original attachment metadata, records the selected file as a Source, and adds one fixed Source relationship in a new document version. Repeating the same association returns the saved version. When the original metadata includes an MD5, the command checks it. Otherwise the receipt records an explicitly selected file without a Zotero hash. [Zotero attachment metadata](https://www.zotero.org/support/dev/web_api/v3/file_upload) · [Core qualification](AAOS-UI-FIRST-EXECUTION-20261009.md#zotero-local-file-and-notion-capture)

CSL JSON import and export use the built-in reader and writer. Bib(La)TeX import uses local Pandoc and keeps the entry key in the CSL `id` and `citation-key`. The default reader for `.bib` and `.biblatex` is BibLaTeX. Use `.bibtex` for the BibTeX reader. Select the executable through `--pandoc` or `ARCHEAXIS_PANDOC`. RIS import and RIS, BibTeX and BibLaTeX export use a local Zotero translation-server with its corresponding translators. The default service address is `http://127.0.0.1:1969`. [Pandoc bibliography formats](https://pandoc.org/MANUAL.html#specifying-bibliographic-data) · [Zotero translation-server](https://github.com/zotero/translation-server)

Export accepts repeated `--document` selections, writes a new file, and returns each exported document version plus the file digest. By default it reads the latest saved version of each selection. Add `--version N` with one `--document` to export a specific saved revision. That revision keeps the original source identity, citation key and unedited metadata. For Bib(La)TeX output, an explicit citation key takes precedence, with the CSL ID as the fallback. A native reader may generate its own key on subsequent export. RIS can omit the citation key, and the receiving program can reduce date precision. CSL exchange can omit native library tags. Collections, child relationships and attachment-file custody stay in the source records. The selected-version return was tested with installed CSL JSON. [Fixed bibliography return](AAOS-UI-FIRST-EXECUTION-20261009.md#zotero-fixed-bibliography-installed) · [Compatibility matrix](AAOS-KNOWLEDGE-COMPATIBILITY-MATRIX.json)

## 29. Obsidian Vault folder exchange

Check Markdown writeback and original encoding with `python -m pytest tests/test_obsidian_vault_exchange.py -q`.

`python -m scripts.ingest.obsidian_vault --core URL import VAULT --receipt vault-import.json` reads one selected folder. The existing Core Vault classifier and folder import APIs preserve relative paths, original bytes and source revisions. UTF-8 Markdown becomes an editable, source-bound document. Canvas, Bases and attachments retain their original bytes. The receipt lists excluded files, notes retained only as sources, link results and the mapping from note paths to document IDs. Core resolves original wikilinks and embeds within its link and size limits. Notes above 256 KiB have an explicit link-index omission. They remain editable when their canonical editor JSON fits 1 MiB. Larger notes within the folder limit retain their original bytes. The source system retains application settings and trash.

`python -m scripts.ingest.obsidian_vault --core URL export --receipt vault-import.json --output NEW_VAULT` writes the latest saved revisions of the selected notes. For older folder batches use `export --batch ID --document "References/Note.md" DOC_ID --output NEW_VAULT`, repeating `--document` for each edited note. Other members retain the original bytes. Set `ARCHEAXIS_CORE_TOKEN` for the running human session. Keep the receipt outside the export folder. Its parent directory must exist, and the export folder must be new.

Markdown source paragraphs, ordinary paragraph edits, headings, the editor’s bold mark and hard line breaks have an explicit Markdown representation. For unsupported rich-text nodes the command reports the issue before publishing the new folder. Unchanged notes retain their original encoding, BOM and line endings. Each export reports the selected document version, source digest and exported digest. Obsidian can run a preserved `.base` view against the returned Vault. The local incremental exchange is described below. Plugin state and general Bases queries require separate qualification. [Obsidian CLI](https://obsidian.md/help/cli)

`python -m scripts.ingest.obsidian_vault --core URL project-base --receipt vault-import.json --base "Templates/Bases/Albums.base" --context "References/Jazz.md" --view Genre` saves the supported contextual table as an ordinary AAOS collection. The base and embedding note must belong to the same completed import batch. The adapter recognizes the documented Genre table shape and its same-batch links. The result pins the base revision, embedding note and row documents at their original import versions. Repeating the request reads the same collection. Open the saved document from the library to read its `Genre` view. The receipt describes projection losses. Vault export preserves the original file and Markdown embed. Live refresh, in-note rendering and writeback of the projected table are outside this command.

## 30. Incremental Obsidian Vault sync

Run the interrupted write, rename and block identity regressions with `python -m pytest tests/test_obsidian_vault_sync.py -q`.

Use the same Core URL and human session token as in §29. On the first sync, supply the receipt for the files present at the last exchange. The command compares each file with that baseline, so edits made before connecting are included.

```text
python -m scripts.ingest.obsidian_vault --core URL sync VAULT --receipt vault-import.json
python -m scripts.ingest.obsidian_vault --core URL sync VAULT
python -m scripts.ingest.obsidian_vault --core URL sync VAULT --add-document "Practice/Session.md" DOC_ID
python -m scripts.ingest.obsidian_vault --core URL sync VAULT --resolve "References/Album.md" vault CONFLICT_ID
```

An edit to a connected Markdown file saves a new version of the same Core document, with the incoming original bytes, a source relation and the expected predecessor version. A Core edit writes the latest supported Markdown back to the same path. New Vault notes can become documents, and changed attachments, Canvas and Bases files retain their original bytes. A unique same-content move with the same extension retains its binding. A file removed from the folder leaves the exchange selection and remains retrievable in Core. A move combined with a content edit or a duplicate hash may be observed as removal and addition.

For a connected Markdown member, `PUT /api/v1/ingest-batches/{batch_id}/members/{ordinal}/relations` applies the incoming editor and WikiLink projection in one Core document transaction. It pins the original manifest member, current document version and content hash, workspace and restore epoch. The `vault_pull` body pins the incoming source and provides the editor, revision basis and connected original member ordinals. For a proved same-suffix Markdown move, optional `moved_members` entries provide `ordinal`, `current_path`, `proof_source_id` and `proof_sha256`. Core verifies the Vault path origin and matches the same bytes to the original member or an earlier saved connected Vault baseline for that document. The current path supplies the relative link directory. The existing document ID, original manifest identity and fixed target version remain stable. A moved referrer without a verified baseline is reported for retry.

For a Markdown document added after the original connected manifest, `PUT /api/v1/ingest-batches/{batch_id}/documents/{document_id}/vault-relations` validates its fixed v1 Document and exact Vault Source origin. Connected pulls may carry bounded `late_notes` witnesses with a path, Document ID and original Source ID and hash. The original manifest remains immutable. The adapter captures new note identities before projecting changed links. A connected pull can send optional `vault_pull.refresh_missing_links` for a referrer whose Markdown has stayed unchanged. Core verifies the referrer's original Source, current editor content, selected missing-link ordinals and targets, and the late-note witnesses. It appends only newly resolved relations and preserves existing relations and versions. Ambiguous or unresolved selections do not create a version. Legacy cursors without Core's missing-link report can recover it for referrers that still match the immutable original bytes.

For a same-byte move of a note added after import, optional `vault_pull.moved_late_notes` binds `document_id`, `current_path`, `proof_source_id` and `proof_sha256` to its fixed original `late_notes` entry and a verified connected baseline. Links resolve in the current path namespace. The original Source, document ID and fixed target version remain stable. A rename without a body edit does not create a document version.

For an absent or stale cache report, `refresh_missing_links.discover` can use an empty `links` map. Core verifies the current editor body against the observed Markdown, including paragraphs, headings, supported bold spans and hard breaks from the Vault writer. It then accepts only links that were missing in the namespace without the newly added targets and now resolve to one of those targets. This also handles a previously pushed edit or equal independent writes that converged. Authored Markdown whose serialization cannot be proved returns `authored_markdown_unverified`. The adapter reports that reason and preserves the existing relations and version.

The command reports the Core result as `link_projection`. WikiLinks without fragments resolve among connected fixed targets. A `#^name` link or embed can pin a unique named paragraph already projected from the target's original Markdown. An ordinary unique plain ATX heading jump pins its heading block at fixed version 1. A heading section uses the usual `embed` relation with a fixed heading target. The editor attribute `archeaxis_obsidian_heading_sections` records the same fixed target under that relation's ID. Core compares the literal v1 section with the bounded original Markdown up to the next top-level heading of equal or higher rank. The reader shows that fixed section as text. Older readers use the standard fixed heading block. A missing or incomplete section projection is reported as unresolved. A removed or unresolved link clears its prior generated relation when Core can reconstruct its exact origin and target. The previous projection uses its own verified path selection. Hand-authored relations, other explicitly selected block mappings and historical versions retain their fixed identities. A note above the link-index budget keeps its saved body and original bytes, with the projection limit reported in the result. Reindexing outside the connected manifest has separate scope.

When both sides change one note, the result identifies the Vault source revision, Core document version, previous common digest, and `conflict_id`. Other files continue syncing. Use `vault` or `aaos` and the ID from the result you reviewed to select which side to keep on that path. The ID binds the path, workspace, restore epoch and both compared versions. A stale choice returns exit 2 and presents the current conflict, or asks for a fresh sync if the conflict has disappeared. It leaves the file at that path intact. For an older cursor with no conflict ID, run a normal sync first. Exit 2 also identifies files to retry and unsupported document projections. The previous Core version and captured Vault alternative remain available.

The Vault keeps its last shared versions in `.aaos-sync/cursor.json` with the Core workspace ID and restore epoch. Interrupted outbound file writes are recovered at the next sync. To reconnect a different folder, use `export --receipt VAULT/.aaos-sync/cursor.json --output NEW_VAULT --save-receipt exported.json`, then `sync NEW_VAULT --receipt exported.json`. Keep the receipt outside the new folder. The export reports any outstanding conflicts in the original connection and materializes the current Core selection. The local command runs on demand. Background watching and the hosted Obsidian Sync service remain outside this command.

### Recover a Vault after a Core backup restore

After a formal workspace restore, use a fresh Core session and the saved connection cursor from the same workspace. Recover into a new folder and pair it using the new receipt.

```text
python -m scripts.ingest.obsidian_vault --core URL export --receipt SAVED_CURSOR.json --after-restore --output RECOVERED_VAULT --save-receipt recovered.json
python -m scripts.ingest.obsidian_vault --core URL sync RECOVERED_VAULT --receipt recovered.json
```

The first command reads the restored batch, verifies the last shared Markdown or source bytes for each selected file, and checks any recorded conflict alternatives. It exports the versions currently in the restored Core, including edits made since recovery. A missing pinned revision or a mismatching baseline stops publication of the folder. The receipt records the old and new restore epochs. The original folder and its cursor can be kept as they were.

## 31. CommonMark structure in text extraction

Check the production reader's Markdown structure with `python -m pytest tests/test_text_format_facts.py -k markdown -q`.

For a Markdown source, submit the existing `text.extract` job and execute it using the normal jobs API. The text output and line anchors preserve the source projection. The JSON in `GET /api/v1/jobs/{id}/outputs/loss_report` exposes structure under `params.format`. The default Python installation includes the CommonMark reader. The result names its parser, version and profile.

The outline includes ATX and setext headings, visible labels and one-based heading lines. The report counts block quotes, list items, fenced and indented code blocks, links and images. `code_fence_count` counts delimiter lines. Link and image entries carry their destination, optional title and the first line of their containing block. Images also carry alternative text. Each retained list has a cap indicator and a separate total. The folder exporter can preserve a local image at its relative path. The parser reads references without fetching their targets.

Leading Vault property mappings, wikilinks and embeds have separate fields. A minimal older worker without the parser still returns the text and its line anchors. Its structure report identifies the missing dependency, the line-pattern reader and its partial coverage. The observed examples and candidate are listed in the [compatibility matrix](AAOS-KNOWLEDGE-COMPATIBILITY-MATRIX.json). [CommonMark 0.31.2](https://spec.commonmark.org/0.31.2/) · [markdown-it-py](https://markdown-it-py.readthedocs.io/en/latest/using.html)

## 32. Evernote ENEX notes and annotations

With the local Core session URL and token supplied through the existing environment, the following commands import a notebook and export a new, annotated copy.

~~~shell
python -m scripts.ingest.evernote_exchange import notebook.enex --pandoc /path/to/pandoc
python -m scripts.ingest.evernote_exchange export-annotated --document DOCUMENT_ID --output returned.enex
~~~

The ENEX adapter stores the original file and its decodable nonempty attachments through the Core imports API. Each note becomes an independently editable document bound to the ENEX SHA-256 and its position in that export. Equal titles in the same file have separate document IDs. The Markdown projection uses a local Pandoc HTML reader. Each ENML media reference is matched against its native MD5 and MIME type. Unambiguously matched inline media links to the stored attachment and creates a relation to the fixed Source SHA-256 in the saved document version. Missing media remains unresolved. An idempotent replay of an older import keeps its existing document version. Encrypted material and recognition data remain in the original. Native internal note links retain their Evernote targets.

The visible tag header contains a JSON list of native names. Spaces, punctuation and numeric names are supported in ENEX tags. The existing document API accepts title and tag changes as well as appended plain paragraphs. Pass one or more document IDs from a single source to export the complete original notebook with those changes. A selection with no changes returns the original bytes. A revision that replaces the imported rich body remains readable in AAOS and is outside annotated ENEX writeback. Select a new output filename.

The XML annotation regressions run with `python -m pytest tests/test_evernote_exchange.py -q`. The native tag projection is checked by `cargo test -p archeaxis-domain --test document_tags enex_tag_names --locked --offline`. Source-bound Core, attachment, external reader and research package observations are in the [compatibility matrix](AAOS-KNOWLEDGE-COMPATIBILITY-MATRIX.json). [Evernote ENEX format](https://evernote.com/blog/how-evernotes-xml-export-format-works) · [Evernote resource identity](https://dev.evernote.com/legacy/doc/articles/data_structure)

## 33. Notion Markdown and CSV exchange

For authorized API response files, the independent `import-api` command reads Notion `2026-03-11` captures. Put each original successful JSON response beside a `capture.json` manifest. For each selected page, list its exact GET path and any captured block or property GET replies, including each paging cursor in `query`. The manifest stores only the method, path, query, status and response filename.

```json
{
  "schema": "archeaxis.notion-api-capture/v1",
  "notion_version": "2026-03-11",
  "responses": [
    {
      "method": "GET",
      "path": "/v1/pages/ab979ada-4e97-4791-a4c3-97bfb1fadd90",
      "query": {},
      "status": 200,
      "file": "page.json"
    }
  ]
}
```

```powershell
start-backend.cmd exchange --workspace $WorkspaceDb notion import-api .\CapturedNotionApi
```

This profile preserves the original replies along with native page, data source, block and property IDs. Captured relation targets resolve to fixed imported page versions. Uncaptured targets and page children stay explicit in the result. This command operates offline on the selected replies. [Notion API versioning](https://developers.notion.com/reference/versioning) · [Captured property paging](https://developers.notion.com/reference/property-item-object) · [Core qualification](AAOS-UI-FIRST-EXECUTION-20261009.md#zotero-local-file-and-notion-capture)

Use the existing Core session URL and launch token with the local exchange command. The import result maps ZIP member paths to editable page and table document IDs. Select the documents whose current content belongs in the new export.

~~~shell
python -m scripts.ingest.notion_exchange import workspace.zip
python -m scripts.ingest.notion_exchange export --document PAGE_ID --document TABLE_ID --output returned.zip
~~~

The adapter preserves the original ZIP and imports nonempty content files through Core. Markdown page links, row properties, parent paths and linked files can reference exact original sources in the workspace graph. The import result lists missing link targets. A page fragment remains in Markdown. Each UUID-named CSV snapshot becomes a text-column collection. Every row occurrence points to its own immutable source block. A full CSV and a view with the same database name, ID, directory and bytes share one collection. Different exported snapshots remain independently editable. CSV omits the native property schema, formula definitions and view rules.

Writeback takes the Markdown body and the text cells of the original ordered rows and columns. Other ZIP members retain their original bytes, including attachments and platform metadata. A selection without content changes returns the original ZIP verbatim. The destination must be a new file. The single-ZIP profile accepts up to 5,000 members and 64 MiB expanded. Oversized table projections and empty files remain in the original. The offline exchange uses no Notion account. [Notion export formats and workspace limits](https://www.notion.com/help/export-your-content)

The reader and writeback regressions run with `python -m pytest tests/test_notion_exchange.py -q`.

Ordinary file import also accepts the ZIP through Core's archive conversion. It exposes content files as child sources with their own jobs. The 50-member extraction allowance counts content before recognized Finder metadata. In the portion inspected, the worker checks the native signature of a .DS_Store or the AppleDouble v2 signature and a matching companion path. Unmatched lookalikes remain eligible as ordinary files. Identified records stay in the original ZIP and are listed in `structure.member_extraction.container_metadata` in the loss report. The offline exchange command above supplies the editable database projection. The ordinary archive regression runs with `python -m pytest tests/test_worker_archive_route.py -k finder_metadata -q`.

## 34. Packaged knowledge exchange

The full backend configuration stages the registered exchange clients inside the existing `shared` resource. In a Windows terminal, set `$WorkspaceDb` to the database path when using the PowerShell examples. Pass `--workspace` before the format name. The launcher also accepts `--backend-root` in that position to select an existing backend installation. The following command imports an offline Notion export.

~~~bat
start-backend.cmd exchange --workspace "D:\My library\workspace.sqlite" notion import "D:\Exports\Projects.zip"
~~~

`start-backend.cmd exchange --help` lists the formats. For the writeback options of a specific client, run a command such as `start-backend.cmd exchange notion export --help`. With the desktop closed, the client opens the selected database through the packaged Core and supplies that session's human credential internally. The Core enforces its single-writer lock. A successful command prints the format result to standard output and the confirmed Core shutdown to standard error. Both the format operation and a graceful shutdown must succeed for a zero exit code. Evernote ENEX-to-Markdown and the Zotero bibliography translations retain the external tools described in their respective sections.

Vaults accept CSL JSON, RIS, BibTeX and BibLaTeX files as attachments. A note can reference the preserved bibliography file by its original name. The packaged entry regression runs with `python -m pytest tests/test_packaged_knowledge_exchange.py -q`.

## 35. Logseq file graph exchange

Open the folder containing the graph's pages and journals. Import reads Markdown and Org files with mldoc 1.5.7, the dependency selected by Logseq Desktop 0.10.15. Supply a local copy of that package's index.js with `--mldoc` or set `ARCHEAXIS_LOGSEQ_MLDOC`. The adapter also recognizes the pinned package installed under the current directory. Use the bundled course Node runtime when available, a local Node on PATH, or select it with `--node`. The parser runs locally. [Logseq Desktop dependency](https://github.com/logseq/logseq/blob/0.10.15/package.json) · [Logseq file graph and block references](https://github.com/logseq/docs/blob/628cdde0b6f1d90c4722e2bfebb2fd00a5186825/pages/Block%20Reference.md)

~~~bat
start-backend.cmd exchange --workspace "D:\My library\workspace.sqlite" logseq import "D:\Exports\Graph" --mldoc "D:\Tools\node_modules\mldoc\index.js"
start-backend.cmd exchange --workspace "D:\My library\workspace.sqlite" logseq block --graph GRAPH_ID BLOCK_UUID
start-backend.cmd exchange --workspace "D:\My library\workspace.sqlite" logseq block --graph GRAPH_ID BLOCK_UUID --text "Updated first line"
start-backend.cmd exchange --workspace "D:\My library\workspace.sqlite" logseq query --graph GRAPH_ID --mldoc "D:\Tools\node_modules\mldoc\index.js" "(property type book)"
start-backend.cmd exchange --workspace "D:\My library\workspace.sqlite" logseq export --graph GRAPH_ID --output "D:\Exports\Returned graph" --mldoc "D:\Tools\node_modules\mldoc\index.js"
~~~

The import returns a graph ID stored in Core and editable document IDs. Each outline block retains its level, parent and original syntax. A unique native block ID can be read or edited across the graph. The block command preserves its property drawer and continuation text. Page names, native namespaces, aliases, block references, embeds and local asset links resolve against the selected graph. Document relations pin the target's imported version. Missing or ambiguous targets appear in the import result. Reimport an externally edited graph to create a new snapshot and retain earlier versions.

The read-only query command accepts a single `(property KEY VALUE)` equality clause over block properties. Value may match a single-word value or page reference. Results identify the saved document version and block and include original and content hashes. The response states how many pages were checked, which were skipped, and whether the results were truncated. Unsupported expressions return an argument error.

Source files under pages, journals, assets, whiteboards and draws, plus logseq/config.edn, are retained within the per-file 64 MiB allowance. Whiteboards and configuration are retained as files. A page above Core's editor limits or with unreadable content remains available as an original. Export writes a new folder. Unchanged files retain their source bytes. Changed pages accept plain text edits to the existing blocks and are reparsed to verify native block identities and hierarchy. Incremental sync, changing the outline structure in AAOS, the running Logseq Desktop client, and Logseq DB graphs have separate qualification. The targeted check runs with `python -m pytest tests/test_logseq_exchange.py -q`.

## 36. Local structured model answers

The standalone Windows backend distributed with desktop 0.1.00 can run the portable `fast-local` supplement. Extract it to its own directory and open `start-fast-local.cmd`. Select the original backend's `start-backend.cmd` if prompted. A second command-line argument selects a workspace. The shortcut uses a separate workspace in the current user's LocalAppData by default. Load the `aaos-fast-4b` instance in local LM Studio before requesting a prediction. [Windows instructions](../../scripts/release/fast_local_profile/README.zh-CN.md)

An integrating host may start the supplement's `start-backend.py` using the original `runtime/python.exe` with `--backend-root <backend> --machine-profile fast-local --data-root <workspace>`. The launcher can discover its adjacent `fast-local-profile.json` or accept an explicit `--machine-profile-root <supplement>`. It uses the SDK in the supplement and the interpreter, Node and Core in the selected backend. [Download, runtime and quality results](AAOS-UI-FIRST-EXECUTION-20261009.md#portable-fast-local-office)

A complete backend built with `--lmstudio-sdk-dir` and its app-local OpenMAIC Node records the selected worker in `lmstudio_sdk.default_machine_worker`. Its native and standalone launch profiles both route `machine.answer` to that worker. A structured answer or retest using the registered `aaos-fast-4b` instance at `http://127.0.0.1:1234/v1` uses the packaged SDK and the per-request reasoning budget. Other endpoints, models and ordinary text follow their configured transport. A standalone operator's explicit `--machine-worker` or `--machine-profile` selection takes precedence. The existing `0b014775` downloads use the supplement procedure above. [Candidate verification](AAOS-UI-FIRST-EXECUTION-20261009.md#bundled-default-machine)

An operator can select the LM Studio SDK for structured answers on the existing local `fast-local` profile. Use the project Node runtime and its installed `@lmstudio/sdk` version from `config/model-profiles/lm-studio.json`. Prepare the worker using the project development launcher.

```powershell
.\.venv\Scripts\python.exe scripts/runtime/dev.py -- node scripts/runtime/lm_studio_profile.mjs stage-worker fast-local
```

The command prints the worker script path and a `stage-worker.json` receipt. Pass the script path to the standalone launcher for the current session. The backend profile supplies the interpreter and every other route. Starting the next session without the option uses the packaged worker again.

```powershell
.\start-backend.cmd --machine-worker "D:\path from stage-worker\workers\machine\worker_machine_answer.py" --data-root "D:\My library"
```

An updated launcher can reuse an existing backend directory. Pass `--backend-root` with the directory containing its Core, runtime and worker profile. Relative data directories belong to the selected backend. Add `--smoke` to observe the selected worker's live handshake and shut down. The staged machine worker carries its inventory, transport and material-check resources. Its Node executable and SDK installation remain local to this machine. Load the registered model using the existing `load fast-local` operation before inference.

Call `POST /api/v1/machine/answers` with the current knowledge grant, the selected model identifier and the usual `response_format`. A governed asset additionally requires its own current grant. The staged worker uses the SDK for this model's structured requests on the declared local LM Studio lane. It reserves room within the requested output limit for final JSON. The effective reasoning limit is the smaller of the profile's 1,536 tokens and three quarters of `max_tokens`. The published answer and its loss receipt include the observed model, endpoint, `protocol=lmstudio-sdk`, SDK version, effective reasoning budget and stop reason. Core validates the final object and binds its evaluation to the original answer. Standard HTTP structured output is documented by [LM Studio](https://lmstudio.ai/docs/developer/openai-compat/structured-output).

The focused worker and launcher checks are `python -m pytest tests/test_worker_machine_answer.py -k staged -q` and `python -m pytest tests/test_backend_launcher_routes.py -k session_worker -q`.

On the backend shipped with desktop 0.1.00, one structured request to the default HTTP worker filled the local model's 4,096-token context and returned `503 NO_FINAL_ANSWER`. The failed task remained readable after restart. Selecting the prepared SDK worker in a new session and submitting a new request for the same material produced a complete answer. The model matched all six expected outcomes on that synthetic archive. The SDK and its Node runtime were present on the test machine. [Request results and fixed material](AAOS-UI-FIRST-EXECUTION-20261009.md#repaired-backend-source-readback)

## 37. Git commit snapshots

Git can put a selected commit and its files in a ZIP. Supply the full commit ID to `git archive`. Import the resulting file as an ordinary AAOS source and run its archive conversion. The completed job can be used to save a searchable revision index and return the original bytes. Git stores the commit ID in the ZIP comment. [Git archive documentation](https://git-scm.com/docs/git-archive).

```powershell
git archive --format=zip --output=snapshot.zip COMMIT -- README.md docs
.\start-backend.cmd exchange --workspace "D:\My library\workspace.sqlite" git save --job JOB_ID --commit COMMIT
.\start-backend.cmd exchange --workspace "D:\My library\workspace.sqlite" git export --job JOB_ID --member README.md --output "D:\Exports\README.md"
```

The saved document binds the original ZIP source revision to the declared commit, each separately retained repository-relative path and its Core source digest. The optional `--commit` compares the supplied full object name with the comment before the operation. A caller seeking repository provenance can compare the returned bytes with `git show COMMIT:path` in the source repository. Omit `--member` to export the original ZIP. Existing destination files are preserved. Archive extraction limits still apply to individually accessible files. Editing a Git working tree, writing commits and synchronization have separate qualification.

The focused check runs with `python -m pytest tests/test_git_snapshot_exchange.py -q`.

## 38. Reading a SiYuan block document

Run the focused check with `python -m pytest tests/test_siyuan_exchange.py -q`.

For a converted `.sy` file in a registered folder import, a host can request `GET /api/v1/ingest-batches/{batch_id}/members/{ordinal}/siyuan-blocks/{native_block_id}/assets`. Use the SiYuan block ID listed in the file's completed conversion. The reply pins the original note's Source ID and SHA-256 and identifies the conversion attempt. Each resolved attachment includes the imported target Source ID, SHA-256 and an `original_url` that returns its bytes. The lookup uses that folder's selected members. A missing or ambiguous member carries its own `unbound` reason. A known block with no recorded assets returns an empty list.

This lookup concerns the original SiYuan block and a batch-root `assets/` member. Creating an editable AAOS block, transferring the batch to another workspace, and writing back to SiYuan are separate operations. The [current source and Windows check](AAOS-UI-FIRST-EXECUTION-20261009.md#siyuan-native-block-assets) identify the version containing the read endpoint.

Import a UTF-8 `.sy` file through the ordinary source or folder entry and choose the reading conversion. The existing `text` job resolves the file as `application/x-siyuan`. Its `text` output contains the readable projection. The `loss_report` output exposes source block IDs, parent IDs, text spans, block references, local attachment paths and inline memos in `params.format`.

The reader handles Spec 2 and Spec 3 documents. It presents tab content in source order and marks references outside the file as unbound. Local asset paths are locators. Unimplemented node types are reported among the omitted subtrees. The source original can be returned unchanged through `GET /api/v1/sources/{id}/original`. Native notebook archives, encrypted documents, other spec versions, visual layouts, sync and writing back to SiYuan have separate requirements. [SiYuan format](https://github.com/siyuan-note/siyuan/blob/e6794a0c44976269591c2e1633c29dc44ca379e4/docs/SY-FORMAT.md)

A user may select an attachment as a separate ordinary Source through `POST /api/v1/imports`. On the saved document, append a `related` target with `kind=source`, its Source ID and original SHA-256 to `editor_json.attrs.archeaxis_relations`. Preserve the editor content and save through `PUT /api/v1/documents/{id}/draft` with the expected version. Read the target through `GET /api/v1/sources/{id}/original` and check the returned bytes against the pinned digest. This document-level relation leaves the native block locator unbound.

For one official Spec 2 note and PNG, the v2 relation reopened after a cold restart. The existing AAOS portable Document export and import endpoints transferred both originals to an empty AAOS workspace. The restored v1 relation opened the same PNG through the importer's Source mapping. Both content-derived IDs kept the same values. The native block lookup above and the native-file return below have independent receipts.

### Editing a SiYuan copy

The exchange client uses the fixed Source revision and the ordinary AAOS Document versions. Use `save` with an existing successful SiYuan text job to get a Document ID, or select a previously saved Document whose editor blocks carry the native IDs. Use `blocks` to list its editable paragraphs and headings. The following example changes one plain-text block. For the standalone exchange client, run `exchange.cmd` in place of `start-backend.cmd exchange` from the unpacked backend directory.

~~~bat
start-backend.cmd exchange --workspace "D:\My library\workspace.sqlite" siyuan save JOB_ID
start-backend.cmd exchange --workspace "D:\My library\workspace.sqlite" siyuan save-batch-references BATCH_ID JOB_ID OTHER_JOB_ID
start-backend.cmd exchange --workspace "D:\My library\workspace.sqlite" siyuan blocks --document DOCUMENT_ID
start-backend.cmd exchange --workspace "D:\My library\workspace.sqlite" siyuan block --document DOCUMENT_ID BLOCK_ID --text "Revised paragraph"
start-backend.cmd exchange --workspace "D:\My library\workspace.sqlite" siyuan export --document DOCUMENT_ID --output "D:\Returned\20200915214115-42b8zma.sy"
~~~

Use `save-batch-references` with completed `.sy` conversions from the same registered folder to project their native block links. It first saves or reuses the initial Document versions, then saves the relationships as v2 of each source and pins each target to its v1 native block. The result lists unresolved, ambiguous and unprojected references. Repeating the same selection preserves later edits. The native `.sy` export retains its original block-reference markers.

The same command recognizes SiYuan's native embed form that selects a single literal block ID. Each embed node becomes a fixed block preview in the saved reading view, including multiple nodes created by SiYuan's multi-selection action. The command adds the embed relations to the current source draft with a version precondition and preserves its body and existing relations. `block_embeds` reports the saved version and omitted entries.

Add `--embed-results PATH` to import results captured in SiYuan. The UTF-8 JSON has `schema` set to `archeaxis.siyuan-embed-results/v1`, a `runtime_version` string and a `captures` array. Each capture contains `source_sha256` for the original `.sy` bytes, `block_id` for the native query-embed node, `query_sha256` for the UTF-8 bytes of its exact `NodeBlockQueryEmbedScript.Data`, and `block_ids` in observed result order. Select the completed conversion jobs for the source and result documents in the same folder batch. A matching capture replaces only its saved result rows. An empty `block_ids` array clears that embed's current results and keeps previous Document versions. If a result target is missing or ambiguous, the existing snapshots remain and `block_embeds.external_results` reports the unresolved capture. AAOS treats the supplied results as a declared external observation and stores fixed block previews. Dynamic query definitions stay in the original `.sy`.

Choose an existing destination directory and the original native filename. The destination file must be new. With a supported text change, the export updates the selected text and the timestamps for the selected block, its block ancestors, enclosing heading sections and the document root. An unchanged projection returns the original bytes. This operation covers Spec 2 and 3 paragraphs and headings with a single text node and valid timestamps. Preserve the notebook-relative layout when placing existing attachments beside the returned note. The client exports the note file. [SiYuan format](https://github.com/siyuan-note/siyuan/blob/e6794a0c44976269591c2e1633c29dc44ca379e4/docs/SY-FORMAT.md) · [Download and Windows evidence](AAOS-UI-FIRST-EXECUTION-20261009.md#siyuan-native-copy-return)

For a note saved from a registered folder batch, export its notebook-relative path and the files under `assets/` resolved by Core. Select the batch containing the same original note revision and its files. The destination must be new and its parent must exist. An unresolved attachment stops the export before publishing the destination. The receipt gives the note path, each copied asset's revision and the conversion's count of omitted subtrees. [Windows readback](AAOS-UI-FIRST-EXECUTION-20261009.md#siyuan-notebook-attachments)

~~~bat
start-backend.cmd exchange --workspace "D:\My library\workspace.sqlite" siyuan export-folder --document DOCUMENT_ID --batch BATCH_ID --output "D:\Returned\NotebookCopy"
~~~

Both note and folder export read the latest saved revision by default. Use `--version N` to select a specific saved revision. The selected note keeps its fixed source and Core resolves attachments from the same registered folder batch. [Installed fixed-version return](AAOS-UI-FIRST-EXECUTION-20261009.md#siyuan-zotero-installed-joint-update)

When a previously imported file acquires a supported conversion route, an explicit rerun of the folder driver checks its retained source ID, digest and extension. It enqueues the newly available conversion on that source, using the same content-derived job ID on retry. An unchanged member with a completed enqueue continues to skip. The focused checks are in `tests/test_text_format_facts.py` and `tests/test_directory_batch.py`.

## 39. Windows image OCR providers

Run the focused check with `python -m pytest tests/test_worker_ocr_engine_selection.py -q`.

The released 0.1.00 package runs the `image.ocr` job with its bundled Python 3.13.14. To use Tesseract on a Windows computer, install or unpack Tesseract 5.5.0.20241111 and place the English and simplified Chinese traineddata files in one directory. The tested releases and SHA-256 values for the installer and both language files are in the [project OCR lock](../../scripts/ci/windows_ocr.lock.json). [Tesseract Windows release](https://github.com/tesseract-ocr/tesseract/releases/tag/5.5.0) · [tessdata_fast 4.1.0](https://github.com/tesseract-ocr/tessdata_fast/tree/4.1.0)

From the standalone backend directory, the following PowerShell example selects OCR for the current session. Set the two paths to your installation. The desktop executable can also be started from the same shell.

```powershell
$env:TESSERACT_CMD = 'C:\OCR\tesseract.exe'
$env:TESSDATA_PREFIX = 'C:\OCR\tessdata'
$env:ARCHEAXIS_OCR_TESSDATA = $env:TESSDATA_PREFIX
$env:ARCHEAXIS_OCR_LANG = 'chi_sim+eng'
$env:ARCHEAXIS_OCR_ENGINE = 'tesseract'
.\start-backend.cmd
```

The subsequent source worker also supports the registered local RapidOCR provider. Choose `rapidocr` in `ARCHEAXIS_OCR_ENGINE` to use it directly. With `auto`, Tesseract is tried first. If the worker interpreter lacks the RapidOCR package, the worker invokes the declared compatible Python in isolation and sends the image through standard input. It loads the three existing model files selected in the capability registry. The job's loss receipt includes the actual engine, runtime, Python version and input digest. When the registered runtime or a model is missing, the job reports the unavailable resource. The 0.1.00 download has the earlier worker. [RapidOCR 1.4.4 distribution and Python support](https://pypi.org/project/rapidocr-onnxruntime/1.4.4/)

## 40. Trilium format-version 2 ZIP notes

Run the focused check with `python -m pytest tests/test_trilium_exchange.py -q`.

The source exchange CLI accepts an exact HTML member path from a native Trilium ZIP. It saves the complete ZIP and the chosen HTML source through Core before projecting one plain list. Export takes the workspace document ID and explicit version. Version 1 returns the original archive bytes. After a text-only edit of existing list items, the returned ZIP keeps the native metadata and all other member contents. The destination must be a new file.

```powershell
python -m scripts.ingest.trilium_exchange --core http://127.0.0.1:42127 import .\demo.zip --member 'root/Trilium Demo/Inbox/Grocery list for today.html'
python -m scripts.ingest.trilium_exchange --core http://127.0.0.1:42127 export --document $documentId --version 2 --output .\demo-edited.zip
```

Use the normal Core human session for the selected workspace. The staging inventory registers the same client under `start-backend.cmd exchange trilium`. The source qualification used the official `v0.107.0` demo with a Windows release Core. Changes to note structure, metadata, attributes or links have independent acceptance. [Exact acceptance scope](AAOS-UI-FIRST-EXECUTION-20261009.md#openmaic-selected-question-and-trilium)

For a note with a direct native PDF inclusion, the same `import` command matches the HTML reference and archive relation, reads ordered plain text, and preserves the original ZIP, HTML and PDF as Sources. The imported note records the selected PDF as a fixed Source. Select version 1 to return the original archive for this profile. [Native PDF inclusion](AAOS-UI-FIRST-EXECUTION-20261009.md#trilium-native-included-pdf)

## 41. AppFlowy historical Folder exchange

Run the focused check with `python -m pytest tests/test_appflowy_exchange.py -q`.

Use the source exchange CLI to select the legacy `flowy-database.db` member of a local backup ZIP. The import uses a configured Node executable and locally available Yjs 13.6.28. The source manifest stages the CLI and decoder. Supply the Yjs package directory explicitly. The CLI retains the original ZIP, SQLite member and CRDT update in Core and projects the historical folders, views and native UUIDs into Documents. Repeated import preserves later workspace edits. The last-opened pointer and trash state are recorded independently of the parent edges.

```powershell
python -m scripts.ingest.appflowy_exchange --core http://127.0.0.1:42127 import .\board.zip --sqlite-member 'data_dev/203386813669183488/flowy-database.db' --node $NodeExe --yjs $YjsPackage
```

Select the workspace's normal human Core session. The default export returns the original ZIP. To rename a view, change the name in the first paragraph after `AppFlowy historical view: ` and save. To restore a view recorded in the historical trash, change its `state` paragraph from `Recorded in historical trash.` to `No matching record in historical trash.` and save. Each return accepts one of these edits. Select the saved version and the local Yjs package when exporting.

```powershell
start-backend.cmd exchange --workspace $WorkspaceDb appflowy export --document $ViewDocumentId --output .\Original.zip
start-backend.cmd exchange --workspace $WorkspaceDb appflowy export --document $ViewDocumentId --version 2 --node $NodeExe --yjs $YjsPackage --output .\Updated.zip
```

The edited return writes a new legacy backup. Restoring a view removes its original Yjs trash entry while preserving the UUID, parent, sibling order and last-opened pointer. Current RocksDB state, page bodies, live AppFlowy write-back and synchronization have separate acceptance. [Import verification](AAOS-UI-FIRST-EXECUTION-20261009.md#openmaic-grounded-generation-and-appflowy) · [Installed rename verification](AAOS-UI-FIRST-EXECUTION-20261009.md#appflowy-historical-view-name-return) · [Trash restore verification](AAOS-UI-FIRST-EXECUTION-20261009.md#appflowy-historical-trash-restore)

## 42. OneNote native section paragraphs

Run the focused check with `python -m pytest tests/test_onenote_exchange.py -q`.

The source exchange client reads one binary `.one` section up to 16 MiB. Supply the Java executable and the Apache Tika 4.1.0 application distribution with its Microsoft parser module. The adapter uses the selected local tools to extract XHTML with embedded parsing and OCR disabled. It saves the original and the XHTML as two Core Sources, then makes an ordinary editable Document. Its numbered paragraph positions describe the extracted stream. The original is accessible through the Document's pinned Source, and a related Source links to the XHTML.

Empty embedded markers produced by Tika remain in the pinned XHTML. When present, the Document records their positions under `embedded_placeholders`. Each position is the number of readable paragraphs before the marker, so `0` means before the first paragraph. The report marks `content_extracted` as false. The section binary retains the original embedded content for use by its native application.

```powershell
python -m scripts.ingest.onenote_exchange --core http://127.0.0.1:42127 import .\section.one --java $JavaExe --tika-jar $TikaAppJar --staging-dir $ExistingScratchDirectory
```

Use the normal human Core session. The staging inventory registers the same client as §34's packaged `onenote` and leaves Java and Tika as explicit local inputs for import. Return the binary original using version 1. Choose Markdown to return the ordered readable text of a selected saved version.

```powershell
start-backend.cmd exchange --workspace $WorkspaceDb onenote export --document $SectionId --version 1 --format original --output .\Original.one
start-backend.cmd exchange --workspace $WorkspaceDb onenote export --document $SectionId --version 2 --format markdown --output .\Edited.md
```

The Markdown projection carries the text of the saved version. Native page boundaries, ink, attachments, native formatting and OneNote write-back have separate acceptance. [Windows source qualification](AAOS-UI-FIRST-EXECUTION-20261009.md#onenote-section-import) · [Installed export and reimport](AAOS-UI-FIRST-EXECUTION-20261009.md#installed-onenote-craft-fixed-exports)

## 43. Anytype AnyBlock v2 directory

Run the focused check with `python -m pytest tests/test_anytype_exchange.py -q`.

Select an unpacked AnyBlock `2.0` directory with its `index.json`. The source client preserves the files and projects ordinary text blocks, supported properties and explicit object or attachment relations into Core Documents and Collections. Supported filters expose text, single-choice values and calendar dates. Original option IDs and arrays, complete timestamp values and unresolved IDs remain in the source material and metadata. Re-import of the same bundle preserves its existing document identities.

```powershell
python -m scripts.ingest.anytype_exchange --core http://127.0.0.1:42127 import .\AnyBlockExport
python -m scripts.ingest.anytype_exchange --core http://127.0.0.1:42127 export --document $BundleDocumentId --output .\ReconstructedAnyBlock
```

Use the workspace's normal human session. The staging inventory registers the same commands under `start-backend.cmd exchange anytype`. The default export checks the pinned manifest and recreates the original bundle. Select an imported native note ID and a saved AAOS version for a single-line plain paragraph return.

```powershell
start-backend.cmd exchange --workspace $WorkspaceDb anytype export --document $BundleDocumentId --note $NativeNoteId --version 2 --output .\RevisedAnyBlock
```

The packaged command opens the selected workspace with its own Core session. Close other writers to that workspace before running it. The paragraph return changes only the selected native JSON text string. A separate single-choice return uses an edited Collection version and a native property ID to update one existing editable choice and its native option ID. Select exactly one changed cell and an option already defined by the pinned bundle.

```powershell
start-backend.cmd exchange --workspace $WorkspaceDb anytype export --document $BundleDocumentId --note $NativeNoteId --property $NativePropertyId --collection-version 2 --output .\RevisedChoice
```

Rich text and structural changes in AnyBlock, the Anytype application and sync have separate acceptance. [Installed original bundle evidence](AAOS-UI-FIRST-EXECUTION-20261009.md#anytype-anyblock-v2-exchange) · [Selected note return](AAOS-UI-FIRST-EXECUTION-20261009.md#anyblock-selected-paragraph-return) · [Selected native choice return](AAOS-UI-FIRST-EXECUTION-20261009.md#native-docmost-attachments-and-anyblock-choice)

## 44. Roam Research local graph JSON

Run the focused check with `python -m pytest tests/test_roam_exchange.py -q`.

Choose a local unpacked Roam JSON graph containing nested pages and blocks. The source client holds the original graph in Core, preserves native page and block UIDs, and projects explicit references by native target ID. Missing references retain their source IDs. Unchanged imports preserve later edits.

```powershell
python -m scripts.ingest.roam_exchange --core http://127.0.0.1:42127 import .\Graph.json
python -m scripts.ingest.roam_exchange --core http://127.0.0.1:42127 export --document $DocumentId --version 2 --output .\GraphCopy.json
```

Use the normal human Core session. The staging inventory also registers `start-backend.cmd exchange roam`. While editing, retain the title, existing block IDs and hierarchy. Export applies supported plain-text edits from the selected page version to a copy of the pinned graph. It also supports changing an entire standalone `((UID))` block to refer to another existing block in that same graph when the original text and native reference arrays agree. The return updates both native reference fields when both exist. Version 1 returns the original bytes. [Windows source qualification](AAOS-UI-FIRST-EXECUTION-20261009.md#roam-native-json-exchange) · [Selected block-reference return](AAOS-UI-FIRST-EXECUTION-20261009.md#roam-selected-native-block-reference)

## 45. Bear backup and TextPack

Run the focused check with `python -m pytest tests/test_bear_exchange.py -q`.

Choose a local Bear `.bear2bk` archive. The client preserves the full archive, projects its active plaintext notes and declared tags, and retains trash and encrypted items in the backup index. Note and attachment identities use the native member paths within that archive. The same backup can be imported again without replacing its saved Documents.

```powershell
python -m scripts.ingest.bear_exchange --core http://127.0.0.1:42127 import .\Backup.bear2bk
python -m scripts.ingest.bear_exchange --core http://127.0.0.1:42127 export --document $BearNoteId --output .\NoteCopy.textpack
start-backend.cmd exchange --workspace $WorkspaceDb bear export --document $BearNoteId --version 2 --output .\NoteV2.textpack
start-backend.cmd exchange --workspace $WorkspaceDb bear import .\NoteV2.textpack
```

Use the normal human Core session. The staging inventory registers the client under `start-backend.cmd exchange bear`. Export without a version or with version 1 returns the original note's Markdown, metadata and attachments as a new TextPack v2. A fixed later version can append one plain paragraph to the original Markdown. The remaining members stay byte-identical. Import can also read one active Bear TextPack. A standalone note retains inline tags in its Markdown. The backup-level tag catalogue remains in the original backup. Bear application restore and encrypted recovery have separate acceptance. [Original sample](AAOS-UI-FIRST-EXECUTION-20261009.md#bear-backup-exchange) · [Selected version return](AAOS-UI-FIRST-EXECUTION-20261009.md#bear-selected-textpack-version)

## 46. RemNote JSON profile

Run the focused check with `python -m pytest tests/test_remnote_exchange.py -q`.

The source client supports the bounded `rem.json` array profile described by the pinned third-party fixture. It saves the original JSON and maps plain text, ordered children and explicit references by their IDs. Missing targets, image records and portals retain diagnostic metadata.

```powershell
python -m scripts.ingest.remnote_exchange --core http://127.0.0.1:42127 import .\rem.json
python -m scripts.ingest.remnote_exchange --core http://127.0.0.1:42127 export --document $DirectoryDocumentId --format markdown --output .\RecoveredOutline.md
```

Use the normal human Core session. The staging inventory registers the client under `start-backend.cmd exchange remnote`. Choose `--format json` to return the original bytes in a new file. The verified input was a synthetic fixture. [Core receipt and scope](AAOS-UI-FIRST-EXECUTION-20261009.md#remnote-profile-core)

## 47. Tana editable TIF 2.1

Run the focused check with `python -m pytest tests/test_tana_exchange.py -q`.

Choose a local editable TIF `2.1.0` JSON file. The client preserves the original and projects the outline, checkbox states, fields, options, Supertags and explicit references into Core. On an existing leaf, edit its plain text name or toggle its existing native Boolean checklist state at `attrs.tana.isDone`. Keep its identity, order and other metadata.

```powershell
python -m scripts.ingest.tana_exchange --core http://127.0.0.1:42127 import .\project.tif.json
python -m scripts.ingest.tana_exchange --core http://127.0.0.1:42127 export --document $OutlineDocumentId --version 2 --output .\ProjectCopy.tif.json
```

Use the normal human Core session. The staging inventory registers `start-backend.cmd exchange tana`. Version 1 returns the original file. Export writes to a new file and uses the selected document version for supported leaf text and checklist changes. Full storage JSON backups, the Tana application and sync remain outside this verified file journey. [Official fixture and Windows evidence](AAOS-UI-FIRST-EXECUTION-20261009.md#tana-tif21-exchange)

## 48. Outline Markdown ZIP

Run the focused check with `python -m pytest tests/test_outline_exchange.py -q`.

Choose a local Outline Markdown export. The client keeps the original archive, projects page hierarchy from the export paths and resolves local assets using their full archive paths. Legacy document IDs without an available map remain unresolved. Re-importing the same original preserves later AAOS edits.

```powershell
python -m scripts.ingest.outline_exchange --core http://127.0.0.1:42127 import .\OutlineExport.zip
python -m scripts.ingest.outline_exchange --core http://127.0.0.1:42127 export --document $OutlineDocumentId --version 2 --output .\OutlineCopy.zip
```

Use the normal human Core session. The staging inventory registers the client under `start-backend.cmd exchange outline`. Select version 1 to return the original archive. A supported edit to an existing page body returns a new ZIP with that page changed and other members preserved. Outline application import and sync have separate acceptance. [Windows source qualification](AAOS-UI-FIRST-EXECUTION-20261009.md#outline-markdown-zip-exchange)

A saved page can also return one changed inline image destination. The old and selected destinations must resolve to different PNGs already in the same archived collection's uploads. The image edit keeps the rest of the page and every other ZIP member unchanged. The response identifies the selected member and its SHA-256. [Selected image return](AAOS-UI-FIRST-EXECUTION-20261009.md#outline-selected-archived-png)

## 49. Logseq DB SQLite and Build EDN

Run the focused check with `python -m pytest tests/test_logseq_db_exchange.py -q`.

Use an exported, closed Logseq DB SQLite snapshot or Build EDN 65.22. The SQLite path invokes the operator-supplied official Logseq CLI using an isolated copy. Core stores the selected original and generated Build EDN individually. The projection supports pages, ordered blocks and observed checkbox, number and node-reference properties. An omitted native UUID stays unknown.

```powershell
start-backend.cmd exchange --workspace $WorkspaceDb logseq-db import .\Graph.sqlite --node $NodeExe --logseq-cli $OfficialCliMjs
start-backend.cmd exchange --workspace $WorkspaceDb logseq-db import .\Graph.edn --assets-dir .\assets
start-backend.cmd exchange --workspace $WorkspaceDb logseq-db export --document $GraphIndexId --format original --output .\Returned.sqlite
start-backend.cmd exchange --workspace $WorkspaceDb logseq-db export --document $GraphIndexId --format edited-edn --page-document $PageId --version 2 --block $BlockId --output .\Edited.edn
start-backend.cmd exchange --workspace $WorkspaceDb logseq-db export --document $GraphIndexId --format edited-edn --page-document $PageId --version 2 --block $BlockId --property :user.property/evidence --output .\EditedRelation.edn
```

The EDN path accepts `import .\Graph.edn` without Node. Use `--format edn` to recover the retained EDN. For an edited return, select one existing block pinned by the index and provide the saved page version. Without a property selector, the export changes that block's plain title literal. With `--property`, it returns one existing single-value node relation to another explicit UUID in the same graph. The edited file carries the original hierarchy, untouched fields and identifiers. The official Logseq importer can build a new graph from this file. When exporting that graph again, Logseq may omit block UUIDs that no longer have references. [Official command-line and Core evidence](AAOS-UI-FIRST-EXECUTION-20261009.md#logseq-db-official-sqlite-return) · [Selected relation return](AAOS-UI-FIRST-EXECUTION-20261009.md#logseq-db-selected-native-relation)

When a native export has an accompanying asset directory, `--assets-dir` checks each declared UUID filename against the native size and SHA-256. Matching files become Core Sources linked to their fixed asset blocks. The command reports missing and unsupported assets. Omit the option to import the EDN alone. Existing export commands return one EDN or SQLite file. [Selected PNG preservation](AAOS-UI-FIRST-EXECUTION-20261009.md#logseq-db-migrated-png-source)

## 50. External H5P.MultiChoice observation

Run the focused check with `python -m pytest tests/test_h5p_external_activity.py -q`.

Use the external capture and exact original question parameters already retained as Core Sources. The selected immutable knowledge version must anchor to the parameter Source. The helper validates the original parameter and capture bytes against the selected digests. Package and subcontent identity come from matching caller and capture claims.

```powershell
start-backend.cmd exchange --workspace $WorkspaceDb h5p-observation save --knowledge $KnowledgeId --package-sha256 $PackageSha --params-sha256 $ParamsSha --subcontent $QuestionId --attempt $AttemptId --capture-source $CaptureSourceId --capture-sha256 $CaptureSha
start-backend.cmd exchange --workspace $WorkspaceDb h5p-observation read --knowledge $KnowledgeId --package-sha256 $PackageSha --params-sha256 $ParamsSha --subcontent $QuestionId --attempt $AttemptId
start-backend.cmd exchange --workspace $WorkspaceDb h5p-observation resume --knowledge $KnowledgeId --package .\OriginalCourse.h5p --params-sha256 $ParamsSha --subcontent $QuestionId --attempt $AttemptId
```

The helper saves a local-only teaching observation. Read returns the external choice draft and captured answered event fields. Core marks the observation `not_scored`. Direct activity provider admission, player dependencies, verified xAPI statements and official grade or review scheduling use their existing contracts. [External observation evidence](AAOS-UI-FIRST-EXECUTION-20261009.md#h5p-local-observation-record)

Resume reads the local original package, binds the archived `H5P.MultiChoice 1.9` question in its Course Presentation to the same retained parameters, and returns initialization options for the separately run `h5p-standalone 3.8.2` player. The options carry the saved choice draft. Starting the player with these options leaves the prior observation and scoring state intact.

## 51. BookStack Portable ZIP

Run the focused check with `python -m pytest tests/test_bookstack_exchange.py -q`.

Choose a local BookStack Portable ZIP with `data.json` and its archived files. The client preserves the original, reads the book, chapter and page hierarchy in native order, and binds recognized in-package references by object kind and ID. External attachments remain link metadata.

```powershell
start-backend.cmd exchange --workspace $WorkspaceDb bookstack import .\Export.zip
start-backend.cmd exchange --workspace $WorkspaceDb bookstack export --document $BookStackPageId --version 2 --output .\Returned.zip
```

Select the import index or a version 1 source document for the original ZIP. The versioned page path supports a plain-text edit inside an existing standalone HTML paragraph with source order, other members and link targets retained. The original preserves HTML that has no editable projection. When the source has at most 128 named text tags, import also returns a `tags` document for the `BookStack page tags` collection. To return a tag edit, save one new text value on an existing row and select the saved collection version with `--document $BookStackTagsId`. The return keeps the tag name, row order, page reference and other ZIP members. Larger tag sets remain in the original backup. BookStack application restore, wider editor coverage and live synchronization have separate acceptance. [Windows Core and public export evidence](AAOS-UI-FIRST-EXECUTION-20261009.md#bookstack-portable-zip-demo) · [Installed tag return](AAOS-UI-FIRST-EXECUTION-20261009.md#desktop-compact-update-bookstack)

## 52. Wiki.js 3 Markdown storage tree

Run the focused check with `python -m pytest tests/test_wikijs_exchange.py -q`.

Choose a bounded Wiki.js 3 Markdown file tree with language-prefixed paths such as `en/admin/general.md`. The importer keeps exact original files, recognizes supported front matter and resolves in-tree links and attachments from the archived paths.

```powershell
start-backend.cmd exchange --workspace $WorkspaceDb wikijs import .\WikiStorage
start-backend.cmd exchange --workspace $WorkspaceDb wikijs export --document $WikiStorageIndexId --output .\ReturnedWikiStorage
```

The original file tree returns in a new directory by its pinned index. A selected plain Markdown revision can be returned with its original YAML, file path and reference destinations.

```powershell
start-backend.cmd exchange --workspace $WorkspaceDb wikijs export --document $WikiStorageIndexId --page-document $WikiPageDocumentId --version 2 --output .\RevisedWikiStorage
```

Use both page and version arguments for a selected saved revision. The source profile retains the file structure and does not reconstruct database-specific properties, permissions, Gallery rendering or synchronized access. [Official tree](AAOS-UI-FIRST-EXECUTION-20261009.md#wikijs-v3-official-storage-roundtrip) · [Selected revision](AAOS-UI-FIRST-EXECUTION-20261009.md#wikijs-selected-version-return)

## 53. AFFiNE BlockSuite workspace snapshot ZIP

Run the focused check with `python -m pytest tests/test_affine_exchange.py -q`.

Use a local BlockSuite workspace snapshot ZIP with supported version 2 page and workspace metadata. The client retains the original ZIP, projects native block IDs and order, and connects the supported image and page references to the indexed targets.

```powershell
start-backend.cmd exchange --workspace $WorkspaceDb affine import .\BlockSuiteSnapshot.zip
start-backend.cmd exchange --workspace $WorkspaceDb affine export --document $AffineIndexId --output .\ReturnedSnapshot.zip
```

The default return is the recorded original archive. The current source command can also return a saved page revision with one plain paragraph change. Select the imported **page** ID and a saved version at least 2. The command requires the original source, page title, block order, formatting and references to remain consistent.

```powershell
python -m scripts.ingest.affine_exchange --core $LocalCore export --document $AffinePageId --version 2 --output .\RevisedSnapshot.zip
```

The source CLI also accepts `affine import <ZIP> --marked-text` to project supported link and italic runs. The profile uses its own import identities so existing unmarked imports remain replayable. Select its saved page version to return one existing run's text. The URL, marks, neighboring runs, block identity and other archive members are preserved. Full application restore, SQLite, other markup and interactive canvas semantics have separate acceptance. [Official workspace snapshot evidence](AAOS-UI-FIRST-EXECUTION-20261009.md#affine-official-blocksuite-snapshot-return) · [Selected paragraph return](AAOS-UI-FIRST-EXECUTION-20261009.md#affine-selected-text-return) · [Selected marked text](AAOS-UI-FIRST-EXECUTION-20261009.md#affine-marked-selected-run)

## 54. Confluence 3.2 space XML ZIP

Run the focused check with `python -m pytest tests/test_confluence_exchange.py -q`.

Use a Confluence Space XML export for build 1810. The importer keeps the original archive, maps native page and body identities, retains local references and page attachments, and records directly identified history entries separately.

```powershell
python -m scripts.ingest.confluence_exchange --core $LocalCore import .\ConfluenceSpace.xml.zip
python -m scripts.ingest.confluence_exchange --core $LocalCore export --document $SpaceIndexId --output .\ReturnedSpace.zip
python -m scripts.ingest.confluence_exchange --core $LocalCore export-page --document $ConfluencePageId --version 2 --output .\ReturnedPage.zip
```

The renderer presents wiki text and basic headings. The original archive retains authoring data beyond that projection, such as macros and permissions. The space index export returns the exact original ZIP. `export-page` reads the specified saved version of an imported current page. It can return isolated plain wiki paragraphs in a new ZIP, retaining the original page and BodyContent IDs, links, attachments, permissions, and native version/history metadata. Code and noformat sections, marked-up paragraphs, and structural edits fall outside this profile. A page version with unchanged content returns the original archive. The installed CLI is also available through the command in §34. Server restore and Cloud synchronization retain separate acceptance. [Official XML and HTML comparison](AAOS-UI-FIRST-EXECUTION-20261009.md#confluence-32-official-space) · [Installed selected page return](AAOS-UI-FIRST-EXECUTION-20261009.md#installed-confluence-selected-page-return)

## 55. RAGFlow workflow template JSON

Run the focused check with `python -m pytest tests/test_ragflow_exchange.py -q`.

The exchange client imports a workflow DSL JSON file as an original and a static reading document. Use the imported document ID to retrieve the original bytes or derive a JSON Canvas from the fixed first version.

```powershell
start-backend.cmd exchange --workspace $WorkspaceDb ragflow import .\workflow.json
start-backend.cmd exchange --workspace $WorkspaceDb ragflow export --document $WorkflowDocumentId --format original --output .\ReturnedWorkflow.json
start-backend.cmd exchange --workspace $WorkspaceDb ragflow export --document $WorkflowDocumentId --format canvas --output .\Workflow.canvas
```

The original and its pinned document retain source coordinates and edge handles. The portable drawing uses static text cards, directional edges and integer coordinates. The observed input is one official v0.24.0 template whose DSL contains `graph` and `components`. This exchange does not run workflows, perform retrieval or write changes back to RAGFlow. [Core exchange evidence](AAOS-UI-FIRST-EXECUTION-20261009.md#ragflow-direct-workflow-file)

## 56. MaxKB knowledge-base QA CSV

Run the focused check with `python -m pytest tests/test_maxkb_exchange.py -q`.

Select the simplified Chinese three-column QA CSV. The importer keeps the source and creates a document of answers and a Core collection linking each question to its original answer block. Omit `--answer-version` to return the exact source, or select one saved plain-text answer revision via the imported collection ID.

```powershell
start-backend.cmd exchange --workspace $WorkspaceDb maxkb import .\MaxKB-QA.csv
start-backend.cmd exchange --workspace $WorkspaceDb maxkb export --document $QuestionsCollectionId --answer-version 2 --output .\ReturnedMaxKB-QA.csv
```

The edited return preserves the questions, section titles and answer order. It re-encodes the CSV when an answer changes. The official v2.10.7-lts reader consumed the resulting CSV. Live server writeback, retrieval and XLSX have separate acceptance. [MaxKB exchange evidence](AAOS-UI-FIRST-EXECUTION-20261009.md#maxkb-qa-csv-selected-answer)

## 57. WeKnora FAQ JSON

Run the focused check with `python -m pytest tests/test_weknora_exchange.py -q`.

Import the JSON from the WeKnora FAQ example or a file using the same array of FAQ entries. The import returns the ID of the FAQ document. Native v0.9.1 exports include a positive int64 `id` per entry. This optional ID must be unique within the file and is retained as decimal text (`source_entry_id`) in the projection and lookup so the editor cannot round it. It is separate from the local block ID. Lookup searches version 1 by an exact standard or alternate question. It returns the ordered answer candidates and their fixed document and block IDs. Disabled entries and entries listing the input as a negative question are skipped.

```powershell
start-backend.cmd exchange --workspace $WorkspaceDb weknora import .\FAQ.json
start-backend.cmd exchange --workspace $WorkspaceDb weknora lookup --document $FaqDocumentId --question "质保多长时间"
start-backend.cmd exchange --workspace $WorkspaceDb weknora export --document $FaqDocumentId --output .\ReturnedFAQ.json
```

Use the returned block reference and the import's source ID and digest to cite an answer in a research document. Export writes the original bytes to a new file. The source client and its staged entry are verified. Service search, edited return, sync and installation of this client have separate acceptance. [Runtime evidence](AAOS-UI-FIRST-EXECUTION-20261009.md#weknora-faq-research)

## 58. Dify knowledge pipeline YAML

Import a Dify `rag_pipeline` DSL `0.1.0` file. The saved document keeps the original YAML and a reading projection of nodes, directions, ports and source coordinates.

```powershell
start-backend.cmd exchange --workspace $WorkspaceDb dify import .\Pipeline.yml
start-backend.cmd exchange --workspace $WorkspaceDb dify export --document $PipelineId --format original --output .\Returned.yml
start-backend.cmd exchange --workspace $WorkspaceDb dify export --document $PipelineId --format canvas --output .\Pipeline.canvas
```

The Canvas gives a static drawing with integer positions. Pipeline execution, live knowledge-base data and Dify application synchronization are outside this operation. [Dify verification](AAOS-UI-FIRST-EXECUTION-20261009.md#dify-static-knowledge-pipeline)

## 59. FastGPT dataset CSV

Run the focused check with `python -m pytest tests/test_fastgpt_exchange.py -q`.

Select the native FastGPT dataset CSV. Import returns a collection whose rows reference the fixed question and answer blocks. Multiple custom index columns stay distinct. Where present, the metadata column must contain a JSON object.

```powershell
start-backend.cmd exchange --workspace $WorkspaceDb fastgpt import .\Dataset.csv
start-backend.cmd exchange --workspace $WorkspaceDb fastgpt lookup --document $CollectionId --version 2 --index "年休假学习资料"
start-backend.cmd exchange --workspace $WorkspaceDb fastgpt export --document $CollectionId --version 2 --output .\Returned.csv
```

The default version 1 exports the exact source. A selected saved revision can update the original custom indexes or metadata, preserving the question, answer and row identity. The lookup matches an exact custom index. Service retrieval, API sync and XLSX have separate acceptance. [FastGPT verification](AAOS-UI-FIRST-EXECUTION-20261009.md#fastgpt-dataset-selected-index)

## 60. Capacities object response JSON

Run the focused check with `python -m pytest tests/test_capacities_exchange.py -q`.

Use a previously obtained Capacities API 1.0 `GET /object` JSON response. Import retains the source, native structure and collection IDs, typed properties, and block identities. Supported text and text marks project into the reading document.

```powershell
start-backend.cmd exchange --workspace $WorkspaceDb capacities import .\Object.json
start-backend.cmd exchange --workspace $WorkspaceDb capacities export --document $ObjectDocumentId --version 2 --output .\ReturnedObject.json
```

Omit `--version` to return the exact original. A selected later version can return one existing plain-text block edit or one text change in an existing single-run rich-text property. The return preserves the property's name, native token style, document structure and collection references. Live collection lookup, authenticated API writes and full-space migration have separate acceptance. [Original sample verification](AAOS-UI-FIRST-EXECUTION-20261009.md#capacities-official-object-text-return) · [Rich-text property return](AAOS-UI-FIRST-EXECUTION-20261009.md#capacities-selected-richtext-property)

## 61. Docmost HTML space export

Run the focused check with `python -m pytest tests/test_docmost_exchange.py -q`.

Use a Docmost HTML ZIP with `docmost-metadata.json`. Import records the parent tree and local page links in a collection whose rows point to the original page documents. For the native included-image profile, each exported `img` path referring to an included `files/<UUID>/…` member is linked to an immutable Source on its page.

```powershell
start-backend.cmd exchange --workspace $WorkspaceDb docmost import .\Space.zip
start-backend.cmd exchange --workspace $WorkspaceDb docmost export --document $DocmostCollectionId --page $NativePageId --version 2 --output .\Returned.zip
```

Omit both `--page` and `--version` for the exact original. The edited return accepts one plain-text edit to an existing standalone HTML paragraph and keeps the other archive members. Docmost service import, inline media rendering, rich editing and synchronization have separate acceptance. [Docmost verification](AAOS-UI-FIRST-EXECUTION-20261009.md#docmost-official-html-export-tree) · [Native included-image verification](AAOS-UI-FIRST-EXECUTION-20261009.md#native-docmost-attachments-and-anyblock-choice)

## 62. Feishu Docx v1 list-blocks response

Run the focused check with `python -m pytest tests/test_feishu_exchange.py -q`.

Import a saved successful Feishu Docx v1 JSON response containing Page and Text blocks. The projection preserves child order, safe text links and the response's page boundary. Unresolved parent or child IDs stay visible, and incomplete metadata remains attached to the imported document.

```powershell
start-backend.cmd exchange --workspace $WorkspaceDb feishu import .\SavedBlocks.json
start-backend.cmd exchange --workspace $WorkspaceDb feishu export --document $BlocksDocumentId --format original --output .\Returned.json
start-backend.cmd exchange --workspace $WorkspaceDb feishu export --document $BlocksDocumentId --format markdown --output .\Reading.md
start-backend.cmd exchange --workspace $WorkspaceDb feishu export-update --document $BlocksDocumentId --version 2 --output .\BlockUpdate.json
```

The original and Markdown exports use an unchanged imported projection. `export-update` reads a specified saved AAOS version of a complete response and emits a local Update Block request. It accepts text edits within one existing Text block. The request carries the full native elements array, stable document and block IDs, and original styles or encoded links. Supply `--document-revision-id` with a revision from the Feishu document metadata when that revision is known. It is separate from the AAOS version. Leaving it empty omits the query field. The Feishu API then targets its most recent document revision. Live writes and pagination retain separate acceptance. [Feishu Update Block](https://open.feishu.cn/document/server-docs/docs/docs/docx-v1/document-block/patch) · [Feishu verification](AAOS-UI-FIRST-EXECUTION-20261009.md#feishu-docx-list-blocks-return) · [Installed update request](AAOS-UI-FIRST-EXECUTION-20261009.md#installed-feishu-selected-block-update)

## 63. Apple Notes selected note-data record

Use a previously extracted, unencrypted Apple Notes note-data Protobuf record. The saved document retains the original record, readable text, supported marks and HTTP links. Embedded-object identifiers can be carried as metadata. The exchange works on one selected record.

```powershell
start-backend.cmd exchange --workspace $WorkspaceDb apple-notes import .\NoteRecord.bin
start-backend.cmd exchange --workspace $WorkspaceDb apple-notes export --document $NoteDocumentId --output .\ReturnedRecord.bin
```

The export returns the original native bytes. Ordinary AAOS reading exports retain supported links. Importing an entire Notes database, decoding external attachment bytes and writing to the Notes app have separate acceptance. [Apple Notes verification](AAOS-UI-FIRST-EXECUTION-20261009.md#apple-notes-selected-public-record)

## 64. Yuque public book captures

Run the focused check with `python -m pytest tests/test_yuque_exchange.py -q`.

Import a saved Yuque public book TOC and captured Lake bodies. The TOC can include pages whose bodies were not captured. Supply a saved redirect map when applicable. Each export identifies an original TOC or Lake document saved with the collection.

```powershell
start-backend.cmd exchange --workspace $WorkspaceDb yuque import --book-url $BookUrl --toc .\Toc.json --doc .\Overview.json --doc .\Api.json --redirects .\Redirects.json
start-backend.cmd exchange --workspace $WorkspaceDb yuque export --document $LakeDocumentId --output .\OriginalLake.json
start-backend.cmd exchange --workspace $WorkspaceDb yuque export-page --document $LakeDocumentId --version 2 --output .\SelectedPage.lake
```

`export` returns the original bytes. `export-page` selects a saved version and writes a new `.lake` file. It accepts one changed plain paragraph with a stable native ID and preserves all other Lake bytes. Versions with unchanged content return the original. The CLI reads saved files locally. Private spaces, full-book body capture, rich editing and service write-back have separate acceptance. [Original capture verification](AAOS-UI-FIRST-EXECUTION-20261009.md#yuque-public-native-lake) · [Selected page return](AAOS-UI-FIRST-EXECUTION-20261009.md#yuque-selected-native-paragraph)

## 65. RemNote flat flashcard text

Run the focused check with `python -m pytest tests/test_remnote_exchange.py -q`.

Import UTF-8 text with one basic flashcard per line. The entry supports the forward `>>` and `==`, reverse `<<`, bidirectional `<>` and disabled `>-` delimiters. Export with the document's selected version. The initial version can return the original bytes, and a later version can return edited prompt and answer text with the original direction.

```powershell
start-backend.cmd exchange --workspace $WorkspaceDb remnote import-cards .\Flashcards.txt
start-backend.cmd exchange --workspace $WorkspaceDb remnote export-cards --document $CardDocumentId --version 2 --output .\ReturnedFlashcards.txt
```

The RemNote JSON profile in section 46 still applies to the separate structured export. Native Complete backups, nested or multiline flashcards, and transfer of third-party review history have separate acceptance. When operator feedback is stored in AAOS, first-party review events retain their own scheduling and history. [RemNote verification](AAOS-UI-FIRST-EXECUTION-20261009.md#remnote-official-flashcards-fsrs)

## 66. Craft collection CSV

Export a selected saved collection version with a text title and text, number or date properties. The CSV is UTF-8, with Title first, the remaining properties in their saved order, and blank cells for missing values.

```powershell
start-backend.cmd exchange --workspace $WorkspaceDb craft export --document $CollectionId --version 2 --output .\Books.csv
```

The Core document retains its saved views, references and linked objects. Live Craft import, account access, and subsequent write-back require separate acceptance. [Craft collection CSV documentation](https://support.craft.do/en/import-and-export/export/document) · [Installed CSV verification](AAOS-UI-FIRST-EXECUTION-20261009.md#installed-onenote-craft-fixed-exports)

## 67. Heptabase public-board projection and Markdown cards

The packaged `heptabase` client returns the two pinned sources in one saved research version. Select its canvas source ID explicitly. The output directory contains the unmodified AAOS `board.canvas` projection and `public-observation.json`, plus a manifest with their digests, geometry scale, public URLs and the origin of the projected edges.

```powershell
start-backend.cmd exchange --workspace $WorkspaceDb heptabase export-board --document $ResearchId --version 1 --canvas-source $CanvasSourceId --output .\PublicBoard
start-backend.cmd exchange --workspace $WorkspaceDb heptabase export-card --document $NoteId --version 2 --output .\ResearchNote.md
```

Card export uses the selected AAOS note's saved blocks. The same Markdown mapping as the vault return supports headings, paragraphs, hard breaks and bold. The published board sample captures two visible objects and a relationship derived from the syllabus mention. Heptabase's native whiteboard creation or write-back through its authenticated CLI or MCP has separate acceptance. [Markdown card import](https://wiki.heptabase.com/the-best-way-to-acquire-knowledge-from-readings) · [Official whiteboard CLI](https://support.heptabase.com/en/articles/14715462-heptabase-cli) · [Installed evidence](AAOS-UI-FIRST-EXECUTION-20261009.md#installed-heptabase-public-board-export)

## 68. Apply or roll back an offline backend update

Run the focused check with `python -m pytest tests/test_offline_backend_update.py -q`.

Close AAOS and its Core. Run the standalone maintenance script from outside the install directory with Python 3.11.5 or later. Use the update ZIP and the archive, base manifest, and target manifest SHA-256 values from its verified delivery receipt. Select a new rollback ZIP path outside the install directory.

```powershell
python .\scripts\release\apply_backend_update.py apply --runtime $InstallRoot --archive $UpdateZip --sha256 $UpdateSha --base-manifest-sha256 $BaseManifestSha --target-manifest-sha256 $TargetManifestSha --rollback-file $RollbackZip
python .\scripts\release\apply_backend_update.py rollback --runtime $InstallRoot --archive $RollbackZip --sha256 $RollbackSha
```

On apply, the result supplies `rollback_sha256`. The command checks every changed program member and saves its prior bytes before applying the update. It then replaces the runtime manifest. A failed write attempts to restore the original program files. After a process interruption, use the previously written rollback ZIP before reopening AAOS. Retain both rollback ZIPs when applying a chain and roll back the last update first.

This command changes the backend program only. Workspace backup and restore use their existing separate entry points. Desktop host binaries and full installer updates use the Windows installation workflow.

## 69. ODS grid locations

Run the focused check with `python -m pytest tests/workers/test_light_formats_odf_rtf.py -q`.

ODS cell facts use the first row and column of each native repeat range. `row_repeat` and `span` give the number of rows and columns in that range. `merge_rows` and `merge_columns` give the native merge size. Covered positions count toward subsequent column addresses. The worker projects cached values and leaves formulas in the original. The existing `format_location` anchor can bind the reported cell value and path from a succeeded conversion attempt. A saved older attempt remains readable with its original facts.

## 70. EML body and attachment scope

Run the focused check with `python -m pytest tests/workers/test_mail_attachment_members.py -q`.

For `multipart/alternative` the text projection prefers a readable plain-text representation and falls back to readable HTML text. A `multipart/related` group contributes its designated root body. Independent body parts in a mixed message retain source order. Body locators keep their MIME walk indices.

Ordinary decoded attachments can be imported as separate members with exact decoded byte digests. An encapsulated message or attached multipart container is reported as `retained_in_original`. Its body and inner attachments stay within the original EML. The original retrieval endpoint retains the full MIME message.

## 71. B04 unseen-task blind benchmark records (2026-12-25)

Source inspection of the B04 record family. These routes freeze and read benchmark cases/trials only; they never invoke a worker or model and expose **no** result-writing route. Real model calls, usage and cost remain `NOT_INVOKED`; a later owned worker result writer must add its own reviewed route. Case creation and trial planning require a trusted human actor and cannot author grants or adopt assets; readback returns `real_model_evaluation: false`. Formal contract: `packages/contracts/v1/benchmark.schema.json` (all `$defs`; positive/negative examples under `packages/contracts/v1/examples/{positive,negative}/benchmark-*`), the `/api/v1/machine/benchmark-*` entries in `packages/contracts/v1/openapi-outline.yaml`, and the schema-generated DTO `packages/contracts/generated/benchmark-contract.ts` (`crates/...` Rust serde/HTTP remains the runtime authority; `scripts/contracts/generate_benchmark_contract.py --check` guards drift). Tauri host finite commands in `src-tauri/src/core_bridge.rs`: read-only `benchmark_cases_list`, `benchmark_case_get`, `benchmark_trials_list`, `benchmark_trial_get`; human-only `benchmark_case_create`, `benchmark_trial_plan` (fixed paths, strict payload, no arbitrary URL/SQL; `packages/contracts/v1/core-command.schema.json` lists them and `frontend/src/api/generated/core-contract.ts` is regenerated from that schema). Blind-benchmark records, outcomes, human reviews and their triggers survive the real workspace online backup and fenced authorized restore; see `crates/archeaxis-api/tests/benchmark_backup_restore.rs`. Contract and tests: [B04 公开验收索引](AAOS-DSH-PUBLIC-ACCEPTANCE-INDEX.md#b04), `crates/archeaxis-domain/tests/blind_benchmark.rs`, `crates/archeaxis-api/tests/blind_benchmark_api.rs`, `tests/contract/test_benchmark_contract.py`. Focused checks: `cargo test -p archeaxis-domain --test blind_benchmark --offline --locked` and `cargo test -p archeaxis-api --test blind_benchmark_api --offline --locked`; the route inventory pair is checked by `tests/maintenance/test_contract_route_inventory.py`. The legacy `/api/v1/machine/retests` row (R11) is unchanged.

| # | Method + path | Authorization | Contract |
| --- | --- | --- | --- |
| 263 | `GET /api/v1/machine/benchmark-cases` | Any launch token; read-only | Bounded case page (50, `cursor` is a case id) with frozen definitions and `unseen_scope`; no model or worker is invoked. |
| 264 | `GET /api/v1/machine/benchmark-cases/{case_id}` | Any launch token; read-only | One frozen `BenchmarkCase` plus `case_sha256`, `task_sha256`, `unseen_basis` and `real_model_evaluation: false`; unknown id is `404`. |
| 265 | `POST /api/v1/machine/benchmark-cases` | Human actor only; machine/Observer denied (`403`) | Strict `archeaxis.benchmark-case/v1` body freezes prompt, pinned sources, real machine-rubric snapshot, model/version/engine, budget, rounds and the four arms. Identical replay is `201` with `duplicate: true`; same id with different content is `409`; seen prompt, bad pin/reference or out-of-bounds values are `422`; nothing is written on refusal. |
| 266 | `GET /api/v1/machine/benchmark-trials` | Any launch token; read-only | Bounded trial page (50; optional `case_id` and `cursor`); each item carries the frozen plan, `status`, `model_execution` and `real_model_evaluation: false`. |
| 267 | `GET /api/v1/machine/benchmark-trials/{trial_id}` | Any launch token; read-only | One frozen trial plan plus status (`planned`/`completed`/`failed`/`blocked`), evidence class (`NOT_INVOKED` or `SYNTHETIC_FIXTURE`), metrics/usage if any and immutable human reviews; unknown id is `404`. |
| 268 | `POST /api/v1/machine/benchmark-trials` | Human actor only; machine/Observer denied (`403`) | Strict trial-plan request freezes case digest, arm, round, cold-start session and asset-grant/asset snapshots. `approved`/`updated` must pass the current asset-grant admission; `withdrawn` must be a current revoked grant that cannot produce a packet; `updated` must revise the approved snapshot. Strict `422` on invalid/admission-ineligible bindings, `404` on unknown case, `409` on session/arm/round conflicts. No model is invoked and no result is written.

## 72. B08 typed worker extension manifests (2026-12-25)

Read-only registration surface for the generic NDJSON worker routes a launch declares. Each manifest is derived at read time from `Executor::registered_routes`, the actual worker bytes (full SHA-256), the `routes.json` beside the workers, `config/capability-map.v1.json`, `packages/contracts/v1/worker-protocol.schema.json` and `uv.lock`; nothing is cached or stored and no worker is started. Not an execution grant: `permissions.grants_execution`/`grants_knowledge_acceptance` and `evidence.execution_verified` are always false. `kind` is `worker` only (plugin/skill/provider/tool are refused as unknown kinds); there is no HTTP registration endpoint. A route that is not declared in `routes.json`, whose worker or interpreter is missing, that duplicates an admitted `extension_id`, or whose candidate fails the admission gate is reported in `rejected[]` with a bounded `EXT_*` code (or `409 EXTENSION_NOT_ADMITTED` on the detail route). Contract schema: `packages/contracts/v1/extension-manifest.schema.json`; contract and evidence: [B08/B09 公开验收索引](AAOS-DSH-PUBLIC-ACCEPTANCE-INDEX.md#b08-b09); tests `crates/archeaxis-api/tests/extensions_api.rs` and the unit tests in `crates/archeaxis-api/src/extensions.rs`. The optional OpenMAIC Node provider, the private one-shot DeepTutor workers and bundled `template.T3` remain on `/api/v1/capabilities` and are not projected as typed extension manifests here. The count in the §3 heading is consolidated by the integration owner; these two rows are additive.

Current checks: `cargo test -p archeaxis-api --test extensions_api --offline --locked`; `python -m pytest tests/contract/test_extension_manifest_contract.py -q`; `python -m pytest tests/test_mcp_typed_read_tools.py -q`; `python -B scripts/probes/r11_mcp_typed_read_probe.py` (real Core readback, run through `scripts/runtime/dev.py` with the selected interpreter); route inventory: `python -m pytest tests/maintenance/test_contract_route_inventory.py -q`. The probe's `REAL_CORE_READBACK` receipt is recorded under `.project-local/runs/`; the MCP SDK stdio transport is not verified by this slice because `mcp` is not installed in the selected interpreter.

| # | Method + path | Authorization | Contract |
| --- | --- | --- | --- |
| 269 | `GET /api/v1/extensions` | Any launch token; read-only | `archeaxis.extensions/v1`: admitted typed worker manifests (`count`), bounded rejections (`rejected[]`, `rejected_count`), `read_only: true`, `execution_verified: false`. Registers only the routes this launch declared; unregistered checkout routes are absent. |
| 270 | `GET /api/v1/extensions/{extension_id}` | Any launch token; read-only | `archeaxis.extension/v1` for one admitted `worker.<capability>` id (e.g. `worker.pdf.extract`); unknown id is `404`; a registered route whose manifest failed admission is `409 archeaxis.extension-refusal/v1` with `admission_code`. Reading starts no worker and writes nothing. |

## 73. F09 harmless reproducible experiment records (2026-12-25)

A frozen `archeaxis.experiment/v1` definition pins explicit quantities with units, initial conditions, the pendulum algorithm identity/version and the workspace/restore scope. Submitted units are normalised to SI (`m`, `m/s^2`, `rad`, `rad/s`, `s`) and both the submitted and the SI value are kept. The canonical definition JSON (UTF-8, compact, object keys sorted, shortest round-trip `f64` text; `serde_json` is built with `float_roundtrip` so re-reading stored bytes is exact) is hashed as `definition_sha256`. Each run recomputes the model locally (classical RK4 on `theta'' = -(g/L) sin(theta)`), stores an append-only result version 1..64 with the full canonical output JSON and `output_sha256`, and the evidence pack includes `trajectory_sha256` (hash of the complete sample array) plus bounded checkpoints and a numeric summary. Running the same frozen definition twice yields two versions with the same output hash; replaying a `run_id` returns the first result and adds no version.

Old definitions and results are read-only: there is no update/delete route, SQLite triggers refuse UPDATE/DELETE, and after a restore-epoch change the pack remains readable and verifiable with `scope_current: false`/`runnable: false` while new runs are refused (`restore_epoch_changed`; a stale request is `workspace_scope_mismatch`). Reading recomputes from the frozen definition and reports `verified: false` plus named `issues` when stored bytes, hashes or recomputation disagree; tampering is never hidden. Missing input is `422 missing_input` with the offending `field`; bad/missing units, unsupported algorithm/version, out-of-range values and indivisible steps are explicit `422` refusals with `written: false`. All four routes require a trusted human actor; machine/Observer requests are `403`.

No worker, model, network, paid service, external solver or professional software is invoked: this is a synthetic public teaching example (simple pendulum) at evidence level A2 local Core, not a real-world measurement. Only `pendulum.rk4` version 1 is implemented. The JSONL archive export (`archeaxis-archive::EXPORT_TABLES`) does not yet name the two `research_experiment*` tables (online whole-database workspace backup does). The lazy table creation matches the B04 benchmark approach (no store schema bump). Contract schema: `packages/contracts/v1/reproducible-experiment.schema.json` plus the `/api/v1/research/experiments*` entries in `packages/contracts/v1/openapi-outline.yaml`. Tests: `crates/archeaxis-domain/tests/reproducible_experiment.rs`, `crates/archeaxis-api/tests/reproducible_experiment_api.rs` and `tests/contract/test_reproducible_experiment_contract.py`. Focused checks: `cargo test -p archeaxis-domain --test reproducible_experiment --offline --locked`, `cargo test -p archeaxis-api --test reproducible_experiment_api --offline --locked`, `python -m pytest tests/contract/test_reproducible_experiment_contract.py -q`; the route inventory pair is checked by `tests/maintenance/test_contract_route_inventory.py`. These four rows are additive; the §3 heading and §6 launch-shape counts are consolidated by the integration owner.

| # | Method + path | Authorization | Contract |
| --- | --- | --- | --- |
| 271 | `POST /api/v1/research/experiments` | **human only** | Strict `archeaxis.experiment/v1` request (units, initial conditions, algorithm, workspace/restore scope) freezes one definition and returns `201` with the normalised definition, canonical JSON bytes and `definition_sha256`. Identical replay is `201` with `duplicate: true`; the same id with a different definition is `409 experiment_definition_conflict`. Missing input is `422 missing_input` naming `field`; bad/missing units, unsupported algorithm/version, out-of-range values and indivisible steps are `422`; a stale scope is `409`; machine actor is `403`. Nothing is written on refusal. |
| 272 | `POST /api/v1/research/experiments/run` | **human only** | Strict run request with `experiment_id`, `run_id`, `workspace_id`, `restore_epoch` and `definition_sha256` recomputes the frozen model locally and appends result version 1..64; `201` returns the result, canonical output, `output_sha256`, `trajectory_sha256` and fresh recomputation verification. Replaying the same `run_id` returns the existing version with `duplicate: true` and adds nothing. `409` for wrong definition hash, stale scope, a record frozen under an earlier epoch or a `run_id` reused by another experiment; `404` unknown experiment; `403` machine actor; `422` malformed token/digest. No network, model or external solver. |
| 273 | `POST /api/v1/research/experiments/read` | **human only** | Read-only evidence pack for one `experiment_id`: frozen definition and canonical bytes, every result version, and a fresh Core recomputation. `verification` carries `verified`, hash/canonical flags, `recomputed_output_sha256`, `all_results_recompute_identically`, `same_condition_identical`, `result_versions` and named `issues`. After a restore-epoch change the pack stays readable and verified with `scope_current: false`/`runnable: false`. Unknown id is `404`; machine actor is `403`; no write is made. |
| 274 | `POST /api/v1/research/experiments/list` | **human only** | Bounded list (at most 100) of experiments frozen under the supplied workspace/restore epoch, each with `result_versions`, `latest_version` and `latest_output_sha256`. A stale scope is `409 workspace_scope_mismatch`; an empty workspace returns `count: 0` without creating tables. Read-only; machine actor is `403`. |

## 74. R3 licensed model-provider registry and unified purpose resolver (2026-12-25)

This additive slice (SUP-045 §40.6, `reports/history/aaos-model-provider-reuse-20261225.md`) exposes a **read-only** catalog and a **plan-only** resolver. It does not enable a model, authorize egress, store a credential, change any model-purpose binding or invoke a model/worker/SDK. Synthetic tests only; real calls remain `0`.

The tracked snapshot `config/model-providers/registry.json` is generated by `scripts/contracts/generate_model_provider_contract.py` from the vendored MIT `@cherrystudio/provider-registry` `0.11.3` package (`config/model-providers/upstream/`, fixed commit `6db105e3e575aae1e969d04e8d0c827e26f1f48a`, LICENSE blob `b2f4df218c7b30f3e5fbe5b4905174c1feee6ce6`, SHA-256 `7f87440f001716646259295ac197ef608a541a8eb099c26e4e159a2f95080438`). Only that standalone MIT package data is vendored; the AGPL-3.0 Cherry Studio application is not copied. **R4.1 raw-source vs snapshot wording:** the unmodified vendored raw upstream JSON contains historical public catalog data — historical public price fields (`data/models.json` → `pricing` / `perMillionTokens`) and endpoint/documentation URLs (`data/providers.json` → `endpointConfigs` `baseUrl`, `metadata.website` links; the raw `metadata.website.apiKey` values are public console/documentation URLs, not keys). The generated runtime snapshot **drops** all price, endpoint and documentation-URL fields, credentials and account data; it makes no real-time price/cost claim, contains no personal credential and issues no request. `NOTICE.md` states this raw-vs-snapshot distinction explicitly and no longer says "No prices are vendored". Official repository/documentation links are **provenance only, not API keys or credentials** — the registry contains no secrets and grants no call authorization (outbound use still needs the existing per-call owner grant and credential). **R4 licence accounting:** `catalog.source_files` pins exactly the **eight real upstream paths** (`package.json`, `data/providers.json`, `data/models.json`, `data/provider-models.json`, `src/registry.ts`, `src/registry-loader.ts`, `src/schemas/provider.ts`, `src/schemas/model.ts`); the root `providers.json` is **not** a ninth upstream path but a local byte-identical duplicate of `data/providers.json`, recorded separately as the ninth source component in `catalog.local_duplicates[0]` (`local_duplicate_of: "data/providers.json"`, same blob/SHA-256, never counted in `source_files`); `LICENSE` is vendored separately as `license_file` and is not a source component. The loader refuses a missing/extra/mismatched upstream pin, a forged local-duplicate blob, a duplicate pointing at a non-source, a duplicate counted in `source_files`, and any price/credential field. Core embeds and validates the snapshot (`crates/archeaxis-domain/src/model_provider.rs`): the MIT LICENSE SHA-256, fixed commit, the eight pinned source file blobs/SHA-256, the one pinned local duplicate, allowed licence vocabulary, fixed official SDK pins (OpenAI Python 3.76.1 / Anthropic Python 2.25.0 / Google GenAI 3.12.0 / Ollama Python 0.6.5 Apache-2.0 or MIT; existing `@lmstudio/sdk` 2.0.0; existing local Kokoro without SDK), duplicate provider/model/purpose ids, unknown providers/models and purpose-capability consistency. Missing LICENSE evidence, an unknown provider/model or an incompatible licence/SDK version is refused with a named `REGISTRY_*` code (`503` from HTTP). **No pinned SDK package is confirmed installed in this checkout** (the existing LM Studio worker's ignored install directory is absent; the CI venv carries only an unrelated `openai` 2.45.0 that is not the pinned 3.76.1 and is not imported), so `sdk_pins.*.installed` is `false` for every pin and the existing `@lmstudio/sdk` 2.0.0 pin is retained only as the existing worker channel. `local-kokoro` is the existing local voice channel (`src-tauri/src/xiaoqi_voice.rs`), not an external SDK.

`POST /api/v1/model-providers/resolve` accepts a strict `ResolveRequest` (`purpose` one of `answer`/`retest`/`material`/`document_check`/`embedding`/`companion`/`speech`, `lane` `fast`/`deep`, optional registered `model` (string or `null`), optional `fallback_mode` `none` (default) or `explicit`, optional `fallback` array of at most 8 `ModelId` strings). **R4 request boundary:** the Rust boundary enforces exactly the JSON Schema / generated TS rules on `ModelId` (`^[a-z0-9][a-z0-9-]*/[A-Za-z0-9][A-Za-z0-9._-]*$`, at most 160 characters) and `fallback` `maxItems: 8`; unknown fields, wrong types (including `fallback: null` or non-string fallback items), invalid enums and missing `purpose`/`lane` are refused with the documented `422 {error:"MODEL_RESOLVE_REQUEST_INVALID", message}` envelope (raw JSON/serde rejections are mapped to the same 422 shape, not a bare 400). Shared negative fixtures in `config/model-providers/test-fixtures/resolve-boundary-cases.json` are asserted by Rust `serde`+`validate_request`, Python `jsonschema` and the generated TypeScript `assertModelProviderDto`. The response `ResolvedRoute` names purpose, lane, required capability, provider, model, SDK pin, adapter, qualification, `execution`, `fallback`, `embedding_identity`, `legacy_configuration`, `readiness` and `authorization: "NOT_GRANTED"`. Every route reports `execution.invoked: false`, `execution.real_calls: 0` and a state of `NOT_WIRED` or `EXISTING_CHANNEL_NOT_WIRED`; the registry selection is a candidate plan, not execution. **R4 four-state readiness:** the additive `readiness` object keeps those fields' semantics and makes the states explicit: `registered` (always true for a resolved route), `sdk_pin_required`/`sdk_installed` with `classification` naming `REGISTERED`, `SDK_NOT_INSTALLED` (registered provider with an uninstalled pinned SDK) **or `SDK_NOT_APPLICABLE`** (existing `local-kokoro` channel, no external SDK — not falsely labelled "SDK not installed"), then `NOT_WIRED`/`EXISTING_CHANNEL_NOT_WIRED`, then `NOT_GRANTED`; `wired`, `invoked` are `false`, `real_calls` is `0`, `authorization` is `NOT_GRANTED`. `document_check` and `embedding` are not wired to their existing independent worker/fixed-identity execution paths, and `speech` is not wired to the existing Kokoro channel; the response says so rather than claiming a call. A default route selects exactly one provider. Fallback candidates require `fallback_mode: "explicit"`, must be registered, licensed, pinned and share the required capability, with no repeat/cycle; `fallback.attempted` is always empty. Supplying fallback entries under the default `none` mode is refused as `IMPLICIT_FALLBACK_REFUSED`; repeats are `FALLBACK_CYCLE`/`FALLBACK_DUPLICATE`, wrong capability is `FALLBACK_CAPABILITY_MISMATCH`, unknown fallback entries are `FALLBACK_UNKNOWN_MODEL`/`FALLBACK_UNKNOWN_PROVIDER`. Primary refusals: `MODEL_UNKNOWN`, `MODEL_PROVIDER_UNKNOWN`, `MODEL_CAPABILITY_MISMATCH` (`422`). `NEEDS_INDEX_REBUILD` is `409`.

**R4/R4.1 embedding actual-index identity (complete binding identity required):** there is no persistent vector index; the real semantic path (`crates/archeaxis-api/src/runtime/semantic.rs` and the semantic worker `services/python-workers/search/semantic_ranking.py`, `BASE = "http://127.0.0.1:1234"`, `POST /v1/embeddings`) ranks per query against the fixed embedding identity `text-embedding-qwen3-embedding-0.6b` on the fixed local LM Studio OpenAI-compatible provider (`lmstudio`, v1 protocol `openai`, endpoint `http://127.0.0.1:1234/v1`, no bound credential). The resolver therefore constrains the **primary model and every explicit fallback candidate** to that fixed model **on the fixed provider/protocol**; a cross-identity embedding model (e.g. `openai/text-embedding-3-small`) or a same-named model on another provider/protocol (e.g. a synthetic `ollama/text-embedding-qwen3-embedding-0.6b`) is refused with `409 NEEDS_INDEX_REBUILD`, with or without a v1 binding. **Every existing v1 `model-configuration` embedding binding in both lanes participates with its full binding identity**, not only the model id: `existing_model_id`, `profile_id`, `lane`, `protocol`, `endpoint` and `credential_ref` presence are compared inside Core/domain, and only safe facts cross HTTP. A binding that matches the model id but uses another protocol (`ollama`), another endpoint (cloud HTTPS, another loopback port/path/host, `[::1]`) or a bound credential is **not proven to be the fixed index**: it is refused with `409 NEEDS_INDEX_REBUILD` ("matches the embedding model id ... but its protocol/endpoint/credential binding is not confirmed"), even for an explicit override naming the fixed model, and the old binding is never mutated or removed. **No v1 binding is reported as preserved:** `embedding_identity` carries `index_model_id` (the fixed identity), `existing_model_id` (nullable), `preserved` (boolean), `state` (`PRESERVED` | `NO_EXISTING_BINDING`), `migration` (`NOT_REQUIRED` | `NOT_PERFORMED`), `index_persisted` (always `false`), `dimension` (`UNKNOWN`), `model_version` (`UNVERIFIED`) and `identity_basis` (`FULL_V1_IDENTITY_MATCH` | `NO_V1_BINDING`). With **every** existing v1 embedding binding carrying the complete fixed identity: `preserved: true`, `state: "PRESERVED"`, `migration: "NOT_REQUIRED"`, `identity_basis: "FULL_V1_IDENTITY_MATCH"`. Without a v1 binding: `preserved: false`, `existing_model_id: null`, `state: "NO_EXISTING_BINDING"`, `migration: "NOT_PERFORMED"`, `identity_basis: "NO_V1_BINDING"` — no index preservation or migration is claimed. `migration: "NOT_REQUIRED"` for a proven identity means no migration is needed for the query-time index; it does not claim a persistent vector index, and no index rebuild/migration is performed or authorized. Old v1 configuration read/write/restart semantics are unchanged: the v1 routes keep schema/revision/workspace/restore-epoch checks, `PUT` human-only, `409 MODEL_CONFIGURATION_CONFLICT` for stale revision or another restore epoch, and `422 NEEDS_INDEX_REBUILD` when `PUT` would silently change an embedding binding. No new persistence is added: the registry is embedded read-only and the resolver reads the existing `product_model_configuration_v1` row through the Core's single SQLite writer via the read-only path.

**R4 gradual unification (first step, read-only):** the resolver reads only the existing v1 `model-configuration` (no new table, no second configuration store, no second writer) and adds a safe `legacy_configuration` block to every `ResolvedRoute`: `source: "v1_model_configuration"`, `read: true`, `revision`, the mapped `v1_purpose` (`answer`/`retest`/`material`/`document_check`/`embedding`/`companion`; `speech` → `none` because v1 has no speech purpose), `binding_present` for that purpose+lane, `profile_id`, `credential_bound` (boolean only — never `credential_ref`, endpoint or key material), safe `protocol_match`/`model_match` booleans (nullable when no binding or no known v1 protocol affinity for the resolved provider; never invented), the known permission gate read through `capability_settings::is_enabled` (`answer` → `machine.answer`, `embedding` → `search.semantic`, reported `ENABLED`/`DISABLED`), and `permission_gate_state` with `NO_KNOWN_GATE` for every other purpose; `execution` stays `NOT_WIRED`/`EXISTING_CHANNEL_NOT_WIRED`. A failed configuration read is `503 MODEL_CONFIGURATION_UNAVAILABLE`; a failed known-gate read is `503 MODEL_CAPABILITY_GATE_UNAVAILABLE`; both fail closed with generic codes and never echo stored content, SQL or table names. **R4.1 P19 zero-write:** the resolver reads the existing configuration through `config::read_only`, so on a fresh DB with no `ui_workspace_identity_v1` row every valid resolve fails closed with `503 MODEL_CONFIGURATION_UNAVAILABLE` and writes nothing (no identity, config, capability, job, attempt, review or knowledge row); invalid requests are `422` before any state read. `GET /api/v1/model-providers` does not touch SQLite. After the existing v1 `GET /api/v1/model-configuration` initializes the workspace (its active-initialization behavior is unchanged), reads—including the known-gate read—perform zero SQL writes; verified with `total_changes()` and row counts through the Core writer in `crates/archeaxis-api/tests/model_provider_api.rs`. This does **not** wire execution: `document_check`, `embedding` and `speech` remain `NOT_WIRED`/`EXISTING_CHANNEL_NOT_WIRED` on their existing independent worker/channel; no real model/SDK/worker is called; real calls remain `0`; `authorization` stays `NOT_GRANTED`.

**R4 P19 Tauri/CoreOperation (same-source, read-only):** two fixed commands are added to `src-tauri/src/core_bridge.rs` and `packages/contracts/v1/core-command.schema.json` (regenerated `frontend/src/api/generated/core-contract.ts` diff is only the `CoreOperation` line): `model_providers_list` → `GET /api/v1/model-providers` (payload must be an empty object) and `model_provider_resolve` → `POST /api/v1/model-providers/resolve` with payload `{"body": {purpose, lane, model?, fallback_mode?, fallback?}}`. The route stage enforces a strict whitelist: only the single outer `body` key is allowed (any `url`/`endpoint`/`headers`/extra key is refused), inner keys are limited to `purpose`/`lane`/`model`/`fallback_mode`/`fallback`, with the same enums/types/ModelId pattern+length/fallback `maxItems: 8` as HTTP; any invalid payload is refused with `CORE_COMMAND_MODEL_PROVIDER_PAYLOAD_INVALID` (list: `CORE_COMMAND_PAYLOAD_EMPTY_REQUIRED`) in `route`, before `execute` builds an HTTP client or opens a socket. Valid requests forward the exact path/body unchanged to the fixed same-origin Core routes. These are the only new Tauri command names; the P05 egress commands and existing commands are untouched. No real model is invoked by either command.

Contract schema: `packages/contracts/v1/model-provider.schema.json`; generated strict TypeScript DTO/validator: `packages/contracts/generated/model-provider-contract.ts` (recompute or check with `python -B scripts/contracts/generate_model_provider_contract.py [--check]`); shared boundary fixtures: `config/model-providers/test-fixtures/resolve-boundary-cases.json`; captured real-Core responses (validated by the generated `assertModelProviderDto` under Node): `config/model-providers/test-fixtures/captured/`. Tests: `crates/archeaxis-domain/tests/model_provider.rs`, `crates/archeaxis-api/tests/model_provider_api.rs`, `tests/contract/test_model_provider_contract.py`, and the P19 bridge tests in `src-tauri/src/core_bridge.rs` (`cargo test --manifest-path src-tauri/Cargo.toml --bin ArcheAxis model_provider --offline --locked`). Focused checks: `cargo test -p archeaxis-domain --test model_provider --offline --locked`, `cargo test -p archeaxis-api --test model_provider_api --offline --locked`, `python -m pytest tests/contract/test_model_provider_contract.py -q`; the route inventory pair is checked by `tests/maintenance/test_contract_route_inventory.py`. These two rows are additive; §3 and §6 now count 190 production pairs (108 base projection pairs + 81 runtime method/path pairs on 76 runtime mounts + one session-control pair); the no-worker launch remains 110.

| # | Method + path | Authorization | Contract |
| --- | --- | --- | --- |
| R277 | `GET /api/v1/model-providers` | Read-only; no inferred role permission | Returns the validated read-only `archeaxis.model-provider-registry/v1` snapshot (six providers, ten models, seven purpose routes, SDK pins, eight upstream source pins + one local duplicate + separate LICENSE). The snapshot has no credentials, prices, endpoints or documentation-URL fields; the vendored raw upstream files (not returned by HTTP) contain historical public catalog price/endpoint/documentation data that the generated snapshot drops, and official links are provenance only. Validation failure is `503 REGISTRY_*`. Both actors may read the same metadata. No state is written or initialized: it does not read SQLite and a fresh DB stays untouched. Tauri/CoreOperation: `model_providers_list` (empty payload only). |
| R278 | `POST /api/v1/model-providers/resolve` | Read-only; no inferred role permission | Strict `ResolveRequest` (R4: ModelId pattern/<=160, fallback <=8, unknown fields/types/enums → `422 MODEL_RESOLVE_REQUEST_INVALID`); returns a plan-only `archeaxis.model-provider-resolution/v1` route with `invoked: false`, `real_calls: 0`, `authorization: "NOT_GRANTED"`, explicit `NOT_WIRED`/`EXISTING_CHANNEL_NOT_WIRED` execution state, four-state `readiness` (`REGISTERED`/`SDK_NOT_INSTALLED` or `SDK_NOT_APPLICABLE`/`NOT_WIRED`/`NOT_GRANTED`), `embedding_identity` and safe read-only `legacy_configuration` (binding/profile/credential boolean/protocol+model match/revision/known gate state). **R4.1:** `embedding_identity` carries `index_model_id`, nullable `existing_model_id`, `preserved`, `state` (`PRESERVED`/`NO_EXISTING_BINDING`), `migration` (`NOT_REQUIRED`/`NOT_PERFORMED`), `index_persisted:false`, `dimension:"UNKNOWN"`, `model_version:"UNVERIFIED"` and `identity_basis` (`FULL_V1_IDENTITY_MATCH`/`NO_V1_BINDING`); `preserved:true` only when every existing v1 embedding binding (all lanes) matches the complete fixed identity (model `text-embedding-qwen3-embedding-0.6b`, `lmstudio`, v1 protocol `openai`, endpoint `http://127.0.0.1:1234/v1`, no bound credential); a same-named model with another protocol/endpoint/provider/credential is `409 NEEDS_INDEX_REBUILD`. Refuses unknown provider/model, capability mismatch, implicit/cyclic/duplicate/cross-capability fallback and invalid requests (`422`); any cross-identity embedding primary/fallback or conflicting v1 embedding binding is `409 NEEDS_INDEX_REBUILD`. Read via `config::read_only`: on a fresh DB with no workspace identity every valid resolve is fail-closed `503 MODEL_CONFIGURATION_UNAVAILABLE` with zero SQL writes (no identity/config/job/audit row); an uninitialized read never creates state. After the existing v1 `GET /api/v1/model-configuration` initializes the workspace, `resolve` (including known-gate reads) writes nothing; an unreadable v1 configuration or known permission gate is fail-closed `503 MODEL_CONFIGURATION_UNAVAILABLE`/`MODEL_CAPABILITY_GATE_UNAVAILABLE`. Never invokes a model, SDK, worker or network. Tauri/CoreOperation: `model_provider_resolve` (strict `{body:{...}}` whitelist, validated in route before an HTTP client exists). |
