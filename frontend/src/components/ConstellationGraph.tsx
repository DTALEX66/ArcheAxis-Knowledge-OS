/// <reference types="vite/client" />
import { useEffect, useLayoutEffect, useId, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import noticeUrl from "./neural-creator-NOTICE.txt?url";
import { qualityProfiles, useVisibilityState, type QualityProfile } from "../runtime/performance";
import {
  GRAPH_GROUPS, GRAPH_SIZE, boundViewport, buildAdjacency, curvePoint, edgeCurve, edgeLanes, graphLabel,
  fitViewport, layoutConstellation, layoutReadingConstellation, usesReadingLayout, READING_NODE,
  readingGraphLabelLines, readingCardEdgeCurve, readingEdgeLabelPoints, cameraReadingScale, seededStars, springStep, stableSeed, zoomViewport,
  type ConstellationEdge, type ConstellationNode, type Curve, type GraphGroupId, type Point, type Spring, type Viewport,
} from "../presentation/neuralGraph";
import "./ConstellationGraph.css";

// The semantic SVG nodes and fixed-version callback remain the existing renderer.
// Upstream visual geometry attribution: ./neural-creator-NOTICE.txt.
export function ConstellationGraph({ nodes, edges, layoutNodes = nodes, centerId, onOpen, fitAvailableHeight=false, toolbarActions }: {
  nodes: readonly ConstellationNode[]; edges: readonly ConstellationEdge[];
  layoutNodes?: readonly ConstellationNode[];
  centerId: string | null; onOpen: (id: string) => void;
  fitAvailableHeight?: boolean; toolbarActions?: ReactNode;
}) {
  const prefix = "constellation-" + useId().replace(/:/g, "");
  const host = useRef<HTMLDivElement>(null), svg = useRef<SVGSVGElement>(null);
  const nodeElements = useRef(new Map<string, SVGGElement>());
  const pathElements = useRef(new Map<string, SVGPathElement>());
  const labelElements = useRef(new Map<string, SVGTextElement>());
  const particleElements = useRef(new Map<string, SVGCircleElement>());
  const positions = useRef(new Map<string, Point>());
  const sceneTime = useRef(0);
  const documentVisibility = useVisibilityState();
  const [inView, setInView] = useState(true);
  const [reduced, setReduced] = useState(() => typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const [quality, setQuality] = useState<QualityProfile>("medium");
  const [paused, setPaused] = useState(false);
  const [focusedGroup, setFocusedGroup] = useState<GraphGroupId | null>(null);
  const [hovered, setHovered] = useState<string | null>(null), [focusedNode, setFocusedNode] = useState<string | null>(null);
  const [viewport, setViewport] = useState<Viewport>({ x: 0, y: 0, scale: 1 });
  const [readingScale,setReadingScale]=useState(1);
  const manualViewport=useRef(false);
  const pan = useRef<{ pointer: number; origin: Point; viewport: Viewport } | null>(null);
  const large = nodes.length > 160 || edges.length > 350;
  const effectiveQuality = large ? "low" : quality;
  const visible = documentVisibility === "visible" && inView;
  const animated = visible && !reduced && !paused && effectiveQuality !== "low" && nodes.length > 0;
  // Layout slots use the complete loaded projection, so local filters never move a retained node.
  const readable=usesReadingLayout(layoutNodes);
  const layout = useMemo(() => (readable?layoutReadingConstellation:layoutConstellation)(layoutNodes, centerId, focusedGroup), [layoutNodes, centerId, focusedGroup,readable]);
  const adjacency = useMemo(() => buildAdjacency(nodes, edges), [nodes, edges]);
  const activeId = hovered ?? focusedNode;
  const highlighted = activeId ? adjacency.get(activeId) : null;
  const drawableEdges = useMemo(() => edges.filter(edge => layout.positions.has(edge.from) && layout.positions.has(edge.to)), [edges, layout]);
  const lanes = useMemo(() => edgeLanes(drawableEdges), [drawableEdges]);
  const smallLabels=readable&&drawableEdges.length<=12;
  const overviewNames=drawableEdges.length>350||(readable&&!smallLabels);
  const labelPoints=useMemo(()=>smallLabels?readingEdgeLabelPoints(
    new Map(drawableEdges.map(edge=>[edge.id,(readable?readingCardEdgeCurve:edgeCurve)(layout.positions.get(edge.from)!,layout.positions.get(edge.to)!,lanes.get(edge.id))])),
    drawableEdges,nodes.map(node=>layout.positions.get(node.id)!)):null,[smallLabels,drawableEdges,nodes,layout,lanes,readable]);
  const fitPadding=readable?{x:130,y:64}:{x:100,y:65};
  const allPoints = useMemo(() => {
    const points = [...nodes.map(node => layout.positions.get(node.id)!).filter(Boolean), ...(readable?[]:layout.groups.map(group => group.anchor)), layout.center];
    for (const edge of drawableEdges) {
      const curve = (readable?readingCardEdgeCurve:edgeCurve)(layout.positions.get(edge.from)!, layout.positions.get(edge.to)!, lanes.get(edge.id));
      points.push(curve.c1, curve.c2);
    }
    return points;
  }, [layout, nodes, drawableEdges, lanes,readable]);
  const reverse = useMemo(() => new Set(drawableEdges.map(edge => JSON.stringify([edge.from, edge.to]))), [drawableEdges]);
  const particles = useMemo(() => effectiveQuality === "low" ? new Set<string>() : new Set(drawableEdges.slice().sort((a, b) => stableSeed(a.id) - stableSeed(b.id)).slice(0, effectiveQuality === "high" ? 32 : 16).map(edge => edge.id)), [drawableEdges, effectiveQuality]);
  const stars = useMemo(() => seededStars("aaos-neural-sky-v1", effectiveQuality === "low" ? 35 : effectiveQuality === "high" ? 150 : 90), [effectiveQuality]);

  // Preserve the existing business scroll owner, and only budget the real SVG
  // from the remaining visible space. The normal renderer and camera are shared.
  useLayoutEffect(()=>{
    if(!fitAvailableHeight||typeof window.matchMedia!=="function")return;
    const el=svg.current,root=host.current,owner=el?.closest<HTMLElement>(".stitch-relations-page");if(!el||!root||!owner)return;
    const desktop=window.matchMedia("(min-width:1240px) and (min-height:640px)");let frame=0,last=-1;
    const measure=()=>{frame=0;if(!desktop.matches||owner.clientHeight===0){el.style.removeProperty("--relation-viewport-budget");last=-1;return;}
      const before=el.getBoundingClientRect().top-owner.getBoundingClientRect().top-owner.clientTop+owner.scrollTop;
      const legend=root.querySelector<HTMLElement>(":scope > .cg-legend");const after=(legend?.getBoundingClientRect().height??0)+8;
      const next=Math.max(160,Math.min(620,Math.floor(owner.clientHeight-before-after)));
      if(Math.abs(next-last)>1){el.style.setProperty("--relation-viewport-budget",`${next}px`);last=next;}
    };
    const schedule=()=>{if(!frame)frame=requestAnimationFrame(measure);};
    const observer=typeof ResizeObserver!=="undefined"?new ResizeObserver(schedule):null;
    for(const candidate of [owner,owner.querySelector(".stitch-relations-context"),root.querySelector(".cg-toolbar"),...root.querySelectorAll(".cg-budget"),root.querySelector(".cg-legend")])if(candidate)observer?.observe(candidate);
    measure();window.addEventListener("resize",schedule);desktop.addEventListener?.("change",schedule);
    return()=>{observer?.disconnect();window.removeEventListener("resize",schedule);desktop.removeEventListener?.("change",schedule);if(frame)cancelAnimationFrame(frame);el.style.removeProperty("--relation-viewport-budget");};
  },[fitAvailableHeight,large,edges.length,drawableEdges.length,overviewNames]);

  // The real SVG may be letterboxed in a narrow business pane. At 100% keep
  // a reading-size camera; explicit Fit remains the complete overview.
  useEffect(()=>{
    const element=svg.current;if(!element)return;
    const measure=()=>{
      const size=element.getBoundingClientRect();
      const next=cameraReadingScale(size.width,size.height,readable);
      setReadingScale(previous=>Math.abs(previous-next)<.01?previous:next);
      if(!manualViewport.current)setViewport(previous=>Math.abs(previous.scale-next)<.01?previous:
        zoomViewport({x:0,y:0,scale:1},next));
    };
    measure();
    if(typeof ResizeObserver!=="undefined"){const observer=new ResizeObserver(measure);observer.observe(element);return()=>observer.disconnect();}
    window.addEventListener("resize",measure);return()=>window.removeEventListener("resize",measure);
  },[readable]);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const change = () => setReduced(media.matches); change();
    if (media.addEventListener) { media.addEventListener("change", change); return () => media.removeEventListener("change", change); }
    media.addListener(change); return () => media.removeListener(change);
  }, []);
  useEffect(() => {
    if (!host.current || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(entries => setInView(entries.some(entry => entry.isIntersecting)));
    observer.observe(host.current); return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!visible) {
      const pointer = pan.current?.pointer;
      if (pointer !== undefined && svg.current?.hasPointerCapture?.(pointer)) svg.current.releasePointerCapture(pointer);
      pan.current = null;
    }
  }, [visible]);
  // A filter can remove the focused group's items. Clear view focus only, never data.
  useEffect(() => {
    if (focusedGroup && !nodes.some(node => node.id !== centerId && node.group === focusedGroup)) setFocusedGroup(null);
  }, [nodes, centerId, focusedGroup]);

  useEffect(() => {
    const state = new Map<string, { x: Spring; y: Spring }>();
    for (const [id, target] of layout.positions) {
      const old = positions.current.get(id) ?? target;
      state.set(id, { x: { x: old.x, velocity: 0 }, y: { x: old.y, velocity: 0 } });
    }
    const current = new Map<string, Point>();
    const curves = new Map<string, Curve>();
    const applyGeometry = () => {
      for (const [id, point] of current) nodeElements.current.get(id)?.setAttribute("transform", `translate(${point.x} ${point.y})`);
      for (const edge of drawableEdges) {
        const a = current.get(edge.from), b = current.get(edge.to); if (!a || !b) continue;
        const curve = (readable?readingCardEdgeCurve:edgeCurve)(a, b, lanes.get(edge.id)); curves.set(edge.id, curve);
        pathElements.current.get(edge.id)?.setAttribute("d", curve.path);
      }
      const readablePoints=smallLabels?readingEdgeLabelPoints(curves,drawableEdges,
        nodes.map(node=>current.get(node.id)!).filter(Boolean)):null;
      for(const edge of drawableEdges){
        const curve=curves.get(edge.id),element=labelElements.current.get(edge.id);if(!curve||!element)continue;
        const midpoint=curvePoint(curve,.5),point=readablePoints?.get(edge.id);
        element.setAttribute("x",String(point?.x??midpoint.x));
        element.setAttribute("y",String(point?.y??(midpoint.y-8)));
        if(smallLabels)element.setAttribute("visibility",point?"visible":"hidden");
        else if(overviewNames)element.setAttribute("visibility","hidden");
        else element.removeAttribute("visibility");
      }
      positions.current = new Map(current);
    };
    // Snap without any continuing frame loop in low/reduced/hidden states.
    for (const [id, target] of layout.positions) current.set(id, animated ? { x: state.get(id)!.x.x, y: state.get(id)!.y.x } : target);
    applyGeometry();
    if (!animated || typeof requestAnimationFrame !== "function") return;
    let frame = 0, previous = performance.now(), drawn = previous, moving = true;
    const interval = 1000 / qualityProfiles[effectiveQuality].maxFPS;
    const step = (now: number) => {
      const elapsed = Math.max(0, Math.min(1 / 30, (now - previous) / 1000)); previous = Math.max(previous, now);
      sceneTime.current += elapsed;
      if (now - drawn >= interval - .5) {
        const seconds = Math.max(0, Math.min(1 / 30, (now - drawn) / 1000)); drawn = now;
        if (moving) {
          moving = false;
          for (const [id, target] of layout.positions) {
            const point = state.get(id)!;
            point.x = springStep(point.x, target.x, seconds); point.y = springStep(point.y, target.y, seconds);
            const settled = Math.abs(point.x.x - target.x) + Math.abs(point.y.x - target.y) + Math.abs(point.x.velocity) + Math.abs(point.y.velocity) < .08;
            current.set(id, settled ? target : { x: point.x.x, y: point.y.x });
            moving ||= !settled;
          }
          applyGeometry();
        }
        for (const id of particles) {
          const curve = curves.get(id), element = particleElements.current.get(id); if (!curve || !element) continue;
          const u = (sceneTime.current * .12 + stableSeed(id) / 4294967296) % 1;
          const point = curvePoint(curve, u);
          element.setAttribute("cx", String(point.x)); element.setAttribute("cy", String(point.y));
          element.setAttribute("opacity", String(Math.sin(u * Math.PI) * .85));
        }
      }
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [layout, drawableEdges, lanes, particles, animated, effectiveQuality,smallLabels,nodes,readable,overviewNames]);

  function changeViewport(next: Viewport) { manualViewport.current=true;setViewport(boundViewport(next, allPoints)); }
  function readingHome() {manualViewport.current=false;setViewport(zoomViewport({x:0,y:0,scale:1},readingScale));}
  function fitAll(){changeViewport(fitViewport(allPoints,fitPadding));}
  function focusGroup(group: GraphGroupId | null) {
    setFocusedGroup(group); setHovered(null); setFocusedNode(null);
    const nextLayout = (readable?layoutReadingConstellation:layoutConstellation)(layoutNodes, centerId, group);
    const points = [...nodes.map(node => nextLayout.positions.get(node.id)!).filter(Boolean), ...(readable?[]:nextLayout.groups.map(item => item.anchor))];
    for (const edge of drawableEdges) {
      const a = nextLayout.positions.get(edge.from), b = nextLayout.positions.get(edge.to);
      if (a && b) { const curve = (readable?readingCardEdgeCurve:edgeCurve)(a, b, lanes.get(edge.id)); points.push(curve.c1, curve.c2); }
    }
    if(!group){readingHome();return;}
    manualViewport.current=true;
    const fitted=fitViewport(points,fitPadding), scale=Math.max(fitted.scale,readingScale);
    // Sparse graphs stay centered; a large focused star cluster opens at a
    // real member rather than zooming out until its labels disappear.
    const leading=readable?nextLayout.center:nextLayout.positions.get(nodes.find(node=>node.id!==centerId&&node.group===group)?.id??"");
    setViewport(boundViewport(leading?{x:600-leading.x*scale,y:380-leading.y*scale,scale}:zoomViewport(fitted,scale),points));
  }
  function localPoint(event: { clientX: number; clientY: number }): Point {
    const rect = svg.current?.getBoundingClientRect();
    const ratio=Math.min((rect?.width||GRAPH_SIZE.x)/GRAPH_SIZE.x,(rect?.height||GRAPH_SIZE.y)/GRAPH_SIZE.y);
    // SVG defaults to xMidYMid meet; remove the actual letterbox before panning.
    return { x: (event.clientX-(rect?.left??0)-((rect?.width||GRAPH_SIZE.x)-GRAPH_SIZE.x*ratio)/2)/ratio,
      y: (event.clientY-(rect?.top??0)-((rect?.height||GRAPH_SIZE.y)-GRAPH_SIZE.y*ratio)/2)/ratio };
  }
  const groupCounts = new Map(GRAPH_GROUPS.map(group => [group.id, nodes.filter(node => node.id !== centerId && node.group === group.id).length]));
  const legend=<p className="cg-legend">实线与箭头表示固定关系，暖色弯线表示实际互向连接。{!readable&&"虚线仅表示星团分区。"}{(overviewNames||(smallLabels&&labelPoints&&labelPoints.size<drawableEdges.length))&&"空间不足的完整关系名称请在同版本关系列表查看；连线均保留。"}</p>
  return <div ref={host} className="constellation-graph" data-fit-available-height={fitAvailableHeight||undefined} data-reading-layout={readable} aria-label="同版本关系图" data-license-notice={noticeUrl} data-animated={animated} data-quality={effectiveQuality} data-focus-group={focusedGroup ?? "all"}>
    <div className="cg-toolbar" role="toolbar" aria-label="关系星图控制">
      {toolbarActions}
      <button type="button" aria-label="缩小关系图" disabled={viewport.scale <= .15} onClick={() => changeViewport(zoomViewport(viewport, viewport.scale / 1.2))}>−</button>
      <span aria-label="关系图缩放">{Math.round(viewport.scale / readingScale * 100)}%</span>
      <button type="button" aria-label="放大关系图" disabled={viewport.scale >= 2.5} onClick={() => changeViewport(zoomViewport(viewport, viewport.scale * 1.2))}>＋</button>
      <button type="button" onClick={fitAll}>适应全部节点</button>
      <button type="button" aria-label="重置关系图视角" title="返回阅读尺度" onClick={readingHome}>重置关系图视角</button>
      <details className="cg-options"><summary>显示与分类</summary><div>
      <button type="button" aria-pressed={!focusedGroup} onClick={() => focusGroup(null)}>全部星团</button>
      {GRAPH_GROUPS.map(group => <button type="button" key={group.id} disabled={!groupCounts.get(group.id)} aria-pressed={focusedGroup === group.id} onClick={() => focusGroup(group.id)}>{group.label}星团 · {groupCounts.get(group.id) ?? 0}</button>)}
      <label>星图显示质量<select value={quality} onChange={event => setQuality(event.target.value as QualityProfile)}><option value="high">完整装饰</option><option value="medium">均衡装饰</option><option value="low">静态装饰</option></select></label>
      <button type="button" disabled={reduced || effectiveQuality === "low"} aria-pressed={paused} onClick={() => setPaused(value => !value)}>{paused ? "继续星图动画" : "暂停星图动画"}</button>
      <p className="cg-help">聚焦星团展开列队；悬停或键盘聚焦查看一跳连接，选择节点打开固定对象。“重置关系图视角”返回阅读尺度，适应全部为总览；对象较多时名称可能缩小。拖动空白平移，聚焦图面后方向键平移、＋/−缩放、Home适应全部。</p>
      {fitAvailableHeight&&legend}
      </div></details>
    </div>
    {large && <p className="cg-budget" aria-live="polite">当前图包含 {nodes.length} 个节点、{edges.length} 条关系，已降低装饰并停止连续动画；全部节点和关系列表保留。</p>}
    {edges.length !== drawableEdges.length && <p className="cg-budget">{edges.length - drawableEdges.length} 条关系端点未出现在当前投影，未绘制连线；完整关系列表保留。</p>}
    <svg ref={svg} className="cg-viewport" viewBox="0 0 1200 760" tabIndex={0} role="group" aria-label="关系星图视口"
      onKeyDown={event => {
        if ((event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229)) return;
        if (event.key === "Escape" && focusedGroup) { event.preventDefault(); event.stopPropagation(); focusGroup(null); return; }
        if (event.target !== event.currentTarget) return;
        if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) { event.preventDefault(); changeViewport({ ...viewport, x: viewport.x + (event.key === "ArrowLeft" ? 60 : event.key === "ArrowRight" ? -60 : 0), y: viewport.y + (event.key === "ArrowUp" ? 60 : event.key === "ArrowDown" ? -60 : 0) }); }
        else if (["+", "=", "-"].includes(event.key)) { event.preventDefault(); changeViewport(zoomViewport(viewport, viewport.scale * (event.key === "-" ? 1 / 1.2 : 1.2))); }
        else if (event.key === "Home") { event.preventDefault(); fitAll(); }
      }}
      onPointerDown={event => {
        if (event.button !== 0 || (event.target as Element).closest("[data-graph-node]")) return;
        pan.current = { pointer: event.pointerId, origin: localPoint(event), viewport };
        event.currentTarget.setPointerCapture?.(event.pointerId);
      }}
      onPointerMove={event => {
        const drag = pan.current; if (!drag || drag.pointer !== event.pointerId || !visible) return;
        const point = localPoint(event); changeViewport({ ...drag.viewport, x: drag.viewport.x + point.x - drag.origin.x, y: drag.viewport.y + point.y - drag.origin.y });
      }}
      onPointerUp={event => { pan.current = null; if (event.currentTarget.hasPointerCapture?.(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId); }}
      onPointerCancel={() => { pan.current = null; }} onLostPointerCapture={() => { pan.current = null; }}>
      <defs>
        <radialGradient id={`${prefix}-cloud`}><stop stopColor="var(--ax-accent)" stopOpacity=".17"/><stop offset="1" stopColor="var(--ax-accent)" stopOpacity="0"/></radialGradient>
        <radialGradient id={`${prefix}-core`}><stop stopColor="#fff8dc"/><stop offset=".16" stopColor="#e8c884" stopOpacity=".9"/><stop offset=".42" stopColor="var(--ax-accent)" stopOpacity=".26"/><stop offset="1" stopColor="var(--ax-accent)" stopOpacity="0"/></radialGradient>
        <radialGradient id={`${prefix}-spark`}><stop stopColor="#fff6d5"/><stop offset="1" stopColor="#e8c884" stopOpacity="0"/></radialGradient>
        <marker id={`${prefix}-arrow`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="context-stroke"/></marker>
        <clipPath id={`${prefix}-node-label`}><rect x={readable?-98:-61} y={readable?-39:-19} width={readable?212:137} height={readable?58:23}/></clipPath>
      </defs>
      <g aria-hidden="true" pointerEvents="none">
        <ellipse cx="340" cy="310" rx="600" ry="230" fill={`url(#${prefix}-cloud)`} transform="rotate(-22 340 310)"/>
        <ellipse cx="960" cy="400" rx="450" ry="300" fill={`url(#${prefix}-cloud)`}/>
        {stars.map((star, i) => <circle key={i} className="cg-star" cx={star.x} cy={star.y} r={star.radius} opacity={star.opacity} style={{ "--cg-phase": `${-star.phase}s` } as CSSProperties}/>)}
      </g>
      <g data-graph-viewport="" transform={`translate(${viewport.x} ${viewport.y}) scale(${viewport.scale})`}>
        <g aria-hidden="true" pointerEvents="none">
          <circle className="cg-core-glow" cx={layout.center.x} cy={layout.center.y} r="160" fill={`url(#${prefix}-core)`}/>
          {[0, 1, 2].map(i => <ellipse key={i} cx={layout.center.x} cy={layout.center.y} rx={85 + i * 20} ry={24 + i * 9} transform={`rotate(-22 ${layout.center.x} ${layout.center.y})`} className="cg-core-ring"/>)}
          {!readable && layout.groups.map(group => <g key={group.id} className={focusedGroup && focusedGroup !== group.id ? "cg-dim-region" : ""}>
            <path d={edgeCurve(layout.center, group.anchor).path} className="cg-region-thread"/>
            <ellipse cx={group.anchor.x} cy={group.anchor.y} rx="165" ry="92" fill={`url(#${prefix}-cloud)`}/>
            <text x={group.anchor.x} y={group.anchor.y - 77} className="cg-group-name" textAnchor="middle">{group.label} · {groupCounts.get(group.id) ?? 0}</text>
          </g>)}
        </g>
        {drawableEdges.map(edge => {
          const curve = (readable?readingCardEdgeCurve:edgeCurve)(layout.positions.get(edge.from)!, layout.positions.get(edge.to)!, lanes.get(edge.id));
          const midpoint = curvePoint(curve, .5), mutual = edge.from !== edge.to && reverse.has(JSON.stringify([edge.to, edge.from]));
          const lit = !highlighted || (highlighted.has(edge.from) && highlighted.has(edge.to));
          return <g key={edge.id} data-relation-edge={edge.sourceId ?? edge.id} className={`cg-edge ${mutual ? "cg-mutual" : ""} ${lit ? "cg-lit" : "cg-dim"}`}>
            <title>{edge.direction === "backlink" ? "反链" : "出链"} · {edge.label || edge.kind}</title>
            <path ref={element => { if (element) pathElements.current.set(edge.id, element); else pathElements.current.delete(edge.id); }} d={curve.path} fill="none" markerEnd={`url(#${prefix}-arrow)`}/>
            <text ref={element => { if (element) labelElements.current.set(edge.id, element); else labelElements.current.delete(edge.id); }} data-relation-label={edge.sourceId ?? edge.id} x={labelPoints?.get(edge.id)?.x??midpoint.x} y={labelPoints?.get(edge.id)?.y??midpoint.y-8} visibility={overviewNames?"hidden":smallLabels?(labelPoints?.has(edge.id)?"visible":"hidden"):undefined} textAnchor="middle" className="cg-edge-label"><title>{edge.label || edge.kind}</title>{readable?graphLabel(edge.label||edge.kind,10):(edge.label || edge.kind).slice(0, 20)}</text>
            {particles.has(edge.id) && <circle ref={element => { if (element) particleElements.current.set(edge.id, element); else particleElements.current.delete(edge.id); }} className="cg-particle" aria-hidden="true" pointerEvents="none" opacity="0" r="6" cx={midpoint.x} cy={midpoint.y} fill={`url(#${prefix}-spark)`}/>}</g>;
        })}
        {nodes.map(node => {
          const point = layout.positions.get(node.id)!;
          const accessLabel=node.status==="resolved" ? "固定对象可读" : "目标不可用";
          const lit = !highlighted || highlighted.has(node.id), selected = node.id === activeId;
          return <g key={node.id} ref={element => { if (element) nodeElements.current.set(node.id, element); else nodeElements.current.delete(node.id); }}
            data-graph-node={node.id} data-highlighted={selected ? "selected" : lit ? "true" : "false"}
            className={`cg-node ${node.id === centerId ? "cg-center-node" : ""} ${lit ? "cg-lit" : "cg-dim"} ${selected ? "cg-selected" : ""}`}
            transform={`translate(${point.x} ${point.y})`} role="button" aria-label={`图节点 ${node.referenceLabel} · ${accessLabel}`}
            aria-disabled={node.status !== "resolved"} tabIndex={node.status === "resolved" ? 0 : -1}
            onMouseEnter={() => setHovered(node.id)} onMouseLeave={() => setHovered(null)} onFocus={() => {
              setFocusedNode(node.id);
      const position = positions.current.get(node.id) ?? point;
              const x = position.x * viewport.scale + viewport.x, y = position.y * viewport.scale + viewport.y;
              const insetX=(readable?READING_NODE.halfWidth:86)*viewport.scale+12, insetY=(readable?READING_NODE.halfHeight:27)*viewport.scale+12;
              if (x < insetX || x > GRAPH_SIZE.x-insetX || y < insetY || y > GRAPH_SIZE.y-insetY) changeViewport({ ...viewport, x: 600 - position.x * viewport.scale, y: 380 - position.y * viewport.scale });
            }} onBlur={() => setFocusedNode(null)}
            onClick={() => node.status === "resolved" && onOpen(node.id)}
            onKeyDown={event => { if ((event.key === "Enter" || event.key === " ") && !(event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) && node.status === "resolved") { event.preventDefault(); event.stopPropagation(); onOpen(node.id); } }}>
            <title>{node.label} · {node.referenceLabel} · {accessLabel}</title>
            <rect data-relation-node={node.id} x={readable?-READING_NODE.halfWidth:-86} y={readable?-READING_NODE.halfHeight:-27} width={readable?READING_NODE.halfWidth*2:172} height={readable?READING_NODE.halfHeight*2:54} rx="12"/>
            <circle className="cg-node-star" cx={readable?-108:-72} cy={readable?-24:-6} r={node.id === centerId ? 4 : 2.8}/>
            <text className="cg-node-name" clipPath={`url(#${prefix}-node-label)`} x={readable?-96:-61} y={readable?-17:-3}>{readable?readingGraphLabelLines(node.label).map((line,index)=><tspan key={index} x="-96" dy={index===0?0:24}>{line}</tspan>):graphLabel(node.label)}</text>
            <text className="cg-node-meta" x={readable?-96:-61} y={readable?33:15}>{accessLabel}</text>
          </g>;
        })}
      </g>
    </svg>
    {!nodes.length && <p className="cg-empty">此页没有可绘制的节点；扫描范围与关系列表见下方。</p>}
    {!fitAvailableHeight&&legend}
  </div>;
}
