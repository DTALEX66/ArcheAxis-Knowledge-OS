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
