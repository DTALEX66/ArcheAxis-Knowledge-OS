// Adapted from kwlck/liquid-glass-web 0.1.0, a77866771c280eb3edfc108111a01541db6634dc
// src/geometry.js (type annotations added); local SVG adapter follows.
/*
MIT License

Copyright (c) 2026 kwlck

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

The original code and documentation are covered by this license. The
photographs in assets/*.jpg are excluded and retain the Unsplash License;
see ASSETS.md.

*/
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

/** Signed distance in CSS pixels; negative values are inside the surface. */
export function distance(x: number, y: number, width: number, height: number, radius: number, shape: string) {
  const a = width / 2;
  const b = height / 2;
  if (shape === 'ellipse') {
    if (x === 0 && y === 0) return -Math.min(a, b);
    const k0 = Math.hypot(x / a, y / b);
    const k1 = Math.hypot(x / (a * a), y / (b * b));
    return k0 * (k0 - 1) / k1;
  }
  const r = shape === 'pill' ? Math.min(a, b) : clamp(radius, 0, Math.min(a, b));
  const qx = Math.abs(x) - a + r;
  const qy = Math.abs(y) - b + r;
  return Math.min(Math.max(qx, qy), 0) + Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) - r;
}

/** R/G encode the sampling offset. Each channel's neutral value is 128. */
export function displacementMap(width: number, height: number, radius: number, shape: string, resolution = 1) {
  const w = Math.max(1, Math.round(width * resolution));
  const h = Math.max(1, Math.round(height * resolution));
  const pixels = new Uint8ClampedArray(w * h * 4);
  const bevel = Math.min(32, Math.min(width, height) * 0.16);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const px = (x + 0.5) / w * width - width / 2;
      const py = (y + 0.5) / h * height - height / 2;
      const sdf = distance(px, py, width, height, radius, shape);
      const gx = distance(px + 0.5, py, width, height, radius, shape) - distance(px - 0.5, py, width, height, radius, shape);
      const gy = distance(px, py + 0.5, width, height, radius, shape) - distance(px, py - 0.5, width, height, radius, shape);
      const length = Math.hypot(gx, gy) || 1;
      const t = clamp(-sdf / bevel, 0, 1);
      const curvature = Math.pow(1 - t * t * (3 - 2 * t), 1.65);
      const inside = sdf <= 0 ? 1 : 0;
      const index = (y * w + x) * 4;
      pixels[index] = 128 - gx / length * curvature * inside * 127;
      pixels[index + 1] = 128 - gy / length * curvature * inside * 127;
      pixels[index + 2] = 128;
      pixels[index + 3] = 255;
    }
  }
  return { width: w, height: h, pixels };
}

// Only this element's own painted pixels enter SourceGraphic. No DOM rasterizer.
export function makeLens(w: number,h: number,r: number,scale: number,blur: number,id: string) {
  const field=displacementMap(w,h,r,'rounded',Math.min(1.5,window.devicePixelRatio || 1,600/w,400/h));
  const c=document.createElement('canvas'); c.width=field.width;c.height=field.height;
  const ctx=c.getContext('2d');if(!ctx)throw Error('no displacement texture');
  const img=ctx.createImageData(field.width,field.height);img.data.set(field.pixels);ctx.putImageData(img,0,0);
  const ns='http://www.w3.org/2000/svg';
  const el=(tag: string,attrs: Record<string,string|number|boolean>)=>{const n=document.createElementNS(ns,tag); for(const [k,v] of Object.entries(attrs))n.setAttribute(k,String(v));return n;};
  const svg=el('svg',{width:0,height:0,'aria-hidden':true});svg.style.position='absolute';svg.style.pointerEvents='none';
  const box={x:0,y:0,width:w,height:h};
  const f=el('filter',{id,...box,filterUnits:'userSpaceOnUse','color-interpolation-filters':'sRGB'});
  f.append(el('feGaussianBlur',{in:'SourceGraphic',stdDeviation:blur,edgeMode:'duplicate',result:'soft'}),el('feImage',{...box,href:c.toDataURL(),preserveAspectRatio:'none',result:'field'}),el('feDisplacementMap',{in:'soft',in2:'field',xChannelSelector:'R',yChannelSelector:'G',scale}));svg.append(f);return svg;
}
