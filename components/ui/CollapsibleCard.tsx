"use client";

import { useState } from "react";
import Card from "./Card";

/**
 * A Card whose body folds away behind its own header. One visual language for
 * every foldable section (same caret, weight and hit area), so "collapsed"
 * reads as one concept rather than several bespoke toggles.
 *
 * Reading-path rule: only reference material folds — appendices, operational
 * logs, alternate views of content stated above. The report's substance
 * (summary, snapshot, disposition table, the tier findings) always renders
 * open, so an unsupervised reader gets the whole assessment by scrolling.
 * The header therefore has to carry enough (counts, latest state) that a
 * collapsed section loses nothing at a glance.
 */
export default function CollapsibleCard({
  title,
  defaultOpen = false,
  accent,
  children,
}: {
  title: React.ReactNode;
  defaultOpen?: boolean;
  /** debug-only sections mark themselves in the accent colour */
  accent?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <Card>
      <button
        onClick={() => setOpen((s) => !s)}
        aria-expanded={open}
        style={{
          display: "block",
          width: "100%",
          textAlign: "left",
          fontSize: 14,
          fontWeight: 600,
          background: "none",
          border: "none",
          cursor: "pointer",
          color: accent ? "#CC420B" : "#6E6660",
          padding: 0,
          fontFamily: "inherit",
        }}
      >
        {open ? "▾" : "▸"} {title}
      </button>
      {open && <div style={{ marginTop: 12 }}>{children}</div>}
    </Card>
  );
}
