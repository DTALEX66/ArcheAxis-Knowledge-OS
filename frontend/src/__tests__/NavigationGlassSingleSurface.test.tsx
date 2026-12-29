import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CanonicalLibrarySpace } from "../spaces/CanonicalLibrarySpace";
import { coreCommand } from "../api/core";
import { OpticalProvider } from "../design-system/OpticalLayer";
import { readFileSync } from "node:fs";
vi.mock("../api/core", () => ({ coreCommand: vi.fn() }));
vi.mock("../templates/TemplateWorkspace", () => ({ TemplateLauncher: () => null }));
vi.mock("../components/FolderIngest", () => ({ FolderIngest: () => null }));

describe("one shared secondary optical surface", () => {
  it("mounts one sidebar material and one selection lens for the actual library rail", async () => {
    vi.mocked(coreCommand).mockImplementation(async operation => operation==="sources_list" ? {sources:[]} as never : {documents:[],next_cursor:null,snapshot_count:0} as never);
    render(<OpticalProvider theme="white"><CanonicalLibrarySpace purpose="library"/></OpticalProvider>);
    const rail=screen.getByRole("navigation",{name:"内容与视图"});
    expect(rail).toHaveAttribute("data-glass-surface","sidebar");
    expect(rail).toHaveClass("tide-section-rail","aaos-secondary-rail");
    expect(rail.parentElement?.closest('[data-glass-surface="sidebar"]')).toBeNull();
    expect(rail.querySelectorAll(':scope > .optical-film')).toHaveLength(1);
    expect(rail.querySelectorAll('.aaos-nav-lens')).toHaveLength(1);
    expect(rail.querySelectorAll('[data-glass-surface="sidebar"]')).toHaveLength(0);
    const parent=within(rail).getByRole("button",{name:"资料与知识"});
    expect(parent).toHaveAttribute("aria-current","location");
    fireEvent.click(parent);
    expect(within(rail).getByRole("button",{name:"全部内容"})).toHaveAttribute("aria-pressed","true");
    expect(rail.querySelectorAll(":scope > .optical-film")).toHaveLength(1);
    expect(rail.querySelectorAll(".aaos-rail-subdrawer .optical-film")).toHaveLength(0);
    expect(rail.querySelectorAll(".aaos-nav-lens")).toHaveLength(1);
    expect(rail.querySelectorAll('[data-glass-surface="sidebar"]')).toHaveLength(0);
  });
  it("keeps every migrated rail on the same shared component without a nested film", () => {
    for (const [file,count] of [["CanonicalLibrarySpace.tsx",2],["CanonicalTeachingSpace.tsx",1],["CanonicalControlledAiSpace.tsx",1],["StitchSettingsSpace.tsx",1],["CanonicalExchangeSpace.tsx",1]] as const) {
      const source=readFileSync(new URL("../spaces/"+file,import.meta.url),"utf8");
      expect(source).not.toContain("SecondaryRailFilm");
      expect(source.match(/<SecondaryRail className="tide-section-rail"/g)).toHaveLength(count);
    }
  });
});
