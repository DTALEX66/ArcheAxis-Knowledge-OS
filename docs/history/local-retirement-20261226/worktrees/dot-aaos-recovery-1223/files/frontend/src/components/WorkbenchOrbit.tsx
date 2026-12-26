import { useId } from "react";

/** The workbench's own star ring, drawn in the active material rather than a stock illustration. */
export function WorkbenchOrbit() {
  const id = useId();
  return <svg className="tide-orbit-art" viewBox="0 0 320 240" fill="none" aria-hidden="true" focusable="false">
    <defs>
      <radialGradient id={id + "shell"} cx="32%" cy="22%" r="76%">
        <stop className="orbit-light" /><stop offset=".62" className="orbit-middle" /><stop offset="1" className="orbit-dark" />
      </radialGradient>
      <linearGradient id={id + "rim"} x1="0" y1="0" x2="1" y2="1">
        <stop className="orbit-light" /><stop offset=".37" className="orbit-middle" />
        <stop offset=".73" className="orbit-dark" /><stop offset="1" className="orbit-light" />
      </linearGradient>
      <linearGradient id={id + "glint"} x1="0" y1="0" x2="0" y2="1">
        <stop className="orbit-glint" /><stop offset=".92" className="orbit-glint" stopOpacity="0" />
      </linearGradient>
    </defs>
    <g transform="rotate(-25 160 120)">
      <ellipse cx="160" cy="123" rx="135" ry="37" className="orbit-ring-shadow" strokeWidth="12" />
      <ellipse cx="160" cy="118" rx="136" ry="38" stroke={`url(#${id}rim)`} strokeWidth="13" />
      <ellipse cx="160" cy="116" rx="136" ry="39" stroke={`url(#${id}glint)`} strokeWidth="2" />
    </g>
    <circle cx="158" cy="117" r="72" className="orbit-sphere-shadow" />
    <circle cx="156" cy="112" r="70" fill={`url(#${id}shell)`} stroke={`url(#${id}rim)`} strokeWidth="2" />
    <path d="M105 96C120 58 169 50 197 76" stroke={`url(#${id}glint)`} strokeWidth="4" strokeLinecap="round" />
    <path d="M31 120a136 39 0 0 0 240 10" transform="rotate(-25 160 120)" stroke={`url(#${id}rim)`} strokeWidth="14" strokeLinecap="round" />
    <path d="M31 117a136 39 0 0 0 240 10" transform="rotate(-25 160 120)" stroke={`url(#${id}glint)`} strokeWidth="2.5" strokeLinecap="round" />
    <circle cx="259" cy="68" r="5" className="orbit-satellite" />
  </svg>;
}
