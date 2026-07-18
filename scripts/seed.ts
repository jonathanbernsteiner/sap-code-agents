/**
 * Workspace seeder CLI (Phase 2).
 *
 * Usage:
 *   npm run seed -- --workspace <name> --source <git-url-or-local-path> [--skip-summaries]
 *
 * Pipeline: clone/read source → parse every .abap (+ .tabl.xml) file with
 * abaplint via lib/parser/extract → write workspace, objects, call edges,
 * table accesses to Postgres → load usage.csv if present (marked simulated)
 * → Haiku summary pass per object (model claude-haiku-4-5-20251001), each
 * call traced to the traces table.
 *
 * Parser failures never block the run: the object is stored with
 * parse_status='failed' plus raw source. Re-seeding a workspace name replaces
 * it atomically (delete cascade + fresh insert).
 */
import Anthropic from "@anthropic-ai/sdk";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { closePool, query } from "../lib/db/client";
import { extractWorkspace, type ExtractedObject, type ParseInput } from "../lib/parser/extract";

const SUMMARY_MODEL = "claude-haiku-4-5-20251001";
const SUMMARY_CONCURRENCY = 8;
const SUMMARY_SOURCE_LIMIT = 24_000; // chars of source sent to Haiku

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function resolveSource(source: string): string {
  if (/^(https?:|git@)/.test(source)) {
    const dir = join(
      process.cwd(),
      ".seed-cache",
      source.replace(/.*\//, "").replace(/\.git$/, "") + "-" + createHash("sha1").update(source).digest("hex").slice(0, 8)
    );
    if (!existsSync(dir)) {
      mkdirSync(join(process.cwd(), ".seed-cache"), { recursive: true });
      console.log(`cloning ${source} (shallow) → ${relative(process.cwd(), dir)}`);
      execFileSync("git", ["clone", "--depth", "1", source, dir], { stdio: "inherit" });
    }
    return dir;
  }
  // reuse the parse-proof clone for the canonical abapGit source
  if (source === "abapgit-cache") return join(process.cwd(), ".seed-cache", "abapGit");
  return source;
}

function listSourceFiles(dir: string): string[] {
  const out = execFileSync(
    "find",
    [dir, "-type", "f", "(", "-name", "*.abap", "-o", "-name", "*.tabl.xml", ")"],
    { encoding: "utf8" }
  );
  return out.split("\n").filter(Boolean).sort();
}

function chunk<T>(arr: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
}

/** id lookup: exact (type|name) for owners; by-name for call-target resolution,
 *  preferring code objects over DDIC ones when names collide (e.g. ZABAPGIT
 *  exists as both PROG and TABL in abapGit). */
export interface ObjectIndex {
  byKey: Map<string, string>;
  byName: Map<string, string>;
}

const RESOLVE_PREFERENCE = ["CLAS", "INTF", "PROG", "FUGR"];

async function insertObjects(
  workspaceId: string,
  objects: ExtractedObject[],
  categories: Map<string, string>
): Promise<ObjectIndex> {
  const byKey = new Map<string, string>();
  const byName = new Map<string, string>();
  const typeByName = new Map<string, string>();
  for (const batch of chunk(objects, 50)) {
    const values: unknown[] = [];
    const rowsSql = batch
      .map((o, i) => {
        const b = i * 7;
        values.push(
          workspaceId,
          o.name,
          o.type,
          JSON.stringify(o.files),
          o.parseStatus,
          JSON.stringify(o.parseErrors),
          o.source
        );
        return `($${b + 1}, $${b + 2}, $${b + 3}, $${b + 4}, $${b + 5}, $${b + 6}, $${b + 7})`;
      })
      .join(",");
    const rows = await query<{ id: string; name: string; object_type: string }>(
      `insert into objects (workspace_id, name, object_type, files, parse_status, parse_errors, source)
       values ${rowsSql} returning id, name, object_type`,
      values
    );
    for (const r of rows) {
      byKey.set(`${r.object_type}|${r.name}`, r.id);
      const existingType = typeByName.get(r.name);
      const rank = (t: string) => {
        const i = RESOLVE_PREFERENCE.indexOf(t);
        return i === -1 ? RESOLVE_PREFERENCE.length : i;
      };
      if (existingType === undefined || rank(r.object_type) < rank(existingType)) {
        byName.set(r.name, r.id);
        typeByName.set(r.name, r.object_type);
      }
    }
  }
  // categories from the fixture manifest, if any
  for (const [name, category] of categories) {
    await query(`update objects set category = $1 where workspace_id = $2 and name = $3`, [
      category,
      workspaceId,
      name.toUpperCase(),
    ]);
  }
  return { byKey, byName };
}

async function insertEdges(workspaceId: string, objects: ExtractedObject[], index: ObjectIndex) {
  type EdgeRow = { callerId: string; calleeId: string | null; calleeName: string; kind: string; file: string; line: number };
  const edges: EdgeRow[] = [];
  for (const obj of objects) {
    const callerId = index.byKey.get(`${obj.type}|${obj.name}`);
    if (!callerId) continue;
    const seen = new Set<string>();
    for (const call of obj.calls) {
      const calleeId = index.byName.get(call.target) ?? null;
      // interface/type refs that don't resolve to a workspace object are DDIC
      // noise — dropped, never guessed. Unresolved function/perform/class
      // calls are kept and visibly marked (callee_id null).
      if (call.kind === "interface" && !calleeId) continue;
      const key = `${call.target}|${call.kind}`;
      if (seen.has(key)) continue;
      seen.add(key);
      edges.push({ callerId, calleeId, calleeName: call.target, kind: call.kind, file: call.file, line: call.line });
    }
  }
  for (const batch of chunk(edges, 500)) {
    const values: unknown[] = [];
    const rowsSql = batch
      .map((e, i) => {
        const b = i * 7;
        values.push(workspaceId, e.callerId, e.calleeId, e.calleeName, e.kind, e.file, e.line);
        return `($${b + 1}, $${b + 2}, $${b + 3}, $${b + 4}, $${b + 5}, $${b + 6}, $${b + 7})`;
      })
      .join(",");
    await query(
      `insert into call_edges (workspace_id, caller_id, callee_id, callee_name, kind, file, line) values ${rowsSql}`,
      values
    );
  }
  return edges.length;
}

async function insertAccesses(workspaceId: string, objects: ExtractedObject[], index: ObjectIndex) {
  let count = 0;
  for (const obj of objects) {
    const objectId = index.byKey.get(`${obj.type}|${obj.name}`);
    if (!objectId || obj.tableAccesses.length === 0) continue;
    for (const batch of chunk(obj.tableAccesses, 500)) {
      const values: unknown[] = [];
      const rowsSql = batch
        .map((t, i) => {
          const b = i * 8;
          values.push(workspaceId, objectId, t.op, t.table, t.dynamic, t.file, t.line, t.evidence);
          return `($${b + 1}, $${b + 2}, $${b + 3}, $${b + 4}, $${b + 5}, $${b + 6}, $${b + 7}, $${b + 8})`;
        })
        .join(",");
      await query(
        `insert into table_accesses (workspace_id, object_id, op, table_name, dynamic, file, line, evidence) values ${rowsSql}`,
        values
      );
      count += batch.length;
    }
  }
  return count;
}

async function loadUsage(workspaceId: string, sourceDir: string, index: ObjectIndex) {
  const csvPath = join(sourceDir, "usage.csv");
  if (!existsSync(csvPath)) return { loaded: 0, simulated: false };
  const lines = readFileSync(csvPath, "utf8").trim().split("\n").slice(1).filter(Boolean);
  let loaded = 0;
  let skipped = 0;
  for (const line of lines) {
    const [name, count, lastExecuted] = line.split(",");
    const objectId = index.byName.get(name.trim().toUpperCase());
    if (!objectId) {
      skipped++;
      continue;
    }
    await query(
      `insert into usage_stats (workspace_id, object_id, call_count_24m, last_executed, simulated)
       values ($1, $2, $3, $4, true)
       on conflict (workspace_id, object_id) do update set call_count_24m = excluded.call_count_24m`,
      [workspaceId, objectId, Number(count), lastExecuted?.trim() || null]
    );
    loaded++;
  }
  if (skipped) console.warn(`usage.csv: ${skipped} rows referenced unknown objects (skipped)`);
  if (loaded) await query(`update workspaces set simulated_usage = true where id = $1`, [workspaceId]);
  return { loaded, simulated: loaded > 0 };
}

async function summarize(workspaceId: string, objects: ExtractedObject[], index: ObjectIndex) {
  const client = new Anthropic();
  let done = 0;
  let failed = 0;
  const queue = [...objects];
  async function worker() {
    for (;;) {
      const obj = queue.shift();
      if (!obj) return;
      const objectId = index.byKey.get(`${obj.type}|${obj.name}`);
      if (!objectId) continue;
      const truncated = obj.source.length > SUMMARY_SOURCE_LIMIT;
      const source = obj.source.slice(0, SUMMARY_SOURCE_LIMIT);
      const prompt = `Summarize this ABAP ${obj.type} object named ${obj.name} in 2-4 sentences for a developer audit report. State only what is visible in the source: purpose, key tables/functions it touches, notable patterns. No speculation about anything not shown.${truncated ? " (Source truncated.)" : ""}${obj.parseStatus === "failed" ? " Note: this object did not fully parse; describe what is recognizable." : ""}\n\n\`\`\`abap\n${source}\n\`\`\``;
      const started = Date.now();
      try {
        const res = await client.messages.create({
          model: SUMMARY_MODEL,
          max_tokens: 400,
          messages: [{ role: "user", content: prompt }],
        });
        const text = res.content
          .filter((b) => b.type === "text")
          .map((b) => (b as { text: string }).text)
          .join("");
        await query(`update objects set summary = $1, summary_model = $2 where id = $3`, [
          text,
          SUMMARY_MODEL,
          objectId,
        ]);
        await query(
          `insert into traces (workspace_id, object_id, kind, model, input, output, input_tokens, output_tokens, duration_ms)
           values ($1, $2, 'summary', $3, $4, $5, $6, $7, $8)`,
          [
            workspaceId,
            objectId,
            SUMMARY_MODEL,
            JSON.stringify({ prompt_chars: prompt.length, truncated }),
            JSON.stringify({ text }),
            res.usage.input_tokens,
            res.usage.output_tokens,
            Date.now() - started,
          ]
        );
        done++;
        if (done % 50 === 0) console.log(`  summaries: ${done}/${objects.length}`);
      } catch (e) {
        failed++;
        console.warn(`  summary failed for ${obj.name}: ${(e as Error).message}`);
      }
    }
  }
  await Promise.all(Array.from({ length: SUMMARY_CONCURRENCY }, worker));
  return { done, failed };
}

async function main() {
  const workspace = arg("workspace");
  const source = arg("source");
  if (!workspace || !source) {
    console.error("usage: npm run seed -- --workspace <name> --source <git-url-or-path> [--skip-summaries]");
    process.exit(1);
  }

  const sourceDir = resolveSource(source);
  const paths = listSourceFiles(sourceDir);
  if (paths.length === 0) {
    console.error(`no .abap/.tabl.xml files found under ${sourceDir}`);
    process.exit(1);
  }
  const inputs: ParseInput[] = paths.map((p) => ({
    path: relative(sourceDir, p),
    contents: readFileSync(p, "utf8"),
  }));
  console.log(`parsing ${inputs.length} files from ${sourceDir} ...`);
  const result = extractWorkspace(inputs);
  const { totals } = result;
  const fileRate = ((100 * (totals.inputFiles - result.unattachedFiles.length)) / totals.inputFiles).toFixed(2);
  console.log(
    `parse summary: ${totals.objects} objects (${totals.objectsOk} ok, ${totals.objectsFailed} failed), ` +
      `${totals.inputFiles} files (${fileRate}% attached), ${result.unattachedFiles.length} unattached`
  );

  // fixture manifest categories (optional)
  const categories = new Map<string, string>();
  const manifestPath = join(sourceDir, "manifest.json");
  if (existsSync(manifestPath)) {
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    for (const o of manifest.objects ?? []) {
      if (o.name && o.category) categories.set(o.name, o.category);
    }
  }

  // replace workspace atomically-enough: cascade delete, then insert fresh
  await query(`delete from workspaces where name = $1`, [workspace]);
  const [ws] = await query<{ id: string }>(
    `insert into workspaces (name, source) values ($1, $2) returning id`,
    [workspace, source]
  );

  const index = await insertObjects(ws.id, result.objects, categories);
  const edgeCount = await insertEdges(ws.id, result.objects, index);
  const accessCount = await insertAccesses(ws.id, result.objects, index);
  const usage = await loadUsage(ws.id, sourceDir, index);

  console.log(`inserted: ${index.byKey.size} objects, ${edgeCount} call edges, ${accessCount} table accesses`);
  console.log(`usage stats: ${usage.loaded} rows${usage.simulated ? " (SIMULATED — labeled)" : " (none — renders as 'no usage data available')"}`);

  if (!process.argv.includes("--skip-summaries")) {
    console.log(`Haiku summary pass (${SUMMARY_MODEL}) over ${result.objects.length} objects ...`);
    const s = await summarize(ws.id, result.objects, index);
    console.log(`summaries: ${s.done} written, ${s.failed} failed`);
  } else {
    console.log("summaries skipped (--skip-summaries)");
  }

  // sanity SQL — the same numbers the product would show
  const [sanity] = await query<Record<string, string>>(
    `select
       (select count(*) from objects where workspace_id = $1) as objects,
       (select count(*) from objects where workspace_id = $1 and parse_status = 'failed') as parse_failed,
       (select count(*) from call_edges where workspace_id = $1) as edges,
       (select count(*) from call_edges where workspace_id = $1 and callee_id is not null) as resolved_edges,
       (select count(*) from table_accesses where workspace_id = $1) as table_accesses,
       (select count(*) from usage_stats where workspace_id = $1) as usage_rows,
       (select count(*) from objects where workspace_id = $1 and summary is not null) as summaries,
       (select count(*) from traces where workspace_id = $1 and kind = 'summary') as summary_traces`,
    [ws.id]
  );
  console.log("sanity:", sanity);
  await closePool();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
