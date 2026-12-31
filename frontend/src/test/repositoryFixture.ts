import { readFileSync } from "node:fs";
import { URL as NodeURL } from "node:url";

// Only unit tests read these checked-in bytes. No extra Vite filesystem roots.
const fixtures = {
  openMaicInteractive: "../../../services/learning-providers/openmaic/upstream/OpenMAIC-1.3.0/e2e/fixtures/interactive-state.ts",
  obsidianCanvas: "../../../crates/archeaxis-archive/tests/fixtures/obsidian-vault/vault.canvas",
  pageMapping: "../../../docs/history/ui-design-increment-20261009/PAGE-ENTRY-MAPPING.csv",
} as const;

export function readRepositoryFixture(name: keyof typeof fixtures) {
  return readFileSync(new NodeURL(fixtures[name], import.meta.url), "utf8");
}
