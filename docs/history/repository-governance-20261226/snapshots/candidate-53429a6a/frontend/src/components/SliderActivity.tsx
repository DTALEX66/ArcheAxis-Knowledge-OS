import { useId } from "react";
import { AaosButton } from "../design-system/AaosPrimitives";
import type { SavedSlider, SliderProgress } from "../presentation/sliderActivity";

export function SliderActivity({ slider, progress, disabled, onChange }: {
  slider: SavedSlider; progress: SliderProgress; disabled: boolean; onChange: (next: SliderProgress) => void;
}) {
  const { value, drawn, paused } = progress;
  const inputId = useId();
  return <section className="tide-experiment-controls" aria-label="实验参数">
    <div className="tide-experiment-values">
      <div><label htmlFor={inputId}>当前数值</label><output aria-label="当前数值">{value}</output></div>
      <div><span>上次绘制的数值</span><output aria-label="上次绘制的数值">{drawn}</output></div>
    </div>
    <input id={inputId} className="tide-experiment-range" type="range" min={slider.min} max={slider.max} step="1" value={value} disabled={disabled} onChange={event => {
      const next = Number(event.currentTarget.value);
      onChange({ value: next, drawn: paused ? drawn : next, paused });
    }} />
    <div className="tide-experiment-adjustments">
      <label className="tide-experiment-pause"><input type="checkbox" checked={paused} disabled={disabled}
        onChange={event => onChange({ ...progress, paused: event.currentTarget.checked })} /><span>暂停自动绘制</span></label>
      <AaosButton variant="secondary" disabled={disabled} onClick={() => onChange({ ...progress, drawn: value })}>绘制当前数值</AaosButton>
    </div>
  </section>;
}
