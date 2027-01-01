import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CanonicalLibrarySpace, LibraryReaderNavigation } from "../spaces/CanonicalLibrarySpace";
import { coreCommand } from "../api/core";
import { OpticalProvider } from "../design-system/OpticalLayer";
import { LearningLibraryTabs } from "../spaces/LearningLibraryTabs";
import ts from "typescript";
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
  function expectOneRailMaterial(rail:HTMLElement, ownerClass:string){
    expect(rail).toHaveAttribute("data-glass-surface","sidebar");
    expect(rail).toHaveClass("aaos-secondary-rail",ownerClass);
    expect(rail.parentElement?.closest('[data-glass-surface="sidebar"]')).toBeNull();
    expect(rail.querySelectorAll(":scope > .optical-film")).toHaveLength(1);
    expect(rail.querySelectorAll(".aaos-nav-lens")).toHaveLength(1);
    expect(rail.querySelectorAll('[data-glass-surface="sidebar"]')).toHaveLength(0);
    expect(rail.querySelectorAll(".aaos-rail-subdrawer .optical-film")).toHaveLength(0);
  }
  it("keeps the reader's default shared rail and its drill-down on one material",()=>{
    const open=vi.fn();
    render(<OpticalProvider theme="white"><LibraryReaderNavigation purpose="reader" onLibraryView={open}/></OpticalProvider>);
    const rail=screen.getByRole("navigation",{name:"资料导航"});
    expectOneRailMaterial(rail,"tide-section-rail");
    fireEvent.click(within(rail).getByRole("button",{name:"阅读与校对"}));
    expect(within(rail).getByRole("button",{name:"阅读与编辑"})).toHaveAttribute("aria-current","page");
    expectOneRailMaterial(rail,"tide-section-rail");
  });
  it.each([["04","双链与图谱","21","画布与表达"],["21","画布与表达","04","双链与图谱"]])(
    "uses one shared contextual rail for P%s without a second learning rail", (page,current,target,other)=>{
    const open=vi.fn();
    render(<OpticalProvider theme="white">
      <LearningLibraryTabs page={page} active openPage={open} workspaceLabel="资料库"
        contextRail={<LibraryReaderNavigation purpose="library" className="aaos-learning-rail" toolPage={page} onLibraryView={open}/>}>
        <input aria-label="业务草稿" defaultValue="保持当前内容"/>
      </LearningLibraryTabs>
    </OpticalProvider>);
    const rail=screen.getByRole("navigation",{name:"资料导航"}), draft=screen.getByRole("textbox",{name:"业务草稿"});
    expect(screen.queryByRole("navigation",{name:"学习库导航"})).toBeNull();
    expect(screen.getAllByRole("navigation")).toHaveLength(1);
    expectOneRailMaterial(rail,"aaos-learning-rail");
    fireEvent.click(within(rail).getByRole("button",{name:"关系与来源"}));
    expect(within(rail).getByRole("button",{name:current})).toHaveAttribute("aria-current","page");
    expectOneRailMaterial(rail,"aaos-learning-rail");
    fireEvent.click(within(rail).getByRole("button",{name:other}));
    expect(open).toHaveBeenCalledWith(target);
    expect(screen.getByRole("textbox",{name:"业务草稿"})).toBe(draft);
    expect(draft).toHaveValue("保持当前内容");
  });
  it("keeps every migrated rail on the same shared component without a nested film", () => {
    for (const [file,count] of [["CanonicalLibrarySpace.tsx",2],["CanonicalTeachingSpace.tsx",1],["CanonicalControlledAiSpace.tsx",1],["StitchSettingsSpace.tsx",1],["CanonicalExchangeSpace.tsx",1]] as const) {
      const source=readFileSync(new URL("../spaces/"+file,import.meta.url),"utf8");
      expect(source).not.toContain("SecondaryRailFilm");
      // Count actual TSX component nodes, not an incidental serialization of
      // one prop. The library reader can use a contextual caller's rail class
      // but must still render the exact same SecondaryRail.
      const parsed=ts.createSourceFile(file,source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
      const rails:ts.JsxOpeningLikeElement[]=[];
      const visit=(node:ts.Node)=>{
        if((ts.isJsxOpeningElement(node)||ts.isJsxSelfClosingElement(node))&&
          ts.isIdentifier(node.tagName)&&node.tagName.text==="SecondaryRail")rails.push(node);
        ts.forEachChild(node,visit);
      };
      visit(parsed);
      expect(rails).toHaveLength(count);
      for(const rail of rails){
        const prop=rail.attributes.properties.find((field):field is ts.JsxAttribute=>
          ts.isJsxAttribute(field)&&ts.isIdentifier(field.name)&&field.name.text==="className");
        const value=prop?.initializer;
        const fixed=!!value&&ts.isStringLiteral(value)&&value.text==="tide-section-rail";
        const caller=!!value&&ts.isJsxExpression(value)&&!!value.expression&&ts.isBinaryExpression(value.expression)
          &&value.expression.operatorToken.kind===ts.SyntaxKind.QuestionQuestionToken
          &&ts.isIdentifier(value.expression.left)&&value.expression.left.text==="className"
          &&ts.isStringLiteral(value.expression.right)&&value.expression.right.text==="tide-section-rail";
        expect(fixed||(file==="CanonicalLibrarySpace.tsx"&&caller)).toBe(true);
      }
    }
  });
});
