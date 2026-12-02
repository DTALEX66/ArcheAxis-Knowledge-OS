/** One local OpenMAIC import. Core owns source bytes, persistence and process limits. */
import { createHash } from "node:crypto";
import dgram from "node:dgram";
import dns from "node:dns";
import { lstat, readFile } from "node:fs/promises";
import http from "node:http";
import http2 from "node:http2";
import https from "node:https";
import { syncBuiltinESMExports } from "node:module";
import net from "node:net";
import { extname, isAbsolute } from "node:path";
import tls from "node:tls";

const REQUEST = "archeaxis.openmaic-pptx-import/v1";
const RESULT = "archeaxis.openmaic-pptx-import-result/v1";
const IMPORTER_VERSION = "0.3.1";
const IMPORTER_SHA256 = "6a15b9cde267a1bead50772fc789e50204094007399ee23c5d1e9b5503b77405";
const IMPORTER = new URL("./vendor/pptx-importer-0.3.1/index.mjs", import.meta.url);
const MAX_SOURCE = 8 * 1024 * 1024;
const MAX_RESULT = 512 * 1024;
const MAX_SLIDES = 64;
const MAX_ELEMENTS = 200;
const MAX_TEXT = 16_000;
const token = /^[A-Za-z0-9_-]{1,128}$/;
const sha256 = bytes => createHash("sha256").update(bytes).digest("hex");

class Refusal extends Error {
  constructor(code, status = "REFUSED") {
    super(code);
    this.status = status;
  }
}

async function requestFrame() {
  const chunks = [];
  let length = 0;
  for await (const chunk of process.stdin) {
    length += chunk.length;
    if (length > 2048) throw new Refusal("invalid_request");
    chunks.push(chunk);
  }
  const raw = new TextDecoder("utf8", { fatal: true }).decode(Buffer.concat(chunks));
  // Each field is a bounded ASCII token. Forbid escapes and duplicate fields,
  // including aliases that decode to an already-present key.
  const keys = Array.from(raw.matchAll(/"(schema|request_id|source_sha256)"\s*:/g), match => match[1]);
  if (raw.includes("\\") || keys.length !== 3 || new Set(keys).size !== 3) throw new Refusal("invalid_request");
  const request = JSON.parse(raw);
  if (!request || Object.keys(request).length !== 3 || request.schema !== REQUEST
    || typeof request.request_id !== "string" || !token.test(request.request_id)
    || typeof request.source_sha256 !== "string" || !/^[a-f0-9]{64}$/.test(request.source_sha256)) {
    throw new Refusal("invalid_request");
  }
  return request;
}

function localResources() {
  let attempted = false;
  const deny = () => { attempted = true; throw new Refusal("external_resource_blocked"); };
  for (const [module, names] of [[http, ["request", "get"]], [https, ["request", "get"]], [http2, ["connect"]],
    [net, ["connect", "createConnection"]], [tls, ["connect"]], [dns, ["lookup", "resolve"]],
    [dns.promises, ["lookup", "resolve"]], [dgram, ["createSocket"]]]) {
    for (const name of names) module[name] = deny;
  }
  net.Socket.prototype.connect = deny;
  syncBuiltinESMExports();
  globalThis.WebSocket = class { constructor() { deny(); } };
  const inertImage = value => {
    const match = typeof value === "string" && /^data:(image\/(?:png|jpeg|gif|webp));base64,([A-Za-z0-9+/=]{4,1398104})$/.exec(value);
    if (!match) deny();
    const bytes = Buffer.from(match[2], "base64");
    if (bytes.length > 1024 * 1024 || bytes.toString("base64") !== match[2]) deny();
    return { bytes, mime: match[1] };
  };
  globalThis.fetch = async value => {
    const { bytes, mime } = inertImage(value);
    return new Response(bytes, { headers: { "Content-Type": mime } });
  };
  class LocalXhr {
    open(method, url) {
      if (method !== "GET") deny();
      this.url = url;
      this.readyState = 1;
    }
    send() {
      const { bytes } = inertImage(this.url);
      this.status = 200;
      this.readyState = 4;
      this.response = this.responseType === "arraybuffer"
        ? bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) : bytes.toString("utf8");
      this.onreadystatechange?.();
      this.onload?.();
    }
  }
  return { denied: () => attempted, LocalXhr };
}

function number(value, minimum, maximum) {
  return typeof value === "number" && Number.isFinite(value) && value >= minimum && value <= maximum;
}

function projection(slides, parser, importerWarnings) {
  if (!Array.isArray(slides) || !slides.length || slides.length > MAX_SLIDES) throw new Refusal("slide_limit_or_shape");
  const losses = new Map();
  const loss = (code, slide_order, kind) => losses.set(`${code}/${slide_order ?? ""}/${kind ?? ""}`, {
    code, ...(slide_order === undefined ? {} : { slide_order }), ...(kind === undefined ? {} : { kind }),
  });
  loss("formatting_and_notes_not_projected");
  for (const warning of importerWarnings) {
    const order = Number.isSafeInteger(warning.slideIndex) && warning.slideIndex >= 0 && warning.slideIndex < slides.length
      ? warning.slideIndex + 1 : undefined;
    loss("importer_reported_loss", order);
  }
  const plain = (html, order) => {
    if (typeof html !== "string" || html.length > MAX_TEXT * 8) throw new Refusal("text_limit_or_shape");
    const document = parser.parseFromString(html, "text/html");
    const inactive = document.body.querySelectorAll("script,style,template,iframe,object,embed,svg,math");
    if (inactive.length) loss("embedded_markup_omitted", order);
    for (const node of inactive) node.remove();
    for (const node of document.body.querySelectorAll("br")) node.replaceWith("\n");
    for (const node of document.body.querySelectorAll("p,li,div")) node.append("\n");
    const text = document.body.textContent.trim();
    if (text.length > MAX_TEXT || text.includes("\0")) throw new Refusal("text_limit_or_shape");
    return text;
  };
  const table = (rows, order) => {
    if (!Array.isArray(rows) || !rows.length || rows.length > 64 || !Array.isArray(rows[0])
      || !rows[0].length || rows[0].length > 64 || rows.length * rows[0].length > 1024
      || rows.some(row => !Array.isArray(row) || row.length !== rows[0].length)) throw new Refusal("table_limit_or_shape");
    return rows.map(row => row.map(cell => {
      if (!cell || typeof cell !== "object") throw new Refusal("table_limit_or_shape");
      if (cell.rowspan > 1 || cell.colspan > 1) loss("table_merges_not_projected", order);
      return plain(cell.text, order);
    }));
  };
  const result = slides.map((slide, index) => {
    const order = index + 1;
    const viewportWidth = slide?.viewportSize;
    const viewportHeight = viewportWidth * slide?.viewportRatio;
    if (!number(viewportWidth, 1, 10_000) || !number(viewportHeight, 1, 10_000)
      || !Array.isArray(slide.elements) || slide.elements.length > MAX_ELEMENTS) throw new Refusal("slide_limit_or_shape");
    const elements = [];
    for (let i = 0; i < slide.elements.length; i++) {
      const element = slide.elements[i];
      if (element?.type !== "text" && element?.type !== "table") {
        const kind = typeof element?.type === "string" && /^[a-z0-9_-]{1,24}$/.test(element.type) ? element.type : "unknown";
        loss("unsupported_element", order, kind);
        continue;
      }
      const { type: kind, left: x, top: y, width, height, rotate = 0 } = element;
      if (!number(x, -10_000, 10_000) || !number(y, -10_000, 10_000) || !number(width, 0.01, 10_000)
        || !number(height, 0.01, 10_000) || !number(rotate, -3600, 3600)) throw new Refusal("element_geometry_limit_or_shape");
      const elementProjection = { kind, id: `s${order}-e${i + 1}`, x, y, width, height, rotate };
      elements.push(kind === "text" ? { ...elementProjection, text: plain(element.content, order) }
        : { ...elementProjection, rows: table(element.data, order) });
    }
    return { order, viewport_width: viewportWidth, viewport_height: viewportHeight, elements };
  });
  return { slides: result, losses: [...losses.values()] };
}

async function importFixed(inputPath, request) {
  if (!process.permission || process.permission.has("child") || process.permission.has("worker")) {
    throw new Refusal("runtime_isolation_unavailable", "UNAVAILABLE");
  }
  const info = await lstat(inputPath);
  if (!info.isFile() || info.isSymbolicLink() || info.size < 4 || info.size > MAX_SOURCE) throw new Refusal("source_limit_or_shape");
  const bytes = await readFile(inputPath);
  if (bytes.length !== info.size || sha256(bytes) !== request.source_sha256) throw new Refusal("source_digest_mismatch");
  if (bytes.readUInt32BE(0) !== 0x504b0304) throw new Refusal("source_limit_or_shape");

  const { denied, LocalXhr } = localResources();
  // Imported diagnostics may contain document text. Only the typed response goes
  // back to Core. The host never attaches output to a rendering document.
  for (const name of ["log", "info", "warn", "error", "debug"]) console[name] = () => {};
  let JSDOM, importPptx;
  try {
    if (sha256(await readFile(IMPORTER)) !== IMPORTER_SHA256) throw new Error("importer digest mismatch");
    ({ JSDOM } = await import("./vendor/pptx-dom-25.0.1/dom-host.cjs"));
  } catch { throw new Refusal("dependency_unavailable", "UNAVAILABLE"); }
  const host = new JSDOM("<!doctype html><html><body></body></html>", { url: "https://aaos.invalid/" });
  const { window } = host;
  window.fetch = globalThis.fetch;
  window.XMLHttpRequest = LocalXhr;
  Object.assign(globalThis, { window, document: window.document, DOMParser: window.DOMParser,
    HTMLElement: window.HTMLElement, Node: window.Node, location: window.location, XMLHttpRequest: LocalXhr, Image: window.Image });
  try {
    try { ({ importPptx } = await import(IMPORTER)); }
    catch { throw new Refusal("dependency_unavailable", "UNAVAILABLE"); }
    if (typeof importPptx !== "function") throw new Refusal("dependency_unavailable", "UNAVAILABLE");
    const warnings = [];
    const slides = await importPptx(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), {
      onWarning: warning => { if (warnings.length < 256) warnings.push(warning); },
    });
    if (denied()) throw new Refusal("external_resource_blocked");
    return projection(slides, new window.DOMParser(), warnings);
  } finally { window.close(); }
}

function frame(request, status, fields) {
  return { schema: RESULT, status, request_id: request?.request_id ?? null, source_sha256: request?.source_sha256 ?? null,
    importer_version: IMPORTER_VERSION, importer_sha256: IMPORTER_SHA256, ...fields };
}

let request, response;
try {
  request = await requestFrame();
  const [option, path, ...extra] = process.argv.slice(2);
  if (option !== "--input" || typeof path !== "string" || !isAbsolute(path) || extname(path).toLowerCase() !== ".pptx" || extra.length) {
    throw new Refusal("invalid_request");
  }
  response = frame(request, "CANDIDATE", await importFixed(path, request));
  if (Buffer.byteLength(JSON.stringify(response)) >= MAX_RESULT) throw new Refusal("result_limit");
} catch (error) {
  response = frame(request, error instanceof Refusal ? error.status : "REFUSED", {
    slides: [], losses: [{ code: error instanceof Refusal ? error.message : request ? "source_or_projection_unsupported" : "invalid_request" }],
  });
}
process.stdout.write(JSON.stringify(response) + "\n");
