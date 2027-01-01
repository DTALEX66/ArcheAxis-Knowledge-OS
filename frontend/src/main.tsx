import React from "react";
import ReactDOM from "react-dom/client";
import { App } from "./app/App";
import { applyTheme, readThemePreference } from "./design-system/theme";
import { applyPalette, readPalettes } from "./design-system/appearance";
import { ThemeProvider } from "./design-system/ThemeProvider";
import { applySurfaceAppearance, readSurfaceAppearance } from "./design-system/surfaceAppearance";
// 样式真源顺序：tokens（唯一令牌真源与 :root 兜底）→ themes（仅 black/white 取值）
// → primitives → ui-first → ui-polish → fusion-workspace（仅布局几何）。全部必须在首帧前导入。
import "./design-system/tokens.css";
import "./design-system/themes.css";
import "./design-system/primitives.css";
import "./spaces/ui-first.css";
import "./design-system/ui-polish.css";
import "./design-system/fusion-workspace.css";
import "./design-system/orbit.css";
import "./design-system/commercial.css";
import "./design-system/tide.css";
import "./design-system/glass.css";
import "./design-system/pearl-workspace.css";
import "./design-system/optical.css";
// The unified page shell settles the legacy page overrides and is loaded last.
import "./design-system/shell.css";
// Current owner-selected Sideglass composition; existing semantic tokens and controls remain.
import "./styles/sideglass-authority.css";
import "./styles/surface-appearance.css";
import "./styles/business-glass.css";
import "./styles/knowledge-sidebar-migration.css";

const initialTheme = readThemePreference();
applyTheme(initialTheme);
applyPalette(readPalettes()[initialTheme]);
applySurfaceAppearance(readSurfaceAppearance(),initialTheme);

// AXW-UI-801: App Shell entry. Recovery Shell (desktop/bootstrap) remains the
// boot layer until the shell takes over navigation to this bundle.
ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ThemeProvider><App /></ThemeProvider>
  </React.StrictMode>,
);
