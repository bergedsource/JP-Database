"use client";

import { formatTime, type JpInfo, type NextSession } from "@/lib/jp-info";
import { haptic } from "@/lib/haptics";

// "Sunday, Dec 14 at 7:45 pm (KP)": the plain sentence a reminder or share uses.
export function sessionWhen(s: NextSession): string {
  const day = new Date(s.date + "T12:00:00").toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" });
  return `${day}${s.time ? ` at ${formatTime(s.time)}` : ""}${s.place ? ` (${s.place})` : ""}`;
}

// A one-event .ics file built in the browser: no server, no database. Times are
// "floating" (the phone's own clock), which is Pacific for everyone who uses this.
function downloadIcs(s: NextSession) {
  const ymd = s.date.replace(/-/g, "");
  const esc = (t: string) => t.replace(/[\\,;]/g, (c) => `\\${c}`);
  let start: string, end: string;
  if (s.time) {
    const [h, m] = s.time.split(":").map(Number);
    const pad = (n: number) => String(n).padStart(2, "0");
    start = `DTSTART:${ymd}T${pad(h)}${pad(m)}00`;
    end = `DTEND:${ymd}T${pad((h + 1) % 24)}${pad(m)}00`;
  } else {
    const next = new Date(s.date + "T12:00:00");
    next.setDate(next.getDate() + 1);
    start = `DTSTART;VALUE=DATE:${ymd}`;
    end = `DTEND;VALUE=DATE:${next.toLocaleDateString("en-CA").replace(/-/g, "")}`;
  }
  const ics = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Acacia JP//EN",
    "BEGIN:VEVENT", `UID:jp-${ymd}@acacia-jp`, `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, "").slice(0, 15)}Z`,
    start, end, "SUMMARY:JP (Acacia)",
    ...(s.place ? [`LOCATION:${esc(s.place)}`] : []),
    "DESCRIPTION:Come speak to any pending fines. If you miss your turn\\, the JP Chair can uphold them later.",
    "BEGIN:VALARM", "TRIGGER:-PT2H", "ACTION:DISPLAY", "DESCRIPTION:JP in 2 hours", "END:VALARM",
    "END:VEVENT", "END:VCALENDAR",
  ].join("\r\n");
  const url = URL.createObjectURL(new Blob([ics], { type: "text/calendar" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `jp-${s.date}.ics`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Sends the JP date to yourself: the phone's share sheet, or a text to yourself where
// there isn't one. Nothing goes through our server.
function remindMe(s: NextSession) {
  const text = `JP is ${sessionWhen(s)}. Check my fines: ${location.origin}`;
  if (navigator.share) {
    navigator.share({ text }).catch(() => {});
  } else {
    location.href = `sms:?&body=${encodeURIComponent(text)}`;
  }
}

// The homepage's JP cards: when the next session is, and the most common fines.

// "House Clean (§11-140)" → { name: "House Clean", bylaw: "§11-140" }
function splitFineType(t: string): { name: string; bylaw: string } {
  const m = t.match(/^(.*?)\s*\((§[^)]+)\)\s*$/);
  return m ? { name: m[1], bylaw: m[2] } : { name: t, bylaw: "" };
}

export function NextJpCard({ info }: { info: JpInfo | null }) {
  const next = info?.nextSession ?? null;
  return (
    <article className="card card-dark" aria-label="Next JP session">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/crest.webp" alt="" className="card-watermark" aria-hidden="true" />
      <p className="card-kicker">Next JP</p>
      {next ? (
        <>
          <p className="jp-date">
            {new Date(next.date + "T12:00:00").toLocaleDateString("en-US", { weekday: "long" })}
            <br />
            {new Date(next.date + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" })}
            {next.time ? `, ${formatTime(next.time)}` : ""}
          </p>
          {next.place && <p className="jp-place">At {next.place}</p>}
          <div className="jp-actions">
            <button type="button" className="jp-action press" onClick={() => { haptic(); downloadIcs(next); }}>
              Add to calendar
            </button>
            <button type="button" className="jp-action press" onClick={() => { haptic(); remindMe(next); }}>
              Remind me
            </button>
          </div>
        </>
      ) : (
        <p className="jp-place">Not scheduled yet. The JP Chair posts the date here once it&rsquo;s set.</p>
      )}
    </article>
  );
}

export function CommonFinesCard({ info }: { info: JpInfo | null }) {
  return (
    <article className="card" aria-label="Most common fines">
      <div>
        <p className="card-kicker-muted">Most common fines</p>
        {info && info.totalFines > 0 && <p className="card-sub">{new Date().getFullYear()} so far, out of {info.totalFines} fines</p>}
      </div>
      {!info ? (
        <p className="card-text">Loading&hellip;</p>
      ) : info.commonFines.length === 0 ? (
        <p className="card-text">No fines on record yet this year.</p>
      ) : (
        <ol className="jp-common">
          {info.commonFines.map((c) => {
            const { name, bylaw } = splitFineType(c.fineType);
            return (
              <li key={c.fineType}>
                <span className="jp-common-text">
                  <span className="jp-common-name">{name}</span>
                  <span className="jp-common-meta">{bylaw ? `${bylaw} · ` : ""}{c.amount}</span>
                </span>
                <span className="jp-common-count">{c.count}</span>
              </li>
            );
          })}
        </ol>
      )}
    </article>
  );
}
