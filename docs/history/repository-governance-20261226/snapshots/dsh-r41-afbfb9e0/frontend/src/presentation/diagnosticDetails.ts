// Manual receipts stay in this session. Redact once, before storage, rendering or copying.
const redacted = "[已脱敏]";
const credentialField = /api[_\s.-]*key|access[_\s.-]*key|private[_\s.-]*key|password|passwd|secret|cookie|credential|authorization|(^|[_-])headers?$|(?:access|refresh|auth|id|session)[_\s.-]*token|^token$|密钥|令牌|密码/i;
const privateField = /^(?:stack|environ(?:ment)?|(?:raw[_-]?|request[_-]?|response[_-]?)?body|pending|current[_-]?message|raw_prompt|file_bytes|bytes_base64|content[_-]?base64)$/i;
const sensitiveText = /(?:api[\s_.-]*key|access[\s_.-]*key|private[\s_.-]*key|password|passwd|secret|cookie|credential|authorization|\b(?:(?:raw[_-]?|request[_-]?|response[_-]?)?body|pending|current[_-]?message|content[_-]?base64)|(?:access|refresh|auth|id|session)[\s_.-]*token|\btoken|密钥|密码|令牌)\s*["']?\s*[:=]|(?:Bearer|Basic)\s+\S+|\b(?:sk|rk|pk|ghp|github_pat|glpat)[_-][\w-]{5,}|\beyJ[a-zA-Z0-9_-]{8,}\.|\bAKIA[A-Z0-9]{16}|-----BEGIN [\w ]*PRIVATE KEY/i;

function safeText(value: string) {
  if (sensitiveText.test(value)) return redacted;
  return value.replace(/(https?:\/\/)[^/\s@]+@/gi, "$1[已脱敏]@")
    .replace(/(https?:\/\/[^\s?#]+)[?#][^\s]*/gi, "$1?[已脱敏]")
    .replace(/(?:\b[a-z]:[\\/]|\/(?:workspace|home|Users|tmp|var|mnt|private|Volumes)\/|\\\\[^\s\\]+\\)[^\n"'<>|]*/gi, "[本地路径]")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u202a-\u202e\u2066-\u2069]/g, "");
}

export function safeDiagnosticDetails(input: unknown): unknown {
  const seen = new WeakSet<object>();
  function clean(value: unknown, depth: number): unknown {
    if (typeof value === "string") {
      // A worker error can itself be a JSON envelope. Preserve its fields, never a broken JSON prefix.
      if (depth < 24 && /^\s*[\[{]/.test(value)) {
        try { return JSON.stringify(clean(JSON.parse(value), depth + 1)); }
        catch { /* Plain message. */ }
      }
      return safeText(value);
    }
    if (value === null || typeof value === "number" || typeof value === "boolean") return value;
    if (typeof value !== "object") return value === undefined ? null : "[不可显示]";
    if (depth >= 24 || seen.has(value)) return "[已省略]";
    if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer) return "[二进制内容已省略]";
    seen.add(value);
    try {
      if (Array.isArray(value)) return value.map(item => clean(item, depth + 1));
      const result: Record<string, unknown> = Object.create(null);
      if (value instanceof Error) result.message = safeText(value.message);
      for (const [name, field] of Object.entries(value)) {
        if (credentialField.test(name) || privateField.test(name)) continue;
        if (name === "bytes" && Array.isArray(field)) continue;
        result[safeText(name)] = clean(field, depth + 1);
      }
      return result;
    } finally { seen.delete(value); }
  }
  try { return clean(input, 0); } catch { return "[详情不可读]"; }
}

// Only for the view. Persistent records, clipboard data and request identities use the
// redacted original, including the original operation and provider names.
const viewNames: Record<string, string> = {
  openmaic: "互动课件",
  deeptutor: "伴学练习",
  cognitiveos: "星环知识系统",
  knowledgebase: "资料库",
  inspirationresearch: "研究库",
  worklab: "外部制作工具",
  designlab: "外部设计工具",
  archeaxislearningworkspace: "ArcheAxis Knowledge",
  archeaxisos: "ArcheAxis Knowledge",
};

export function diagnosticDisplayText(text: string): string {
  return text.replace(/星环知识平台|星轨学习工作台|元枢工作台|元枢(?!纽)|认知操作系统/g, "星环知识系统")
    .replace(/(^|[^a-zA-Z0-9])([Oo]pen(?:Maic|MAIC)|[Dd]eepTutor)(?=[A-Z][a-z])/g,
      (_, prefix: string, name: string) => prefix + viewNames[name.toLowerCase()])
    .replace(/(^|[^a-z0-9])(ai[-_ ]?work[-_ ]?lab|work[-_ ]?lab|design[-_ ]?lab|openmaic|deeptutor|cognitive[-_ ]?os|knowledge[-_ ]?base|inspiration[-_ ]?research|archeaxis (?:learning workspace|os))(?=$|[^a-z0-9])/gi,
      (match, prefix: string, name: string) => {
        const key = name.toLowerCase().replace(/[-_ ]/g, "");
        return key === "aiworklab" ? match : prefix + viewNames[key];
      });
}

const keepOriginal = /^(?:id|(?:request|document|workspace|source|activity|job|task|grant|trace|record|asset|entry|object|session)_id|(?:.*[_.-])?(?:licen[cs]es?|copyright|attribution|credits?|notices?)(?:[_.-].*)?|third_party_notices|许可声明|版权声明)$/i;

/** Project the bounded, already-redacted tree, including JSON embedded in worker messages. */
export function diagnosticDisplayDetails(redactedValue: unknown, depth = 0): unknown {
  if (typeof redactedValue === "string") {
    if (depth < 24 && /^\s*[\[{]/.test(redactedValue)) {
      try { return JSON.stringify(diagnosticDisplayDetails(JSON.parse(redactedValue), depth + 1)); }
      catch { /* A plain message may also start with a bracket. */ }
    }
    return diagnosticDisplayText(redactedValue);
  }
  if (!redactedValue || typeof redactedValue !== "object") return redactedValue;
  if (depth >= 24) return "[已省略]";
  if (Array.isArray(redactedValue)) return redactedValue.map(value => diagnosticDisplayDetails(value, depth + 1));
  const view: Record<string, unknown> = Object.create(null);
  for (const [key, value] of Object.entries(redactedValue)) {
    const name = diagnosticDisplayText(key);
    let unique = name;
    for (let suffix = 2; Object.hasOwn(view, unique); suffix++) unique = name + " (" + suffix + ")";
    view[unique] = keepOriginal.test(key) ? value : diagnosticDisplayDetails(value, depth + 1);
  }
  return view;
}
