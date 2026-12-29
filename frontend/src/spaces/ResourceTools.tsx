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

export function ResourceTools({criteria:c,update,page,grid,setGrid,size,setSize,reload,loading,save,writing,selection}:{
  criteria:Criteria;update:(next:Criteria)=>void;page?:ResourcePage;grid:boolean;setGrid:(value:boolean)=>void;
  size:number;setSize:(size:number)=>void;reload:()=>void;loading:boolean;save:Save;writing:boolean;selection:ReactNode;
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
      <label className="resource-search">
        <Search size={18} aria-hidden/>
        <input type="search" aria-label="搜索我的资源" placeholder="搜索标题、正文或标签"
          maxLength={256} value={f.q??""} onChange={e=>field({q:e.target.value})}/>
      </label>
      <Button aria-expanded={filters} onClick={()=>setFilters(v=>!v)}><SlidersHorizontal size={16} aria-hidden/>筛选{count>0?" · "+count:""}</Button>
      <AaosSelect<ResourceSort> label="排序" showLabel={false} value={c.sort} options={sortChoices}
        onValueChange={sort=>change({sort})}/>
      <Button aria-pressed={c.group} onClick={()=>change({group:!c.group})}><Group size={16} aria-hidden/>按来源</Button>
      {selection}
      <GlassSegments aria-label="显示方式" className="resource-mode">
        <button type="button" title="列表" aria-label="列表" aria-pressed={!grid} onClick={()=>setGrid(false)}><List size={18}/></button>
        <button type="button" title="网格" aria-label="网格" aria-pressed={grid} onClick={()=>setGrid(true)}><LayoutGrid size={17}/></button>
      </GlassSegments>
      {grid && <label className="resource-scale">大小<input aria-label="缩略图大小" type="range" min={144} max={288} step={12}
        value={size} onChange={e=>setSize(Number(e.target.value))}/></label>}
      <Button className="resource-icon" title="刷新资源" aria-label="刷新资源" disabled={loading} onClick={reload}><RefreshCw size={16}/></Button>
    </Toolbar>
    {c.section==="recent" && <GlassSegments className="resource-recents" aria-label="最近使用方式">
      {(["created_desc","updated_desc","viewed_desc"] as const).map((sort,i)=>
        <button key={sort} type="button" aria-pressed={sort===c.sort}
          onClick={()=>change({sort})}>{["最近添加","最近更新","最近查看"][i]}</button>)}
    </GlassSegments>}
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
      <Facet label="归属库" values={Object.keys(libraries)} value={f.library} text={k=>libraries[k]}
        choose={library=>field({library:library as ResourceFilter["library"]})}/>
      <Facet label="资源类型" values={facets?.categories??[]} value={f.category} text={kindLabel} choose={category=>field({category})}/>
      <Facet label="格式" values={facets?.formats??[]} value={f.format} text={formatLabel} choose={format=>field({format})}/>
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
