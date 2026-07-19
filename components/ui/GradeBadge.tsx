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

export const GRADE_SCALE_EXPLANATION =
  "Migration Risk Grade — computed per report run from persisted findings: " +
  "D = Tier-1 finding from a severity-high rule (construct removed outright in S/4HANA) · " +
  "C = Tier-1 finding, none severity-high · " +
  "B = Tier-2 finding only · " +
  "A = no Tier-1/Tier-2 findings · " +
  "– = not covered by a report run yet.";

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
