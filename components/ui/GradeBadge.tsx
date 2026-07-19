"use client";

/**
 * Migration Risk Grade badge (Change Order 04). Grades are computed by the
 * object_risk_grades SQL view from the latest finished report run — this
 * component only renders them. Sequential orange ramp (light = low risk),
 * CVD-validated; identity is never color-alone (the letter is the label).
 */

export type Grade = "A" | "B" | "C" | "D" | null;

export const GRADE_COLORS: Record<string, { bg: string; text: string }> = {
  A: { bg: "#F8E2D1", text: "#1B1817" },
  B: { bg: "#F09C63", text: "#1B1817" },
  C: { bg: "#D9560E", text: "#FFFFFF" },
  D: { bg: "#8F2F08", text: "#FFFFFF" },
  Ungraded: { bg: "#D8D2CB", text: "#1B1817" },
};

/** Per-grade plain-language meaning: short name + one-line description. */
export const GRADE_MEANINGS: Record<string, { name: string; description: string }> = {
  A: { name: "Clean", description: "No S/4HANA incompatibilities found." },
  B: { name: "Review", description: "Evidence-linked findings only (Tier 2) — worth a look, not confirmed blockers." },
  C: { name: "Needs fixes", description: "Machine-verified incompatibilities (Tier 1) that must be adapted." },
  D: { name: "Rework", description: "Uses constructs removed outright in S/4HANA — code must be rewritten." },
  Ungraded: { name: "Ungraded", description: "Not covered by a report run yet." },
};

export const GRADE_SCALE_EXPLANATION =
  "Migration Risk Grade — computed per report run from persisted findings: " +
  ["A", "B", "C", "D", "Ungraded"]
    .map((g) => `${g === "Ungraded" ? "–" : g} = ${GRADE_MEANINGS[g].description.replace(/\.$/, "")}`)
    .join(" · ") +
  ".";

export default function GradeBadge({ grade, size = 18 }: { grade: Grade; size?: number }) {
  const c = GRADE_COLORS[grade ?? "Ungraded"];
  return (
    <span
      title={GRADE_SCALE_EXPLANATION}
      style={{
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        width: size,
        height: size,
        borderRadius: 6,
        fontSize: size * 0.62,
        fontWeight: 700,
        color: grade ? c.text : "#6E6660",
        backgroundColor: c.bg,
        cursor: "help",
        flexShrink: 0,
      }}
    >
      {grade ?? "–"}
    </span>
  );
}
