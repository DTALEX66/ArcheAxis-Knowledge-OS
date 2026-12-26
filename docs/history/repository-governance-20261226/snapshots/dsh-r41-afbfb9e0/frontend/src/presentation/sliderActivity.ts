export type SavedSlider = { htmlSha256: string; min: number; max: number; initial: number };
export type SliderProgress = { value: number; drawn: number; paused: boolean };

export const initialSliderProgress = (slider: SavedSlider): SliderProgress => ({
  value: slider.initial, drawn: slider.initial, paused: false,
});

export function validSliderProgress(slider: SavedSlider, progress: SliderProgress) {
  return [progress.value, progress.drawn].every(value => Number.isSafeInteger(value) && value >= slider.min && value <= slider.max)
    && typeof progress.paused === "boolean";
}
