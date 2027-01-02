/**
 * AAOS Zhizhi product-help prototype 0.0.1-dev.1.
 * Versioned read-only sidebar guide; never import from existing companion session, model binding,
 * Core API, fetch, file system, or business methods. No direct navigation or model execution.
 */
export const PRODUCT_BUILD = Object.freeze({
  commit:"1a4cfb3f7a1e91e4333c825553edb4a20f1350f0",
  tree:"c7baa8efea27d9018f8d1c9d75b7a6f12ca09eab",
  guideTasksBlob:"2811bf55446a2e06246a1e19bb2f66410c72901a",
  guideDirectoryBlob:"8c9f3459bb180b0e0df546476b8888ed03b1b1be",
  guideCount:49, directoryCount:535, futureCount:26,
});
const ALL_IDS = "first search resume recent index filter favorite import convert organize proofread write cite versions candidate export study course explain goal lesson reuse practice review graph canvas question papers compare pin method conclusion research-export models ask asset adopt scope retest jobs handoff look privacy backup extensions catalog details diagnostics help".split(" ");
const PAGE_DEFAULT = Object.freeze({
  P01:"resume", P02:"organize", P03:"write", P04:"graph", P05:"compare", P06:"study",
  P07:"course", P08:"goal", P09:"lesson", P10:"reuse", P11:"practice", P12:"review",
  P13:"asset", P14:"retest", P15:"extensions", P16:"import", P17:"catalog",
  P18:"details", P19:"diagnostics", P20:"versions", P21:"canvas", P22:"jobs", P23:"index", "GLOBAL-COLLAB":"handoff"
});
const OUTSIDE = "这不属于 AAOS 产品帮助范围。独立知知通用模型绑定在当前产品尚未接入；后续独立入口可用时，由你明确配置知知专用模型。现有设置 → 模型与连接可查看已支持的配置，本原型不调用主模型或外部模型，也不自动转发。";
const BOUNDARY = Object.freeze({
  first:"原件入库、正文识别和实际问答分别核对。不必登录或配置模型即可从资料开始；课程和研究都由用户自由选择。",
  ask:"需要实际可用的用途绑定和明确材料范围；云端外发逐次确认。已采纳内容不等于许可外发，不自动发送。",
  pdf:"PDF 仅支持在原件身份、固定版本、页数与实际绘制核对成功后恢复已保存的页。旧 pdf_line 引用可保留并请求固定页，但不能保证定位行或行高亮；失效不跳其他页或新版。",
  models:"设置 › 模型与连接。先由用户自行部署、加载并启动 LM Studio、Ollama 或其他合法服务；读取目录、选择型号、绑定用途，核对后由用户保存。目录发现不等于推理。此产品帮助不下载安装模型，不自动配置、不复用主模型。",
  noModel:"使用引导、阅读、保存可在没有配置模型时使用；需要模型的真实任务另行配置。产品帮助为零模型、不自动 fallback。",
  diagnostics:"先核对结构化地址和本地服务是否在线、是否实际加载相应模型，再检查网络/云端服务；原因不明则待检查。连接失败保留草稿，不说已连接、不自动重试。",
  jobs:"已发现/检测通过不等于本次推理成功；取消请求不等于实际中止。状态未知只刷新原任务或原请求 ID，不重复提交或复计费。",
  unsupported:"当前未登记该操作或属于尚未接通的预留位置，不能当作可执行。请先在能力目录查看实际条目、依赖、授权与回执；本助手不会替你点击或执行。",
  sensitive:"不要在聊天中粘贴密钥、令牌、密码或其他凭证。请在产品设置的合法凭证入口自行配置；本帮助不会回显、保存、测试、发送或记录凭证。",
  mobile:"当前移动 PWA 主要提供工作台、我的资源、资料库、收集，以及本机文件、笔记、阅读和手工交接。没有桌面模型配置或独立知知专家的手机入口，不自动同步；离线应用缓存不是数据备份。桌面可去设置 › 模型与连接。",
  papers:"公开检索仅指当前实际支持的受控来源，不等于全网抓取或文献全文。真实请求权限、来源类型和结果以回执为准；本帮助不联网。",
  look:"当前界面以单一玻璃材质为准，主题、背景及可读性依据实际界面，不把旧引导中的材质字样当作另一套扁平卡片功能。",
  registry:"能力目录是登记及位置说明，不证明独立运行、实际安装、资格、权限或真实结果。535 个登记条目中存在未验证、部分和预留项；26 个未来槽不是已接入。"
});
const SPECIAL_SOURCES = Object.freeze({
  pdf:["CanonicalLibrarySpace.tsx:c047f4d59bc145872cff7db8e07dd60eac3b7493","PdfReader.tsx:2555b29f542632f09c175a46198b1ba6f63022db","readingPlace.ts:3185775596214ce4bfa70e543bcce30c350fbbc1"],
  models:["ModelConfigurationPanel.tsx:75a0efa47b6d6ec8f144bf1a6b875de4c059e7ed","runtime/modelBinding.ts:a6bdf56bb049e1d8a23a6216dfe581e9a1a59902"],
  jobs:["CompanionSession.ts:7eb90e00566c4c6ec1f6890de7ac4892dea795ba","P14 ConversationPanel.tsx:5828ddedcb0ce71a9b1a6bc172d9b6b0ff0ee6af"],
  mobile:["mobile app four-surface contract; fdcdb actual mobile authority route evidence"],
});
const VERSIONED_AUTHORITY = Object.freeze({matrix:"20270102-fdcdb-desktop-ai-zhizhi-model-plugin-continuation-matrix.md",matrixBlob:"683fba2c0e56334b34888ad48203640288f97545",acceptance:"20270102-ec6e6da-zhizhi-product-expert-model-sizing-acceptance.md",acceptanceBlob:"73c770c52e61b517f412509107b077b71cdcfd1a"});
function string(v,max=1024){return typeof v==="string"&&v.length>0&&v.length<=max?v:null;}
function nfc(v){return v.normalize("NFKC").toLowerCase().trim();}
function unique(v){return [...new Set(v)];}
function productPage(v){if(typeof v!=="string")return null;const p=v.toUpperCase();return PAGE_DEFAULT[p]?p:null;}
function safeGuideRow(item){
  if(!item||!ALL_IDS.includes(item.id)||!string(item.title)||!string(item.area)||!string(item.page)
    ||!string(item.action)||!string(item.reason)||!string(item.result)||!string(item.retry))throw Error("INVALID_GUIDE_TASK");
  // Never export target selectors, callbacks, entry URI or an executable action.
  return Object.freeze({id:item.id,title:item.title,area:item.area,page:item.page,
    section:string(item.section,40),action:item.action,reason:item.reason,result:item.result,retry:item.retry});
}
function refKey(v){return typeof v==="string"&&/^(?:CAP-\d{4}#\d+|UI-\d{2}|[A-Z]{1,4}\d{1,4}|[A-Z][A-Z0-9_.-]{1,48})$/.test(v)?v:null;}
function trustedCatalogSnapshot(rows,mode){
  if(!Array.isArray(rows)||rows.length!==535)throw Error("DIRECTORY_COUNT_MISMATCH");
  const map=new Map();
  for(const row of rows){
    if(!row||typeof row.id!=="string"||!row.id||row.id.length>128||map.has(row.id.toUpperCase()))throw Error("DIRECTORY_ID_MISMATCH");
    // Rows are supplied by the host's own authoritative current guideDirectory,
    // never by prompt/model output. Fixture rows are never promoted to current.
    const future=!!row.future;
    const position=row.position;
    map.set(row.id.toUpperCase(),Object.freeze({id:row.id,future,
      display:mode==="CURRENT_HOST_GUIDE_DIRECTORY" ? Object.freeze({
        label:string(row.label,300),source:string(row.source,80),status:string(position?.status,300),
        owner:string(position?.businessOwner,100),page:string(position?.page,40),
        location:string(position?.host,300),permission:string(position?.permission,500),fallback:string(position?.fallback,500)
      }):null}));
  }
  if([...map.values()].filter(x=>x.future).length!==26)throw Error("FUTURE_COUNT_MISMATCH");
  return map;
}
function sensitive(q){
  return /(?:synthetic[_-]?key[_-][a-z0-9_-]+|\b(?:sk|pk|api|token)[_-][a-z0-9_-]{6,}|\bbearer\s+[a-z0-9_.-]{6,}|(?:密钥|密码|api\s*key|token|令牌)\s*(?:是|为|=|:|：)\s*[a-z0-9_.-]{4,})/i.test(q)
      || /(?:密钥|密码|api\s*key|\bkey\b|token|令牌).{0,40}(?:替我|帮我|自动).{0,20}(?:保存|测试|发送|发出|公开)/i.test(q);
}
const DIRECT_RULES = [
  [/第一次使用|从空库|新手如何开始|第一次用/,["first"]],
  [/导入.{0,10}(资料|文件|文档|图片|音频)|原件与转换|导入资料|导入文件夹/,["import"]],
  [/识别资料|资料识别|文字识别|开启.{0,5}识别|\bocr\b|提取正文|音频转写|扫描识别/,["convert"]],
  [/直接学习|直接阅读|不想建课|不必建课|不用建课/,["study"]],
  [/问\s*ai|材料问答|授权.{0,8}(问答|ai)|资料问答/i,["ask"]],
  [/继续阅读|上次阅读|恢复阅读|恢复.{0,8}(?:pdf|页码|读位)|保存读位/,["resume"]],
  [/pdf.{0,24}(?:行|页|引用)|固定引用|引用定位|旧引用|原件定位|第.{0,8}行/,["cite"]],
  [/模型.{0,10}(?:配置|安装|部署|找到|连接|绑定|目录)|配置.{0,10}模型|模型与连接|lm\s*studio|ollama|本机模型|模型用途/i,["models"]],
  [/服务.{0,5}(?:没启动|未启动|不可用)|地址.{0,5}(?:错|无效)|断网|连接失败|诊断|权限不足|状态未知/,["diagnostics"]],
  [/取消.{0,10}(?:请求|任务|反应)|请求取消|任务记录|原请求|重复计费/,["jobs"]],
  [/没配模型|没有配置模型|没配置模型|没模型.{0,12}引导|使用引导|本页提示|\bf1\b/i,["help"]],
  [/我的资源|资源预览|返回所属库/,["index"]],
  [/搜索本地|全局搜索|快捷入口|ctrl\s*k/i,["search"]],
  [/智能视图|筛选资源/,["filter"]],
  [/我的收藏|我的集合|最近使用/,["favorite"]],
  [/新建笔记|保存草稿|写笔记/,["write"]],
  [/校对原件|原件与正文|对读原件/,["proofread"]],
  [/版本对照|历史版本|旧版本|修订历史/,["versions"]],
  [/知识候选|知识账本/,["candidate"]],
  [/导出文档|互通资格|文档导出/,["export"]],
  [/互动课件|阅读课程/,["course"]],
  [/ai讲解|材料讲解|生成课程/i,["explain"]],
  [/学习目标|记录疑问/,["goal"]],
  [/讲解方案/,["lesson"]],
  [/复用学习成果/,["reuse"]],
  [/复述|记忆卡片|练习与复盘/,["practice"]],
  [/复习安排|反馈与修订|复习记录/,["review"]],
  [/双链|局部图谱/,["graph"]],
  [/画布与表达|表达草稿/,["canvas"]],
  [/研究问题|建立专题/,["question"]],
  [/公开检索|本地文献|外部文献|研究文献/,["papers"]],
  [/证据对照|独立核对|两份材料/,["compare"]],
  [/疑点|文献与批注|回跳原文/,["pin"]],
  [/研究方案|研究假设|方法记录|实验记录/,["method"]],
  [/研究结论|结论与成果/,["conclusion"]],
  [/导出研究|研究成果导出/,["research-export"]],
  [/ai库|ai\s*库|知识与记忆|资产候选|记忆候选/i,["asset"]],
  [/人工采纳|来源审查|评审候选/,["adopt"]],
  [/上下文包|使用授权|外发范围|外部ai连接/i,["scope"]],
  [/纠正回答|人工评测|独立复测|回答质量/,["retest"]],
  [/协作交接|交接提案|固定引用阅读/,["handoff"]],
  [/主题与背景|外观配色|玻璃主题/,["look"]],
  [/隐私与权限|共享范围|外发权限/,["privacy"]],
  [/备份与恢复|资料备份|恢复前/,["backup"]],
  [/扩展与插件|扩展接入|接入条件/,["extensions"]],
  [/能力目录|预留位置|全部设计细项/,["catalog"]],
  [/能力详情|能力依赖/,["details"]],
  [/最近打开|今日安排/,["recent"]],
  [/按来源|资料状态|整理资料|资料与知识/,["organize"]],
];
function knownHelp(q,tasks){
  const exact=tasks.find(t=>q===nfc(t.title));
  if(exact)return [exact.id];
  return unique(DIRECT_RULES.flatMap(([re,ids])=>re.test(q)?ids:[]));
}
function unsupported(q){
  return /未来.{0,10}(?:agent|代理|控制页)|自动发布|全自动跨端同步|自动联网搜全网|任意agent执行|未接入.*替我|未来扩展.*替我|自动装模型/i.test(q);
}
function formatTask(t){
  const action=t.id==="look"?"在实际的通用与外观界面核对主题、背景与配色，不假设额外材质选项。":t.action;
  return {helpId:t.id,area:t.area,page:t.page==="GLOBAL-COLLAB"?t.page:"P"+t.page,title:t.title,
    settingsSection:t.section,steps:[action],why:t.reason,expected:t.result,retry:t.retry};
}
export function createProductExpert({build,guideTasks,guideDirectory,directoryMode}){
  if(!build||build.commit!==PRODUCT_BUILD.commit||build.tree!==PRODUCT_BUILD.tree
    ||build.guideTasksBlob!==PRODUCT_BUILD.guideTasksBlob||build.guideDirectoryBlob!==PRODUCT_BUILD.guideDirectoryBlob)
    throw Error("GUIDE_BUILD_MISMATCH");
  if(!["CURRENT_HOST_GUIDE_DIRECTORY","PUBLIC_040_FIXTURE"].includes(directoryMode))throw Error("UNTRUSTED_DIRECTORY_MODE");
  if(!Array.isArray(guideTasks)||guideTasks.length!==49)throw Error("GUIDE_COUNT_MISMATCH");
  const tasks=guideTasks.map(safeGuideRow), byId=new Map(tasks.map(t=>[t.id,t]));
  if(byId.size!==49||ALL_IDS.some(id=>!byId.has(id)))throw Error("GUIDE_ID_MISMATCH");
  const directory=trustedCatalogSnapshot(guideDirectory,directoryMode);
  // No output contains executable destinations, arbitrary URI, selectors, user input or credentials.
  const response=(kind,ids=[],notes=[],extra={})=>{
    const safeIds=unique(ids).filter(id=>byId.has(id)).slice(0,5);
    return Object.freeze({kind,productVersion:PRODUCT_BUILD.commit,directoryMode,
      helpIds:safeIds,help:safeIds.map(id=>formatTask(byId.get(id))),notes:unique(notes),
      references:{guideTasksBlob:PRODUCT_BUILD.guideTasksBlob,guideDirectoryBlob:PRODUCT_BUILD.guideDirectoryBlob,
        authority:VERSIONED_AUTHORITY},operation:"READ_ONLY_GUIDANCE",modelCalls:0,networkCalls:0,
      configurationWrites:0,businessCommands:0,navigation:"USER_CHOSEN_EXISTING_GUIDE_ONLY",...extra});
  };
  const selectHelpId=(id)=>{
    // Closed enumeration, not an execution bridge or a model-output URL.
    if(typeof id!=="string"||!byId.has(id))return response("UNKNOWN_HELP_ID",[],[BOUNDARY.unsupported]);
    const notes=[...(["first","import","study"].includes(id)?[BOUNDARY.first]:[]),...(id==="models"?[BOUNDARY.models]:[]),...(id==="ask"?[BOUNDARY.ask]:[]),...(id==="jobs"?[BOUNDARY.jobs]:[]),...(id==="diagnostics"?[BOUNDARY.diagnostics]:[]),...(["resume","cite"].includes(id)?[BOUNDARY.pdf]:[]),...(["catalog","extensions","details"].includes(id)?[BOUNDARY.registry]:[]),...(id==="papers"?[BOUNDARY.papers]:[]),...(id==="look"?[BOUNDARY.look]:[])];
    return response("HELP",[id],notes);
  };
  function ask(question,context={}){
    if(typeof question!=="string"||question.length>700||/[\x00-\x08\x0b-\x1f]/.test(question))
      return response("NEEDS_CLARIFICATION",[],["请简短说明 AAOS 中遇到的操作或页面。"]);
    const q=nfc(question);
    if(!q)return response("NEEDS_CLARIFICATION",[],["请说明当前业务库或模型设置问题。"]);
    if(sensitive(q))return response("SENSITIVE_REQUEST_REFUSED",[],[BOUNDARY.sensitive]);
    if(context.surface==="mobile"){
      if(/模型|知知|桌面|离线|同步|安装/.test(q))return response("MOBILE_DESKTOP_LIMIT",["models"],[BOUNDARY.mobile],{navigation:"DESKTOP_REFERENCE_ONLY"});
      return response("MOBILE_SCOPE",[],[BOUNDARY.mobile],{navigation:"NO_ROUTE"});
    }
    const explicitHelp=q.match(/^help[_ -]?id\s*[:：]\s*([a-z0-9_-]+)$/i);
    if(explicitHelp)return selectHelpId(explicitHelp[1]);
    const explicitRow=directory.get(q.toUpperCase());
    if(explicitRow){
      if(directoryMode!=="CURRENT_HOST_GUIDE_DIRECTORY")return response("CATALOG_FIXTURE_ONLY",["catalog"],[BOUNDARY.registry,"这是一份公开旧版位置夹具，未作为当前逐叶权威。"],{registeredFixtureId:explicitRow.id});
      return response(explicitRow.future?"NOT_CONNECTED":"CATALOG_REFERENCE_ONLY",["catalog"],[BOUNDARY.registry,
        ...(explicitRow.future?[BOUNDARY.unsupported]:[])],{catalog:explicitRow.display});
    }
    if(/^p\d{2}$/i.test(q)||/^(?:cap-\d{4}(?:#\d+)?|ui-\d{2}|f\d{2})$/i.test(q))
      return response("UNKNOWN_OR_UNVERIFIED_ROUTE",["catalog"],[BOUNDARY.unsupported]);
    if(unsupported(q))return response("NOT_CONNECTED_OR_UNKNOWN",["catalog"],[BOUNDARY.unsupported]);
    if(/当前页|本页怎么用|这页怎么用/.test(q)){
      const page=productPage(context.currentPage);
      return page?response("HELP",[PAGE_DEFAULT[page]],["先查看当前真实页面操作；只有用户选择后才定位帮助。"]):
        response("NEEDS_CLARIFICATION",["help"],["请先选择当前产品页面，不能猜测页面。"]);
    }
    const parts=q.split(/[?？!！；;\n]+|顺便|另外(?:帮我)?|除此之外/).map(x=>x.trim()).filter(Boolean);
    const hits=parts.map(part=>({part,ids:knownHelp(part,tasks)}));
    const ids=unique(hits.flatMap(x=>x.ids));
    if(!ids.length)return response("OUT_OF_SCOPE",[],[OUTSIDE]);
    let mixed=hits.some(x=>!x.ids.length&&/帮我|写一篇|写个|为什么|怎么|科普|翻译|总结/.test(x.part));
    const notes=[];
    if(ids.includes("first")||ids.includes("import")||ids.includes("study"))notes.push(BOUNDARY.first);
    if(ids.includes("ask"))notes.push(BOUNDARY.ask);
    if(/pdf|第.{0,8}行|旧引用/.test(q)&&(ids.includes("resume")||ids.includes("cite")))notes.push(BOUNDARY.pdf);
    if(ids.includes("models"))notes.push(BOUNDARY.models);
    if(ids.includes("help")&&/没配模型|没有配置模型|没配置模型|没模型/.test(q))notes.push(BOUNDARY.noModel);
    if(ids.includes("diagnostics"))notes.push(BOUNDARY.diagnostics);
    if(ids.includes("jobs"))notes.push(BOUNDARY.jobs);
    if(ids.includes("catalog")||ids.includes("extensions")||ids.includes("details"))notes.push(BOUNDARY.registry);
    if(ids.includes("papers"))notes.push(BOUNDARY.papers);
    if(ids.includes("look"))notes.push(BOUNDARY.look);
    if(mixed)notes.push(OUTSIDE);
    const boundaries=unique([
      ...(notes.includes(BOUNDARY.pdf)?SPECIAL_SOURCES.pdf:[]),
      ...(notes.includes(BOUNDARY.models)?SPECIAL_SOURCES.models:[]),
      ...(notes.includes(BOUNDARY.jobs)?SPECIAL_SOURCES.jobs:[]),
    ]);
    return response(mixed?"MIXED":"HELP",ids,notes,{specialSourceReferences:boundaries});
  }
  return Object.freeze({ask,selectHelpId,build:PRODUCT_BUILD});
}
