"use client";

import { useState, useRef, useEffect, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { Figtree } from "next/font/google";
import type { Fine, Member } from "@/lib/types";
import type { JpInfo } from "@/lib/jp-info";
import type { PublicMember, PublicSettings } from "@/lib/public-data";
import { CommonFinesCard, NextJpCard, sessionWhen } from "./JpInfoCard";
import ThemeToggle from "./ThemeToggle";
import { haptic } from "@/lib/haptics";

// Self-hosted by next/font so the CSP's font-src 'self' allows it.
const sans = Figtree({ subsets: ["latin"], weight: ["400", "500", "600", "700", "800"], variable: "--font-sans" });

// Status chips: word + icon + line style (WCAG 1.4.1: colour is never the only cue).
// Only "Upheld" (money owed now) is orange; Paid is solid black; not-owed is dashed.
const ICON = {
  alert: <><circle cx="12" cy="12" r="9" /><line x1="12" y1="7.5" x2="12" y2="13" /><line x1="12" y1="16.5" x2="12" y2="16.6" /></>,
  clock: <><circle cx="12" cy="12" r="9" /><polyline points="12 7 12 12 15.5 14" /></>,
  check: <polyline points="5 12.5 10 17.5 19 7" />,
  x: <><line x1="7" y1="7" x2="17" y2="17" /><line x1="17" y1="7" x2="7" y2="17" /></>,
  tool: <path d="M14.5 6.5a4 4 0 0 0 5 5L13 18a2.1 2.1 0 0 1-3-3l6.5-6.5a4 4 0 0 0-2-2z" />,
  plus: <><line x1="12" y1="6" x2="12" y2="18" /><line x1="6" y1="12" x2="18" y2="12" /></>,
};
const STATUS_CHIP: Record<string, { label: string; cls: string; icon: keyof typeof ICON }> = {
  upheld:        { label: "Upheld · owe", cls: "chip-upheld", icon: "alert" },
  pending:       { label: "Pending", cls: "", icon: "clock" },
  paid:          { label: "Paid", cls: "chip-paid", icon: "check" },
  dismissed:     { label: "Dismissed · not owed", cls: "chip-void", icon: "x" },
  overturned:    { label: "Overturned · not owed", cls: "chip-void", icon: "x" },
  labor:         { label: "Labor", cls: "", icon: "tool" },
  added_to_dues: { label: "Added to dues", cls: "", icon: "plus" },
};

// ── Name search: local, typo-tolerant, no database reads per keystroke ──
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
// A typed word is "near" a name word if it is within one typo (two for 8+ letters) of
// the word's start, allowing a dropped or extra letter ("rivra" ~ "rivera").
function nearPrefix(t: string, w: string): boolean {
  const max = t.length >= 8 ? 2 : 1;
  for (let len = t.length - 1; len <= t.length + 1; len++) {
    if (len > 0 && len <= w.length && editDistance(t, w.slice(0, len)) <= max) return true;
  }
  return false;
}
// Exact, then name starts with it, then any word starts with it (or the roll #),
// then contains it, then one typo (two for long words). Ties A–Z. Never by fines.
function rankMembers(all: Member[], raw: string): Member[] {
  const q = norm(raw);
  if (!q) return [];
  const qWords = q.split(/\s+/);
  const scored: [number, Member][] = [];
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

// ── Pay links with the amount already filled in (typing it is where people slip) ──
function venmoPayUrl(base: string, amount: number): string {
  try {
    const u = new URL(base);
    if (u.protocol !== "https:" || !/(^|\.)venmo\.com$/.test(u.hostname)) return base;
    u.searchParams.set("txn", "pay");
    u.searchParams.set("amount", amount.toFixed(2));
    u.searchParams.set("note", "JP fines");
    return u.toString();
  } catch {
    return base;
  }
}
const CASH_TAG = "$AcaciaOSU";
const cashPayUrl = (amount: number) => `https://cash.app/${CASH_TAG}/${amount.toFixed(2)}`;

// Social probation (§10-270): upheld fines over $20, or an upheld fine older than 14
// days from when it was issued. One plain sentence with a real date, or null.
function socProLine(fines: Fine[]): string | null {
  const upheld = fines.filter((f) => f.status === "upheld");
  if (upheld.length === 0) return null;
  const total = upheld.reduce((s, f) => s + (f.amount ?? 0), 0);
  if (total > 20) return "Upheld fines over $20 mean social probation until they’re paid.";
  const oldest = Math.min(...upheld.map((f) => new Date(f.created_at).getTime()));
  const due = new Date(oldest + 14 * 86400000);
  if (due.getTime() <= Date.now()) return "An upheld fine is over 14 days old, which means social probation until it’s paid.";
  return `Pay by ${due.toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" })} to stay off social probation.`;
}

// The brother this phone looked up last, kept in localStorage only. Read as an
// external store (no setState in an effect, no hydration mismatch).
const ME_KEY = "jp-me";
const meListeners = new Set<() => void>();
function subscribeMe(cb: () => void) {
  meListeners.add(cb);
  window.addEventListener("storage", cb);
  return () => { meListeners.delete(cb); window.removeEventListener("storage", cb); };
}
function readMe(): string {
  try { return localStorage.getItem(ME_KEY) ?? ""; } catch { return ""; }
}
function writeMe(v: { id: string; name: string } | null) {
  try { if (v) localStorage.setItem(ME_KEY, JSON.stringify(v)); else localStorage.removeItem(ME_KEY); } catch {}
  meListeners.forEach((f) => f());
}
function parseMe(raw: string): { id: string; name: string } | null {
  try {
    const v = JSON.parse(raw);
    return v && typeof v.id === "string" && typeof v.name === "string" ? v : null;
  } catch { return null; }
}

const BYLAWS_URL = "https://docs.google.com/document/d/13aVuc4zSPj-XxPeFLaBUZ_Cns-eJGTo8/edit";

// The homepage. app/page.tsx renders it on the server with the public data already
// loaded, so the cards paint filled in; it then refreshes the JP info in the browser.
export default function HomeClient({
  initialInfo,
  initialSettings,
  initialMembers,
}: {
  initialInfo: JpInfo | null;
  initialSettings: PublicSettings | null;
  initialMembers: PublicMember[] | null;
}) {
  const [query, setQuery] = useState("");
  const [allMembers, setAllMembers] = useState<Member[]>((initialMembers ?? []) as Member[]);
  const [suggestions, setSuggestions] = useState<Member[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [selected, setSelected] = useState<Member | null>(null);
  const [fines, setFines] = useState<Fine[]>([]);
  const [loading, setLoading] = useState(false);
  const [showPast, setShowPast] = useState(false);
  const [venmo, setVenmo] = useState({
    handle: initialSettings?.venmo_handle ?? "@Dillon-Berge",
    url: initialSettings?.venmo_url ?? "https://venmo.com/Dillon-Berge",
  });
  const [jpInfo, setJpInfo] = useState<JpInfo | null>(initialInfo);
  // "Continue as …": the brother this phone looked up last (kept on the phone only).
  const me = parseMe(useSyncExternalStore(subscribeMe, readMe, () => ""));
  const [copied, setCopied] = useState(false);
  // Fines requested on the first touch of a name, before the tap even finishes.
  const prefetch = useRef<{ id: string; req: Promise<Fine[]> } | null>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const recordRef = useRef<HTMLElement>(null);

  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setShowSuggestions(false);
      }
    }
    document.addEventListener("mousedown", handleClick);
    // Only fetched here if the server couldn't include them.
    if (!initialMembers) {
      fetch("/api/members")
        .then((r) => r.json())
        .then((d: Member[]) => setAllMembers(d ?? []))
        .catch(() => {});
    }
    if (!initialSettings) {
      fetch("/api/settings")
        .then((r) => r.json())
        .then((d) => {
          setVenmo({ handle: d.venmo_handle ?? "@Dillon-Berge", url: d.venmo_url ?? "https://venmo.com/Dillon-Berge" });
        })
        .catch(() => {});
    }
    // Only when the server render couldn't load it: /api/jp-info reads the whole
    // fines table, and the page is rebuilt (and revalidated on JP posts) anyway.
    if (!initialInfo) {
      fetch("/api/jp-info")
        .then((r) => (r.ok ? r.json() : null))
        .then((d: JpInfo | null) => setJpInfo(d))
        .catch(() => {});
    }
    return () => { document.removeEventListener("mousedown", handleClick); };
  }, [initialMembers, initialSettings, initialInfo]);

  function finesFor(id: string): Promise<Fine[]> {
    if (prefetch.current?.id === id) return prefetch.current.req;
    const req = fetch(`/api/member-fines/${id}`).then((r) => r.json()).then((d) => d ?? []).catch(() => []);
    prefetch.current = { id, req };
    return req;
  }

  function handleInputChange(e: React.ChangeEvent<HTMLInputElement>) {
    const value = e.target.value;
    setQuery(value);
    setSelected(null);
    setFines([]);
    if (!value.trim()) {
      setSuggestions([]);
      setShowSuggestions(false);
      return;
    }
    const matches = rankMembers(allMembers, value);
    setSuggestions(matches);
    // Open even with no matches, so "No member matches…" can say who to contact.
    setShowSuggestions(true);
  }

  async function selectMember(member: Member, from?: HTMLElement) {
    haptic();
    // The tapped name morphs into the record's heading (view transition).
    const nameEl = from?.querySelector<HTMLElement>(".suggestion-name");
    if (nameEl) nameEl.style.viewTransitionName = "member-name";
    writeMe({ id: member.id, name: member.name });
    withTransition(() => {
      setQuery(member.name);
      setShowSuggestions(false);
      setSuggestions([]);
      setSelected(member);
      setShowPast(false);
      setLoading(true);
    });
    requestAnimationFrame(() => recordRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
    const data = await finesFor(member.id);
    prefetch.current = null;
    withTransition(() => {
      setFines(data);
      setLoading(false);
    });
  }

  function clearSelection() {
    withTransition(() => {
      setSelected(null);
      setFines([]);
      setQuery("");
      setSuggestions([]);
    });
  }

  const currentFines = fines.filter((f) => ["pending", "upheld"].includes(f.status));
  const pastFines = fines.filter((f) => ["dismissed", "overturned", "paid", "labor", "added_to_dues"].includes(f.status));
  const totalOwed = currentFines
    .filter((f) => f.status === "upheld" && f.amount)
    .reduce((sum, f) => sum + (f.amount ?? 0), 0);
  const pendingFines = currentFines.filter((f) => f.status === "pending");
  const pendingTotal = pendingFines.reduce((sum, f) => sum + (f.amount ?? 0), 0);
  const next = jpInfo?.nextSession ?? null;
  const jpDay = next
    ? new Date(next.date + "T12:00:00").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })
    : "";
  const first = selected?.name.split(/\s+/)[0] ?? "";

  // One plain sentence that answers "where do I stand?" before any detail: the
  // brother's first name, what he owes, and the real date, time and place of JP.
  const one = pendingFines.length === 1;
  const summary = !selected || loading ? "" : [
    totalOwed > 0 ? `${first}, you owe $${money(totalOwed)} now.` : `${first}, you don’t owe anything right now.`,
    pendingFines.length > 0
      ? `${one ? "One fine" : `${pendingFines.length} fines`}${pendingTotal > 0 ? ` ($${money(pendingTotal)})` : ""} ${one ? "goes" : "go"} to JP${next ? ` on ${sessionWhen(next)}` : " at the next session"}. Come speak to ${one ? "it" : "them"}; if you miss your turn, the JP Chair can uphold ${one ? "it" : "them"} 15 days later.`
      : "",
  ].filter(Boolean).join(" ");
  const socPro = !selected || loading ? null : socProLine(fines);
  const venmoHref = totalOwed > 0 ? venmoPayUrl(venmo.url, totalOwed) : venmo.url;
  const cashHref = totalOwed > 0 ? cashPayUrl(totalOwed) : `https://cash.app/${CASH_TAG}`;

  return (
    <>
      <style>{`
        :root {
          --orange: #D73F09;
          --black: #000000;
          --white: #FFFFFF;
          --moondust: #C6DAE7;
          --ease: cubic-bezier(0.2, 0, 0, 1);
        }
        /* Dark mode: black and white swap; orange and the secondaries stay. */
        :root[data-theme="dark"] { --black: #FFFFFF; --white: #000000; color-scheme: dark; }
        /* Moondust fills keep black text in dark mode; the footer stays black. */
        :root[data-theme="dark"] :is(.card-note, .pay-cashapp, .suggestion-item:hover, .suggestion-item:focus-visible, .suggestion-item:active) { color: #000000; }
        /* Cash App button goes Cash App green in dark mode (user request), logo ringed so it stays visible. */
        :root[data-theme="dark"] .pay-cashapp { background: #00D632; color: #000000; }
        :root[data-theme="dark"] .pay-cashapp img { border-radius: 9px; box-shadow: 0 0 0 2px #000000; }
        :root[data-theme="dark"] .footer { background: #000000; color: #FFFFFF; border-top: 1px solid var(--moondust); }
        :root[data-theme="dark"] .footer a { color: #FFFFFF; }
        .theme-toggle { display: inline-flex; align-items: center; justify-content: center; width: 44px; height: 44px; border-radius: 999px; border: 1px solid var(--moondust); background: var(--white); color: var(--black); cursor: pointer; flex-shrink: 0; }
        .theme-toggle:hover { border-color: var(--orange); color: var(--orange); }
        .theme-toggle:focus-visible { outline: 3px solid var(--orange); outline-offset: 2px; }
        * { box-sizing: border-box; margin: 0; padding: 0; }
        html { scroll-behavior: smooth; }
        body { background: var(--white); color: var(--black); font-family: var(--font-sans), system-ui, sans-serif; min-height: 100vh; }
        a { color: var(--black); }
        a:hover { color: var(--orange); }
        .num { font-variant-numeric: tabular-nums; }

        .page-wrap { min-height: 100vh; overflow-x: clip; background: var(--white); font-family: var(--font-sans), system-ui, sans-serif; }
        .stripe { height: 6px; background: var(--orange); }
        .container { max-width: 1120px; margin: 0 auto; padding: 0 24px; }

        /* Nav */
        .nav-inner { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; padding-top: 16px; padding-bottom: 16px; }
        .brand { display: flex; align-items: center; gap: 10px; margin-right: auto; text-decoration: none; }
        .brand-name { font-size: 19px; font-weight: 700; }
        .nav-link { display: inline-flex; align-items: center; min-height: 44px; padding: 0 14px; border-radius: 999px; font-weight: 600; text-decoration: none; }
        .nav-login { display: inline-flex; align-items: center; min-height: 44px; padding: 0 18px; border-radius: 999px; background: var(--black); color: var(--white); font-weight: 600; text-decoration: none; }
        .nav-login:hover { background: var(--orange); color: var(--white); }

        /* Hero + search */
        .hero { display: flex; flex-direction: column; align-items: center; text-align: center; gap: 16px; padding-top: 24px; padding-bottom: 28px; }
        .hero-title { font-size: clamp(40px, 7vw, 60px); font-weight: 800; line-height: 1.02; letter-spacing: -0.035em; }
        .hero-sub { max-width: 560px; font-size: 19px; line-height: 1.5; }
        .search-wrap { position: relative; width: 100%; max-width: 600px; z-index: 5; }
        .search-pill { display: flex; align-items: center; gap: 12px; padding: 8px 8px 8px 24px; background: var(--white); border: 2px solid var(--black); border-radius: 999px; }
        .search-pill:focus-within { border-color: var(--orange); }
        .search-pill input { flex: 1; min-width: 0; border: none; outline: none; background: transparent; font: inherit; font-size: 18px; color: var(--black); }
        .search-pill input::placeholder { color: var(--black); opacity: 0.55; }
        .search-go { flex: none; width: 48px; height: 48px; border-radius: 50%; background: var(--orange); display: flex; align-items: center; justify-content: center; }
        .visually-hidden { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
        .suggestions { position: absolute; top: calc(100% + 8px); left: 0; right: 0; list-style: none; background: var(--white); border: 2px solid var(--black); border-radius: 22px; overflow: hidden; text-align: left; }
        .suggestion-item { width: 100%; min-height: 48px; padding: 12px 22px; background: var(--white); border: none; border-bottom: 1px solid var(--moondust); display: flex; justify-content: space-between; align-items: center; gap: 12px; font: inherit; color: var(--black); cursor: pointer; }
        .suggestions li:last-child .suggestion-item { border-bottom: none; }
        .suggestion-item:hover, .suggestion-item:focus-visible { background: var(--moondust); outline: none; }
        .suggestion-name { font-size: 16px; font-weight: 600; }
        .suggestion-status { font-size: 14px; text-transform: capitalize; }

        /* Cards */
        .row { display: flex; flex-wrap: wrap; gap: 20px; }
        .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 20px; }
        .stack { display: flex; flex-direction: column; gap: 20px; padding-bottom: 48px; scroll-margin-top: 16px; }
        .card { position: relative; display: flex; flex-direction: column; gap: 14px; padding: 24px; background: var(--white); border: 1px solid var(--moondust); border-radius: 22px; min-width: 0; }
        .card-record { flex: 2 1 560px; }
        .card-dark { flex: 1 1 300px; background: var(--black); color: var(--white); border-color: var(--black); overflow: hidden; }
        .card-watermark { position: absolute; right: -40px; bottom: -30px; width: 220px; height: 220px; object-fit: contain; opacity: 0.12; pointer-events: none; }
        .card-dark > *:not(.card-watermark) { position: relative; }
        .card-kicker { font-weight: 700; color: var(--orange); }
        .card-kicker-muted { font-weight: 600; }
        .card-text { font-size: 15px; line-height: 1.55; }
        .card-sub { font-size: 14px; }
        .card-note { font-size: 15px; line-height: 1.5; padding: 12px 14px; border-radius: 14px; background: var(--moondust); }
        .big-figure { font-size: 34px; font-weight: 800; letter-spacing: -0.03em; line-height: 1.1; font-variant-numeric: tabular-nums; }

        /* Record */
        .member-head { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; }
        .roll-badge { width: 52px; height: 52px; border-radius: 50%; background: var(--orange); color: var(--white); display: flex; align-items: center; justify-content: center; font-size: 18px; font-weight: 800; flex: none; }
        .member-name { font-size: 22px; font-weight: 700; line-height: 1.2; }
        .member-meta { text-transform: capitalize; }
        .name-line { display: flex; align-items: baseline; gap: 10px; flex-wrap: wrap; }
        .fine-counts { display: inline-flex; gap: 8px; font-size: 15px; font-weight: 700; font-variant-numeric: tabular-nums; }
        .fc-total { opacity: 0.45; }
        .fc-active { color: var(--orange); }
        .back-btn { margin-left: auto; min-height: 44px; padding: 0 16px; border-radius: 999px; border: 1px solid var(--black); background: var(--white); font: inherit; font-weight: 600; color: var(--black); cursor: pointer; }
        .back-btn:hover { border-color: var(--orange); color: var(--orange); }
        .summary { font-size: 20px; line-height: 1.45; max-width: 600px; }
        .balance-row { display: flex; justify-content: space-between; align-items: flex-end; gap: 16px; flex-wrap: wrap; }
        .balance-amount { font-size: 60px; font-weight: 800; letter-spacing: -0.04em; line-height: 1; font-variant-numeric: tabular-nums; }
        .pending-line { margin-top: 6px; font-size: 15px; font-variant-numeric: tabular-nums; }
        .pay-buttons { display: flex; gap: 8px; flex-wrap: wrap; }
        .pay-btn { display: inline-flex; align-items: center; gap: 10px; min-height: 48px; padding: 6px 18px 6px 6px; border-radius: 999px; text-decoration: none; font-weight: 700; }
        .pay-btn img { border-radius: 50%; display: block; flex-shrink: 0; }
        .pay-btn-text { display: flex; flex-direction: column; line-height: 1.2; }
        .pay-btn-handle { font-size: 12px; font-weight: 500; }
        .pay-venmo { background: var(--orange); color: var(--white); }
        .pay-venmo:hover { background: var(--black); color: var(--white); }
        .pay-cashapp { background: var(--moondust); color: var(--black); }
        .pay-cashapp:hover { background: var(--black); color: var(--white); }

        .fine-list { display: flex; flex-direction: column; }
        .fine-row { display: flex; justify-content: space-between; gap: 12px; align-items: center; padding: 14px 0; border-top: 1px solid var(--moondust); }
        .fine-type { font-weight: 600; }
        .fine-meta { margin-top: 2px; font-size: 14px; line-height: 1.45; }
        .fine-meta a { font-weight: 600; }
        .fine-right { display: flex; align-items: center; gap: 12px; flex: none; }
        .fine-amount { width: 72px; text-align: right; font-weight: 700; font-variant-numeric: tabular-nums; }
        .fine-amount.void { font-weight: 500; text-decoration: line-through; }
        .past-toggle { display: flex; justify-content: space-between; align-items: center; min-height: 48px; padding: 0; border: none; border-top: 1px solid var(--moondust); background: transparent; font: inherit; font-weight: 600; color: var(--black); cursor: pointer; }
        .past-toggle svg { transition: transform 0.2s; }
        .past-toggle[aria-expanded="true"] svg { transform: rotate(180deg); }
        .empty-text { padding: 12px 0; }

        /* Loading */
        .loading-bar-wrap { width: 220px; height: 4px; background: var(--moondust); border-radius: 2px; position: relative; overflow: hidden; }
        .loading-bar { position: absolute; top: 0; height: 100%; width: 40%; background: var(--orange); animation: barSweep 1.2s ease-in-out infinite; }
        @keyframes barSweep { from { left: -40%; } to { left: 100%; } }

        /* Next JP (dark card) */
        .jp-date { font-size: 34px; font-weight: 800; letter-spacing: -0.03em; line-height: 1.05; font-variant-numeric: tabular-nums; }
        .jp-place { line-height: 1.5; }

        /* Common fines */
        .jp-common { list-style: none; display: flex; flex-direction: column; }
        .jp-common li { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 10px 0; border-top: 1px solid var(--moondust); }
        .jp-common li:first-child { border-top: 0; }
        .jp-common-text { display: flex; flex-direction: column; min-width: 0; }
        .jp-common-name { font-weight: 600; }
        .jp-common-meta { font-size: 14px; }
        .jp-common-count { font-weight: 700; font-variant-numeric: tabular-nums; }

        /* How JP works */
        .steps { list-style: none; display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 20px; }
        .step { display: flex; gap: 12px; }
        .step-num { flex: none; width: 28px; height: 28px; border-radius: 50%; background: var(--orange); color: var(--white); display: flex; align-items: center; justify-content: center; font-size: 13px; font-weight: 700; }
        .step-text { line-height: 1.5; }
        .how-title { font-size: 22px; font-weight: 700; }

        .footer { background: var(--black); color: var(--white); }
        .footer a { color: var(--white); }
        .footer-inner { display: flex; align-items: center; gap: 16px; flex-wrap: wrap; padding-top: 28px; padding-bottom: 28px; }
        .footer-right { margin-left: auto; }

        /* Status chips: a word + an icon + a line style, so colour is never the only cue.
           Only money owed now is orange; Paid is solid black; not-owed is dashed. */
        .chip { display: inline-flex; align-items: center; gap: 5px; font-size: 13px; font-weight: 700; padding: 3px 10px 3px 8px; border-radius: 999px; border: 1.5px solid var(--black); background: var(--white); color: var(--black); white-space: nowrap; }
        .chip svg { flex: none; }
        .chip-upheld { background: var(--orange); border-color: var(--orange); color: #FFFFFF; }
        .chip-paid { background: var(--black); border-color: var(--black); color: var(--white); }
        .chip-void { border-style: dashed; }

        /* Next JP: calendar + reminder (built on the phone, nothing hits the server) */
        .jp-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 4px; }
        .jp-action { min-height: 44px; padding: 0 16px; border-radius: 999px; border: 1.5px solid currentColor; background: transparent; color: inherit; font: inherit; font-weight: 700; cursor: pointer; }
        .jp-action:hover { color: var(--orange); }

        /* Search helpers */
        .search-note { padding: 14px 22px; text-align: left; font-size: 15px; line-height: 1.45; }
        .me-row { display: flex; align-items: center; justify-content: center; gap: 4px; flex-wrap: wrap; }
        .me-chip { min-height: 44px; padding: 0 18px; border-radius: 999px; border: 2px solid var(--black); background: var(--white); color: var(--black); font: inherit; font-weight: 700; cursor: pointer; }
        .me-chip:hover { border-color: var(--orange); color: var(--orange); }
        .me-forget { min-height: 44px; padding: 0 10px; border: 0; background: transparent; color: var(--black); font: inherit; font-size: 14px; text-decoration: underline; cursor: pointer; }

        /* Pay hint + social probation warning */
        .pay-hint { font-size: 14px; line-height: 1.5; }
        .copy-btn { min-height: 44px; padding: 0 4px; border: 0; background: transparent; color: var(--black); font: inherit; font-size: 14px; font-weight: 700; text-decoration: underline; cursor: pointer; }
        .warn { display: flex; gap: 10px; align-items: flex-start; font-size: 16px; font-weight: 700; line-height: 1.45; }
        .warn-icon { flex: none; width: 26px; height: 26px; border-radius: 50%; background: var(--orange); color: #FFFFFF; display: flex; align-items: center; justify-content: center; font-weight: 800; }

        /* Instant tap feedback (phones never hover) */
        a, button, select, input, label { -webkit-tap-highlight-color: transparent; touch-action: manipulation; }
        .press, .nav-login, .nav-link, .back-btn, .pay-btn, .past-toggle, .suggestion-item, .search-go {
          transition: transform 0.12s var(--ease), background-color 0.12s var(--ease), color 0.12s var(--ease);
        }
        .press:active, .nav-login:active, .nav-link:active, .back-btn:active, .pay-btn:active, .past-toggle:active,
        .search-go:active { transform: scale(0.96); }
        .suggestion-item:active { background: var(--moondust); transform: none; }
        .pay-venmo:active, .action-pay:active { background: var(--black); color: var(--white); }

        /* Loading placeholders */
        /* Only shown if loading takes over 300 ms, so fast lookups never flash it. */
        .skeleton { display: flex; flex-direction: column; gap: 14px; padding: 4px 0 8px; animation: skShow 0s linear 0.3s both; }
        @keyframes skShow { from { visibility: hidden; } to { visibility: visible; } }
        .sk { display: block; border-radius: 10px; background: var(--moondust); animation: skPulse 1s ease-in-out infinite alternate; }
        .sk-line { height: 22px; }
        .sk-big { height: 60px; width: 45%; }
        .sk-row { height: 48px; }
        @keyframes skPulse { from { opacity: 1; } to { opacity: 0.45; } }

        /* Results slide in */
        .card-record { animation: cardIn 0.25s var(--ease) both; view-transition-name: record; }
        @supports (view-transition-name: none) { .card-record { animation: none; } }
        ::view-transition-old(root), ::view-transition-new(root) { animation-duration: 0.2s; animation-timing-function: var(--ease); }
        ::view-transition-group(record) { animation-duration: 0.25s; animation-timing-function: var(--ease); }
        ::view-transition-new(record):only-child { animation: cardIn 0.25s var(--ease) both; }
        .paid-up { display: flex; align-items: center; gap: 12px; font-size: 26px; font-weight: 800; letter-spacing: -0.02em; }
        .paid-check { width: 40px; height: 40px; border-radius: 50%; background: var(--orange); display: flex; align-items: center; justify-content: center; animation: popIn 0.4s var(--ease) both; }
        @keyframes popIn { from { opacity: 0; transform: scale(0.6); } to { opacity: 1; transform: none; } }
        @keyframes cardIn { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }

        /* Bottom action bar: Pay, phones only (on computers the record card's Pay buttons are in view). */
        .action-bar {
          position: fixed; left: 0; right: 0; bottom: 0; z-index: 50;
          display: flex; justify-content: center; gap: 8px; padding: 10px 16px calc(10px + env(safe-area-inset-bottom));
          background: var(--white); border-top: 1px solid var(--moondust);
        }
        .action-bar > * { max-width: 420px; }
        .page-wrap:has(.action-bar) .footer { padding-bottom: 76px; }
        .action-bar a, .action-bar button { flex: 1; display: flex; align-items: center; justify-content: center; min-height: 52px; padding: 0 16px; border: 0; border-radius: 999px; font: inherit; font-weight: 700; font-size: 17px; text-decoration: none; cursor: pointer; text-align: center; }
        @media (min-width: 641px) { .action-bar { display: none; } .page-wrap:has(.action-bar) .footer { padding-bottom: 0; } }
        @media (max-width: 640px) {
          .action-pay { background: var(--orange); color: var(--white); }
          .action-pay:hover { color: var(--white); }
        }

        @media (max-width: 640px) {
          .hero-sub { font-size: 17px; }
          .card { padding: 20px; }
          .balance-amount { font-size: 48px; }
          .nav-link-wide { display: none; }
          .fine-row { flex-wrap: wrap; row-gap: 8px; }
          .fine-right { width: 100%; justify-content: space-between; }
          .footer-right { margin-left: 0; }
        }
        @media (prefers-reduced-motion: reduce) {
          html { scroll-behavior: auto; }
          ::view-transition-group(*), ::view-transition-old(*), ::view-transition-new(*) { animation: none !important; }
          *, *::before, *::after { animation-duration: 0.01ms !important; transition-duration: 0.01ms !important; }
        }
      `}</style>

      <div className={`page-wrap ${sans.variable}`}>
        <div className="stripe" aria-hidden="true" />

        <nav className="container nav-inner" aria-label="Main">
          <a href="#" className="brand">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/crest.webp" alt="Acacia crest" width={36} height={36} style={{ objectFit: "contain" }} />
            <span className="brand-name">Acacia JP</span>
          </a>
          <a href="#how" className="nav-link nav-link-wide">How JP works</a>
          <ThemeToggle className="theme-toggle" />
          <a href="/admin/login" className="nav-login">Officer login</a>
        </nav>

        <main className="container">
          <header className="hero">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/crest.webp" alt="" width={88} height={88} style={{ objectFit: "contain" }} />
            <h1 className="hero-title">Jurisprudence</h1>
            <p className="hero-sub">Your fines, your balance, and the next JP, all in one place.</p>
            <div className="search-wrap" ref={wrapperRef}>
              <label htmlFor="member-search" className="visually-hidden">Your name</label>
              <div className="search-pill">
                <input
                  id="member-search"
                  type="text"
                  value={query}
                  onChange={handleInputChange}
                  onFocus={() => suggestions.length > 0 && setShowSuggestions(true)}
                  onKeyDown={(e) => { if (e.key === "Enter" && suggestions[0]) selectMember(suggestions[0]); }}
                  placeholder="Search your name"
                  autoComplete="off"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  enterKeyHint="search"
                  role="combobox"
                  aria-expanded={showSuggestions}
                  aria-controls="member-suggestions"
                  aria-autocomplete="list"
                />
                <span className="search-go" aria-hidden="true">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth="2.4" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><line x1="16.5" y1="16.5" x2="21" y2="21" /></svg>
                </span>
              </div>
              <p className="visually-hidden" role="status" aria-live="polite">
                {query.trim() && !selected
                  ? suggestions.length === 0 ? "No member found" : `${suggestions.length} member${suggestions.length === 1 ? "" : "s"} found`
                  : ""}
              </p>
              {showSuggestions && query.trim() && suggestions.length === 0 && (
                <div className="suggestions search-note">
                  No member matches &ldquo;{query.trim()}&rdquo;. Check the spelling, or ask the JP Chair if your name is missing.
                </div>
              )}
              {showSuggestions && suggestions.length > 0 && (
                <ul className="suggestions" id="member-suggestions">
                  {suggestions.map((m) => (
                    <li key={m.id}>
                      <button
                        onPointerDown={() => finesFor(m.id)}
                        onClick={(e) => selectMember(m, e.currentTarget)}
                        className="suggestion-item press"
                      >
                        <span className="suggestion-name">{m.name}</span>
                        <span className="suggestion-status">{m.roll != null ? `Roll #${m.roll}` : m.status}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            {me && !selected && !query && (() => {
              const m = allMembers.find((x) => x.id === me.id);
              return m ? (
                <div className="me-row">
                  <span>Last looked up:</span>
                  <button type="button" className="me-chip press" onPointerDown={() => finesFor(m.id)} onClick={() => selectMember(m)}>
                    {m.name}
                  </button>
                  <button type="button" className="me-forget" onClick={() => writeMe(null)}>
                    Forget
                  </button>
                </div>
              ) : null;
            })()}
          </header>

          <div className="stack" id="lookup">
            <div className="row">
              {selected ? (
                <section className="card card-record" ref={recordRef} aria-label={`${selected.name}'s fines`}>
                  <div className="member-head">
                    {selected.roll != null && <span className="roll-badge num">{selected.roll}</span>}
                    <div>
                      <div className="name-line">
                        <h2 className="member-name" style={{ viewTransitionName: "member-name" }}>{selected.name}</h2>
                        {!loading && (
                          <span className="fine-counts num" aria-label={`${fines.length} total fines, ${currentFines.length} active`}>
                            <span className="fc-total">{fines.length} total</span>
                            <span className="fc-active">{currentFines.length} active</span>
                          </span>
                        )}
                      </div>
                      <p className="member-meta">{selected.roll != null ? `Roll #${selected.roll}` : selected.status}</p>
                    </div>
                    <button className="back-btn" onClick={clearSelection}>New search</button>
                  </div>

                  {loading ? (
                    <div className="skeleton" role="status" aria-label="Loading fines">
                      <span className="sk sk-line" style={{ width: "80%" }} />
                      <span className="sk sk-big" />
                      <span className="sk sk-row" />
                      <span className="sk sk-row" />
                    </div>
                  ) : (
                    <>
                      <p className="summary">{summary}</p>
                      {socPro && (
                        <p className="warn"><span className="warn-icon" aria-hidden="true">!</span><span>{socPro}</span></p>
                      )}
                      <div className="balance-row">
                        <div>
                          {totalOwed > 0 ? (
                            <>
                              <p style={{ fontWeight: 500 }}>Owe now</p>
                              <p className="balance-amount"><CountUp value={totalOwed} /></p>
                            </>
                          ) : (
                            <p className="paid-up">
                              <span className="paid-check" aria-hidden="true">
                                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><polyline points="5 12.5 10 17.5 19 7" /></svg>
                              </span>
                              You&rsquo;re all paid up
                            </p>
                          )}
                          {pendingTotal > 0 && <p className="pending-line">+ ${money(pendingTotal)} pending JP</p>}
                        </div>
                        <div className="pay-buttons">
                          <a href={venmoHref} target="_blank" rel="noopener noreferrer" className="pay-btn pay-venmo" onClick={() => haptic()}>
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src="/venmo-logo.png" alt="" width={36} height={36} />
                            <span className="pay-btn-text">{totalOwed > 0 ? `Pay $${money(totalOwed)}` : "Venmo"}<span className="pay-btn-handle">Venmo {venmo.handle}</span></span>
                          </a>
                          <a href={cashHref} target="_blank" rel="noopener noreferrer" className="pay-btn pay-cashapp" onClick={() => haptic()}>
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src="/cashapp-logo.png" alt="" width={36} height={36} />
                            <span className="pay-btn-text">{totalOwed > 0 ? `Pay $${money(totalOwed)}` : "Cash App"}<span className="pay-btn-handle">Cash App {CASH_TAG}</span></span>
                          </a>
                        </div>
                      </div>
                      {totalOwed > 0 && (
                        <p className="pay-hint">
                          Opens with ${money(totalOwed)} filled in. Set the Venmo payment to Private. It shows here as Paid once the Treasurer marks it.{" "}
                          <button
                            type="button"
                            className="copy-btn"
                            onClick={() => {
                              navigator.clipboard?.writeText(venmo.handle).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); }, () => {});
                            }}
                          >
                            {copied ? "Copied" : `Copy ${venmo.handle}`}
                          </button>
                        </p>
                      )}

                      <div className="fine-list">
                        {currentFines.map((f) => <FineRow key={f.id} fine={f} jpDay={jpDay} />)}
                        {fines.length === 0 && <p className="empty-text">No fines on record.</p>}
                        {pastFines.length > 0 && (
                          <>
                            <button type="button" className="past-toggle" aria-expanded={showPast} onClick={() => withTransition(() => setShowPast((v) => !v))}>
                              {showPast ? "Hide" : "Show"} {pastFines.length} resolved fine{pastFines.length !== 1 ? "s" : ""}
                              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><polyline points="6 9 12 15 18 9" /></svg>
                            </button>
                            {showPast && pastFines.map((f) => <FineRow key={f.id} fine={f} jpDay={jpDay} />)}
                          </>
                        )}
                      </div>
                    </>
                  )}
                </section>
              ) : null}
              <NextJpCard info={jpInfo} />
            </div>

            <div className="grid">
              <CommonFinesCard info={jpInfo} />
            </div>

            <section id="how" className="card" style={{ scrollMarginTop: 16 }}>
              <h2 className="how-title">How JP works</h2>
              <ol className="steps">
                <li className="step"><span className="step-num">1</span><span className="step-text"><strong>Fine issued</strong><br />It shows up here as Pending.</span></li>
                <li className="step">
                  <span className="step-num">2</span>
                  <span className="step-text">
                    <strong>Reviewed at JP</strong><br />
                    Heard at the next session{jpInfo?.nextSession ? <>, {new Date(jpInfo.nextSession.date + "T12:00:00").toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" })}</> : ""}. Come speak to it. If you miss your turn, the JP Chair can uphold it 15 days later.
                  </span>
                </li>
                <li className="step"><span className="step-num">3</span><span className="step-text"><strong>Decision</strong><br />Upheld, dismissed or overturned.</span></li>
                <li className="step"><span className="step-num">4</span><span className="step-text"><strong>Resolve it</strong><br />Pay, work it off as labor, or add it to dues.</span></li>
              </ol>
            </section>
          </div>
        </main>

        {/* Phone: Pay within thumb reach once a brother has found himself. */}
        {selected && !loading && totalOwed > 0 && (
          <div className="action-bar">
            <a href={venmoHref} target="_blank" rel="noopener noreferrer" className="action-pay press" onClick={() => haptic()}>
                Pay ${money(totalOwed)}
              </a>
          </div>
        )}

        <footer className="footer">
          <div className="container footer-inner">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/crest.webp" alt="" width={44} height={44} style={{ objectFit: "contain" }} />
            <div>
              <p style={{ fontWeight: 700 }}>Acacia Fraternity</p>
              <p>Oregon State Chapter · Corvallis</p>
            </div>
            <p className="footer-right">
              Questions? Contact the JP Chair. ·{" "}
              <a href="mailto:bergedillon@gmail.com?subject=JP Site Bug Report&body=What happened (and on which page)?%0A%0A">Report a bug</a>
            </p>
          </div>
        </footer>
      </div>
    </>
  );
}

// Runs a state change as a View Transition where supported (smooth cross-fade /
// card morph), otherwise just applies it.
type ViewTransitionLike = {
  ready: Promise<void>;
  finished: Promise<void>;
  updateCallbackDone: Promise<void>;
};
function withTransition(update: () => void) {
  const d = document as Document & { startViewTransition?: (cb: () => void) => ViewTransitionLike };
  if (
    !d.startViewTransition ||
    document.hidden ||
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  ) {
    update();
    return;
  }
  const t = d.startViewTransition(() => flushSync(update));
  // The browser aborts the animation (InvalidStateError) if the tab is hidden
  // mid-transition — e.g. the user switches apps on mobile. The state update
  // still applies; only the animation is skipped, so swallow these rejections.
  const ignore = () => {};
  t.ready.catch(ignore);
  t.finished.catch(ignore);
  t.updateCallbackDone.catch(ignore);
}

// The balance counts up to its amount (instant with reduced motion).
function CountUp({ value }: { value: number }) {
  const [shown, setShown] = useState(0);
  const from = useRef(0);
  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const start = performance.now();
    const a = from.current;
    const dur = reduce ? 0 : 600;
    let raf = 0;
    const step = (now: number) => {
      const p = dur === 0 ? 1 : Math.min(1, (now - start) / dur);
      setShown(a + (value - a) * (1 - Math.pow(1 - p, 3)));
      if (p < 1) raf = requestAnimationFrame(step);
      else from.current = value;
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return <>${money(shown)}</>;
}

function money(n: number): string {
  return n.toFixed(2);
}

function FineRow({ fine, jpDay }: { fine: Fine; jpDay: string }) {
  const chip = STATUS_CHIP[fine.status] ?? { label: fine.status.replace(/_/g, " "), cls: "", icon: "plus" as const };
  const resolvedFree = ["dismissed", "overturned"].includes(fine.status);
  const issued = new Date(fine.date_issued + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" });
  return (
    <div className="fine-row">
      <div style={{ minWidth: 0 }}>
        <p className="fine-type">{fine.fine_type}</p>
        {fine.description && <p className="fine-meta">{fine.description}</p>}
        <p className="fine-meta">
          {[fine.fining_officer, issued, fine.term].filter(Boolean).join(" · ")} ·{" "}
          <a href={BYLAWS_URL} target="_blank" rel="noopener noreferrer">Bylaws</a>
        </p>
        {fine.status === "pending" && (
          <p className="fine-meta"><strong>{jpDay ? `Heard at JP ${jpDay}` : "Heard at the next JP"}</strong></p>
        )}
      </div>
      <div className="fine-right">
        <span className={`chip ${chip.cls}`}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{ICON[chip.icon]}</svg>
          {chip.label}
        </span>
        {fine.amount != null && <span className={`fine-amount${resolvedFree ? " void" : ""}`}>${money(fine.amount)}</span>}
      </div>
    </div>
  );
}
