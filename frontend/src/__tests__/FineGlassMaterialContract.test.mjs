// @vitest-environment node
import {readFileSync} from "node:fs";
import {describe,expect,it} from "vitest";

const file=(name)=>readFileSync(new URL(name,import.meta.url),"utf8");
const material=file("../styles/business-glass.css");
const shell=file("../styles/sideglass-authority.css");
const appearance=file("../styles/surface-appearance.css");
const reader=file("../spaces/tide-reader.css");
const optical=file("../design-system/OpticalLayer.tsx");

describe("fine glass material authority",()=>{
 it("shares a sub-pixel decorative boundary and one directional glint across the actual frame roles",()=>{
  const fine=material.match(/--sideglass-fine-rim-width:\s*([\d.]+)px/);
  expect(fine).not.toBeNull();
  expect(Number(fine[1])).toBeGreaterThan(0);
  expect(Number(fine[1])).toBeLessThanOrEqual(1);
  const glints=[...material.matchAll(/--sideglass-rim-light:linear-gradient\([^;]+\);/g)];
  expect(glints).toHaveLength(2);
  for(const [,g] of glints.map(entry=>[entry.index,entry[0]])){
   for(const a of g.matchAll(/#[a-f0-9]{6}([a-f0-9]{2})\b/gi))expect(parseInt(a[1],16)/255).toBeLessThanOrEqual(.70);
  }
  expect(material).toContain("--business-edge-shine:var(--sideglass-rim-light)");
  expect(material).toContain("--business-glass-shadow:var(--sideglass-directional-shadow)");
  expect(material).not.toContain("--business-edge-groove:");
  expect(material).not.toContain("padding:1.9px");
  expect(shell).toContain("padding:var(--sideglass-fine-rim-width,1.3px)");
  expect(material).toContain("padding:var(--sideglass-fine-rim-width)");
  expect(material).toContain("opacity:var(--sideglass-pane-film-opacity)");
  expect(material).toContain("opacity:var(--sideglass-film-opacity)");
 });
 it("removes stacked decorative selection edges without touching real focus or reducing material film opacity",()=>{
  expect(material).toContain("--sideglass-film-opacity:.62;");
  expect(material).toContain("--sideglass-pane-film-opacity:.52;");
  expect(material).toContain(".aaos-nav-lens[aria-hidden=true]:is([data-optic],[data-live-backdrop])");
  expect(material).toContain("outline:none;box-shadow:var(--sideglass-selection-shadow)");
  expect(material).toContain(".home-search-bar:not(:focus-within)");
  expect(material).toContain(".appearance-sample :is(.appearance-sample-sidebar,.appearance-sample-header,.appearance-sample-search)");
  expect(material).toContain(":is(.aaos-gc-selected-lens,.aaos-gc-thumb)[data-sideglass-rim]::after {display:none}");
 });
 it("keeps fine tokens guarded from flat, explicit solid, forced colors and reduced transparency",()=>{
  const open=material.indexOf("@media (prefers-reduced-transparency:no-preference) and (forced-colors:none)");
  const scope=material.indexOf('html[data-aaos-theme][data-aaos-surface-style=sideglass]:not([data-sideglass-solid=true])',open);
  const token=material.indexOf("--sideglass-fine-rim-width:");
  expect(open).toBeGreaterThanOrEqual(0);
  expect(scope).toBeGreaterThan(open);
  expect(token).toBeGreaterThan(scope);
  expect(appearance).toContain('html[data-aaos-theme][data-aaos-surface-style=classic-flat]');
  expect(appearance).toContain(".optical-film {visibility:hidden}");
  expect(shell).toContain("(prefers-reduced-transparency:reduce),(forced-colors:active)");
  expect(shell).toContain("backdrop-filter:none!important");
  expect(material).toContain("data-aaos-edge-clear=true");
 });
 it("uses the same bounded profile on both actual wallpaper renderer and live settings miniature",()=>{
  expect(optical.match(/rasterizeSideglassRim(?:Tiles)?\(pixels,\{profile:MATERIAL_RIM_PROFILE,x:/g)).toHaveLength(2);
  expect(optical).toContain("(!edgeOnly&&w*h>1300000)");
  expect(optical).toContain("rasterizeSideglassRimTiles(pixels");
  expect(optical).toContain("surface.dataset.opticalRimTile");
  expect(optical).toContain("if(scene.surfaceStyle==='classic-flat')");
  expect(optical).toContain("if(solid.matches||f.solidControls)return fallback(true)");
 });
 it("uses the shared physical peer inset for P03 rather than another zero-padding cascade",()=>{
  expect(material).toContain("padding:var(--business-frame-padding,0px);overflow:clip;scrollbar-gutter:auto;");
  expect(material).toContain("--business-frame-padding:clamp(12px,1.25vw,20px);");
  expect(material).toContain("--business-scroll-padding:0 4px 8px 0;");
  expect(material).not.toContain("--business-scroll-padding:0px;flex-wrap:nowrap;");
  expect(reader).not.toContain("--reader-pane-inset:");
  expect(reader).not.toContain("--business-scroll-padding:0px;");
  expect(reader).toContain("reader-business-context");
 });
 it("reserves both sticky edges only during P03 document conflict recovery",()=>{
  const selector='&[data-business-scroll-owner="reader-body"]:has(.document-editor > section + .document-save-status[role=alert])';
  const rule=material.split(selector)[1]?.split("}")[0];
  expect(rule).toContain("scroll-padding-block:64px calc(3lh + 24px);");
 });
 it("keeps the managed rail out of the reading column for both split and stand-alone originals",()=>{
  const rule=reader.match(/\.stitch-reader-page\[data-stitch-library\]\[data-sideglass-dock-frame\][^{]+\{[^}]+\}/)?.[0];
  expect(rule).toContain('[data-reader-layout="split"]');
  expect(rule).toContain('[data-reader-original]:has(> .p03-original-stage > .stitch-reader-source-tools > pre)');
  expect(rule).toContain('align-items:stretch');
  expect(rule).toMatch(/& > \[data-sideglass-managed-rail\]\s*\{\s*position:absolute/);
 });
 it("uses an actual shared optical reference pane and fills the live short-document editor",()=>{
  expect(shell).toContain("background:var(--business-plane,var(--sideglass-plane));");
  expect(shell).toContain("backdrop-filter:var(--workbench-filter);");
  expect(material).toContain(".document-editor-input");
  expect(material).toContain("grid-template-rows:minmax(min-content,1fr);align-content:stretch");
  expect(material).toContain("min-block-size:max(12rem,32dvh)");
  expect(material).toContain(".fusion-reference[data-workspace-reference-layout]:not([data-pinned-reference-host])");
 });
 it("retains the user-controlled translucent fill and reading-paper exclusions",()=>{
  for(const token of ["pane-a,79%","pane-b,53%","pane-c,53%","pane-d,69%"])expect(material).toContain(token);
  expect(material).toContain("var(--business-plane)");
  expect(material).toContain("color-mix(in srgb,var(--commercial-panel) 83%,transparent)");
  expect(material).toContain(".stitch-reader-spread *");
  expect(material).toContain(".research-original-view *");
  expect(material).toContain(".relation-graph *");
  expect(material).toContain("[aria-invalid=true]");
 });
});
