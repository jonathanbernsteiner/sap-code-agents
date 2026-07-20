/**
 * Deterministic synthetic usage generator (Phase 2 + demo mode).
 *
 *   call_count_24m = f(inbound_edge_count, object_type)
 *
 * - fixed seed (SEED below) → identical output on every run, no hand-picked
 *   numbers;
 * - dead objects are forced to 0 with no last_executed date;
 * - only executable object types (PROG, CLAS) receive usage rows.
 *
 * Two modes:
 * - default (fixtures): dead set from manifest `dead: true`; writes
 *   fixtures/usage.csv, loaded by the seeder with simulated=true.
 * - `--workspace <name>`: DEMO mode for an ingested workspace — same model
 *   computed from the stored graph and written straight to usage_stats
 *   (simulated=true, workspace flagged simulated_usage). Dead set: zero
 *   inbound references AND a legacy-marker name (LEGACY/OLD/OBSOLETE/
 *   BACKUP), deterministic and documented. Operator-run and opt-in — a
 *   customer ingest never gets synthetic usage silently; every surface
 *   labels it SIMULATED.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, relative } from "node:path";
import { extractWorkspace, type ParseInput } from "../lib/parser/extract";

const SEED = 20260719;
const FIXTURES = join(process.cwd(), "fixtures");
const BASE_BY_TYPE: Record<string, number> = { PROG: 180, CLAS: 900 };
const ANCHOR_DATE = new Date("2026-07-18T00:00:00Z"); // fixed, not "today"

/** mulberry32 PRNG — tiny, deterministic */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashName(name: string): number {
  let h = 0;
  for (const ch of name) h = (Math.imul(h, 31) + ch.charCodeAt(0)) | 0;
  return h >>> 0;
}

/** Names that mark intentionally-kept dead code in ABAP shops. */
const LEGACY_MARKER = /LEGACY|OBSOLETE|BACKUP|_OLD(_|$)/i;

/**
 * DEMO mode — generate simulated usage for an ingested workspace from its
 * stored graph, same deterministic model as the fixture path.
 */
async function generateForWorkspace(name: string) {
  const { query, closePool } = await import("../lib/db/client");
  const [ws] = await query<{ id: string }>(`select id from workspaces where name = $1`, [name]);
  if (!ws) {
    console.error(`workspace '${name}' not found`);
    process.exit(1);
  }
  const objects = await query<{ id: string; name: string; object_type: string; inbound: number }>(
    `select o.id, o.name, o.object_type,
            (select count(*) from call_edges e
             where e.workspace_id = $1 and e.callee_id = o.id and e.caller_id <> o.id)::int as inbound
     from objects o where o.workspace_id = $1 order by o.name`,
    [ws.id]
  );

  await query(`delete from usage_stats where workspace_id = $1`, [ws.id]);
  let rows = 0;
  let dead = 0;
  for (const obj of objects) {
    const base = BASE_BY_TYPE[obj.object_type];
    if (base === undefined) continue; // non-executable (INTF, TABL, …)
    if (obj.inbound === 0 && LEGACY_MARKER.test(obj.name)) {
      await query(
        `insert into usage_stats (workspace_id, object_id, call_count_24m, last_executed, simulated)
         values ($1, $2, 0, null, true)`,
        [ws.id, obj.id]
      );
      rows++;
      dead++;
      continue;
    }
    const rand = mulberry32(SEED ^ hashName(obj.name));
    const count = Math.round(base * (1 + 2 * obj.inbound) * (0.75 + 0.5 * rand()));
    const daysAgo = Math.floor(rand() * 14);
    const last = new Date(ANCHOR_DATE.getTime() - daysAgo * 86_400_000).toISOString().slice(0, 10);
    await query(
      `insert into usage_stats (workspace_id, object_id, call_count_24m, last_executed, simulated)
       values ($1, $2, $3, $4, true)`,
      [ws.id, obj.id, count, last]
    );
    rows++;
  }
  await query(`update workspaces set simulated_usage = true where id = $1`, [ws.id]);
  console.log(
    `${name}: ${rows} SIMULATED usage rows written (${dead} dead by legacy-marker heuristic); workspace flagged simulated_usage`
  );
  await closePool();
}

function main() {
  const paths = execFileSync("find", [join(FIXTURES, "src"), "-type", "f"], { encoding: "utf8" })
    .split("\n")
    .filter(Boolean)
    .sort();
  const inputs: ParseInput[] = paths.map((p) => ({
    path: relative(join(FIXTURES, "src"), p),
    contents: readFileSync(p, "utf8"),
  }));
  const result = extractWorkspace(inputs);

  const manifest = JSON.parse(readFileSync(join(FIXTURES, "manifest.json"), "utf8"));
  const dead = new Set<string>(
    (manifest.objects ?? []).filter((o: { dead: boolean }) => o.dead).map((o: { name: string }) => o.name.toUpperCase())
  );

  // inbound edges: how many other objects reference this one (resolved names only)
  const names = new Set(result.objects.map((o) => o.name));
  const inbound = new Map<string, number>();
  for (const obj of result.objects) {
    const targets = new Set(obj.calls.map((c) => c.target).filter((t) => names.has(t)));
    for (const t of targets) inbound.set(t, (inbound.get(t) ?? 0) + 1);
  }

  const rows: string[] = ["object_name,call_count_24m,last_executed"];
  for (const obj of [...result.objects].sort((a, b) => a.name.localeCompare(b.name))) {
    const base = BASE_BY_TYPE[obj.type];
    if (base === undefined) continue; // non-executable (INTF, TABL)
    if (dead.has(obj.name)) {
      rows.push(`${obj.name},0,`);
      continue;
    }
    const rand = mulberry32(SEED ^ hashName(obj.name));
    const count = Math.round(base * (1 + 2 * (inbound.get(obj.name) ?? 0)) * (0.75 + 0.5 * rand()));
    const daysAgo = Math.floor(rand() * 14);
    const last = new Date(ANCHOR_DATE.getTime() - daysAgo * 86_400_000).toISOString().slice(0, 10);
    rows.push(`${obj.name},${count},${last}`);
  }

  const out = join(FIXTURES, "usage.csv");
  writeFileSync(out, rows.join("\n") + "\n");
  console.log(`wrote ${out}:`);
  console.log(rows.join("\n"));
}

const wsIdx = process.argv.indexOf("--workspace");
if (wsIdx >= 0 && process.argv[wsIdx + 1]) {
  generateForWorkspace(process.argv[wsIdx + 1]).catch((e) => {
    console.error(e);
    process.exit(1);
  });
} else {
  main();
}
