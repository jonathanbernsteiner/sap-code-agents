# PROGRESS — single source of truth for the autopilot run

## 2026-07-20 — dependency edges classified at extraction (internal · workspace · external)

Bugfix pass (user spec): internal FORM subroutines were rendering as
"(not in workspace)" external nodes — one instance of the general defect
that the extractor and the renderer disagreed about what a dependency is,
because the renderer guessed at render time by name lookup ("does an object
with this name exist?"), conflating "internal routine" with "external
unknown". Fixed at the source: `lib/parser/extract.ts` now collects the
names DEFINED in each compilation unit (FORMs, function modules of the
group, local classes/interfaces) and marks same-unit calls `internal` —
local wins even against a same-named workspace object (ABAP resolution
semantics), so internal edges also never carry a callee_id. `insertEdges`
stores `call_edges.target_kind` (migration 018) as
internal/workspace/external, decided at extraction, never at render; table
accesses stay their own edge class. Rendering by class: internal edges are
omitted from dependency diagrams — unless the object has NOTHING else, in
which case the muted "(internal routine)" fallback renders with the caption
"This object has no external dependencies; showing internal structure."
(never an empty box); external nodes are labeled "(SAP standard)"
(BAPI_/CL_/IF_/CX_ prefixes or non-Z/Y function modules) or "(external)" —
the "(not in workspace)" label is gone from every surface; diagram legend
names the kinds. The `where_used` agent tool now reports
[internal]/[external]/resolved (and drops internal edges from callers);
benchmark b5's accepted-answer regex extended with the new honest
vocabulary (external|not ingested), one-line diff. Existing systems
corrected WITHOUT re-ingest: `npm run backfill-target-kind` re-derives the
classification from stored source via the real extractor (splitStoredSource
reconstructs the per-file inputs) — abapGit 317 internal / 3628 workspace /
1325 external; abap2xlsx 34/461/145; demo-manufacturing +
example-manufacturer 15/9/8 each; 0 edges had a false resolution, so no
stored counts shifted (golden unaffected by data). Tests: +11 unit tests
(`tests/dependency-classification.test.ts`) with inline ABAP fixtures
deliberately not tied to the seeded systems — the six spec cases plus the
local-wins ambiguity rule and a backfill source-split roundtrip. Gates:
unit 92/92 · lint · tsc · build green · golden 27/27 · benchmark 9/9 (first
run 8/9: b5 phrasing variance against the old regex; regex extended, b5
re-passed 3×, full re-run 9/9) · integration grep: 796 diagrams computed
across all 4 systems, ZERO "not in workspace" labels · fresh-ingest smoke:
throwaway `smoke-abap2xlsx` seeded with --skip-summaries → identical
workspace/external distribution to the backfilled system, 0 internal/
external contradictions, 0 label offenders, workspace deleted after (5
extra internal interface-kind edges vs the backfill are expected: the old
insert path dropped unresolved interface refs before storage, so the
backfill cannot resurrect them; harmless — internal edges only surface in
the fallback — and a re-ingest picks them up). Deployed (e12f083, Ready)
and verified on production: ZGM_DAILY_MOVEMENT_REPORT shows exactly
ZCL_GM_STOCK_READER + ZGM_MOVEMENT_LOG as solid workspace nodes (tables
remain on the table-access surfaces); ZGM_PRICING_MARGIN_REPORT renders the
internal-structure fallback with its caption and four muted FORM nodes —
not an empty diagram, no fake externals.

## 2026-07-20 — synthetic usage removed from the client-facing flow

User (correctly) pushed back: this is a live product for MVP clients, not a
demo toy — offering "Generate simulated usage data" on the connect form, with
the box DEFAULTED ON, meant a real assessment could carry invented execution
counts. The SIMULATED label protects only while it travels with the numbers,
and it does not survive a cropped screenshot, a quoted "2 objects can be
retired", or a PDF page pasted into a steering deck. Removed end to end: the
checkbox, the `simulatedUsage` API parameter, the createJob argument, the
worker branch and the `ingestion_jobs.simulated_usage` column (migration 017,
applied AFTER the code deploy so no live build ever selected a dropped
column). The generator itself stays — operator-only via `npm run gen-usage`
(fixtures) and `--workspace <name>` (demo systems); its module header now
states that it is deliberately not reachable from the ingest path. Replaced
the checkbox with one honest sentence on the connect form, and extended the
empty-state copy (overview card + report retirement statement) to say WHERE
usage comes from (ST03N / SCMON / UPL, from the SAP system itself) and that
nothing is estimated without it. Gates: unit 81/81 · lint · tsc · build green
· golden 27/27 (data.ts touched). Deployed (5540df0, Ready) and proven on
production: connect page has zero checkboxes and no demo wording; a live
ingest that FORCIBLY posts `simulatedUsage: true` is ignored — job ready with
usage_rows 0, simulated_usage false, categories still derived (9/2/1/1). Test
workspace removed afterwards; only `example-manufacturer` now carries
simulated usage, which is what an example system is for.

**Next (roadmap, not built):** usage import — client runs the standard
SCMON/ST03N export and uploads the CSV, matched on object name. Smallest
change that makes retirement analysis real for MVP clients without SAP
connectivity; the RFC extractor tile remains the eventual product answer.

## 2026-07-20 — one RunSummary component, rendered on both pages

User pulled the previous pass back: the three-band "From findings to actions"
derivation card was more machinery than the question needed, and the Report
was still describing the same run in a different shape. Both pages now render
ONE component (`components/RunSummary.tsx`): object total + the sentence that
states the rule ("each one is graded by its worst finding … the grade decides
the recommended action"), the grade bar as the split, then four metrics —
Tier 1 · machine-verified, Tier 2 · evidence-linked, affected objects,
retirement candidates — each with a one-line explanation, closing on the
deterministic recommendation. Dropped with the rewrite: the numbered bands,
the connector rows, and the separate disposition tiles (the recommendation
sentence already states the actions, so the tiles were a restatement). The
Overview API gained `affected_objects` for parity; the now-unused
`dispositions` field and the pages' dead `sev`/`Stat` helpers were removed.
Gates: unit 81/81 · lint clean (both refactor warnings cleared) · tsc · build
green. Deployed (8a73c35, Ready) and verified live: Overview and Report
snapshot render the identical lead sentence, grade bar and four metrics; the
three-band version is gone; "D · Redesign" on both.

## 2026-07-20 — Overview shows the derivation; grade D stops having two names

User asked where "D · Rework" sorts and why Overview and Report overlap.
Three changes, each one replacing or removing rather than adding.

(1) REAL BUG: grade D was "Rework" in the grade legend and "Redesign" as a
disposition — one concept, two words, two screens, which is precisely why
"where does D go?" had no answer. `lib/grade-scale.ts` now names D
**Redesign**, matching DISPOSITION_LABELS.

(2) The Overview showed findings and grades as two unlinked scoreboards with
nothing stating the relationship. They are one chain, so they are now ONE
card, "From findings to actions": band 1 = findings (Tier 1 high/medium,
Tier 2, retirement candidates), connector "each object takes the grade of its
worst finding", band 2 = the existing detailed GradeBar, connector "each
grade implies one action — except dead code, which is retired whatever its
grade", band 3 = the five dispositions with counts (new `dispositions` field
on /api/overview, from the object_dispositions aggregate already queried
there), closing with the deterministic recommendation line. Two cards became
one; the steps that were implicit are now the visible connective tissue.
Deliberately NOT built: a separate diagram beside the cards it explains (that
recreates the duplication removed in earlier passes), a grade×category matrix
(small-N noise), and a third sidebar tab (splits 13 objects across three
views).

(3) Overview/Report overlap resolved by cutting on the screen where the
duplication is: the Report's Run snapshot is now collapsible and COLLAPSED by
default (its header carries run id, timestamp and Tier 1/2 counts), because
the Overview one tab away is the dashboard. The MD/PDF exports keep it
expanded — a standalone document cannot lean on another tab existing. Job
split is now explicit: Overview = the system as it is now + the derivation;
Report = one frozen run, its action table, its evidence, its exports.

Gates: unit 81/81 · lint · tsc · build green · golden 27/27 (grade-scale
feeds the PDF). Deployed (0a10683, Ready) and verified live: derivation card
renders all three bands + both connectors, "D · Redesign" with zero "Rework"
anywhere including exports, dispositions listed, old cards gone; report
snapshot collapsed by default with counts in the header, expands on click,
and the MD export still carries the full merged snapshot table.

## 2026-07-20 — one vocabulary for missing values (n/a · 0 · —)

User flagged the Overview's usage tile: a five-line paragraph shouting
"None" from a slot built for one line. Two problems, one real bug. The bug:
"None" beside a COVERAGE label reads as a measured zero — nothing runs, all
code dead — when the truth is the opposite, that nothing was measured. That
distinction is load-bearing for this product ("0 retirement candidates" = we
looked and found none; "n/a" = we could not look), and the codebase had been
mixing "None", "n/a", "none available", "no usage data" and bare em-dashes
across surfaces. New `lib/empty-values.ts` fixes the vocabulary at three
cases — NOT_AVAILABLE "n/a" (input missing, always with the reason), a real
"0", NO_VALUE "—" (no such value by nature, e.g. a table has no execution
count) — and every surface now imports it: overview tiles, report snapshot
stats + provenance line ("usage coverage n/a"), disposition tables (UI + MD +
PDF), MD/PDF metadata rows, and the parse-rate fallbacks. The tile itself
dropped to one line ("n/a · Usage coverage · No execution statistics —
retirement analysis unavailable"); the ST03N/SCMON/UPL explanation stays
where it is actionable (Connections) and where it is provenance (report
methodology), instead of being restated on the landing page. Gates: unit
81/81 · lint · tsc · build green · golden 27/27 (render.ts + data.ts
touched). Deployed (83473a7, Ready) and verified live: tile is one line, long
explainer gone, retirement stat reads n/a.

## 2026-07-20 — usage out of the run snapshot; starting a report never navigates

(1) Run snapshot lost its "Usage data coverage" half-row: usage coverage is
an input-completeness number, so it joined the provenance line beside
"objects analyzed · parse success" (with the SIMULATED chip when applicable,
"no usage data" otherwise) and Object categories took the full width. Same
treatment as the Overview two commits earlier; the absence stays visible in
three places (provenance line, retirement-candidates n/a stat, disposition
table intro).

(2) User: clicking Run migration report from Connections should not move you
off Connections. Agreed — a button press should not relocate the user. The
workspaces API now exposes `active_report_run` (in-flight run: stage,
objects_done, analyze_total) alongside `last_job`; the system card starts the
run, stays put, and renders its own progress line ("Report running —
analyzing 7/13 objects"); the list's poll cadence now treats an active report
run like an active ingestion (2s vs 15s) and picks up the grades when it
finishes. Clicking the card itself still opens the system — that click DID
ask to navigate. Gates: unit 81/81 · lint · tsc · build green (UI + one
read-only SQL field; golden untouched). Deployed (08d98ae + edd0cb2, both
Ready) and verified on production: report snapshot shows "· no usage data" in
the provenance line with the block gone and categories intact; a throwaway
ingest ("noredirect-check") clicked Run migration report from
/connections/systems → path unchanged, "Report running — analyzing objects"
rendered on the card, and on completion the card showed 15 findings without
ever leaving the page. Test workspace deleted.

## 2026-07-20 — usage card folded into the stats; runs start and finish on the Overview

Two user calls, both about the landing tab carrying its weight.

(1) The standalone "Usage data coverage" card was half a page of explanation
wrapped around a null for every repo-ingested system. Cut it — but not the
fact: usage coverage is an INPUT-completeness metric, same species as parse
success, so it moved into the System overview stats (fifth tile, auto-fit
grid, SIMULATED badge support added to `Stat`). Stated in both states, so a
missing retirement analysis is never silent — the alternative (render the
card only when usage exists) would have made the absence invisible and the
layout change shape per client. Object categories now pairs with Process
coverage in the two-column grid, exactly the layout the user sketched, and
the grid falls back to one column when no process areas exist.

(2) Report runs were a Report-tab concern: starting one from anywhere
redirected you there to watch "analyzing 3 of 13". Now the run is a
workspace-level concern — `components/useReportRun.ts` (poll cadence, stage
mapping, start, failure handling) plus `components/ReportPipelineCard.tsx`
back BOTH tabs; the Overview's empty-state button starts the run in place,
shows the live pipeline under the ingestion stats, and refreshes itself when
the run finishes. The Report tab kept its behaviour but dropped its private
copies of the run types, the poll effect and `reportStages` — one
implementation, no drift. Gates: unit 81/81 · lint · tsc · build green
(UI-only; exports and the generator untouched, golden not re-run). Deployed
(d370254 + a9c5f31, both Ready) and verified end to end on production with a
throwaway ingest: clicked Run migration report on the Overview → stayed on
/overview, pipeline card appeared with Analyze/Validate/Deliver and live
"Analyzing objects…", button read "Report running…", and when the run
finished the pipeline disappeared and grades + findings summary +
recommendation line rendered in place. Test workspace deleted afterwards.

## 2026-07-20 — every section below the summary folds (defaults unchanged)

User asked why Tier 1 / Tier 2 / the disposition table were not foldable like
the rest. Correct challenge, and it exposed a conflation in the earlier pass:
*collapsible* and *collapsed* are separate decisions, and the earlier
"substance never folds" rule wrongly bundled them. Now everything below the
executive summary and run snapshot uses CollapsibleCard; only the DEFAULT
differs — disposition table, Tier 1 and Tier 2 render open (a cold reader
still gets the whole assessment by scrolling; they simply gain the ability to
put away what they have finished with), while the appendices (Tier 3,
findings register, methodology, run history, suppressed debug) still start
collapsed. Added a `primary` tone so substantive headers keep heading weight
(#1B1817) and do not read as appendices; their titles now carry the counts
("Tier 1 … (9)", "Object inventory & disposition (13 objects)" + SIMULATED
badge), and the intro lines no longer repeat those counts. UI only — exports
untouched. Gates: unit 81/81 · lint · tsc · build green. Deployed (dd8c126,
Ready) and verified live: the three substantive sections aria-expanded=true,
the four appendices false, and Tier 1 content hides on collapse and returns
on reopen.

## 2026-07-20 — overview answers "what do we do"; one collapse pattern

Two user-requested items. (1) The overview stated risk but never the action:
its findings-summary card now closes with the REPORT'S OWN deterministic
disposition sentence. `buildRecommendedActions` was split so the template
lives in `recommendedActionsFromCounts(counts, netOfRetirement)`; the
overview API aggregates object_dispositions + findings-in-retirement in its
existing parallel batch and renders the identical string — one
implementation, no drift (verified live: overview === report byte-for-byte).
Rejected the bigger option (a disposition card with per-disposition
explanations) — grades and dispositions are near-isomorphic, so a second
card would restate the grade bar; the one place they diverge (retirement
overrides grade: a D object that is dead is FREE to remove, not expensive)
is exactly what the sentence carries. (2) Collapsibility made a rule instead
of a habit (extended same day — see below): new `components/ui/CollapsibleCard.tsx` (same caret, weight, hit
area, aria-expanded) now backs Tier 3, the findings register, the suppressed
debug view, and — newly folded — Methodology & data provenance (read-once
trust appendix, ~6 dense paragraphs) and Run history (operational log, grows
unbounded). Reading-path rule documented in the component: only reference
material folds; the assessment itself (exec summary, snapshot, disposition
table, Tier 1, Tier 2) always renders open so an unsupervised reader gets the
whole story by scrolling, and every folded header carries its counts/subject/
latest run so nothing is lost while collapsed. Gates: unit 81/81 · lint ·
tsc · build green · **golden 27/27** (re-run because the recommendation
template was refactored). Deployed (7c7f947 + 23a7af9, Ready) and verified on
production: all four sections collapsed by default, expand/re-collapse works,
the five substantive sections still open, overview recommendation line
present and identical to the report's.

## 2026-07-20 — simulated usage moves into the upload flow (checkbox)

User re-ingests different GitHub repos for demos and wants usage created
live at upload instead of the operator CLI (deleting a workspace also
deletes its generated usage — re-ingest starts empty by design). Shipped:
the model moved to `lib/ingest/simulated-usage.ts` (pure `simulatedUsageFor`
+ DB `generateSimulatedUsage`; gen-usage CLI delegates, fixture usage.csv
regenerates byte-identical), migration 016 adds
`ingestion_jobs.simulated_usage`, POST /api/ingest accepts
`simulatedUsage: boolean`, and the connect form gained a labeled checkbox
(default ON): "Generate simulated usage data (demo)" with the honest
explanation + uncheck-for-real-assessments note; the ingest worker
generates usage right after the graph insert when flagged. Still never
silent — explicit per-job flag, SIMULATED labels everywhere. Gates: unit
81/81 · lint · tsc · build green · fixture CSV diff empty. Deployed
(caab495, Ready) and proven END-TO-END on production: POST /api/ingest with
simulatedUsage:true re-ingested demo-manufacturing → job ready with usage
77% (10 rows) AND derived categories in one pass; report run triggered via
the production pipeline (stage done): retirement 2, Retire rows =
ZGM_LEGACY_MB01_BATCH + ZGM_LEGACY_UPLOAD, recommendation leads with
"retire 2 objects".

## 2026-07-20 — simulated demo usage for ingested workspaces (opt-in)

User expected usage data to appear on GitHub-ingested `demo-manufacturing`
after pushing the repo — verified the repo holds only ABAP sources: usage is
runtime data (SCMON/UPL, ST03N) and can never come from a git push; the "No
usage data" card was correct. Shipped the labeled alternative instead:
`npm run gen-usage -- --workspace <name>` (scripts/gen-usage.ts) generates
the SAME deterministic model as the fixture path (base-by-type × inbound
edges × name-seeded PRNG) straight into usage_stats with simulated=true and
flags the workspace simulated_usage; dead set = zero inbound refs AND a
legacy-marker name (LEGACY/OBSOLETE/BACKUP/_OLD), deterministic and
documented. Operator-run and opt-in — customer ingests never get synthetic
usage silently; every surface already labels SIMULATED. Ran it for
demo-manufacturing (10 rows, 2 dead = both ZGM_LEGACY_* programs) and
re-ran the report (041df40b, 9/9 spot-check). Live-verified: 77% coverage
(10 of 13) with SIMULATED flag, 2 retirement candidates, Retire rows =
ZGM_LEGACY_MB01_BATCH + ZGM_LEGACY_UPLOAD, recommendation line now leads
with "retire 2 objects". No web-app code changed — no deploy needed.

## 2026-07-20 — object categories derived at ingest (GitHub systems)

User's own GitHub-ingested `demo-manufacturing` showed "Uncategorized 13" and
no usage data. Diagnosis: categories came ONLY from the fixture manifest —
the ingest path passed an empty map (jobs.ts) — while usage absence is
CORRECT (execution statistics live in the SAP system, not in a repo; the app
states the condition instead of estimating). Fix: `deriveCategory(type,
name)` in lib/ingest/pipeline.ts (CLAS/PROG/FUGR → abap, TABL →
custom_table, INTF → interface, ENHO/SMOD + ZX* user-exit includes →
enhancement, unknown → null, manifest still overrides), applied in the
insertObjects INSERT; migration 015 backfills existing null categories with
the same SQL mapping. Gates: unit 81/81 (+6 derive-category tests) · lint ·
tsc · build green. Migration applied to prod (demo-manufacturing now
9 abap / 2 custom_table / 1 enhancement [ZXMBCU01 via ZX heuristic] /
1 interface — identical to the fixture's manifest categorization; abap2xlsx
+ abapGit backfilled too, 1 honest null in abapGit), demo-manufacturing
report re-run (b9662031, 9/9 spot-check) so the frozen snapshot carries the
categories, deployed (9505423, Ready), live-verified: overview + snapshot
both show the four categories, enhancement risk note renders, no
"Uncategorized". Golden not re-run: ingest/category path only, report
generator untouched (example-manufacturer categories were already
manifest-set).

## 2026-07-20 — findings readability pass + final consistency items

Combined readability spec executed on the finding sections. Tier 1: the
affected-locations rows now carry their short finding statement (new
dependency-free `lib/report/finding-title.ts` strips the appended rule title;
UI table gains a Finding column, MD/PDF instance lines render
"OBJECT — SELECT on BSID (chips) — file:line"), so the ACDOCA double-listing
of ZFI_OPEN_ITEMS_AGING reads as two distinct findings (BSID:29 vs BSAD:37);
one reading-order sentence added to the Tier-1 intro on all surfaces; CSV
column `title` renamed `finding` for naming consistency with the UI register.
Tier 2: intro sentence now explains reading order AND the empty SAP-Note
column in one line ("not tied to a specific SAP Note — that is exactly why
they need expert confirmation"); merge annotation reworded from root-cause
jargon to "This issue appears at N locations in this object; all citations
are listed below" (carry-forward strips both old and new annotation before
re-merge; verified every citation renders). Register: UI-only lens now
COLLAPSED by default ("Findings register (N) — flat view, identical to the
CSV export"), chips intact when opened; MD/PDF confirmed register-free.
Consistency items: disposition table headers gained the tier sub-labels
("Tier 1 · machine-verified" / "Tier 2 · evidence-linked"; PDF short form
"T1 · verified"/"T2 · linked" for width); disposition rule sentence verified
exactly once per surface (golden-pinned); per-cell "(sim.)" suffixes dropped
in the tables whose section header carries the SIMULATED badge (UI card, MD
and PDF inventory sections) — CSV keeps its per-cell "(simulated)" label
because it has no header to carry a badge. Gates: unit 75/75 · lint clean ·
tsc clean · build green · **golden 27/27** (+3: finding-statement/ACDOCA
disambiguation + CSV naming, Tier-2 intro + merge contract, register absence
+ sub-labels + suffix policy). Follow-up commit: PDF disposition headers made
single-line (measured widths via pdfkit widthOfString) and simpleTable made
row-height aware so a wrapped cell can never collide with the separator.
Deployed twice (commits 211df81 + 40be3c9, both Ready) and verified against
LIVE production (run b67e8f7e): MD/CSV — ACDOCA block shows
"ZFI_OPEN_ITEMS_AGING — SELECT on BSID" and "— SELECT on BSAD" as distinct
rows, reading-order + Tier-2-note sentences present once, old merge wording
zero hits, no register section, disposition-rule sentence exactly 1×,
sub-labels in the inventory header, no "(sim.)" cells, csv header carries
`finding` (no `title`) and keeps "(simulated)" cells; PDF (streams decoded)
— same checks green, "T1 · verified"/"T2 · linked" render single-line,
object names unwrapped; UI (live DOM) — Finding column present, register
collapsed by default with the specified header, expands with working chips
(All 18 → Tier 2 filters to 9), SIMULATED badge on the card, no per-cell
suffixes.

## 2026-07-20 — report consolidation (user review): fewer surfaces, sharper copy

User walked the overview + report with all four exports and challenged the
first proposal down to a strictly-shorter change set. Executed exactly that
set: (1) "Report metadata" + "Run snapshot" merged into ONE table
(`metadataSnapshotPairs`, MD/PDF; the duplicated object-count/grade/usage
rows are gone); (2) "Prioritization (usage × risk)" deleted everywhere and
`lib/report/prioritization.ts` removed — every cell was derivable from the
disposition table; (3) standalone "Retirement candidates" table deleted;
the disposition table absorbed `Last executed` (new inventory column in
data.ts) and the retirement-condition statement, so retire rows carry their
evidence inline; (4) generator dedupe: same-line LLM rewordings are now
DROPPED (no more "Also reported for this line" stacking) and the per-finding
"Evidence-linked (…)" boilerplate is no longer stamped — stated once in the
Tier-2 section intro; carried-forward findings strip the legacy prefix so
stored details converge clean; (5) copy: evidence tiers defined at first use
(MD/PDF header, overview + report subtitles), grade↔finding rollup rule
stated once where grades first appear (`GRADE_ROLLUP_NOTE`), disposition
rule at the point of consumption (`DISPOSITION_RULE_NOTE`) — "derived by
fixed rule, never by judgment", tier labels paired as "Tier 1 ·
machine-verified" with the precise validator-mechanism tooltip; (6) grade
palette extracted to dependency-free `lib/grade-scale.ts` (GradeBadge
re-exports) and the PDF now draws the same stacked GradeBar (segments +
legend, same hexes) instead of a text-only grade line. Report is now exactly
two data surfaces: per-object action table + per-finding evidence sections.
Gates: unit 75/75 (dedupe test updated to assert dropping, not folding) ·
lint clean · tsc clean · build green · **golden 24/24** (extended, never
weakened: +2 tests pinning the removed sections stay removed, retirement
lives as Retire rows with Last-executed, no boilerplate/reworded dupes in
MD+CSV, definitions present). Golden run refreshed example-manufacturer in
the prod DB with the clean generator output (run e5938d51). Deployed to
production (commit 05b42ea, deployment Ready) and verified against the
LIVE exports fetched authenticated from sap-code-agents.vercel.app: MD —
zero hits for "## Run snapshot"/"## Prioritization"/"## Retirement
candidates"/"Also reported for this line"/"Evidence-linked (verbatim
citation", merged heading + Last-executed column + all three definition
sentences present; CSV — zero hits for all removed strings, column set
unchanged; PDF — streams inflated + hex-decoded locally: no removed
sections, Last-exec column present, tier definitions present, and the
grade bar is drawn with the exact shared palette fills (A #F8E2D1 and
D #8F2F08 found as scn values) with the "A · Clean … D · Rework" legend.

## 2026-07-20 — Connections gets the second-level section sidebar

User request: Connections should use the same section-sidebar layout as the
System and Settings areas. New `app/(app)/connections/layout.tsx` renders the
shared `SectionSidebar` (uppercase "CONNECTIONS" heading, active-item card);
the page is split into two routes, one per rail item: `/connections` =
Connect a system (source tiles + ingest form; a successful submit now
navigates to the systems list where pipeline status is visible) and
`/connections/systems` = Connected systems (cards, pending/failed jobs,
re-ingest/delete, live polling, new empty state linking back to Connect).
"See my systems" links repointed to `/connections/systems` (workspace
switcher "Manage connections", ingest page "Back to connections",
/w not-found); "nothing connected yet" fallbacks (app root, legacy
redirects, sidebar workspace fallback) stay on `/connections`. The page
title spans the top bar across the rail divider, same as System/Settings.
Gates: lint clean · build green (both routes emitted) · unit 75/75 ·
browser-verified both routes on :3100. Golden not re-run: UI routing only,
no report/agent/rules/SQL code touched. Ops: the known dev-server gotcha
struck again (`npm run build` replaced `.next` under the running dev
server) — restarted clean.

## 2026-07-20 — prod incident: pooler exhaustion after the parallelization

User hit "overview could not be loaded" on prod: `EMAXCONNSESSION` — the
Supabase SESSION-mode pooler allows 15 clients TOTAL and the audit pass's
parallel query batches let a handful of warm instances hold 5 idle
connections each (error group existed before, the parallelization made it
frequent). Two-step fix: (1) commit a835f14 caps the in-process pg pool at
3 conns/instance with 5s idle release; (2) production `DATABASE_URL`
switched to the TRANSACTION-mode pooler (same host, port 6543 — Supabase's
recommended serverless mode; multiplexes clients, no named prepared
statements used anywhere so node-postgres is compatible; verified with 6
parallel queries locally before switching). Preview/development env vars and
`.env.local` (direct URL) unchanged; migrations keep running locally over
the direct URL. Verified after redeploy: authenticated 10-route parallel
burst against prod all 200 (profile, workspaces, both overviews, both
reports, run status, objects, object detail, rules), overview grades +
report headline correct, zero new runtime errors. Golden re-run with user
approval earlier the same morning: 22/22.

## 2026-07-20 — full portal audit + performance/cleanup pass (no LLM calls)

Three-part read-only audit (all 22 API routes · every page/component · repo
hygiene) then targeted fixes. Product behavior (pipeline, analysis, rules,
report methodology, tiers) untouched — perf, bug fixes and cleanup only.

- **Settings sidebar delay fixed (user-reported):** `useProfile` now serves a
  module-level + sessionStorage cache (stale-while-revalidate, 60s TTL,
  in-flight dedupe, cleared on logout). Previously 5 consumers each refetched
  `/api/profile` per mount, so the admin-only Company item popped in late.
  Browser-verified: Profile + Company render together instantly.
- **Security fix:** `/api/invitations/accept` reset the password of an
  EXISTING account when the invited email already had a profile (the inviting
  admin holds the copyable link → cross-company account takeover) and burned
  the token on a silent no-op. Now 409s before any password mutation.
- **Broken deep-link fixed:** Objects tab read `window.location.search` once
  on mount, so a second top-bar search (or overview grade/area click) while
  the tab was open was silently ignored. Now keyed on `useSearchParams()`
  (Suspense-wrapped). Browser-verified with two consecutive searches.
- **API parallelization (identical responses, fewer serial round-trips):**
  /api/overview 7→1 batches, /api/object 5(+2)→parallel (lazy summary +
  diagram now degrade gracefully instead of 500-ing the detail view),
  getReportData 7-query chain → one Promise.all (feeds report page + all
  three exports), /api/workspaces, /api/company, /api/report/run GET,
  /api/chat/sessions/[id] GET each 2→1. /api/objects now filters by
  workspace id instead of re-filtering by name (latent tenancy footgun).
- **Race/UX guards:** overview tab — cancellation guard + error state (was:
  stuck "Loading…" forever on network error); objects list/detail —
  cancellation guards + 150ms filter debounce (was: per-keystroke fetch,
  out-of-order paints); report tab — loadReport sequence guard; rules page —
  scrollspy timer cleared on unmount.
- **Cleanup:** deleted unused `components/WorkspacePicker.tsx`; dropped dead
  `current` prop (ChatSidebar + chat page); tsconfig/eslint referenced a
  non-existent `design-scaffold/` dir — now exclude the real
  `design-guidance/` + `.seed-cache/` from the root TS program.
- Audit found **no missing auth/tenancy checks and no dead endpoints**; no
  unused npm deps; no unused lib modules; no secrets tracked.
- Ops: the long-running dev server on :3100 was serving a 503 for the (app)
  layout chunk (stale cache, the known gotcha) — restarted clean.
- Gates: tsc clean · lint clean · unit tests 75/75 · isolated build green
  (`NEXT_DIST_DIR=.next-build`) · **golden 22/22** (run after the fact with
  user approval — confirms the parallelized getReportData serves identical
  pinned results). Browser click-path: landing →
  overview → settings (instant Company) → objects (search ×2, findings,
  remediation) → report (exec summary, snapshot 9 T1 / 9 T2, grade bar) →
  rules → connections → chat — zero console errors.

## 2026-07-20 — source-link quality pass (canonical SAP documentation only)

Primary citation per rule is now uniformly **two links**: SAP Note
(`me.sap.com/notes/<n>`) + Simplification List PDF page anchor
(`excerpt_source_url`). Tertiary `source_url` kept only where SAP-authored
(4× community.sap.com blog-posts-by-sap, 1× userapps KBA), demoted to a muted
"further reading" link on /rules and in Tier-1 report groups (screen/MD/PDF).
Deleted from seed data: mps4hana.com (asset-accounting-acdoca), both community
Q&A threads (mm-im-classic-goods-movement-fm, foreign-trade-eikp-eipo), the
duplicated generic ACDOCA member blog (co-totals-acdoca) and the member blogs
on fi-index-aggregate-acdoca / vbuk-vbup-status-tables / sd-rebates-vbox.
SAP Note numbers in report tables now always link to me.sap.com (previously
only when a source_url existed). Detection logic, validators and excerpts
untouched — metadata + rendering only. Rules reseeded (12/12). Gates: unit
75/75 · lint clean · tsc clean · golden green.

## OVERNIGHT RUN CO-07/08/09 (2026-07-19 → 07-20) — consultant-grade report restructure

All six work packages **done**, none skipped. Commits b4db707 → 7288ce4 on main.
Gates: unit tests 75/75 · golden 22/22 (extended, never weakened — +5 new
assertions) · build green · fresh-seed + stable-run self-check + full
click-path smoke test passed (evidence below).

Per-WP status:

- **WP1 / CO-07 source layer — done.** `incompatibility_rules` gains
  `source_excerpt`, `excerpt_source_url`, `remediation_effort`,
  `effort_rationale`, `verified_release` (migration 012). All 12 excerpts
  quote the PUBLIC Simplification List for SAP S/4HANA 2023 FPS3
  (help.sap.com, no login) verbatim with `#page=N` anchors.
  **Excerpt-diff log** (verification against the re-fetched PDF, sha256
  eb35dd58…, 1482 pages): 11/12 verbatim, 1/12 verbatim under hyphen-wrap
  normalization ("de-normalized" wraps across a line in the PDF).
  **Corrections made before seeding** (all toward the source): 4 of the 12
  drafted excerpts were non-contiguous sentence joins or dropped a
  parenthetical — konv-prcd-elements (restored skipped sentence),
  mb-transactions-migo (contiguous span incl. "(see note 2319579)."),
  fi-index-aggregate-acdoca (contiguous claim pair incl. note 1976487 ref),
  co-totals-acdoca (dropped a sentence pulled from a later paragraph).
  SAP's own typos kept verbatim ("by suing", "by make use"). Bonus: the
  Simplification List p.987/989 pins Note 2226380 as the *custom-code* note
  of the rebate item (item note: 2267377) — recorded in the rule description;
  the last open note-verification ⚠ is resolved.
- **WP2 / rule catalog — done.** New top-level `/rules` page + BookOpen rail
  item: per rule the severity/effort chips, Simplification Item + verified
  release, verbatim excerpt with page link, deterministic detection spec,
  canonical `me.sap.com/notes/<n>` link, public-doc link, company-scoped
  finding counts (own + example workspaces only). Tier-1 report headers
  link in ("view rule").
- **WP3 / grounding in reports — done.** Simplification Item, severity +
  effort chips and the verbatim source quote render in Tier-1 groups on
  screen, in MD and in PDF; shared "Methodology & data provenance" section
  (lib/report/methodology.ts) added to all three surfaces.
- **WP4 / CO-08 deterministic Tier 2 — done.** Root-cause merge (shared
  claim tokens OR same-file citations within ±3 lines, union-find) +
  sticky finding identity (previous run's Tier-2 findings re-verified
  verbatim against stored source, carried forward with exact wording;
  stale evidence drops automatically). `findings.extra_evidence` (migration
  013) holds merged citations. Discovered: claude-sonnet-5 REJECTS the
  `temperature` parameter — stability is structural, not sampling-based.
  Evidence: pre-restructure Tier-2 bounced 8→11→8→10; post-fix runs
  991969c1 and 4a35647e byte-identical (9/6/0), and after the fresh seed
  runs b5607971/98bc0f75 + the golden run held 9 Tier-1 + 8 Tier-2
  identical across three consecutive runs.
- **WP5 / CO-09 dispositions — done.** `object_dispositions` view
  (migration 014; retire > redesign D > adapt C > review B > keep A,
  retirement wins), "Object inventory & disposition" table +
  usage×risk quadrant + findings-in-retirement net numbers +
  deterministic "Recommended next steps" line in UI/MD/PDF. Flagship
  headline fact now on screen: ZGM_LEGACY_MB01_BATCH is grade D **and**
  disposition Retire — 2 Tier-1 + 3 Tier-2 findings leave scope by
  deletion, not fixing.
- **WP6 / export overhaul — done.** CSV is a clean triage worklist: single
  header row (no `#` comments), 27 columns incl. grade, disposition,
  severity, effort, simplification item, detail, extra citation locations,
  usage, inbound refs + four EMPTY triage columns (status, assigned_to,
  decision, comment). Export buttons reordered: PDF primary, CSV, Markdown.

Final self-check evidence:

- Fresh seed from fixtures (13 objects, 100% parse) → runs converge under
  sticky identity; smoke test caught one real defect mid-check (a tokenless
  Tier-2 title escaping the merge → duplicate MATNR finding) — fixed with
  the ±3-line adjacency edge (commit 7288ce4), after which tiers 1+2 were
  identical across three consecutive runs (9 T1 / 8 T2; MATNR hold-out =
  exactly 1 finding with 3 extra citations).
- Click-path smoke test (Chrome, logged in as the seeded smoke user):
  Connections → Overview → Objects → /rules catalog → Report (inventory,
  quadrant, source quotes, methodology all render) → all three export
  buttons → downloads landed byte-identical to server-side renders
  (PDF 25,424 B / CSV 17,827 B / MD 24,654 B); PDF content-verified with
  pypdf (12 pages, all new sections present).
- Ops note: the long-running dev server on :3100 broke mid-check because
  `npm run build` (gate runs) replaced `.next` under it — restarted with a
  clean cache; use a separate build dir or stop dev before builds to avoid.

Open items / known variance (updated 2026-07-20 after the follow-up run):

- **Tier 3: resolved by design + label** (user decision). Every surface now
  says "unverified observations from this run — transient by design: not
  persisted across runs, never counted." The 0–2 per-run variance is
  explained, not hidden; Tiers 1–2 remain the stable, pinned sets.
- Sticky Tier-2 sets can still legitimately GROW when a run discovers a
  genuinely new cause (it then persists); golden gate enforces no-loss /
  no-rewording, not no-growth. Product guarantee: "findings can be added,
  never lost or reworded."
- **Deployed to production** 2026-07-20: push of main (b4db707…cb2a310)
  auto-triggered the Vercel build → Ready; click-path re-verified on
  https://sap-code-agents.vercel.app under the real account (rule catalog,
  report with recommendation/inventory/quadrant, exec summary 9 T1 / 8 T2).
  Note: the report API cold-starts ~8s on first hit — open the report
  once to warm it before presenting.
- Smoke-test account and "Smoke Test Co" **deleted** from Supabase; use
  the primary operator account.
- The `overview_to-be-deleted/` folder with the old exports/screenshots is
  untouched (user's material; older exports are now outdated).

## CLOSING SUMMARY (2026-07-19)

All 6 phases **done**; every gate passed with evidence below. Built overnight:
abaplint ingestion (750 files, 100% parse) → Postgres graph (objects/edges/
accesses with evidence lines) → traced Haiku auto-docs → 12 web-verified
S/4HANA rules + deterministic validators (37 tests) → Sonnet tool-use agent
(4 tools, streamed) + warm-minimal UI (search, settings, chat, objects,
report) → tiered migration report with MD/CSV export → hold-out proof that
Tier-2 classification generalizes beyond the frozen rules.

Final acceptance sweep: `migrate --status` 0 pending · tests 37/37 · build
green · lint clean · benchmark 9/9 · production https://sap-code-agents.vercel.app
live (pages 200, SQL APIs live, chat streams tool-grounded answers). Hard
rules audited: numbers SQL-only, tiers enforced (Tier 3 never in headlines),
simulated usage labeled on every surface, diagrams computed, unresolved names
marked, no secrets committed. Open blockers: none.


Statuses: `pending` → `in_progress` → `done` (only with gate evidence).
Update this file and the README status table after every phase, then commit + push.

| Phase | Scope | Status | Gate evidence |
| --- | --- | --- | --- |
| 1 | Parser proof (abaplint over abapGit repo, ≥80% success) | done | `npm run parse-proof`: 750/750 .abap files parsed OK (100.00%, gate ≥80%), 588 objects, 0 failures; `docs/parse-failures.md` written; sample shows function/perform/class calls + table accesses with evidence lines (e.g. `E070`/`E071` select in `zcl_abapgit_cts_api.clas.abap:160`, dynamic `('DD02L')` flagged) |
| 2 | Schema, seeding, incompatibility rules | done | `npm run migrate`: 001_core_schema applied. `npm run seed` open-source-abap: 628 objects (0 parse-failed), 5270 edges (3628 resolved), 587 table accesses, 628 Haiku summaries + 628 traces, 0 usage rows (renders "no usage data"). example-manufacturer: 12 objects, 32 edges, 19 accesses, 9 usage rows (SIMULATED, from deterministic `npm run gen-usage`, dead objects=0), 12 summaries + traces. `npm run seed-rules`: 12 rules, every one cites a web-verified SAP Note (2220005, 2206980, 2270333, 2210569, 2265093, 2267306, 2226380, 2270544, 2270404, 2270387, 2267310) |
| 3 | Per-rule validators + unit tests | done | `npm test`: 37/37 green (2 files) — per-rule positive + near-miss negative for all 12 Tier-1-eligible rules, statement-splitter tests (multi-line/comments/literals), fixture seeder smoke test incl. MB01 validator trip + deterministic usage.csv checks |
| 4 | Agent loop, chat UI, benchmark | done | `npm run build` green (11 routes). `npm run benchmark`: 9/9 passed through the real agent (claude-sonnet-5, 4 tools, ≤10 calls — observed 1–7 per question). Manual curl against dev server (:3100) streamed NDJSON: tool_use read_object → grounded answer citing file + tables, MKPF compat-view note relayed. UI: Overview/Chat/Objects/Report pages from design-guidance scaffold; diagrams computed by lib/diagram (edges→Mermaid), never LLM-written |
| 5 | Migration report job + export | done | `npm run report`: example-manufacturer 10 Tier-1 (validator spot-check 10/10 re-confirmed on cited evidence) + 11 Tier-2 + 0 Tier-3; open-source-abap 0 Tier-1 (honest: abapGit touches no simplification-item tables) + 2 Tier-2 (verbatim-located quotes: WWWDATA_IMPORT, BANK_OBJ_WORKL_RELEASE_LOCKS), LLM sweep 181/628 prefiltered objects, all LLM calls traced. Headline numbers verified identical between direct SQL and /api/report for both workspaces. Retirement list pure SQL. Exports: /api/report/export md+csv both tested via curl |
| 6 | Hold-out fixture, polish, deploy | done | Done: rules/validators frozen (commit 6d58c7f) BEFORE hold-out; hold-out ZCL_GM_MATNR_COMPAT authored (semantic 18-char MATNR assumption, matches no frozen rule — deterministic pass on re-seeded B still exactly 10 Tier-1, hold-out not among them = not Tier 1 ✓); README TODOs filled; lint clean; deployed to production https://sap-code-agents.vercel.app (Vercel Authentication disabled for public access; DATABASE_URL switched to Supabase IPv4 pooler after ENOTFOUND on direct host) — /overview 200, /api/workspaces + /api/report + md/csv export live against prod DB. After credits restored: B re-seeded (13/13 summaries + traces), report re-run (10 Tier-1 spot-check 10/10, 13 Tier-2), **hold-out ZCL_GM_MATNR_COMPAT classified Tier 2** (4 evidence-located findings incl. `TYPES ty_matnr_legacy TYPE c LENGTH 18` @ :8 and `lv_work+0(18)` truncation @ :42; 0 Tier-1; no rule/validator changed — freeze held), benchmark 9/9, prod chat streamed a tool-grounded answer via https://sap-code-agents.vercel.app/api/chat |

## Blockers

(none)

- ~~RESOLVED 2026-07-19 ~03:3x: **Anthropic API credit balance exhausted**~~ (hit 2026-07-19 ~02:20 during the
  Phase 6 re-seed/report of example-manufacturer; error: "Your credit balance
  is too low to access the Anthropic API"). Tried: direct retry (same 400),
  verified no alternate key in `.env.local`, confirmed via minimal curl.
  Only the account owner can top up (console.anthropic.com → Plans & Billing).
  **Blocked items:** (a) re-seed example-manufacturer summaries+traces
  (currently 0/13 after the failed pass), (b) report LLM pass for B → hold-out
  Tier-2 classification, (c) production chat smoke test, (d) final benchmark
  run. A watcher polls the API and work resumes automatically once credits
  exist. Everything else (deploy, non-LLM sweep items) continues below.

## Log

- 2026-07-19 ~21:45 — **Connections redesign + source provenance links +
  abapGit rename.**
  (1) Connections: Connect card now leads with source-type tiles — "Git
  repository" (selected; URL + optional name + Ingest form beneath) and
  "SAP system — RFC extractor" (disabled, Planned badge: "Direct extraction
  from a live SAP system plugs in here; downstream ingestion is identical.").
  Headings kept from the terminology pass ("Connect a system"/"Connected
  systems"; the old "Currently: …" sub-copy is superseded by the tiles).
  Connected-system cards: git-branch icon, badges only where true (fixtures
  keep EXAMPLE + SIMULATED USAGE; repo-ingested get a "github.com/… ·
  ingested <date>" subtitle instead), whole card clickable → that system's
  Overview (hover accent border), kebab ⋯ menu (Open / Re-ingest / Delete
  w/ confirm, cascade per CO-03; examples Open-only). Name placeholder
  "system name (optional)" (also via terminology pass).
  (2) Provenance: new `lib/source-links.ts` (isRepoUrl / repoDisplayName /
  buildRepoFileUrl → blob/<branch>/<path>#L<line>) + migration 011
  `workspaces.source_branch` recorded at ingestion (isomorphic-git
  currentBranch; abap2xlsx backfilled 'main' per GitHub API; null → HEAD
  fallback). Workspace header shows a quiet "github.com/… ↗" link (new
  tab) for repo-ingested systems, "Source: fixtures" text otherwise;
  report run snapshot links the source; MD export autolinks it (CSV stays
  plain); finding citations (report Tier 1/2/3 + suppressed debug, object
  detail findings + Source-card file list) deep-link file:line to the repo
  for ingested systems only — all links quiet/secondary (dotted underline,
  muted colors).
  (3) Example workspace renamed `open-source-abap` → `abapGit` (DB row +
  README seed command/description, AUTOPILOT gate text, benchmark
  questions.json workspaces, chat example chips; historical log entries
  untouched). Sidebar tooltip stacking fix verified already in (b2f6bbe).
  Gates: tsc clean · tests 75/75 (6 new source-link unit tests) · lint
  clean · isolated build green · migration 011 applied · **golden 17/17**
  · smoke: MD Source autolink for abap2xlsx (branch main), plain
  "abapgit-cache" for the fixture, `abapGit` resolves post-rename
  (tier2=1 intact).

- 2026-07-19 ~21:25 — **Terminology: "workspace" → "system" (UI copy only).**
  Routes (/w, /connections), DB tables/columns, API param names, code
  identifiers and the agent layer (incl. the "[not in workspace]" diagram/
  tool marker, protected by the benchmark) unchanged. Changed: sidebar item
  label "System" (order: System · Chat · Connections · Settings, user-
  specified); Connections headings "Connect a system" (+ sub-copy
  "Currently: public ABAP git repositories. A direct SAP system connection
  would plug in here." and caps text) and "Connected systems"; name field
  placeholder "system name (optional)"; delete/re-ingest confirms; chat
  picker label + placeholder ("Ask about this system's ABAP code…") + empty
  states; top-bar search empty state; /w not-found + aria-label; overview/
  objects/report tab copy (incl. "Example systems are refreshed by the
  operator…"); exports (metadata label "System", simulated note) and
  retirementStatement; exec-summary fallback prose; sentence-style API
  errors users can trigger (name collisions, delete guard, example
  read-only, chat session scope) — param-contract errors ("workspace
  required") kept. Grammar swept (no "an system"/plural slips). Gates:
  tsc/lint clean · tests 69/69 · build green · **golden 17/17**.

- 2026-07-19 ~21:10 — **Navigation orientation fix.** Sidebar order now
  Workspace (LayoutDashboard icon) · Chat · Connections (Plug) · Settings
  (pinned). "Workspace" routes to the last-active workspace's Overview
  (localStorage selection, kept current by the /w layout; → /connections
  when none) and is active on every /w/… route via its "/w" nav path —
  Connections is active only on /connections. Connected-source names on
  /connections now navigate to /w/<name>/overview so the Workspace item
  takes over without discontinuity. Top bar no longer duplicates the
  workspace name (name + switcher + badges live only in the workspace
  header); it shows the section title ("Workspace"/"Connections"/"Chat"/
  "Settings") from the shared navItems. Sidebar tooltips: aside z-index
  raised to 60 (above the top bar's 50 — the avatar tooltip used to slide
  under it) and offset bumped to 10px. Gates: tsc/lint clean · tests 69/69
  · build green · **golden 17/17**.

- 2026-07-19 ~20:55 — **Final IA refinement: Connections replaces Workspaces.**
  (1) New /connections (nav item "Connections", Plug icon): connect-a-
  repository form (URL + optional name + caps text) + connected sources list
  — badges, per-source ingestion status (live INGESTING chip with stage/
  counters, FAILED with error, READY; "View pipeline →" to /ingest/<job>),
  Re-ingest (same source+name → replace flow; confirm) and Delete (confirm;
  CO-03 cascade). Source names link to their workspace; no Open buttons.
  /api/workspaces gains per-workspace `last_job` + `pending_jobs`
  (ingestions without a workspace row — fresh or failed attempts, shown with
  Retry/Dismiss; new admin-only DELETE /api/ingest/jobs/<id>, 409 while
  active). (2) Workspace header breadcrumb replaced by a WorkspaceSwitcher
  dropdown (custom panel per the no-native-select rule: all workspaces with
  EXAMPLE badges, orange check, "Manage connections →"; switching keeps the
  current tab). (3) App root "/" routes to the user's last-used workspace
  persisted PER USER: migration 010 `profiles.last_workspace_id` (FK on
  delete set null), recorded by the /w layout via POST
  /api/profile/last-workspace, served in GET /api/profile; none → /
  connections. (4) Chat unchanged. (5) Old /workspaces + /workspaces/new
  are server redirects to /connections; all links updated (sidebar avatar →
  "/", ingest page "Back to connections", legacy tab redirects fall back to
  /connections). Gates: tsc/lint clean · tests 69/69 · build green ·
  migration 010 applied · API smoke green (last_job per source,
  pending_jobs correctly surfacing the two CO-01 negative-gate failed jobs
  with Retry/Dismiss, last-workspace roundtrip 200/404) · **golden 17/17**.

- 2026-07-19 ~20:30 — **Custom workspace names on Connect a source** (user
  request: meaningful names for a better list overview). /workspaces/new
  gains an optional "Workspace name" field (placeholder = URL-derived name,
  live "will be created as <slug>" preview); POST /api/ingest accepts
  optional `name`, normalized server-side by `normalizeWorkspaceName`
  (lib/ingest/git.ts — same slug alphabet as URL-derived names since names
  are /w/… path segments, ≤40 chars). Guards in createJob: example-name
  collision (existing) + NEW: a custom name equal to another of the
  company's workspaces with a DIFFERENT source errors instead of silently
  replacing it (same-source replace = the normal re-ingest flow; cross-
  company collisions keep the worker's -N suffix). Gates: tsc/lint clean ·
  tests 69/69 (6 new normalizeWorkspaceName cases) · build green · API
  smoke of all three error paths (invalid slug 400, example clash 400,
  own-workspace clash 400); happy path deliberately not E2E-run to avoid a
  paid re-ingestion — name selection is the only new logic and the
  workspace_name job column was already E2E-proven.

- 2026-07-19 ~20:15 — **Smoothness pass on the workspace flow** (user: "click
  somewhere and directly see something"). (1) Workspace cards are mini
  dashboards: whole card clickable (hover accent, → last-opened tab), stats
  line carries deep links (objects → Objects tab, findings/retirement →
  Report), plus a compact risk-grade bar (new `compact` prop on GradeBar,
  segment click → Objects?grade=…; honest "not graded yet" without a run —
  /api/workspaces now returns per-workspace `grades` jsonb +
  `retirement_candidates`, null-aware). (2) Connect form moved off the list
  to a dedicated `/workspaces/new` ("Connect a source") page — rare setup
  action, structured to grow into more source types (SAP system connection
  later); list page header has "＋ Connect repository". (3) Last-tab memory:
  the /w layout records `ws-tab:<name>`; `/w/<name>` resolves to it.
  (4) Smart landing: "/" (now reachable when signed in; middleware sends
  authed /login → "/") forwards to the last-opened workspace's last tab,
  falling back to /workspaces; login/invite/reset/auth-callback fallbacks
  now "/". Gates: tsc clean · lint clean · tests 63/63 · build green ·
  API smoke: grades/retirement per workspace correct for all three states
  (no run / graded+retirement / graded-no-usage).

- 2026-07-19 ~20:00 — **Product renamed "Codeatlas" → "SAP Code Agents"** (user
  decision, supersedes CO-01 A5's "SAP never leads" rule). `PRODUCT_NAME` in
  `lib/config.ts` flipped (drives tab title, auth wordmark, sidebar fallback,
  report footer/header, agent prompt), README retitled, ingest tmpdir slug →
  `sap-code-agents-ingest`. Historical log entries below and live external
  identifiers (codeatlas-e2e@example.com, github codeatlas-cap-test repo,
  "Codeatlas HQ" workspace in prod DB) intentionally left unchanged.

- 2026-07-19 ~19:20 — **Two-part restructure: workspace tabs + report
  restructure.**
  **Part A (workspace tabs):** sidebar reduced to Workspaces/Chat/Settings
  (company avatar → /workspaces); new routes `/w/[id]/{overview,objects,report}`
  ([id] = workspace name, globally unique slug) with a shared header (name +
  EXAMPLE/source/SIMULATED badges + breadcrumb) and an underline tab row —
  every tab deep-linkable, content area scrolls under a fixed header. Per-page
  WorkspacePicker dropdowns removed from Overview/Objects/Report (workspace
  now comes from the route; chat keeps its picker as a global surface).
  Legacy `/overview|/objects|/report` are client redirects preserving query
  strings (?focus/?grade/?area) via localStorage workspace → `/w/…`;
  middleware/auth-callback/login/invite/reset defaults now `/workspaces`.
  Top bar titles the open workspace and scopes ⌘K search to it (results →
  `/w/<ws>/objects?focus=`).
  **Part B (report restructure):** migration 009 adds `report_runs.snapshot`
  (jsonb) + `executive_summary`; the job freezes the snapshot by SQL at run
  end (grades from object_risk_grades after finished_at, usage coverage incl.
  simulated flag, category counts, tier counts, retirement) and generates the
  executive summary via one traced Haiku call (`exec_summary` trace kind)
  whose prose passes a deterministic numeric guard — every number must be on
  the SQL allow-list and the load-bearing ones present, else the deterministic
  template is used (also the skip-LLM + pre-restructure fallback; backfill in
  009 froze snapshots for each workspace's latest finished run). New section
  order everywhere (page + MD export): Executive summary → Run snapshot →
  Retirement candidates → Tier 1 grouped by rule (rule title/SAP Note/
  explanation/replacement stated once; compact instances: object link ·
  category+process chips · file:line · snippet) → Tier 2 grouped by object →
  Tier 3 collapsed. Renderers moved to `lib/report/render.ts` (shared with
  the golden test); CSV columns unchanged, rows follow the new order. Run
  history list on the Report tab (last 20 runs from `/api/report/run` GET
  with per-run frozen tier/retirement counts, LATEST/FAILED badges).
  **Gates:** tsc clean · lint clean · tests 63/63 · isolated build green
  (`NEXT_DIST_DIR=.next-build`) · migration 009 applied (snapshot backfill
  verified: example-manufacturer D=1 C=5, open-source-abap A=627 B=1) ·
  **golden 17/17** (new assertions: snapshot+summary frozen on the run row
  and served verbatim by getReportData; snapshot matches SQL headline +
  grade expectations; summary 3–5 sentences passing the numeric guard;
  Tier-1-by-rule/Tier-2-by-object ordering with rule metadata; MD section
  order; CSV column set + logical row count). Example generated summary
  (traced, guard-passed): "This readiness assessment analyzed 13 objects and
  identified 9 machine-verified Tier-1 findings…". API smoke via E2E fixture
  Bearer token against :3100: executive_summary + snapshot served, run
  history 10 entries (t1=9 t2=9 ret=2), MD sections ascending, CSV header
  unchanged. Note: e2e fixture password was reset back to its canonical value
  (a prior change-password E2E had rotated it).

- 2026-07-19 ~18:45 — **UI: custom Select dropdown** (user-reported: native
  `<select>` popup overlapped the trigger with system-blue highlight). New
  `components/ui/Select.tsx` (panel opens below the trigger, full trigger
  width, white card + soft shadow, orange check on selected, warm hover,
  keyboard nav + outside-click close); replaces native selects in
  WorkspacePicker and the invite-role field; mirrored into
  `design-guidance/components/ui/` and DESIGN_PROMPT.md now forbids native
  `<select>`. Gates: tsc clean · lint clean · tests 63/63 · isolated build
  green. Commit ad5a857 (also carried a concurrent session's in-flight
  settings-section work — full tree green). Deployed to production
  (sap-code-agents-pnh4a8z3l) and smoke-tested: / 307→login, /login 200,
  /api/workspaces 401 unauthenticated.

- 2026-07-19 ~18:20 — **Change Orders 04/05/06 done** (grades & overview →
  process areas → pipeline stages; implemented in that order, all gates
  re-run green after each part).
  **CO-04:** migration 005 adds seeded `severity` reference data on
  incompatibility_rules (high = construct removed outright — MB*/XD*/FD32
  transactions, MB_CREATE_GOODS_MOVEMENT FM, VBOX, EIKP/EIPO; medium =
  replaced data model with compatibility views) + `object_risk_grades` SQL
  view (security_invoker; D/C/B/A/null from the latest finished run's
  persisted findings — failed runs never get finished_at, so grades only
  ever derive from successful runs). System Overview is the new /overview
  landing view (header stats, CVD-validated sequential-orange grade bar with
  click-to-filter, usage coverage w/ SIMULATED badge, category panel with
  the standing enhancements-risk note, findings-by-severity summary,
  process coverage, empty state w/ Run-report CTA). Object list/detail get
  grade badges + "Suggested remediation" (Tier-1 renders the rule's seeded
  `replacement`; Tier-2 marked "Requires expert review"); report metadata +
  MD/CSV exports gain the grade-distribution line; search_objects/
  read_object return migration_risk_grade. README documents the scale.
  **SQL-verified by hand:** example-manufacturer A:3 B:4 C:5 D:1 (D =
  ZGM_LEGACY_MB01_BATCH via the removed-MB01 rule; hold-out
  ZCL_GM_MATNR_COMPAT = B), open-source-abap A:627 B:1 (the CO note said
  "2 B" from the older 2-Tier-2 run; the current latest run has 1 Tier-2
  finding → ZCL_ABAPGIT_PERSISTENCE_DB — honestly derived), abap2xlsx
  Ungraded until a run exists. `npm run golden` extended with the
  grade-distribution assertion (D=1, C=5 exact from the pinned Tier-1 set;
  A+B=7 structural since the split depends on the LLM Tier-2 set; hold-out
  asserted B) — 11/11 green.
  **CO-05:** migration 006 seeds `table_process_map` (46 tables, 8 process
  areas, data-as-migration w/ RLS read policy) + `object_process_areas`
  view (distinct areas via table_accesses join; unmapped tables produce no
  tag). Chips on object list/detail (click-to-filter), /objects?area= deep
  link, overview Process-coverage panel, process-area column in report
  findings (page, MD, CSV), search_objects gains the process_area filter +
  tags in results. SQL-verified: goods-movement fixtures → Goods Movement /
  Inventory, pricing report → Pricing/Conditions + Sales, FI fixture →
  Finance, ZCL_GM_MOVEMENT_SERVICE carries both GM + Material Master;
  abapGit and abap2xlsx fully untagged (correct — no business tables) and
  render clean.
  **CO-06:** migrations 007/008 — ingestion_jobs gains the 'graph' status
  (emitted between parse and summarize; files_total now set pre-cap-check so
  cap/no-ABAP failures derive to the Parse stage), report_runs gains
  stage/objects_done/analyze_total/error/failed_stage. runReport emits
  queued→analyzing (live n/m every 5 objects)→validating→rendering→done and
  persists failed_stage+error on failure (finished_at stays null). New
  POST/GET /api/report/run: web trigger pre-creates the run row, executes
  the unchanged runReport via after() (maxDuration 300), 403 on example
  workspaces (read-only example policy), 409 + stall-recovery on concurrent
  runs. Shared PipelineStages component (horizontal wrap cards, connector
  line, pending/pulse/check/fail chips, error under the failing stage)
  replaces the ingest checklist (5 stages w/ counter details + ready stats
  row + Open chat / Run report CTAs) and powers the new report-pipeline
  card (1.5s polling as before; auto-reloads the report on done).
  **E2E evidence (scripted, real next dev + temp company, then cleaned
  up):** ajson ingest → statuses cloning→graph→summarizing→ready observed
  live, 24 files / 13 objects / 114 edges; non-ABAP repo (is-plain-obj) →
  failed "No ABAP sources found …" derived to Parse; report run POST 202 →
  analyzing progress 0→5→10→13/13 → done, SQL tier counts 0/0/0 (honest
  for a JSON lib), all 13 objects graded A by the view afterwards;
  example-workspace trigger → 403. Browser pass (temp login, dev server):
  overview sections + grade bar match SQL exactly, grade/process deep
  links filter the list, D-object detail shows badge + MIGO/BAPI
  remediation block, report shows grades line + process chips, live
  pipelines rendered mid-run on both screens (one visual bug found & fixed:
  Ready card showed running instead of done).
  **Final sweep:** `npm test` 63/63 · `npm run golden` 11/11 (twice: after
  Part 1+2 and on the final tree) · lint clean · isolated
  `NEXT_DIST_DIR=.next-build npm run build` green · `migrate --status`
  8 applied 0 pending (same Supabase DB serves prod — already migrated).
  **Deployed** (dpl_7QtoWxZu4ozmV3vjFNP6Ltb62M5X →
  https://sap-code-agents.vercel.app) and prod-smoke-tested:
  unauthenticated `/` 307→login, `/login` 200, new APIs
  (/api/overview, /api/report/run) 401; behind login (temp Bearer account,
  removed after) /api/overview returns grades A:3 B:4 C:5 D:1 + 5 process
  areas + severity rows (T1 high 2 / medium 7), /api/objects?grade=D →
  exactly ZGM_LEGACY_MB01_BATCH, /api/report/run GET → latest run stage
  'done' with SQL tier counts, POST on an example workspace → 403.

- 2026-07-19 ~18:10 — **CO-03 behind-login production verification complete**
  (the open item from ~17:10; done with the E2E fixture account, the user's
  own "Codeatlas HQ" invite left untouched). Browser (real Chrome on prod):
  login as codeatlas-e2e@example.com → /overview shows 3 workspaces (company's
  abap2xlsx + both examples badged, SIMULATED-usage label) · chat behind auth
  streams a real tool-grounded answer (3 tool calls, session persisted,
  auto-title, honest "I don't know" — no fabrication) · "My chats/All company
  chats" toggle · sidebar-footer avatar menu (name, company, admin-only
  Company settings) · Company settings: member list, invite created for
  colleague-e2e@example.com with copyable link + honest "no email could be
  sent" notice, pending list with revoke · Profile settings: display name
  editable + Saved., email/company read-only · logout → /login. API (prod,
  colleague journey): accept 200 → profile member of E2E Test Co · scope=mine
  0, scope=company shows admin's chat is_mine:false creator "E2E Runner" ·
  transcript readable 200, continue 403 ("colleagues' chats are read-only"),
  delete 403 (creator-only) · change-password ok, old password rejected, new
  works · reset-password neutral for unknown emails (existing hit Supabase's
  2/hr mailer rate limit — UI always shows the same neutral confirmation
  either way; SMTP documented in README). UI feedback applied: auth pages
  stripped to a plain centered card (no logo dot/product name — login is
  company-agnostic), commit 4f1b924, deployed from a clean worktree of HEAD
  (concurrent CO-06 session's in-flight edits excluded) and verified live.
  Empty-looking first paints on /overview and /company were cold-function
  latency (API responses verified correct in the same tab), not bugs.

- 2026-07-19 ~17:10 — **Change Order 01 Goal B E2E complete; all change
  orders (01/02/03) closed.** Picked up after the CO-03 session ended: the
  in-flight abap2xlsx re-ingestion job (1f471b72, started ~16:57 after the
  workspace was deleted and re-connected) finished unattended via its
  after()-requeue chain — status `ready`, 162 files → 142 objects, 142/142
  summaries, 640 edges (SQL-verified; matches the first run 3e355c9d).
  Negative gates both persisted the right failure and no workspace: cap repo
  codeatlas-cap-test → "Repository exceeds the ingestion cap: 3,001 ABAP
  files found, maximum is 3,000."; non-ABAP repo is-plain-obj → "No ABAP
  sources found: … 0 .abap file(s); at least 5 parseable ABAP files are
  required." Admin workspace-delete exercised on the ingested ajson workspace
  (removed cleanly, 13/13 job untouched in history). Production redeployed
  with CO-03 auth and smoke-tested unauthenticated: `/` → 307 `/login`,
  `/login` 200, `/api/workspaces` 401 {"error":"not authenticated"}.
  Deeper prod verification needs a real login — invitation for the operator
  account was sent (see CO-03 entry); sign-in is a user action.

- 2026-07-19 ~16:45 — **Change Order 03 done locally** (auth + company-level
  multi-tenancy; production deploy follows in the same session). Migration
  `004_change_order_03.sql`: `companies`/`profiles`/`invitations`, direct
  `company_id` on all 11 data tables (BEFORE INSERT triggers keep insert
  paths compatible; backfill to the operator company),
  `chat_sessions.created_by`, **RLS ON for all 17 tables** (example
  workspaces: readable by every authenticated user, writable by none;
  `schema_migrations` closed; profiles column-grant limits self-service to
  `display_name`). Supabase SSR auth: middleware session gate (public:
  login/forgot/reset/invite + `/auth/callback`; API 401s without cookie,
  Bearer tokens validated per-route), `requireUser()` +
  `resolveWorkspaceForCompany()` on every data route (defense in depth —
  never RLS alone). UI: (auth) route group (login with generic errors,
  forgot-password with neutral confirmation, reset-password, invite/[token]),
  profile settings (display name via API, email/company read-only,
  change-password with current-password re-auth), company settings (admins:
  members, invite with copyable link + best-effort Supabase invite email,
  revoke, remove-member keeping chats), sidebar-footer account menu, chat
  history per-user with read-only "All company chats" toggle (creator
  labels). Operator: `npm run create-company -- --name X --admin-email Y`.
  Supabase config via Management API (verified 200): `disable_signup: true`,
  prod site URL, redirect allowlist. **Gate evidence:** `npm test` 63/63 —
  incl. `tests/tenancy.test.ts` 9/9, which spawns a real `next dev`, hits the
  API as two companies' users (B: workspace list excludes A's private ws,
  objects/chat-sessions 404; unauthenticated 401) AND queries Postgres via
  anon key as both users (RLS: B sees zero A rows across
  workspaces/objects/chat_sessions/chat_messages; example ws readable but
  UPDATE affects 0 rows; invitation journey: accept → single-use token →
  correct company/role → still no cross-company reads). `npm run golden`
  10/10 (prior acceptance intact) · build green (isolated
  `NEXT_DIST_DIR=.next-build` to dodge concurrent dev-server .next
  corruption; also fixed duplicate-@abaplint/core-init via
  `serverExternalPackages`) · lint clean · `migrate --status` 4 applied 0
  pending.

- 2026-07-19 ~17:15 — **Change Order 01 DONE (Goals A + B, all done-when
  criteria verified, most on production)**. Supplement to the ~17:00 entry
  below — final Goal B evidence: (1) abap2xlsx ingested through the
  PRODUCTION UI (pasted URL on /workspaces → live progress screen: clone ✓ →
  162 files parsed ✓ → 142 objects / 640 edges ✓ → 142/142 summaries ✓ →
  ready; queue message "Queued — another ingestion is running" surfaced
  correctly while an earlier job drained); (2) chat on the ingested
  workspace streams tool-grounded answers in prod (ZCL_EXCEL_WRITER_2007
  question → 5 tool calls with durations → file-cited answer); report job on
  it: honest 0/0/0 (an Excel library touches no simplification tables);
  (3) negative tests: non-ABAP repo → failed "No ABAP sources found …",
  3,001-file cap-test repo → failed "Repository exceeds the ingestion cap:
  3,001 ABAP files found, maximum is 3,000", nothing persisted either time;
  (4) ajson ingest → ready in ~30 s on prod, then DELETED via the UI button
  (row gone, rows cascade-removed); (5) worker chunk chain survives stalls —
  a mid-run dev-server recompile killed the after() chain at 80/142 and the
  status-poll stall recovery + direct chunk drive completed it. Export
  verified on prod: metadata header table complete, Tier-3 shows a live A1
  downgrade ("claimed token(s) MATNR do not appear in the cited evidence"),
  retirement table rows carry "(simulated)", empty sections omitted,
  "Generated by Codeatlas". Gates re-run on the final tree: `npm test` 63/63
  · `npm run golden` 10/10 · lint clean (after ignoring `.next-build/`) ·
  isolated `npm run build` green · `migrate --status` 4/0. Production =
  https://sap-code-agents.vercel.app (deployed by the CO-03 session from the
  same tree).

- 2026-07-19 ~17:00 — **Change Order 01 Goal A done, Goal B implemented (E2E in progress)**
  (report quality systemic + in-app ingestion). Goal A — all systemic, none
  hand-edited: A1 stricter evidence prompt + mechanical claim-token check
  (`lib/report/claims.ts`, downgrades unsupported Tier-2 → Tier 3); A2
  `suppression_rules` table (regex + coded-category rows; seeded WERKS-length
  + non-MATNR-length classes), suppressed findings stored flagged, visible
  only via `/report?debug=1`; A3 dedupe merges same object+line+rule-family
  (MKPF+MSEG JOIN line → 1 finding, 2 tables); A4 shared data layer
  `lib/report/data.ts` for API + MD/CSV exports (metadata header: workspace,
  source, generated-at, run ID from new `report_runs`, objects analyzed,
  parse rate, usage status; explicit retirement wording both branches; empty
  sections omitted from exports; "(simulated)" markers), A5 product renamed
  **Codeatlas** via `lib/config.ts` (grep-verified zero brand strings left);
  A6 `source_status`/`verified_at` on rules — fresh web pass re-verified all
  12 note-topic associations (12/12, incl. official Simplification List PDF),
  note numbers render only for verified rules; A7 `npm run golden` runs the
  REAL report job on example-manufacturer: 10/10 green (exact 9-row Tier-1
  set incl. merged JOIN finding, hold-out ZCL_GM_MATNR_COMPAT at Tier 2 (4
  findings), zero suppressed displayed, no dupes, metadata complete, every
  Tier-2 passes the claim check). Reports regenerated on BOTH workspaces:
  example-manufacturer 9 T1 / 9 T2 / 0 T3 / 0 suppressed (spot-check 9/9);
  open-source-abap 0 T1 / 1 T2 (honest zero; LLM sweep 181/628). Unit tests
  54/54. Goal B — `lib/ingest/` shared pipeline (CLI seeder refactored onto
  it): isomorphic-git clone (works on serverless, 200 MB download cap +
  timeout), caps enforced pre-parse (3,000 ABAP files / 25 MB / ≥5 parseable
  else "no ABAP sources found"; failed job persists nothing), `ingestion_jobs`
  lease-based chunked worker (clone→parse→graph in one invocation, summaries
  in batches of 16, self-requeues via after(); polls double as stall
  recovery), one concurrent job (FIFO), summaries capped at 800 by inbound
  edges with lazy on-first-access generation (`ensureSummary` wired into
  /api/object; search name-match fallback already inherent), workspace
  suffixing on cross-company name collision, company-aware (integrates the
  concurrent CO-03 auth work: requireUser on trigger/status routes,
  service-role bearer for worker self-fetches through the session
  middleware), admin-only DELETE /api/workspaces, Workspaces page (example
  badge vs source-URL+date badge, stats rows, connect-a-repo input) +
  live progress screen /ingest/[id]. abap2xlsx E2E: 162 files → 142 objects
  → 640 edges, summary chunks advancing via self-requeue chain (E2E
  completion + cap/non-ABAP negative tests + deploy recorded below when
  done). Cap-test repo pushed: github.com/jonathanbernsteiner/codeatlas-cap-test
  (3,001 ABAP files).

- 2026-07-19 ~16:30 — **Change Order 02 done** (chat UX + persistent sessions).
  Migration 003 (chat_sessions/chat_messages, cascade deletes); /api/chat now
  session-aware (first message creates session; traced Haiku auto-title
  streamed as a follow-up event; >20-message history summarized into a traced
  context note on the session; assistant turns stored with inline tool-call
  offsets + durations + agent trace_id); /api/chat/sessions list/get/delete,
  workspace-scoped (wrong-workspace POST verified 404). UI: chat sidebar
  (workspace switcher w/ kind badge + SIMULATED label, New chat, per-workspace
  history w/ inline delete-confirm), centered 760px column, bottom composer,
  per-workspace example chips, tool calls as inline collapsible rows.
  Verified: curl round-trip (session→tools w/ durations→title event; reopen
  restored 4-message transcript; follow-up answered from prior context; delete
  cascaded 0 orphans), browser pass (chips submit, streaming + tool rows,
  history auto-title, workspace switch swaps chips/history) — one stale-fetch
  race found in that pass and fixed (commit d37606a). Tests 54/54, lint clean,
  build green. Note: CO02 code itself was committed by the follow-on session
  in c8c904d before Change Order 03 work started.

- 2026-07-19 ~03:00 — UI review + polish pass (user-requested, verified in the
  browser): top-bar search wired (workspace-scoped, ⌘K, keyboard nav, deep-link
  to /objects?focus=…), Settings page (name+company, local), avatar initial +
  click menu, markdown rendering for summaries/chat (react-markdown+gfm),
  markdown-stripped snippets, deep-link vs workspace-reset bug fixed, Next dev
  "N" badge disabled. Tests 37/37, lint clean, build green, redeployed to
  https://sap-code-agents.vercel.app and smoke-tested. Still blocked on API
  credits for the 4 items above (user will top up later; watcher armed).

- 2026-07-19 — Phase 6 step 1: **rules and validators are hereby FROZEN**
  (lib/rules/rules.json @ 12 rules, lib/validators/ as committed at this
  point). The hold-out fixture is authored only after this commit; no rule or
  validator change is permitted in response to it.

- 2026-07-19 — Phases 2+3 done. Schema (8 tables) + full seeder (traced Haiku
  pass, simulated-usage labeling, ZABAPGIT type/name collision handled) + 12
  fixture objects (goods-movement narrative, 2 dead, enhancement, RFC stub,
  2 custom TABL) + deterministic gen-usage + 12 web-verified rules. Validators:
  statement splitter (comment/literal-aware) + 3 detection engines; 37 tests
  green. Extractor improvement: NEW ...( ) instantiations recorded as class
  references (found via failing smoke test).

- 2026-07-19 — Phase 1 done. `lib/parser/extract.ts` (shared extraction: objects,
  function/perform/class/interface call refs, table accesses with evidence lines,
  dynamic-table flagging, Unknown-statement failure detection) +
  `scripts/parse-proof.ts`. Gate: 750/750 files (100%) in 1.7s, 588 objects.

- 2026-07-19 ~01:30 — Pre-flight complete (interactive session): Supabase REST + direct
  Postgres + CLI verified, `npm run migrate` runner built and tested, GitHub pushes
  verified, Vercel project linked with env vars set on all three environments,
  project permissions configured for unattended run. Ready for autopilot.
