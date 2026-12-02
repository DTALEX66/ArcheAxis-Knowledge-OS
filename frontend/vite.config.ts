/// <reference types="vitest" />
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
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
const projectRunRoot = process.env.ARCHEAXIS_RUN_ROOT;
const viteCacheRoot = projectRunRoot
  ? join(projectRunRoot, "cache", "vite")
  : fileURLToPath(new URL("../.project-local/build/vite-cache", import.meta.url));

export default defineConfig(({ command }) => {
  // 只检查不生成：来源、版本或原字节漂移时禁止继续使用旧能力包详情。
  const root = resolve(frontendRoot, "..");
  checkCapabilityPackageDetails(root);
  const frontendDist = process.env.ARCHEAXIS_FRONTEND_DIST;
  if (command === "build" && !frontendDist) throw new Error("Use npm run build: frontend output requires the project run router");
  if (command === "build") verifyBuildEnvironment(resolve(frontendRoot, ".."));
  return {
  root: frontendRoot,
  cacheDir: viteCacheRoot,
  plugins: [react(), { name: "canonical-frontend-output", apply: "build", configResolved(config) {
    if (resolve(config.build.outDir) !== resolve(frontendDist!)) throw new Error("Vite output override rejected by the project run router");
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
