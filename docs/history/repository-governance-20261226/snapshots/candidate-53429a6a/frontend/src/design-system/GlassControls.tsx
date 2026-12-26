/*
 * MIT License
 *
 * Copyright (c) 2026 Himanshu Aggarwal
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */
/* Adapted from LiquiKit (Himanshu Aggarwal, MIT), pinned commit
 * 78ade0b99c46001f568cd1e4870c07d7d43bdafc.
 * Source: packages/liquikit/src/{segmented-control.tsx,segments.tsx,types.ts,
 * slider.tsx,glass/motion.ts,glass/use-glass-segmented.ts,glass/use-glass-slider.ts}.
 * Retain full MIT notice in third-party notices when distributing.
 * Only the selected pill/press/drag mechanics and motion constants are ported;
 * React 18 native controls own semantics, and AAOS's existing OpticalLayer alone
 * owns rendering. No Base UI, GlassScope, extra provider, install or business writes.
 */
import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { motion, useReducedMotion } from "motion/react";
import { OpticalLayer } from "./OpticalLayer";
import "../styles/glass-controls.css";

// Exact LiquiKit spring constants and drag threshold at the pinned source.
const OPEN = { type: "spring", stiffness: 520, damping: 34, mass: 0.7 } as const;
const CLOSE = { type: "spring", stiffness: 260, damping: 30, mass: 1 } as const;
const DRAG_SLOP = 3;
const PRESS_SCALE = 1.4;
const THUMB_H = 22;
// Matches LiquiKit's horizontal capsule ratio, rather than a round CSS dot.
const THUMB_W = Math.round(2 * THUMB_H);
const PAD = 4, GAP = 4;

type Segment<T extends string> = { value: T; label: ReactNode; disabled?: boolean };
type SegmentOption<T extends string> = T | Segment<T>;
function toSegment<T extends string>(option: SegmentOption<T>): Segment<T> {
  return typeof option === "string" ? { value: option, label: option } : option;
}
function indicesOf<T extends string>(segments: Segment<T>[], values: readonly unknown[]) {
  return segments.reduce<number[]>((all, segment, index) => {
    if (values.includes(segment.value)) all.push(index);
    return all;
  }, []);
}
function cx(...names: Array<string | false | null | undefined>) { return names.filter(Boolean).join(" "); }

/** Controlled only. Existing button semantics, tab order and aria-pressed stay
 * intact (also for the former appearance tabs). Arrow/Home/End are additional
 * keyboard shortcuts; only the caller changes its existing preview/draft. */
export function GlassSegmentedControl<T extends string>({ options, value, onValueChange, ariaLabel, disabled = false, className, detailed = false }: {
  options: readonly SegmentOption<T>[]; value?: T; onValueChange: (value: T) => void;
  ariaLabel: string; disabled?: boolean; className?: string; detailed?: boolean;
}) {
  const segments = options.map(toSegment);
  const selected = indicesOf(segments, [value])[0] ?? -1;
  const buttons = useRef<Array<HTMLButtonElement | null>>([]);
  const drag = useRef<{ pointerId: number; x: number; y: number; moved: boolean }>();
  const suppressClick = useRef(false);
  const [dragging, setDragging] = useState(false);
  // Equal slots produce one traveling glass selection, not N canvases.
  // Do not use the generic data-glass-surface marker on decoration: its
  // app-shell CSS enforces position:relative while these hosts must be absolute.
  const n = Math.max(1, segments.length), inset = (2 * PAD + (n - 1) * GAP) / n;
  const geometry = {
    "--gc-count": n,
    "--gc-slot-width": `calc(${100 / n}% - ${inset}px)`,
    "--gc-slot-left": `calc(${Math.max(0,selected) * 100 / n}% + ${PAD + Math.max(0, selected) * (GAP - inset)}px)`
  } as CSSProperties;
  const choose = (chosen: T) => {
    if (disabled || chosen === value || !segments.some(s => s.value === chosen && !s.disabled)) return;
    onValueChange(chosen);
  };
  const focusAndChoose = (index: number) => {
    const s = segments[index]; if (!s || s.disabled || disabled) return;
    buttons.current[index]?.focus(); choose(s.value);
  };
  function key(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (disabled || !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) return;
    const enabled = segments.map((s, i) => s.disabled ? -1 : i).filter(i => i >= 0);
    if (!enabled.length) return;
    const at = enabled.indexOf(index), direction = getComputedStyle(event.currentTarget).direction === "rtl" ? -1 : 1;
    const step = event.key === "ArrowLeft" ? -direction : event.key === "ArrowRight" ? direction : event.key === "ArrowUp" ? -1 : 1;
    const next = event.key === "Home" ? enabled[0] : event.key === "End" ? enabled[enabled.length - 1] : enabled[(at + step + enabled.length) % enabled.length];
    event.preventDefault(); focusAndChoose(next);
  }
  // LiquiKit's three-pixel drag threshold and release selection; no artificial
  // hit controls, and native button click/keyboard operation remains possible.
  function down(event: PointerEvent<HTMLDivElement>) {
    suppressClick.current = false;
    if (disabled || event.button !== 0 || event.isPrimary === false || !(event.target instanceof Element)) return;
    const button = event.target.closest("button[data-gc-value]") as HTMLButtonElement | null;
    if (!button || button.disabled) return;
    drag.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
  }
  function move(event: PointerEvent<HTMLDivElement>) {
    const state = drag.current;
    if (!state || state.pointerId !== event.pointerId) return;
    const dx = Math.abs(event.clientX - state.x), dy = Math.abs(event.clientY - state.y);
    // Do not hijack vertical scrolling or simple taps. Capture only on true drag.
    if (!state.moved && dx >= DRAG_SLOP && dx > dy) {
      state.moved = true; setDragging(true);
      try { event.currentTarget.setPointerCapture?.(event.pointerId); } catch { /* native click remains */ }
    }
  }
  function clearDrag() { drag.current = undefined; setDragging(false); }
  function up(event: PointerEvent<HTMLDivElement>) {
    const state = drag.current; if (!state || state.pointerId !== event.pointerId) return;
    if (state.moved) {
      const index = buttons.current.findIndex(button => {
        if (!button || button.disabled) return false;
        const r = button.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && event.clientX >= r.left && event.clientX <= r.right && event.clientY >= r.top && event.clientY <= r.bottom;
      });
      suppressClick.current = true;
      // A cancelled/outside/disabled destination must not pick any option.
      if (index >= 0) focusAndChoose(index);
      event.preventDefault();
      try { if (event.currentTarget.hasPointerCapture?.(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId); } catch { /* capture may already be released */ }
    }
    clearDrag();
  }
  return <div role="group" aria-label={ariaLabel} className={cx("aaos-gc-segments", className)} style={geometry}
      data-gc-detailed={detailed || undefined} data-gc-dragging={dragging || undefined}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={clearDrag}
      onLostPointerCapture={clearDrag} onPointerLeave={() => { if (!drag.current?.moved) clearDrag(); }}>
    {selected >= 0 && <span aria-hidden="true" className="aaos-gc-selected-lens" data-gc-visual="selection"><OpticalLayer role="selection" /></span>}
    {segments.map((segment, index) => <button key={segment.value} ref={el => { buttons.current[index] = el; }}
      className="aaos-gc-segment" data-gc-value={segment.value} type="button" aria-pressed={value === segment.value}
      disabled={disabled || segment.disabled} onKeyDown={e => key(e,index)} onClick={event=>{
        if (suppressClick.current && event.detail > 0) { suppressClick.current=false; event.preventDefault(); return; }
        suppressClick.current=false; choose(segment.value);
      }}>{segment.label}</button>)}
  </div>;
}

/** The native range remains the only interactive element. A bounded decorative
 * capsule sits at the same edge-aligned position, not a second slider. The
 * real existing optic mounts only while active/focused; low resource mode can
 * rely on resting material and never render every slider as a permanent lens. */
export function GlassRangeControl({ label, value, min=0, max=100, step=1, unit="", disabled=false, onValueChange }: {
  label: string; value: number; min?: number; max?: number; step?: number; unit?: string; disabled?: boolean; onValueChange: (value:number)=>void;
}) {
  const [pressed,setPressed] = useState(false), [focused,setFocused] = useState(false);
  const reduced = Boolean(useReducedMotion());
  const ratio = max > min ? Math.min(1,Math.max(0,(Number.isFinite(value)?value-min:0)/(max-min))) : 0;
  // Same travel = width - thumbWidth as upstream use-glass-slider. Pixel
  // correction keeps the capsule centered at the native thumb from edge to edge.
  const style = {
    "--gc-progress": `${ratio*100}%`, "--gc-thumb-w": `${THUMB_W}px`, "--gc-thumb-h": `${THUMB_H}px`,
    "--gc-thumb-pos": `calc(${ratio*100}% - ${(ratio-.5)*THUMB_W}px)`
  } as CSSProperties;
  useEffect(() => {
    if (!pressed) return;
    const release=()=>setPressed(false);
    window.addEventListener("pointerup",release); window.addEventListener("pointercancel",release); window.addEventListener("blur",release);
    return ()=>{window.removeEventListener("pointerup",release);window.removeEventListener("pointercancel",release);window.removeEventListener("blur",release);};
  },[pressed]);
  // The full upstream 1.4x is too tall/wide in AAOS's compact setting rail.
  // Use a bounded 1.2x shape press with its exact spring timing, leaving the
  // input hit area stable and avoiding overlaps / layout shifts.
  const scale = pressed && !disabled && !reduced ? 1+(PRESS_SCALE-1)*.5 : 1;
  return <label className="aaos-gc-range" data-gc-disabled={disabled || undefined}>
    <span className="aaos-gc-range-caption">{label}<span className="aaos-gc-range-value" aria-hidden="true">{value}{unit}</span></span>
    <span className="aaos-gc-range-body" style={style} data-gc-pressed={pressed||undefined}>
      <span className="aaos-gc-range-decor" aria-hidden="true">
        <span className="aaos-gc-range-track"/><span className="aaos-gc-range-progress"/>
        <motion.span className="aaos-gc-thumb" data-gc-visual="thumb"
          animate={{scaleX:scale,scaleY:scale}} transition={reduced?{duration:0}:pressed?OPEN:CLOSE}>
          {(pressed||focused) && !disabled && <OpticalLayer role="selection"/>}
        </motion.span>
      </span>
      <input type="range" aria-label={label} aria-valuetext={unit?`${value}${unit}`:undefined} min={min} max={max} step={step} value={value} disabled={disabled}
        onFocus={()=>setFocused(true)} onBlur={()=>{setFocused(false);setPressed(false);}}
        onPointerDown={e=>{if(!disabled && e.button===0)setPressed(true);}}
        onPointerUp={()=>setPressed(false)} onPointerCancel={()=>setPressed(false)} onLostPointerCapture={()=>setPressed(false)}
        onChange={e=>{ const next=e.currentTarget.valueAsNumber;if(Number.isFinite(next)&&next>=min&&next<=max)onValueChange(next); }}/>
    </span>
  </label>;
}
