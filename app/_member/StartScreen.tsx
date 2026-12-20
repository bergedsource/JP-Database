"use client";
// The start screen (DESIGN.md sections 7 and 9).
// One job: get a name typed. A first-time visitor must see where to type, what to tap, and what happens next.
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { RefreshCw, Search, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { rankMembers, type Member } from "./logic";
import { AnimatePresence, Expand, Rise, Stagger, easeOut, motion, snappy } from "./motion";

const MButton = motion.create(Button);
const TAP = { scale: 0.97 };

const STEPS = ["Type your name.", "Tap your name in the list.", "See what you owe and pay in one tap."];

export function StartScreen({ members, onPick, onPrefetch, membersStatus = "ok", onRetryMembers, focusOnMount = false, children }: {
  members: Member[];
  onPick: (m: Member) => void;
  /** Called when a name is first touched (before the tap finishes) so the fines can start loading early. */
  onPrefetch?: (m: Member) => void;
  /** "error": the member list failed to load, so say so with a Try again button instead of finding no names. */
  membersStatus?: "ok" | "loading" | "error";
  onRetryMembers?: () => void;
  /** Focus the field as soon as the screen appears (used after "Look up a different name"). */
  focusOnMount?: boolean;
  /** The Next JP card and so on. Rendered below the search block and the steps. */
  children?: ReactNode;
}) {
  const uid = useId();
  const inputId = `${uid}-name`;
  const listId = `${uid}-list`;
  const errorId = `${uid}-error`;
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(true);
  const [active, setActive] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const touch = typeof matchMedia === "function" && !matchMedia("(pointer: fine)").matches;
    if (focusOnMount || !touch) inputRef.current?.focus();
  }, [focusOnMount]);

  const trimmed = query.trim();
  const results = rankMembers(members, query);
  const idx = Math.min(active, Math.max(results.length - 1, 0));
  const showList = open && results.length > 0;
  const noMatch = trimmed !== "" && results.length === 0 && membersStatus === "ok";
  const membersError = membersStatus === "error";

  const optionEl = (i: number) => document.getElementById(`${listId}-${i}`);
  const focusOption = (i: number) => { setActive(i); requestAnimationFrame(() => optionEl(i)?.focus()); };

  const submit = () => {
    if (trimmed === "") {
      setError("Type your name first.");
      inputRef.current?.focus();
    } else if (results.length === 1) {
      onPick(results[0]);
    } else if (results.length > 1) {
      setOpen(true);
      focusOption(0);
    }
  };

  const onInputKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" && results.length) { e.preventDefault(); setOpen(true); setActive((idx + 1) % results.length); }
    else if (e.key === "ArrowUp" && results.length) { e.preventDefault(); setActive((idx - 1 + results.length) % results.length); }
    else if (e.key === "Enter") { e.preventDefault(); if (showList) onPick(results[idx]); else submit(); }
    else if (e.key === "Escape") setOpen(false);
  };

  const onOptionKey = (e: KeyboardEvent<HTMLLIElement>, i: number) => {
    if (e.key === "ArrowDown") { e.preventDefault(); focusOption(Math.min(i + 1, results.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); if (i === 0) inputRef.current?.focus(); else focusOption(i - 1); }
    else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onPick(results[i]); }
    else if (e.key === "Escape") { e.preventDefault(); setOpen(false); inputRef.current?.focus(); }
  };

  return (
    <Stagger className="flex flex-col gap-8">
      <section aria-label="Look up your fines" className="flex flex-col gap-3">
        <Rise className="flex flex-col gap-2">
          <h1 className="text-amount font-bold">Look up your JP fines</h1>
          <p className="text-base text-muted-foreground">Type your name, then tap it when it shows up.</p>
        </Rise>

        <Rise className="flex flex-col gap-1">
          <label htmlFor={inputId} className="text-base font-semibold">Your name</label>
          <div className="relative">
            <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-muted-foreground">
              <Search className="size-5" aria-hidden="true" />
            </span>
            <Input
              ref={inputRef} id={inputId} role="combobox" aria-expanded={showList} aria-controls={listId} aria-autocomplete="list"
              aria-activedescendant={showList ? `${listId}-${idx}` : undefined}
              aria-invalid={error ? true : undefined} aria-describedby={error ? errorId : undefined}
              placeholder="Start typing, like Jordan" autoComplete="off" autoCapitalize="words" autoCorrect="off" spellCheck={false}
              enterKeyHint="search" inputMode="text" value={query}
              className={"h-12 rounded-xl border-2 border-primary pl-12 text-xl name-cue"}
              onChange={(e) => { setQuery(e.target.value); setOpen(true); setActive(0); setError(null); }}
              onKeyDown={onInputKey}
            />
          </div>
          <AnimatePresence initial={false}>
            {error && (
              <motion.p
                key="err" id={errorId} role="alert" className="text-base font-semibold text-primary"
                initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.2, ease: easeOut }}
              >
                {error}
              </motion.p>
            )}
          </AnimatePresence>
        </Rise>

        <AnimatePresence initial={false}>
          {membersError && (
            <motion.div
              key="members-error" role="alert" className="flex flex-col items-start gap-3 rounded-xl border p-4"
              initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2, ease: easeOut }}
            >
              <p className="flex items-start gap-2 text-base">
                <TriangleAlert className="mt-1 size-4 shrink-0" aria-hidden="true" />
                <span>Couldn’t load the list of names. Check your connection and try again.</span>
              </p>
              <MButton whileTap={TAP} type="button" variant="outline" className="text-base font-semibold transition-colors md:h-11" onClick={onRetryMembers}>
                <RefreshCw aria-hidden="true" /> Try again
              </MButton>
            </motion.div>
          )}
        </AnimatePresence>

        <Expand open={showList}>
          <div className="flex flex-col gap-2 pb-px">
            <p className="text-sm font-semibold">Tap your name</p>
            <ul id={listId} role="listbox" aria-label="Matching names" className="divide-y overflow-hidden rounded-xl border bg-card">
              {results.map((m, i) => (
                <motion.li
                  key={m.id} id={`${listId}-${i}`} role="option" tabIndex={-1} aria-selected={i === idx}
                  initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.2, ease: easeOut, delay: i * 0.035 }}
                  onPointerDown={() => onPrefetch?.(m)} onClick={() => onPick(m)} onKeyDown={(e) => onOptionKey(e, i)} onMouseEnter={() => setActive(i)}
                  className="relative flex min-h-12 cursor-pointer items-center justify-between gap-3 px-4 py-2"
                >
                  {i === idx && (
                    <motion.span layoutId={`${listId}-hl`} transition={snappy} className="absolute inset-0 bg-muted" aria-hidden="true" />
                  )}
                  <span className="relative min-w-0 break-words text-base font-semibold">{m.name}</span>
                  <span className="relative shrink-0 text-sm text-muted-foreground">
                    {m.roll != null ? `Roll #${m.roll}` : m.status === "pledge" ? "Pledge" : ""}
                  </span>
                </motion.li>
              ))}
            </ul>
          </div>
        </Expand>

        <AnimatePresence initial={false}>
          {trimmed !== "" && membersStatus === "loading" && (
            <motion.p
              key="loading" role="status" className="text-base text-muted-foreground"
              initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2, ease: easeOut }}
            >
              Loading names…
            </motion.p>
          )}
          {noMatch && (
            <motion.p
              key="nomatch" role="status" className="text-base text-muted-foreground"
              initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2, ease: easeOut }}
            >
              No one matches “{trimmed}”. Check the spelling, try just your first or last name, or ask the JP Chair if your name is missing.
            </motion.p>
          )}
        </AnimatePresence>

        <Rise>
          <MButton whileTap={TAP} type="button" className="h-12 w-full text-base font-semibold transition-colors md:h-12" onClick={submit}>
            Find my fines
          </MButton>
        </Rise>
      </section>

      <Rise>
        <ol role="list" aria-label="How it works" className="flex flex-col gap-3">
          {STEPS.map((s, i) => (
            <li key={s} className="flex items-center gap-3 text-base">
              <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-sm font-semibold" aria-hidden="true">{i + 1}</span>
              {s}
            </li>
          ))}
        </ol>
      </Rise>

      <Rise>{children}</Rise>
    </Stagger>
  );
}
