@AGENTS.md

# Acacia JP Fine Tracker

## Stack
Next.js (App Router) + TypeScript + Tailwind + Supabase + Vercel

## Check your work
- `bash scripts/check.sh` runs typecheck + lint (`--full` adds `next build`). A Stop hook runs it when you finish and CI runs it
  on every PR. If it fails three times in a row, stop and report instead of retrying. Details: `docs/coding-process.md`.
- UI: follow `DESIGN.md` and run `node scripts/design-lint.mjs <folder>` on what you touched, because it enforces the rules prose can't.
- `tests/acceptance/` says what "done" means for a feature. Never edit it to make a change pass; ask the owner.
- Reviews follow `REVIEW.md`.

## Member page (`app/page.tsx` + `app/_member/`)
- Theme lives on `<html data-theme>` (set before paint in `app/layout.tsx`), shared with /admin's `app/ThemeToggle.tsx`.
- Public fetches must check `res.ok` and the JSON shape: a 429 or 500 body is `{error}`, not an array.
- `/api/officer-stats/[id]` is cached 5 minutes (other brothers' fines change an officer's counts, so per-brother tags can't clear it).

## Architecture
- **Public page** (`app/page.tsx` + `app/_member/`): member name search + fine lookup, no auth required
- **Admin dashboard** (`app/admin/`): tabbed interface, requires Supabase session
- **API routes** (`app/api/`): all state mutations go through server-side route handlers
- **Middleware** (`proxy.ts`): blocks unauthenticated access to `/admin/*` and `/api/admin/*` at the edge

## Auth Model
Three layers — all three must hold:
1. **Middleware** (`proxy.ts`): rejects unauthenticated requests before routes execute
2. **Route-level guard**: every write route calls `requireOwner()` or `requireAuth()` as its first line
3. **Service client**: all DB writes use `createServiceClient()` (service role, bypasses RLS)

### Roles
- `admin` — read-only plus editing amounts on fines they created
- `owner` — full write access (create/delete fines, members, sessions, users)
- `root` — creator account; logs to `system_events` instead of `audit_logs`; cannot transfer ownership

### Supabase clients
- `lib/supabase/client.ts` — browser client (anon key, use in client components)
- `lib/supabase/server.ts` — SSR client (anon key + cookies, use in server components/pages)
- `lib/supabase/service.ts` — service role client; **server-only, never expose to browser**

## Key Invariants
- **Never** use `createServiceClient()` in a public/unauthenticated route
- All state-changing admin routes must call `requireOwner()` as the **first line**
- The `notes` field must **never** appear in `/api/member-fines/` responses
- Rate-limit all public endpoints with `publicLimiter`; destructive admin endpoints with `adminLimiter`
- All write operations must insert an audit log entry (`audit_logs` or `system_events` for root)

## Cron (`app/api/cron/route.ts`)
Authenticated via `CRON_SECRET` bearer token (set in Vercel Cron config).

Scheduled jobs:
- **Jan 3**: warning email to owners — fines will be deleted tomorrow
- **Jan 4**: annual deletion of all fines, JP sessions, auto soc-pro entries
  - Aborts if fine count is 0 (safety guard against double-fire or misconfiguration)
- **Term rollover dates** (Jan 5, Apr 1, Jul 1, Sep 1): reminder emails
- **Daily**: no fine is ever auto-upheld (missed-session fines are flagged overdue 15 days after the session for an owner). Auto social probation (§10-270) for any brother whose upheld fines total > $20 or include one older than 2 weeks; lifted automatically once resolved.

## Rate Limiting (`lib/rate-limit.ts`)
- `publicLimiter` — 30 req/min per IP, applied to all public endpoints
- `exportLimiter` — 20 req/min per IP, applied to bulk export
- `adminLimiter` — 60 req/min per IP, applied to destructive admin endpoints
- IP extracted from `x-real-ip` (Vercel edge — cannot be client-spoofed in production)

## Known Issues / Tech Debt
- `fines/[id]/amount` route uses manual role check instead of `requireOwner()` — intentional
  (allows admins to edit amounts on fines they created) but inconsistent with other routes.

## Disk IO (Supabase Nano)
The free Nano compute has a tiny disk IO budget; running out freezes the DB (2026-11-16, 2026-11-30).
- `getCurrentRole()` is memoized per request, so guards + role checks cost one lookup.
- Homepage ISR is 300 s; public API caches 5 min. Posting/clearing the next JP calls `revalidatePath("/")`.
- `/api/member-fines/[id]` is cached per brother for up to an hour (`lib/fines-cache.ts`, tag `member-fines:<id>`). **Every route that writes `fines` must call `finesChanged([memberId])`** after success (or `allFinesChanged()` for table-wide writes), or brothers see stale fines for up to an hour. Never use one shared tag per write: it would wipe everyone's cache on every JP-night decision.
- Don't add polling, per-tap full dashboard reloads, or unindexed/unbounded reads. RLS policies wrap functions in `(select ...)`.
