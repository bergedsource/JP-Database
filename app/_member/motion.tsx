"use client";
// Shared motion presets for the member page (DESIGN.md section 7).
// Every block moves the same way. Transform/opacity (and height for Expand) only.
import { useEffect, type ReactNode } from "react";
import {
  AnimatePresence, MotionConfig, animate, motion, useMotionValue, useReducedMotion, useTransform,
  type Transition, type Variants,
} from "motion/react";

/** Snappy spring for things the user moves or toggles (slider thumb, tab highlight, pay bar). */
export const snappy: Transition = { type: "spring", stiffness: 520, damping: 36, mass: 0.7 };
/** Softer spring for panels and lists that open. */
export const soft: Transition = { type: "spring", stiffness: 300, damping: 32 };
/** Ease-out curve for fades and rises. */
export const easeOut = [0.22, 1, 0.36, 1] as const;

/** Parent of an opening sequence: children rise in 50ms apart. */
export const staggerParent: Variants = {
  hidden: {},
  show: { transition: { staggerChildren: 0.05, delayChildren: 0.03 } },
};
/** One block of an opening sequence: rises 10px and fades in. */
export const riseChild: Variants = {
  hidden: { opacity: 0, y: 10 },
  show: { opacity: 1, y: 0, transition: { duration: 0.32, ease: easeOut } },
};

/** Wrap each page once. Turns every Motion animation off when the phone asks for reduced motion. */
export function MotionRoot({ children }: { children: ReactNode }) {
  return <MotionConfig reducedMotion="user" transition={soft}>{children}</MotionConfig>;
}

/**
 * Opening sequence. Change `replayKey` (for example the picked brother's id) to play it again.
 * Put <Rise> blocks directly inside.
 */
export function Stagger({ children, className, replayKey }: { children: ReactNode; className?: string; replayKey?: string }) {
  return (
    <motion.div key={replayKey} variants={staggerParent} initial="hidden" animate="show" className={className}>
      {children}
    </motion.div>
  );
}

/** One block inside <Stagger>. */
export function Rise({ children, className, as = "div" }: { children: ReactNode; className?: string; as?: "div" | "section" | "li" }) {
  const Tag = as === "section" ? motion.section : as === "li" ? motion.li : motion.div;
  return <Tag variants={riseChild} className={className}>{children}</Tag>;
}

/** Height-animated open/close (past fines, suggestion list). Content unmounts when closed. */
export function Expand({ open, children, className, id }: { open: boolean; children: ReactNode; className?: string; id?: string }) {
  return (
    <AnimatePresence initial={false}>
      {open && (
        <motion.div
          id={id}
          key="expand"
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: "auto", opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
          transition={{ height: soft, opacity: { duration: 0.18 } }}
          style={{ overflow: "hidden" }}
          className={className}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/** Swaps between two pieces of content with a quick cross-fade and slide ("Copy" / "Copied"). */
export function Swap({ id, children, className }: { id: string; children: ReactNode; className?: string }) {
  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.span
        key={id}
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -6 }}
        transition={{ duration: 0.15, ease: easeOut }}
        className={className}
      >
        {children}
      </motion.span>
    </AnimatePresence>
  );
}

/** Counts a money amount up from 0 once when it first shows (under 600ms). Static with reduced motion. */
export function CountUp({ value, format }: { value: number; format: (n: number) => string }) {
  const reduce = useReducedMotion();
  const mv = useMotionValue(reduce ? value : 0);
  const text = useTransform(mv, (v) => format(v));
  useEffect(() => {
    if (reduce) { mv.set(value); return; }
    const controls = animate(mv, value, { duration: 0.55, ease: easeOut });
    return () => controls.stop();
  }, [value, reduce, mv]);
  // The counting number is hidden from screen readers; they get the final amount once.
  return (
    <>
      <motion.span aria-hidden="true">{text}</motion.span>
      <span className="sr-only">{format(value)}</span>
    </>
  );
}

export { AnimatePresence, motion };
