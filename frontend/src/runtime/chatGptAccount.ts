/** Narrow desktop IPC for account metadata only. Credentials stay in the host. */
const labels = {
  CONNECTED: "已登录",
  RENEWAL_REQUIRED: "登录需续期",
  EXPIRED: "登录已过期",
  REGISTRATION_PENDING: "已登记，身份待验证",
  SIGNED_OUT: "已断开",
} as const;
export type AccountState = keyof typeof labels;
type Profile = { id: string; state: AccountState; plan: boolean };
type Model = { display_name: string; slug: string };
export type AccountView = {
  profiles: Profile[];
  selected: string | null;
  models: Model[] | null;
  revocation: "CONFIRMED" | "UNCONFIRMED" | "NO_REFRESH" | null;
  first_grant: boolean;
};
export type AccountAction =
  | { operation: "status" | "manage_usage" }
  | { operation: "sign_in"; attempt: string; profile: string | null; consent: boolean }
  | { operation: "catalog" | "sign_out"; profile: string }
  | { operation: "cancel"; attempt: string };

export function accountLabel(p: Profile) {
  const state = labels[p.state];
  if (p.state === "SIGNED_OUT" || p.state === "REGISTRATION_PENDING" || p.state === "EXPIRED") return state;
  return state + (p.plan ? " · 已授予套餐权限" : " · 未授予套餐权限");
}

function text(value: unknown): value is string {
  return typeof value === "string" && !!value && value === value.trim() && value.length <= 256
    && !/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/.test(value);
}

const badReply = "ACCOUNT_REPLY_INVALID";
export async function accountRequest(request: AccountAction): Promise<AccountView> {
  const invoke = window.__TAURI__?.core?.invoke;
  if (!invoke) throw "ACCOUNT_DESKTOP_REQUIRED";
  const raw = await invoke("chatgpt_account", { request });
  if (!raw || typeof raw !== "object") throw badReply;
  const view = raw as Record<string, unknown>;
  if (view.schema !== "archeaxis.chatgpt-registration/v1" || view.inference !== "NOT_EXECUTED" ||
      typeof view.first_grant !== "boolean" || !Array.isArray(view.profiles) || view.profiles.length > 32 ||
      ![null,"CONFIRMED","UNCONFIRMED","NO_REFRESH"].some(v => v === view.revocation)) throw badReply;
  const profiles: Profile[] = view.profiles.map(p => {
    if (typeof p?.id !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(p.id) ||
        typeof p.state !== "string" || !Object.hasOwn(labels, p.state) || typeof p.plan !== "boolean" ||
        (p.state === "SIGNED_OUT" || p.state === "REGISTRATION_PENDING") && p.plan) throw badReply;
    return { id: p.id, state: p.state, plan: p.plan };
  });
  if (new Set(profiles.map(p => p.id)).size !== profiles.length ||
      (view.selected !== null && !profiles.some(p => p.id === view.selected))) throw badReply;
  if ((request.operation === "catalog" || request.operation === "sign_out") && view.selected !== request.profile) throw badReply;
  if ((request.operation === "sign_out") !== (view.revocation !== null)) throw badReply;
  if (request.operation !== "sign_in" && view.first_grant) throw badReply;
  const selected = profiles.find(p => p.id === view.selected);
  if (request.operation === "sign_in" && (selected?.state !== "CONNECTED" ||
      request.profile !== null && selected.id !== request.profile || view.first_grant && !selected.plan)) throw badReply;
  if (request.operation === "sign_out" && selected?.state !== "SIGNED_OUT") throw badReply;
  let models: Model[] | null = null;
  if (request.operation === "catalog") {
    if (!selected?.plan || selected.state !== "CONNECTED" || !Array.isArray(view.models) || view.models.length > 256) throw badReply;
    models = view.models.map(m => {
      if (!text(m?.display_name) || !text(m?.slug)) throw badReply;
      return { display_name: m.display_name, slug: m.slug };
    });
    if (new Set(models.map(m => m.slug)).size !== models.length) throw badReply;
  } else if (view.models !== null) throw badReply;
  return { profiles, selected: view.selected as string | null, models,
    revocation: view.revocation as AccountView["revocation"], first_grant: view.first_grant };
}

const failures: Record<string, string> = {
  ACCOUNT_DESKTOP_REQUIRED: "请在 Windows 正式客户端管理连接。此处未读取账号。",
  ACCOUNT_STORAGE_UNAVAILABLE: "无法访问此客户端的安全存储。请检查工作区状态后重试。",
  ACCOUNT_BUSY: "另一个账号操作正在进行，请稍后重试。",
  ACCOUNT_LIMIT: "本机登记已达上限，请选用已登记的账号。",
  ACCOUNT_ALREADY_REGISTERED: "这个账号已经登记，请选择已有连接重新登录。",
  ACCOUNT_BROWSER_UNAVAILABLE: "无法启动系统浏览器，请检查默认浏览器。",
  ACCOUNT_CALLBACK_UNAVAILABLE: "无法在本机接收登录结果，请稍后重试。",
  ACCOUNT_CALLBACK_INVALID: "登录返回信息未通过校验，请重新开始。",
  ACCOUNT_REGISTRATION_INCOMPLETE: "官方服务未完成应用登记，请重新登录。",
  ACCOUNT_AUTHORIZATION_FAILED: "官方授权未完成，请重新登录。",
  ACCOUNT_DECLINED: "你已拒绝授权。原有连接保持不变。",
  ACCOUNT_CANCELLED: "已停止等待授权。请关闭浏览器中的登录页。",
  ACCOUNT_TIMEOUT: "等待登录超时，请重新开始。",
  ACCOUNT_NOT_WAITING: "浏览器回调已结束，正在核对连接结果。",
  ACCOUNT_INVALID_IDENTITY: "身份签名或授权信息未能核实，未启用连接。",
  ACCOUNT_MISMATCH: "返回的身份与所选连接不一致，未覆盖原有账号。",
  ACCOUNT_SCOPE_REQUIRED: "尚未授予读取模型目录所需的套餐权限。",
  ACCOUNT_SIGN_IN_REQUIRED: "登录已失效，请选择原来的连接重新授权。",
  ACCOUNT_RESTRICTED: "当前账号、工作区或地区不允许此操作。",
  ACCOUNT_USAGE_LIMIT: "已达到套餐或应用用量限制，请前往 ChatGPT 管理用量。",
  ACCOUNT_SERVICE_UNAVAILABLE: "暂时无法连接官方服务，请稍后再试。",
  ACCOUNT_REPLY_INVALID: "官方连接状态未通过本机校验，已停止操作。",
};

export function accountFailure(error: unknown): string {
  return typeof error === "string" && Object.hasOwn(failures,error)
    ? failures[error] : "未能确认连接结果，请核对账号状态后重试。";
}
