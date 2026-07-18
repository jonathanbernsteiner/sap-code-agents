/**
 * Upsert the S/4HANA incompatibility rules from lib/rules/rules.json into the
 * incompatibility_rules table. Idempotent; run any time the file changes.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { closePool, query } from "../lib/db/client";

async function main() {
  const { rules } = JSON.parse(
    readFileSync(join(import.meta.dirname, "..", "lib", "rules", "rules.json"), "utf8")
  );
  for (const r of rules) {
    await query(
      `insert into incompatibility_rules
         (id, title, description, sap_note, simplification_item, source_url, detection, replacement, tier1_eligible)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       on conflict (id) do update set
         title = excluded.title,
         description = excluded.description,
         sap_note = excluded.sap_note,
         simplification_item = excluded.simplification_item,
         source_url = excluded.source_url,
         detection = excluded.detection,
         replacement = excluded.replacement,
         tier1_eligible = excluded.tier1_eligible`,
      [
        r.id,
        r.title,
        r.description,
        r.sap_note,
        r.simplification_item ?? null,
        r.source_url ?? null,
        JSON.stringify(r.detection),
        r.replacement ?? null,
        r.tier1_eligible,
      ]
    );
  }
  const [row] = await query<{ n: string }>(`select count(*) as n from incompatibility_rules`);
  console.log(`rules upserted: ${rules.length} (table now has ${row.n})`);
  await closePool();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
