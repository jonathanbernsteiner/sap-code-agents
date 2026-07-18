/**
 * Deterministic edges → Mermaid conversion (Phase 4).
 * The LLM never writes Mermaid: this module computes diagrams purely from
 * call_edges rows, with stable ordering.
 */
import { query } from "../db/client";

export interface DiagramEdge {
  from: string;
  to: string;
  kind: string;
  resolved: boolean;
}

function nodeId(name: string): string {
  return "n_" + name.replace(/[^A-Za-z0-9_]/g, "_").toLowerCase();
}

/** Pure function: edges → Mermaid flowchart. Deterministic (sorted). */
export function edgesToMermaid(edges: DiagramEdge[], focus?: string): string {
  const lines: string[] = ["graph LR"];
  const nodes = new Map<string, boolean>(); // name -> resolved (any edge says it's in-workspace)
  for (const e of [...edges].sort((a, b) => (a.from + a.to).localeCompare(b.from + b.to))) {
    if (!nodes.has(e.from)) nodes.set(e.from, true);
    nodes.set(e.to, (nodes.get(e.to) ?? false) || e.resolved);
  }
  for (const [name, resolved] of [...nodes.entries()].sort()) {
    const id = nodeId(name);
    const label = resolved ? name : `${name} (not in workspace)`;
    lines.push(`  ${id}["${label}"]`);
    if (focus && name === focus) lines.push(`  style ${id} fill:#F04E0D,color:#fff`);
    else if (!resolved) lines.push(`  style ${id} stroke-dasharray:4,fill:#FAF8F5`);
  }
  const seen = new Set<string>();
  for (const e of [...edges].sort((a, b) => (a.from + a.to + a.kind).localeCompare(b.from + b.to + b.kind))) {
    const key = `${e.from}->${e.to}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const arrow = e.resolved ? "-->" : "-.->";
    lines.push(`  ${nodeId(e.from)} ${arrow}|${e.kind}| ${nodeId(e.to)}`);
  }
  return lines.join("\n");
}

/** Load the 1-hop neighborhood of an object and compute its diagram. */
export async function diagramForObject(workspaceId: string, objectName: string): Promise<string | null> {
  const obj = await query<{ id: string; name: string }>(
    `select id, name from objects where workspace_id = $1 and name = $2 limit 1`,
    [workspaceId, objectName.toUpperCase()]
  );
  if (obj.length === 0) return null;

  const outbound = await query<{ callee_name: string; kind: string; resolved: boolean }>(
    `select callee_name, kind, (callee_id is not null) as resolved
     from call_edges where workspace_id = $1 and caller_id = $2
     order by callee_name limit 40`,
    [workspaceId, obj[0].id]
  );
  const inbound = await query<{ caller_name: string; kind: string }>(
    `select o.name as caller_name, e.kind
     from call_edges e join objects o on o.id = e.caller_id
     where e.workspace_id = $1 and (e.callee_id = $2 or e.callee_name = $3)
     order by o.name limit 40`,
    [workspaceId, obj[0].id, obj[0].name]
  );

  const edges: DiagramEdge[] = [
    ...inbound.map((e) => ({ from: e.caller_name, to: obj[0].name, kind: e.kind, resolved: true })),
    ...outbound.map((e) => ({ from: obj[0].name, to: e.callee_name, kind: e.kind, resolved: e.resolved })),
  ];
  if (edges.length === 0) return `graph LR\n  ${nodeId(obj[0].name)}["${obj[0].name}"]\n  style ${nodeId(obj[0].name)} fill:#F04E0D,color:#fff`;
  return edgesToMermaid(edges, obj[0].name);
}
