"use client";
// Dark-mode sliding switch (DESIGN.md section 3): sun on the left, moon on the right, a round thumb that
// springs between them. 44px tall tap area, role="switch". Uses the site's one theme mechanism: <html data-theme>
// (set before paint by the script in app/layout.tsx, shared with app/ThemeToggle.tsx on /admin) and localStorage "jp-theme".
import { useSyncExternalStore } from "react";
import { Moon, Sun } from "lucide-react";
import { motion } from "motion/react";
import { haptic } from "@/lib/haptics";
import { snappy } from "./motion";

type Theme = "light" | "dark";

function subscribe(onChange: () => void) {
  const obs = new MutationObserver(onChange);
  obs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  return () => obs.disconnect();
}
const getTheme = (): Theme => (document.documentElement.dataset.theme === "dark" ? "dark" : "light");

function setTheme(next: Theme) {
  document.documentElement.dataset.theme = next;
  try { localStorage.setItem("jp-theme", next); } catch {}
}

export function ThemeSlider({ className = "" }: { className?: string }) {
  const theme = useSyncExternalStore(subscribe, getTheme, () => "light" as Theme);
  const dark = theme === "dark";
  return (
    <button
      type="button"
      role="switch"
      aria-checked={dark}
      aria-label="Dark mode"
      onClick={() => {
        haptic(8);
        setTheme(dark ? "light" : "dark");
      }}
      className={`group flex h-11 shrink-0 items-center rounded-full outline-none ${className}`}
    >
      <span
        className={`relative flex h-8 w-16 items-center justify-between rounded-full border px-2 transition-colors duration-300 group-focus-visible:ring-4 group-focus-visible:ring-ring/50 ${
          dark ? "border-primary bg-primary" : "border-border bg-muted group-hover:border-primary"
        }`}
      >
        <Sun className={`size-4 ${dark ? "text-primary-foreground" : "opacity-0"}`} aria-hidden />
        <Moon className={`size-4 ${dark ? "opacity-0" : "text-muted-foreground"}`} aria-hidden />
        <motion.span
          initial={false}
          animate={{ x: dark ? 30 : 0 }}
          transition={snappy}
          className="absolute inset-y-0 left-1 my-auto flex size-6 items-center justify-center rounded-full bg-background shadow-sm"
        >
          <motion.span key={theme} initial={{ rotate: -90, scale: 0.5, opacity: 0 }} animate={{ rotate: 0, scale: 1, opacity: 1 }} transition={snappy} className="flex">
            {dark ? <Moon className="size-4 text-primary" aria-hidden /> : <Sun className="size-4 text-primary" aria-hidden />}
          </motion.span>
        </motion.span>
      </span>
    </button>
  );
}
