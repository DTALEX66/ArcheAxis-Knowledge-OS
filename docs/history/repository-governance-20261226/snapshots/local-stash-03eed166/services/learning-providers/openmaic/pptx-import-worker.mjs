/** One local OpenMAIC import. Core owns source bytes, persistence and process limits. */
import { resolveObjectURL } from "node:buffer";
import { createHash } from "node:crypto";
import dgram from "node:dgram";
import dns from "node:dns";
import { lstat, readFile } from "node:fs/promises";
import http from "node:http";
import http2 from "node:http2";
import https from "node:https";
import { syncBuiltinESMExports } from "node:module";
import net from "node:net";
import { extname, isAbsolute, posix } from "node:path";
import tls from "node:tls";

const REQUEST = "archeaxis.openmaic-pptx-import/v1";
const RESULT = "archeaxis.openmaic-pptx-import-result/v1";
const IMAGE_PROFILE = "embedded-images/v1";
const CHART_PROFILE = "embedded-images-and-charts/v1";
const MEDIA_PROFILE = "embedded-media-and-charts/v1";
const profiles = new Set([IMAGE_PROFILE, CHART_PROFILE, MEDIA_PROFILE]);
const IMPORTER_VERSION = "0.3.1";
const IMPORTER_SHA256 = "6a15b9cde267a1bead50772fc789e50204094007399ee23c5d1e9b5503b77405";
const IMPORTER = new URL("./vendor/pptx-importer-0.3.1/index.mjs", import.meta.url);
const MAX_SOURCE = 8 * 1024 * 1024;
const MAX_RESULT = 512 * 1024;
const MAX_SLIDES = 64;
const MAX_ELEMENTS = 200;
const MAX_TEXT = 16_000;
const MAX_IMAGE_BYTES = 1024 * 1024;
const MAX_IMAGE_SOURCES = 32;
const MAX_IMAGE_URI_LENGTH = "data:image/jpeg;base64,".length + Math.ceil(MAX_IMAGE_BYTES / 3) * 4;
const token = /^[A-Za-z0-9_-]{1,128}$/;
const sha256 = bytes => createHash("sha256").update(bytes).digest("hex");
const pngHeader = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");
const pngEnd = Buffer.from("0000000049454e44ae426082", "hex");
const jpegFrames = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);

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
  const keys = Array.from(raw.matchAll(/"(schema|request_id|source_sha256|profile)"\s*:/g), match => match[1]);
  if (raw.includes("\\") || new Set(keys).size !== keys.length) throw new Refusal("invalid_request");
  const request = JSON.parse(raw);
  if (!request || Object.keys(request).length !== keys.length || request.schema !== REQUEST
    || (Object.hasOwn(request, "profile") && !profiles.has(request.profile))
    || typeof request.request_id !== "string" || !token.test(request.request_id)
    || typeof request.source_sha256 !== "string" || !/^[a-f0-9]{64}$/.test(request.source_sha256)) {
    throw new Refusal("invalid_request");
  }
  return request;
}

function localResources(resolveMedia) {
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
    if (resolveMedia && typeof value === "string" && value.startsWith("blob:nodedata:")) {
      const opened = await resolveMedia(value);
      // An unusable local object is a media loss. No general I/O is attempted.
      if (!opened) throw new Error("unsupported embedded media object");
      return new Response(opened.blob);
    }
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

function recognizedImage(bytes, mime) {
  const dimensions = (w, h) => number(w, 1, 4096) && number(h, 1, 4096);
  if (mime === "image/png") {
    return bytes.length >= 57 && bytes.subarray(0, 16).equals(pngHeader)
      && bytes.subarray(-12).equals(pngEnd) && dimensions(bytes.readUInt32BE(16), bytes.readUInt32BE(20));
  }
  if (bytes.length < 16 || bytes.readUInt16BE(0) !== 0xffd8 || bytes.readUInt16BE(bytes.length - 2) !== 0xffd9) return false;
  let offset = 2;
  while (offset + 3 < bytes.length) {
    if (bytes[offset++] !== 0xff) return false;
    while (bytes[offset] === 0xff) offset++;
    const marker = bytes[offset++];
    if (marker === 0xda || marker === 0xd9 || offset + 2 > bytes.length) return false;
    const length = bytes.readUInt16BE(offset);
    if (length < 2 || offset + length > bytes.length - 2) return false;
    if (jpegFrames.has(marker)) {
      return length >= 8 && length === 8 + 3 * bytes[offset + 7]
        && dimensions(bytes.readUInt16BE(offset + 5), bytes.readUInt16BE(offset + 3));
    }
    offset += length;
  }
  return false;
}

function imageCrop(clip) {
  if (!clip || clip.shape !== "rect" || !Array.isArray(clip.range) || clip.range.length !== 2
    || clip.range.some(pair => !Array.isArray(pair) || pair.length !== 2)) return null;
  const [[left, top], [right, bottom]] = clip.range;
  if (![left, top, right, bottom].every(value => number(value, 0, 100)) || left >= right || top >= bottom) return null;
  return { left, top, right, bottom };
}

function attachmentBudget() {
  const sources = new Map();
  let rawBytes = 0;
  return {
    group(images) {
      return Array.from(sources.values()).filter(entry => entry.media_type.startsWith("image/") === images);
    },
    admit(bytes, mime, digest = sha256(bytes)) {
      const existing = sources.get(digest);
      if (existing) return existing.media_type === mime ? digest : null;
      if (sources.size >= MAX_IMAGE_SOURCES || rawBytes + bytes.length > MAX_IMAGE_BYTES) return null;
      sources.set(digest, { sha256: digest, media_type: mime, content_base64: bytes.toString("base64") });
      rawBytes += bytes.length;
      return digest;
    },
  };
}

function imageBytes(src) {
  if (typeof src !== "string" || src.length > MAX_IMAGE_URI_LENGTH) return;
  const match = /^data:(image\/(?:png|jpeg));base64,([A-Za-z0-9+/]+={0,2})$/.exec(src);
  if (!match) return;
  const [, mime, content] = match;
  const bytes = Buffer.from(content, "base64");
  if (bytes.length <= MAX_IMAGE_BYTES && bytes.toString("base64") === content && recognizedImage(bytes, mime)) return { bytes, mime };
}

function admitImage(budget, element) {
  const { src, clip, flipH, flipV } = element;
  const crop = clip === undefined ? undefined : imageCrop(clip);
  const image = crop !== null && imageBytes(src);
  const digest = image && budget.admit(image.bytes, image.mime);
  if (digest) return { sha256: digest, flip_h: flipH === true, flip_v: flipV === true, ...(crop && { crop }) };
}

const embeddedTypes = new Map([[".mp4", "video/mp4"], [".mp3", "audio/mpeg"], [".wav", "audio/wav"],
  [".jpg", "image/jpeg"], [".jpeg", "image/jpeg"]]);
const mp4Brands = new Set(["isom", "iso2", "iso4", "iso5", "iso6", "mp41", "mp42", "avc1"]);
const mp4TrackPath = ["trak", "mdia", "hdlr"];

function mp4VideoTrack(bytes, start, end, depth = 0) {
  if (depth === mp4TrackPath.length) return start + 12 <= end && bytes.toString("ascii", start + 8, start + 12) === "vide";
  for (let offset = start; offset + 8 <= end;) {
    const size = bytes.readUInt32BE(offset);
    if (size < 8 || offset + size > end) return false;
    if (bytes.toString("ascii", offset + 4, offset + 8) === mp4TrackPath[depth]
      && mp4VideoTrack(bytes, offset + 8, offset + size, depth + 1)) return true;
    offset += size;
  }
  return false;
}

function recognizedMp4(bytes) {
  let offset = 0, movie = false, samples = false;
  while (offset < bytes.length) {
    if (offset + 8 > bytes.length) return false;
    const size = bytes.readUInt32BE(offset);
    const kind = bytes.toString("ascii", offset + 4, offset + 8);
    if (size < 8 || offset + size > bytes.length) return false;
    if (offset === 0) {
      if (kind !== "ftyp" || size < 16 || size > 1024 || size % 4 !== 0) return false;
      let branded = mp4Brands.has(bytes.toString("ascii", 8, 12));
      for (let at = 16; !branded && at + 4 <= size; at += 4) branded = mp4Brands.has(bytes.toString("ascii", at, at + 4));
      if (!branded) return false;
    }
    movie ||= kind === "moov" && mp4VideoTrack(bytes, offset + 8, offset + size);
    samples ||= kind === "mdat" && size > 8;
    offset += size;
  }
  return movie && samples;
}

function recognizedMp3(bytes) {
  let start = 0;
  if (bytes.length < 4) return false;
  if (bytes.toString("ascii", 0, 3) === "ID3") {
    if (bytes.length < 10 || ![2, 3, 4].includes(bytes[3]) || bytes[4] === 255
      || bytes.subarray(6, 10).some(byte => byte > 127)) return false;
    start = 10 + bytes.subarray(6, 10).reduce((length, value) => length * 128 + value, 0);
    if (bytes[3] === 4 && (bytes[5] & 0x10)) start += 10;
  }
  if (start + 4 > bytes.length) return false;
  const [sync, flags, rates] = bytes.subarray(start, start + 3);
  const version = (flags >> 3) & 3;
  const bitrate = rates >> 4;
  const rate = (rates >> 2) & 3;
  if (sync !== 255 || (flags & 0xe0) !== 0xe0 || version === 1 || (flags & 6) !== 2
    || bitrate === 0 || bitrate === 15 || rate === 3) return false;
  const mpeg1 = version === 3;
  const kbit = (mpeg1 ? [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320]
    : [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160])[bitrate];
  const frequency = [44100, 48000, 32000][rate] / (mpeg1 ? 1 : version === 2 ? 2 : 4);
  return start + Math.floor((mpeg1 ? 144000 : 72000) * kbit / frequency) + ((rates >> 1) & 1) <= bytes.length;
}

function recognizedWav(bytes) {
  if (bytes.length <= 44 || bytes.toString("ascii", 0, 4) !== "RIFF" || bytes.toString("ascii", 8, 16) !== "WAVEfmt "
    || bytes.toString("ascii", 36, 40) !== "data") return false;
  const rate = bytes.readUInt32LE(24);
  const size = bytes.readUInt32LE(40);
  return bytes.readUInt32LE(4) === bytes.length - 8 && bytes.readUInt32LE(16) === 16
    && bytes.readUInt16LE(20) === 1 && bytes.readUInt16LE(22) === 1 && number(rate, 8000, 48000)
    && bytes.readUInt32LE(28) === rate * 2 && bytes.readUInt16LE(32) === 2 && bytes.readUInt16LE(34) === 16
    && size === bytes.length - 44 && size % 2 === 0;
}

function embeddedMedia() {
  const originals = new Map(), urls = new Set();
  const identity = (mime, digest) => `${mime}:${digest}`;
  return {
    bind(media) {
      for (const [path, part] of media) {
        const mime = embeddedTypes.get(extname(path).toLowerCase());
        if (mime && /^ppt\/media\/[^/]+$/.test(path) && part.length > 0 && part.length <= MAX_IMAGE_BYTES) {
          originals.set(identity(mime, sha256(part)), Buffer.from(part.buffer, part.byteOffset, part.byteLength));
        }
      }
    },
    contains(bytes, mime, digest) {
      return originals.get(identity(mime, digest))?.equals(bytes) === true;
    },
    async resolve(uri) {
      if (typeof uri !== "string" || !/^blob:nodedata:[a-f0-9-]{36}$/.test(uri)) return;
      const blob = resolveObjectURL(uri);
      if (!blob || blob.size < 1 || blob.size > MAX_IMAGE_BYTES) return;
      urls.add(uri);
      const mime = { "audio/mp3": "audio/mpeg", "audio/x-wav": "audio/wav" }[blob.type] ?? blob.type;
      if (!["video/mp4", "audio/mpeg", "audio/wav"].includes(mime)) return;
      const bytes = Buffer.from(await blob.arrayBuffer());
      const digest = sha256(bytes);
      if (originals.get(identity(mime, digest))?.equals(bytes)) return { blob, bytes, mime, digest };
    },
    release() {
      for (const url of urls) URL.revokeObjectURL(url);
    },
  };
}

async function admitMedia(budget, localMedia, element) {
  const asset = await localMedia.resolve(element.src);
  if (!asset) return;
  const { mime, bytes, digest } = asset;
  const video = element.type === "video";
  const valid = video ? mime === "video/mp4" && recognizedMp4(bytes)
    : mime === "audio/mpeg" ? recognizedMp3(bytes) : mime === "audio/wav" && recognizedWav(bytes);
  if (!valid || !budget.admit(bytes, mime, digest)) return;
  let poster;
  if (video && element.poster) {
    const decoded = imageBytes(element.poster);
    if (decoded?.mime === "image/jpeg") {
      const posterDigest = sha256(decoded.bytes);
      if (localMedia.contains(decoded.bytes, decoded.mime, posterDigest)) poster = budget.admit(decoded.bytes, decoded.mime, posterDigest);
    }
  }
  return { placement: { sha256: digest, ...(poster && { poster_sha256: poster }) },
    omittedPoster: video && !!element.poster && !poster };
}

const presentationNs = "http://schemas.openxmlformats.org/presentationml/2006/main";
const drawingNs = "http://schemas.openxmlformats.org/drawingml/2006/main";
const chartNs = "http://schemas.openxmlformats.org/drawingml/2006/chart";
const officeRelsNs = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const packageRelsNs = "http://schemas.openxmlformats.org/package/2006/relationships";

function direct(node, ns, name) {
  return Array.from(node?.children ?? []).filter(child => child.namespaceURI === ns && child.localName === name);
}

function only(node, ns, name) {
  const matches = direct(node, ns, name);
  return matches.length === 1 ? matches[0] : undefined;
}

function chartXml(parser, raw, namespace, root) {
  if (typeof raw !== "string" || raw.length > 4 * 1024 * 1024 || /<!\s*(?:DOCTYPE|ENTITY)/i.test(raw)) return;
  const document = parser.parseFromString(raw, "application/xml");
  const element = document.documentElement;
  if (element?.namespaceURI === namespace && element.localName === root) return element;
}

function chartRelationship(rels, from, id, type, expectedPath) {
  const candidates = direct(rels, packageRelsNs, "Relationship").filter(relation => relation.getAttribute("Id") === id);
  if (candidates.length !== 1 || !id) return;
  const [relation] = candidates;
  const target = relation.getAttribute("Target");
  const mode = relation.getAttribute("TargetMode");
  if ((mode !== null && mode !== "Internal") || relation.getAttribute("Type") !== `${officeRelsNs}/${type}`
    || !target || !/^[A-Za-z0-9_./-]+$/.test(target)) return;
  const normalized = target.startsWith("/") ? posix.normalize(target).slice(1) : posix.join(posix.dirname(from), target);
  if (expectedPath.test(normalized)) return normalized;
}

function chartInteger(value) {
  return typeof value === "string" && /^-?\d{1,16}$/.test(value) && Number.isSafeInteger(Number(value)) ? Number(value) : NaN;
}

function chartText(node) {
  if (!node || node.children.length) return;
  const value = node.textContent;
  if (!value.includes("\0") && Array.from(value).length <= 240) return value;
}

function chartCache(node, converters, limit) {
  if (!node || node.children.length !== 1) return;
  let [cache] = node.children;
  if (cache.namespaceURI !== chartNs) return;
  if (cache.localName === "strRef" || cache.localName === "numRef") {
    cache = only(cache, chartNs, `${cache.localName.slice(0, 3)}Cache`);
  }
  if (!cache || !Object.hasOwn(converters, cache.localName)) return;
  const convert = converters[cache.localName];
  const count = chartInteger(only(cache, chartNs, "ptCount")?.getAttribute("val"));
  const points = direct(cache, chartNs, "pt");
  if (!number(count, 1, limit) || points.length !== count) return;
  const at = new Map();
  for (const point of points) {
    const index = chartInteger(point.getAttribute("idx"));
    const value = convert(only(point, chartNs, "v"));
    if (!number(index, 0, count - 1) || at.has(index) || value === undefined) return;
    at.set(index, value);
  }
  return Array.from({ length: count }, (_, index) => at.get(index));
}

function chartValue(node) {
  const raw = chartText(node)?.trim();
  if (!raw || raw.length > 64 || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(raw)) return;
  const value = Number(raw);
  if (number(value, -1e12, 1e12)) return value;
}

function chartData(parser, raw) {
  const root = chartXml(parser, raw, chartNs, "chartSpace");
  const plot = only(only(root, chartNs, "chart"), chartNs, "plotArea");
  const bars = only(plot, chartNs, "barChart");
  if (!bars || !Array.from(plot.children).every(node => node.namespaceURI === chartNs
    && ["layout", "barChart", "catAx", "valAx", "dateAx", "spPr", "dTable"].includes(node.localName))) return;
  const grouping = direct(bars, chartNs, "grouping");
  const direction = only(bars, chartNs, "barDir")?.getAttribute("val");
  if ((direction !== "col" && direction !== "bar") || grouping.length > 1
    || (grouping.length === 1 && !["clustered", "standard"].includes(grouping[0].getAttribute("val")))) return;
  const axes = [only(plot, chartNs, "catAx"), only(plot, chartNs, "dateAx"), only(plot, chartNs, "valAx")].filter(Boolean);
  const ids = axes.map(axis => only(axis, chartNs, "axId")?.getAttribute("val"));
  const plotIds = direct(bars, chartNs, "axId").map(axis => axis.getAttribute("val"));
  if (axes.length !== 2 || !only(plot, chartNs, "valAx") || direct(plot, chartNs, "valAx").length !== 1
    || direct(plot, chartNs, "catAx").length + direct(plot, chartNs, "dateAx").length !== 1
    || ids.some(id => !Number.isSafeInteger(chartInteger(id))) || new Set(ids).size !== 2
    || plotIds.length !== 2 || !ids.every(id => plotIds.includes(id))) return;
  const series = direct(bars, chartNs, "ser");
  if (!number(series.length, 1, 8)) return;
  const cacheText = { strCache: chartText, strLit: chartText, numCache: chartText, numLit: chartText };
  const cacheNumber = { numCache: chartValue, numLit: chartValue };
  const indexes = new Set();
  const ordered = new Map();
  let categories;
  for (const item of series) {
    const order = chartInteger(only(item, chartNs, "order")?.getAttribute("val"));
    const index = chartInteger(only(item, chartNs, "idx")?.getAttribute("val"));
    const tx = only(item, chartNs, "tx");
    const name = tx?.children.length === 1 && only(tx, chartNs, "v") ? chartText(only(tx, chartNs, "v"))
      : chartCache(tx, { strCache: chartText }, 1)?.[0];
    const labels = chartCache(only(item, chartNs, "cat"), cacheText, 50);
    const values = chartCache(only(item, chartNs, "val"), cacheNumber, 50);
    if (!number(order, 0, series.length - 1) || ordered.has(order) || !number(index, 0, 4294967295) || indexes.has(index)
      || name === undefined || !labels || !values || labels.length !== values.length
      || (categories && JSON.stringify(categories) !== JSON.stringify(labels))) return;
    indexes.add(index);
    ordered.set(order, { name, values });
    categories = labels;
  }
  return { chart_type: direction === "col" ? "column" : "bar", categories,
    series: Array.from({ length: series.length }, (_, index) => ordered.get(index)) };
}

function sourceCharts(files, parser, slides) {
  const relations = only(chartXml(parser, files.presentation, presentationNs, "presentation"), presentationNs, "sldIdLst");
  const ids = direct(relations, presentationNs, "sldId").map(node => node.getAttributeNS(officeRelsNs, "id"));
  const size = only(relations?.parentElement, presentationNs, "sldSz");
  const width = chartInteger(size?.getAttribute("cx"));
  const height = chartInteger(size?.getAttribute("cy"));
  if (ids.length !== slides.length || new Set(ids).size !== ids.length || !(width > 0 && height > 0)) return;
  const presentationRels = chartXml(parser, files.presentationRels, packageRelsNs, "Relationships");
  const paths = ids.map(id => chartRelationship(presentationRels, "ppt/presentation.xml", id,
    "slide", /^ppt\/slides\/slide\d+\.xml$/));
  if (paths.some(path => !path) || new Set(paths).size !== paths.length) return;
  return paths.map((path, index) => {
    const slide = chartXml(parser, files.slides.get(path), presentationNs, "sld");
    const tree = only(only(slide, presentationNs, "cSld"), presentationNs, "spTree");
    if (!tree) return;
    const { viewportSize, viewportRatio } = slides[index];
    const scale = viewportSize / width;
    const rels = chartXml(parser, files.slideRels.get(`${posix.dirname(path)}/_rels/${posix.basename(path)}.rels`),
      packageRelsNs, "Relationships");
    const records = [];
    for (const frame of tree.getElementsByTagNameNS(presentationNs, "graphicFrame")) {
      const data = only(only(frame, drawingNs, "graphic"), drawingNs, "graphicData");
      if (!data || !/\/chart(?:Ex)?$/i.test(data.getAttribute("uri") ?? "")) continue;
      const xfrm = only(frame, presentationNs, "xfrm");
      const off = only(xfrm, drawingNs, "off");
      const ext = only(xfrm, drawingNs, "ext");
      const rect = [off?.getAttribute("x"), off?.getAttribute("y"), ext?.getAttribute("cx"), ext?.getAttribute("cy")]
        .map(raw => chartInteger(raw) * scale);
      const rotate = chartInteger(xfrm?.getAttribute("rot") ?? "0") / 60_000;
      const relation = only(data, chartNs, "chart")?.getAttributeNS(officeRelsNs, "id");
      const target = chartRelationship(rels, path, relation, "chart", /^ppt\/charts\/chart\d+\.xml$/);
      const ordinary = frame.parentElement === tree && Math.abs(viewportRatio - height / width) < 0.001
        && ["flipH", "flipV"].every(key => [null, "0", "false"].includes(xfrm?.getAttribute(key)))
        && rect.every(Number.isFinite) && number(rotate, -3600, 3600);
      records.push({ rect, rotate, source: ordinary && target ? chartData(parser, files.charts.get(target)) : undefined });
      if (records.length > MAX_ELEMENTS) return;
    }
    return records;
  });
}

function donorChart(element, originals, used, rect) {
  const matches = originals.filter(record => record.rect.every((value, index) => Math.abs(value - rect[index]) <= 0.02));
  if (matches.length !== 1) return;
  const [original] = matches;
  const source = original.source;
  if (!source || used.has(original) || element.options?.stack || element.options?.percentStack
    || element.chartType !== (source.chart_type === "column" ? "bar" : "column")) return;
  const data = element.data;
  if (JSON.stringify(data?.labels) !== JSON.stringify(source.categories)
    || JSON.stringify(data?.legends) !== JSON.stringify(source.series.map(row => row.name))
    || JSON.stringify(data?.series) !== JSON.stringify(source.series.map(row => row.values))) return;
  used.add(original);
  return { ...source, rotate: original.rotate };
}

async function projection(slides, parser, importerWarnings, profile, chartFiles, localMedia) {
  if (!Array.isArray(slides) || !slides.length || slides.length > MAX_SLIDES) throw new Refusal("slide_limit_or_shape");
  const charts = profile === CHART_PROFILE || profile === MEDIA_PROFILE;
  const attachments = profile ? attachmentBudget() : null;
  const originals = charts && chartFiles ? sourceCharts(chartFiles, parser, slides) : undefined;
  const losses = new Map();
  const loss = (code, slide_order, kind) => losses.set(`${code}/${slide_order ?? ""}/${kind ?? ""}`, {
    code, ...(slide_order === undefined ? {} : { slide_order }), ...(kind === undefined ? {} : { kind }),
  });
  loss("formatting_and_notes_not_projected");
  if (charts && !originals && chartFiles?.charts.size) loss("unsupported_element", undefined, "chart");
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
  const result = [];
  for (const [index, slide] of slides.entries()) {
    const order = index + 1;
    const viewportWidth = slide?.viewportSize;
    const viewportHeight = viewportWidth * slide?.viewportRatio;
    if (!number(viewportWidth, 1, 10_000) || !number(viewportHeight, 1, 10_000)
      || !Array.isArray(slide.elements) || slide.elements.length > MAX_ELEMENTS) throw new Refusal("slide_limit_or_shape");
    const elements = [];
    const source = originals?.[index] ?? [];
    const used = new Set();
    for (let i = 0; i < slide.elements.length; i++) {
      const element = slide.elements[i];
      if (element?.type !== "text" && element?.type !== "table"
        && !(attachments && element?.type === "image") && !(charts && element?.type === "chart")
        && !(localMedia && (element?.type === "video" || element?.type === "audio"))) {
        const kind = typeof element?.type === "string" && /^[a-z0-9_-]{1,24}$/.test(element.type) ? element.type : "unknown";
        loss("unsupported_element", order, kind);
        continue;
      }
      const { type: kind, left: x, top: y, width, height, rotate = 0 } = element;
      const validGeometry = number(x, -10_000, 10_000) && number(y, -10_000, 10_000) && number(width, 0.01, 10_000)
        && number(height, 0.01, 10_000) && number(rotate, -3600, 3600);
      const elementProjection = { kind, id: `s${order}-e${i + 1}`, x, y, width, height, rotate };
      if (kind === "image") {
        const image = validGeometry ? admitImage(attachments, element) : null;
        if (image) elements.push({ ...elementProjection, ...image });
        else loss("unsupported_element", order, kind);
        continue;
      }
      if (kind === "video" || kind === "audio") {
        const media = validGeometry ? await admitMedia(attachments, localMedia, element) : undefined;
        if (media) elements.push({ ...elementProjection, ...media.placement });
        if (!media || media.omittedPoster) loss("unsupported_element", order, kind);
        continue;
      }
      if (kind === "chart") {
        const chart = validGeometry ? donorChart(element, source, used, [x, y, width, height]) : undefined;
        if (chart) elements.push({ ...elementProjection, ...chart });
        else loss("unsupported_element", order, kind);
        continue;
      }
      if (!validGeometry) throw new Refusal("element_geometry_limit_or_shape");
      elements.push(kind === "text" ? { ...elementProjection, text: plain(element.content, order) }
        : { ...elementProjection, rows: table(element.data, order) });
    }
    if (source.some(record => !used.has(record)) || (originals && !originals[index])) loss("unsupported_element", order, "chart");
    result.push({ order, viewport_width: viewportWidth, viewport_height: viewportHeight, elements });
  }
  return { slides: result, losses: [...losses.values()],
    ...(attachments && { profile, images: attachments.group(true) }), ...(localMedia && { media: attachments.group(false) }) };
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

  const localMedia = request.profile === MEDIA_PROFILE ? embeddedMedia() : undefined;
  const chartMode = request.profile === CHART_PROFILE || request.profile === MEDIA_PROFILE;
  const { denied, LocalXhr } = localResources(localMedia?.resolve);
  // Imported diagnostics may contain document text. Only the typed response goes
  // back to Core. The host never attaches output to a rendering document.
  for (const name of ["log", "info", "warn", "error", "debug"]) console[name] = () => {};
  let JSDOM, importer;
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
    try { importer = await import(IMPORTER); }
    catch { throw new Refusal("dependency_unavailable", "UNAVAILABLE"); }
    if (typeof importer.importPptx !== "function" || (chartMode && typeof importer.parseZip !== "function")) {
      throw new Refusal("dependency_unavailable", "UNAVAILABLE");
    }
    const warnings = [];
    const input = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    const chartFiles = chartMode ? await importer.parseZip(input, {
      maxEntries: 4096, maxEntryUncompressedBytes: 32 * 1024 * 1024, maxTotalUncompressedBytes: 64 * 1024 * 1024,
      maxMediaBytes: 32 * 1024 * 1024, maxCompressionRatio: 200, maxConcurrency: 2,
    }) : undefined;
    if (localMedia) localMedia.bind(chartFiles.media);
    const slides = await importer.importPptx(input, {
      onWarning: warning => { if (warnings.length < 256) warnings.push(warning); },
    });
    if (denied()) throw new Refusal("external_resource_blocked");
    return await projection(slides, new window.DOMParser(), warnings, request.profile, chartFiles, localMedia);
  } finally {
    localMedia?.release();
    window.close();
  }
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
  const { images, media, ...presentation } = await importFixed(path, request);
  response = frame(request, "CANDIDATE", presentation);
  if (Buffer.byteLength(JSON.stringify(response)) >= MAX_RESULT) throw new Refusal("result_limit");
  if (images !== undefined) response.images = images;
  if (media !== undefined) response.media = media;
} catch (error) {
  response = frame(request, error instanceof Refusal ? error.status : "REFUSED", {
    slides: [], losses: [{ code: error instanceof Refusal ? error.message : request ? "source_or_projection_unsupported" : "invalid_request" }],
  });
}
process.stdout.write(JSON.stringify(response) + "\n");
