import * as React from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { GlassSurface } from "./GlassSurface";
import { OpticalLayer } from "./OpticalLayer";
import { AaosButton, AaosField } from "./AaosPrimitives";
import "./shell.css";
import {SidebarRailTransport} from "./SidebarRailTransport";

/* One page frame, one rail, one control language.
   These components adapt the existing design system and the glass renderer;
   they do not introduce a second framework. */

function classes(...values: Array<string | undefined | false>) {
  return values.filter(Boolean).join(" ");
}

/** Any icon component. lucide-react icons are the expected shape. */
export type RailIcon = React.ElementType;

export type RailItem = {
  key: string;
  label: string;
  icon?: RailIcon;
  current?: boolean;
  disabled?: boolean;
  onSelect?: () => void;
  title?: string;
};

export type RailGroup = { title: string; items: RailItem[] };

/** The page frame. Every space uses it so the content start line never moves. */
export function PageShell({ rail, children, className, label, wide, sideglassStage=false, contextSurface, contextIdentity }: {
  rail?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  label?: string;
  wide?: boolean;
  contextSurface?: string;
  contextIdentity?: string;
  sideglassStage?: boolean;
}) {
  const parts=sideglassStage?React.Children.toArray(children):[];
  return <section className={classes("aaos-page-shell", wide && "aaos-page-shell--wide", className)} aria-label={label}>
    {rail ? <div className="aaos-page-rail">{rail}</div> : null}
    <div className="aaos-page-content" data-context-surface={contextSurface} data-context-identity={contextIdentity}>{sideglassStage?<GlassSurface as="section" material="pane" lens={false} className="sideglass-stage-body">{parts}</GlassSurface>:children}</div>
  </section>;
}

type RailVisit = { opener: HTMLButtonElement; panel: HTMLElement; scrollTop: number };
type RailStack = { current: RailVisit | null; enter: (button: HTMLButtonElement) => void; back: () => void };
const RailStackContext = React.createContext<RailStack | null>(null);

/** Drill into this rail, keeping the parent controls mounted. The original action
 * callbacks and permission checks continue to belong to the business surface. */
export function RailBranch({ label, icon: Icon, current, children }: {
  label: string;
  icon?: RailIcon;
  current?: boolean;
  children: React.ReactNode;
}) {
  const stack = React.useContext(RailStackContext);
  const trigger = React.useRef<HTMLButtonElement>(null);
  const back = React.useRef<HTMLButtonElement>(null);
  const id = React.useId();
  const active = !!stack?.current && stack.current.opener === trigger.current;
  React.useLayoutEffect(() => {
    if (active) back.current?.focus({preventScroll:true});
  }, [active]);

  return <>
    <button ref={trigger} className="aaos-rail-item" type="button" data-rail-drill=""
      aria-current={current ? "location" : undefined} aria-expanded={active} aria-controls={active ? id : undefined}
      onClick={event => stack?.enter(event.currentTarget)}>
      {Icon && <Icon size={18} aria-hidden />}
      <span className="aaos-rail-label">{label}</span>
      <ChevronRight className="aaos-rail-chevron" size={16} aria-hidden />
    </button>
    {active && stack?.current && createPortal(
      <div className="aaos-rail-detail" role="group" aria-label={label} id={id}>
        <button ref={back} className="aaos-rail-item" type="button" data-rail-back=""
          aria-label={"返回上一级，" + label} onClick={stack.back}>
          <ChevronLeft size={18} aria-hidden /><span className="aaos-rail-label">{label}</span>
        </button>
        {children}
      </div>, stack.current.panel)}
  </>;
}

/** The secondary navigation. One width, one item shape, one icon, one label. */
export function SecondaryRail({ title, items, groups, label, className, children }: {
  title?: string;
  items?: RailItem[];
  groups?: RailGroup[];
  label?: string;
  className?: string;
  children?: React.ReactNode;
}) {
  const [visit, setVisit] = React.useState<RailVisit | null>(null);
  const panel = React.useRef<HTMLDivElement>(null);
  const returning = React.useRef<RailVisit | null>(null);
  const stack: RailStack = {
    current: visit,
    enter(button) {
      if (!panel.current) return;
      const rail = button.closest("nav");
      setVisit({ opener: button, panel: panel.current, scrollTop: rail?.scrollTop ?? 0 });
      if (rail) rail.scrollTop = 0;
    },
    back() { returning.current = visit; setVisit(null); },
  };
  React.useLayoutEffect(() => {
    if (!visit) {
      const saved = returning.current;
      returning.current = null;
      if (!saved || !saved.opener.isConnected || saved.opener.closest("[inert]")) return;
      const rail = saved.opener.closest("nav");
      if (rail) rail.scrollTop = saved.scrollTop;
      saved.opener.focus({preventScroll:true});
      return;
    }
    // A dismissal or a route change must never leave a stale drill-down on re-entry.
    const rail = visit.panel.closest("[data-sideglass-managed-rail]") ?? visit.panel.closest("nav");
    if (!rail) return;
    const check = () => {
      if (rail.hasAttribute("inert") || !rail.contains(visit.opener)) setVisit(null);
    };
    const observer = new MutationObserver(check);
    observer.observe(rail, {subtree:true, childList:true, attributes:true, attributeFilter:["inert"]});
    check();
    return () => observer.disconnect();
  }, [visit]);
  const entry = (item: RailItem) => {
    const Icon = item.icon;
    return <button key={item.key} type="button" className="aaos-rail-item"
      aria-current={item.current ? "page" : undefined}
      disabled={item.disabled} onClick={item.onSelect} title={item.title ?? item.label}>
      {Icon ? <Icon size={18} aria-hidden /> : null}
      <span className="aaos-rail-label">{item.label}</span>
    </button>;
  };
  const railClass=classes("aaos-secondary-rail", className);
  return <SidebarRailTransport classes={railClass}><GlassSurface as="nav" material="sidebar" className={railClass} aria-label={label ?? title}>
    <RailStackContext.Provider value={stack}>
    <div className="aaos-rail-primary" hidden={!!visit}>
    {title ? <strong className="aaos-rail-title">{title}</strong> : null}
    {items?.length ? <div className="aaos-rail-list">{items.map(entry)}</div> : null}
    {groups?.map(group => <section className="aaos-rail-group" key={group.title} aria-label={group.title}>
      <strong>{group.title}</strong>
      <div className="aaos-rail-list">{group.items.map(entry)}</div>
    </section>)}
    {children}
    </div>
    <div ref={panel} className="aaos-rail-subdrawer" hidden={!visit} />
    </RailStackContext.Provider>
  </GlassSurface></SidebarRailTransport>;
}

/** Prefer the object heading when the open drawer repeats the navigation title.
 * The header stays in flow in either state to preserve the object's position. */
export function findPageFocusHeading(host: ParentNode | null | undefined, pageId?: string) {
  const visible = [...(host?.querySelectorAll<HTMLElement>(".space-view h2, .space-view h1, .space-view h3")??[])]
    // A split or a pending Dock transition can leave the previous heading visible.
    // Focusing it can activate that panel again and change the accepted route.
    .filter(el=>{
      const view=el.closest<HTMLElement>(".space-view");
      if(view?.dataset.sideglassActiveView==="false")return false;
      if(pageId && view?.hasAttribute("data-space-page") && view.dataset.spacePage!==pageId)return false;
      return !el.closest("[inert],[hidden],[aria-hidden=true],.sr-only,.aaos-sr-only")&&el.getClientRects().length&&el.offsetHeight>3;
    });
  const repeatsVisibleNavigation=(heading:HTMLElement)=>{
    const row=heading.closest("[data-sideglass-redundant-navigation]");
    if(!row)return false;
    const frame=row.closest("[data-sideglass-dock-frame]");
    if(frame)return frame.getAttribute("data-sideglass-dock-frame")==="open"||frame.getAttribute("data-sidebar-rail-inline")==="true";
    // A route can commit one frame before the retained dock observer applies
    // its open/closed marker. An already visible navigation rail is enough
    // to prefer the real work heading while the overlay is visible.
    return [...(row.closest(".space-view")?.querySelectorAll<HTMLElement>(".aaos-secondary-rail,.tide-section-rail,.aaos-tabs-rail")??[])]
      .some(rail=>rail.getClientRects().length&&!rail.closest("[hidden],[inert],[aria-hidden=true]"));
  };
  return visible.find(el=>!repeatsVisibleNavigation(el)) ?? visible[0];
}

/** Suppress only the exact parent label already visible in the global toolbar. */
export const WorkspaceLocation = React.createContext<string | undefined>(undefined);

/** The page heading row. One level, one size, one place for actions. */

export function PageHeader({ title, eyebrow, description, actions, meta, id, level = 2, className, headingRef, headingProps, sideglassStage=false, sideglassCompact }: {
  title: string;
  eyebrow?: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  meta?: React.ReactNode;
  id?: string;
  level?: 1 | 2;
  className?: string;
  sideglassStage?:boolean;
  /** Navigation-only titles repeat the visible rail; toolbars contain real task context. */
  sideglassCompact?: "navigation" | "toolbar";
  /** The page keeps focus management for its own heading. */
  headingRef?: React.Ref<HTMLHeadingElement>;
  headingProps?: React.HTMLAttributes<HTMLHeadingElement>;
}) {
  // A page title row is not a landmark: a <header> here would add a second
  // banner to the application shell.
  const location = React.useContext(WorkspaceLocation);
  const redundant = sideglassStage && sideglassCompact === "navigation" && !actions && !meta && !description;
  return <div className={classes("aaos-page-header", className)} data-sideglass-stage-header={sideglassStage||undefined}
    data-sideglass-compact-header={sideglassStage ? sideglassCompact : undefined}
    data-sideglass-redundant-navigation={redundant||undefined}>
    {sideglassStage&&!sideglassCompact?<OpticalLayer role="pane"/>:null}
    <div className="aaos-page-heading">
      {eyebrow && eyebrow !== location ? <span className="aaos-page-eyebrow">{eyebrow}</span> : null}
      {level === 1
        ? <h1 className="aaos-page-title" id={id} ref={headingRef} {...headingProps}>{title}</h1>
        : <h2 className="aaos-page-title" id={id} ref={headingRef} {...headingProps}>{title}</h2>}
      {description ? <p className="aaos-page-description">{description}</p> : null}
      {meta ? <div className="aaos-page-meta">{meta}</div> : null}
    </div>
    {actions ? <div className="aaos-page-actions">{actions}</div> : null}
  </div>;
}

/** A row of related controls. */
export function Toolbar({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return <div className={classes("aaos-toolbar", className)} role="group" aria-label={label}>{children}</div>;
}

/** A surface that groups one topic. */
export function Panel({ title, description, actions, children, className, tag = "section" }: {
  title?: string;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  tag?: "section" | "div" | "article";
}) {
  const Tag = tag;
  return <Tag className={classes("aaos-panel", className)}>
    {title ? <header className="aaos-panel-header">
      <div className="aaos-panel-heading">
        <h3 className="aaos-panel-title">{title}</h3>
        {description ? <p className="aaos-panel-description">{description}</p> : null}
      </div>
      {actions ? <div className="aaos-panel-actions">{actions}</div> : null}
    </header> : null}
    <div className="aaos-panel-body">{children}</div>
  </Tag>;
}

/** An empty result. It names the state instead of showing a stock picture. */
export function EmptyState({ title, description, action, icon: Icon, compact, headingLevel }: {
  title: string;
  description?: React.ReactNode;
  action?: React.ReactNode;
  icon?: RailIcon;
  compact?: boolean;
  headingLevel?: 2 | 3 | 4;
}) {
  return <div className={classes("aaos-empty", compact && "aaos-empty--compact")}>
    {Icon ? <span className="aaos-empty-mark" aria-hidden><Icon size={19} /></span> : null}
    <div className="aaos-empty-text">
      <strong role={headingLevel?"heading":undefined} aria-level={headingLevel}>{title}</strong>
      {description ? <p>{description}</p> : null}
    </div>
    {action ? <div className="aaos-empty-action">{action}</div> : null}
  </div>;
}

/** A real state message. Errors stay visible and never hide a failed read. */
export function StatusBanner({ tone = "info", title, children, action }: {
  tone?: "info" | "warning" | "danger" | "success";
  title?: string;
  children?: React.ReactNode;
  action?: React.ReactNode;
}) {
  return <div className="aaos-banner" data-tone={tone} role={tone === "danger" ? "alert" : "status"}>
    <span className="aaos-banner-mark" aria-hidden />
    <div className="aaos-banner-text">
      {title ? <strong>{title}</strong> : null}
      {children ? <p>{children}</p> : null}
    </div>
    {action ? <div className="aaos-banner-action">{action}</div> : null}
  </div>;
}

/** The one button shape. Variants carry meaning, not decoration. */
export const Button = React.forwardRef<HTMLButtonElement, React.ComponentProps<typeof AaosButton>>(
  function Button({ className, ...props }, ref) {
    return <AaosButton {...props} ref={ref} className={classes("aaos-button--shell", className)} />;
  },
);

/** The one field shape. */
export const Field = React.forwardRef<HTMLInputElement, React.ComponentProps<typeof AaosField>>(
  function Field({ className, ...props }, ref) {
    return <AaosField {...props} ref={ref} className={classes("aaos-field--shell", className)} />;
  },
);

export type SelectProps = React.SelectHTMLAttributes<HTMLSelectElement> & { label?: string; className?: string };

/** The one select shape. */
export const Select = React.forwardRef<HTMLSelectElement, SelectProps>(
  function Select({ label, className, id, children, ...props }, ref) {
    const generated = React.useId();
    const selectId = id ?? generated;
    const control = <select {...props} ref={ref} id={selectId} className={classes("aaos-select", className)}>{children}</select>;
    if (!label) return control;
    return <div className="aaos-field">
      <label htmlFor={selectId}>{label}</label>
      {control}
    </div>;
  },
);
