/**
 * The four workspace-scoped agent tools (Phase 4).
 *
 * Every number returned here is computed by SQL — the model only relays it.
 * Unresolved call targets are visibly marked; usage rows carry their
 * `simulated` flag so the model can (and must) label synthetic data.
 */
import type Anthropic from "@anthropic-ai/sdk";
import { query } from "../db/client";

export const TOOL_DEFINITIONS: Anthropic.Tool[] = [
  {
    name: "search_objects",
    description:
      "Search objects in the current workspace by name or summary text. Returns name, type, category, parse status and a summary snippet. Use this first to find relevant objects.",
    input_schema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Substring to match against object names and summaries (case-insensitive)" },
        limit: { type: "integer", description: "Max results (default 10, max 20)" },
      },
      required: ["query"],
    },
  },
  {
    name: "read_object",
    description:
      "Read one object: full metadata, the Haiku-generated summary, and the raw ABAP source (truncated if very large). Use the exact object name.",
    input_schema: {
      type: "object",
      properties: {
        name: { type: "string", description: "Exact object name, e.g. ZCL_GM_MOVEMENT_SERVICE" },
      },
      required: ["name"],
    },
  },
  {
    name: "where_used",
    description:
      "Dependency lookup for one object: which objects call/reference it (callers), and what it calls/references (callees). Targets not in the workspace are marked '[not in workspace]' — never assume what they do.",
    input_schema: {
      type: "object",
      properties: {
        name: { type: "string", description: "Exact object name" },
      },
      required: ["name"],
    },
  },
  {
    name: "get_usage_stats",
    description:
      "Usage statistics (24-month call counts, last execution). Without a name: returns most-used and zero-usage objects for the workspace. With a name: that object's row. If usage is simulated, every result says so — repeat that label in your answer.",
    input_schema: {
      type: "object",
      properties: {
        name: { type: "string", description: "Optional exact object name" },
      },
      required: [],
    },
  },
];

const SOURCE_LIMIT = 28_000;

/**
 * Resolve a workspace by name. When companyId is given (all API paths),
 * visibility is company-scoped: own workspaces plus global examples.
 * Without it (trusted scripts: seeder, benchmark, report job) the lookup is
 * unrestricted.
 */
export async function resolveWorkspace(
  name: string,
  companyId?: string
): Promise<{ id: string; simulated_usage: boolean } | null> {
  const rows = await query<{ id: string; simulated_usage: boolean }>(
    companyId
      ? `select id, simulated_usage from workspaces where name = $1 and (kind = 'example' or company_id = $2)`
      : `select id, simulated_usage from workspaces where name = $1`,
    companyId ? [name, companyId] : [name]
  );
  return rows[0] ?? null;
}

export async function executeTool(
  workspaceId: string,
  toolName: string,
  input: Record<string, unknown>
): Promise<string> {
  switch (toolName) {
    case "search_objects": {
      const q = String(input.query ?? "").trim();
      const limit = Math.min(Number(input.limit) || 10, 20);
      if (!q) return JSON.stringify({ error: "query is required" });
      const rows = await query(
        `select name, object_type, category, parse_status,
                left(coalesce(summary, ''), 240) as summary_snippet
         from objects
         where workspace_id = $1 and (name ilike $2 or summary ilike $2)
         order by (name ilike $2) desc, name
         limit $3`,
        [workspaceId, `%${q}%`, limit]
      );
      return JSON.stringify({ matches: rows, count: rows.length });
    }

    case "read_object": {
      const name = String(input.name ?? "").trim().toUpperCase();
      const rows = await query<{ source: string; [k: string]: unknown }>(
        `select name, object_type, category, files, parse_status, parse_errors,
                summary, summary_model, source
         from objects where workspace_id = $1 and name = $2
         order by case object_type when 'CLAS' then 0 when 'INTF' then 1 when 'PROG' then 2 else 3 end
         limit 1`,
        [workspaceId, name]
      );
      if (rows.length === 0) {
        return JSON.stringify({ error: `object '${name}' not found in this workspace` });
      }
      const row = rows[0];
      const truncated = row.source.length > SOURCE_LIMIT;
      return JSON.stringify({
        ...row,
        source: row.source.slice(0, SOURCE_LIMIT),
        source_truncated: truncated,
      });
    }

    case "where_used": {
      const name = String(input.name ?? "").trim().toUpperCase();
      const obj = await query<{ id: string }>(
        `select id from objects where workspace_id = $1 and name = $2 limit 1`,
        [workspaceId, name]
      );
      if (obj.length === 0) {
        return JSON.stringify({ error: `object '${name}' not found in this workspace` });
      }
      const callers = await query(
        `select o.name as caller, e.kind, e.file, e.line
         from call_edges e join objects o on o.id = e.caller_id
         where e.workspace_id = $1 and (e.callee_id = $2 or e.callee_name = $3)
         order by o.name limit 100`,
        [workspaceId, obj[0].id, name]
      );
      const callees = await query(
        `select e.callee_name as target, e.kind, e.file, e.line,
                case when e.callee_id is null then '[not in workspace]' else 'resolved' end as resolution
         from call_edges e
         where e.workspace_id = $1 and e.caller_id = $2
         order by e.callee_name limit 100`,
        [workspaceId, obj[0].id]
      );
      const accesses = await query(
        `select op, table_name, dynamic, file, line, evidence
         from table_accesses where workspace_id = $1 and object_id = $2
         order by table_name, line limit 100`,
        [workspaceId, obj[0].id]
      );
      return JSON.stringify({ object: name, callers, callees, table_accesses: accesses });
    }

    case "get_usage_stats": {
      const [ws] = await query<{ simulated_usage: boolean }>(
        `select simulated_usage from workspaces where id = $1`,
        [workspaceId]
      );
      const label = ws?.simulated_usage
        ? "SIMULATED DATA — usage statistics for this workspace are synthetic (deterministically generated for the demo) and must be labeled as simulated in any answer."
        : undefined;
      const name = input.name ? String(input.name).trim().toUpperCase() : undefined;
      if (name) {
        const rows = await query(
          `select o.name, u.call_count_24m, u.last_executed, u.simulated
           from usage_stats u join objects o on o.id = u.object_id
           where u.workspace_id = $1 and o.name = $2`,
          [workspaceId, name]
        );
        if (rows.length === 0) {
          return JSON.stringify({ object: name, usage: null, note: "no usage data available for this object" });
        }
        return JSON.stringify({ simulated_label: label, usage: rows[0] });
      }
      const top = await query(
        `select o.name, o.object_type, u.call_count_24m, u.last_executed, u.simulated
         from usage_stats u join objects o on o.id = u.object_id
         where u.workspace_id = $1 order by u.call_count_24m desc limit 10`,
        [workspaceId]
      );
      if (top.length === 0) {
        return JSON.stringify({ note: "no usage data available for this workspace" });
      }
      const dead = await query(
        `select o.name, o.object_type, u.call_count_24m
         from usage_stats u join objects o on o.id = u.object_id
         where u.workspace_id = $1 and u.call_count_24m = 0 order by o.name limit 25`,
        [workspaceId]
      );
      return JSON.stringify({ simulated_label: label, most_used: top, zero_usage: dead });
    }

    default:
      return JSON.stringify({ error: `unknown tool ${toolName}` });
  }
}
