import {
  Activity, Bookmark, BookmarkCheck, RotateCcw, CircleHelp, Info, AudioLines, BookOpen, Bot, BrainCircuit, CalendarCheck, ChevronDown, ChevronLeft, ChevronRight, ChevronUp,
  Download, Files, FileSearch, FileText, FileUp, FlaskConical, GraduationCap, Grid2X2, House, LayoutDashboard,
  LockKeyhole, Network, Orbit, PanelsTopLeft, Puzzle, Route, Search, Settings, Sidebar, SquarePen,
  Waypoints, X, ZoomIn, ZoomOut,
} from "lucide-react";
import licenseUrl from "./lucide-NOTICE.txt?url";

// Preserve the public AAOS icon names while using one standard SVG family.
// Unicode glyphs (◧ ⌕ ◇ × ⌄ ⌃ ▸ ▾ ›) must not be used in the UI: they render
// inconsistently across fonts and break the single-family icon contract.
const icons = {
  Diagnostics: Activity, Help: CircleHelp, Info, Home: House, ImportDocument: FileUp, Write: SquarePen, Lock: LockKeyhole,
  Workspace: LayoutDashboard, Source: FileText, Import: Download,
  Knowledge: BookOpen, Evidence: Files, Review: CalendarCheck, HumanAi: Bot,
  Connection: Network, Settings, Search, Close: X, Apps: Grid2X2,
  Research: FlaskConical, SourceReview: FileSearch, Learning: GraduationCap, Extension: Puzzle,
  Voice: AudioLines, Spatial: Orbit, Workflow: Waypoints,
  LearningPath: Route, Canvas: PanelsTopLeft, Context: BrainCircuit,
  // Chrome affordances replacing Unicode glyphs.
  Panel: Sidebar, Expand: ChevronDown, Collapse: ChevronUp,
  SavePosition: Bookmark, ReadPosition: RotateCcw, PositionSaved: BookmarkCheck,
  Previous: ChevronLeft, Next: ChevronRight, ZoomIn, ZoomOut, Marker: Grid2X2,
} as const;
export type AaosIconName = keyof typeof icons;
// Destination groups only. Their labels, membership and guards stay in uiPages and App.
const entryIcons: Readonly<Record<string, AaosIconName>> = {
  "01": "Workspace", "02": "Knowledge", "05": "SourceReview", "06": "Learning",
  "13": "Context", "15": "Extension", "17": "Apps", "19": "Settings",
};
export function workspaceEntryIcon(pageId: string): AaosIconName {
  return entryIcons[pageId] ?? "Source";
}

export function AaosIcon({ name, size = 20 }: { name: AaosIconName; size?: number }) {
  const Icon = icons[name];
  return <Icon size={size} strokeWidth={1.7} aria-hidden="true" focusable="false"
    data-aaos-icon={name} data-icon-license={licenseUrl} />;
}
