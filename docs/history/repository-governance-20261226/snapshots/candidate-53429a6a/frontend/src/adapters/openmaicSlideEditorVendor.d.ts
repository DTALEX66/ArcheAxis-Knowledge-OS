declare module "tinycolor2" {
  interface Color {
    isValid(): boolean;
    getAlpha(): number;
    setAlpha(value: number): Color;
    toRgbString(): string;
  }
  const tinycolor: {
    (value: string): Color;
    readability(a: string | Color, b: string | Color): number;
    mostReadable(base: string | Color, candidates: (string | Color)[]): Color | null;
  };
  export default tinycolor;
}
