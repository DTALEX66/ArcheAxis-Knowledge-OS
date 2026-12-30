import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ApiError } from "../api/client";
import {
  organizeResource, pinKey, previewResource, queryResources, readResourceScope, sameScope, scopeOf,
  type ResourcePage, type ResourceQuery, type ResourcePin, type ResourceChange, type ResourceScope,
  type ResourceDetail, type ResourceItem,
} from "../api/personalResources";

const issue=(error:unknown)=>{
  if(error instanceof ApiError){
    if(error.status===409) return "工作区或资源已变化，请刷新后重试。";
    if(error.status===404) return "原来的版本已失效或不可见。";
    if(error.status===403||error.status===401) return "当前没有访问权限。";
    if(error.status===422||error.status===400) return "请检查筛选条件、名称或固定版本。";
  }
  return "暂时无法读取本机资源，请稍后重试。";
};
export type BatchAction = { action:"favorite_add"|"favorite_remove" } |
  { action:"collection_add"|"collection_remove"; name:string };
export type BatchStatus = { confirmed:number; state:"running"|"finished"|"stopped"|"rejected"|"unknown"; reason?:string };
export type BatchRequest = {
  pins:ResourcePin[]; action:BatchAction; signal:AbortSignal; progress:(report:BatchStatus)=>void;
};

type Directory={key:string;page:ResourcePage;requestLimit:number};
type Selection={pin:ResourcePin;visit:number;explicit:boolean};
type VisibleDetail={visit:number;key:string;data:ResourceDetail};

export function useResourceDirectory(active:boolean, query:ResourceQuery){
  const key=JSON.stringify(query);
  const [result,setResult]=useState<Directory>();
  const [detail,setDetail]=useState<VisibleDetail>();
  const [selection,setSelection]=useState<Selection>();
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const [loading,setLoading]=useState(false);
  const [writing,setWriting]=useState(false);
  const [refresh,setRefresh]=useState(0);
  const visit=useRef(0);
  const listEpoch=useRef(0);
  const opened=useRef(0);
  const writeLock=useRef(false);
  const selected=useRef<Selection>();
  const latest=useRef<Directory>();
  const previousWindow=useRef<{key:string;count:number;pin?:string}>();
  const revision=useRef(0);
  const scope=useRef<ResourceScope>();
  const page=active && result?.key===key?result.page:undefined;
  const current=useRef({active,key});
  const failedKey=useRef("");
  const queryRef=useRef(query);
  const close=useCallback(()=>{
    ++visit.current;
    selected.current=undefined;
    setSelection(undefined);
    setDetail(undefined);
  },[]);
  // A section switch can reuse the very same Core query (e.g. a custom view).
  // Explicit navigation ends its feedback, unlike a same-view readback.
  const leaveSelection=useCallback(()=>{close();setNotice("");},[close]);
  const reload=useCallback(()=>setRefresh(n=>n+1),[]);
  const choose=useCallback((pin:ResourcePin)=>{
    const target={pin,visit:++visit.current,explicit:true};
    failedKey.current="";
    selected.current=target;
    setError("");
    setNotice("");
    setSelection(target);
    setDetail(undefined);
  },[]);

  useLayoutEffect(()=>{
    queryRef.current=query;
    if(current.current.key!==key || current.current.active!==active)setNotice("");
    current.current={active,key};
  });

  const load=useCallback(async(more:boolean)=>{
    const {key,active}=current.current;
    if(!active) return;
    const ticket=++listEpoch.current;
    const valid=()=>ticket===listEpoch.current && current.current.active && current.current.key===key;
    const criteria=queryRef.current;
    const old=latest.current?.key===key ? latest.current : undefined;
    const saved=previousWindow.current?.key===key ? previousWindow.current : undefined;
    if(more && !old?.page.next_cursor) return;
    setLoading(true);
    setError("");
    try {
      const context=await readResourceScope();
      if(!valid()) return;
      const changed=scope.current && !sameScope(scope.current,context);
      if(changed) {
        close();
        latest.current=undefined;
        previousWindow.current=undefined;
        setResult(undefined);
        revision.current=0;
        setNotice("工作区已恢复或切换，已按当前权限重新读取。");
      }
      scope.current=context;
      const append=more && !changed ? old : undefined;
      const count=!append && !changed ? old?.page.items.length??saved?.count??0 : 0;
      const baseLimit=criteria.limit??40;
      // A replay starts at cursor=null, and every page (including a later
      // append) must use the same limit: Core binds the limit into the cursor.
      // Re-read the whole prior visible window under current permissions,
      // using at most Core's existing 100-row limit to reduce round trips.
      const requestLimit=append?.requestLimit??(count>baseLimit
        ? Math.max(baseLimit,Math.ceil(count/Math.ceil(count/100))) : baseLimit);
      const request={...criteria,limit:requestLimit};
      let next=await queryResources(context,{...request,cursor:append?.page.next_cursor??null});
      if(!valid())return;
      if(append){
        // A local "viewed" receipt may have advanced our revision without
        // changing this ordering. A different writer's marks require a replay.
        if(next.revision!==revision.current || next.total!==append.page.total || !next.items.length){
          reload();
          return;
        }
        next={...next,items:[...append.page.items,...next.items]};
      } else if(!changed) {
        while(next.next_cursor && next.items.length<count) {
          const moreRows=await queryResources(context,{...request,cursor:next.next_cursor});
          if(!valid())return;
          if(!moreRows.items.length || moreRows.revision!==next.revision)throw new ApiError(409,"刷新","incompatible");
          next={...moreRows,items:[...next.items,...moreRows.items]};
        }
      }
      if(new Set(next.items.map(row=>pinKey(row.pin))).size!==next.items.length || next.items.length>next.total)
        throw new ApiError(409,"刷新","incompatible");
      if(next.revision<revision.current){ if(valid()) reload(); return; }
      revision.current=next.revision;
      const found={key,page:next,requestLimit};
      latest.current=found;
      previousWindow.current=undefined;
      setResult(found);
      const existing=selected.current;
      const existingKey=existing && pinKey(existing.pin);
      // A membership write refreshes the active list without parking it.
      // Retire a removed row, but keep independent related-resource previews.
      const wasListed=existingKey && !append && (saved?.pin===existingKey ||
        old?.page.items.some(row=>pinKey(row.pin)===existingKey));
      if(existing && wasListed && !next.items.some(r=>pinKey(r.pin)===existingKey)){
        close();
        // Only mention a change if this window contains the same readable
        // object under another revision. A revoked or hidden row stays silent.
        if(next.items.some(row=>row.current && row.permissions.read && row.pin.kind===existing.pin.kind &&
          row.pin.id===existing.pin.id && row.pin.revision!==existing.pin.revision)){
          setNotice("所选资源的版本已变化，已保留筛选条件。请重新选择要查看的版本。");
        }
      } else if(existing && !more && !changed && !existing.explicit) {
        const resumed={...existing,visit:++visit.current};
        selected.current=resumed;
        setSelection(resumed);
      }
    } catch(reason) {
      if(!valid()) return;
      close();
      setResult(undefined);
      latest.current=undefined;
      previousWindow.current=undefined;
      setError(issue(reason));
      if(reason instanceof ApiError && reason.status===409 && failedKey.current!==key) {
        failedKey.current=key;
        reload();
      }
    } finally {if(valid())setLoading(false);}
  },[close,reload]);

  const suspend=useCallback(()=>{
    ++listEpoch.current;
    ++visit.current;
    if(selected.current)selected.current={...selected.current,explicit:false};
    // A parked panel may outlive both this grant and this restore epoch.
    // Keep only the window length and identity, never its rows or preview.
    const last=latest.current;
    if(last){
      const pin=selected.current && pinKey(selected.current.pin);
      previousWindow.current={key:last.key,count:last.page.items.length,
        pin:pin && last.page.items.some(r=>pinKey(r.pin)===pin)?pin:undefined};
    }
    latest.current=undefined;
    setResult(undefined);
    setDetail(undefined);
  },[]);

  useLayoutEffect(()=>{
    if(!active) {suspend();return;}
    void load(false);
    return ()=>{++listEpoch.current;};
  },[active,key,refresh,load,suspend]);

  const change=useCallback(async(action:ResourceChange)=>{
    if(writeLock.current || !current.current.active || !scope.current) return false;
    const context=scope.current;
    const expected=revision.current;
    const ticket=visit.current,key=current.current.key;
    const ownsFeedback=()=>ticket===visit.current && current.current.active && key===current.current.key;
    writeLock.current=true;
    setWriting(true);
    try {
      const receipt=await organizeResource(context,expected,action);
      if(!scope.current || !sameScope(receipt,scope.current)) return false;
      revision.current=Math.max(revision.current,receipt.revision);
      // A late receipt can change list membership, but must never replace a
      // newer notice, cancel its preview or navigate back to a saved query.
      const here=ownsFeedback();
      if(here && action.action!=="viewed"){
        setNotice(action.action==="view_save"?"已保存智能视图":action.action==="view_remove"?"已移除智能视图":
          action.action==="collection_add"?"已加入集合":action.action==="collection_remove"?"已移出集合":
          action.action==="favorite_add"?"已收藏":"已取消收藏");
        if(selected.current)selected.current={...selected.current,explicit:false};
      }
      if(current.current.active && (action.action!=="viewed" || queryRef.current.sort==="viewed_desc" || queryRef.current.view==="viewed"))reload();
      return here;
    } catch(reason){
      if(current.current.active && scope.current && sameScope(context,scope.current)){
        if(ownsFeedback()){
          setNotice(action.action==="viewed"?"最近查看未记录。"+issue(reason):issue(reason));
          close();
        }
        reload();
      }
      return false;
    } finally {
      writeLock.current=false;
      setWriting(false);
    }
  },[close,reload]);

  // Core accepts one versioned pin per write. Carry its receipt to the next
  // request and refresh once. A lost response must never trigger an automatic retry.
  const organizeMany=useCallback(async({pins,action,signal,progress}:BatchRequest)=>{
    const context=scope.current;
    const view=latest.current;
    const ticket=listEpoch.current;
    const valid=()=>!signal.aborted && current.current.active && ticket===listEpoch.current
      && scope.current===context && current.current.key===view?.key;
    const eligible=new Set(view?.page.items.filter(row=>row.permissions.organize).map(row=>pinKey(row.pin)));
    if(!context || !view || writeLock.current || !valid() || !pins.length ||
      !pins.every(pin=>eligible.delete(pinKey(pin)))){
      progress({state:"stopped",confirmed:0,reason:"列表已变化，请重新选择。"});
      return;
    }
    writeLock.current=true;
    setWriting(true);
    setNotice("");
    let confirmed=0;
    try {
      for(const pin of pins){
        if(!valid())return progress({state:"stopped",confirmed});
        const receipt=await organizeResource(context,revision.current,{...action,pin});
        confirmed++;
        if(scope.current && sameScope(scope.current,receipt))revision.current=Math.max(revision.current,receipt.revision);
        progress({state:"running",confirmed});
      }
      progress({state:"finished",confirmed});
    } catch(reason) {
      const rejected=reason instanceof ApiError && [400,401,403,404,409,422].includes(reason.status);
      progress({confirmed,state:rejected?"rejected":"unknown",reason:rejected?issue(reason):"未收到有效回执，请刷新核对后再决定是否重试。"});
    } finally {
      writeLock.current=false;
      setWriting(false);
      if(current.current.active && scope.current && sameScope(context,scope.current)){
        if(selected.current)selected.current={...selected.current,explicit:false};
        reload();
      }
    }
  },[reload]);

  const recheck=useCallback(async(pin:ResourcePin)=>{
    const context=scope.current;
    if(!context || !current.current.active) return;
    const ticket=visit.current;
    const valid=()=>ticket===visit.current && current.current.active && scope.current===context;
    try {
      const data=await previewResource(scopeOf(context),pin);
      if(!valid())return;
      return data;
    } catch(reason){
      if(valid()){
        close();
        setNotice(issue(reason));
        setResult(undefined);
        latest.current=undefined;
        reload();
      }
    }
  },[close,reload]);

  useEffect(()=>{
    if(!active || !selection || !page || visit.current!==selection.visit)return;
    let canceled=false;
    void recheck(selection.pin).then(data=>{
      if(canceled || !data || visit.current!==selection.visit)return;
      setDetail({visit:selection.visit,key,data});
    });
    return ()=>{canceled=true;};
  },[active,key,page,selection,recheck]);

  // A preview request is not a view. Record just once, after the selected
  // detail is painted by the active panel. Reloads, zoom and thumbnails do not count.
  useEffect(()=>{
    if(!active || !selection?.explicit || detail?.visit!==selection.visit || writing)return;
    const id=selection.visit;
    const observe=()=>{
      if(document.visibilityState==="hidden" || id!==visit.current || opened.current===id
        || !current.current.active || writeLock.current)return;
      opened.current=id;
      if(selected.current)selected.current={...selected.current,explicit:false};
      void change({action:"viewed",pin:selection.pin});
    };
    const frame=requestAnimationFrame(observe);
    document.addEventListener("visibilitychange",observe);
    return ()=>{cancelAnimationFrame(frame);document.removeEventListener("visibilitychange",observe);};
  },[active,selection,detail,writing,change]);

  const focusItem=(item:ResourceItem)=>choose(item.pin);
  const visible=active && selection && detail?.key===key && detail.visit===selection.visit ? detail.data:undefined;
  return {page,detail:visible,selected:selection?.pin,loading,error,notice,writing,
    loadMore:()=>void load(true),reload:()=>{suspend();reload();},close:leaveSelection,choose,focusItem,change,organizeMany,recheck};
}
