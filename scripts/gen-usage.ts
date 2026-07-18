/**
 * Deterministic synthetic usage generator for the example-manufacturer
 * fixtures (Phase 2).
 *
 *   call_count_24m = f(inbound_edge_count, object_type)
 *
 * - fixed seed (SEED below) → identical output on every run, no hand-picked
 *   numbers;
 * - dead objects (manifest `dead: true`) are forced to 0 with no
 *   last_executed date;
 * - only executable object types (PROG, CLAS) receive usage rows.
 *
 * Output: fixtures/usage.csv — loaded by the seeder with simulated=true and
 * labeled as SIMULATED on every surface that shows it.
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

main();
