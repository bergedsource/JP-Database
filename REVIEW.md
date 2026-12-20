# REVIEW.md: how to review a change to this repo

Read CLAUDE.md, DESIGN.md and the change's acceptance file in `tests/acceptance/` first.

## What counts as a failure here
- **Data leaks:** any public response or page that exposes `notes`, `review_deadline`, admin-only columns, emails,
  or members who aren't active/pledge. Any public route not reading a `public_*` view.
- **Auth:** an admin route without `requireOwner()`/`requireAuth()` first; a service-role client reachable from the browser.
- **Wrong money:** totals that count pending fines as owed, mis-rounded amounts, pay links with the wrong amount.
- **Stale or missing data:** a fines write that doesn't call `finesChanged`/`allFinesChanged`; caching that shows one
  brother another brother's data.
- **Disk IO:** new polling, unbounded or unindexed reads per request, or uncached public queries (the database froze twice).
- **Crashes:** a non-OK response treated as data (429/500 bodies are `{error}`), a page that can go blank.
- **Breaking /admin** or the shared theme.
- **DESIGN.md violations** a regex can't catch (more than one `text-amount`, orange beyond the main action and money owed,
  red outside social probation, colour-only status, tap targets under 44px, motion not tied to a change).

## How to report
- Every finding needs file:line evidence and a concrete failure scenario. No evidence, no finding.
- Separate confirmed findings from suspicions.
- At most five style nits in total.
