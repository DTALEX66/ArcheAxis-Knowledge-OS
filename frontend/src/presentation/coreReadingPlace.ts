import { ApiError } from "../api/client";

export type ReadingScope={workspace_id:string;restore_epoch:string};
export type ReadingPin=
 |{kind:"source";source_id:string;source_revision:string;anchor_id:string|null}
 |{kind:"pdf_page";source_id:string;source_revision:string;page:number}
 |{kind:"document";document_id:string;version:number;content_sha256:string;block_id:string|null};
export type ReadingStatus="empty"|"no_place"|"resumable"|"fixed_only"|"source_unavailable"|"version_unavailable"|"locator_invalid";
export type ReadingSnapshot=ReadingScope & {
  revision:number;status:ReadingStatus;place:ReadingPin|null;saved_at:string|null;locator:Record<string,unknown>|null;
};
export type ReadingWrite=ReadingScope & {expected_revision:number;place:ReadingPin};
type Result="saved"|"conflict"|"rejected"|"unknown"|"not-ready";
type ReadingView={phase:"checking"|"ready"|"unavailable"|"saving"|"unknown";snapshot:ReadingSnapshot|null};
type Transport={read:()=>Promise<unknown>;write:(body:ReadingWrite)=>Promise<unknown>};
const none:ReadingView={phase:"checking",snapshot:null};
const object=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==="object"&&!Array.isArray(value);
const exact=(value:Record<string,unknown>,keys:string[])=>Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
const id=(value:unknown):value is string=>typeof value==="string"&&value.trim().length>0;
const digest=(value:unknown):value is string=>typeof value==="string"&&/^[a-f0-9]{64}$/.test(value);
const rev=(value:unknown,min=0):value is number=>typeof value==="number"&&Number.isSafeInteger(value)&&value>=min;
const pdfPageNumber=(value:unknown):value is number=>rev(value,1)&&value<=0xffffffff;
export type PdfPageProof={source_id:string;source_revision:string;page_count:number};
export function readPdfPageProof(value:unknown,pin:{source_id:string;source_revision:string}):PdfPageProof {
  if(!object(value)||!exact(value,["source_id","source_revision","page_count"])||
    !id(pin.source_id)||!digest(pin.source_revision)||value.source_id!==pin.source_id||
    value.source_revision!==pin.source_revision||!pdfPageNumber(value.page_count))throw Error("PDF page proof");
  return {source_id:pin.source_id,source_revision:pin.source_revision,page_count:value.page_count};
}
const scopeEqual=(a:ReadingScope|null,b:ReadingScope|null)=>a===b||(a!==null&&b!==null&&a.workspace_id===b.workspace_id&&a.restore_epoch===b.restore_epoch);
export function readReadingPin(value:unknown):ReadingPin {
  if(!object(value)) throw Error("reading pin");
  if(value.kind==="source"&&exact(value,["kind","source_id","source_revision","anchor_id"])&&id(value.source_id)&&digest(value.source_revision)&&(value.anchor_id===null||id(value.anchor_id)))
    return {kind:"source",source_id:value.source_id,source_revision:value.source_revision,anchor_id:value.anchor_id};
  if(value.kind==="pdf_page"&&exact(value,["kind","source_id","source_revision","page"])&&id(value.source_id)&&digest(value.source_revision)&&pdfPageNumber(value.page))
    return {kind:"pdf_page",source_id:value.source_id,source_revision:value.source_revision,page:value.page};
  if(value.kind==="document"&&exact(value,["kind","document_id","version","content_sha256","block_id"])&&id(value.document_id)&&rev(value.version,1)&&digest(value.content_sha256)&&(value.block_id===null||id(value.block_id)))
    return {kind:"document",document_id:value.document_id,version:value.version,content_sha256:value.content_sha256,block_id:value.block_id};
  throw Error("reading pin");
}
export function assertReadingWrite(value:unknown):ReadingWrite{
  if(!object(value)||!exact(value,["workspace_id","restore_epoch","expected_revision","place"])||
    typeof value.workspace_id!=="string"||!/^[0-9a-f]{32}$/.test(value.workspace_id)||
    typeof value.restore_epoch!=="string"||!/^(initial|[0-9a-f]{32})$/.test(value.restore_epoch)||
    !rev(value.expected_revision)||value.expected_revision>=Number.MAX_SAFE_INTEGER)throw Error("reading write scope");
  return {workspace_id:value.workspace_id,restore_epoch:value.restore_epoch,expected_revision:value.expected_revision,place:readReadingPin(value.place)};
}
export function sameReadingValue(a:unknown,b:unknown):boolean {
  if(a===b)return true;
  if(Array.isArray(a)&&Array.isArray(b))return a.length===b.length&&a.every((v,i)=>sameReadingValue(v,b[i]));
  return object(a)&&object(b)&&exact(a,Object.keys(b))&&Object.keys(b).every(key=>sameReadingValue(a[key],b[key]));
}
// An anchor points to a PDF line even when the reader only displays its page.
export function pdfLinePage(path: unknown): number | undefined {
  if (!Array.isArray(path) || path.length !== 2) return undefined;
  const [page, line] = path;
  if (typeof page !== "string" || !/^page-[1-9]\d*$/.test(page)
      || typeof line !== "string" || !/^line-[1-9]\d*$/.test(line)) return undefined;
  const number = Number(page.slice(5));
  return Number.isSafeInteger(number) && Number.isSafeInteger(Number(line.slice(5))) ? number : undefined;
}

// Core reads the last /r…c… suffix, preserving the full sheet name, and uses u32 coordinates.
export function isOdsCellPath(path: unknown): path is string {
  if (typeof path !== "string") return false;
  const parts = /^(.+)\/r([1-9]\d*)c([1-9]\d*)$/.exec(path);
  return !!parts && !!parts[1].trim() && Number(parts[2]) <= 0xffffffff && Number(parts[3]) <= 0xffffffff;
}

export function readReadingLocator(value:unknown):Record<string,unknown> {
  if(!object(value))throw Error("reading locator");
  const common=(keys:string[])=>exact(value,["type",...keys]);
  const range=(start:unknown,end:unknown)=>rev(start)&&rev(end)&&start<end;
  const signature=()=>id(value.job_id)&&rev(value.attempt,1)&&digest(value.checksum);
  switch(value.type){
    case "paragraph":if(common(["paragraph","block_id"])&&rev(value.paragraph,1)&&id(value.block_id))return value;break;
    case "text":if(common(["start","end","checksum"])&&range(value.start,value.end)&&digest(value.checksum))return value;break;
    case "time":if(common(["job_id","attempt","cue_index","start_ms","end_ms","result_sha256","checksum"])&&signature()&&rev(value.cue_index)&&range(value.start_ms,value.end_ms)&&digest(value.result_sha256))return value;break;
    case "format_location":
      if(common(["job_id","attempt","kind","path","checksum"])&&signature()&&value.kind==="odf_table_cell"&&isOdsCellPath(value.path))return value;
      break;
    case "pdf_page":
      if(common(["source_revision","page","page_count"])&&digest(value.source_revision)&&pdfPageNumber(value.page)&&pdfPageNumber(value.page_count)&&value.page<=value.page_count)return value;
      break;
    case "pdf_line":
      if(common(["job_id","attempt","kind","path","char_start","char_end","result_sha256","checksum"])&&signature()&&value.kind==="line"
          &&pdfLinePage(value.path)!==undefined&&range(value.char_start,value.char_end)&&digest(value.result_sha256))return value;
      break;
  }
  throw Error("reading locator");
}
export function matchesPinnedLocator(raw:string,expected:Record<string,unknown>):boolean {
  try {
    const parsed:unknown=JSON.parse(raw);
    if(!object(parsed)||parsed.location_status!=="located")return false;
    // Anchor resolution preserves recorded metadata too; compare every field
    // in the dispatched Core locator, without reconstructing anchor text.
    return sameReadingValue(readReadingLocator(Object.fromEntries(Object.keys(expected).map(key=>[key,parsed[key]]))),expected);
  } catch{return false;}
}
export function decodeReading(value:unknown,scope:ReadingScope):ReadingSnapshot {
  if(!object(value)||!exact(value,["workspace_id","restore_epoch","revision","status","place","saved_at","locator"])||
    value.workspace_id!==scope.workspace_id||value.restore_epoch!==scope.restore_epoch||!rev(value.revision))throw Error("reading scope");
  const {revision,status,place,saved_at,locator}=value;
  if(status==="empty"||status==="no_place"){
    if(revision!==0||place!==null||saved_at!==null||locator!==null)throw Error("reading absence");
    return {...scope,revision,status,place:null,saved_at:null,locator:null};
  }
  if(revision<1||typeof saved_at!=="string"||!/^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(?:[.][0-9]+)?(?:Z|[+-][0-9]{2}:[0-9]{2})$/.test(saved_at)||!Number.isFinite(Date.parse(saved_at)))throw Error("reading timestamp");
  const pin=readReadingPin(place);
  if(status==="resumable"){
    const loc=readReadingLocator(locator);
    if(pin.kind==="pdf_page"?(loc.type!=="pdf_page"||loc.page!==pin.page||loc.source_revision!==pin.source_revision)
      :pin.kind==="source"?(pin.anchor_id===null||loc.type==="paragraph"||loc.type==="pdf_page")
      :pin.block_id===null||loc.type!=="paragraph"||loc.block_id!==pin.block_id)throw Error("reading locator identity");
    return {...scope,revision,status,place:pin,saved_at,locator:loc};
  }
  if((status!=="fixed_only"&&status!=="source_unavailable"&&status!=="version_unavailable"&&status!=="locator_invalid")||locator!==null)throw Error("reading status");
  return {...scope,revision,status,place:pin,saved_at,locator:null};
}

export class CoreReadingPlaceSession {
  private scope:ReadingScope|null=null;
  private generation=0;
  private view:ReadingView=none;
  private listeners=new Set<()=>void>();
  private readInFlight:Promise<void>|null=null;
  private writing=false;
  constructor(private transport:Transport){}
  subscribe=(callback:()=>void)=>{this.listeners.add(callback);return()=>{this.listeners.delete(callback);};};
  getSnapshot=()=>this.view;
  getScope=()=>this.scope;
  private show(view:ReadingView){this.view=view;this.listeners.forEach(listener=>listener());}
  private valid(scope:ReadingScope,generation:number){return this.generation===generation&&scopeEqual(scope,this.scope);}
  setScope(scope:ReadingScope|null){
    if(scopeEqual(this.scope,scope))return;
    this.generation++;
    this.scope=scope;
    this.readInFlight=null;
    this.writing=false;
    this.show(none);
    if(scope)void this.refresh();
  }
  refresh=():Promise<void>=>{
    const scope=this.scope,generation=this.generation;
    if(!scope||this.writing)return Promise.resolve();
    if(this.readInFlight)return this.readInFlight;
    this.show({phase:"checking",snapshot:this.view.snapshot});
    const task=Promise.resolve().then(async()=>{
      try{
        const snapshot=decodeReading(await this.transport.read(),scope);
        if(this.valid(scope,generation))this.show({phase:"ready",snapshot});
      }catch{
        if(this.valid(scope,generation))this.show({phase:"unavailable",snapshot:this.view.snapshot});
      }finally{if(this.valid(scope,generation))this.readInFlight=null;}
    });
    this.readInFlight=task;
    return task;
  };
  save=async (selected:ReadingPin, verify:(locator:Record<string,unknown>)=>boolean):Promise<Result>=>{
    const scope=this.scope,generation=this.generation,previous=this.view.snapshot;
    if(!scope||this.view.phase!=="ready"||!previous||this.writing||previous.revision>=Number.MAX_SAFE_INTEGER)return "not-ready";
    const place=readReadingPin(selected);
    this.writing=true;
    this.show({phase:"saving",snapshot:previous});
    let refreshAfter=false, inWrite=true;
    try{
      const request={...scope,expected_revision:previous.revision,place};
      const rawAck=await this.transport.write(request);
      inWrite=false;
      const ack=decodeReading(rawAck,scope);
      if(!this.valid(scope,generation))return "unknown";
      const observed=decodeReading(await this.transport.read(),scope);
      if(!this.valid(scope,generation))return "unknown";
      if(ack.status!=="resumable"||ack.revision!==previous.revision+1||!sameReadingValue(ack.place,place)||!ack.locator||
        !verify(ack.locator)||!sameReadingValue(ack,observed))throw Error("reading write is not confirmed");
      this.show({phase:"ready",snapshot:observed});
      return "saved";
    }catch(error){
      if(!this.valid(scope,generation))return "unknown";
      if(inWrite&&error instanceof ApiError&&error.status===409){
        this.show({phase:"checking",snapshot:previous});
        refreshAfter=true;
        return "conflict";
      }
      if(inWrite&&error instanceof ApiError&&[403,422].includes(error.status)){
        this.show({phase:"ready",snapshot:previous});
        return "rejected";
      }
      this.show({phase:"unknown",snapshot:previous});
      return "unknown";
    }finally{
      if(this.valid(scope,generation)){
        this.writing=false;
        if(refreshAfter)void this.refresh();
      }
    }
  };
}
