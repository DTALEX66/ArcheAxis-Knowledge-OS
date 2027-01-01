/// <reference types="vitest" />
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve, relative, dirname } from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { checkBuiltinWallpaperAssets } from '../scripts/contracts/check_builtin_wallpaper_assets.mjs';
import { checkCapabilityPackageDetails } from "../scripts/contracts/check_capability_package_details.mjs";
import { verifyBuildEnvironment } from "../scripts/runtime/frontend_paths.mjs";

// AXW-UI-801: App Shell built with Vite; dev server binds loopback only.
// Tauri integration: build output goes to the project-owned build root.
// AXW-UI-804: Vitest (jsdom) runs component tests; setup file registers
// @testing-library/jest-dom matchers.
// Resolve this from the configuration module rather than process.cwd(). Tauri
// may invoke the frontend through a Windows Junction to shorten NSIS paths;
// a cwd-derived root would then make index.html appear outside the bundle.
const frontendRoot = fileURLToPath(new URL(".", import.meta.url));
const openMaicVendor = resolve(frontendRoot, "../services/learning-providers/openmaic/vendor");
const openMaicEditor = join(openMaicVendor, "editor-0.0.12");
const openMaicClassroom = join(openMaicVendor, "classroom-1.7.1");
const projectRunRoot = process.env.ARCHEAXIS_RUN_ROOT;
const viteCacheRoot = projectRunRoot
  ? join(projectRunRoot, "cache", "vite")
  : fileURLToPath(new URL("../.project-local/build/vite-cache", import.meta.url));

export default defineConfig(({ command }) => {
  // 只检查不生成：来源、版本或原字节漂移时禁止继续使用旧能力包详情。
  const root = resolve(frontendRoot, "..");
  checkCapabilityPackageDetails(root);
  if (command === "build") checkBuiltinWallpaperAssets(root);
  const frontendDist = process.env.ARCHEAXIS_FRONTEND_DIST;
  if (command === "build" && !frontendDist) throw new Error("Use npm run build: frontend output requires the project run router");
  if (command === "build") {
    verifyBuildEnvironment(resolve(frontendRoot, ".."));
    for (const source of [openMaicEditor, openMaicClassroom]) {
      const { originals } = JSON.parse(readFileSync(join(source, "ORIGINALS.json"), "utf8")) as { originals: Record<string, { sha256: string }> };
      for (const [path, { sha256 }] of Object.entries(originals)) {
        if (createHash("sha256").update(readFileSync(join(source, path))).digest("hex") !== sha256) {
          throw new Error(`OpenMAIC vendor source changed: ${path}`);
        }
      }
    }
  }
  return {
  root: frontendRoot,
  cacheDir: viteCacheRoot,
  resolve: {
    alias: {
      "@openmaic/editor/core": join(openMaicEditor, "src/core.ts"),
      "@openmaic/renderer/geometry": join(openMaicEditor, "src/renderer-geometry.ts"),
      "@openmaic/dsl": join(openMaicVendor, "scene-content-0.3.28-original/dsl/src/index.ts"),
      "@openmaic/geometry": join(openMaicVendor, "scene-content-0.3.28-original/geometry/src/index.ts"),
      "entities": join(openMaicVendor, "npm/entities-6.0.1/dist/esm/index.js"),
      "svg-pathdata": join(openMaicVendor, "npm/svg-pathdata-8.0.0/dist/index.js"),
      "tinycolor2": join(openMaicVendor, "npm/tinycolor2-1.6.0/esm/tinycolor.js"),
    },
  },
  plugins: [react(), { name: "canonical-frontend-output", apply: "build", configResolved(config) {
    if (resolve(config.build.outDir) !== resolve(frontendDist!)) throw new Error("Vite output override rejected by the project run router");
  }, writeBundle(_options, bundle) {
    // Keep the evidence outside frontendDist so the host never embeds source paths.
    if (process.env.AAOS_RECORD_FRONTEND_INPUTS !== "1") return;
    const paths = (id: string) => relative(frontendRoot, id).replaceAll("\\", "/");
    const chunks = Object.values(bundle).filter(item => item.type === "chunk");
    const modules = [...this.getModuleIds()].filter(id => !id.includes("\0") && !id.includes("?") &&
      (paths(id).startsWith("src/") || paths(id) === "index.html")).sort().map(id => ({
        path: "frontend/" + paths(id),
        sha256: createHash("sha256").update(readFileSync(id)).digest("hex"),
        importers: this.getModuleInfo(id)?.importers.map(paths),
        chunks: chunks.filter(chunk => Object.hasOwn(chunk.modules, id)).map(chunk => chunk.fileName),
    }));
    writeFileSync(join(dirname(frontendDist!), "frontend-inputs.json"), JSON.stringify(modules, null, 2));
  } }, { name: "frontend-license-notices", apply: "build", generateBundle() {
    const notices = {
      "KaTeX-LICENSE.txt": "katex/LICENSE",
      "ECharts-LICENSE.txt": "echarts/LICENSE",
      "ECharts-NOTICE.txt": "echarts/NOTICE",
      "ECharts-d3-LICENSE.txt": "echarts/licenses/LICENSE-d3",
      "ZRender-LICENSE.txt": "zrender/LICENSE",
      "ECharts-tslib-LICENSE.txt": "echarts/node_modules/tslib/LICENSE.txt",
      "ECharts-tslib-CopyrightNotice.txt": "echarts/node_modules/tslib/CopyrightNotice.txt",
    };
    for (const [fileName, path] of Object.entries(notices)) {
      this.emitFile({ type: "asset", fileName, source: readFileSync(join(frontendRoot, "node_modules", path)) });
    }
    // KaTeX source is MIT; its bundled math fonts retain their separate OFL notices.
    this.emitFile({ type: "asset", fileName: "KaTeX-FONT-OFL.txt",
      source: readFileSync(join(frontendRoot, "src/design-system/vendor/katex/KaTeX-FONT-OFL.txt")) });
    const editorNotices = {
      "OpenMAIC-Quiz-LICENSE.txt": "../upstream/OpenMAIC-1.3.0/LICENSE",
      "OpenMAIC-Classroom-LICENSE.txt": "classroom-1.7.1/LICENSE",
      "OpenMAIC-Editor-LICENSE.txt": "editor-0.0.12/LICENSE",
      "OpenMAIC-Editor-SOURCES.json": "editor-0.0.12/ORIGINALS.json",
      "OpenMAIC-Editor-Entities-LICENSE.txt": "npm/entities-6.0.1/LICENSE",
      "OpenMAIC-Editor-SvgPathData-LICENSE.txt": "npm/svg-pathdata-8.0.0/LICENSE",
      "OpenMAIC-Editor-TinyColor-LICENSE.txt": "npm/tinycolor2-1.6.0/LICENSE",
    };
    for (const [fileName, path] of Object.entries(editorNotices)) {
      this.emitFile({ type: "asset", fileName, source: readFileSync(join(openMaicVendor, path)) });
    }
  } }],
  server: {
    host: "127.0.0.1",
    port: 5173,
    strictPort: true,
    // Development-only loopback bridge for browser-based integration checks.
    // Tauri/Green uses its desktop runtime client instead of this proxy.
    proxy: {
      "/api": {
        target: "http://127.0.0.1:8000",
        changeOrigin: true,
      },
      "/workspace/api": {
        target: "http://127.0.0.1:8000",
        changeOrigin: true,
        // The browser origin remains the Vite loopback port.  The Core
        // correctly rejects cross-origin workspace writes, so make the
        // development-only bridge present the target's loopback origin.
        // Tauri/Green does not use this proxy or this header rewrite.
        configure(proxy) {
          proxy.on("proxyReq", (proxyReq) => {
            proxyReq.setHeader("origin", "http://127.0.0.1:8000");
          });
        },
      },
    },
  },
  build: {
    outDir: frontendDist ?? fileURLToPath(new URL("../.project-local/build/unrouted-frontend-dist", import.meta.url)),
    // The canonical output is outside the frontend source root; clear only
    // that project-owned generated directory before each production build.
    emptyOutDir: true,
    sourcemap: false,
    // Relative asset URLs so the bundle also works when served from
    // file:// (green distribution bootstrap/ directory beside the exe).
    base: "./",
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
  },
  };
});
