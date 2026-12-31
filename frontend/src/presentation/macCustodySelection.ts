import { conversionKindFor } from "../api/conversionKinds";
export const MAC_FILE_MAX=64*1024*1024;
const MAX_FILES=200, MAX_TOTAL=256*1024*1024;
const excluded=new Set([".git",".hg",".svn","node_modules","__pycache__",".venv","venv",".project-local",".hermes",".cache","dist","build","target",".codex",".zcode",".openhuman"]);
export type PickerRefusal="CANCELLED"|"UNAVAILABLE"|"EMPTY"|"UNSUPPORTED_FORMAT"|"EXCLUDED_MEMBER"|"INVALID_SELECTION"|"LIMIT_EXCEEDED"|"READ_DENIED"|"READ_FAILED"|"UNCONFIRMED";
export type PickerMode="file"|"directory";
export type PickedRow={ readonly file:File;readonly relative:string;readonly name:string;readonly bytes:number; readonly refusal:PickerRefusal|null };
export type PickerPlan={outcome:"PREVIEW";rows:PickedRow[]}|{outcome:PickerRefusal;rows:[]};
const basename=(name:string)=>name.trim().length>0&&name!=="."&&name!==".."&&!/[\\/:\u0000-\u001f\u007f]/.test(name)&&new TextEncoder().encode(name).length<=1024;
// Only metadata of browser-granted File objects is observed. No filesystem, path open, directory enumeration or network.
export function planMacSelection(files:readonly File[],mode:PickerMode):PickerPlan{
  if(!files.length)return {outcome:"EMPTY",rows:[]};
  if(files.length>MAX_FILES||mode==="file"&&files.length!==1)return {outcome:"LIMIT_EXCEEDED",rows:[]};
  const paths=new Set<string>();const roots=new Set<string>();let total=0;const rows:PickedRow[]=[];
  for(const file of files){
    const name=file.name, raw=file.webkitRelativePath||"";
    const parts=mode==="directory"?raw.split("/"):[name];
    if(!basename(name)||parts.some(part=>!basename(part))||mode==="directory"&&(parts.length<2||parts.at(-1)!==name)||mode==="file"&&raw)return {outcome:"INVALID_SELECTION",rows:[]};
    if(mode==="directory")roots.add(parts[0]);
    const relative=parts.join("/");
    if(paths.has(relative)||!Number.isSafeInteger(file.size)||file.size<0)return {outcome:"INVALID_SELECTION",rows:[]};
    paths.add(relative);
    const refusal=parts.some(part=>part.startsWith(".")||excluded.has(part.toLowerCase()))?"EXCLUDED_MEMBER"
      :file.size>MAC_FILE_MAX?"LIMIT_EXCEEDED"
      :!name.includes(".")||!conversionKindFor(name)?"UNSUPPORTED_FORMAT":null;
    if(!refusal)total+=file.size;
    rows.push({file,relative,name,bytes:file.size,refusal});
  }
  if(mode==="directory"&&roots.size!==1)return {outcome:"INVALID_SELECTION",rows:[]};
  if(total>MAX_TOTAL)return {outcome:"LIMIT_EXCEEDED",rows:[]};
  return {outcome:"PREVIEW",rows};
}
export type FrozenImport={body:{name:string;content_base64:string};sha256:string;bytes:number};
export type FrozenResult={outcome:"READ";attempt:FrozenImport}|{outcome:"READ_DENIED"|"READ_FAILED"|"INVALID_SELECTION";attempt?:never};
export async function freezeMacSelected(row:PickedRow):Promise<FrozenResult>{
  if(row.refusal||!basename(row.name)||row.file.name!==row.name||row.file.size!==row.bytes)return {outcome:"INVALID_SELECTION"};
  try{
    const content=new Uint8Array(await row.file.arrayBuffer());
    if(content.byteLength!==row.bytes)return {outcome:"READ_FAILED"};
    const hash=await crypto.subtle.digest("SHA-256",content);
    const sha256=Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,"0")).join("");
    let binary="";for(let at=0;at<content.length;at+=8192)binary+=String.fromCharCode(...content.subarray(at,at+8192));
    return {outcome:"READ",attempt:{body:{name:row.name,content_base64:btoa(binary)},sha256,bytes:row.bytes}};
  }catch(e){return {outcome:e instanceof DOMException&&["NotAllowedError","SecurityError","NotReadableError"].includes(e.name)?"READ_DENIED":"READ_FAILED"};}
}
