# Design & Motion Job Ledger (`design/MOTION_JOBS.md`)

Per **DS-01 ("Every element has a job")**, every colour role and motion pattern has a single documented job.

## Colour Jobs (DS-02)
- **`--soil-0 / --soil-1 / --soil-2`:** Separate canvas, working panel, and raised drawer planes without drop shadows or borders everywhere.
- **`--bone / --dust / --silt`:** Three-step typographic hierarchy readable at 4.5:1+ contrast on every soil surface.
- **`--verdigris` (`#6FB8A4`):** Marks current verified static code structure (`direct_static` edges, solid line + filled arrow, active verified state).
- **`--ochre` (`#D49A3A`):** Marks the time axis, commit strata ticks, historical renames, and churn.
- **`--madder` (`#E5484D`):** Marks unresolved dynamic code (`unresolved` edges, dotted line + hollow `?`), failed jobs, and destructive actions.
- **`--paper-0` (`#EFE8D8`):** Used once on the marketing page (Section M5) to distinguish the cited Q&A field note as an evidence document of record, and defines the future light theme.

## Motion Jobs (§13)
- **M-01 Cursor with context:** Tells the pointer user what a click or drag will do on marketing actions and graph/timeline canvases before committing; never obscures text inputs, source code, or file trees; hidden on coarse pointers.
- **M-02 Magnetic buttons:** Gives tactile response on at most three primary CTAs (`Index a repo`, hero `Index repository`, bottom `Index repository`), displacing only the label layer within 8 px while keeping the hit area fixed.
- **M-03 Controlled parallax:** Expresses archaeological depth between two real commit-density strata bands in marketing M1 and M3 (<= 6% speed differential, `transform` only, static under reduced motion).
- **M-04 Staggered scroll:** Paces the arrival of lines inside M2/M4/M7 blocks (40–60 ms stagger, max 8 items, once only, visible at rest without JS).
- **M-05 Descent transition:** Marks the single threshold crossing from marketing persuasion to the working repository app (560 ms soil-to-ochre clip-path wipe, reversible on back navigation).
- **M-06 Submit -> indexing morph:** Shows that the typed repository URL became the active repository header via shared view-transition name `repo-identity`.
- **M-07 Indexing -> overview handoff:** Collapses the finished stage list into the compact status strip once indexing reaches `ready` or `partial`.
- **M-08 Tab -> tab indicator:** Preserves spatial orientation across Overview, Explore, Graph, History, Ask, Impact, Signals via a 240 ms shared underline and 160 ms cross-fade.
- **M-09 File -> file line highlight:** Confirms the exact jumped-to target line in Explorer with a 1.2 s highlight settle and zero page transition delay.
- **M-10 Node click spring:** Keeps spatial context when re-centring the dependency graph by smoothly panning to the focused node (stiffness 220, damping 26).
- **M-11 Drawers (commit / citation):** Reveals full commit or source evidence in 240 ms without losing the underlying screen; moves focus inside and returns focus on `Esc`.
- **M-12 Citation hover preview:** Lets the reader verify a citation snippet after 120 ms without leaving the answer column.
- **M-13 Honest loading skeleton:** Indicates pending fetch via static soil placeholders with a single 400 ms fade and explicit stage words instead of fake progress spinners.
- **M-14 Reduced motion fallback:** Collapses every transition above to <= 100 ms cross-fade or instant swap and disables parallax, magnetic pull, and cursor lag.
