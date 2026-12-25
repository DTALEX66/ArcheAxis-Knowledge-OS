/** App adapter for react-colorful v5.8.0 (MIT, omgovich, d914e764…).
 * One shared selector; actual upstream HSV/SV interaction, existing AAOS Radix
 * dialog and optical provider. Strict six-digit HEX and persistence stay in AAOS.
 */
import { useId, useState, type CSSProperties, type MouseEvent } from "react";
import { AaosButton, AaosDialog } from "../design-system/AaosPrimitives";
import { HEX_COLOR } from "../design-system/appearance";
import { HexColorPicker } from "../vendor/react-colorful/src/components/HexColorPicker";
import "../vendor/react-colorful/src/css/styles.css";
import "../styles/shared-color-picker.css";

const validColor = (value: string, fallback: string) => HEX_COLOR.test(value) ? value : fallback;
export function ColorPickerTrigger({ label, value, fallback, expanded, onClick }: {
  label: string; value: string; fallback: string; expanded: boolean; onClick: (event: MouseEvent<HTMLButtonElement>) => void;
}) {
  return <button type="button" className="aaos-color-trigger" aria-label={`选择${label}`}
    aria-haspopup="dialog" aria-expanded={expanded} onClick={onClick}>
    <span className="aaos-color-swatch" aria-hidden="true"
      style={{ "--aaos-picker-color": validColor(value, fallback) } as CSSProperties}/>
  </button>;
}

/** Mounted once by PaletteEditor, keyed by the actual edit invocation. No storage
 * or independent provider. Invalid partial HEX is local, never a background value. */
export function SharedColorPicker({ open, label, value, fallback, onValueChange, onFinish, restoreFocus }: {
  open: boolean; label: string; value: string; fallback: string;
  onValueChange: (value: string) => void; onFinish: (keep: boolean) => void;
  restoreFocus: (event: Event) => void;
}) {
  const id=useId();
  const [hex,setHex]=useState(value);
  const valid=HEX_COLOR.test(hex);
  const update=(next:string)=>{
    setHex(next);
    if(HEX_COLOR.test(next)) onValueChange(next.toLowerCase());
  };
  return <AaosDialog title={`选择${label}`} description="拖动或使用方向键调整色相、饱和度和明度，也可输入六位 HEX。此处只修改外观预览，最终仍需保存配色。"
    open={open} onOpenChange={next=>{if(!next)onFinish(false)}} onCloseAutoFocus={restoreFocus}
    material="floating" contentClassName="aaos-color-dialog" overlayClassName="aaos-color-dialog-overlay">
    <HexColorPicker className="aaos-color-picker" color={validColor(value,fallback)}
       role="group" aria-label={`${label}选色区域`} onChange={update}/>
    <div className="aaos-color-hex-row">
      <span className="aaos-color-current" aria-hidden="true"
        style={{"--aaos-picker-color":validColor(value,fallback)} as CSSProperties}/>
      <label htmlFor={id}>HEX<input id={id} className="aaos-color-hex" value={hex} maxLength={7}
        aria-invalid={!valid} aria-describedby={!valid?id+"-error":undefined} spellCheck={false}
        autoComplete="off" onChange={event=>update(event.target.value)} /></label>
    </div>
    {!valid&&<p id={id+"-error"} className="aaos-color-error" role="alert">请输入六位 HEX，例如 #0066CC。</p>}
    <div className="aaos-dialog-actions aaos-color-actions">
      <AaosButton onClick={()=>onFinish(false)}>取消选色</AaosButton>
      <AaosButton variant="primary" disabled={!valid} onClick={()=>onFinish(true)}>保留预览</AaosButton>
    </div>
  </AaosDialog>;
}
