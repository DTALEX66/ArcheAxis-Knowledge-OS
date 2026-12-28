import { BookOpen, Boxes, Brain, ClipboardCheck, CodeXml, File, FileImage, FileText, Files,
  FlaskConical, Globe, GraduationCap, Headphones, Layers3, Lightbulb, Link2, Network,
  NotebookPen, Palette, Presentation, ScrollText, ShieldCheck, Video, type LucideIcon } from "lucide-react";
import type { ResourceItem, ResourceSort } from "../api/personalResources";

export const libraries:Record<string,string>={materials:"资料库",learning:"学习库",research:"研究库",ai:"AI 库"};
const kinds:Record<string,[string,LucideIcon]>={
  original:["原件",File],web:["网页",Globe],image:["图片",FileImage],audio:["音频",Headphones],video:["视频",Video],
  transform:["转换结果",ScrollText],citation:["引用",Link2],knowledge:["知识",BookOpen],experience:["经验",Lightbulb],
  note:["笔记",NotebookPen],document:["文档",FileText],collection:["集合文档",Files],research:["研究主题",FlaskConical],
  result:["研究成果",FlaskConical],check:["核对记录",ClipboardCheck],graph:["图谱",Network],canvas:["画布",Palette],
  experiment:["实验",FlaskConical],course:["课程",GraduationCap],courseware:["课件",Presentation],classroom:["课堂",Presentation],
  plan:["学习计划",NotebookPen],progress:["学习进度",GraduationCap],outline:["大纲",FileText],question:["题目",BookOpen],
  assessment:["测评题目",ClipboardCheck],card:["复习卡片",Layers3],activity:["学习活动",GraduationCap],
  teaching:["学习记录",BookOpen],memory:["记忆",Brain],context_package:["知识包",Boxes],rule:["规则",ClipboardCheck],
  skill:["技能",CodeXml],rubric:["评测标准",ClipboardCheck],authorization:["授权记录",ShieldCheck],
  correction:["纠正成果",Lightbulb],inspiration:["灵感",Lightbulb],
};
const states:Record<string,string>={
  saved:"已保存",recorded:"已记录",unindexed:"未索引",unparsed:"未解析",processing:"处理中",failed:"处理失败",
  converted:"已转换",pending:"待处理",candidate:"待核对",accepted:"已接纳",adopted:"已采用",rejected:"未采纳",
  disputed:"有争议",deprecated:"已废弃",superseded:"已被替代",expired:"已过期",stale:"来源有更新",
  withdrawn:"已撤回",historical:"历史版本",granted:"已授权",revoked:"已撤销",active:"有效",unknown:"待核实",
  current:"当前版本",unavailable:"暂不可用",completed:"已完成",running:"进行中",succeeded:"已完成",
  unverified:"未核实",faithful:"保真",mismatch:"不一致",passed:"通过",supported:"有支持",refuted:"已反驳",
  original_unclear:"原件不清",conflicting:"资料冲突",uncertain:"不确定",draft:"草稿",blocked:"已阻止",confirmed:"已确认",ready:"就绪",not_granted:"未授权",abandoned:"已放弃",
};
const grants:Record<string,string>={
  not_granted:"未授予 AI 使用权",active:"已授权特定用途",revoked:"授权已撤销",expired:"授权已过期",unknown:"授权待核实",
};
const scopes:Record<string,string>={
  local_answer:"本机问答",local_retest:"本机复测",local_answer_retest:"本机问答和复测",manual_packet:"手动整理",
  local_asset:"本机资产",deeptutor_practice:"辅导练习",local_machine:"本机模型",provider_learning:"学习服务",local_context:"本机上下文",provider_material:"学习资料",
};
export const sortLabels:Record<ResourceSort,string>={
  updated_desc:"最近更新",created_desc:"最近添加",viewed_desc:"最近查看",
  updated_asc:"最早更新",title_asc:"标题升序",title_desc:"标题降序",
};
export const sortChoices=Object.entries(sortLabels).map(([value,label])=>({value:value as ResourceSort,label}));
export const kindLabel=(code:string)=>kinds[code]?.[0]??"资源";
export const kindIcon=(code:string)=>kinds[code]?.[1]??File;
export const stateLabel=(code:string)=>states[code]??"状态待核实";
export const grantLabel=(code:string)=>grants[code]??grants.unknown;
export const scopeLabel=(code:string)=>code.split(",").map(scope=>scopes[scope]??"详见授权记录").join("、");
export const dateText=(date:string|null)=>date ? date.slice(0,10) : "日期未记录";
export const itemTitle=(item:Pick<ResourceItem,"title"|"category">)=>item.title.trim() || ("未命名"+kindLabel(item.category));
export const formatLabel=(code:string)=>({
  document:"文档",text:"文本",original:"原件",canvas:"画布",anchor:"引用",course:"课程",json:"JSON",
  question:"题目",courseware:"课件",practice:"练习",card:"复习卡片",time:"时间",pdf_line:"PDF 行",
  ocr_line:"识别行",format_location:"内容位置",worker_structure:"内容结构",
} as Record<string,string>)[code]??code.toUpperCase();
export const categoryHint=(item:ResourceItem)=>{
  const kind=kindLabel(item.category);
  const format=item.format && ![item.category,"document","original","text"].includes(item.format)
    ? formatLabel(item.format) : "";
  return [kind,item.version && "版本 "+item.version,format && !kind.includes(format) && format].filter(Boolean).join(" · ");
};

// Keep the full pin for navigation. Only display coordinates that the Core returned.
export function resourceCaption(item:ResourceItem) {
  const category=categoryHint(item);
  if(item.pin.kind!=="anchor")return [category,item.summary!==itemTitle(item) && item.summary].filter(Boolean).join(" · ");
  const at=(item.locator??{}) as Record<string,unknown>;
  const number=(v:unknown):v is number=>typeof v==="number" && Number.isSafeInteger(v) && v>=0;
  const start=at.char_start??at.selection_start_utf16??at.start;
  const end=at.char_end??at.selection_end_utf16??at.end;
  const place=number(at.chapter)&&number(at.paragraph)?`第 ${at.chapter} 章 · 段落 ${at.paragraph}`:
    number(at.start_ms)?`${at.start_ms/1000} 秒`:
    number(at.page)&&number(at.line)?`第 ${at.page} 页 · 行 ${at.line}`:
    number(start)&&number(end)&&end>=start?`选段 ${start}–${end}`:"引用";
  return [place,item.source_revision && "原件版本 "+item.source_revision.slice(0,8),
    "标记 "+item.pin.id.slice(-6)].filter(Boolean).join(" · ");
}
