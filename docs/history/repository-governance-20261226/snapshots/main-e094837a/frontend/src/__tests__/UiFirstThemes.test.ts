import { describe, expect, it } from "vitest";
import { AAOS_THEMES, readThemePreference } from "../design-system/theme";

describe("UI-first theme selection", () => {
  it("defaults to black and carries the light/dark choice forward from saved profiles", () => {
    expect(readThemePreference({ getItem: () => null })).toBe("black");
    for (const id of ["black", "white"]) {
      expect(AAOS_THEMES.some(theme => theme.id === id)).toBe(true);
      expect(readThemePreference({ getItem: () => id })).toBe(id);
    }
    expect(readThemePreference({ getItem: () => "blueprint-light" })).toBe("white");
    expect(readThemePreference({ getItem: () => "blueprint" })).toBe("black");
    expect(readThemePreference({ getItem: () => "cosmic" })).toBe("black");
    expect(readThemePreference({ getItem: () => { throw new Error("unavailable"); } })).toBe("black");
  });
});
