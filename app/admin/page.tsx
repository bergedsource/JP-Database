"use client";

import "./admin.css";
import { useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useRouter } from "next/navigation";
import type { AuditLog, Fine, Member, SocialProbation } from "@/lib/types";
import FinesTab from "./components/FinesTab";
import OutstandingTab from "./components/OutstandingTab";
import LaborTab from "./components/LaborTab";
import MembersTab from "./components/MembersTab";
import SocialProbationTab from "./components/SocialProbationTab";
import SocProHistoryTab from "./components/SocProHistoryTab";
import AuditTab from "./components/AuditTab";
import EventsTab from "./components/EventsTab";
import SessionsTab from "./components/SessionsTab";
import TransitionTab from "./components/TransitionTab";
import UnbecomingsTab from "./components/UnbecomingsTab";
import LoadingSkeleton from "./components/LoadingSkeleton";
import NavIcon, { type NavIconName } from "./components/NavIcon";
import ThemeToggle from "@/app/ThemeToggle";

// Every fines column the dashboard reads directly — everything except `notes`.
// Must match the column grant in migration_hide_fine_notes.sql.
const FINE_COLUMNS =
  "id, member_id, fine_type, description, amount, status, term, date_issued, date_resolved, " +
  "labor_completed_at, review_deadline, fining_officer, created_by_user_id, created_at";

const LOAD_TIMEOUT_MS = 15000;

type Tab = "fines" | "outstanding" | "labor" | "members" | "soc pro" | "soc pro history" | "audit" | "sessions" | "transition" | "events" | "unbecomings";

type NavItem = {
  tab: Tab;
  label: string;
  icon: NavIconName;
  count?: number;
  // "alert" counts are things waiting on someone (coral); plain counts are just totals.
  countTone?: "gold" | "alert" | "plain";
  locked?: boolean;
  show: boolean;
};

export default function AdminPage() {
  const [tab, setTab] = useState<Tab>("fines");
  const [menuOpen, setMenuOpen] = useState(false);
  const [members, setMembers] = useState<Member[]>([]);
  const [fines, setFines] = useState<Fine[]>([]);
  const [socialProbations, setSocialProbations] = useState<SocialProbation[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [eventLog, setEventLog] = useState<AuditLog[]>([]);
  const [loading, setLoading] = useState(true);
  // Set when the first load fails or times out: shown under the skeleton while we retry.
  const [loadError, setLoadError] = useState("");
  const [adminEmail, setAdminEmail] = useState("");
  const [userRole, setUserRole] = useState<"owner" | "admin" | "root" | null>(null);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const isPrivileged = userRole === "owner" || userRole === "root";
  const roleRef = useRef(userRole);
  useEffect(() => { roleRef.current = userRole; }, [userRole]);

  const router = useRouter();
  const supabase = createClient();

  async function loadData() {
    try {
      // A hung request (dead network, stuck auth refresh) must not leave the
      // skeleton up forever: give up after 15 s and show the retry banner.
      await Promise.race([
        fetchData(),
        new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), LOAD_TIMEOUT_MS)),
      ]);
      setLoadError("");
    } catch (e) {
      setLoadError(
        e instanceof Error && e.message === "timeout"
          ? "The dashboard is taking too long to load. Retrying…"
          : "Couldn't load the dashboard. Retrying…"
      );
    }
  }

  async function fetchData() {
    const [{ data: m }, { data: f }, spRes, notesRes] = await Promise.all([
      supabase.from("members").select("*").order("roll", { ascending: true, nullsFirst: false }).order("name"),
      // No `notes` here: view-only admins can't read that column. Owners get
      // notes from /api/admin/fines/notes (403 for admins → no notes).
      supabase.from("fines").select(`${FINE_COLUMNS}, members(name)`).order("date_issued", { ascending: false }),
      fetch("/api/admin/social-probation").then((r) => r.ok ? r.json() : []),
      // View-only admins always get 403 here, so don't spend the query.
      roleRef.current === "admin"
        ? Promise.resolve({})
        : fetch("/api/admin/fines/notes").then((r) => r.ok ? r.json() : {}).catch(() => ({})),
    ]);
    const notes: Record<string, string> = notesRes ?? {};
    setMembers(m ?? []);
    setFines(
      ((f ?? []) as unknown as (Omit<Fine, "notes"> & { members?: { name: string } })[]).map((fine) => ({
        ...fine,
        notes: notes[fine.id] ?? null,
        member_name: fine.members?.name,
      }))
    );
    const sp: (SocialProbation & { members?: { name: string } })[] = Array.isArray(spRes) ? spRes : [];
    setSocialProbations(
      sp.map((s) => ({
        ...s,
        member_name: s.members?.name,
      }))
    );
    setLoading(false);
  }

  // Only when the Audit tab is opened (owners/root), not on every dashboard load.
  async function loadAuditLog() {
    const { data } = await supabase
      .from("audit_logs")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(200);
    setAuditLogs(data ?? []);
  }

  async function loadEventLog() {
    const { data } = await supabase
      .from("system_events")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(200);
    setEventLog(data ?? []);
  }

  async function signOut() {
    await supabase.auth.signOut();
    router.push("/admin/login");
    router.refresh();
  }

  function openTab(t: Tab) {
    setTab(t);
    setMenuOpen(false);
    if (t === "events") loadEventLog();
    if (t === "audit") loadAuditLog();
  }

  // loadData is deferred one microtask so its setState calls don't run during the
  // effect's synchronous phase; the other two already settle in promise callbacks.
  useEffect(() => {
    void Promise.resolve().then(loadData);
    supabase.auth.getUser().then(({ data }) => {
      setAdminEmail(data.user?.email ?? "unknown");
    });
    fetch("/api/admin/me")
      .then((r) => r.json())
      .then((d) => { setUserRole(d.role ?? null); setCurrentUserId(d.userId ?? null); })
      .catch(() => {});
  }, []);

  // Until the first load lands, retry every 45 s instead of sitting on the skeleton.
  // Slow on purpose: fast retries pile onto a database that's already out of disk IO.
  useEffect(() => {
    if (!loading || !loadError) return;
    const retry = setTimeout(loadData, 45000);
    return () => clearTimeout(retry);
  }, [loading, loadError]);

  // Escape closes the phone menu.
  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setMenuOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menuOpen]);

  const pendingCount = fines.filter((f) => f.status === "pending").length;
  const owingCount = new Set(fines.filter((f) => f.status === "upheld").map((f) => f.member_id)).size;
  const laborCount = fines.filter((f) => f.status === "labor" && !f.labor_completed_at).length;

  const groups: { name: string; items: NavItem[] }[] = [
    {
      name: "Docket",
      items: [
        { tab: "fines", label: "Fines", icon: "fines", count: pendingCount, countTone: "gold", show: true },
        { tab: "sessions", label: "Sessions", icon: "sessions", show: true },
        { tab: "outstanding", label: "Outstanding", icon: "outstanding", count: owingCount, countTone: "alert", show: true },
        { tab: "labor", label: "Labor owed", icon: "labor", count: laborCount, countTone: "plain", show: true },
      ],
    },
    {
      name: "Brothers",
      items: [
        { tab: "members", label: "Members", icon: "members", show: true },
        { tab: "soc pro", label: "Social probation", icon: "socpro", count: socialProbations.length, countTone: "alert", show: true },
        { tab: "soc pro history", label: "Probation history", icon: "history", show: true },
      ],
    },
    {
      name: "Records",
      items: [
        { tab: "audit", label: "Audit log", icon: "audit", show: isPrivileged },
        { tab: "unbecomings", label: "Unbecomings", icon: "lock", locked: true, show: isPrivileged },
        { tab: "events", label: "Creator log", icon: "events", show: userRole === "root" },
      ],
    },
    {
      name: "Chapter",
      items: [
        { tab: "transition", label: "Chair transition", icon: "transition", show: isPrivileged },
      ],
    },
  ];

  const activeLabel = groups.flatMap((g) => g.items).find((i) => i.tab === tab)?.label ?? "";
  const roleLabel = userRole ? userRole[0].toUpperCase() + userRole.slice(1) : "";

  return (
    <div className="adm-page">
      <div className="adm-topbar">
        <button
          type="button"
          className="adm-icon-btn"
          aria-label="Open menu"
          aria-expanded={menuOpen}
          aria-controls="adm-sidebar"
          onClick={() => setMenuOpen(true)}
        >
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" /></svg>
        </button>
        <span className="adm-topbar-title">{activeLabel}</span>
      </div>

      {menuOpen && (
        <button type="button" className="adm-scrim" aria-label="Close menu" onClick={() => setMenuOpen(false)} />
      )}

      <aside id="adm-sidebar" className={`adm-sidebar${menuOpen ? " open" : ""}`}>
        <div className="adm-brand">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="adm-crest" src="/crest.webp" alt="" width={30} height={40} />
          <div className="adm-brand-text">
            <span className="adm-brand-name">Acacia JP</span>
            <span className="adm-brand-sub">Oregon State</span>
          </div>
          <button
            type="button"
            className="adm-icon-btn adm-sidebar-close"
            aria-label="Close menu"
            onClick={() => setMenuOpen(false)}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
        </div>

        <nav className="adm-nav" aria-label="Admin sections">
          {groups.map((g) => {
            const items = g.items.filter((i) => i.show);
            if (items.length === 0) return null;
            return (
              <div key={g.name} className="adm-nav-group">
                <span className="adm-nav-heading">{g.name}</span>
                {items.map((item) => {
                  const active = tab === item.tab;
                  return (
                    <button
                      key={item.tab}
                      type="button"
                      className={`adm-nav-item${active ? " active" : ""}`}
                      aria-current={active ? "page" : undefined}
                      onClick={() => openTab(item.tab)}
                    >
                      <NavIcon name={item.icon} />
                      <span className="adm-nav-label">{item.label}</span>
                      {!loading && item.count != null && item.count > 0 && (
                        <span className={`adm-nav-count tone-${item.countTone ?? "plain"}`}>{item.count}</span>
                      )}
                    </button>
                  );
                })}
              </div>
            );
          })}
        </nav>

        <div className="adm-account">
          <div className="adm-account-text">
            <span className="adm-account-email" title={adminEmail}>{adminEmail}</span>
            <span className="adm-account-role">{roleLabel}</span>
          </div>
          <div className="adm-account-actions">
            <a
              className="adm-account-link"
              href={`mailto:bergedillon@gmail.com?subject=JP Admin Bug Report&body=Reported by: ${adminEmail}%0A%0ADescribe the bug:%0A`}
            >
              Report a bug
            </a>
            <div className="adm-foot-row">
              <button type="button" onClick={signOut} className="adm-signout">Sign out</button>
              <ThemeToggle className="adm-icon-btn adm-theme-btn" />
            </div>
          </div>
        </div>
      </aside>

      <main className="adm-main">
        <div className="adm-body">
          <h1 className="adm-page-title">{activeLabel}</h1>

          {userRole === "admin" && (
            <div className="adm-view-only-banner">View only. Ask the JP Chair to make changes.</div>
          )}

          {loading ? (
            <div className="adm-card">
              <LoadingSkeleton />
              {loadError && <p className="adm-error" role="alert">{loadError}</p>}
            </div>
          ) : (
            <>
              {tab === "fines" && (
                <FinesTab members={members} fines={fines} isPrivileged={isPrivileged} currentUserId={currentUserId} userRole={userRole} refresh={loadData} />
              )}
              {tab === "outstanding" && (
                <OutstandingTab members={members} fines={fines} isPrivileged={isPrivileged} currentUserId={currentUserId} userRole={userRole} refresh={loadData} />
              )}
              {tab === "labor" && (
                <LaborTab members={members} fines={fines} isPrivileged={isPrivileged} refresh={loadData} />
              )}
              {tab === "members" && (
                <MembersTab members={members} fines={fines} isPrivileged={isPrivileged} refresh={loadData} />
              )}
              {tab === "soc pro" && (
                <SocialProbationTab members={members} socialProbations={socialProbations} isPrivileged={isPrivileged} userRole={userRole} refresh={loadData} />
              )}
              {tab === "soc pro history" && <SocProHistoryTab />}
              {tab === "audit" && isPrivileged && <AuditTab auditLogs={auditLogs} />}
              {tab === "events" && userRole === "root" && <EventsTab eventLog={eventLog} />}
              {tab === "sessions" && <SessionsTab members={members} isPrivileged={isPrivileged} refresh={loadData} />}
              {tab === "transition" && isPrivileged && (
                <TransitionTab fines={fines} currentUserId={currentUserId} userRole={userRole} setUserRole={setUserRole} />
              )}
              {tab === "unbecomings" && isPrivileged && (
                <UnbecomingsTab members={members} />
              )}
            </>
          )}
        </div>
      </main>
    </div>
  );
}
