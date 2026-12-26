//! B04 unseen-task blind benchmark contract: frozen BenchmarkCase / BenchmarkTrial.
//!
//! Everything here is SYNTHETIC fixture evidence: no model, worker or network is
//! invoked. The tests prove persistence, admission, authorization-refusal and
//! late-write logic only — they are NOT a real-model measurement and never claim
//! one. Real model calls remain NOT_INVOKED.

use archeaxis_domain::{
    ai_asset,
    asset_context_grant::{self, Consumer, Operation as GrantOperation, PacketRequest},
    benchmark::{
        self, Arm, AssetBinding, BenchmarkCase, BenchmarkError, Budget, Citations, CorrectionDelta,
        FixtureOutcome, HumanReview, ModelExecution, ModelFreeze, ReviewVerdict, RubricPin,
        SessionBinding, TrialMetrics, TrialPlanRequest, TrialStatus, Usage,
    },
    document, knowledge,
    machine::{self, MachineTask},
    machine_evaluation::{self, Criterion, Rubric},
    object_reference::Reference,
};
use archeaxis_store_sqlite::{authorization_fence, init_workspace};
use rusqlite::Connection;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::path::PathBuf;

const NOW: u64 = 1_800_000_000;
const PURPOSE: &str = "owned blind benchmark purpose";

fn sha(text: &str) -> String {
    hex::encode(Sha256::digest(text.as_bytes()))
}

fn rubric(request: &str, criteria: &[&str]) -> Rubric {
    Rubric {
        schema: machine_evaluation::RUBRIC_SCHEMA.into(),
        request_id: request.into(),
        title: "SYNTHETIC blind benchmark rubric".into(),
        purpose: "human scoring of an unseen-task trial; fixture only".into(),
        criteria: criteria
            .iter()
            .map(|id| Criterion {
                criterion_id: (*id).into(),
                label: (*id).into(),
                expectation: format!("synthetic expectation for {id}"),
            })
            .collect(),
        sources: vec![],
    }
}

fn asset_body(revises: Option<Value>) -> Value {
    json!({
        "schema":"archeaxis.ai-asset/v1",
        "kind":"rule",
        "content":"SYNTHETIC BENCHMARK ASSET RULE — fixture only, not a real model result",
        "purpose":"owned blind-benchmark fixture",
        "scope":[],
        "provenance":[],
        "state":"candidate",
        "members":[],
        "conflicts":[],
        "revises":revises,
        "expires_at":null,
        "review":null,
        "source_payload":null
    })
}

fn adopt_asset(conn: &mut Connection, key: &str, asset: Value, rubric_doc: &Value) -> Value {
    let candidate = document::create_optional_with_request(
        conn,
        None,
        None,
        "SYNTHETIC benchmark asset",
        json!({"type":"doc","content":[],"attrs":{"archeaxis_ai_asset":asset}}),
        Some(key),
    )
    .unwrap();
    let mut editor = candidate["editor_json"].clone();
    editor["attrs"]["archeaxis_ai_asset"]["state"] = json!("adopted");
    editor["attrs"]["archeaxis_ai_asset"]["review"] = json!({
        "asset": ai_asset::snapshot(&candidate).unwrap(),
        "rubric": ai_asset::snapshot(rubric_doc).unwrap(),
        "reviewer": "synthetic fixture reviewer annotation",
        "basis": "SYNTHETIC fixture adoption; never a real professional review",
        "judgments": [{"criterion_id":"fit","basis":"synthetic observed fit","outcome":"passed"}],
        "outcome": "passed"
    });
    document::save(conn, candidate["document_id"].as_str().unwrap(), 1, editor).unwrap()
}

fn create_grant(conn: &mut Connection, key: &str, asset: &Value, expires_at: Option<u64>) -> Value {
    document::create_optional_with_request(
        conn,
        None,
        None,
        "SYNTHETIC benchmark asset grant",
        json!({"type":"doc","content":[],"attrs":{"archeaxis_asset_context_grant":{
            "schema": asset_context_grant::SCHEMA,
            "asset": ai_asset::snapshot(asset).unwrap(),
            "purpose": PURPOSE,
            "consumer": "local-machine",
            "operations": ["answer"],
            "authorization_basis": "SYNTHETIC fixture explicit human grant",
            "expires_at": expires_at,
            "state": "granted"
        }}}),
        Some(key),
    )
    .unwrap()
}

fn revoke_grant(conn: &mut Connection, grant: &Value) -> Value {
    let id = grant["document_id"].as_str().unwrap();
    let version = grant["version"].as_i64().unwrap();
    let mut editor = grant["editor_json"].clone();
    editor["attrs"]["archeaxis_asset_context_grant"]["state"] = json!("revoked");
    document::save(conn, id, version, editor).unwrap()
}

fn renew_grant_basis(conn: &mut Connection, grant: &Value, basis: &str) -> Value {
    let id = grant["document_id"].as_str().unwrap();
    let version = grant["version"].as_i64().unwrap();
    let mut editor = grant["editor_json"].clone();
    editor["attrs"]["archeaxis_asset_context_grant"]["authorization_basis"] = json!(basis);
    document::save(conn, id, version, editor).unwrap()
}

fn passed_outcome() -> FixtureOutcome {
    FixtureOutcome {
        status: TrialStatus::Completed,
        metrics: Some(TrialMetrics {
            task_success: true,
            citations: Citations {
                correct: 2,
                incorrect: 0,
                missing: 0,
            },
            hallucination: false,
            leakage: false,
        }),
        usage: Some(Usage {
            input_tokens: 120,
            output_tokens: 48,
            cost_micros: Some(2_400),
            latency_ms: 850,
        }),
        failure: None,
    }
}

struct Fixture {
    _dir: tempfile::TempDir,
    path: PathBuf,
    conn: Connection,
    knowledge_id: String,
    asset_v1: Value,
    asset_v2: Value,
    unrelated_asset: Value,
    grant_v1: Value,
    grant_v2: Value,
    unrelated_grant: Value,
    case: BenchmarkCase,
}

fn fixture(expires_at: Option<u64>) -> Fixture {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("workspace.sqlite");
    let mut conn = init_workspace(path.to_str().unwrap()).unwrap();
    let knowledge_id = knowledge::create_knowledge(
        &mut conn,
        "NOTE",
        "SYNTHETIC source statement the blind rubric expects to be cited",
        "accepted",
        None,
        None,
        "human",
    )
    .unwrap();
    let asset_rubric = machine_evaluation::create_rubric(
        &mut conn,
        "human",
        &rubric("bench-asset-review-rubric", &["fit"]),
    )
    .unwrap();
    let asset_v1 = adopt_asset(&mut conn, "bench-asset-v1", asset_body(None), &asset_rubric);
    let grant_v1 = create_grant(&mut conn, "bench-grant-v1", &asset_v1, expires_at);
    let asset_v2 = adopt_asset(
        &mut conn,
        "bench-asset-v2",
        asset_body(Some(
            serde_json::to_value(ai_asset::snapshot(&asset_v1).unwrap()).unwrap(),
        )),
        &asset_rubric,
    );
    let grant_v2 = create_grant(&mut conn, "bench-grant-v2", &asset_v2, expires_at);
    let unrelated_asset = adopt_asset(
        &mut conn,
        "bench-asset-unrelated",
        asset_body(None),
        &asset_rubric,
    );
    let unrelated_grant = create_grant(
        &mut conn,
        "bench-grant-unrelated",
        &unrelated_asset,
        expires_at,
    );
    let case_rubric = machine_evaluation::create_rubric(
        &mut conn,
        "human",
        &rubric(
            "bench-blind-rubric",
            &["task_success", "citations", "no_hallucination", "no_leak"],
        ),
    )
    .unwrap();
    let case = BenchmarkCase {
        schema: benchmark::CASE_SCHEMA.into(),
        case_id: "bench_unseen_1".into(),
        title: "SYNTHETIC unseen transfer task".into(),
        task_prompt: "Using only the pinned source, state which component writes canonical storage and why a retest differs from this task.".into(),
        sources: vec![Reference::Knowledge {
            knowledge_id: knowledge_id.clone(),
        }],
        rubric: RubricPin {
            document_id: case_rubric["document_id"].as_str().unwrap().into(),
            version: case_rubric["version"].as_i64().unwrap(),
            content_sha256: case_rubric["content_sha256"].as_str().unwrap().into(),
        },
        model: ModelFreeze {
            model: "synthetic/model-fixed".into(),
            version: "v1".into(),
            engine: "python-worker-machine-answer".into(),
        },
        budget: Budget {
            max_tokens: 2048,
            timeout_s: 120,
        },
        rounds: 2,
        arms: vec![Arm::None, Arm::Approved, Arm::Withdrawn, Arm::Updated],
    };
    Fixture {
        _dir: dir,
        path,
        conn,
        knowledge_id,
        asset_v1,
        asset_v2,
        unrelated_asset,
        grant_v1,
        grant_v2,
        unrelated_grant,
        case,
    }
}

impl Fixture {
    fn create_case(&mut self) -> Value {
        benchmark::create_case(&mut self.conn, "human", &self.case).unwrap()
    }

    fn binding(&self, asset: &Value, grant: &Value) -> AssetBinding {
        AssetBinding {
            grant: ai_asset::snapshot(grant).unwrap(),
            asset: ai_asset::snapshot(asset).unwrap(),
        }
    }

    fn approved_binding(&self) -> AssetBinding {
        self.binding(&self.asset_v1, &self.grant_v1)
    }

    fn plan(
        &mut self,
        trial_id: &str,
        arm: Arm,
        round: u32,
        session: &str,
        binding: Option<AssetBinding>,
        now: u64,
    ) -> Result<Value, BenchmarkError> {
        let case_sha = benchmark::read_case(&self.conn, &self.case.case_id)?["case_sha256"]
            .as_str()
            .unwrap()
            .to_string();
        let request = TrialPlanRequest {
            trial_id: trial_id.into(),
            case_id: self.case.case_id.clone(),
            case_sha256: case_sha,
            round,
            arm,
            session: SessionBinding {
                session_id: session.into(),
                cold_start: true,
            },
            binding,
        };
        benchmark::plan_trial(&mut self.conn, "human", &request, now)
    }

    fn reopen(&mut self) {
        let fresh = init_workspace(self.path.to_str().unwrap()).unwrap();
        self.conn = fresh;
    }
}

// ---------------------------------------------------------------------------
// 1. Full four-arm record, metrics, human review and restart readback
// ---------------------------------------------------------------------------

#[test]
fn frozen_four_arm_benchmark_persists_and_reads_back_without_model_claims() {
    let mut f = fixture(None);

    // Case creation is a trusted human action; a machine principal cannot freeze it.
    let err = benchmark::create_case(&mut f.conn, "machine", &f.case).unwrap_err();
    assert!(matches!(err, BenchmarkError::Forbidden(_)), "{err:?}");

    let created = f.create_case();
    assert_eq!(created["duplicate"], false);
    assert_eq!(created["schema"], benchmark::CASE_SCHEMA);
    assert_eq!(created["case"]["case_id"], "bench_unseen_1");
    assert_eq!(created["case"]["arms"].as_array().unwrap().len(), 4);
    assert_eq!(created["unseen_basis"], benchmark::UNSEEN_BASIS);
    assert_eq!(created["real_model_evaluation"], false);
    assert_eq!(created["immutable"], true);
    let case_sha = created["case_sha256"].as_str().unwrap().to_string();
    assert_eq!(case_sha.len(), 64);
    assert_eq!(
        case_sha,
        sha(&serde_json::to_string(&f.case).unwrap()),
        "case sha is the digest of the frozen canonical body"
    );

    // Replaying the identical case is idempotent and cannot rewrite the frozen body.
    let replay = f.create_case();
    assert_eq!(replay["duplicate"], true);
    assert_eq!(replay["case_sha256"], created["case_sha256"]);
    let mut changed = f.case.clone();
    changed.title = "changed after freeze".into();
    let err = benchmark::create_case(&mut f.conn, "human", &changed).unwrap_err();
    assert!(matches!(err, BenchmarkError::Conflict(_)), "{err:?}");
    let case_count: i64 = f
        .conn
        .query_row("SELECT count(*) FROM benchmark_cases", [], |r| r.get(0))
        .unwrap();
    assert_eq!(case_count, 1);

    // ---- arm: none ---------------------------------------------------------
    let planned_none = f
        .plan("trial_none_1", Arm::None, 1, "cold_none_1", None, NOW)
        .unwrap();
    assert_eq!(planned_none["status"], "planned");
    assert_eq!(planned_none["model_execution"], "NOT_INVOKED");
    assert_eq!(planned_none["plan"]["arm"], "none");
    assert_eq!(
        planned_none["plan"]["authorization_at_start"],
        "not_applicable"
    );
    assert_eq!(planned_none["plan"]["packet_delivery"], "not_delivered");
    assert!(planned_none["plan"]["binding"].is_null());
    assert!(planned_none["plan"]["material_packet"].is_null());
    assert_eq!(planned_none["plan"]["epoch"], "initial");
    assert_eq!(planned_none["plan"]["session"]["cold_start"], true);
    let completed_none =
        benchmark::record_synthetic_fixture(&mut f.conn, "trial_none_1", &passed_outcome(), NOW)
            .unwrap();
    assert_eq!(completed_none["status"], "completed");
    assert_eq!(completed_none["model_execution"], "SYNTHETIC_FIXTURE");
    assert_eq!(completed_none["real_model_evaluation"], false);
    assert_eq!(completed_none["grants_machine_qualification"], false);
    assert_eq!(completed_none["metrics"]["task_success"], true);
    assert_eq!(completed_none["metrics"]["citations"]["correct"], 2);
    assert_eq!(completed_none["usage"]["cost_micros"], 2_400);
    assert_eq!(completed_none["usage"]["latency_ms"], 850);

    // ---- arm: approved -----------------------------------------------------
    let binding_v1 = f.approved_binding();
    let planned_approved = f
        .plan(
            "trial_approved_1",
            Arm::Approved,
            1,
            "cold_approved_1",
            Some(binding_v1.clone()),
            NOW,
        )
        .unwrap();
    assert_eq!(
        planned_approved["plan"]["authorization_at_start"],
        "granted"
    );
    assert_eq!(
        planned_approved["plan"]["packet_delivery"],
        "authorized_not_sent"
    );
    let packet = &planned_approved["plan"]["material_packet"];
    assert_eq!(packet["packet_sha256"].as_str().unwrap().len(), 64);
    assert!(packet["item_count"].as_u64().unwrap() >= 1);
    let completed_approved = benchmark::record_synthetic_fixture(
        &mut f.conn,
        "trial_approved_1",
        &passed_outcome(),
        NOW,
    )
    .unwrap();
    assert_eq!(completed_approved["status"], "completed");
    assert_eq!(completed_approved["model_execution"], "SYNTHETIC_FIXTURE");

    // ---- arm: updated (must revise the approved asset snapshot) -----------
    let binding_v2 = f.binding(&f.asset_v2, &f.grant_v2);
    let planned_updated = f
        .plan(
            "trial_updated_1",
            Arm::Updated,
            1,
            "cold_updated_1",
            Some(binding_v2),
            NOW,
        )
        .unwrap();
    assert_eq!(planned_updated["plan"]["arm"], "updated");
    assert_eq!(planned_updated["plan"]["authorization_at_start"], "granted");
    assert!(
        planned_updated["plan"]["material_packet"]["item_count"]
            .as_u64()
            .unwrap()
            >= 1
    );
    let completed_updated =
        benchmark::record_synthetic_fixture(&mut f.conn, "trial_updated_1", &passed_outcome(), NOW)
            .unwrap();
    assert_eq!(completed_updated["status"], "completed");

    // ---- arm: withdrawn (grant revoked before the trial is planned) --------
    let revoked = revoke_grant(&mut f.conn, &f.grant_v1);
    let binding_withdrawn = AssetBinding {
        grant: ai_asset::snapshot(&revoked).unwrap(),
        asset: ai_asset::snapshot(&f.asset_v1).unwrap(),
    };
    // The revoked grant cannot produce a packet for the withdrawn binding.
    let probe = PacketRequest {
        request_id: "probe-withdrawn-packet".into(),
        grant: binding_withdrawn.grant.clone(),
        asset: binding_withdrawn.asset.clone(),
        purpose: PURPOSE.into(),
        consumer: Consumer::LocalMachine,
        operation: GrantOperation::Answer,
    };
    assert!(
        asset_context_grant::admit(&f.conn, &probe, Consumer::LocalMachine, NOW).is_err(),
        "a revoked grant must never produce an authorized packet"
    );
    let planned_withdrawn = f
        .plan(
            "trial_withdrawn_1",
            Arm::Withdrawn,
            1,
            "cold_withdrawn_1",
            Some(binding_withdrawn.clone()),
            NOW,
        )
        .unwrap();
    assert_eq!(
        planned_withdrawn["plan"]["authorization_at_start"],
        "revoked"
    );
    assert_eq!(planned_withdrawn["plan"]["packet_delivery"], "withheld");
    assert!(planned_withdrawn["plan"]["material_packet"].is_null());
    let completed_withdrawn = benchmark::record_synthetic_fixture(
        &mut f.conn,
        "trial_withdrawn_1",
        &passed_outcome(),
        NOW,
    )
    .unwrap();
    assert_eq!(completed_withdrawn["status"], "completed");
    assert_eq!(completed_withdrawn["metrics"]["leakage"], false);

    // ---- human review with correction delta --------------------------------
    let review = HumanReview {
        review_id: "review_none_1".into(),
        trial_id: "trial_none_1".into(),
        reviewer: "independent human reviewer annotation".into(),
        basis: "Checked the frozen synthetic answer against the frozen rubric.".into(),
        verdict: ReviewVerdict::Passed,
        correction_delta: Some(CorrectionDelta {
            before_task_success: false,
            after_task_success: true,
            correction_basis: "SYNTHETIC fixture correction of the wrong citation".into(),
        }),
    };
    let saved_review = benchmark::record_human_review(&mut f.conn, "human", &review).unwrap();
    assert_eq!(saved_review["duplicate"], false);
    assert_eq!(saved_review["verdict"], "passed");
    assert_eq!(
        saved_review["correction_delta"]["before_task_success"],
        false
    );
    assert_eq!(saved_review["correction_delta"]["after_task_success"], true);

    // ---- restart: everything is read back from the same deterministic store -
    f.reopen();
    let case_back = benchmark::read_case(&f.conn, "bench_unseen_1").unwrap();
    assert_eq!(case_back["case_sha256"], created["case_sha256"]);
    let none_back = benchmark::read_trial(&f.conn, "trial_none_1").unwrap();
    assert_eq!(none_back["status"], "completed");
    assert_eq!(none_back["metrics"]["citations"]["correct"], 2);
    assert_eq!(none_back["usage"]["cost_micros"], 2_400);
    assert_eq!(none_back["human_reviews"].as_array().unwrap().len(), 1);
    assert_eq!(
        none_back["human_reviews"][0]["correction_delta"]["after_task_success"],
        true
    );
    assert_eq!(none_back["real_model_evaluation"], false);
    let approved_back = benchmark::read_trial(&f.conn, "trial_approved_1").unwrap();
    assert_eq!(approved_back["status"], "completed");
    assert_eq!(
        approved_back["plan"]["binding"],
        planned_approved["plan"]["binding"]
    );
    let updated_back = benchmark::read_trial(&f.conn, "trial_updated_1").unwrap();
    assert_eq!(updated_back["status"], "completed");
    let withdrawn_back = benchmark::read_trial(&f.conn, "trial_withdrawn_1").unwrap();
    assert_eq!(withdrawn_back["status"], "completed");
    assert_eq!(withdrawn_back["plan"]["packet_delivery"], "withheld");

    let listed_cases = benchmark::list_cases(&f.conn, None, 20).unwrap();
    assert_eq!(listed_cases["items"].as_array().unwrap().len(), 1);
    let listed = benchmark::list_trials(&f.conn, Some("bench_unseen_1"), None, 20).unwrap();
    assert_eq!(listed["items"].as_array().unwrap().len(), 4);
    assert!(listed["next_cursor"].is_null());
    let paged = benchmark::list_trials(&f.conn, None, Some("trial_none_1"), 20).unwrap();
    let ids: Vec<&str> = paged["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|i| i["plan"]["trial_id"].as_str().unwrap())
        .collect();
    assert!(!ids.contains(&"trial_none_1"));
    assert_eq!(ids.len(), 2);
    assert!(ids.contains(&"trial_updated_1"));
    assert!(ids.contains(&"trial_withdrawn_1"));

    // The separate legacy receipt table is untouched: this contract never writes
    // runtime.answer/runtime.retest or rewrites an old retest receipt.
    let machine_tasks: i64 = f
        .conn
        .query_row("SELECT count(*) FROM machine_tasks", [], |r| r.get(0))
        .unwrap();
    assert_eq!(machine_tasks, 0);
}

// ---------------------------------------------------------------------------
// 2. Case refusals: conflicts, bad pins/references, seen tasks
// ---------------------------------------------------------------------------

#[test]
fn case_refuses_conflicts_bad_pins_references_and_seen_tasks() {
    let mut f = fixture(None);
    f.create_case();

    let mut different = f.case.clone();
    different.title = "same id, different frozen body".into();
    assert!(matches!(
        benchmark::create_case(&mut f.conn, "human", &different).unwrap_err(),
        BenchmarkError::Conflict(_)
    ));

    let mut bad_pin = f.case.clone();
    bad_pin.case_id = "bench_bad_pin".into();
    bad_pin.rubric.content_sha256 = "0".repeat(64);
    assert!(matches!(
        benchmark::create_case(&mut f.conn, "human", &bad_pin).unwrap_err(),
        BenchmarkError::Invalid(_)
    ));

    let mut missing_rubric = f.case.clone();
    missing_rubric.case_id = "bench_missing_rubric".into();
    missing_rubric.rubric.document_id = "missing_rubric_document".into();
    assert!(benchmark::create_case(&mut f.conn, "human", &missing_rubric).is_err());

    // The rubric pin must point at a real machine rubric, not an arbitrary document.
    let not_a_rubric = ai_asset::snapshot(&f.asset_v1).unwrap();
    let mut wrong_rubric = f.case.clone();
    wrong_rubric.case_id = "bench_wrong_rubric".into();
    wrong_rubric.rubric = RubricPin {
        document_id: not_a_rubric.document_id.clone(),
        version: not_a_rubric.version,
        content_sha256: not_a_rubric.content_sha256.clone(),
    };
    assert!(matches!(
        benchmark::create_case(&mut f.conn, "human", &wrong_rubric).unwrap_err(),
        BenchmarkError::Invalid(_)
    ));

    let mut bad_source = f.case.clone();
    bad_source.case_id = "bench_bad_source".into();
    bad_source.task_prompt = "SYNTHETIC bad source task".into();
    bad_source.sources = vec![Reference::Knowledge {
        knowledge_id: "missing_knowledge_item".into(),
    }];
    assert!(benchmark::create_case(&mut f.conn, "human", &bad_source).is_err());

    let mut no_source = f.case.clone();
    no_source.case_id = "bench_no_source".into();
    no_source.task_prompt = "SYNTHETIC no source task".into();
    no_source.sources = vec![];
    assert!(matches!(
        benchmark::create_case(&mut f.conn, "human", &no_source).unwrap_err(),
        BenchmarkError::Invalid(_)
    ));

    let mut three_arms = f.case.clone();
    three_arms.case_id = "bench_three_arms".into();
    three_arms.task_prompt = "SYNTHETIC three arm task".into();
    three_arms.arms.pop();
    assert!(matches!(
        benchmark::create_case(&mut f.conn, "human", &three_arms).unwrap_err(),
        BenchmarkError::Invalid(_)
    ));

    let mut no_model_version = f.case.clone();
    no_model_version.case_id = "bench_no_model_version".into();
    no_model_version.task_prompt = "SYNTHETIC no model version task".into();
    no_model_version.model.version = " ".into();
    assert!(matches!(
        benchmark::create_case(&mut f.conn, "human", &no_model_version).unwrap_err(),
        BenchmarkError::Invalid(_)
    ));

    let mut bad_rounds = f.case.clone();
    bad_rounds.case_id = "bench_bad_rounds".into();
    bad_rounds.task_prompt = "SYNTHETIC bad round task".into();
    bad_rounds.rounds = 0;
    assert!(matches!(
        benchmark::create_case(&mut f.conn, "human", &bad_rounds).unwrap_err(),
        BenchmarkError::Invalid(_)
    ));

    // Another case may not freeze the same prompt.
    let mut same_prompt = f.case.clone();
    same_prompt.case_id = "bench_same_prompt".into();
    assert!(matches!(
        benchmark::create_case(&mut f.conn, "human", &same_prompt).unwrap_err(),
        BenchmarkError::Conflict(_)
    ));

    // A prompt already in local runtime answer history is not unseen.
    let seen_prompt = "SYNTHETIC already asked runtime question";
    let conditions = json!({
        "schema":"archeaxis.machine-answer/v1",
        "answer_id":"answer_prior",
        "knowledge_id": f.knowledge_id,
        "question": seen_prompt,
        "answer": {"answer":"synthetic prior answer","model":"synthetic/model-fixed"},
        "authority":"candidate"
    })
    .to_string();
    let knowledge_version = format!("{}@v1", f.knowledge_id);
    machine::record_machine_task(
        &mut f.conn,
        &MachineTask {
            task_id: "answer_prior",
            principal: "machine",
            conditions: &conditions,
            knowledge_version: Some(&knowledge_version),
            method_version: None,
            tool_version: None,
            model_version: "synthetic/model-fixed",
            scope: "runtime.answer",
            outcome: "unmeasured",
            failure: None,
            retest_of: None,
        },
    )
    .unwrap();
    let mut seen_case = f.case.clone();
    seen_case.case_id = "bench_seen_prompt".into();
    seen_case.task_prompt = seen_prompt.into();
    let err = benchmark::create_case(&mut f.conn, "human", &seen_case).unwrap_err();
    assert!(matches!(err, BenchmarkError::Invalid(_)), "{err:?}");
    // Only the original case exists; all refusals left nothing behind.
    let count: i64 = f
        .conn
        .query_row("SELECT count(*) FROM benchmark_cases", [], |r| r.get(0))
        .unwrap();
    assert_eq!(count, 1);
}

// ---------------------------------------------------------------------------
// 3. Trial admission refusals: grant/asset/version/expiry/rounds
// ---------------------------------------------------------------------------

#[test]
fn trial_plan_refuses_missing_unknown_expired_and_cross_object_grants() {
    let mut f = fixture(None);
    f.create_case();

    // none arm with any binding would leak material into the baseline arm.
    let binding_v1 = f.approved_binding();
    let err = f
        .plan(
            "trial_bad_none",
            Arm::None,
            1,
            "cold_bad_none",
            Some(binding_v1.clone()),
            NOW,
        )
        .unwrap_err();
    assert!(matches!(err, BenchmarkError::Invalid(_)), "{err:?}");

    // approved arm without a binding has nothing authorized.
    let err = f
        .plan(
            "trial_no_binding",
            Arm::Approved,
            1,
            "cold_no_binding",
            None,
            NOW,
        )
        .unwrap_err();
    assert!(matches!(err, BenchmarkError::Invalid(_)), "{err:?}");

    // updated arm without an approved trial on the same case is not comparable.
    let binding_v2 = f.binding(&f.asset_v2, &f.grant_v2);
    let err = f
        .plan(
            "trial_updated_first",
            Arm::Updated,
            1,
            "cold_updated_first",
            Some(binding_v2.clone()),
            NOW,
        )
        .unwrap_err();
    assert!(matches!(err, BenchmarkError::Invalid(_)), "{err:?}");

    // machine principal cannot plan a trial.
    let request = TrialPlanRequest {
        trial_id: "trial_machine".into(),
        case_id: f.case.case_id.clone(),
        case_sha256: benchmark::read_case(&f.conn, &f.case.case_id).unwrap()["case_sha256"]
            .as_str()
            .unwrap()
            .into(),
        round: 1,
        arm: Arm::Approved,
        session: SessionBinding {
            session_id: "cold_machine".into(),
            cold_start: true,
        },
        binding: Some(binding_v1.clone()),
    };
    assert!(matches!(
        benchmark::plan_trial(&mut f.conn, "machine", &request, NOW).unwrap_err(),
        BenchmarkError::Forbidden(_)
    ));

    // unknown grant document.
    let mut unknown_grant = binding_v1.clone();
    unknown_grant.grant.document_id = "no_such_grant_document".into();
    let err = f
        .plan(
            "trial_unknown_grant",
            Arm::Approved,
            1,
            "cold_unknown_grant",
            Some(unknown_grant),
            NOW,
        )
        .unwrap_err();
    assert!(matches!(err, BenchmarkError::Document(_)), "{err:?}");

    // bad grant SHA is refused before any admission.
    let mut bad_grant_sha = binding_v1.clone();
    bad_grant_sha.grant.content_sha256 = "f".repeat(64);
    let err = f
        .plan(
            "trial_bad_grant_sha",
            Arm::Approved,
            1,
            "cold_bad_grant_sha",
            Some(bad_grant_sha),
            NOW,
        )
        .unwrap_err();
    assert!(matches!(err, BenchmarkError::Document(_)), "{err:?}");

    // bad asset SHA / cross-object binding.
    let mut bad_asset_sha = binding_v1.clone();
    bad_asset_sha.asset.content_sha256 = "e".repeat(64);
    assert!(
        f.plan(
            "trial_bad_asset_sha",
            Arm::Approved,
            1,
            "cold_bad_asset_sha",
            Some(bad_asset_sha),
            NOW
        )
        .is_err()
    );
    let mut cross_object = binding_v1.clone();
    cross_object.asset = ai_asset::snapshot(&f.unrelated_asset).unwrap();
    let err = f
        .plan(
            "trial_cross_object",
            Arm::Approved,
            1,
            "cold_cross_object",
            Some(cross_object),
            NOW,
        )
        .unwrap_err();
    assert!(matches!(err, BenchmarkError::Invalid(_)), "{err:?}");

    // Upgrading the approved arm to an unrelated asset is not an "updated" version.
    f.plan(
        "trial_approved_1",
        Arm::Approved,
        1,
        "cold_approved_1",
        Some(binding_v1.clone()),
        NOW,
    )
    .unwrap();
    let mut unrelated_for_updated = binding_v1.clone();
    unrelated_for_updated.grant = ai_asset::snapshot(&f.unrelated_grant).unwrap();
    unrelated_for_updated.asset = ai_asset::snapshot(&f.unrelated_asset).unwrap();
    let err = f
        .plan(
            "trial_updated_unrelated",
            Arm::Updated,
            1,
            "cold_updated_unrelated",
            Some(unrelated_for_updated),
            NOW,
        )
        .unwrap_err();
    assert!(matches!(err, BenchmarkError::Invalid(_)), "{err:?}");
    // Reusing the approved asset under the "updated" label is also refused.
    let err = f
        .plan(
            "trial_updated_same",
            Arm::Updated,
            1,
            "cold_updated_same",
            Some(binding_v1.clone()),
            NOW,
        )
        .unwrap_err();
    assert!(matches!(err, BenchmarkError::Invalid(_)), "{err:?}");

    // Stale grant version: after revoking, the old granted snapshot is not current.
    // Round 2 keeps the approved arm free for these admission refusals.
    let revoked = revoke_grant(&mut f.conn, &f.grant_v1);
    let err = f
        .plan(
            "trial_stale_grant",
            Arm::Approved,
            2,
            "cold_stale_grant",
            Some(binding_v1.clone()),
            NOW,
        )
        .unwrap_err();
    assert!(
        matches!(
            err,
            BenchmarkError::Invalid(_) | BenchmarkError::Document(_)
        ),
        "{err:?}"
    );
    assert!(
        f.plan(
            "trial_revoked_swap",
            Arm::Approved,
            2,
            "cold_revoked_swap",
            Some(binding_v1.clone()),
            NOW
        )
        .is_err()
    );

    // Withdrawn arm on a *granted* grant is a false label and is refused.
    let binding_v2 = f.binding(&f.asset_v2, &f.grant_v2);
    let err = f
        .plan(
            "trial_fake_withdrawn",
            Arm::Withdrawn,
            1,
            "cold_fake_withdrawn",
            Some(binding_v2),
            NOW,
        )
        .unwrap_err();
    assert!(matches!(err, BenchmarkError::Invalid(_)), "{err:?}");
    // ... and the withdrawn arm accepts only the current revoked snapshot.
    let mut withdrawn_binding = binding_v1.clone();
    withdrawn_binding.grant = ai_asset::snapshot(&revoked).unwrap();
    assert!(
        f.plan(
            "trial_withdrawn_ok",
            Arm::Withdrawn,
            1,
            "cold_withdrawn_ok",
            Some(withdrawn_binding.clone()),
            NOW
        )
        .is_ok()
    );
    assert!(
        f.plan(
            "trial_withdrawn_dup",
            Arm::Withdrawn,
            1,
            "cold_withdrawn_dup",
            Some(withdrawn_binding),
            NOW
        )
        .is_err()
    );

    // Case digest mismatch, out-of-range round, cold_start=false and unknown case.
    let case_sha = benchmark::read_case(&f.conn, &f.case.case_id).unwrap()["case_sha256"]
        .as_str()
        .unwrap()
        .to_string();
    let base = TrialPlanRequest {
        trial_id: "trial_bad_request".into(),
        case_id: f.case.case_id.clone(),
        case_sha256: case_sha.clone(),
        round: 1,
        arm: Arm::Approved,
        session: SessionBinding {
            session_id: "cold_bad_request".into(),
            cold_start: true,
        },
        binding: Some(binding_v1.clone()),
    };
    let mut wrong_sha = base.clone();
    wrong_sha.case_sha256 = "a".repeat(64);
    assert!(matches!(
        benchmark::plan_trial(&mut f.conn, "human", &wrong_sha, NOW).unwrap_err(),
        BenchmarkError::Invalid(_)
    ));
    let mut wrong_round = base.clone();
    wrong_round.round = 3;
    assert!(matches!(
        benchmark::plan_trial(&mut f.conn, "human", &wrong_round, NOW).unwrap_err(),
        BenchmarkError::Invalid(_)
    ));
    let mut not_cold = base.clone();
    not_cold.session.cold_start = false;
    assert!(matches!(
        benchmark::plan_trial(&mut f.conn, "human", &not_cold, NOW).unwrap_err(),
        BenchmarkError::Invalid(_)
    ));
    let mut missing_case = base.clone();
    missing_case.case_id = "missing_case".into();
    missing_case.round = 1;
    assert!(matches!(
        benchmark::plan_trial(&mut f.conn, "human", &missing_case, NOW).unwrap_err(),
        BenchmarkError::NotFound
    ));

    // Expired grant: cannot even be admitted at plan time.
    let mut expired_fixture = fixture(Some(NOW - 1));
    expired_fixture.create_case();
    let expired_binding = expired_fixture.approved_binding();
    let err = expired_fixture
        .plan(
            "trial_expired",
            Arm::Approved,
            1,
            "cold_expired",
            Some(expired_binding),
            NOW,
        )
        .unwrap_err();
    assert!(
        matches!(
            err,
            BenchmarkError::Invalid(_) | BenchmarkError::Document(_)
        ),
        "{err:?}"
    );
}

// ---------------------------------------------------------------------------
// 4. Cold-start session isolation and frozen trial identity
// ---------------------------------------------------------------------------

#[test]
fn session_isolation_and_trial_identity_are_enforced() {
    let mut f = fixture(None);
    f.create_case();
    let first = f
        .plan(
            "trial_none_1",
            Arm::None,
            1,
            "cold_shared_session",
            None,
            NOW,
        )
        .unwrap();
    assert_eq!(
        first["plan"]["session"]["session_id"],
        "cold_shared_session"
    );
    assert_eq!(first["plan"]["session"]["cold_start"], true);

    // Another arm cannot reuse the same cold-start session.
    let binding_v1 = f.approved_binding();
    let err = f
        .plan(
            "trial_approved_shared",
            Arm::Approved,
            1,
            "cold_shared_session",
            Some(binding_v1.clone()),
            NOW,
        )
        .unwrap_err();
    assert!(matches!(err, BenchmarkError::Conflict(_)), "{err:?}");

    // Same case/arm/round cannot get a second frozen trial.
    let err = f
        .plan(
            "trial_duplicate_round",
            Arm::None,
            1,
            "cold_other_session",
            None,
            NOW,
        )
        .unwrap_err();
    assert!(matches!(err, BenchmarkError::Conflict(_)), "{err:?}");

    // A cold session cannot secretly continue an existing conversation session.
    let live_session = "live_conversation_session_1";
    let key = format!("conversation_session_{}", sha(live_session));
    f.conn
        .execute(
            "INSERT INTO workspace_meta(key,value) VALUES(?1,?2)",
            rusqlite::params![
                key,
                json!({"schema":"archeaxis.conversation-session/v1","session_id":live_session})
                    .to_string()
            ],
        )
        .unwrap();
    let err = f
        .plan(
            "trial_approved_live",
            Arm::Approved,
            1,
            live_session,
            Some(binding_v1),
            NOW,
        )
        .unwrap_err();
    assert!(matches!(err, BenchmarkError::Conflict(_)), "{err:?}");

    // Identical replay of a frozen trial is read-only idempotent ...
    let replay = f
        .plan(
            "trial_none_1",
            Arm::None,
            1,
            "cold_shared_session",
            None,
            NOW,
        )
        .unwrap();
    assert_eq!(replay["duplicate"], true);
    assert_eq!(replay["plan_sha256"], first["plan_sha256"]);
    // ... and a different payload under the same trial id is a conflict.
    let err = f
        .plan(
            "trial_none_1",
            Arm::None,
            1,
            "cold_different_session",
            None,
            NOW,
        )
        .unwrap_err();
    assert!(matches!(err, BenchmarkError::Conflict(_)), "{err:?}");

    let count: i64 = f
        .conn
        .query_row("SELECT count(*) FROM benchmark_trials", [], |r| r.get(0))
        .unwrap();
    assert_eq!(count, 1);
}

// ---------------------------------------------------------------------------
// 5. Withdrawn/superseded authorization rejects late results; records stay read-only
// ---------------------------------------------------------------------------

#[test]
fn withdrawn_authorization_rejects_late_results_and_keeps_records_read_only() {
    let mut f = fixture(None);
    let created = f.create_case();
    let binding_v1 = f.approved_binding();
    let planned = f
        .plan(
            "trial_late_1",
            Arm::Approved,
            1,
            "cold_late_1",
            Some(binding_v1.clone()),
            NOW,
        )
        .unwrap();

    // Withdraw the grant while the planned trial awaits a (never-issued) call.
    let revoked = revoke_grant(&mut f.conn, &f.grant_v1);
    assert_eq!(revoked["version"], 2);
    assert_eq!(
        revoked["editor_json"]["attrs"]["archeaxis_asset_context_grant"]["state"],
        "revoked"
    );

    // A late model/fixture result cannot be written into the now-unauthorized trial.
    let err =
        benchmark::record_synthetic_fixture(&mut f.conn, "trial_late_1", &passed_outcome(), NOW)
            .unwrap_err();
    assert!(
        matches!(
            err,
            BenchmarkError::Invalid(_) | BenchmarkError::Document(_)
        ),
        "{err:?}"
    );
    let untouched = benchmark::read_trial(&f.conn, "trial_late_1").unwrap();
    assert_eq!(untouched["status"], "planned");
    assert_eq!(untouched["model_execution"], "NOT_INVOKED");
    assert!(untouched["metrics"].is_null());
    assert!(untouched["usage"].is_null());
    assert_eq!(untouched["plan_sha256"], planned["plan_sha256"]);
    assert_eq!(untouched["updated_at"], planned["updated_at"]);
    assert!(untouched["human_reviews"].as_array().unwrap().is_empty());

    // A human review cannot attach a measurement to a non-measured trial.
    let review = HumanReview {
        review_id: "review_late_1".into(),
        trial_id: "trial_late_1".into(),
        reviewer: "annotation".into(),
        basis: "attempted review of a trial with no measurement".into(),
        verdict: ReviewVerdict::Unmeasured,
        correction_delta: None,
    };
    assert!(matches!(
        benchmark::record_human_review(&mut f.conn, "human", &review).unwrap_err(),
        BenchmarkError::Invalid(_)
    ));

    // The only honest close is a NOT_INVOKED/BLOCKED non-measurement, and only a
    // human actor may record it; it writes no metrics and remains after withdraw.
    assert!(matches!(
        benchmark::record_not_invoked_outcome(
            &mut f.conn,
            "machine",
            "trial_late_1",
            "withdrawn",
            NOW
        )
        .unwrap_err(),
        BenchmarkError::Forbidden(_)
    ));
    let blocked = benchmark::record_not_invoked_outcome(
        &mut f.conn,
        "human",
        "trial_late_1",
        "authorization was withdrawn before any owned model call",
        NOW,
    )
    .unwrap();
    assert_eq!(blocked["status"], "blocked");
    assert_eq!(blocked["model_execution"], "NOT_INVOKED");
    assert!(blocked["metrics"].is_null());
    assert_eq!(
        blocked["failure"],
        "authorization was withdrawn before any owned model call"
    );

    // Terminal records reject every later write, including the fixture and a
    // second NOT_INVOKED close.
    assert!(matches!(
        benchmark::record_synthetic_fixture(&mut f.conn, "trial_late_1", &passed_outcome(), NOW)
            .unwrap_err(),
        BenchmarkError::Conflict(_)
    ));
    assert!(matches!(
        benchmark::record_not_invoked_outcome(&mut f.conn, "human", "trial_late_1", "again", NOW)
            .unwrap_err(),
        BenchmarkError::Conflict(_)
    ));

    // SQLite triggers keep the frozen plan and terminal rows read-only even for
    // a direct SQLite write that bypasses the domain functions.
    assert!(
        f.conn
            .execute(
                "UPDATE benchmark_trials SET status='completed', outcome_json='{}' WHERE trial_id='trial_late_1'",
                [],
            )
            .is_err()
    );
    assert!(
        f.conn
            .execute(
                "UPDATE benchmark_trials SET arm='none' WHERE trial_id='trial_late_1'",
                [],
            )
            .is_err()
    );
    assert!(
        f.conn
            .execute(
                "UPDATE benchmark_cases SET content_sha256='tampered' WHERE case_id='bench_unseen_1'",
                [],
            )
            .is_err()
    );
    assert!(
        f.conn
            .execute(
                "DELETE FROM benchmark_trials WHERE trial_id='trial_late_1'",
                []
            )
            .is_err()
    );

    // The original frozen case and blocked record remain readable after restart.
    f.reopen();
    let case_back = benchmark::read_case(&f.conn, "bench_unseen_1").unwrap();
    assert_eq!(case_back["case_sha256"], created["case_sha256"]);
    let record = benchmark::read_trial(&f.conn, "trial_late_1").unwrap();
    assert_eq!(record["status"], "blocked");
    assert_eq!(record["model_execution"], "NOT_INVOKED");
    assert!(record["metrics"].is_null());
    assert_eq!(record["plan"]["binding"]["grant"]["version"], 1);
    assert_eq!(record["plan"]["authorization_at_start"], "granted");
    assert_eq!(record["real_model_evaluation"], false);
}

// ---------------------------------------------------------------------------
// 6. Grant version change and restore epoch reject late writes
// ---------------------------------------------------------------------------

#[test]
fn grant_version_change_and_restore_epoch_block_late_writes() {
    let mut f = fixture(None);
    f.create_case();
    let binding_v1 = f.approved_binding();
    f.plan(
        "trial_version_1",
        Arm::Approved,
        1,
        "cold_version_1",
        Some(binding_v1),
        NOW,
    )
    .unwrap();

    // The grant document moves to a new granted version (new authorization
    // basis, same asset/purpose). The frozen version is no longer current, so a
    // late result would silently attach to a permission that was rewritten.
    let renewed = renew_grant_basis(
        &mut f.conn,
        &f.grant_v1,
        "SYNTHETIC renewed authorization basis for the same asset",
    );
    assert_eq!(renewed["version"], 2);
    let err =
        benchmark::record_synthetic_fixture(&mut f.conn, "trial_version_1", &passed_outcome(), NOW)
            .unwrap_err();
    assert!(
        matches!(
            err,
            BenchmarkError::Invalid(_) | BenchmarkError::Document(_)
        ),
        "{err:?}"
    );
    assert_eq!(
        benchmark::read_trial(&f.conn, "trial_version_1").unwrap()["status"],
        "planned"
    );

    // A trial planned against a *current* granted asset binding is admissible. It
    // uses the updated arm (same case round 1 already has its approved trial) and
    // binds the revised asset v2 with its own current grant, which explicitly
    // revises the approved asset v1.
    let binding_v2 = f.binding(&f.asset_v2, &f.grant_v2);
    f.plan(
        "trial_version_2",
        Arm::Updated,
        1,
        "cold_version_2",
        Some(binding_v2.clone()),
        NOW,
    )
    .unwrap();

    // ... until a workspace restore installs a new authorization epoch and fences
    // every restored grant. Old-epoch trials become read-only even for a
    // NOT_INVOKED close.
    {
        let tx = f.conn.transaction().unwrap();
        authorization_fence::install_after_restore(&tx).unwrap();
        tx.commit().unwrap();
    }
    let epoch = authorization_fence::authorization_epoch(&f.conn)
        .unwrap()
        .unwrap();
    assert_eq!(epoch.len(), 32);

    let err =
        benchmark::record_synthetic_fixture(&mut f.conn, "trial_version_2", &passed_outcome(), NOW)
            .unwrap_err();
    assert!(matches!(err, BenchmarkError::Invalid(_)), "{err:?}");
    let err = benchmark::record_not_invoked_outcome(
        &mut f.conn,
        "human",
        "trial_version_2",
        "workspace restored; late result discarded",
        NOW,
    )
    .unwrap_err();
    assert!(matches!(err, BenchmarkError::Invalid(_)), "{err:?}");
    assert_eq!(
        benchmark::read_trial(&f.conn, "trial_version_2").unwrap()["status"],
        "planned"
    );

    // Planning a new authorized trial against a fenced restored grant is refused,
    // even on a fresh case where the arm/round is free.
    let mut second_case = f.case.clone();
    second_case.case_id = "bench_unseen_2".into();
    second_case.task_prompt = "SYNTHETIC second unseen task after the restore".into();
    let second_created = benchmark::create_case(&mut f.conn, "human", &second_case).unwrap();
    let after_request = TrialPlanRequest {
        trial_id: "trial_after_restore".into(),
        case_id: "bench_unseen_2".into(),
        case_sha256: second_created["case_sha256"].as_str().unwrap().into(),
        round: 1,
        arm: Arm::Approved,
        session: SessionBinding {
            session_id: "cold_after_restore".into(),
            cold_start: true,
        },
        binding: Some(binding_v2.clone()),
    };
    let err = benchmark::plan_trial(&mut f.conn, "human", &after_request, NOW).unwrap_err();
    assert!(
        matches!(
            err,
            BenchmarkError::Invalid(_) | BenchmarkError::Document(_)
        ),
        "{err:?}"
    );
    let trials_after: i64 = f
        .conn
        .query_row("SELECT count(*) FROM benchmark_trials", [], |r| r.get(0))
        .unwrap();
    assert_eq!(trials_after, 2);

    // Old-epoch records stay readable; replay of the frozen plan is read-only and
    // must not re-admit the fenced grant or write anything.
    let replay = f
        .plan(
            "trial_version_2",
            Arm::Updated,
            1,
            "cold_version_2",
            Some(binding_v2),
            NOW,
        )
        .unwrap();
    assert_eq!(replay["duplicate"], true);
    assert_eq!(replay["status"], "planned");
    assert_eq!(replay["plan"]["epoch"], "initial");

    let listed = benchmark::list_trials(&f.conn, Some("bench_unseen_1"), None, 20).unwrap();
    assert_eq!(listed["items"].as_array().unwrap().len(), 2);
    for item in listed["items"].as_array().unwrap() {
        assert_eq!(item["status"], "planned");
        assert_eq!(item["plan"]["epoch"], "initial");
        assert!(item["metrics"].is_null());
        assert_eq!(item["real_model_evaluation"], false);
    }
}

// ---------------------------------------------------------------------------
// 7. Fixture outcome shape and human evaluation with correction delta
// ---------------------------------------------------------------------------

#[test]
fn human_review_requires_measured_trial_and_preserves_correction_delta() {
    let mut f = fixture(None);
    f.create_case();
    f.plan("trial_review_1", Arm::None, 1, "cold_review_1", None, NOW)
        .unwrap();

    // Shape guards on the synthetic fixture outcome.
    let mut no_metrics = passed_outcome();
    no_metrics.metrics = None;
    assert!(matches!(
        benchmark::record_synthetic_fixture(&mut f.conn, "trial_review_1", &no_metrics, NOW)
            .unwrap_err(),
        BenchmarkError::Invalid(_)
    ));
    let mut no_usage = passed_outcome();
    no_usage.usage = None;
    assert!(matches!(
        benchmark::record_synthetic_fixture(&mut f.conn, "trial_review_1", &no_usage, NOW)
            .unwrap_err(),
        BenchmarkError::Invalid(_)
    ));
    let mut failed_with_metrics = passed_outcome();
    failed_with_metrics.status = TrialStatus::Failed;
    failed_with_metrics.failure = Some("synthetic failure".into());
    assert!(matches!(
        benchmark::record_synthetic_fixture(
            &mut f.conn,
            "trial_review_1",
            &failed_with_metrics,
            NOW
        )
        .unwrap_err(),
        BenchmarkError::Invalid(_)
    ));
    let mut blocked_fixture = passed_outcome();
    blocked_fixture.status = TrialStatus::Blocked;
    assert!(matches!(
        benchmark::record_synthetic_fixture(&mut f.conn, "trial_review_1", &blocked_fixture, NOW)
            .unwrap_err(),
        BenchmarkError::Invalid(_)
    ));
    assert_eq!(
        benchmark::read_trial(&f.conn, "trial_review_1").unwrap()["status"],
        "planned"
    );

    let review = HumanReview {
        review_id: "review_1".into(),
        trial_id: "trial_review_1".into(),
        reviewer: "independent human reviewer annotation".into(),
        basis: "Compared the frozen synthetic answer with the fixed rubric.".into(),
        verdict: ReviewVerdict::Passed,
        correction_delta: Some(CorrectionDelta {
            before_task_success: false,
            after_task_success: true,
            correction_basis: "SYNTHETIC correction of the wrong writer claim".into(),
        }),
    };
    // Not allowed on a planned trial: a review cannot manufacture a measurement.
    assert!(matches!(
        benchmark::record_human_review(&mut f.conn, "human", &review).unwrap_err(),
        BenchmarkError::Invalid(_)
    ));
    // Neither can a machine principal.
    let mut failing = passed_outcome();
    failing.status = TrialStatus::Failed;
    failing.metrics = None;
    failing.usage = None;
    failing.failure = Some("SYNTHETIC worker failure; no answer produced".into());
    benchmark::record_synthetic_fixture(&mut f.conn, "trial_review_1", &failing, NOW).unwrap();
    assert!(matches!(
        benchmark::record_human_review(&mut f.conn, "machine", &review).unwrap_err(),
        BenchmarkError::Forbidden(_)
    ));

    // A failed measurement may still be reviewed (for example to note the failure).
    let saved_review = benchmark::record_human_review(&mut f.conn, "human", &review).unwrap();
    assert_eq!(saved_review["duplicate"], false);
    assert_eq!(saved_review["verdict"], "passed");
    assert_eq!(
        saved_review["correction_delta"]["before_task_success"],
        false
    );
    assert_eq!(saved_review["correction_delta"]["after_task_success"], true);
    let replay = benchmark::record_human_review(&mut f.conn, "human", &review).unwrap();
    assert_eq!(replay["duplicate"], true);
    assert_eq!(replay["content_sha256"], saved_review["content_sha256"]);
    let mut conflicting = review.clone();
    conflicting.basis = "a different review under the same id".into();
    assert!(matches!(
        benchmark::record_human_review(&mut f.conn, "human", &conflicting).unwrap_err(),
        BenchmarkError::Conflict(_)
    ));
    assert!(
        f.conn
            .execute(
                "UPDATE benchmark_human_reviews SET body_json='{}' WHERE review_id='review_1'",
                [],
            )
            .is_err()
    );

    // A completed synthetic-fixture trial accepts a review too.
    let binding = f.approved_binding();
    f.plan(
        "trial_review_2",
        Arm::Approved,
        1,
        "cold_review_2",
        Some(binding),
        NOW,
    )
    .unwrap();
    benchmark::record_synthetic_fixture(&mut f.conn, "trial_review_2", &passed_outcome(), NOW)
        .unwrap();
    let second = HumanReview {
        review_id: "review_2".into(),
        trial_id: "trial_review_2".into(),
        reviewer: "second human annotation".into(),
        basis: "Checked citation correctness against the frozen source.".into(),
        verdict: ReviewVerdict::Passed,
        correction_delta: None,
    };
    benchmark::record_human_review(&mut f.conn, "human", &second).unwrap();

    // NOT_INVOKED trials cannot be reviewed as measured work.
    let updated_binding = f.binding(&f.asset_v2, &f.grant_v2);
    f.plan(
        "trial_review_3",
        Arm::Updated,
        1,
        "cold_review_3",
        Some(updated_binding),
        NOW,
    )
    .unwrap();
    benchmark::record_not_invoked_outcome(
        &mut f.conn,
        "human",
        "trial_review_3",
        "no owned model route configured in this slice",
        NOW,
    )
    .unwrap();
    let mut blocked_review = second.clone();
    blocked_review.review_id = "review_3".into();
    blocked_review.trial_id = "trial_review_3".into();
    assert!(matches!(
        benchmark::record_human_review(&mut f.conn, "human", &blocked_review).unwrap_err(),
        BenchmarkError::Invalid(_)
    ));

    f.reopen();
    let back = benchmark::read_trial(&f.conn, "trial_review_1").unwrap();
    assert_eq!(back["status"], "failed");
    assert_eq!(back["model_execution"], "SYNTHETIC_FIXTURE");
    assert_eq!(
        back["failure"],
        "SYNTHETIC worker failure; no answer produced"
    );
    assert_eq!(back["human_reviews"].as_array().unwrap().len(), 1);
    assert_eq!(
        back["human_reviews"][0]["correction_delta"]["after_task_success"],
        true
    );
    let reviews = benchmark::list_human_reviews(&f.conn, "trial_review_1").unwrap();
    assert_eq!(reviews["items"].as_array().unwrap().len(), 1);
    let updated_back = benchmark::read_trial(&f.conn, "trial_review_2").unwrap();
    assert_eq!(updated_back["status"], "completed");
    assert_eq!(updated_back["human_reviews"].as_array().unwrap().len(), 1);
    let blocked_back = benchmark::read_trial(&f.conn, "trial_review_3").unwrap();
    assert_eq!(blocked_back["status"], "blocked");
    assert_eq!(blocked_back["model_execution"], "NOT_INVOKED");
    assert!(blocked_back["human_reviews"].as_array().unwrap().is_empty());
    assert!(matches!(
        benchmark::record_synthetic_fixture(&mut f.conn, "trial_review_2", &passed_outcome(), NOW)
            .unwrap_err(),
        BenchmarkError::Conflict(_)
    ));
    // The evidence classes are exactly the two this slice can write; a real
    // `CALLED` class is intentionally absent until the owned model worker exists.
    assert_eq!(ModelExecution::NotInvoked.as_str(), "NOT_INVOKED");
    assert_eq!(
        ModelExecution::SyntheticFixture.as_str(),
        "SYNTHETIC_FIXTURE"
    );
    assert_eq!(TrialStatus::Blocked.as_str(), "blocked");
}
