import {useState} from "react";
import {useAaosTheme} from "../design-system/ThemeProvider";
import { GlassSegmentedControl } from "../design-system/GlassControls";
import { defaultAdvancedAppearance, type AdvancedAppearance } from "../design-system/advancedAppearance";
/** Controlled fields: existing SurfaceAppearanceEditor owns the one draft and
 * single existing storage commit; this control group does not save anything. */
export function AdvancedAppearanceControls({value,onChange}:{value:AdvancedAppearance;onChange:(next:AdvancedAppearance)=>void}) {
  const {sideglassLayout,saveSideglassLayout}=useAaosTheme();
  const [layoutMessage,setLayoutMessage]=useState("");
  return <details className="surface-advanced-appearance">
    <summary>高级外观 · 正文、圆角、留白与边界</summary>
    <p>两种主题和明暗配色共用这些设置。调整后可在下方保存或取消。</p>
    <div className="advanced-appearance-field">
      <div className="advanced-appearance-label">文档正文大小</div>
      <GlassSegmentedControl ariaLabel="文档正文大小" options={[{value:"100",label:"100%"},{value:"110",label:"110%"},{value:"125",label:"125%"}] as const}
        value={value.reading} onValueChange={reading=>onChange({...value,reading})}/>
      <small>仅缩放可重排文档正文，不改变PDF、图片、字幕、单元格原始锚点或导航字号。</small>
    </div>
    <div className="advanced-appearance-field">
      <div className="advanced-appearance-label">工作面板圆角</div>
      <GlassSegmentedControl ariaLabel="工作面板圆角" options={[{value:"crisp",label:"利落"},{value:"standard",label:"标准"},{value:"soft",label:"柔和"}] as const}
        value={value.corners} onValueChange={corners=>onChange({...value,corners})}/>
      <small>只调整工作面与轨板边缘，导航胶囊和按钮触点不变。</small>
    </div>
    <div className="advanced-appearance-field">
      <div className="advanced-appearance-label">工作面内容留白</div>
      <GlassSegmentedControl ariaLabel="工作面内容留白" options={[{value:"compact",label:"紧凑"},{value:"standard",label:"标准"},{value:"spacious",label:"舒展"}] as const}
        value={value.spacing} onValueChange={spacing=>onChange({...value,spacing})}/>
      <small>只调整工作面内边距，不压缩控件、改变轨宽或固定窗口大小。</small>
    </div>
    <div className="advanced-appearance-field">
      <div className="advanced-appearance-label">工作面边界</div>
      <GlassSegmentedControl ariaLabel="工作面边界" options={[{value:"standard",label:"标准"},{value:"clear",label:"清晰"}] as const}
        value={value.edge} onValueChange={edge=>onChange({...value,edge})}/>
      <small>清晰边界沿用已校验的控件轮廓色。系统强制颜色、原焦点和语义对比不变。</small>
    </div>
    <div className="advanced-appearance-field">
      <div className="advanced-appearance-label">选择导航项后</div>
      <GlassSegmentedControl ariaLabel="选择导航项后" options={[{value:"peek",label:"自动收起"},{value:"fixed",label:"保持展开"}] as const}
        value={sideglassLayout} onValueChange={next=>setLayoutMessage(saveSideglassLayout(next)?"导航偏好已在本机保存。":"本机存储未确认保存，保留原布局。")}/>
      <small>选择后自动保存。导航始终覆盖在内容上方，点击外部或按 Esc 可收起。</small>
      <span role="status">{layoutMessage}</span>
    </div>
    <button type="button" onClick={()=>onChange(defaultAdvancedAppearance())}>重置高级外观</button>
  </details>;
}
