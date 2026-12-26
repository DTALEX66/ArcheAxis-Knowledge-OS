import { NavigationLens } from './NavigationLens';
import { OpticalLayer } from './OpticalLayer';
import type { ComponentPropsWithoutRef } from "react";

export type GlassMaterial = "track" | "segments" | "sidebar" | "hero" | "floating" | "pane";
type SurfaceTag = "div" | "section" | "aside" | "nav";
type SurfaceProps = ComponentPropsWithoutRef<"div"> & { as?: SurfaceTag; material: GlassMaterial; lens?: boolean };

/** Optical surface only: native button, tab and dialog behavior stays owned by its consumer. */
export function GlassSurface({ as: Tag = "div", material, lens = true, children, ...props }: SurfaceProps) {
  return <Tag {...props} data-glass-surface={material} data-business-glass-frame={material==="pane"?"peer":undefined}><OpticalLayer role={material}/>{lens && (material==='track'||material==='sidebar') && <NavigationLens live={material==='track'}/>}{children}</Tag>;
}

/** Use when retaining a router-specific legacy rail wrapper. */
export function SecondaryRailFilm() {
  return <><OpticalLayer role="sidebar"/><NavigationLens/></>;
}

export function GlassSegments(props: Omit<SurfaceProps, "as" | "material" | "role">) {
  return <GlassSurface {...props} className={["tide-switch", props.className].filter(Boolean).join(" ")} role="group" material="segments" />;
}
