import { isBuiltinWallpaperId, type BuiltinWallpaperId } from './builtinWallpapers';
export type Finish = {
  kind: 'pearl' | 'solid' | 'gradient' | 'image' | 'video'; stop: string; angle: number;
  fit: 'cover' | 'contain' | 'tile'; x: number; y: number; size: number; veil: number;
  transparency: number; blur: number; refraction: number; light: number; shadow: number;
  motion: number; solidControls: boolean; image?: string; videoId?: string; videoPoster?: string; videoPaused?: boolean; builtinWallpaper?: BuiltinWallpaperId;
};
export const baseFinish: Finish = { kind:'pearl', stop:'#adbddd', angle:125, fit:'cover', x:50, y:50, size:100, veil:75,
  transparency:42, blur:2, refraction:28, light:65, shadow:24, motion:45, solidControls:false };
/** New stock background; keep baseFinish as the legacy schema basis only. */
// The new stock design uses the approved glass density. The legacy schema
// basis above and every explicitly saved user finish remain unmodified.
export const defaultWallpaperFinish: Finish = {...baseFinish,kind:'video',builtinWallpaper:'silver',videoPaused:false,veil:27,transparency:49,blur:3};
export function restoreDefaultWallpaperFinish(previous:Finish=defaultWallpaperFinish):Finish {
  const {image:_image,videoId:_id,videoPoster:_poster,videoPaused:_pause,builtinWallpaper:_preset,...material}=previous;
  return {...material,kind:'video',builtinWallpaper:'silver',videoPaused:false,fit:material.fit==='tile'?'cover':material.fit,
    veil:previous.kind==='pearl'||previous.kind==='solid'?defaultWallpaperFinish.veil:material.veil};
}
export const limits = { angle:360, x:100, y:100, size:200, veil:100, transparency:85, blur:12, refraction:52, light:100, shadow:100, motion:100 } as const;
export const imageLimit = 550000;
export function validFinish(value: unknown, local = false): value is Finish {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const f = value as Finish;
  if (Object.keys(f).some(key => !Object.hasOwn(baseFinish,key) && !['image','videoId','videoPoster','videoPaused','builtinWallpaper'].includes(key))) return false;
  if (!['pearl','solid','gradient','image','video'].includes(f.kind) || !['cover','contain','tile'].includes(f.fit) || typeof f.solidControls !== 'boolean') return false;
  if (typeof f.stop !== 'string' || !/^#[0-9a-f]{6}$/i.test(f.stop)) return false;
  if (Object.entries(limits).some(([k,max]) => {const n=f[k as keyof typeof limits]; return !Number.isInteger(n) || n < (k === 'size'?50:0) || n>max;})) return false;
  const raster = (v: unknown) => typeof v === 'string' && v.length <= imageLimit && /^data:image\/jpeg;base64,\/9j\/[a-zA-Z0-9+/]+={0,2}$/.test(v);
  const videoFields = ['videoId','videoPoster','videoPaused','builtinWallpaper'];
  if (f.kind === 'video') {
    if(Object.hasOwn(f,'image')||typeof f.videoPaused!=='boolean'||f.fit==='tile')return false;
    if(Object.hasOwn(f,'builtinWallpaper'))return isBuiltinWallpaperId(f.builtinWallpaper)&&!Object.hasOwn(f,'videoId')&&!Object.hasOwn(f,'videoPoster');
    return local&&typeof f.videoId==='string'&&/^[a-f0-9]{32}$/.test(f.videoId)&&raster(f.videoPoster);
  }
  if (videoFields.some(key => Object.hasOwn(f,key))) return false;
  if (f.kind !== 'image') return !Object.hasOwn(f,'image');
  return local && raster(f.image);
}

// Only accept a bounded raster. Check dimensions before decoding and strip EXIF/path via re-encoding.
export async function localBackground(file: File) {
  if (file.size > 8*1024*1024 || file.size < 24) throw Error('size');
  const v=new DataView(await file.arrayBuffer());
  let w=0,h=0;
  if (v.getUint32(0)===0x89504e47 && v.getUint32(4)===0x0d0a1a0a && v.getUint32(12)===0x49484452) {
    w=v.getUint32(16);h=v.getUint32(20);
  } else if(v.getUint16(0)===0xffd8) {
    for(let i=2;i+9<v.byteLength && v.getUint8(i)===255;) {
      const marker=v.getUint8(i+1),len=v.getUint16(i+2);
      if (len<2 || marker===0xda) break;
      if ([0xc0,0xc1,0xc2].includes(marker)) {h=v.getUint16(i+5);w=v.getUint16(i+7);break;}
      i+=2+len;
    }
  }
  if(!w || !h || w*h>24000000 || Math.max(w,h)>10000) throw Error('dimensions');
  const bitmap=await createImageBitmap(file);
  try {
    const canvas=document.createElement('canvas');
    const ratio=Math.min(1,1600/Math.max(bitmap.width,bitmap.height));
    canvas.width=Math.max(1,Math.round(bitmap.width*ratio)); canvas.height=Math.max(1,Math.round(bitmap.height*ratio));
    const ctx=canvas.getContext('2d'); if(!ctx) throw Error('canvas');
    ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
    for(const quality of [.85,.68,.5,.34]) {
      const uri=canvas.toDataURL('image/jpeg',quality);
      if(uri.startsWith('data:image/jpeg;base64,') && uri.length<=imageLimit)return uri;
    }
    throw Error('image');
  } finally {bitmap.close();}
}
