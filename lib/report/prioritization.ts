/**
 * CO-09 — the usage × risk prioritization quadrant, computed purely from the
 * object inventory (dependency-free so the client page can import it).
 * Usage axis: in use (calls > 0) / unused (0 calls) / no usage data.
 * Risk axis: breaks (grade C or D) / clean or review-only (A or B).
 */

export interface QuadrantInput {
  name: string;
  grade: string | null;
  call_count_24m: string | null;
}

export interface Quadrants {
  /** in use + C/D — fix first */
  fixFirst: string[];
  /** unused + C/D — retire instead of fixing */
  retireInstead: string[];
  /** in use + A/B — keep an eye, no Tier-1 work */
  inUseClean: string[];
  /** unused + A/B — retire opportunistically */
  unusedClean: string[];
  /** objects without usage rows (non-executable types or no usage data) */
  noUsageData: string[];
  /** ungraded objects (no finished run) */
  ungraded: string[];
}

export function computeQuadrants(rows: QuadrantInput[]): Quadrants {
  const q: Quadrants = { fixFirst: [], retireInstead: [], inUseClean: [], unusedClean: [], noUsageData: [], ungraded: [] };
  for (const r of rows) {
    if (r.grade === null) {
      q.ungraded.push(r.name);
      continue;
    }
    const risky = r.grade === "C" || r.grade === "D";
    if (r.call_count_24m === null) {
      q.noUsageData.push(r.name);
    } else if (Number(r.call_count_24m) > 0) {
      (risky ? q.fixFirst : q.inUseClean).push(r.name);
    } else {
      (risky ? q.retireInstead : q.unusedClean).push(r.name);
    }
  }
  return q;
}

export const QUADRANT_LABELS: { key: keyof Quadrants; label: string; hint: string }[] = [
  { key: "fixFirst", label: "In use × breaks", hint: "fix first — running code with Tier-1 findings" },
  { key: "retireInstead", label: "Unused × breaks", hint: "retire instead of fixing" },
  { key: "inUseClean", label: "In use × clean/review", hint: "no Tier-1 work; confirm Tier-2 findings" },
  { key: "unusedClean", label: "Unused × clean/review", hint: "retire opportunistically" },
  { key: "noUsageData", label: "No usage data", hint: "non-executable objects or missing statistics" },
];
