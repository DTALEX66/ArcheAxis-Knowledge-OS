import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

// The static design gate runs the real Python checker so `npm test` and CI
// share one source of truth for the design system.
const repo = resolve(__dirname, "../../..");
const gate = resolve(repo, "scripts/ci/check_design_system.py");
const candidates = [
  ...(process.env.ARCHEAXIS_PYTHON ? [process.env.ARCHEAXIS_PYTHON] : []),
  resolve(repo, ".venv/Scripts/python.exe"),
  resolve(repo, ".venv/bin/python"),
  "python",
];

function runGate(): { design_system: string; errors: string[] } {
  if (!existsSync(gate)) throw new Error(`missing gate script: ${gate}`);
  const python = candidates.find((p) => p === "python" || existsSync(p))!;
  const stdout = execFileSync(python, [gate], { cwd: repo, encoding: "utf8" });
  return JSON.parse(stdout);
}

describe("design system static gate", () => {
  const result = runGate();

  it("keeps one token source, two themes and a neutral palette", () => {
    expect(result.design_system).toBe("PASS");
  });

  it("reports no design-system violations", () => {
    expect(result.errors).toEqual([]);
  });
});
