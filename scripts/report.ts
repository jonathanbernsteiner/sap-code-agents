/**
 * Phase 5 — S/4HANA migration report batch job.
 *
 *   npm run report -- [--workspace <name>] [--skip-llm]
 *
 * Two passes per workspace, findings written to the findings table:
 *
 * 1. Deterministic pass (no LLM):
 *    - table_access rules join the parsed table_accesses rows; each hit is
 *      re-validated by the rule's validator on the cited file segment.
 *      Validator confirms → Tier 1 (validator_passed = true); parser saw the
 *      access but the validator could not confirm the exact evidence → Tier 2.
 *    - call_transaction / function_call rules scan every object's raw source
 *      per file segment; every validator match → Tier 1.
 *
 * 2. Evidence pass (LLM, claude-sonnet-5, traced): reads source and proposes
 *    additional incompatibilities with a VERBATIM quote. A quote that is
 *    located verbatim in the stored source → Tier 2 (evidence-linked). A
 *    claim whose quote cannot be located → Tier 3 (unverified observation,
 *    collapsed in the UI, never in headline numbers).
 *
 * Headline numbers are never produced here — the report API/exports compute
 * them with SQL over the findings table.
 */
import Anthropic from "@anthropic-ai/sdk";
import { closePool, query } from "../lib/db/client";
import { sourceSegments, locateQuote } from "../lib/parser/segments";
import { RULES, runValidator, validateEvidence, type Rule } from "../lib/validators";

const LLM_MODEL = "claude-sonnet-5";
const LLM_CONCURRENCY = 6;
const LLM_SOURCE_LIMIT = 30_000;

interface DbObject {
  id: string;
  name: string;
  object_type: string;
  files: string[];
  parse_status: string;
  source: string;
}

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function deterministicPass(wsId: string, objects: DbObject[]): Promise<number> {
  let written = 0;
  const tableRules = RULES.filter((r) => r.detection.type === "table_access");
  const scanRules = RULES.filter((r) => r.detection.type !== "table_access");

  // --- table_access rules over parsed accesses ---
  for (const rule of tableRules) {
    const rows = await query<{
      object_id: string;
      op: string;
      table_name: string;
      file: string;
      line: number;
      evidence: string;
    }>(
      `select object_id, op, table_name, file, line, evidence
       from table_accesses
       where workspace_id = $1 and table_name = any($2) and op = any($3)`,
      [wsId, rule.detection.tables ?? [], rule.detection.ops ?? []]
    );
    for (const row of rows) {
      const obj = objects.find((o) => o.id === row.object_id);
      if (!obj) continue;
      const segment = sourceSegments(obj.source, obj.files).find((s) => s.file === row.file);
      const confirmed = segment ? validateEvidence(rule, segment.text, row.line) : false;
      await query(
        `insert into findings (workspace_id, object_id, rule_id, tier, title, detail,
                               evidence_file, evidence_line, evidence, validator, validator_passed)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        [
          wsId,
          obj.id,
          rule.id,
          confirmed ? 1 : 2,
          `${row.op.toUpperCase()} on ${row.table_name} — ${rule.title}`,
          confirmed
            ? `Machine-verified: deterministic validator '${rule.id}' confirmed this ${row.op} on ${row.table_name} at the cited line. ${rule.description}`
            : `Parser recorded this ${row.op} on ${row.table_name}, but the deterministic validator could not confirm the exact cited line — needs expert review. ${rule.description}`,
          row.file,
          row.line,
          row.evidence,
          rule.id,
          confirmed,
        ]
      );
      written++;
    }
  }

  // --- call_transaction / function_call rules over raw source segments ---
  for (const obj of objects) {
    for (const segment of sourceSegments(obj.source, obj.files)) {
      for (const rule of scanRules) {
        for (const match of runValidator(rule, segment.text)) {
          await query(
            `insert into findings (workspace_id, object_id, rule_id, tier, title, detail,
                                   evidence_file, evidence_line, evidence, validator, validator_passed)
             values ($1, $2, $3, 1, $4, $5, $6, $7, $8, $9, true)`,
            [
              wsId,
              obj.id,
              rule.id,
              `${match.detail} — ${rule.title}`,
              `Machine-verified: deterministic validator '${rule.id}' matched this statement. ${rule.description}`,
              segment.file,
              match.line,
              match.statement.slice(0, 500),
              rule.id,
            ]
          );
          written++;
        }
      }
    }
  }
  return written;
}

interface LlmFinding {
  title: string;
  description: string;
  quote: string;
}

function parseLlmJson(text: string): LlmFinding[] {
  const cleaned = text.replace(/```json/gi, "").replace(/```/g, "").trim();
  const start = cleaned.indexOf("[");
  const end = cleaned.lastIndexOf("]");
  if (start === -1 || end === -1) return [];
  try {
    const arr = JSON.parse(cleaned.slice(start, end + 1));
    if (!Array.isArray(arr)) return [];
    return arr
      .filter((f) => f && typeof f.title === "string" && typeof f.quote === "string")
      .slice(0, 5)
      .map((f) => ({ title: String(f.title).slice(0, 200), description: String(f.description ?? "").slice(0, 800), quote: String(f.quote).slice(0, 400) }));
  } catch {
    return [];
  }
}

async function llmPass(wsId: string, objects: DbObject[]): Promise<{ tier2: number; tier3: number; skipped: number }> {
  const client = new Anthropic();
  const stats = { tier2: 0, tier3: 0, skipped: 0 };

  // what the deterministic pass already found, to avoid duplicates
  const existing = await query<{ object_id: string; evidence_line: number | null; evidence_file: string | null; title: string }>(
    `select object_id, evidence_line, evidence_file, title from findings where workspace_id = $1`,
    [wsId]
  );
  const existingByObject = new Map<string, { line: number | null; file: string | null; title: string }[]>();
  for (const e of existing) {
    const list = existingByObject.get(e.object_id) ?? [];
    list.push({ line: e.evidence_line, file: e.evidence_file, title: e.title });
    existingByObject.set(e.object_id, list);
  }

  const queue = [...objects];
  let done = 0;
  async function worker() {
    for (;;) {
      const obj = queue.shift();
      if (!obj) return;
      const already = existingByObject.get(obj.id) ?? [];
      const alreadyText = already.length
        ? `\n\nAlready flagged by deterministic rules (do NOT repeat these):\n${already.map((a) => `- ${a.title} (${a.file}:${a.line})`).join("\n")}`
        : "";
      const prompt = `You are auditing custom ABAP for SAP S/4HANA migration incompatibilities.

Analyze the object ${obj.name} (${obj.object_type}) below. Report ONLY concrete S/4HANA incompatibilities or migration-relevant defects that are visible in this source — e.g. semantic issues like hard-coded field lengths that changed in S/4HANA (material number extension to 40 chars, amount field length extension), reliance on eliminated functionality, assumptions invalidated by the simplified data model. Do not report style issues, performance tips unrelated to S/4HANA, or generalities.${alreadyText}

Respond with ONLY a JSON array (no prose). Each element:
{"title": "<short issue title>", "description": "<why this breaks or changes behavior in S/4HANA, 1-3 sentences>", "quote": "<ONE line copied VERBATIM from the source that shows the issue — exact characters, no paraphrasing>"}

If there is nothing to report, respond with [].

\`\`\`abap
${obj.source.slice(0, LLM_SOURCE_LIMIT)}
\`\`\``;
      const started = Date.now();
      try {
        const res = await client.messages.create({
          model: LLM_MODEL,
          max_tokens: 1200,
          messages: [{ role: "user", content: prompt }],
        });
        const text = res.content.filter((b) => b.type === "text").map((b) => (b as { text: string }).text).join("");
        await query(
          `insert into traces (workspace_id, object_id, kind, model, input, output, input_tokens, output_tokens, duration_ms)
           values ($1, $2, 'report', $3, $4, $5, $6, $7, $8)`,
          [wsId, obj.id, LLM_MODEL, JSON.stringify({ prompt_chars: prompt.length }), JSON.stringify({ text: text.slice(0, 6000) }), res.usage.input_tokens, res.usage.output_tokens, Date.now() - started]
        );
        const findings = parseLlmJson(text);
        const segments = sourceSegments(obj.source, obj.files);
        for (const f of findings) {
          const located = locateQuote(segments, f.quote);
          // skip anything the deterministic pass already covers at that line
          if (located && already.some((a) => a.file === located.file && a.line !== null && Math.abs(a.line - located.line) <= 1)) {
            stats.skipped++;
            continue;
          }
          if (located) {
            await query(
              `insert into findings (workspace_id, object_id, rule_id, tier, title, detail, evidence_file, evidence_line, evidence)
               values ($1, $2, null, 2, $3, $4, $5, $6, $7)`,
              [wsId, obj.id, f.title, `Evidence-linked (verbatim citation located in source; interpretation needs expert review): ${f.description}`, located.file, located.line, located.verbatim]
            );
            stats.tier2++;
          } else {
            await query(
              `insert into findings (workspace_id, object_id, rule_id, tier, title, detail, evidence)
               values ($1, $2, null, 3, $3, $4, $5)`,
              [wsId, obj.id, f.title, `Unverified observation — the model's citation could not be located verbatim in the stored source. ${f.description}`, f.quote]
            );
            stats.tier3++;
          }
        }
      } catch (e) {
        console.warn(`  llm pass failed for ${obj.name}: ${(e as Error).message}`);
      }
      done++;
      if (done % 25 === 0) console.log(`  llm pass: ${done}/${objects.length}`);
    }
  }
  await Promise.all(Array.from({ length: LLM_CONCURRENCY }, worker));
  return stats;
}

async function reportWorkspace(name: string, skipLlm: boolean) {
  const [ws] = await query<{ id: string }>(`select id from workspaces where name = $1`, [name]);
  if (!ws) {
    console.error(`workspace '${name}' not found`);
    process.exitCode = 1;
    return;
  }
  console.log(`\n=== ${name} ===`);
  await query(`delete from findings where workspace_id = $1`, [ws.id]);

  const objects = await query<DbObject>(
    `select id, name, object_type, files, parse_status, source from objects where workspace_id = $1 order by name`,
    [ws.id]
  );
  const detCount = await deterministicPass(ws.id, objects);
  console.log(`deterministic pass: ${detCount} findings from ${RULES.length} rules`);

  if (!skipLlm) {
    // LLM scope: every object that touches the database or calls functions/
    // transactions (others cannot carry the incompatibility classes we
    // report); small workspaces are swept completely.
    let scope = objects;
    if (objects.length > 50) {
      const withSignals = await query<{ id: string }>(
        `select distinct o.id from objects o
         where o.workspace_id = $1 and (
           exists (select 1 from table_accesses t where t.object_id = o.id)
           or exists (select 1 from call_edges e where e.caller_id = o.id and e.kind = 'function')
         )`,
        [ws.id]
      );
      const ids = new Set(withSignals.map((r) => r.id));
      scope = objects.filter((o) => ids.has(o.id));
      console.log(`llm pass scope: ${scope.length}/${objects.length} objects (with DB access or function calls)`);
    }
    const stats = await llmPass(ws.id, scope);
    console.log(`llm pass: +${stats.tier2} tier-2, +${stats.tier3} tier-3, ${stats.skipped} duplicates skipped`);
  }

  // ---- gate evidence: spot-check every Tier-1 finding + SQL headline ----
  const tier1 = await query<{ id: string; object_id: string; rule_id: string; evidence_file: string; evidence_line: number }>(
    `select id, object_id, rule_id, evidence_file, evidence_line from findings where workspace_id = $1 and tier = 1`,
    [ws.id]
  );
  let reconfirmed = 0;
  for (const f of tier1) {
    const obj = objects.find((o) => o.id === f.object_id)!;
    const rule = RULES.find((r) => r.id === f.rule_id) as Rule;
    const segment = sourceSegments(obj.source, obj.files).find((s) => s.file === f.evidence_file);
    if (segment && validateEvidence(rule, segment.text, f.evidence_line)) reconfirmed++;
  }
  console.log(`tier-1 spot-check: ${reconfirmed}/${tier1.length} validators re-confirmed on cited evidence`);

  const [headline] = await query(
    `select
       count(*) filter (where tier = 1) as tier1,
       count(*) filter (where tier = 2) as tier2,
       count(*) filter (where tier = 3) as tier3,
       count(distinct object_id) filter (where tier in (1,2)) as affected_objects
     from findings where workspace_id = $1`,
    [ws.id]
  );
  console.log(`headline (SQL): ${JSON.stringify(headline)}`);
  if (reconfirmed !== tier1.length) {
    console.error("GATE FAIL: not every Tier-1 finding re-validates");
    process.exitCode = 1;
  }
}

async function main() {
  const only = arg("workspace");
  const skipLlm = process.argv.includes("--skip-llm");
  const workspaces = only
    ? [only]
    : (await query<{ name: string }>(`select name from workspaces order by name`)).map((w) => w.name);
  for (const w of workspaces) await reportWorkspace(w, skipLlm);
  await closePool();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
