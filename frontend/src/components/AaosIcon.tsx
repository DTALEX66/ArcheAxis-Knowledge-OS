import {
  Activity, CircleHelp, Info, AudioLines, BookOpen, Bot, BrainCircuit, CalendarCheck, ChevronDown, ChevronRight, ChevronUp,
  Download, Ellipsis, Files, FileText, FileUp, FlaskConical, Folder, GraduationCap, Grid2X2, House, LayoutDashboard, LayoutGrid,
  LockKeyhole, Network, Orbit, PanelsTopLeft, Puzzle, Route, Search, Settings, Sidebar, Sparkles, SquarePen,
  Waypoints, X, ZoomOut,
} from "lucide-react";
import licenseUrl from "./lucide-NOTICE.txt?url";

// Preserve the public AAOS icon names while using one standard SVG family.
// Unicode glyphs (◧ ⌕ ◇ × ⌄ ⌃ ▸ ▾ ›) must not be used in the UI: they render
// inconsistently across fonts and break the single-family icon contract.
const icons = {
  More: Ellipsis, Diagnostics: Activity, Help: CircleHelp, Info, Home: House, ImportDocument: FileUp, Write: SquarePen, Lock: LockKeyhole,
  Workspace: LayoutDashboard, LayoutGrid, Source: FileText, Import: Download,
  Folder, Compare: ZoomOut, Sparkles,
  Knowledge: BookOpen, Evidence: Files, Review: CalendarCheck, HumanAi: Bot,
  Connection: Network, Settings, Search, Close: X, Apps: Grid2X2,
  Research: FlaskConical, Learning: GraduationCap, Extension: Puzzle,
  Voice: AudioLines, Spatial: Orbit, Workflow: Waypoints,
  LearningPath: Route, Canvas: PanelsTopLeft, Context: BrainCircuit,
  // Chrome affordances replacing Unicode glyphs.
  Panel: Sidebar, Expand: ChevronDown, Collapse: ChevronUp,
  Next: ChevronRight, Marker: Grid2X2,
} as const;
export type AaosIconName = keyof typeof icons;
export function AaosIcon({ name, size = 20 }: { name: AaosIconName; size?: number }) {
  const Icon = icons[name];
  return <Icon size={size} strokeWidth={1.7} aria-hidden="true" focusable="false"
    data-aaos-icon={name} data-icon-license={licenseUrl} />;
}
