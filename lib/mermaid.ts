import type { FlowchartDiagramData } from "./chapter";

type Node = FlowchartDiagramData["nodes"][number];
type Edge = FlowchartDiagramData["edges"][number];

/**
 * Converts the small Mermaid subset used by chapter data (flowchart / sequenceDiagram)
 * into nodes + edges, so it renders with the existing FlowchartDiagram.
 * Returns null when the source is not a supported diagram.
 */
export function mermaidToFlowchart(code: string, description?: string): FlowchartDiagramData | null {
  const lines = code.replace(/\r\n?/g, "\n").split("\n").map((l) => l.trim()).filter(Boolean);
  const kind = lines[0]?.split(/\s+/)[0];
  const body = lines.slice(1);
  const graph = kind === "flowchart" || kind === "graph" ? parseFlowchart(body) : kind === "sequenceDiagram" ? parseSequence(body) : null;
  return graph && graph.nodes.length ? { type: "flowchart", description, ...graph } : null;
}

// A node reference: id, optionally followed by ["text"] (box) or {"text"} (decision).
const NODE = /^([A-Za-z_][\w-]*)(?:\[\s*"?([^\]"]*)"?\s*\]|\{\s*"?([^}"]*)"?\s*\}|\(\s*"?([^)"]*)"?\s*\))?/;
const ARROW = /^\s*-->\s*(?:\|([^|]*)\|)?\s*/;

function parseFlowchart(lines: string[]): { nodes: Node[]; edges: Edge[] } {
  const nodes = new Map<string, Node>();
  const edges: Edge[] = [];

  const readNode = (src: string): [string, string] | null => {
    const m = NODE.exec(src);
    if (!m) return null;
    const [whole, id, box, decision, round] = m;
    const label = box ?? decision ?? round;
    if (label !== undefined) nodes.set(id, { id, label, ...(decision !== undefined ? { shape: "decision" } : {}) });
    else if (!nodes.has(id)) nodes.set(id, { id, label: id });
    return [id, src.slice(whole.length)];
  };

  for (const line of lines) {
    let current = readNode(line);
    while (current) {
      const [from, rest] = current;
      const arrow = ARROW.exec(rest);
      if (!arrow) break;
      const next = readNode(rest.slice(arrow[0].length));
      if (!next) break;
      edges.push({ from, to: next[0], ...(arrow[1]?.trim() ? { label: arrow[1].trim() } : {}) });
      current = next;
    }
  }
  return { nodes: [...nodes.values()], edges };
}

const PARTICIPANT = /^(?:participant|actor)\s+(\S+)(?:\s+as\s+(.+))?$/;
const MESSAGE = /^(.+?)\s*(?:->>|-->>|->|-->|-x|--x)\s*(.+?)\s*:\s*(.*)$/;

/** A sequence diagram becomes one step per message, in order; alt/else becomes a decision. */
function parseSequence(lines: string[]): { nodes: Node[]; edges: Edge[] } {
  const names = new Map<string, string>();
  const nodes: Node[] = [];
  const edges: Edge[] = [];
  const name = (id: string) => names.get(id) ?? id;
  const link = (from: string, to: string, label?: string) => edges.push({ from, to, ...(label ? { label } : {}) });

  // `tails` are the open ends the next step attaches to; `pending` is the label of the branch being entered.
  let tails: string[] = [];
  let pending: string | undefined;
  const add = (node: Node) => {
    nodes.push(node);
    for (const t of tails) link(t, node.id, tails.length === 1 ? pending : undefined);
    tails = [node.id];
    pending = undefined;
  };
  const blocks: { decision: string; ends: string[] }[] = [];

  for (const line of lines) {
    const p = PARTICIPANT.exec(line);
    if (p) {
      names.set(p[1], p[2] ?? p[1]);
      continue;
    }
    const alt = /^(?:alt|opt)\s*(.*)$/.exec(line);
    if (alt) {
      const id = `d${nodes.length}`;
      add({ id, label: alt[1] || "?", shape: "decision" });
      blocks.push({ decision: id, ends: [] });
      continue;
    }
    const other = /^else\s*(.*)$/.exec(line);
    if (other && blocks.length) {
      const block = blocks[blocks.length - 1];
      block.ends.push(...tails);
      tails = [block.decision];
      pending = other[1] || undefined;
      continue;
    }
    if (line === "end" && blocks.length) {
      const block = blocks.pop()!;
      tails = [...block.ends, ...tails];
      continue;
    }
    const m = MESSAGE.exec(line);
    if (m) {
      const [, from, to, text] = m;
      const label = from === to ? `${name(from)}: ${text}` : `${name(from)} → ${name(to)}: ${text}`;
      add({ id: `m${nodes.length}`, label });
    }
  }
  return { nodes, edges };
}
