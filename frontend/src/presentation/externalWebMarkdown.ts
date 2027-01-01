import { sha256 } from "./exchangeProof";

export const EXTERNAL_WEB_MARKDOWN_MAX = 4 * 1024 * 1024;
export type ReportedWebMarkdown = {
  sourceUrl: string;
  capturedAt: string;
  originalSha256: string;
  markdown: string;
};
export type PreparedWebMarkdown = Readonly<{
  name: string;
  text: string;
  sourceUrl: string;
  capturedAt: string;
  reportedOriginalSha256: string;
  markdownSha256: string;
  envelopeSha256: string;
  bytes: number;
}>;

/** A provenance declaration from the person/external tool, not an AAOS fetch.
 * Parse only URL syntax; never resolve, navigate, execute or send a request. */
function declaredUrl(input:string):string {
  const value=input.trim();
  if (!value || value.length>2048 || /[\s\u0000-\u001f\u007f\u2028\u2029]/u.test(value) || !/^https?:\/\//i.test(value))
    throw new Error("请输入完整的 HTTP 或 HTTPS 来源网址，不要包含空白或控制字符。");
  let parsed:URL;
  try { parsed=new URL(value); } catch { throw new Error("来源网址格式不完整。"); }
  if (!parsed.hostname || !["http:","https:"].includes(parsed.protocol) || parsed.username || parsed.password)
    throw new Error("只允许 HTTP 或 HTTPS 网址；不要在网址中保存账号或密码。");
  return value;
}

/** Keep the provided RFC3339 timestamp with its explicit timezone; no fallback clock. */
function declaredCaptureTime(input:string):string {
  const value=input.trim();
  const m=/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/.exec(value);
  if (!m || !Number.isFinite(Date.parse(value))) throw new Error("请提供含时区的采集时间，如 2027-01-01T09:30:00+08:00；不根据本机时间补写。");
  const [,y,month,d,h,min,sec]=m.map(Number);
  const check=new Date(0);
  check.setUTCFullYear(y,month-1,d);
  check.setUTCHours(h,min,sec,0);
  if (check.getUTCFullYear()!==y || check.getUTCMonth()!==month-1 || check.getUTCDate()!==d ||
      check.getUTCHours()!==h || check.getUTCMinutes()!==min || check.getUTCSeconds()!==sec)
    throw new Error("采集时间中的日期或时分秒不可用。");
  return value;
}

/** Produce a single local Markdown envelope; its bytes, not the reported web page,
 * are what the existing content-addressed source_import custody will verify.
 * No source-origin API extension, no renderer, no automatic ingestion. */
export async function prepareExternalWebMarkdown(input:ReportedWebMarkdown):Promise<PreparedWebMarkdown>{
  const sourceUrl=declaredUrl(input.sourceUrl);
  const capturedAt=declaredCaptureTime(input.capturedAt);
  const reportedOriginalSha256=input.originalSha256.trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(reportedOriginalSha256))
    throw new Error("请提供外方声明的原网页 SHA-256（64 位十六进制）；AAOS 未取得原网页，不能代填。");
  if (!input.markdown.trim()) throw new Error("请输入已清洗的 Markdown 正文。");
  if (input.markdown.length>EXTERNAL_WEB_MARKDOWN_MAX) throw new Error("本次整理稿正文超过 4 MiB，请先分段。");
  const encoder=new TextEncoder();
  const markdown=input.markdown;
  const body=encoder.encode(markdown);
  if (body.byteLength>EXTERNAL_WEB_MARKDOWN_MAX) throw new Error("本次整理稿正文超过 4 MiB，请先分段。");
  const markdownSha256=await sha256(body);
  const text=[
    "# 外部网页整理稿",
    "",
    "来源网址、采集时刻和原网页摘要均为提供者声明。AAOS 没有抓取、打开或验证原网页；此文件是整理稿，不是网页原件，也不代表内容真实或获得使用授权。",
    "",
    "```text",
    `来源网址（声明）：${sourceUrl}`,
    `采集时间（声明）：${capturedAt}`,
    `原网页 SHA-256（声明，未独立核验）：${reportedOriginalSha256}`,
    `所提供 Markdown 文本 SHA-256（按 UTF-8 实际计算）：${markdownSha256}`,
    "```",
    "",
    "## 所提供的清洗正文（按收到文本保留）",
    "",
  ].join("\n")+"\n"+markdown;
  const envelope=encoder.encode(text);
  const envelopeSha256=await sha256(envelope);
  return Object.freeze({name:`external-web-${envelopeSha256.slice(0,16)}.md`,text,sourceUrl,capturedAt,reportedOriginalSha256,markdownSha256,envelopeSha256,bytes:envelope.byteLength});
}
