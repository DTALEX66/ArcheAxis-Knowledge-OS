import { useEffect, useId, useRef, useState } from "react";
import { AaosButton, AaosDialog } from "../design-system/AaosPrimitives";
import { accountFailure, accountLabel, accountRequest, type AccountAction, type AccountView } from "../runtime/chatGptAccount";

export function ChatGptAccount({ disabled }: { disabled: boolean }) {
  const [view, setView] = useState<AccountView>();
  const [selected, setSelected] = useState("");
  const [busy, setBusy] = useState<AccountAction["operation"] | "">("");
  const [message, setMessage] = useState("");
  const [welcome, setWelcome] = useState(false);
  const sequence = useRef(0);
  const attempt = useRef<string | null>(null);
  const account = view?.profiles.find(p => p.id === selected);
  const connected = account?.state === "CONNECTED" || account?.state === "RENEWAL_REQUIRED";
  const canDisconnect = account && (connected || account.state === "EXPIRED");
  const disconnectNote = useId();
  const blocked = disabled || !!busy;
  const native = !!window.__TAURI__?.core?.invoke;

  function choose(id: string) {
    setSelected(id);
    setMessage("");
    setView(old => old && { ...old, models: null });
  }

  async function run(request: AccountAction) {
    const step = ++sequence.current;
    const operation = request.operation;
    setBusy(operation);
    setMessage("");
    if (operation !== "manage_usage") setView(old => old && { ...old, models: null });
    try {
      const next = await accountRequest(request);
      if (step !== sequence.current || operation === "manage_usage") return;
      setView(next);
      setSelected(next.selected ?? next.profiles[0]?.id ?? "");
      if (next.first_grant) setWelcome(true);
      if (next.revocation === "CONFIRMED") setMessage("已撤销续期授权并清除本机登录信息。已保留账号登记，便于再次登录。");
      if (next.revocation === "UNCONFIRMED") setMessage("本机登录信息已清除。远端撤销未确认，请在 ChatGPT 设置中断开此应用。");
      if (next.revocation === "NO_REFRESH") setMessage("本机登录信息已清除。此连接没有续期凭据，可在 ChatGPT 设置中核对权限。");
    } catch (error) {
      if (step !== sequence.current) return;
      setMessage(accountFailure(error));
      // Login may have registered a client, and an unsuccessful renewal may
      // have invalidated a session. Never keep stale connected state visible.
      if (operation !== "manage_usage") {
        try {
          const current = operation === "status" ? undefined : await accountRequest({ operation: "status" });
          if (step !== sequence.current) return;
          setView(current);
          setSelected(old => current?.profiles.some(p => p.id === old) ? old
            : current?.selected ?? current?.profiles[0]?.id ?? "");
        } catch {
          if (step === sequence.current) setView(undefined);
        }
      }
    } finally {
      if (step === sequence.current) {
        attempt.current = null;
        setBusy("");
      }
    }
  }

  useEffect(() => {
    if (native && !disabled) void run({ operation: "status" });
    else {
      setView(undefined);
      setSelected("");
      setBusy("");
      setMessage("");
      setWelcome(false);
    }
    return () => {
      sequence.current++;
      if (attempt.current) {
        void accountRequest({ operation: "cancel", attempt: attempt.current }).catch(() => {});
        attempt.current = null;
      }
    };
  }, [native, disabled]);

  function start() {
    if (blocked || !view) return;
    const id = crypto.randomUUID();
    attempt.current = id;
    void run({ operation: "sign_in", attempt: id, profile: account?.id ?? null, consent: connected && !account?.plan });
  }

  async function stop() {
    const id = attempt.current;
    if (!id) return;
    try {
      await accountRequest({ operation: "cancel", attempt: id });
    } catch (error) {
      if (id === attempt.current) setMessage(accountFailure(error));
    }
  }

  return <section className="model-preset-note" aria-label="ChatGPT 官方连接">
    <strong>ChatGPT 账号</strong>
    <p>在系统浏览器中登录并选择是否授予套餐权限。仅在你点击时读取模型目录，不发送资料。套餐和 API 分开计费。</p>
    <p>当前套餐接口无法限定最大输出量，未启用业务推理，也不会改用付费 API。</p>
    {!native ? <p>{accountFailure("ACCOUNT_DESKTOP_REQUIRED")}</p> : <>
      {view && (view.profiles.length ? <label>本机连接
        <select className="aaos-input" aria-label="ChatGPT 本机连接" value={selected} disabled={blocked}
          onChange={e => choose(e.target.value)}>
          {view.profiles.map((item, i) => <option key={item.id} value={item.id}>连接 {i + 1} · {accountLabel(item)}</option>)}
          <option value="">添加其他账号或工作区</option>
        </select>
      </label> : <p>本机尚未登记 ChatGPT 账号。</p>)}
      <div className="model-profile-actions">
        {view && <AaosButton disabled={blocked} busy={busy === "sign_in"} onClick={start}>Continue with ChatGPT</AaosButton>}
        {busy === "sign_in" && <AaosButton onClick={stop}>取消等待</AaosButton>}
        {account?.plan && connected && <AaosButton disabled={blocked} busy={busy === "catalog"}
          onClick={() => void run({ operation: "catalog", profile: account.id })}>读取模型目录</AaosButton>}
        {canDisconnect &&
          <AaosButton aria-describedby={disconnectNote} disabled={blocked} onClick={() => void run({ operation: "sign_out", profile: account.id })}>断开连接</AaosButton>}
        {view && <AaosButton disabled={blocked} title="在系统浏览器中打开 ChatGPT 用量设置" onClick={() => void run({ operation: "manage_usage" })}>管理用量</AaosButton>}
        {!view && !busy && <AaosButton disabled={disabled} onClick={() => void run({ operation: "status" })}>重新读取本机状态</AaosButton>}
      </div>
      {canDisconnect && <p id={disconnectNote}>断开时会尝试撤销所选账号的续期授权，并清除本机登录信息。保留账号登记，方便下次登录。可在「管理用量」中核对应用权限。</p>}
      <p role="status">{message || (busy === "sign_in" ? "请在系统浏览器完成授权，再返回这里查看结果。"
        : busy === "status" ? "正在读取本机状态…" : busy === "catalog" ? "正在核对目录权限并读取模型…"
        : busy === "sign_out" ? "正在断开连接…" : view?.models ? "目录已读取，" + view.models.length + " 个可见模型。未验证推理或实际业务。" : "")}</p>
      {!!view?.models?.length && <ul aria-label="ChatGPT 可见模型">{view.models.map(model =>
        <li key={model.slug}>{model.display_name} · {model.slug}</li>)}</ul>}
      <AaosDialog open={welcome} onOpenChange={setWelcome} title="已授予 ChatGPT 套餐权限"
        description="你可在 ChatGPT 设置中管理用量和应用权限。星环目前只支持手动读取目录，尚未启用推理。">
        <AaosButton onClick={() => setWelcome(false)}>知道了</AaosButton>
      </AaosDialog>
    </>}
  </section>;
}
