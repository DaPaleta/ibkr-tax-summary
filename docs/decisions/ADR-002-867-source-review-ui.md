# ADR-002: Editable per-broker 867 source review in the panel

**Date:** 2026-06-13
**Status:** accepted

## Context

The panel showed only the *computed* §92 waterfall proposal and the destination fill-targets for an
867 — never the raw extracted fields. Users could not verify the extraction against their PDF, and
867 extraction is known to misread (image-only/merged PDFs, missing sub-pages, multi-broker files —
see `lib/867/extract.js` warnings and the `867-ibi-pdf-image-only` memory). This re-created, for
867, the bug we had just fixed for T106: a wrong number with no way to correct it.

The T106 fix shows *all* mapped fields so blanks can be filled. T106 is 1:1 (source field =
destination). 867 is two-layer (raw fields → §92 waterfall → destinations) and has far more possible
input cells (rows × many rate buckets), so showing every cell would be noise.

## Decision

Add a per-broker, **editable** source-review surface that mirrors the 867 form anatomy
(867 א+ב capital gains; 867 ג dividend/interest), with three rules distinct from T106:

1. **Show only populated lines by default**; offer every other possible line through an on-demand
   "+ add field" picker per block. A line is shown when its value ≠ 0 or the user revealed it
   (`f.revealed: string[]` on the file).
2. **Edits write straight into the file's own `f867`, in place.** `buildPlan` already aggregates over
   `f.f867`, so corrections re-feed `aggregate867` → `computeWaterfall` with no override map, no
   stable per-file id, and no persistence migration — `f867` already persists in `state.files`.
3. **`dest` annotations are descriptive only.** Where a rate has no wired field (e.g. gain @35%,
   dividend @4%), the note degrades honestly rather than inventing a `txtRhC`/`txt` id. The
   destination fill-targets table (waterfall + `mapping.js`) remains the source of truth for what is
   actually auto-filled.

Source catalog + get/set accessors live in pure `lib/867/source-lines.js` (tested in
`test/867-source-lines.test.mjs`), matching the repo's "logic in lib/, UI in panel" split. Source
inputs fire on **`change` (blur/Enter)**, not `input`, so the recompute+re-render does not yank the
cursor. A source edit clears securities *destination* overrides (reusing the carry-forward cleanup)
so a stale manual edit can't freeze a moved proposal. The read-only computed summary is retained.

## Alternatives Considered

- **Read-only source view.** Rejected: ships the wrong thing — users could see a misread but not fix
  it, exactly the T106 bug we just fixed.
- **`source867` override map keyed by file id + path.** Rejected: `state.files` is index-addressed
  and removal splices by index, so an index-keyed map mis-applies after a removal; a UUID key drags
  in `crypto.randomUUID` (secure-context only; panel mounts on `<all_urls>`) and a storage
  migration. In-place `f867` mutation sidesteps all of it.
- **Aggregate (all-brokers) editable view.** Rejected per user: per-broker is needed to verify each
  PDF and see which broker a misread came from.

## Consequences

- Users can review and correct each broker's extraction; the waterfall and destinations recompute
  live. The "where it goes" mapping is visible per line and, for auto-fill, split by portal tab in
  the destination table.
- No revert-to-extracted diff (YAGNI): an edit overwrites the extracted value. Removing a *revealed*
  line clears it to 0; a genuinely-extracted non-zero line cannot be hidden (it is real data).
- `dest` strings are a review aid, not a fill guarantee — kept deliberately decoupled from the
  filler to avoid implying coverage the waterfall/`mapping.js` doesn't provide.
