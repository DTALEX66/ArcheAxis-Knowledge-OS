import type { SavedSlider, SliderProgress } from "../presentation/sliderActivity";

export function SliderActivity({ slider, progress, disabled, onChange }: {
  slider: SavedSlider; progress: SliderProgress; disabled: boolean; onChange: (next: SliderProgress) => void;
}) {
  const { value, drawn, paused } = progress;
  return <>
    <label>当前数值 <input type="range" min={slider.min} max={slider.max} step="1" value={value} disabled={disabled} onChange={event => {
      const next = Number(event.currentTarget.value);
      onChange({ value: next, drawn: paused ? drawn : next, paused });
    }} /></label>
    <output aria-label="当前数值">{value}</output>
    <label><input type="checkbox" checked={paused} disabled={disabled}
      onChange={event => onChange({ ...progress, paused: event.currentTarget.checked })} />暂停自动绘制</label>
    <button type="button" disabled={disabled} onClick={() => onChange({ ...progress, drawn: value })}>绘制当前数值</button>
    <p>上次绘制的数值 <output aria-label="上次绘制的数值">{drawn}</output></p>
  </>;
}
