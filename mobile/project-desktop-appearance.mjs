// Generated mobile projection of the current desktop appearance authority.
// Run from the checkout with the existing locked frontend esbuild. No runtime
// dependency, React shell, external network or new portable module route.
import {readFileSync,writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {createRequire} from 'node:module'
import {fileURLToPath} from 'node:url'
import {join,dirname,basename} from 'node:path'
const here=dirname(fileURLToPath(import.meta.url))
const design=join(here,'../frontend/src/design-system'), styles=join(here,'../frontend/src/styles'),components=join(here,'../frontend/src/components')
const require=createRequire(join(here,'../frontend/package.json'))
const {build}=require('esbuild')
const sha=b=>createHash('sha256').update(b).digest('hex')
const read=(p)=>readFileSync(p,'utf8')
const files=['appearance.ts','material.ts','surfaceAppearance.ts','advancedAppearance.ts','wallReadability.ts','materialReadability.ts','theme.ts','themes.css','OpticalLayer.tsx'].map(k=>join(design,k)).concat(['sideglass-authority.css','business-glass.css'].map(k=>join(styles,k)),['AppearanceEditor.tsx','MaterialControls.tsx'].map(k=>join(components,k)))
const sourceId=files.map(p=>basename(p)+':'+sha(readFileSync(p))).join(' ')
const optical=read(join(design,'OpticalLayer.tsx'))
function slice(source,start,end){const a=source.indexOf(start),b=source.indexOf(end,a+start.length);if(a<0||b<0)throw Error('Desktop appearance source changed: '+start);return source.slice(a,b)}
// Desktop's private paint and material derivation, with only mobile canvas
// dimensions substituted and its lens-cache invalidation removed (no lenses).
const paint=slice(optical,'export function usesApprovedSideglass','const NEUTRAL_AMBIENT_TONE=')
  .replace('  rimSources.delete(source);\n','')
  .replace('  const scale=Math.min(devicePixelRatio,1920/innerWidth,1200/innerHeight);','  const innerWidth=source.clientWidth||globalThis.innerWidth,innerHeight=source.clientHeight||globalThis.innerHeight;\n  const scale=Math.min(devicePixelRatio,1920/innerWidth,1200/innerHeight);')
if(paint.includes('rimSources')||!paint.includes('source.clientWidth'))throw Error('Desktop paint projection anchors changed')
const material=slice(optical,"      root.style.setProperty('--lens-shadow'","      readability.refresh();")
// Exact pure transitions from the current desktop direct appearance editors.
const controls=read(join(components,'MaterialControls.tsx'))
const editor=read(join(components,'AppearanceEditor.tsx'))
const finishPatch=controls.split('\n').find(line=>line.includes("update({kind,...(kind==="))?.trim().replace(/;$/, '')??''
const localPatch=slice(controls,"update({kind:'image',image,...","}); }")+'})'
const mergeFinish=slice(controls,'    const next={...value,...patch};','    change(next);')
const restore=slice(editor,'    const {image:_image,...finish}=edited.finish??baseFinish;','\n  }').replace('preview(', 'return (')
if(!finishPatch.includes('Math.min(value.veil,35)')||!localPatch.includes('Math.min(value.veil,35)')||!restore.includes('canvas:base.canvas'))throw Error('Desktop direct-background transitions changed')
// Reuse the exact PC conservative local wallpaper/material readability
// algorithms. Only existing phone owner selectors and centered canvas viewport
// coordinate origin differ; no alternate palette, luminance or optical formula.
const mobileMaterial=read(join(design,'materialReadability.ts'))
  .replace("const HOST='.app-shell.fusion-workspace[data-sideglass-authority]';","const HOST='body';")
  .replace(/const MAST_OWNER=.*?;/,"const MAST_OWNER='header .ib, main .controls>button:not(:disabled)';")
  .replace(/const OWNER=\[[\s\S]*?\]\.join\(','\);/,"const OWNER=['main>.panel','main>article','main>.hero','main>.empty','#capture','nav','.home-command','#appearance-dialog[open]','main>details','main>.notice',MAST_OWNER].join(',');")
  .replace("const sx=source.width/Math.max(1,innerWidth),sy=source.height/Math.max(1,innerHeight);","const viewport=source.getBoundingClientRect(),sx=source.width/Math.max(1,viewport.width),sy=source.height/Math.max(1,viewport.height);")
  .replace('r.left-pad','r.left-viewport.left-pad').replace('r.top-pad','r.top-viewport.top-pad').replace('r.right+pad','r.right-viewport.left+pad').replace('r.bottom+pad','r.bottom-viewport.top+pad')
if(!mobileMaterial.includes("const HOST='body'")||!mobileMaterial.includes("'main>.panel'")||!mobileMaterial.includes('r.left-viewport.left-pad'))throw Error('PC material readability owner projection changed')
const mobileWall=read(join(design,'wallReadability.ts'))
  .replace("const sx=source.width/Math.max(1,innerWidth),sy=source.height/Math.max(1,innerHeight);","const viewport=source.getBoundingClientRect(),sx=source.width/Math.max(1,viewport.width),sy=source.height/Math.max(1,viewport.height);")
  .replace('r.left*sx','(r.left-viewport.left)*sx').replace('r.top*sy','(r.top-viewport.top)*sy').replace('r.right*sx','(r.right-viewport.left)*sx').replace('r.bottom*sy','(r.bottom-viewport.top)*sy')
if(!mobileWall.includes('r.left-viewport.left'))throw Error('PC wall readability viewport projection changed')
const entry=`import {DEFAULT_PALETTES,PALETTE_FIELDS,type Palette} from "./appearance";
import {baseFinish,type Finish} from "./material";
import {toneColor,type AmbientTone,type SurfaceStyle} from "./surfaceAppearance";
type Scene={colors:Palette;dark:boolean;source:HTMLCanvasElement;surfaceStyle:SurfaceStyle;ambientTone:AmbientTone};
${paint}
export {paint};
function mergedFinish(value:Finish,patch:Partial<Finish>){${mergeFinish}return next;}
export function chooseBackgroundKind(value:Finish,kind:'solid'|'gradient'){const update=(patch:Partial<Finish>)=>mergedFinish(value,patch);return ${finishPatch.trim()};}
export function chooseLocalImage(value:Finish,image:string){const update=(patch:Partial<Finish>)=>mergedFinish(value,patch);return ${localPatch.trim()};}
export function restoreDefaultBackgroundPalette(edited:Palette,theme:'white'|'black'){const base=DEFAULT_PALETTES[theme];${restore}}
export {mountWallpaperReadability} from "./mobile-wall-readability-projection";
export {mountMaterialReadability} from "./mobile-material-readability-projection";
export function applyMaterial(scene:Scene,root:HTMLElement,image?:HTMLImageElement){ const f=scene.colors.finish??baseFinish;
${material}
}
export {DEFAULT_PALETTES,PALETTE_FIELDS,paletteError,readPalettes,savePalettes,applyPalette,accentInk} from "./appearance";
export {baseFinish,limits,validFinish,localBackground} from "./material";
export {readSurfaceAppearance,persistSurfaceAppearance,applySurfaceAppearance,TONE_LIMITS,neutralTone,validAmbientTone} from "./surfaceAppearance";
export {readThemeMode,resolveTheme,writeThemePreference,SYSTEM_THEME_QUERY} from "./theme";`
const result=await build({stdin:{contents:entry,resolveDir:design,loader:'ts',sourcefile:'desktop-mobile-appearance-projection.ts'},bundle:true,treeShaking:true,format:'iife',globalName:'AAOSAppearanceContract',platform:'browser',target:'es2022',loader:{'.svg':'empty'},plugins:[{name:'desktop-mobile-real-owner-adapter',setup(b){
 b.onResolve({filter:/^\.\/mobile-(wall|material)-readability-projection$/},x=>({path:x.path,namespace:'mobile-pc-projection'}))
 b.onLoad({filter:/.*/,namespace:'mobile-pc-projection'},x=>({contents:x.path.includes('material')?mobileMaterial:mobileWall,resolveDir:design,loader:'ts'}))
}}],write:false,legalComments:'inline',minify:true})
const cssAuthority=read(join(styles,'sideglass-authority.css'))
const businessAuthority=read(join(styles,'business-glass.css'))
function block(source,selector){return slice(source,selector+' {','\n}')}
function values(blockText,keys){return keys.map(key=>{const match=blockText.match(new RegExp('--'+key+':([^;]+);'));if(!match)throw Error('Desktop CSS token missing: '+key);return '--'+key+':'+match[1]+';'}).join('\n')}
const paneKeys=['sideglass-readable-muted','sideglass-cool','sideglass-edge-base','sideglass-edge','sideglass-plane','sideglass-control','sideglass-shadow-base','sideglass-shadow-boost']
const darkKeys=['sideglass-cool','sideglass-edge-base']
// The current shared physical rim owns one thin masked highlight and one
// soft elevation. Project the refined values after the base pane roles;
// the dark variant must explicitly override its directional light/shadows.
const businessKeys=['sideglass-physical-edge','sideglass-fine-rim-inset','sideglass-fine-rim-width','sideglass-rim-light','sideglass-directional-shadow','sideglass-small-shadow','business-plane','business-edge-shine','business-control-plane','business-control-edge','business-control-glint','business-glass-shadow']
const darkBusinessKeys=['sideglass-rim-light','sideglass-directional-shadow','sideglass-small-shadow','business-control-glint']
const themeTokens=read(join(design,'themes.css'))
const css='/* GENERATED desktop appearance authority '+sourceId+' */\n:root{\n'+values(block(themeTokens,':root[data-aaos-theme="white"]'),['aaos-border'])+'\n'+values(block(cssAuthority,'html[data-aaos-theme]'),paneKeys)+'\n'+values(block(businessAuthority,'html[data-aaos-theme][data-aaos-surface-style=sideglass]:not([data-sideglass-solid=true])'),businessKeys)+'\n}\n:root[data-aaos-theme=black]{\n'+values(block(themeTokens,':root[data-aaos-theme="black"]'),['aaos-border'])+'\n'+values(block(cssAuthority,'html[data-aaos-theme=black]'),darkKeys)+'\n'+values(block(businessAuthority,'html[data-aaos-theme=black][data-aaos-surface-style=sideglass]:not([data-sideglass-solid=true])'),darkBusinessKeys)+'\n}\n'
function update(file,start,end,generated){const p=join(here,file),old=read(p);const a=old.indexOf(start),b=old.indexOf(end,a+start.length);if(a<0||b<0)throw Error('Missing projection markers: '+file);const next=old.slice(0,a)+start+'\n'+generated+end+old.slice(b+end.length);if(process.argv.includes('--check')){if(old!==next)throw Error('Desktop appearance projection stale: '+file)}else writeFileSync(p,next)}
update('app.js','// BEGIN GENERATED DESKTOP APPEARANCE','// END GENERATED DESKTOP APPEARANCE','// '+sourceId+'\n'+result.outputFiles[0].text)
update('app.css','/* BEGIN GENERATED DESKTOP APPEARANCE */','/* END GENERATED DESKTOP APPEARANCE */',css)
console.log('Desktop appearance projection '+(process.argv.includes('--check')?'verified':'generated')+' '+sha(Buffer.from(sourceId)))

const backdrops=JSON.parse(read(join(here,'desktop-appearance-assets.json')))
const expectedSources={lake:'frontend/src/assets/sideglass/approved-lake-orbit.png',sea:'frontend/src/assets/tide/sea.webp',night:'frontend/src/assets/tide/night.webp'}
if(backdrops.schema!=='aaos.mobile-desktop-appearance-assets/v1'||backdrops.assets.length!==3||new Set(backdrops.assets.map(a=>a.key)).size!==3)throw Error('Desktop backdrop provenance schema')
for(const a of backdrops.assets){
 if(a.source!==expectedSources[a.key]||a.output!=='mobile/assets/'+a.key+'.webp')throw Error('Desktop backdrop source/path mismatch')
 const input=readFileSync(join(here,'..',a.source)),output=readFileSync(join(here,'..',a.output))
 if(sha(input)!==a.source_sha256||sha(output)!==a.output_sha256||output.length!==a.bytes)throw Error('Desktop backdrop provenance stale: '+a.key)
}
console.log('3/3 current PC backdrop source/output hashes verified (pixel equivalence: check-desktop-appearance-assets.py)')
