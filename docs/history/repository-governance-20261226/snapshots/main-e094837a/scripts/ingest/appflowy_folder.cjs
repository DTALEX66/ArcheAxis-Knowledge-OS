// Read a historical Folder update or apply one supported view edit through offline Yjs.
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
  const [, , , action, viewId, name] = process.argv;
  const structure = data.get("folder");
  if (action === "rename") {
    const views = structure instanceof Y.Map ? structure.get("views") : null;
    const view = views instanceof Y.Map ? views.get(viewId) : null;
    if (!(view instanceof Y.Map) || view.get("id") !== viewId || typeof view.get("name") !== "string"
        || typeof name !== "string" || !name.trim() || Buffer.byteLength(name, "utf8") > 512) {
      throw new Error("Select a named view in the original AppFlowy Folder");
    }
    view.set("name", name);
    process.stdout.write(Buffer.from(Y.encodeStateAsUpdate(doc)));
  } else if (action === "restore") {
    const trash = structure instanceof Y.Map ? structure.get("trash") : null;
    const views = structure instanceof Y.Map ? structure.get("views") : null;
    const view = views instanceof Y.Map ? views.get(viewId) : null;
    if (!(trash instanceof Y.Array) || !(view instanceof Y.Map) || view.get("id") !== viewId || name !== undefined) {
      throw new Error("Select an existing view in the original AppFlowy Folder trash");
    }
    const matches = trash.toArray().flatMap((row, index) => row?.id === viewId ? [index] : []);
    if (matches.length !== 1) {
      throw new Error("The original AppFlowy Folder must contain exactly one matching trash entry");
    }
    trash.delete(matches[0], 1);
    process.stdout.write(Buffer.from(Y.encodeStateAsUpdate(doc)));
  } else if (action !== undefined) {
    throw new Error("Unknown AppFlowy Folder operation");
  } else {
    writeFolder(data.toJSON().folder);
  }
} catch (error) {
  process.stderr.write(String(error.message) + "\n");
  process.exitCode = 1;
}

function writeFolder(folder) {
  if (!folder || !Array.isArray(folder.workspaces) || !Array.isArray(folder.trash)) {
    throw new Error("AppFlowy legacy Folder update has an invalid workspace or trash structure");
  }
  const json = JSON.stringify(folder, (_key, value) =>
    typeof value === "bigint" ? { nativeInteger: value.toString() } : value);
  if (Buffer.byteLength(json, "utf8") > 2 * 1024 * 1024) {
    throw new Error("AppFlowy legacy Folder output exceeds its budget");
  }
  process.stdout.write(json + "\n");
}
