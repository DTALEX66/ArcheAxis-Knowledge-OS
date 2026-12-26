import { object } from "./exchangeProof";

type Node = { id: string; label: string; details?: string; position?: { x: number; y: number } };
type Edge = { id: string; from: string; to: string; label?: string };
export type SavedDiagram = { description?: string; nodes: Node[]; edges: Edge[]; order: string[] };
export type DiagramStep = { kind: "reveal" | "highlight" | "annotation"; node: string; text?: string }
  | { kind: "state"; nodes: [string, boolean][]; text: string }
  | { kind: "speech"; text: string } | { kind: "unsupported" };

export function diagramPlaybackLength(steps: DiagramStep[] = []): number {
  return steps.some(step => step.kind !== "unsupported") ? steps.length : 0;
}

const bounded = (value: unknown, size: number): value is string =>
  typeof value === "string" && value.length <= size && value.trim().length > 0;
const point = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= 1e6;

export function diagramConfig(value: unknown): SavedDiagram | undefined {
  return parseDiagramConfig(value, false);
}

function parseDiagramConfig(value: unknown, donorSvg: boolean): SavedDiagram | undefined {
  const config = object(value);
  if ((config.type !== undefined && config.type !== "diagram")
    || (!(donorSvg && config.diagramType === undefined)
      && !["flowchart", "mindmap", "hierarchy", "system"].includes(config.diagramType as string))
    || (config.description !== undefined && !bounded(config.description, 4096))
    || !Array.isArray(config.nodes) || !config.nodes.length || config.nodes.length > 64
    || !Array.isArray(config.edges) || config.edges.length > 256) return;
  const nodes: Node[] = [];
  const edges: Edge[] = [];
  const nodeIds = new Set<string>();
  const edgeIds = new Set<string>();
  for (const entry of config.nodes) {
    const { id, label, details: rawDetails, position } = object(entry);
    const details = donorSvg && rawDetails === "" ? undefined : rawDetails;
    if (!bounded(id, 128) || nodeIds.has(id) || !bounded(label, 256)
      || (details !== undefined && !bounded(details, 4096))) return;
    const { x, y } = position === undefined ? {} : object(position);
    if (position !== undefined && (!point(x) || !point(y))) return;
    nodeIds.add(id);
    nodes.push({ id, label, details, position: point(x) && point(y) ? { x, y } : undefined });
  }
  // The frozen SVG donor example omits identities on every edge. These IDs
  // are local to the reader and remain stable in the stored array order.
  const assignEdgeIds = donorSvg && config.edges.every(entry => !Object.hasOwn(object(entry), "id"));
  for (const [index, entry] of config.edges.entries()) {
    const { id = assignEdgeIds ? `donor-edge-${index + 1}` : undefined, from, to, label: rawLabel } = object(entry);
    const label = donorSvg && rawLabel === "" ? undefined : rawLabel;
    if (!bounded(id, 128) || edgeIds.has(id) || typeof from !== "string" || typeof to !== "string"
      || !nodeIds.has(from) || !nodeIds.has(to) || (label !== undefined && !bounded(label, 256))) return;
    edgeIds.add(id);
    edges.push({ id, from, to, label });
  }
  const order = config.revealOrder ?? [];
  if (!Array.isArray(order) || order.length > nodes.length || new Set(order).size !== order.length
    || !order.every(id => typeof id === "string" && nodeIds.has(id))) return;
  return { description: config.description, nodes, edges, order: [...new Set([...order, ...nodeIds])] };
}

export function diagramConfigFromHtml(html: string): SavedDiagram | undefined {
  // Template contents are inert. Read only the donor JSON script as text and never adopt any nodes.
  const template = document.createElement("template");
  template.innerHTML = html;
  const entries = template.content.querySelectorAll('[id="widget-config"]');
  if (entries.length !== 1) return;
  const entry = entries[0];
  const svg = "http://www.w3.org/2000/svg";
  const parent = entry.parentElement;
  const xhtml = "http://www.w3.org/1999/xhtml";
  const before = entry.previousElementSibling;
  const donorSvg = (entry.namespaceURI === svg && parent?.namespaceURI === svg && parent.localName === "svg")
    || (entry.namespaceURI === xhtml && entry.parentNode === template.content
      && before?.namespaceURI === svg && before.localName === "svg");
  if (entry.localName !== "script" || (!donorSvg && entry.namespaceURI !== xhtml)
    || entry.getAttribute("type") !== "application/json" || entry.hasAttribute("src")
    || entry.hasAttributeNS("http://www.w3.org/1999/xlink", "href") || entry.hasAttribute("href")) return;
  return parseDiagramConfig(JSON.parse(entry.textContent ?? ""), donorSvg);
}

/** Project the donor's widget actions against graph node IDs, without resolving selector syntax. */
export function diagramSteps(actions: unknown[], graph: SavedDiagram): DiagramStep[] {
  const nodes = new Set(graph.nodes.map(node => node.id));
  return actions.map(value => {
    const action = object(value);
    const { type, target, content, text } = action;
    if (type === "speech" && bounded(text, 16000)) return { kind: "speech", text };
    if (type === "widget_setState") {
      const state = action.state;
      if (!state || typeof state !== "object" || Array.isArray(state)
        || (content !== undefined && !bounded(content, 4096))) return { kind: "unsupported" };
      const entries = Object.entries(state);
      if (!entries.length || entries.length > nodes.size) return { kind: "unsupported" };
      const states: [string, boolean][] = [];
      for (const [id, active] of entries) {
        if (!nodes.has(id) || typeof active !== "boolean") return { kind: "unsupported" };
        states.push([id, active]);
      }
      return { kind: "state", nodes: states, text: content ?? "已更新图表节点状态。" };
    }
    const kind = type === "widget_reveal" ? "reveal" : type === "widget_highlight" ? "highlight"
      : type === "widget_annotation" ? "annotation" : undefined;
    if (!kind || !bounded(target, 129) || (content !== undefined && !bounded(content, 4096))) return { kind: "unsupported" };
    const node = nodes.has(target) ? target : target.startsWith("#") ? target.slice(1) : target;
    if (!nodes.has(node)) return { kind: "unsupported" };
    return { kind, node, text: content };
  });
}
