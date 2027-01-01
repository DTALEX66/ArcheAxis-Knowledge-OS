/** The private owner asset pack. No external URL, generated replacement, or
 * execution of bundled HTML/shaders. Only the fixed original PNG/MP4 pairs. */
export const builtinWallpaperOptions=[
  {value:'silver',label:'银雾'},
  {value:'apricot',label:'杏光'},
  {value:'jade',label:'碧流'},
  {value:'violet',label:'暮紫'},
] as const;
export type BuiltinWallpaperId=typeof builtinWallpaperOptions[number]['value'];
export type WallpaperVariant='1280x800'|'1920x1080';
const assets=import.meta.glob<string>('../assets/builtin-wallpapers/*/*.{png,mp4}',{eager:true,query:'?url',import:'default'});
export function isBuiltinWallpaperId(value:unknown):value is BuiltinWallpaperId {
  return builtinWallpaperOptions.some(item=>item.value===value);
}
export function wallpaperVariant(width:number,height:number):WallpaperVariant {
  return width>1280 || height>800 ? '1920x1080' : '1280x800';
}
export function builtinWallpaper(id:unknown,variant:WallpaperVariant) {
  if(!isBuiltinWallpaperId(id))return undefined;
  const base='../assets/builtin-wallpapers/'+variant+'/'+id;
  const poster=assets[base+'.png'],video=assets[base+'.mp4'];
  return poster?{poster,video}:undefined;
}
/** An absent or incomplete pack is not advertised as an installed preset. */
export function builtinWallpaperAvailable(id:unknown):boolean {
  return (['1280x800','1920x1080'] as const).every(size=>Boolean(builtinWallpaper(id,size)?.video));
}
export function shouldPlayWallpaper(input:{paused:boolean;reduced:boolean;hidden:boolean;motion:number;cores?:number;memory?:number}):boolean {
  return !input.paused&&!input.reduced&&!input.hidden&&input.motion>0&&!(input.cores!==undefined&&input.cores>0&&input.cores<=2)&&!(input.memory!==undefined&&input.memory>0&&input.memory<=2);
}
