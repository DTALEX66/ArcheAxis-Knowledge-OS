import { imageLimit } from './material';
export const maxWallpaperVideoBytes=64*1024*1024;
export const maxWallpaperVideoSeconds=120;
const dbName='aaos-local-wallpaper-assets.v1';
const store='videos';
/** Let the media element finish cancelling outstanding local reads before
 * releasing its per-visit URL. WebKit may still hold a decoder read after load(). */
export function revokeWallpaperVideoUrl(url:string){window.setTimeout(()=>URL.revokeObjectURL(url),1000);}
/** Local user-selected media only. Never accept arbitrary paths, URLs, HTML or scripts. */
export async function wallpaperVideoType(file: Blob):Promise<'video/mp4'|'video/webm'> {
  if(file.size<16||file.size>maxWallpaperVideoBytes)throw Error('size');
  const head=new Uint8Array(await file.slice(0,16).arrayBuffer());
  if(head[4]===102&&head[5]===116&&head[6]===121&&head[7]===112)return 'video/mp4';
  if(head[0]===0x1a&&head[1]===0x45&&head[2]===0xdf&&head[3]===0xa3)return 'video/webm';
  throw Error('format');
}
function database():Promise<IDBDatabase>{
  return new Promise((resolve,reject)=>{
    if(!globalThis.indexedDB){reject(Error('storage'));return;}
    const request=indexedDB.open(dbName,1);
    request.onupgradeneeded=()=>{if(!request.result.objectStoreNames.contains(store))request.result.createObjectStore(store);};
    request.onerror=()=>reject(request.error);request.onblocked=()=>reject(Error('storage blocked'));request.onsuccess=()=>resolve(request.result);
  });
}
async function access<T>(mode:IDBTransactionMode,work:(object:IDBObjectStore)=>IDBRequest<T>):Promise<T>{
  const db=await database();
  try{return await new Promise<T>((resolve,reject)=>{
    const transaction=db.transaction(store,mode),request=work(transaction.objectStore(store));
    transaction.oncomplete=()=>resolve(request.result);
    transaction.onabort=()=>reject(transaction.error??Error('storage'));
    transaction.onerror=()=>reject(transaction.error??Error('storage'));
    request.onerror=()=>reject(request.error??Error('storage'));
  });}finally{db.close();}
}
export function getWallpaperVideo(id:string):Promise<Blob|undefined>{
  if(!/^[a-f0-9]{32}$/.test(id))return Promise.resolve(undefined);
  return access('readonly',object=>object.get(id)).then(value=>{
    if(value instanceof Blob)return value;
    if(!value||typeof value!=='object'||!['video/mp4','video/webm'].includes(value.type)||
      !(value.bytes instanceof ArrayBuffer)||value.bytes.byteLength<16||value.bytes.byteLength>maxWallpaperVideoBytes)return undefined;
    return new Blob([value.bytes],{type:value.type});
  });
}
export async function deleteStagedWallpaperVideo(id:string){
  if(!/^[a-f0-9]{32}$/.test(id))return;
  await access('readwrite',object=>object.delete(id));
}
export async function importWallpaperVideo(file:File){
  const type=await wallpaperVideoType(file);
  const blob=file.slice(0,file.size,type),url=URL.createObjectURL(blob);
  const video=document.createElement('video');
  video.muted=true;video.disableRemotePlayback=true;video.playsInline=true;video.preload='auto';
  try{
    await new Promise<void>((resolve,reject)=>{
      const timer=window.setTimeout(()=>finish(false),8000);
      const finish=(ok:boolean)=>{window.clearTimeout(timer);video.onloadeddata=null;video.onerror=null;ok?resolve():reject(Error('decode'));};
      video.onloadeddata=()=>finish(true);video.onerror=()=>finish(false);video.src=url;
    });
    if(!Number.isFinite(video.duration)||video.duration<=0||video.duration>maxWallpaperVideoSeconds||
      !video.videoWidth||!video.videoHeight||video.videoWidth*video.videoHeight>3840*2160||
      Math.max(video.videoWidth,video.videoHeight)>3840)throw Error('metadata');
    const canvas=document.createElement('canvas'),ratio=Math.min(1,1024/Math.max(video.videoWidth,video.videoHeight));
    canvas.width=Math.max(1,Math.round(video.videoWidth*ratio));canvas.height=Math.max(1,Math.round(video.videoHeight*ratio));
    const ctx=canvas.getContext('2d');if(!ctx)throw Error('poster');
    ctx.drawImage(video,0,0,canvas.width,canvas.height);
    const poster=canvas.toDataURL('image/jpeg',.65);
    if(!poster.startsWith('data:image/jpeg;base64,')||poster.length>imageLimit)throw Error('poster');
    const id=crypto.randomUUID().replaceAll('-','');
    // WebView/IndexedDB implementations can reject persisting a Blob even
    // after the same Blob decoded successfully. Store bounded binary bytes
    // separately from preferences and reconstruct a local Blob for playback.
    const bytes=await blob.arrayBuffer();
    await access('readwrite',object=>object.add({type,bytes},id));
    return {videoId:id,videoPoster:poster,videoPaused:false};
  }finally{video.pause();video.removeAttribute('src');video.load();revokeWallpaperVideoUrl(url);}
}
