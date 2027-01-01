//! A single isolated transport for confirmed material, research and fixed diagnostic requests.
use super::*;
use archeaxis_domain::model_configuration::{Destination, ModelProbe, Purpose};
use serde_json::{Value, json};

#[derive(Clone, Copy, PartialEq, Eq)]
enum Route {
    LegacyMaterial,
    Provider,
    Probe,
}

struct Frame {
    route: Route,
    bytes: Vec<u8>,
    model: String,
    max_tokens: u64,
    timeout: Duration,
    permit: provider::ModelPermit,
}
impl Executor {
    pub async fn material_cloud_answer(
        &self,
        context: String,
        plan: serde_json::Value,
        cancel: Cancellation,
    ) -> Result<serde_json::Value, MachineFailure> {
        let request = &plan["request"];
        let configuration: archeaxis_domain::model_configuration::Resolved =
            serde_json::from_value(request["model_configuration"].clone())
                .map_err(|_| "MATERIAL_CLOUD_INVALID_PLAN")?;
        let dest = configuration.destination();
        let expected = match request.get("model_purpose") {
            None => Purpose::Material,
            Some(v) if v == "research" => Purpose::Research,
            _ => return Err("MATERIAL_CLOUD_INVALID_PLAN".into()),
        };
        if !configuration.requires_authorized_bridge()
            || configuration.purpose != expected
            || request["execution_mode"] != "async"
            || request["preview"] != false
            || !request["confirmed_plan_sha256"].is_null()
            || request["model"] != configuration.profile.model
            || plan["destination"] != dest.plan_name()
            || plan["destination_candidates"] != json!([configuration.profile.endpoint])
            || plan["workspace_id"] != configuration.workspace_id
            || plan["context"]["context_sha256"]
                != archeaxis_domain::material_question::hash(context.as_bytes())
            || (dest != Destination::Local && request["cloud_upload_confirmed"] != true)
            || (dest == Destination::Cloud && request["cloud_unknown_cost_confirmed"] != true)
        {
            return Err("MATERIAL_CLOUD_CONSENT_REQUIRED".into());
        }
        let pinned = configuration.clone();
        let frozen = plan.clone();
        self.store
            .submit_wait(move |conn| -> Result<(), String> {
                archeaxis_domain::model_configuration::assert_current(conn, &pinned)
                    .map_err(|_| "MODEL_CONFIGURATION_CHANGED")?;
                let request_id = frozen["request"]["request_id"]
                    .as_str()
                    .ok_or("material_request_invalid")?;
                let key = format!(
                    "material_request_material_answer_{}",
                    archeaxis_domain::material_question::hash(request_id.as_bytes())
                );
                let journal: String = conn
                    .query_row(
                        "SELECT value FROM workspace_meta WHERE key=?1",
                        [key],
                        |r| r.get(0),
                    )
                    .map_err(|_| "material_cloud_not_admitted")?;
                if serde_json::from_str::<serde_json::Value>(&journal)
                    .map_err(|_| "material_cloud_journal_invalid")?
                    != frozen
                {
                    return Err("material_cloud_journal_changed".into());
                }

                let material = serde_json::from_value(frozen["request"]["material"].clone())
                    .map_err(|_| "material_invalid")?;
                let selection: Option<archeaxis_domain::material_question::Selection> =
                    serde_json::from_value(frozen["request"]["selection"].clone())
                        .map_err(|_| "material_invalid")?;
                let (_, proof) = archeaxis_domain::material_question::prepare(
                    conn,
                    &material,
                    selection.as_ref(),
                )?;
                if proof != frozen["context"]
                    || archeaxis_domain::ui_state::machine_execution_epoch(conn)
                        .map_err(|_| "material_epoch_unavailable")?
                        != frozen["restore_epoch"]
                {
                    return Err("material_cloud_fence_changed".into());
                }
                Ok(())
            })
            .await
            .map_err(|_| "material_cloud_fence_unavailable")??;
        let max_tokens = request["max_tokens"]
            .as_u64()
            .filter(|v| (128..=configuration.profile.max_tokens).contains(v))
            .ok_or("material_cloud_budget_invalid")?;
        let timeout = Duration::from_secs(
            request["timeout_s"]
                .as_u64()
                .filter(|v| (1..=configuration.profile.timeout_s).contains(v))
                .ok_or("material_cloud_budget_invalid")?,
        );
        let (route, frame) =
            if configuration.options.is_none() && configuration.purpose == Purpose::Material {
                (
                    Route::LegacyMaterial,
                    json!({"plan":plan, "context":context}),
                )
            } else {
                (
                    Route::Provider,
                    json!({"plan":plan, "context":context, "provider":configuration.provider}),
                )
            };
        let call = Frame {
            route,
            bytes: serde_json::to_vec(&frame).map_err(|_| "material_cloud_frame_invalid")?,
            model: configuration.profile.model.clone(),
            max_tokens,
            timeout,
            permit: self.model_permit(&configuration.profile_id, configuration.options.as_ref())?,
        };
        let result = self.run_provider(call, cancel).await?;
        if route == Route::Provider {
            provider::answer_receipt(&configuration, max_tokens, &result)?;
        }
        Ok(result)
    }

    /// External conversation uses its own admitted journal and exact preview.
    /// Never treat a general machine-answer request as an egress authorization.
    pub async fn conversation_provider_answer(
        &self,
        context: String,
        plan: Value,
        upload: bool,
        cost: bool,
        cancel: Cancellation,
    ) -> Result<Value, MachineFailure> {
        let request = &plan["request"];
        let config: archeaxis_domain::model_configuration::Resolved =
            serde_json::from_value(request["model_configuration"].clone())
                .map_err(|_| "CONVERSATION_PROVIDER_INVALID_PLAN")?;
        let expected = match request["purpose"].as_str() {
            Some("companion") => Purpose::Companion,
            Some("material_learning") => Purpose::Material,
            _ => return Err("CONVERSATION_PROVIDER_INVALID_PLAN".into()),
        };
        let dest = config.destination();
        if !config.supports_external_conversation()
            || config.purpose != expected
            || plan["schema"] != "archeaxis.conversation-plan/v1"
            || plan["model_binding"] != "frozen_conversation_provider"
            || plan["workspace_id"] != config.workspace_id
            || plan["restore_epoch"] != config.restore_epoch
            || plan["destination"] != dest.plan_name()
            || plan["destination_candidates"] != json!([config.profile.endpoint])
            || request["preview"] != false
            || !request["confirmed_plan_sha256"].is_null()
            || request["model"] != config.profile.model
            || plan["context_sha256"]
                != archeaxis_domain::material_question::hash(context.as_bytes())
            || !upload
            || dest == Destination::Cloud && !cost
        {
            return Err("CONVERSATION_PROVIDER_CONSENT_REQUIRED".into());
        }
        let max_tokens = request["max_tokens"]
            .as_u64()
            .filter(|n| (128..=config.profile.max_tokens).contains(n))
            .ok_or("CONVERSATION_PROVIDER_BUDGET")?;
        let timeout = Duration::from_secs(
            request["timeout_s"]
                .as_u64()
                .filter(|n| (1..=config.profile.timeout_s).contains(n))
                .ok_or("CONVERSATION_PROVIDER_BUDGET")?,
        );
        let permit = self.model_permit(&config.profile_id, config.options.as_ref())?;
        let pinned = config.clone();
        let frozen = plan.clone();
        self.store
            .submit_wait(move |conn| -> Result<(), String> {
                archeaxis_domain::model_configuration::assert_current(conn, &pinned)
                    .map_err(|_| "MODEL_CONFIGURATION_CHANGED")?;
                archeaxis_domain::character_memory::assert_context_current(
                    conn,
                    &frozen["character_context"],
                )
                .map_err(|_| "CONVERSATION_CONTEXT_CHANGED")?;
                let req = &frozen["request"];
                let session = req["session_id"]
                    .as_str()
                    .ok_or("CONVERSATION_SESSION_MISSING")?;
                let key = format!(
                    "conversation_session_{}",
                    archeaxis_domain::material_question::hash(session.as_bytes())
                );
                let raw: String = conn
                    .query_row(
                        "SELECT value FROM workspace_meta WHERE key=?1",
                        [key],
                        |r| r.get(0),
                    )
                    .map_err(|_| "CONVERSATION_NOT_ADMITTED")?;
                let journal: Value =
                    serde_json::from_str(&raw).map_err(|_| "CONVERSATION_NOT_ADMITTED")?;
                let admitted = journal["requests"]
                    .as_array()
                    .and_then(|rows| rows.iter().find(|r| r["request_id"] == req["request_id"]));
                if !admitted.is_some_and(|row| {
                    row["state"] == "EXECUTING"
                        && row["plan"] == frozen
                        && row["external_consent"]
                            == json!({"upload_confirmed":upload,"unknown_cost_confirmed":cost})
                }) || journal["last_sequence"].as_u64()
                    != frozen["session_sequence"]
                        .as_u64()
                        .and_then(|n| n.checked_add(1))
                {
                    return Err("CONVERSATION_ADMISSION_CHANGED".into());
                }
                if !req["material"].is_null() {
                    let m = serde_json::from_value(req["material"].clone())
                        .map_err(|_| "CONVERSATION_CONTEXT_CHANGED")?;
                    let s: Option<archeaxis_domain::material_question::Selection> =
                        serde_json::from_value(req["selection"].clone())
                            .map_err(|_| "CONVERSATION_CONTEXT_CHANGED")?;
                    let (_, proof) =
                        archeaxis_domain::material_question::prepare(conn, &m, s.as_ref())?;
                    if proof != frozen["material_proof"] {
                        return Err("CONVERSATION_CONTEXT_CHANGED".into());
                    }
                }
                Ok(())
            })
            .await
            .map_err(|_| "CONVERSATION_FENCE_UNAVAILABLE")??;
        let frame = json!({"plan":plan,"context":context,"provider":config.provider,"external_consent":{"upload_confirmed":upload,"unknown_cost_confirmed":cost}});
        let call = Frame {
            route: Route::Provider,
            bytes: serde_json::to_vec(&frame).map_err(|_| "CONVERSATION_PROVIDER_INVALID_PLAN")?,
            model: config.profile.model.clone(),
            max_tokens,
            timeout,
            permit,
        };
        let mut result = self.run_provider(call, cancel).await?;
        let r = result.as_object_mut().ok_or("PROVIDER_INVALID_RESPONSE")?;
        let policy = r
            .remove("answer_policy")
            .ok_or("PROVIDER_INVALID_RESPONSE")?;
        let version = r
            .remove("prompt_version")
            .ok_or("PROVIDER_INVALID_RESPONSE")?;
        if policy != plan["answer_policy"] || version != plan["prompt_version"] {
            return Err("PROVIDER_INVALID_RESPONSE".into());
        }
        provider::answer_receipt(&config, max_tokens, &result)?;
        result["answer_policy"] = policy;
        result["prompt_version"] = version;
        Ok(result)
    }

    #[cfg(target_os = "macos")]
    pub fn validate_native_probe_receipt(&self, probe: &ModelProbe, result: &Value) -> Result<(), MachineFailure> {
        provider::probe_receipt(probe, result)
    }

    pub async fn model_probe(
        &self,
        probe: &ModelProbe,
        cancel: Cancellation,
    ) -> Result<Value, MachineFailure> {
        let pinned = probe.clone();
        self.store
            .submit_wait(move |conn| pinned.assert_current(conn))
            .await
            .map_err(|_| "MODEL_CONFIGURATION_UNAVAILABLE")?
            .map_err(|_| "MODEL_CONFIGURATION_CHANGED")?;
        let call = Frame {
            route: Route::Probe,
            bytes: serde_json::to_vec(probe).map_err(|_| "PROVIDER_INVALID_REQUEST")?,
            model: probe.profile.model.clone(),
            max_tokens: 128,
            timeout: Duration::from_secs(probe.profile.timeout_s),
            permit: self.model_permit(&probe.request.profile_id, probe.options.as_ref())?,
        };
        let result = self.run_provider(call, cancel).await?;
        provider::probe_receipt(probe, &result)?;
        Ok(result)
    }

    async fn run_provider(
        &self,
        call: Frame,
        cancel: Cancellation,
    ) -> Result<Value, MachineFailure> {
        let Frame {
            route,
            bytes: frame,
            model,
            max_tokens,
            timeout,
            permit,
        } = call;
        let model = Some(model);
        let started = Instant::now();
        let deadline = started + timeout;
        self.assert_machine_enabled(deadline, &cancel).await?;
        let legacy = route == Route::LegacyMaterial;
        if frame.len() > if legacy { 200_000 } else { 256 * 1024 } {
            return Err(if legacy {
                "material_cloud_frame_limit"
            } else {
                "PROVIDER_CONTEXT_LIMIT"
            }
            .into());
        }
        let worker = self
            .worker_for("machine.answer")
            .ok_or("no worker is registered for machine.answer")?
            .0
            .with_file_name(if legacy {
                "material_cloud_worker.py"
            } else {
                "provider_worker.py"
            });
        let python = self.python.clone();
        let staging = self.staging.clone();
        let max_output = if legacy { 128_000 } else { 1024 * 1024 };
        const MAX_STDERR: usize = 8192;
        tokio::task::spawn_blocking(move || -> Result<serde_json::Value, MachineFailure> {
            let _permit = permit;
            if cancel.is_cancelled() {
                return Err("machine worker cancelled".into());
            }
            if Instant::now() >= deadline {
                return Err(MachineFailure::timed_out(
                    model.as_deref(),
                    max_tokens,
                    timeout,
                    started.elapsed(),
                ));
            }
            let dir = tempfile::tempdir_in(&staging).map_err(|_| "machine staging unavailable")?;
            let mut command = Command::new(&python);
            // Local lane overrides are product launch policy, never HTTP input.
            // No credentials, user Python startup, proxy or home configuration inherited.
            command.env_clear();
            for key in ["SystemRoot", "WINDIR", "SYSTEMDRIVE"] {
                if let Some(value) = std::env::var_os(key) {
                    command.env(key, value);
                }
            }
            for key in [
                "TEMP",
                "TMP",
                "TMPDIR",
                "HOME",
                "USERPROFILE",
                "APPDATA",
                "LOCALAPPDATA",
            ] {
                command.env(key, dir.path());
            }
            command
                .arg("-I")
                .arg("-B")
                .arg("-X")
                .arg("utf8")
                .arg(&worker)
                .current_dir(dir.path())
                .stdin(Stdio::piped())
                .stdout(Stdio::piped())
                .stderr(Stdio::piped());
            #[cfg(windows)]
            {
                use std::os::windows::process::CommandExt;
                command.creation_flags(0x08000000);
            }
            // 暂存与命令准备也消耗预算；已过期就不启动新的worker。
            if cancel.is_cancelled() {
                return Err("machine worker cancelled".into());
            }
            let worker_timeout =
                remaining_worker_timeout(Instant::now(), deadline).ok_or_else(|| {
                    MachineFailure::timed_out(
                        model.as_deref(),
                        max_tokens,
                        timeout,
                        started.elapsed(),
                    )
                })?;
            let _ = worker_timeout;
            let mut child = OwnedChild(command.spawn().map_err(|_| "machine worker spawn failed")?);
            let mut stdin = child.0.stdin.take().ok_or("cloud stdin unavailable")?;
            let input_writer = thread::spawn(move || {
                let _ = stdin.write_all(&frame);
            });
            let stdout = child.0.stdout.take().ok_or("machine stdout unavailable")?;
            let stderr = child.0.stderr.take().ok_or("machine stderr unavailable")?;
            // Concurrent readers avoid pipe-buffer deadlock. Each stops at limit+1;
            // overflow is reported before waiting for process exit.
            fn bounded_reader(
                stream: impl Read + Send + 'static,
                limit: usize,
                tx: mpsc::Sender<(bool, Result<Vec<u8>, &'static str>)>,
                is_stdout: bool,
            ) -> thread::JoinHandle<()> {
                thread::spawn(move || {
                    let mut bytes = Vec::new();
                    let result = stream
                        .take((limit + 1) as u64)
                        .read_to_end(&mut bytes)
                        .map_err(|_| "machine pipe read failed")
                        .and_then(|_| {
                            if bytes.len() > limit {
                                Err("machine worker output exceeds bound")
                            } else {
                                Ok(bytes)
                            }
                        });
                    let _ = tx.send((is_stdout, result));
                })
            }
            let (send, receive) = mpsc::channel();
            let reader = bounded_reader(stdout, max_output, send.clone(), true);
            let err_reader = bounded_reader(stderr, MAX_STDERR, send, false);
            let result = (|| -> Result<serde_json::Value, MachineFailure> {
                let mut out = None;
                let mut errors_finished = false;
                let mut exit_status = None;
                let mut drain_deadline = None;
                loop {
                    if cancel.is_cancelled() {
                        return Err("machine worker cancelled".into());
                    }
                    if Instant::now() >= deadline {
                        return Err(MachineFailure::timed_out(
                            model.as_deref(),
                            max_tokens,
                            timeout,
                            started.elapsed(),
                        ));
                    }
                    while let Ok((is_stdout, result)) = receive.try_recv() {
                        let bytes = result?;
                        if is_stdout {
                            out = Some(bytes);
                        } else {
                            // Never echo model SDK stderr or context into API errors.
                            drop(bytes);
                            errors_finished = true;
                        }
                    }
                    if exit_status.is_none() {
                        exit_status = child
                            .0
                            .try_wait()
                            .map_err(|_| "machine status unavailable")?;
                    }
                    if let Some(status) = exit_status {
                        let drain = *drain_deadline
                            .get_or_insert_with(|| Instant::now() + Duration::from_secs(1));
                        if errors_finished && out.is_some() {
                            if !status.success() {
                                let bytes = out.as_deref().unwrap();
                                return Err(if legacy {
                                    MachineFailure::from_worker(bytes)
                                } else {
                                    provider::worker_failure(bytes)
                                });
                            }
                            break;
                        }
                        if Instant::now() >= drain {
                            return Err("machine worker pipe drain unavailable".into());
                        }
                    }
                    if Instant::now() >= deadline {
                        return Err(MachineFailure::timed_out(
                            model.as_deref(),
                            max_tokens,
                            timeout,
                            started.elapsed(),
                        ));
                    }
                    thread::sleep(Duration::from_millis(10));
                }
                let value: serde_json::Value = serde_json::from_slice(&out.unwrap())
                    .map_err(|_| "machine worker returned invalid JSON")?;
                if route == Route::Probe {
                    return Ok(value);
                }
                accept_success(
                    value,
                    model.as_deref(),
                    max_tokens,
                    started,
                    timeout,
                    Instant::now(),
                )
            })();
            // No orphaned direct child on timeout/overflow/pipe error.
            let cleanup_failed = match child.0.try_wait() {
                Ok(Some(_)) => false,
                Ok(None) | Err(_) => {
                    let killed = child.0.kill().is_ok();
                    let waited = child.0.wait().is_ok();
                    !killed || !waited
                }
            };
            // A descendant may retain an inherited pipe after our child exits.
            // Cancel only our own reader threads' blocking I/O on Windows.
            #[cfg(windows)]
            {
                use std::os::windows::io::AsRawHandle;
                #[link(name = "kernel32")]
                unsafe extern "system" {
                    fn CancelSynchronousIo(thread: *mut std::ffi::c_void) -> i32;
                }
                for task in [&reader, &err_reader, &input_writer] {
                    if !task.is_finished() {
                        unsafe {
                            CancelSynchronousIo(task.as_raw_handle());
                        }
                    }
                }
            }
            let cleanup_deadline = Instant::now() + Duration::from_secs(1);
            while (!reader.is_finished()
                || !err_reader.is_finished()
                || !input_writer.is_finished())
                && Instant::now() < cleanup_deadline
            {
                thread::sleep(Duration::from_millis(10));
            }
            let incomplete =
                !reader.is_finished() || !err_reader.is_finished() || !input_writer.is_finished();
            for task in [reader, err_reader, input_writer] {
                if task.is_finished() {
                    let _ = task.join();
                }
            }
            if cleanup_failed || incomplete {
                return Err("machine worker cleanup incomplete".into());
            }
            if cancel.is_cancelled() {
                return Err("machine worker cancelled".into());
            }
            if route != Route::LegacyMaterial && Instant::now() >= deadline {
                return Err("PROVIDER_TIMEOUT".into());
            }
            result
        })
        .await
        .map_err(|_| "machine answer task failed")?
    }
}
