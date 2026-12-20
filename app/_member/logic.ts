// Pure helpers and types for the member page. No React, no network.
// Copied from the approved mockup; the fines/members shapes match the public API projections.

export type FineStatus = "pending" | "upheld" | "dismissed" | "paid" | "labor" | "overturned" | "added_to_dues";
export interface Member { id: string; name: string; status: string; roll: number | null }
/** Exactly the /api/member-fines/[id] projection. amount and fining_officer can be null; description can be "". */
export interface Fine {
  id: string; member_id: string; fine_type: string; description: string; amount: number | null; status: FineStatus;
  term: string; date_issued: string; date_resolved: string | null; fining_officer: string | null; created_at: string;
}
export type NextSession = { date: string; time: string; place: string };
export type OfficerStats = { active: number; total: number };

export const CASH_TAG = "$AcaciaOSU";
const DAY = 86_400_000;

/** Status words for members. No symbols; "not owed" is said in words where it matters. */
export const STATUS_TEXT: Record<FineStatus, { label: string; owed: boolean; note?: string }> = {
  upheld: { label: "Owed", owed: true },
  pending: { label: "Pending JP", owed: false, note: "Not owed yet. Decided at the next JP." },
  paid: { label: "Paid", owed: false },
  dismissed: { label: "Dismissed", owed: false, note: "Not owed." },
  overturned: { label: "Overturned", owed: false, note: "Not owed." },
  labor: { label: "Labor", owed: false, note: "Worked off with labor." },
  added_to_dues: { label: "Added to dues", owed: false, note: "Billed with your dues." },
};

/** Social probation facts for the alert (from the chapter glossary and fine types; don't invent more). */
export const SOC_PRO = {
  effect: "You can’t go to chapter social events until it’s lifted.",
  lift: "It comes off automatically once the Treasurer marks your owed fines paid.",
  violationFine: "Going to a social event while on social probation is a $15 fine (§11-260).",
  bylaw: "§10-270",
} as const;

/** Social probation rule (§10-270): upheld total over $20, or an upheld fine older than 14 days. */
export function socProStatus(fines: Fine[], now = Date.now()): { kind: "none" } | { kind: "on"; reason: string } | { kind: "pay-by"; date: Date } {
  const upheld = fines.filter((f) => f.status === "upheld");
  if (upheld.length === 0) return { kind: "none" };
  const total = upheld.reduce((s, f) => s + (f.amount ?? 0), 0);
  if (total > 20) return { kind: "on", reason: `Your owed fines are $${total.toFixed(2)}, over the $20 limit.` };
  const oldest = Math.min(...upheld.map((f) => new Date(f.created_at).getTime()));
  const due = new Date(oldest + 14 * DAY);
  if (due.getTime() <= now) return { kind: "on", reason: "An owed fine is over 14 days old." };
  return { kind: "pay-by", date: due };
}

export function totals(fines: Fine[]) {
  const owed = fines.filter((f) => f.status === "upheld").reduce((s, f) => s + (f.amount ?? 0), 0);
  const pending = fines.filter((f) => f.status === "pending");
  const pendingTotal = pending.reduce((s, f) => s + (f.amount ?? 0), 0);
  const past = fines.filter((f) => f.status !== "pending" && f.status !== "upheld");
  return { owed, pending, pendingTotal, past, current: fines.filter((f) => f.status === "pending" || f.status === "upheld") };
}

export const money = (n: number): string => n.toFixed(2);
export const dollars = (n: number): string => `$${money(n)}`;

/** "19:00" -> "7:00 pm" */
export function formatTime(hhmm: string): string {
  const [h, m] = hhmm.split(":").map(Number);
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, "0")} ${h >= 12 ? "pm" : "am"}`;
}
const d12 = (s: string) => new Date(s + "T12:00:00");
/** "Sunday, Dec 14 at 7:45 pm (KP)" */
export function sessionWhen(s: NextSession): string {
  const day = d12(s.date).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" });
  return `${day}${s.time ? ` at ${formatTime(s.time)}` : ""}${s.place ? ` (${s.place})` : ""}`;
}

/** "House Clean (§11-140)" -> { name, bylaw } */
export function splitFineType(t: string): { name: string; bylaw: string } {
  const m = t.match(/^(.*?)\s*\((§[^)]+)\)\s*$/);
  return m ? { name: m[1], bylaw: m[2] } : { name: t, bylaw: "" };
}


// ───────────────────────── member search (typo tolerant) ─────────────────────────
const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
function editDistance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return row[b.length];
}
function nearPrefix(t: string, w: string): boolean {
  const max = t.length >= 8 ? 2 : 1;
  for (let len = t.length - 1; len <= t.length + 1; len++) {
    if (len > 0 && len <= w.length && editDistance(t, w.slice(0, len)) <= max) return true;
  }
  return false;
}
/** Exact, starts-with, word-starts/roll#, contains, then one typo. Ties A-Z. Max 8. */
export function rankMembers<T extends { name: string; roll: number | null }>(all: T[], raw: string): T[] {
  const q = norm(raw);
  if (!q) return [];
  const qWords = q.split(/\s+/);
  const scored: [number, T][] = [];
  for (const m of all) {
    const name = norm(m.name);
    const words = name.split(/\s+/);
    let score = -1;
    if (name === q) score = 0;
    else if (name.startsWith(q)) score = 1;
    else if (words.some((w) => w.startsWith(q)) || (m.roll != null && String(m.roll).startsWith(q))) score = 2;
    else if (name.includes(q)) score = 3;
    else if (q.length >= 4 && qWords.every((t) => words.some((w) => nearPrefix(t, w)))) score = 4;
    if (score >= 0) scored.push([score, m]);
  }
  return scored.sort((a, b) => a[0] - b[0] || a[1].name.localeCompare(b[1].name)).slice(0, 8).map(([, m]) => m);
}

// ───────────────────────── pay links + ics ─────────────────────────
// Only ever link to an https venmo.com URL; anything else in settings falls back to the default,
// so a bad or malicious settings value can't become a link on the page.
const DEFAULT_VENMO_URL = "https://venmo.com/Dillon-Berge";
function safeVenmoUrl(base: string): URL {
  try {
    const u = new URL(base);
    if (u.protocol === "https:" && /(^|\.)venmo\.com$/.test(u.hostname)) return u;
  } catch {}
  return new URL(DEFAULT_VENMO_URL);
}
export function venmoPayUrl(base: string, amount: number): string {
  const u = safeVenmoUrl(base);
  u.searchParams.set("txn", "pay");
  u.searchParams.set("amount", amount.toFixed(2));
  u.searchParams.set("note", "JP fines");
  return u.toString();
}
export const cashPayUrl = (amount: number) => `https://cash.app/${CASH_TAG}/${amount.toFixed(2)}`;
export function payLinks(venmoBase: string, owed: number) {
  return { venmo: owed > 0 ? venmoPayUrl(venmoBase, owed) : safeVenmoUrl(venmoBase).toString(), cash: owed > 0 ? cashPayUrl(owed) : `https://cash.app/${CASH_TAG}` };
}

/** One-event .ics text (floating local time, 1h long, 2h-before alarm). Download it with a Blob and <a download={icsFileName(s)}>. */
export function buildIcs(s: NextSession, now = new Date()): string {
  const ymd = s.date.replace(/-/g, "");
  // RFC 5545 text escaping; newlines too, so a location can't inject extra calendar lines.
  const esc = (t: string) => t.replace(/[\\,;]/g, (c) => `\\${c}`).replace(/\r?\n/g, "\\n");
  const pad = (n: number) => String(n).padStart(2, "0");
  let start: string, end: string;
  if (s.time) {
    const [h, m] = s.time.split(":").map(Number);
    start = `DTSTART:${ymd}T${pad(h)}${pad(m)}00`;
    end = `DTEND:${ymd}T${pad((h + 1) % 24)}${pad(m)}00`;
  } else {
    const next = d12(s.date);
    next.setDate(next.getDate() + 1);
    start = `DTSTART;VALUE=DATE:${ymd}`;
    end = `DTEND;VALUE=DATE:${next.toLocaleDateString("en-CA").replace(/-/g, "")}`;
  }
  return [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Acacia JP//EN", "BEGIN:VEVENT",
    `UID:jp-${ymd}@acacia-jp`, `DTSTAMP:${now.toISOString().replace(/[-:]/g, "").slice(0, 15)}Z`, start, end, "SUMMARY:JP (Acacia)",
    ...(s.place ? [`LOCATION:${esc(s.place)}`] : []),
    "DESCRIPTION:Come speak to any pending fines. If you miss your turn\\, the JP Chair can uphold them later.",
    "BEGIN:VALARM", "TRIGGER:-PT2H", "ACTION:DISPLAY", "DESCRIPTION:JP in 2 hours", "END:VALARM", "END:VEVENT", "END:VCALENDAR",
  ].join("\r\n");
}
export const icsFileName = (s: NextSession) => `jp-${s.date}.ics`;
