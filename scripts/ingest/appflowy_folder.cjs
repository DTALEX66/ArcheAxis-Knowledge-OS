// Read exactly one verified historical Folder update using the offline Yjs v1 API.
const fs = require("node:fs");
const path = require("node:path");

try {
  const moduleDirectory = path.resolve(process.argv[2]);
  const metadata = JSON.parse(fs.readFileSync(path.join(moduleDirectory, "package.json"), "utf8"));
  if (metadata.name !== "yjs" || metadata.version !== "13.6.28") {
    throw new Error("Select a locally installed yjs 13.6.28 package directory");
  }
  const Y = require(moduleDirectory);
  const update = fs.readFileSync(0);
  const doc = new Y.Doc();
  Y.applyUpdate(doc, update);
  if (doc.share.size !== 1 || !doc.share.has("data")) {
    throw new Error("AppFlowy legacy Folder update has an unexpected root");
  }
  const data = doc.getMap("data");
  if (data.size !== 1 || !data.has("folder")) {
    throw new Error("AppFlowy legacy Folder update has an unexpected data profile");
  }
  const folder = data.toJSON().folder;
  if (!folder || !Array.isArray(folder.workspaces) || !Array.isArray(folder.trash)) {
    throw new Error("AppFlowy legacy Folder update has an invalid workspace or trash structure");
  }
  const json = JSON.stringify(folder, (_key, value) =>
    typeof value === "bigint" ? { nativeInteger: value.toString() } : value);
  if (Buffer.byteLength(json, "utf8") > 2 * 1024 * 1024) {
    throw new Error("AppFlowy legacy Folder output exceeds its budget");
  }
  process.stdout.write(json + "\n");
} catch (error) {
  process.stderr.write(String(error.message) + "\n");
  process.exitCode = 1;
}
