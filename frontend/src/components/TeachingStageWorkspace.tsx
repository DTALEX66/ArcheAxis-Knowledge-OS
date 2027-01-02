import { Circle, CircleCheck, ListPlus } from "lucide-react";
import type { TeachingRecord } from "../api/generated/teaching-contract";

const stageCopy: Record<string, { title:string; goal:string; artifact:string; outline:string }> = {
  "08": { title:"明确我想学什么", goal:"写清自己的疑问、目标和可用资料。", artifact:"学习目标简报", outline:"想学习的主题：\n\n目前的疑问：\n\n希望达到的结果：\n\n可参考的资料：\n\n如何检查是否理解：\n" },
  "09": { title:"查看并整理讲解内容", goal:"核对解释、例子和顺序，必要时手工编辑。", artifact:"讲解预览", outline:"我想理解的问题：\n\n核心解释：\n\n例子或演示：\n\n理解顺序与形式：\n" },
  "10": { title:"核对这次学习内容版本", goal:"标明与方案的差异和待解决的问题。", artifact:"内容版本预览", outline:"本次学习内容：\n\n适用范围：\n\n与讲解方案的差异：\n\n仍待解决的问题：\n" },
  "11": { title:"先独立说明，再核对理解", goal:"写下自己的讲解、疑问和使用过的辅助。", artifact:"我的讲解", outline:"不看参考时，我会这样解释：\n\n我使用的例子：\n\n仍不确定的地方：\n" },
  "12": { title:"对照原内容记录反馈与改动", goal:"写出问题、修正内容和原因。", artifact:"反馈与修订对照", outline:"原内容中的具体问题：\n\n建议或实际修正：\n\n修改原因与待核实处：\n" },
};

/** These are input indicators only. An outline alone is not the learner's own text. */
export function TeachingPreparationProgress({purpose,content,source}:{purpose:string;content:string;source:boolean}) {
  const visible=(text:string)=>text.replace(/[\s\p{Cf}]/gu,"");
  const written=!!visible(content)&&visible(content)!==visible(stageCopy["08"].outline);
  const steps=[
    [!!purpose.trim(),"用途已填写","待写用途"],
    [written,"正文已填写","待写正文"],
    [source,"已选知识来源","可选知识来源"],
  ] as const;
  return <section className="teaching-preparation-progress" aria-label="准备进度">
    <h4>准备进度</h4>
    <ul>{steps.map(([done,complete,incomplete])=>{
      const Icon=done?CircleCheck:Circle;
      return <li key={complete} data-present={done}><Icon aria-hidden size={16}/>{done?complete:incomplete}</li>;
    })}</ul>
    <small>仅反映当前输入，不计入学习成绩。</small>
  </section>;
}

/** A read-only projection of the real draft and its parent; no inferred score or generated result. */
export function TeachingStageWorkspace({pageId,parent,purpose,content,disabled,onOutline}:{pageId:string;parent:TeachingRecord|null;purpose:string;content:string;disabled:boolean;onOutline:(text:string)=>void}) {
  const stage=stageCopy[pageId];
  if(!stage)return null;
  const showComparison=pageId!=="08";
  return <section className="teaching-stage-workspace" data-step={pageId} aria-label={stage.artifact}>
    <header>
      <div><h3>{stage.title}</h3><p>{stage.goal}</p></div>
      {!content.trim()&&<button type="button" data-context-command="edit" disabled={disabled} onClick={()=>onOutline(stage.outline)}>
        <ListPlus size={17} aria-hidden/>插入{stage.artifact}提纲
      </button>}
    </header>
    {pageId==="08"?<details aria-label="需求问题"><summary>从哪些问题开始？</summary><ol className="teaching-brief-prompts"><li>我想学会什么？</li><li>具体卡在哪一步？</li><li>完成后能做什么？</li></ol></details>:null}
    {showComparison?<details className="teaching-compare-toggle" open={Boolean(parent)}>
      <summary>{parent?"对照所选记录与当前正文":"预览正文与参考内容"}</summary>
      <div className="teaching-stage-comparison">
      <article aria-label="本阶段参考内容" data-has-reference={!!parent}><h4>{pageId==="09"?"已保存目标":pageId==="10"?"讲解方案或修订":pageId==="12"?"已有内容或反馈":"已有内容"}</h4>{parent?<><strong>{parent.purpose}</strong><p>{parent.content}</p></>:<p>正式保存前，请在“记录属性与关联”中选择已有记录；也可先保存正文草稿。</p>}</article>
      <article aria-label="当前产物预览" data-has-draft={!!content.trim()}><h4>{stage.artifact}</h4>{purpose?<strong>{purpose}</strong>:null}<p>{content||"输入正文即可预览；预览不代表已保存或通过测评。"}</p></article>
      </div>
    </details>:null}
    {pageId==="11"?<p className="teaching-stage-boundary">作答和复习请到学习区。</p>:null}
  </section>;
}
