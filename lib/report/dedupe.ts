/**
 * A3 — finding dedupe. Findings on the same object + same evidence line +
 * same rule family are merged into one finding listing all affected
 * tables/tokens (one JOIN line touching MKPF and MSEG → one finding, two
 * tables). LLM findings (no rule) form their own family per line.
 */

export interface DraftFinding {
  objectId: string;
  ruleId: string | null;
  tier: 1 | 2 | 3;
  title: string;
  detail: string;
  file: string | null;
  line: number | null;
  evidence: string | null;
  validator: string | null;
  validatorPassed: boolean | null;
  /** deterministic table_access drafts: what this hit is about, for merging */
  op?: string;
  token?: string;
  ruleTitle?: string;
  ruleDescription?: string;
  suppressed?: boolean;
  suppressionReason?: string | null;
}

export function dedupeFindings(drafts: DraftFinding[]): DraftFinding[] {
  const groups = new Map<string, DraftFinding[]>();
  for (const d of drafts) {
    const key = `${d.objectId}|${d.file ?? ""}|${d.line ?? ""}|${d.ruleId ?? "llm"}`;
    const list = groups.get(key) ?? [];
    list.push(d);
    groups.set(key, list);
  }

  const out: DraftFinding[] = [];
  for (const group of groups.values()) {
    if (group.length === 1) {
      out.push(group[0]);
      continue;
    }
    const first = group[0];
    if (first.ruleId !== null && first.op !== undefined) {
      // deterministic table_access family: one line, several tables/ops
      const ops = [...new Set(group.map((g) => g.op!.toUpperCase()))];
      const tokens = [...new Set(group.map((g) => g.token!))];
      // the merged line is only Tier 1 if every member was validator-confirmed
      const confirmed = group.every((g) => g.validatorPassed === true);
      const what = `${ops.join("/")} on ${tokens.join(", ")}`;
      out.push({
        ...first,
        tier: confirmed ? 1 : 2,
        validatorPassed: confirmed,
        title: `${what} — ${first.ruleTitle ?? first.title}`,
        detail: confirmed
          ? `Machine-verified: deterministic validator '${first.ruleId}' confirmed this ${what} at the cited line. ${first.ruleDescription ?? ""}`.trim()
          : `Parser recorded this ${what}, but the deterministic validator could not confirm the exact cited line — needs expert review. ${first.ruleDescription ?? ""}`.trim(),
        token: tokens.join(", "),
      });
    } else {
      // same-line LLM (or scan-rule) findings: keep the first, fold the rest in
      const merged = { ...first };
      for (const extra of group.slice(1)) {
        if (extra.title !== merged.title) {
          merged.detail += `\n\nAlso reported for this line: ${extra.title} — ${extra.detail}`;
        }
      }
      out.push(merged);
    }
  }
  return out;
}
