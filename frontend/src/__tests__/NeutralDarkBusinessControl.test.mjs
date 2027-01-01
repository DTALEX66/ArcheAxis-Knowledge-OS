// @vitest-environment node
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const css = readFileSync(new URL("../styles/business-glass.css", import.meta.url), "utf8");
const authority = readFileSync(new URL("../styles/sideglass-authority.css", import.meta.url), "utf8");
const sidebar = readFileSync(new URL("../styles/knowledge-sidebar-migration.css", import.meta.url), "utf8");
const paletteSource = readFileSync(new URL("../design-system/appearance.ts", import.meta.url), "utf8");
const provider = readFileSync(new URL("../design-system/ThemeProvider.tsx", import.meta.url), "utf8");
const darkPalette = paletteSource.match(/black: *\{([^\n]+)\}/)?.[1] ?? "";
const palette = key => darkPalette.match(new RegExp(key + ': "(#[0-9a-f]{6})"','i'))?.[1];
const common = 'html[data-aaos-theme][data-aaos-surface-style=sideglass]:not([data-sideglass-solid=true])';
const dark = 'html[data-aaos-theme=black][data-aaos-surface-style=sideglass]:not([data-sideglass-solid=true])';
const neutral = 'html[data-aaos-theme=black][data-aaos-neutral-dark-business][data-aaos-surface-style=sideglass]:not([data-sideglass-solid=true])';

function declarations(source, selector) {
  const start = source.indexOf(selector + " {");
  if(start < 0) return {};
  return Object.fromEntries([...source.slice(start + selector.length + 2).split("}")[0]
    .matchAll(/(--[\w-]+):([^;]+);/g)].map(([,name,value])=>[name,value.trim()]));
}
// Evaluate exactly the supported sRGB color-mix expressions in these real
// CSS tokens, accounting for premultiplied alpha on transparent stops.
// This is a deterministic source/color contract, not a native CSS screenshot.
function splitTop(value) {
  let depth=0, start=0;const parts=[];
  for(let i=0;i<value.length;i++){
    if(value[i]==="(")depth++;if(value[i]===")")depth--;
    if(value[i]===","&&depth===0){parts.push(value.slice(start,i).trim());start=i+1;}
  }
  parts.push(value.slice(start).trim());return parts;
}
const rgb = hex => [1,3,5].map(i=>parseInt(hex.slice(i,i+2),16));
function resolveColor(expr,tokens) {
  const value=expr.trim();
  if(value==="transparent")return {rgb:[0,0,0],alpha:0};
  if(/^#[a-f\d]{6}$/i.test(value))return {rgb:rgb(value),alpha:1};
  const variable=value.match(/^var\((--[\w-]+)\)$/);
  if(variable) return resolveColor(tokens[variable[1]] ?? "",tokens);
  const call=value.match(/^color-mix\((.*)\)$/s);
  if(!call) throw Error("Unexpected color token "+value);
  const [space,a,b]=splitTop(call[1]);expect(space).toBe("in srgb");
  const weighted=part=>{const m=part.match(/^(.*?)\s+([\d.]+)%$/s);return {color:resolveColor(m?m[1]:part,tokens),weight:m?Number(m[2])/100:undefined};};
  const left=weighted(a),right=weighted(b);
  const l=left.weight??(right.weight===undefined?.5:1-right.weight);
  const r=right.weight??(1-l);
  expect(l+r).toBeCloseTo(1);
  const alpha=left.color.alpha*l+right.color.alpha*r;
  return {rgb:left.color.rgb.map((v,i)=>alpha?(v*left.color.alpha*l+right.color.rgb[i]*right.color.alpha*r)/alpha:0),alpha};
}
const baseTokens={
  "--commercial-panel":palette("panel"),"--aaos-primary":palette("accent"),"--aaos-text":palette("text"),
  "--sideglass-cool":declarations(authority,"html[data-aaos-theme=black]")["--sideglass-cool"],
};
const ordinary={...declarations(css,common),...declarations(css,dark)};
const defaultOnly=declarations(css,neutral);
function stops(rule){
  const expr=rule["--business-control-plane"];
  const match=expr.match(/^linear-gradient\((.*)\)$/s);expect(match).toBeTruthy();
  const [angle,...values]=splitTop(match[1]);expect(angle).toBe("131deg");
  return values.map(v=>resolveColor(v.replace(/\)\s+[\d.]+%$/,")"),baseTokens));
}
const spread=values=>Math.max(...values)-Math.min(...values);
const composite=(bottom,top)=>bottom.map((v,i)=>v*(1-top.alpha)+top.rgb[i]*top.alpha);
const luminance=color=>color.reduce((sum,v,i)=>sum+[.2126,.7152,.0722][i]*(v/255<=.04045?v/3294.6:((v/255+.055)/1.055)**2.4),0);
const contrast=(a,b)=>(Math.max(luminance(a),luminance(b))+.05)/(Math.min(luminance(a),luminance(b))+.05);

it("default dark ordinary business control stops remain neutral without weakening wallpaper opacity or text contrast",()=>{
  const colors=stops({...ordinary,...defaultOnly});
  expect(colors.map(stop=>Math.round(stop.alpha*100))).toEqual([66,34,51]);
  expect(spread(colors[1].rgb)).toBeLessThanOrEqual(3);
  expect(Math.max(...colors[1].rgb)).toBeLessThan(36);
  // The existing 82% dark body substrate remains the same; evaluate its
  // two extreme wallpaper inputs conservatively, independent of image pixels.
  expect(sidebar).toContain("background:color-mix(in srgb,var(--aaos-background) 82%,transparent)");
  for(const wallpaper of [[0,0,0],[255,255,255]])for(const stop of colors){
    const well=composite(wallpaper,{rgb:rgb(palette("canvas")),alpha:.82});
    const backdrop=composite(well,stop);
    for(const ink of [palette("text"),palette("muted")])expect(contrast(rgb(ink),backdrop)).toBeGreaterThanOrEqual(4.5);
  }
});

it("only the default dark sideglass marker replaces the ordinary blue glint; preserve alpha, shadow and accessibility media guards",()=>{
  expect(Object.keys(defaultOnly).sort()).toEqual(["--business-control-glint","--business-control-plane"]);
  const glint=defaultOnly["--business-control-glint"];
  const highlight=glint.match(/#([0-9a-f]{6})([0-9a-f]{2})/i);
  expect(spread(rgb("#"+highlight[1]))).toBe(0);
  expect(highlight[2]).toBe("24");
  expect(glint.slice(glint.indexOf(",")+1)).toBe(ordinary["--business-control-glint"].slice(ordinary["--business-control-glint"].indexOf(",")+1));
  const root=css.indexOf(neutral+" {");
  expect(css.slice(0,root).lastIndexOf("@media (prefers-reduced-transparency:no-preference) and (forced-colors:none)")).toBeGreaterThanOrEqual(0);
  expect(provider).toContain('theme === "black"');
  expect(provider).toContain('surfaceAppearance.style === "sideglass" && effectivePalette === undefined');
  expect(provider).toContain('surfaceAppearance.tones.black.strength === 0');
});

it("custom dark accent and original semantic controls retain their existing roles",()=>{
  expect(spread(stops(ordinary)[1].rgb)).toBeGreaterThan(10);
  expect(palette("accent")).toBe("#4c9bff");
  expect(ordinary["--business-control-glint"]).toContain("#b8d8fa24");
  // Ordinary material-family selector expressly excludes selected/primary
  // controls. The neutralizing rule changes tokens, not semantic styles.
  expect(css).toContain("[data-variant=primary],[data-variant=danger],[data-variant=ghost],[aria-pressed=true],[aria-selected=true]");
  expect(css).toContain("border-color:var(--aaos-primary)");
});
