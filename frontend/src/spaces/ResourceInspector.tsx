import { useEffect, useState } from "react";
import { ArrowUpRight, BookOpen, ChevronLeft, FolderPlus, Maximize2, Star, X } from "lucide-react";
import { AaosButton as Button, AaosDialog, AaosField } from "../design-system/AaosPrimitives";
import { AaosSelect } from "../design-system/AaosSelect";
import { coreCommand } from "../api/core";
import type { OriginalDto } from "../api/generated/core-contract";
import { verifiedOriginal } from "../presentation/exchangeProof";
import { pinKey, type ResourceDetail, type ResourceItem, type ResourcePin } from "../api/personalResources";
import { categoryHint, dateText, grantLabel, itemTitle, kindIcon, kindLabel, libraries, scopeLabel, stateLabel } from "./resourceLabels";
import { dedicatedRecord } from "../presentation/personalAssetVisit";
import { findUiPage, uiEntryForPage } from "../presentation/uiPages";
import type { Save } from "./ResourceTools";

function useImage(item:ResourceItem){
  const [image,setImage]=useState<{src:string;key:string}>();
  const [error,setError]=useState("");
  const key=pinKey(item.pin);
  const {id,revision,kind}=item.pin;
  const supported=kind==="source" && item.category==="image" && /^(png|jpg|jpeg|webp|gif|avif)$/.test(item.format);
  useEffect(()=>{
    setImage(undefined);setError("");
    if(!supported)return;
    let canceled=false;
    let url="";
    void coreCommand<OriginalDto>("source_original",{source_id:id}).then(async original=>{
      if(canceled)return;
      const bytes=await verifiedOriginal({source_id:id,sha256:revision},original);
      if(canceled)return;
      if(!/^image\/(png|jpeg|webp|gif|avif)$/.test(original.media_type))throw new Error("format");
      url=URL.createObjectURL(new Blob([new Uint8Array(bytes)],{type:original.media_type}));
      setImage({src:url,key});
    }).catch(()=>{if(!canceled)setError("图片暂时无法预览，请核对原件。");});
    return ()=>{canceled=true;if(url)URL.revokeObjectURL(url);};
  },[key,id,revision,supported]);
  return {src:image?.key===key?image.src:undefined,error,supported,failed:()=>setError("图片解码失败，请在原位置核对。")};
}

export function Organization({item,collections,writing,save}:{
  item:ResourceItem;collections:string[];writing:boolean;save:Save;
}){
  const [name,setName]=useState("");
  const [picked,setPicked]=useState("");
  const current=picked||name.trim();
  const already=item.collections.includes(current);
  return <section className="resource-organize" aria-label="管理集合" data-context-surface="resource-collections" data-context-identity={pinKey(item.pin)}>
    <p className="resource-muted">集合只保存此版本的引用，不复制资源。</p>
    {item.collections.length>0 && <div className="resource-memberships">
      {item.collections.map(value=><div key={value}><span>{value}</span> <Button variant="ghost" data-context-command="remove" data-context-confirm={"仅从“"+value+"”移出此固定版本，保留原件。"} disabled={writing||!item.permissions.organize}
        title={"移出集合“"+value+"”"} aria-label={"移出集合“"+value+"”"}
        onClick={()=>void save({action:"collection_remove",name:value,pin:item.pin})}>移出集合</Button></div>)}
    </div>}
    <form onSubmit={async e=>{
      e.preventDefault();
      if(!item.permissions.organize||!current||already||writing)return;
      if(await save({action:"collection_add",pin:item.pin,name:current})){setName("");setPicked("");}
    }}>
      {!!collections.length && <AaosSelect label="选择集合" options={[{value:"*",label:"新建集合"},
        ...collections.map(value=>({value:"c:"+value,label:value}))]} value={picked?"c:"+picked:"*"}
        onValueChange={value=>setPicked(value==="*"?"":value.slice(2))}/>}
      {!picked && <AaosField label="新集合名称" maxLength={80} placeholder="例如，品牌研究" value={name} onChange={e=>setName(e.target.value)}/>}
      <Button type="submit" data-context-command={picked?"collection":undefined} data-context-label={"加入集合“"+picked+"”"} data-context-reason={already?"此版本已在集合中":"当前无法整理"} disabled={!current||already||writing||!item.permissions.organize}><FolderPlus size={16}/>{already?"已在集合中":"加入集合"}</Button>
    </form>
  </section>;
}

export function ResourceInspector({data,collections,save,writing,close,select,previous,goBack,open,readFixed,original,recheck,entryLabel,pageOnly}:{
  data:ResourceDetail;collections:string[];save:Save;writing:boolean;close:()=>void;select:(pin:ResourcePin)=>void;
  previous:boolean;goBack:()=>void;open:(item:ResourceItem,origin:HTMLButtonElement)=>void;
  readFixed?:(item:ResourceItem)=>void;original?:(item:ResourceItem)=>void;
  recheck:(pin:ResourcePin)=>Promise<ResourceDetail|undefined>;entryLabel?:string;pageOnly?:boolean;
}){
  const {item,related}=data;
  const [full,setFull]=useState(false);
  const [organize,setOrganize]=useState(false);
  const [fullItem,setFullItem]=useState<ResourceItem>();
  const image=useImage(item);
  const Icon=kindIcon(item.category);
  const key=pinKey(item.pin);
  const accurate=fullItem && pinKey(fullItem.pin)===key ? fullItem:item;
  const fixedDocument=item.pin.kind==="document" && item.version!==null && Number.isSafeInteger(item.version) && item.version>0
    && new RegExp("^"+item.version+":[a-f0-9]{64}$").test(item.pin.revision);
  const fixedKnowledge=item.pin.kind==="knowledge" && !!item.pin.id && item.pin.id===item.pin.revision;
  const canRead=readFixed && item.permissions.read && (fixedKnowledge||fixedDocument) && !dedicatedRecord(item)
    && item.status!=="withdrawn";
  const sourceVersion=item.source_revision && /^[a-f0-9]{64}$/.test(item.source_revision) ? item.source_revision:undefined;
  const source=sourceVersion && related.find(row=>row.relation==="original" && row.pin.kind==="source" &&
    row.pin.id===item.source_id && row.pin.revision===sourceVersion);
  // Research indexes both documents and conversion output. The destination
  // follows the existing navigation, while the directory keeps its owner.
  const destination=uiEntryForPage(item.page),page=findUiPage(item.page);
  const crossLibrary=destination && page && destination.label!==libraries[item.library]?.replaceAll(" ","");
  const content=(row:ResourceItem)=>{
    if(image.supported){
      if(image.error)return <p role="alert">{image.error}</p>;
      if(image.src)return <img src={image.src} alt={itemTitle(row)} onError={image.failed}/>;
      return <p role="status">正在读取图片…</p>;
    }
    const text=row.pin.kind==="anchor"?row.summary:(row.detail || row.summary);
    return <>
      {!row.detail && <Icon className="resource-placeholder-icon" size={44} aria-hidden/>}
      {text && <p className="resource-text">{text}</p>}
      {!row.detail && <p className="resource-muted">{row.preview==="original"?"完整原件不在此预览。":text?"资源摘要":"暂无可预览正文"}</p>}
    </>;
  };
  return <aside className="resource-inspector" aria-label="资源详情" key={key} data-context-surface="resource-inspector" data-context-identity={key} data-context-disabled={!item.permissions.read}>
    <div className="resource-side-title">
      {previous && <Button aria-label="返回上一份资源" title="返回上一份资源" onClick={goBack}><ChevronLeft size={16}/></Button>}
      <span>{categoryHint(item)}</span>
      <Button data-context-command="inspect" aria-label="全屏预览" title="全屏预览" onClick={async()=>{
        const fresh=await recheck(item.pin);
        if(fresh){setFullItem(fresh.item);setFull(true);}
      }}><Maximize2 size={16}/></Button>
      <Button aria-label="关闭预览" title="关闭预览" onClick={close}><X size={18}/></Button>
    </div>
    <h3 data-context-copy={item.title?"复制标题":undefined}>{itemTitle(item)}</h3>
    <div className="resource-actions">
      {entryLabel && <Button variant="primary" data-context-command="open" data-context-label={entryLabel} onClick={e=>open(item,e.currentTarget)}>
        <ArrowUpRight size={16}/>{entryLabel}
      </Button>}
      {canRead && <Button data-context-command="read" data-context-label="查看固定版本" onClick={()=>readFixed(item)}><BookOpen size={16}/>固定版本</Button>}
      {item.source_id && item.source_revision && /^[a-f0-9]{64}$/.test(item.source_revision) && item.pin.kind!=="source" && original && <Button data-context-command="source" onClick={()=>original(item)}>查看原件</Button>}
      {item.permissions.organize && <>
        <Button data-context-command="favorite" data-context-reason="正在整理此版本" aria-pressed={item.favorite} disabled={writing} onClick={()=>void save({action:item.favorite?"favorite_remove":"favorite_add",pin:item.pin})}>
          <Star size={16} fill={item.favorite?"currentColor":"none"}/>{item.favorite?"取消收藏":"收藏"}</Button>
        <Button data-context-command="collection" data-context-label={organize?"收起集合管理":"管理此版本的集合"} aria-expanded={organize} onClick={()=>setOrganize(value=>!value)}>
          <FolderPlus size={16}/>{item.collections.length?"管理集合":"加入集合"}</Button>
      </>}
    </div>
    {!entryLabel && item.current && <p className="resource-muted">保留预览 · 尚无已核对的直接业务入口</p>}
    {organize && item.permissions.organize && <Organization item={item} collections={collections} writing={writing} save={save}/>}
    {!item.current && <p>这是保留的历史版本，不会自动切换到新版。</p>}
    <dl className="resource-meta">
      <div><dt>{crossLibrary?"索引归属":"归属"}</dt><dd>{libraries[item.library]}</dd></div>
      <div><dt>状态</dt><dd>{stateLabel(item.status)}</dd></div>
      {crossLibrary && <div className="resource-meta-wide"><dt>关联页面</dt><dd>
        {destination.label} · {page.label} · {!entryLabel?"仅可预览本条":pageOnly?"仅打开页面":"核对版本后定位"}
      </dd></div>}
      <div><dt>更新</dt><dd>{dateText(item.updated_at)}</dd></div>
      <div><dt>AI 使用</dt><dd>{grantLabel(item.ai_status)}{item.ai_scope && " · "+scopeLabel(item.ai_scope)}</dd></div>
      {item.source_id && <div className="resource-meta-wide"><dt>原件</dt><dd>
        {source && itemTitle(source)+" · "}{sourceVersion?"固定版本 "+sourceVersion.slice(0,8):"版本待核实"}
      </dd></div>}
      {item.tags.length>0 && <div className="resource-meta-wide"><dt>标签</dt><dd>{item.tags.join("、")}</dd></div>}
    </dl>
    {related.length>0 && <details className="resource-links">
      <summary>关联资源 · {related.length}</summary>
      {related.map(row=><button type="button" key={pinKey(row.pin)} data-context-surface="related-item" data-context-identity={pinKey(row.pin)} data-context-command="open" data-context-label="查看关联资源" onClick={()=>select(row.pin)}>
        <span data-context-copy={row.title?"复制关联资源标题":undefined}>{itemTitle(row)}</span>
        <small>{[...new Set([({original:"原件",derived:"派生",reference:"引用",same_source:"同一原件"})[row.relation],
          kindLabel(row.category)])].join(" · ")}{row.version && " · 版本 "+row.version}</small>
      </button>)}
    </details>}
    <div className="resource-preview-content">{content(item)}</div>
    <AaosDialog title={itemTitle(accurate)} description={categoryHint(accurate)} material="floating"
      contentClassName="resource-fullscreen" open={full} onOpenChange={setFull}>
      <div className="resource-preview-content">{content(accurate)}</div>
      <Button onClick={()=>setFull(false)}>退出全屏</Button>
    </AaosDialog>
  </aside>;
}
