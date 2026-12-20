"use client";
// "Look up a different name" controls. No underlined link: the top one looks like the start
// screen's search field (same family, so people recognise it as "type a name"), the bottom one is a plain outline button.
import { Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { motion } from "./motion";

const MButton = motion.create(Button);

/** Full-width field-shaped button at the very top of the record. Calls the same handler as every other "search again". */
export function SearchAgain({ onClick }: { onClick: () => void }) {
  return (
    <motion.button
      type="button" onClick={onClick} whileTap={{ scale: 0.98 }} aria-label="Look up a different name"
      className={cn(
        "flex h-12 w-full items-center gap-3 rounded-xl border bg-card px-4 text-left text-base text-muted-foreground transition-colors",
        "hover:bg-muted focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
      )}
    >
      <Search className="size-5 shrink-0" aria-hidden="true" />
      <span className="min-w-0 truncate">Look up a different name</span>
    </motion.button>
  );
}

/** Outline button: end of the record, and the error / rate-limited cards. */
export function SearchAgainButton({ onClick, fullWidth = false }: { onClick: () => void; fullWidth?: boolean }) {
  return (
    <MButton
      whileTap={{ scale: 0.97 }} type="button" variant="outline" onClick={onClick}
      className={cn("text-base font-semibold transition-colors md:h-11", fullWidth && "w-full")}
    >
      <Search className="size-4" aria-hidden="true" /> Search again
    </MButton>
  );
}
