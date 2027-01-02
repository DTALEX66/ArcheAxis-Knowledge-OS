// Generated mobile projection of the current desktop appearance authority.
// Run from the checkout with the existing locked frontend esbuild. No runtime
// dependency, React shell, external network or new portable module route.
import {readFileSync,writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {createRequire} from 'node:module'
import {runInNewContext} from 'node:vm'
import {fileURLToPath} from 'node:url'
import {join,dirname,basename} from 'node:path'
const here=dirname(fileURLToPath(import.meta.url))
const design=join(here,'../frontend/src/design-system'), styles=join(here,'../frontend/src/styles'),components=join(here,'../frontend/src/components')
const require=createRequire(join(here,'../frontend/package.json'))
const {build}=require('esbuild')
const sha=b=>createHash('sha256').update(b).digest('hex')
const read=(p)=>readFileSync(p,'utf8')
const files=['appearance.ts','material.ts','surfaceAppearance.ts','advancedAppearance.ts','wallReadability.ts','materialReadability.ts','theme.ts','themes.css','OpticalLayer.tsx','builtinWallpapers.ts'].map(k=>join(design,k)).concat(['sideglass-authority.css','business-glass.css'].map(k=>join(styles,k)),['AppearanceEditor.tsx','MaterialControls.tsx'].map(k=>join(components,k)))
const sourceId=files.map(p=>basename(p)+':'+sha(readFileSync(p))).join(' ')
const optical=read(join(design,'OpticalLayer.tsx'))
function slice(source,start,end){const a=source.indexOf(start),b=source.indexOf(end,a+start.length);if(a<0||b<0)throw Error('Desktop appearance source changed: '+start);return source.slice(a,b)}
// Desktop's private paint and material derivation, with only mobile canvas
// dimensions substituted and its lens-cache invalidation removed (no lenses).
const desktopPaint=slice(optical,'export function usesApprovedSideglass','const NEUTRAL_AMBIENT_TONE=')
// Mobile is intentionally static: project the exact desktop static branches,
// never its video decoder, playback, or binary store. Fail if the explicit
// dynamic branch is moved/changed rather than silently carrying it across.
const dynamicPaint=slice(desktopPaint,"  } else if(f.kind==='video' && (video||image)) {","  } else if(image && f.kind==='image') {")
const legacySelector=slice(desktopPaint,'export function usesApprovedSideglass','export function coverImageRect')
const paint=desktopPaint.replace(dynamicPaint,'').replace(legacySelector,'')
  .replace(',video?:HTMLVideoElement','')
  .replace("if(f.kind==='gradient'||f.kind==='image'||f.kind==='video') {","if(f.kind==='gradient'||f.kind==='image') {")
  .replace('  rimSources.delete(source);\n','')
  .replace('  const scale=Math.min(devicePixelRatio,1920/innerWidth,1200/innerHeight);','  const innerWidth=source.clientWidth||globalThis.innerWidth,innerHeight=source.clientHeight||globalThis.innerHeight;\n  const scale=Math.min(devicePixelRatio,1920/innerWidth,1200/innerHeight);')
if(paint.includes('rimSources')||!paint.includes('source.clientWidth')||paint.includes("'video'")||paint.includes('HTMLVideoElement'))throw Error('Desktop paint projection anchors changed')
const material=slice(optical,"      root.style.setProperty('--lens-shadow'","      readability.refresh();")
// Exact pure transitions from the current desktop direct appearance editors.
const controls=read(join(components,'MaterialControls.tsx'))
const editor=read(join(components,'AppearanceEditor.tsx'))
const finishPatch=controls.split('\n').find(line=>line.includes("update({kind,...(kind==="))?.trim().replace(/;$/, '')??''
const localPatch=slice(controls,"update({kind:'image',image,...","}); }")+'})'
const mergeFinish=slice(controls,'    const next={...value,...patch};','    change(next);')
const appearanceSource=read(join(design,'appearance.ts'))
if(!editor.includes('preview(restoreDefaultBackgroundPalette(edited,theme));')||
   !appearanceSource.includes('restoreDefaultWallpaperFinish(palette.finish)'))throw Error('Desktop default background reset changed')
if(!finishPatch.includes('Math.min(value.veil,35)')||!localPatch.includes('Math.min(value.veil,35)'))throw Error('Desktop direct-background transitions changed')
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
// The desktop validator imports the built-in registry. Project only its
// exact four ID declarations and validation predicate: never import the
// desktop Vite asset glob, native video URLs, private asset manifest or media.
const wallpaperRegistry=read(join(design,'builtinWallpapers.ts'))
const builtinOptions=slice(wallpaperRegistry,'export const builtinWallpaperOptions=','export type WallpaperVariant=')
const builtinValidator=slice(wallpaperRegistry,'export function isBuiltinWallpaperId','export function wallpaperVariant')
const builtinIds=[...builtinOptions.matchAll(/value:'([^']+)'/g)].map(match=>match[1])
const mobileBuiltinIds=builtinOptions+builtinValidator
if(builtinIds.length!==4||new Set(builtinIds).size!==4||mobileBuiltinIds.includes('import.meta')||
   mobileBuiltinIds.includes('assets/')||!builtinValidator.includes('builtinWallpaperOptions.some'))throw Error('Desktop built-in wallpaper ID projection changed')
// The shared wallpaper reader accepts the real canvas viewport directly.
const entry=`import {DEFAULT_PALETTES as DESKTOP_DEFAULT_PALETTES,PALETTE_FIELDS,paletteError as desktopPaletteError,readPalettes as desktopReadPalettes,savePalettes as desktopSavePalettes,restoreDefaultBackgroundPalette as desktopRestoreDefaultBackgroundPalette,type Palette} from "./appearance";
import {baseFinish,validFinish as desktopValidFinish,type Finish} from "./material";
import {toneColor,type AmbientTone,type SurfaceStyle} from "./surfaceAppearance";
type Scene={colors:Palette;dark:boolean;source:HTMLCanvasElement;surfaceStyle:SurfaceStyle;ambientTone:AmbientTone};
// Mobile's neutral static background is a deliberate projection boundary,
// not the original desktop video's still image or a separately painted theme.
function staticPalette(palette:Palette):Palette {
 if(palette.finish?.kind!=="video")return palette;
 const {videoId,videoPoster,videoPaused,builtinWallpaper,...finish}=palette.finish;
 return {...palette,finish:{...finish,kind:"solid"}};
}
export const DEFAULT_PALETTES={
 white:staticPalette(DESKTOP_DEFAULT_PALETTES.white),
 black:staticPalette(DESKTOP_DEFAULT_PALETTES.black),
};
${paint}
export {paint};
function mergedFinish(value:Finish,patch:Partial<Finish>){${mergeFinish}return next;}
export function chooseBackgroundKind(value:Finish,kind:'solid'|'gradient'){const update=(patch:Partial<Finish>)=>mergedFinish(value,patch);return ${finishPatch.trim()};}
export function chooseLocalImage(value:Finish,image:string){const update=(patch:Partial<Finish>)=>mergedFinish(value,patch);return ${localPatch.trim()};}
export function restoreDefaultBackgroundPalette(edited:Palette,theme:'white'|'black'){return staticPalette(desktopRestoreDefaultBackgroundPalette(edited,theme));}
export {mountWallpaperReadability} from "./wallReadability";
export {mountMaterialReadability} from "./mobile-material-readability-projection";
export function applyMaterial(scene:Scene,root:HTMLElement,image?:HTMLImageElement){ const f=scene.colors.finish??baseFinish;
${material}
}
// Every phone/tablet read of a desktop-only dynamic preference yields the
// static theme canvas without retaining video identifiers or poster bytes.
// A direct mobile write/validator refuses that unsupported kind entirely.
export function readPalettes(...args:Parameters<typeof desktopReadPalettes>){
 const values=desktopReadPalettes(...args);
 for(const theme of ["white","black"] as const){
  const palette=values[theme];
  if(palette)values[theme]=staticPalette(palette);
 }
 return values;
}
export function savePalettes(...args:Parameters<typeof desktopSavePalettes>){
 if(Object.values(args[0]).some(value=>value?.finish&&(!desktopValidFinish(value.finish,true)||value.finish.kind==="video")))return false;
 return desktopSavePalettes(...args);
}
export function validFinish(value:unknown,local=false):value is Finish{return desktopValidFinish(value,local)&&value.kind!=="video";}
export function paletteError(palette:Palette,theme:"white"|"black"){return palette.finish?.kind==="video"?"动态背景仅在桌面可用。":desktopPaletteError(palette,theme);}
export {PALETTE_FIELDS,applyPalette,accentInk} from "./appearance";
export {baseFinish,limits,localBackground} from "./material";
export {readSurfaceAppearance,persistSurfaceAppearance,applySurfaceAppearance,TONE_LIMITS,neutralTone,validAmbientTone} from "./surfaceAppearance";
export {readThemeMode,resolveTheme,writeThemePreference,SYSTEM_THEME_QUERY} from "./theme";`
const result=await build({stdin:{contents:entry,resolveDir:design,loader:'ts',sourcefile:'desktop-mobile-appearance-projection.ts'},bundle:true,treeShaking:true,format:'iife',globalName:'AAOSAppearanceContract',platform:'browser',target:'es2022',loader:{'.svg':'empty','.png':'empty'},plugins:[{name:'desktop-mobile-real-owner-adapter',setup(b){
 b.onResolve({filter:/^\.\/mobile-material-readability-projection$/},x=>({path:x.path,namespace:'mobile-pc-projection'}))
 b.onLoad({filter:/.*/,namespace:'mobile-pc-projection'},()=>({contents:mobileMaterial,resolveDir:design,loader:'ts'}))
 b.onResolve({filter:/^\.\/builtinWallpapers$/},x=>({path:x.path,namespace:'mobile-static-wallpaper-id-projection'}))
 b.onLoad({filter:/.*/,namespace:'mobile-static-wallpaper-id-projection'},()=>({contents:mobileBuiltinIds,resolveDir:design,loader:'ts'}))
}}],write:false,legalComments:'inline',minify:true})
// Check the generated contract itself in a fresh JS context, not a hand-built
// oracle or a second generated mobile shell. Desktop-local preferences must
// stay unchanged on read, while the mobile projection is statically usable.
const staticContext={}
runInNewContext(result.outputFiles[0].text,staticContext)
const contract=staticContext.AAOSAppearanceContract
const videoFinish={...contract.baseFinish,kind:'video',videoId:'a'.repeat(32),videoPoster:'data:image/jpeg;base64,/9j/AAAA',videoPaused:false}
const desktopVideoPalette={...contract.DEFAULT_PALETTES.white,finish:videoFinish}
const raw=JSON.stringify({version:1,white:desktopVideoPalette})
let stored=raw
const store={getItem:()=>stored,setItem:(_key,value)=>{stored=value}}
const restored=contract.readPalettes(store).white
if(!restored||restored.finish?.kind!=='solid'||restored.canvas!==desktopVideoPalette.canvas||
   ['videoId','videoPoster','videoPaused','builtinWallpaper'].some(k=>Object.hasOwn(restored.finish,k))||stored!==raw||
   contract.validFinish(videoFinish,true)||!contract.paletteError(desktopVideoPalette,'white')||
   contract.savePalettes({white:desktopVideoPalette},store)||stored!==raw||
   !contract.validFinish(contract.baseFinish,true)||!contract.savePalettes({white:restored},store)||
   contract.readPalettes(store).white?.finish?.kind!=='solid')throw Error('Mobile static appearance boundary changed')
for(const id of builtinIds){
 const finish={...contract.baseFinish,kind:'video',builtinWallpaper:id,videoPaused:false}
 const palette={...contract.DEFAULT_PALETTES.black,finish}
 const original=JSON.stringify({version:1,black:palette})
 stored=original
 const staticPalette=contract.readPalettes(store).black
 if(!staticPalette||staticPalette.canvas!==palette.canvas||staticPalette.finish?.kind!=='solid'||
   ['videoId','videoPoster','videoPaused','builtinWallpaper'].some(k=>Object.hasOwn(staticPalette.finish,k))||
   stored!==original||contract.validFinish(finish,true)||!contract.paletteError(palette,'black')||
   contract.savePalettes({black:palette},store)||stored!==original||
   contract.savePalettes({black:{...staticPalette,finish:{...staticPalette.finish,builtinWallpaper:id}}},store)||
   stored!==original||!contract.savePalettes({black:staticPalette},store))throw Error('Mobile built-in static appearance boundary changed: '+id)
}
// Default on a fresh install, restored defaults and legacy desktop stock
// both use the mobile neutral fill; preserving explicit user history remains
// a separate invariant (including the original image bytes).
for(const theme of ['white','black']){
 const palette=contract.DEFAULT_PALETTES[theme]
 const rawLegacy=JSON.stringify({version:1,[theme]:{...palette,finish:{...contract.baseFinish}}})
 stored=rawLegacy
 const migrated=contract.readPalettes(store)[theme]
 const custom={...palette,canvas:theme==='white'?'#f0f5ff':'#111214',finish:{...contract.baseFinish,kind:'image',image:'data:image/jpeg;base64,/9j/AAAA',veil:17}}
 const rawCustom=JSON.stringify({version:1,[theme]:custom})
 stored=rawCustom
 const explicit=contract.readPalettes(store)[theme]
 const reset=contract.restoreDefaultBackgroundPalette({...custom,accent:palette.accent},theme)
 if(palette.finish?.kind!=='solid'||!contract.validFinish(palette.finish,true)||
   migrated?.finish?.kind!=='solid'||explicit?.finish?.kind!=='image'||explicit.finish.image!==custom.finish.image||explicit.canvas!==custom.canvas||
   stored!==rawCustom||reset.canvas!==palette.canvas||reset.finish?.kind!=='solid'||reset.finish.veil!==17||
   ['videoId','videoPoster','videoPaused','builtinWallpaper','image'].some(k=>Object.hasOwn(reset.finish,k)))throw Error('Mobile neutral default or explicit image migration changed: '+theme)
}
// Retired classic-flat is accepted only as a legacy storage read. Do not
// rewrite old bytes on read or discard either tone or advanced preferences.
const tones={white:{...contract.neutralTone(),strength:11},black:{...contract.neutralTone(),strength:7}}
const advanced={reading:'125',corners:'soft',spacing:'compact',edge:'clear'}
for(const version of [1,2]){
 const rawSurface=JSON.stringify({version,style:'classic-flat',tones,...(version===2?{advanced}:{})})
 stored=rawSurface
 const migrated=contract.readSurfaceAppearance(store)
 if(migrated.style!=='sideglass'||JSON.stringify(migrated.tones)!==JSON.stringify(tones)||
    (version===2&&JSON.stringify(migrated.advanced)!==JSON.stringify(advanced))||stored!==rawSurface||
    contract.persistSurfaceAppearance({...migrated,style:'classic-flat'},store)||stored!==rawSurface||
    !contract.persistSurfaceAppearance(migrated,store)||JSON.parse(stored).style!=='sideglass'||JSON.parse(stored).version!==2)
   throw Error('Legacy surface migration or canonical write failed: '+version)
}
const generatedJs=result.outputFiles[0].text
if(generatedJs.includes('builtin-wallpapers/')||generatedJs.includes('sourceArchiveSha256')||
   generatedJs.includes('import.meta.glob')||generatedJs.includes('HTMLVideoElement')||generatedJs.includes('usesApprovedSideglass'))throw Error('Mobile projection contains desktop media implementation')
console.log('Desktop local video and all four built-in wallpaper preferences are read as static mobile color only; mobile writes reject dynamic media.')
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
