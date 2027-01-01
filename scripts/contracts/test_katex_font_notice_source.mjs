import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {join} from "node:path";
import {createHash} from "node:crypto";

function verify(vite, license, evidence) {
  const start=vite.indexOf("    const notices = {");
  const stop=vite.indexOf("    const editorNotices = {",start);
  assert.ok(start>=0 && stop>start);
  const emit = new Function("readFileSync","join","frontendRoot",vite.slice(start,stop));
  const expected = join("frontend","src/design-system/vendor/katex/KaTeX-FONT-OFL.txt");
  const mit = join("frontend","node_modules","katex/LICENSE");
  const files = [];
  emit.call({emitFile:f=>files.push(f)},p=>p===expected?license:Buffer.from(p),join,"frontend");
  const old=files.find(f=>f.fileName==="KaTeX-LICENSE.txt");
  const ofl=files.find(f=>f.fileName==="KaTeX-FONT-OFL.txt");
  assert.deepEqual(old.source,Buffer.from(mit));
  assert.deepEqual(ofl.source,license);
  assert.equal(files.filter(f=>f.fileName==="KaTeX-FONT-OFL.txt").length,1);
  assert.throws(()=>emit.call({emitFile:()=>{}},p=>{if(p===expected)throw Error("missing OFL");return Buffer.from(p)},join,"frontend"),/missing OFL/);
  const text=license.toString("utf8");
  assert.equal(createHash("sha256").update(license).digest("hex"),"9a2f2bc4166c3600cf9ea402d60544105703c0d51312ce24c6d745f99067402e");
  assert.ok(text.includes("SIL OPEN FONT LICENSE Version 1.1 - 26 February 2007"));
  assert.ok(text.includes("OTHER DEALINGS IN THE FONT SOFTWARE."));
  assert.ok(!text.includes("<Copyright Holder>") && !text.includes("<Reserved Font Name>"));
  assert.ok(text.includes("Design Science, Inc.") && text.includes("Khan Academy"));
  assert.equal(evidence.files.length,60);
  assert.equal(new Set(evidence.files.map(f=>f.name)).size,60);
  assert.ok(evidence.files.every(f=>/^[a-f0-9]{64}$/.test(f.sha256)&&f.bytes>0));
  assert.equal(evidence.files.filter(f=>f.metadata_status==="OFL_1_1_VERIFIED").length,40);
  assert.equal(evidence.files.filter(f=>f.metadata_status==="NOT_DECODED_BROTLI_EXTENSION_ABSENT").length,20);
  for(const rfn of evidence.package.metadata.reserved_names)assert.ok(text.includes(rfn));
  assert.equal(evidence.package.actual_emitted_formats,"NOT_RUN");
  console.log("PASS: exact notice source emission, MIT preservation, missing-file failure, full OFL identity, RFNs, 60 font identities and honest scope (source block only, Vite build NOT_RUN)");
}

const root=process.argv[2]??process.cwd();
verify(readFileSync(join(root,"frontend/vite.config.ts"),"utf8"),readFileSync(join(root,"frontend/src/design-system/vendor/katex/KaTeX-FONT-OFL.txt")),JSON.parse(readFileSync(join(root,"docs/current/AAOS-KATEX-FONT-EVIDENCE.json"),"utf8")));
