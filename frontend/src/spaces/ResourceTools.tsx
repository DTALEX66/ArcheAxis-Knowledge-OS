import { useState, type ReactNode } from "react";
import { BookmarkPlus, Group, LayoutGrid, List, RefreshCw, Search, SlidersHorizontal, X } from "lucide-react";
import { AaosSelect } from "../design-system/AaosSelect";
import { AaosButton as Button, AaosDialog, AaosField } from "../design-system/AaosPrimitives";
import { GlassSegments } from "../design-system/GlassSurface";
import { Toolbar } from "../design-system/shell";
import type { ResourceChange, ResourceFilter, ResourcePage, ResourceSort } from "../api/personalResources";
import { formatLabel, grantLabel, kindLabel, libraries, sortChoices, stateLabel } from "./resourceLabels";

export type ResourceSection="all"|"recent"|"favorites"|"collections"|"smart";
export type Criteria={
  section:ResourceSection;collection:string;smart:string;filter:ResourceFilter;sort:ResourceSort;group:boolean;
};
export const initialCriteria:Criteria={section:"all",collection:"",smart:"",filter:{},sort:"updated_desc",group:false};
export type Save=(change:ResourceChange)=>Promise<boolean>;

function Facet({label,value,values,text,choose}:{
  label:string;value?:string;values:string[];text?:(value:string)=>string;choose:(next:string)=>void;
}){
  const options=[{value:"*",label:"不限"},...[...new Set([...values,value??""])].filter(Boolean)
    .map(code=>({value:"v:"+code,label:text?text(code):code}))];
  return <AaosSelect label={label} value={value?"v:"+value:"*"} options={options} onValueChange={key=>choose(key==="*"?"":key.slice(2))}/>;
}

export function ResourceViewTools({grid,setGrid,size,setSize,reload,loading,selection}:{
  grid:boolean;setGrid:(value:boolean)=>void;size:number;setSize:(size:number)=>void;
  reload:()=>void;loading:boolean;selection:ReactNode;
}){
  return <Toolbar className="resource-view-actions" label="资源视图">
      {selection}
      <GlassSegments aria-label="显示方式" className="resource-mode">
        <button type="button" data-context-command={grid?"view":undefined} data-context-label="切换为列表" title="列表" aria-label="列表" aria-pressed={!grid} onClick={()=>setGrid(false)}><List size={18}/></button>
        <button type="button" data-context-command={grid?undefined:"view"} data-context-label="切换为网格" title="网格" aria-label="网格" aria-pressed={grid} onClick={()=>setGrid(true)}><LayoutGrid size={17}/></button>
      </GlassSegments>
      {grid && <label className="resource-scale">大小<input aria-label="缩略图大小" type="range" min={144} max={288} step={12}
        value={size} onChange={e=>setSize(Number(e.target.value))}/></label>}
      <Button data-context-command="refresh" data-context-reason="正在刷新资源" className="resource-icon" title="刷新资源" aria-label="刷新资源" disabled={loading} onClick={reload}><RefreshCw size={16}/></Button>
  </Toolbar>;
}

export function ResourceTools({criteria:c,update,page,save,writing}:{
  criteria:Criteria;update:(next:Criteria)=>void;page?:ResourcePage;save:Save;writing:boolean;
}){
  const [filters,setFilters]=useState(false);
  const [saving,setSaving]=useState(false);
  const [name,setName]=useState("");
  const {filter:f}=c;
  const facets=page?.facets;
  const change=(patch:Partial<Criteria>)=>update({...c,smart:"",...patch});
  const field=(patch:ResourceFilter)=>change({filter:{...f,...patch}});
  const count=Object.entries(f).filter(([key,value])=>value && key!=="q").length;
  const view=page?.views.find(item=>item.name===c.smart);
  const chooseView=(value:string)=>{
    const item=page?.views.find(v=>v.name===value);
    if(item)change({smart:value,sort:item.sort,group:item.group_by_source,filter:item.filter});
    else change({smart:"",sort:"updated_desc",filter:{},group:false});
  };
  const duplicate=!!page?.views.some(item=>item.name===name.trim());
  const choices=page?.collections??[];
  return <>
    <Toolbar className="resource-tools" label="资源浏览工具">
      <GlassSegments aria-label="归属库" className="resource-library-tabs">
        {["",...Object.keys(libraries)].map(key=><button type="button" key={key}
          aria-pressed={key===(f.library??"")} onClick={()=>field({library:key as ResourceFilter["library"]})}>
          {libraries[key]??"全部"}
        </button>)}
      </GlassSegments>
      <label className="resource-search">
        <Search size={18} aria-hidden/>
        <input type="search" data-context-command="search" aria-label="搜索我的资源" placeholder="搜索标题、正文或标签"
          maxLength={256} value={f.q??""} onChange={e=>field({q:e.target.value})}/>
      </label>
      <Button className="resource-filter-button" title={filters?"收起筛选":"筛选"} data-context-command="filter" data-context-label={filters?"收起筛选":"筛选资源"} aria-expanded={filters} onClick={()=>setFilters(v=>!v)}><SlidersHorizontal size={16} aria-hidden/>筛选{count>0?" · "+count:""}</Button>
      <AaosSelect label="格式" showLabel={false} value={f.format?"v:"+f.format:"*"}
        options={[{value:"*",label:"所有格式"},...[...new Set([...(facets?.formats??[]),f.format??""])].filter(Boolean)
          .map(code=>({value:"v:"+code,label:formatLabel(code)}))]}
        onValueChange={key=>field({format:key==="*"?"":key.slice(2)})}/>
      <AaosSelect<ResourceSort> contextCommand="sort" label="排序" showLabel={false} value={c.sort} options={sortChoices}
        onValueChange={sort=>change({sort})}/>
      <Button className="resource-grouping" aria-label="按来源" title="按来源分组" data-context-command="view" data-context-label={c.group?"取消来源分组":"按来源分组"} aria-pressed={c.group} onClick={()=>change({group:!c.group})}><Group size={16} aria-hidden/><span>按来源</span></Button>
    </Toolbar>
    {c.section==="collections" && <Toolbar label="选择我的集合" className="resource-view-bar">
      {!!choices.length && <AaosSelect label="集合" value={c.collection||choices[0]}
        options={choices.map(value=>({value,label:value}))} onValueChange={collection=>change({collection})}/>}
      <span>移出集合会保留原件。</span>
    </Toolbar>}
    {c.section==="smart" && <Toolbar label="选择智能视图" className="resource-view-bar">
      <AaosSelect label="已保存的视图" value={c.smart?"v:"+c.smart:"*"} options={[{value:"*",label:"自定义筛选"},
        ...(page?.views??[]).map(({name})=>({value:"v:"+name,label:name}))]}
        onValueChange={key=>chooseView(key==="*"?"":key.slice(2))}/>
      {view && <Button disabled={writing} onClick={async()=>{
        if(await save({action:"view_remove",name:view.name}))chooseView("");
      }}>移除这个视图</Button>}
      <Button disabled={!page||writing} onClick={()=>{setName("");setSaving(true);}}><BookmarkPlus size={16}/>保存为智能视图</Button>
    </Toolbar>}
    {filters && <section className="resource-filters" aria-label="组合筛选">
      <Facet label="资源类型" values={facets?.categories??[]} value={f.category} text={kindLabel} choose={category=>field({category})}/>
      <Facet label="标签" values={facets?.tags??[]} value={f.tag} choose={tag=>field({tag})}/>
      <Facet label="状态" values={facets?.statuses??[]} value={f.status} text={stateLabel} choose={status=>field({status})}/>
      <Facet label="AI 使用权" values={facets?.ai_statuses??[]} value={f.ai_status} text={grantLabel} choose={ai_status=>field({ai_status})}/>
      <label>更新自（UTC）<input aria-label="更新自" type="date" value={f.from??""} max={f.to||undefined} onChange={e=>field({from:e.target.value})}/></label>
      <label>更新至（UTC）<input aria-label="更新至" type="date" value={f.to??""} min={f.from||undefined} onChange={e=>field({to:e.target.value})}/></label>
      <div className="resource-filter-actions">
        <Button onClick={()=>change({filter:{q:f.q}})}>清空筛选</Button>
        {c.section!=="smart" && <Button disabled={!page||writing} onClick={()=>{setName("");setSaving(true);}}>保存为智能视图</Button>}
        <Button variant="ghost" onClick={()=>setFilters(false)}>收起</Button>
      </div>
    </section>}
    {!filters && count>0 && <div className="resource-filter-tags">
      {Object.entries(f).filter(([k,v])=>v && k!=="q").map(([k,v])=>
        <span key={k}>{k==="category"?kindLabel(v):k==="format"?formatLabel(v):k==="status"?stateLabel(v):k==="library"?libraries[v]:
          k==="ai_status"?grantLabel(v):k==="from"?"从 "+v:k==="to"?"至 "+v:v}</span>)}
      <Button variant="ghost" onClick={()=>change({filter:{q:f.q}})}><X size={15}/>清空筛选</Button>
    </div>}
    <AaosDialog title="保存为智能视图" description="保存本次搜索、筛选、排序与来源分组。以后打开时，会重新查找符合条件的全部资源。"
      material="floating" open={saving} onOpenChange={setSaving}>
      <form className="resource-name-form" onSubmit={async e=>{
        e.preventDefault();
        const value=name.trim();
        if(!value||duplicate||writing)return;
        if(await save({action:"view_save",name:value,filter:f,sort:c.sort,group_by_source:c.group})){
          setSaving(false);update({...c,section:"smart",smart:value,collection:""});
        }
      }}>
        <AaosField maxLength={80} label="视图名称" value={name} error={duplicate?"已有同名视图，请换个名称。":undefined}
          onChange={e=>setName(e.target.value)} required/>
        <Button onClick={()=>setSaving(false)}>取消</Button>
        <Button type="submit" variant="primary" disabled={!name.trim()||duplicate||writing}>保存视图</Button>
      </form>
    </AaosDialog>
  </>;
}
