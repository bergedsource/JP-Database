"use client";
// The member page: look up a name, see the record (social probation alert, fines given, Owed/Pending/History tabs),
// pay in one tap. Fetches the same public API routes the old home page did; every failure has its own card.
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import {
  Ban, Bell, CalendarClock, CalendarPlus, Check, CircleAlert, CircleCheck, CircleX, Clock, Copy,
  ExternalLink, Hammer, LogIn, Receipt, RefreshCw, ShieldAlert, TriangleAlert, Undo2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import type { JpInfo } from "@/lib/jp-info";
import type { PublicMember, PublicSettings } from "@/lib/public-data";
import { StartScreen } from "./StartScreen";
import { ThemeSlider } from "./ThemeSlider";
import { AnimatePresence, CountUp, MotionRoot, Rise, Stagger, Swap, easeOut, motion, riseChild, snappy, soft } from "./motion";
import {
  CASH_TAG, SOC_PRO, STATUS_TEXT, buildIcs, icsFileName, money, payLinks, sessionWhen, socProStatus, splitFineType, totals,
  type Fine, type FineStatus, type Member, type NextSession, type OfficerStats,
} from "./logic";
import { SearchAgain, SearchAgainButton } from "./SearchAgain";

const MButton = motion.create(Button);
const MTrigger = motion.create(TabsTrigger);
const TAP = { scale: 0.97 };
const dollar = (n: number) => `$${money(n)}`;
const day = (iso: string, opts: Intl.DateTimeFormatOptions) => new Date(`${iso}T12:00:00`).toLocaleDateString("en-US", opts);

const STATUS_STYLE: Record<FineStatus, { icon: typeof Clock; tint: string }> = {
  upheld: { icon: CircleAlert, tint: "bg-muted text-foreground" },
  pending: { icon: Clock, tint: "bg-status-pending text-black" },
  paid: { icon: CircleCheck, tint: "bg-status-paid text-black" },
  dismissed: { icon: CircleX, tint: "bg-status-not-owed text-black" },
  overturned: { icon: Undo2, tint: "bg-status-not-owed text-black" },
  labor: { icon: Hammer, tint: "bg-status-labor text-black" },
  added_to_dues: { icon: Receipt, tint: "bg-muted text-foreground" },
};

function StatusChip({ status }: { status: FineStatus }) {
  const { icon: Icon, tint } = STATUS_STYLE[status];
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-md px-2 text-sm", tint)}>
      <Icon className="size-4 shrink-0" aria-hidden="true" />
      {STATUS_TEXT[status].label}
    </span>
  );
}

/* ---------- copy button ---------- */
function CopyButton({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); } catch { /* clipboard blocked: still show state so the tap feels answered */ }
    setDone(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setDone(false), 1600);
  };
  return (
    <button type="button" onClick={copy} aria-label={`Copy ${label} ${text}`}
      className="inline-flex h-11 shrink-0 items-center gap-2 rounded-md px-3 text-base font-semibold hover:bg-muted">
      {done ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
      <span role="status"><Swap id={done ? "done" : "copy"}>{done ? "Copied" : "Copy"}</Swap></span>
    </button>
  );
}

/* ---------- static skeleton ---------- */
function Bar({ className }: { className: string }) { return <div className={cn("rounded-md bg-muted", className)} />; }
function RecordSkeleton() {
  return (
    <div aria-busy="true">
      <p role="status" className="sr-only">Loading your fines</p>
      <div className="rounded-xl border p-4" aria-hidden="true">
        <Bar className="h-6 w-3/4" />
        <Bar className="mt-2 h-4 w-1/4" />
        <Bar className="mt-6 h-4 w-1/4" />
        <Bar className="mt-2 h-10 w-1/2" />
        <Bar className="mt-4 h-11 w-full" />
        <Bar className="mt-3 h-11 w-full" />
      </div>
      <div className="mt-8" aria-hidden="true">
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex gap-4 border-t py-4">
            <div className="flex-1"><Bar className="h-4 w-2/3" /><Bar className="mt-2 h-4 w-1/3" /></div>
            <div className="w-24"><Bar className="ml-auto h-4 w-3/4" /><Bar className="ml-auto mt-2 h-4 w-full" /></div>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ---------- fine row ---------- */
function FineRow({ fine, heardDay }: { fine: Fine; heardDay: string | null }) {
  const { name, bylaw } = splitFineType(fine.fine_type);
  const issued = day(fine.date_issued, { month: "short", day: "numeric" });
  return (
    <motion.li variants={riseChild} className="flex items-start justify-between gap-4 py-4">
      <div className="min-w-0 flex-1">
        <p className="break-words text-base font-semibold">
          {name}
          {bylaw && <span className="ml-2 text-sm font-normal text-muted-foreground">{bylaw}</span>}
        </p>
        {fine.description && <p className="mt-1 break-words text-sm text-muted-foreground">{fine.description}</p>}
        <p className="mt-1 break-words text-sm text-muted-foreground">
          Issued {issued}, {fine.fining_officer ? `by ${fine.fining_officer}` : "No officer listed"}
        </p>
        {fine.status === "pending" && (
          <p className="mt-1 text-sm text-muted-foreground">{heardDay ? `Heard at JP on ${heardDay}` : "Heard at the next JP"}</p>
        )}
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1 text-right">
        {fine.amount == null
          ? <p className="text-sm text-muted-foreground">No amount set</p>
          : <p className={cn("text-base font-semibold", fine.status === "upheld" && "text-primary")}>{dollar(fine.amount)}</p>}
        <StatusChip status={fine.status} />
      </div>
    </motion.li>
  );
}

/* ---------- tabs (mechanics copied from B) ---------- */
const TABS = ["owed", "pending", "history"] as const;
type Tab = (typeof TABS)[number];
const rowsParent = { hidden: {}, show: { transition: { staggerChildren: 0.035 } } };
const panelVariants = {
  enter: (d: number) => ({ x: d * 24, opacity: 0 }),
  center: { x: 0, opacity: 1 },
  exit: (d: number) => ({ x: d * -24, opacity: 0 }),
};
const sortNew = (a: Fine, b: Fine) => b.date_issued.localeCompare(a.date_issued);

/** Height follows the tab content so the page doesn't jump between tabs of different lengths. */
function AutoHeight({ children }: { children: ReactNode }) {
  const inner = useRef<HTMLDivElement>(null);
  const [h, setH] = useState<number | null>(null);
  useLayoutEffect(() => {
    const el = inner.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setH(el.offsetHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <motion.div initial={false} animate={h == null ? undefined : { height: h }} transition={soft} className="relative overflow-hidden">
      <div ref={inner}>{children}</div>
    </motion.div>
  );
}

function FineList({ fines, empty, heardDay }: { fines: Fine[]; empty: string; heardDay: string | null }) {
  if (fines.length === 0) return <p className="border-t py-4 text-base text-muted-foreground">{empty}</p>;
  return (
    <motion.ul variants={rowsParent} initial="hidden" animate="show" className="divide-y border-t">
      {fines.map((f) => <FineRow key={f.id} fine={f} heardDay={heardDay} />)}
    </motion.ul>
  );
}

/* ---------- next JP ---------- */
function NextJp({ session }: { session: NextSession | null }) {
  if (!session) {
    return (
      <section aria-label="Next JP" className="mt-8 border-t pt-4">
        <p className="text-base font-semibold">Next JP</p>
        <p className="mt-1 text-base text-muted-foreground">Not scheduled yet. The JP Chair posts the date here once it’s set.</p>
      </section>
    );
  }
  const addToCalendar = () => {
    const url = URL.createObjectURL(new Blob([buildIcs(session)], { type: "text/calendar" }));
    const a = document.createElement("a");
    a.href = url; a.download = icsFileName(session);
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const remind = async () => {
    const text = `JP is ${sessionWhen(session)}. Check my fines: ${location.origin}`;
    if (typeof navigator.share === "function") {
      try { await navigator.share({ text }); } catch { /* cancelled */ }
    } else {
      location.href = `sms:?&body=${encodeURIComponent(text)}`;
    }
  };
  return (
    <section aria-label="Next JP" className="mt-8 border-t pt-4">
      <p className="text-base font-semibold">Next JP</p>
      <p className="mt-1 text-base text-muted-foreground">{sessionWhen(session)}</p>
      <div className="mt-3 flex flex-wrap gap-3">
        <Button type="button" variant="outline" onClick={addToCalendar} className="md:h-11 text-base font-semibold">
          <CalendarPlus aria-hidden="true" /> Add to calendar
        </Button>
        <Button type="button" variant="outline" onClick={remind} className="md:h-11 text-base font-semibold">
          <Bell aria-hidden="true" /> Remind me
        </Button>
      </div>
    </section>
  );
}

/* ---------- the record ---------- */
function Record({ member, fines, stats, settings, updatedAt, onLookupOther, session, payRef }: {
  member: Member; fines: Fine[]; stats: OfficerStats | null; settings: PublicSettings; updatedAt: Date;
  onLookupOther: () => void; session: NextSession | null; payRef: (el: HTMLAnchorElement | null) => void;
}) {
  const t = totals(fines);
  const owedFines = [...fines.filter((f) => f.status === "upheld")].sort(sortNew);
  const first: Tab = owedFines.length > 0 ? "owed" : t.pending.length > 0 ? "pending" : "history";
  const [tab, setTab] = useState<Tab>(first);
  const [dir, setDir] = useState(1);
  const pickTab = (v: string) => {
    const next = v as Tab;
    setDir(TABS.indexOf(next) >= TABS.indexOf(tab) ? 1 : -1);
    setTab(next);
  };
  const jpDay = session ? day(session.date, { weekday: "long" }) : null;
  const soc = socProStatus(fines);
  const links = payLinks(settings.venmo_url, t.owed);
  const payAmount = dollar(t.owed);
  // An owed fine can have no amount: then what is owed is unknown, never "all paid up".
  const hasOwed = owedFines.length > 0;
  const known = t.owed > 0;
  const tabsId = useId();

  let pendingLine: string | null = null;
  if (t.pending.length > 0) {
    const when = jpDay ? `at JP on ${jpDay}` : "until the next JP is posted";
    const unpriced = t.pending.filter((f) => f.amount == null).length;
    if (t.pendingTotal > 0) pendingLine = `Plus ${dollar(t.pendingTotal)} pending ${when}${unpriced ? `, and ${unpriced} with no amount set` : ""}`;
    else pendingLine = `Plus ${t.pending.length} pending ${t.pending.length === 1 ? "fine" : "fines"} with no amount set, ${when}`;
  }

  return (
    <Stagger replayKey={member.id}>
      <Rise className="mb-4"><SearchAgain onClick={onLookupOther} /></Rise>
      <Rise as="section" className="rounded-xl border p-4">
        <Rise className="min-w-0">
          <h1 className="break-words text-xl font-semibold">{member.name}</h1>
          <p className="text-base text-muted-foreground">{member.roll != null ? `Roll #${member.roll}` : member.status === "pledge" ? "Pledge" : "No roll number"}</p>
          {stats && (
            <div className="mt-3">
              <p className="text-sm text-muted-foreground">Fines you’ve given</p>
              <div className="mt-1 flex items-stretch">
                <div className="pr-4">
                  <p className="flex items-baseline gap-1">
                    <span className="text-xl font-semibold">{stats.active}</span>
                    <span className="text-sm text-muted-foreground">active</span>
                  </p>
                  <p className="text-sm text-muted-foreground">still pending at JP</p>
                </div>
                <div className="border-l pl-4">
                  <p className="flex items-baseline gap-1">
                    <span className="text-xl font-semibold">{stats.total}</span>
                    <span className="text-sm text-muted-foreground">total</span>
                  </p>
                </div>
              </div>
            </div>
          )}
        </Rise>

        {hasOwed ? (
          <div className="mt-6">
            {soc.kind === "on" && (
              <Rise className="mb-6">
                <section aria-label="Social probation" role="region" className="rounded-xl border-l-4 border-danger bg-danger-soft p-4">
                  <h2 className="flex items-start gap-2 text-xl font-bold text-danger-strong">
                    <ShieldAlert className="mt-1 size-5 shrink-0 text-danger" aria-hidden="true" />
                    You’re on social probation
                  </h2>
                  <ul className="mt-3 flex flex-col gap-2">
                    {([
                      [Ban, SOC_PRO.effect],
                      [CircleAlert, `${soc.reason} (§10-270)`],
                      [CircleCheck, `${known ? `Pay ${payAmount} to lift it.` : "Pay your owed fines to lift it."} ${SOC_PRO.lift}`],
                    ] as const).map(([Icon, text]) => (
                      <li key={text} className="flex items-start gap-2 text-base text-danger-strong">
                        <Icon className="mt-1 size-4 shrink-0" aria-hidden="true" />
                        <span>{text}</span>
                      </li>
                    ))}
                  </ul>
                  <p className="mt-3 text-sm text-danger-strong">{SOC_PRO.violationFine}</p>
                </section>
              </Rise>
            )}
            {soc.kind === "pay-by" && (
              <Rise className="mb-6">
                <p className="flex items-start gap-2 rounded-xl border-l-4 border-status-pending bg-status-pending/30 p-4 text-base">
                  <CalendarClock className="mt-1 size-4 shrink-0" aria-hidden="true" />
                  <span>{known ? `Pay ${payAmount}` : "Pay your owed fines"} by {soc.date.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })} to stay off social probation.</span>
                </p>
              </Rise>
            )}
            {known ? (
              <>
                <Rise>
                  <p className="text-base text-muted-foreground">You owe</p>
                  <p className="text-amount font-bold text-primary"><CountUp value={t.owed} format={(n) => "$" + n.toFixed(2)} /></p>
                </Rise>
                <Rise className="mt-4 flex flex-col gap-3">
                  <MButton whileTap={TAP} asChild className="transition-colors md:h-11 text-base font-semibold">
                    <a ref={payRef} href={links.venmo} target="_blank" rel="noopener noreferrer">
                      Pay {payAmount} on Venmo
                      <ExternalLink aria-hidden="true" />
                      <span className="sr-only">(opens Venmo in a new tab)</span>
                    </a>
                  </MButton>
                  <MButton whileTap={TAP} asChild variant="outline" className="transition-colors md:h-11 text-base font-semibold">
                    <a href={links.cash} target="_blank" rel="noopener noreferrer">
                      Pay {payAmount} on Cash App
                      <ExternalLink aria-hidden="true" />
                      <span className="sr-only">(opens Cash App in a new tab)</span>
                    </a>
                  </MButton>
                </Rise>
              </>
            ) : (
              <>
                <Rise>
                  <p className="flex items-start gap-2 text-xl font-semibold">
                    <CircleAlert className="mt-1 size-5 shrink-0" aria-hidden="true" />
                    You have an owed fine with no amount set. Ask the Treasurer what to pay.
                  </p>
                </Rise>
                <Rise className="mt-4 flex flex-col gap-3">
                  <MButton whileTap={TAP} asChild variant="outline" className="transition-colors md:h-11 text-base font-semibold">
                    <a href={links.venmo} target="_blank" rel="noopener noreferrer">
                      Open Venmo
                      <ExternalLink aria-hidden="true" />
                      <span className="sr-only">(opens Venmo in a new tab)</span>
                    </a>
                  </MButton>
                  <MButton whileTap={TAP} asChild variant="outline" className="transition-colors md:h-11 text-base font-semibold">
                    <a href={links.cash} target="_blank" rel="noopener noreferrer">
                      Open Cash App
                      <ExternalLink aria-hidden="true" />
                      <span className="sr-only">(opens Cash App in a new tab)</span>
                    </a>
                  </MButton>
                </Rise>
              </>
            )}
            <Rise>
            <p className="mt-2 text-sm text-muted-foreground">
              {known ? "Both open in a new tab. " : ""}Set the Venmo payment to Private. It shows as Paid once the Treasurer marks it.
            </p>
            </Rise>

            <Rise className="mt-2 border-t pt-2">
              <div className="flex items-center justify-between gap-2">
                <p className="min-w-0 break-words text-base"><span className="text-muted-foreground">Venmo </span>{settings.venmo_handle}</p>
                <CopyButton text={settings.venmo_handle} label="Venmo handle" />
              </div>
              <div className="flex items-center justify-between gap-2">
                <p className="min-w-0 break-words text-base"><span className="text-muted-foreground">Cash App </span>{CASH_TAG}</p>
                <CopyButton text={CASH_TAG} label="Cash App tag" />
              </div>
            </Rise>
          </div>
        ) : (
          <Rise>
          <p className="mt-6 flex items-center gap-2 text-xl font-semibold">
            <CircleCheck className="size-4 shrink-0" aria-hidden="true" />
            You’re all paid up
          </p>
          </Rise>
        )}

        {pendingLine && <Rise><p className="mt-4 text-base text-muted-foreground">{pendingLine}</p></Rise>}
      </Rise>

      <Rise as="section" className="mt-8">
        <h2 className="text-base font-semibold">Fines</h2>
        {fines.length === 0 ? (
          <p className="mt-2 border-t py-4 text-base text-muted-foreground">No fines on record. Nice.</p>
        ) : (
          <Tabs value={tab} onValueChange={pickTab} className="mt-2 gap-4">
            <TabsList className="relative w-full rounded-lg p-0 group-data-[orientation=horizontal]/tabs:h-12">
              {([["owed", "Owed", owedFines.length], ["pending", "Pending", t.pending.length], ["history", "History", t.past.length]] as const).map(([v, l, n]) => (
                <MTrigger
                  key={v} value={v} whileTap={TAP}
                  id={`${tabsId}-tab-${v}`} aria-controls={tab === v ? `${tabsId}-panel-${v}` : undefined}
                  className="relative h-full min-h-11 text-base font-semibold transition-colors data-[state=active]:border-transparent data-[state=active]:bg-transparent data-[state=active]:shadow-none dark:data-[state=active]:border-transparent dark:data-[state=active]:bg-transparent"
                >
                  {tab === v && (
                    <motion.span layoutId="a-tab-highlight" transition={snappy} aria-hidden className="absolute inset-0 rounded-md border bg-background shadow-sm" />
                  )}
                  <span className="relative z-10">{l} ({n})</span>
                </MTrigger>
              ))}
            </TabsList>
            <AutoHeight>
              <AnimatePresence mode="popLayout" initial={false} custom={dir}>
                <motion.div
                  key={tab} role="tabpanel" id={`${tabsId}-panel-${tab}`} aria-labelledby={`${tabsId}-tab-${tab}`} custom={dir} variants={panelVariants}
                  initial="enter" animate="center" exit="exit" transition={{ duration: 0.2, ease: easeOut }}
                >
                  {tab === "owed" && <FineList fines={owedFines} empty="Nothing owed right now." heardDay={jpDay} />}
                  {tab === "pending" && <FineList fines={[...t.pending].sort(sortNew)} empty="No pending fines." heardDay={jpDay} />}
                  {tab === "history" && <FineList fines={[...t.past].sort(sortNew)} empty="No past fines." heardDay={jpDay} />}
                </motion.div>
              </AnimatePresence>
            </AutoHeight>
          </Tabs>
        )}
      </Rise>

      <Rise>
        <p className="mt-4 text-sm text-muted-foreground">
          Last updated {updatedAt.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}
        </p>
      </Rise>

      <Rise><NextJp session={session} /></Rise>
      <Rise className="mt-6"><SearchAgainButton onClick={onLookupOther} fullWidth /></Rise>
    </Stagger>
  );
}

/* ---------- data loading ---------- */
class HttpError extends Error {
  constructor(public status: number) { super(`HTTP ${status}`); }
}

/** GET JSON. Anything but a 2xx throws, so an error is never mistaken for "no fines". */
async function getJson(url: string): Promise<unknown> {
  const res = await fetch(url);
  if (!res.ok) throw new HttpError(res.status);
  return res.json();
}

type Loaded = { fines: Fine[]; stats: OfficerStats | null; at: Date };

function parseStats(d: unknown): OfficerStats | null {
  const s = (d as { stats?: { active?: unknown; total?: unknown } | null } | null)?.stats;
  return s && typeof s.active === "number" && typeof s.total === "number" ? { active: s.active, total: s.total } : null;
}

/** Fines and officer stats in parallel. The stats are a nice extra: if they fail they are just hidden. */
async function loadRecord(id: string): Promise<Loaded> {
  const safe = encodeURIComponent(id);
  const [fines, stats] = await Promise.all([
    getJson(`/api/member-fines/${safe}`).then((d) => {
      if (!Array.isArray(d)) throw new HttpError(500);
      return d as Fine[];
    }),
    getJson(`/api/officer-stats/${safe}`).then(parseStats, () => null),
  ]);
  return { fines, stats, at: new Date() };
}

const SETTINGS_FALLBACK: PublicSettings = { venmo_handle: "@Dillon-Berge", venmo_url: "https://venmo.com/Dillon-Berge" };
// A prefetch started on the first touch of a name is only reused for a few seconds.
const PREFETCH_MS = 10_000;

type Result = { key: string; loaded?: Loaded; error?: "error" | "rate-limited"; at: Date };

export default function MemberPortal({ initialInfo, initialSettings, initialMembers }: {
  initialInfo: JpInfo | null;
  initialSettings: PublicSettings | null;
  initialMembers: PublicMember[] | null;
}) {
  const [members, setMembers] = useState<Member[]>(initialMembers ?? []);
  const [membersStatus, setMembersStatus] = useState<"ok" | "loading" | "error">(initialMembers ? "ok" : "loading");
  const [settings, setSettings] = useState<PublicSettings>(initialSettings ?? SETTINGS_FALLBACK);
  const [info, setInfo] = useState<JpInfo | null>(initialInfo);
  const [selected, setSelected] = useState<Member | null>(null);
  const [focusStart, setFocusStart] = useState(false);
  // Bumped on every pick and every retry: a new number is a new request, so an old response can never land on a newer pick.
  const [seq, setSeq] = useState(0);
  const [result, setResult] = useState<Result | null>(null);
  const [payEl, setPayEl] = useState<HTMLAnchorElement | null>(null);
  const [payVisible, setPayVisible] = useState(true);
  const prefetch = useRef<{ id: string; at: number; req: Promise<Loaded> } | null>(null);

  const loadMembers = () => {
    getJson("/api/members")
      .then((d) => {
        if (!Array.isArray(d)) throw new HttpError(500);
        setMembers(d as Member[]);
        setMembersStatus("ok");
      })
      .catch(() => setMembersStatus("error"));
  };
  const retryMembers = () => { setMembersStatus("loading"); loadMembers(); };

  // Only fetched here when the server couldn't include them.
  useEffect(() => {
    if (!initialMembers) loadMembers();
    if (!initialSettings) {
      getJson("/api/settings")
        .then((d) => {
          const s = d as Partial<PublicSettings> | null;
          setSettings({
            venmo_handle: typeof s?.venmo_handle === "string" ? s.venmo_handle : SETTINGS_FALLBACK.venmo_handle,
            venmo_url: typeof s?.venmo_url === "string" ? s.venmo_url : SETTINGS_FALLBACK.venmo_url,
          });
        })
        .catch(() => {});
    }
    if (!initialInfo) {
      getJson("/api/jp-info").then((d) => setInfo(d as JpInfo)).catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once; the initial props only say what the server already loaded
  }, []);

  const key = String(seq);
  useEffect(() => {
    if (!selected) return;
    let cancelled = false;
    const k = key;
    const pre = prefetch.current;
    prefetch.current = null;
    const req = pre && pre.id === selected.id && Date.now() - pre.at < PREFETCH_MS ? pre.req : loadRecord(selected.id);
    req
      .then((loaded) => { if (!cancelled) setResult({ key: k, loaded, at: loaded.at }); })
      .catch((e: unknown) => {
        if (!cancelled) setResult({ key: k, error: e instanceof HttpError && e.status === 429 ? "rate-limited" : "error", at: new Date() });
      });
    return () => { cancelled = true; };
  }, [key, selected]);

  const startPrefetch = (m: Member) => {
    if (prefetch.current?.id === m.id && Date.now() - prefetch.current.at < PREFETCH_MS) return;
    const req = loadRecord(m.id);
    req.catch(() => {}); // a failed prefetch is reported by the real request that follows
    prefetch.current = { id: m.id, at: Date.now(), req };
  };
  const pick = (m: Member) => {
    setSelected(m); setSeq((n) => n + 1); setFocusStart(false); setPayVisible(true);
  };
  const retry = () => { prefetch.current = null; setSeq((n) => n + 1); };
  const lookupOther = () => {
    prefetch.current = null; setSelected(null); setFocusStart(true); setPayVisible(true);
  };

  const current = result && result.key === key ? result : null;
  const owed = selected && current?.loaded ? totals(current.loaded.fines).owed : 0;
  const session = info?.nextSession ?? null;

  let body: ReactNode = null;
  if (selected) {
    if (!current) body = <RecordSkeleton />;
    else if (current.error) {
      body = (
        <motion.div role="alert" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.32, ease: easeOut }} className="rounded-xl border p-4">
          <p className="flex items-start gap-2 text-base">
            <TriangleAlert className="mt-1 size-4 shrink-0" aria-hidden="true" />
            <span>{current.error === "rate-limited"
              ? "Too many lookups from this network. Wait a minute and try again."
              : "Couldn’t load your fines. Check your connection and try again."}</span>
          </p>
          <div className="mt-4 flex flex-wrap gap-3">
            <MButton whileTap={TAP} type="button" variant="outline" className="transition-colors md:h-11 text-base font-semibold" onClick={retry}>
              <RefreshCw aria-hidden="true" /> Try again
            </MButton>
            <SearchAgainButton onClick={lookupOther} />
          </div>
        </motion.div>
      );
    } else if (current.loaded) {
      body = <Record member={selected} fines={current.loaded.fines} stats={current.loaded.stats} settings={settings} updatedAt={current.loaded.at} onLookupOther={lookupOther} session={session} payRef={setPayEl} />;
    }
  }

  // The sticky pay bar lives out here, not inside the record's exiting motion.div (a transform would break position: fixed).
  useEffect(() => {
    if (!payEl || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) => setPayVisible(e.isIntersecting));
    io.observe(payEl);
    return () => io.disconnect();
  }, [payEl]);

  const stage = !selected ? "start" : !current ? "skeleton" : current.error ? "error" : "record";
  const exit = { opacity: 0, y: 8, transition: { duration: 0.15, ease: easeOut } };
  return (
    <MotionRoot>
    <main className="mx-auto max-w-xl px-4 pb-0 pt-2">
      <header className="flex items-center justify-between">
        <p className="text-base font-semibold">Acacia JP</p>
        <ThemeSlider />
      </header>

      <AnimatePresence mode="wait" initial={false}>
        {!selected ? (
          <motion.div key="start" exit={exit} className="mt-6">
            <StartScreen
              members={members} onPick={pick} onPrefetch={startPrefetch} focusOnMount={focusStart}
              membersStatus={membersStatus} onRetryMembers={retryMembers}
            >
              <NextJp session={session} />
            </StartScreen>
          </motion.div>
        ) : (
          <motion.div
            key={stage === "record" ? `record-${selected.id}` : stage}
            initial={stage === "record" ? false : { opacity: 0 }} animate={{ opacity: 1, y: 0 }} exit={exit}
            transition={{ duration: 0.2, ease: easeOut }} className="mt-6"
          >
            {body}
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence initial>
        {stage === "record" && owed > 0 && payEl && !payVisible && (
          <motion.div key="pay-bar" initial={{ y: "100%" }} animate={{ y: 0 }} exit={{ y: "100%" }} transition={snappy}
            className="fixed inset-x-0 bottom-0 z-10 border-t bg-background px-4 pt-3 sm:hidden"
            style={{ paddingBottom: "max(12px, env(safe-area-inset-bottom))" }}>
            <MButton whileTap={TAP} asChild className="w-full transition-colors md:h-11 text-base font-semibold">
              <a href={payLinks(settings.venmo_url, owed).venmo} target="_blank" rel="noopener noreferrer">
                Pay {dollar(owed)} on Venmo
                <ExternalLink aria-hidden="true" />
                <span className="sr-only">(opens Venmo in a new tab)</span>
              </a>
            </MButton>
          </motion.div>
        )}
      </AnimatePresence>

      <footer className="mt-12 border-t py-4 text-sm text-muted-foreground">
        <p>
          Acacia Fraternity, Oregon State Chapter. Questions? Contact the JP Chair.{" "}
          <a
            className="inline-flex min-h-11 items-center rounded-md px-3 text-sm font-semibold text-foreground hover:bg-muted"
            href="mailto:bergedillon@gmail.com?subject=JP Site Bug Report&body=What happened (and on which page)?%0A%0A"
          >
            Report a bug
          </a>
        </p>
        <a
          href="/admin/login"
          className="mt-3 inline-flex h-11 items-center gap-2 rounded-lg border px-3 text-sm font-semibold text-foreground transition-colors hover:bg-muted"
        >
          <LogIn className="size-4" aria-hidden="true" /> Officer login
        </a>
      </footer>
      {owed > 0 && <div className="h-24 sm:hidden" aria-hidden="true" />}
    </main>
    </MotionRoot>
  );
}
