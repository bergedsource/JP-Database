# DESIGN.md: how JP site screens look

Read this before building or changing any screen. Each rule has a reason, so you can tell where it stops.
Rules marked **(enforced)** are checked by `node scripts/design-lint.mjs <folder>`; fix the code, never the lint.

Who uses the site: about 95% of brothers open it on a phone, usually from a group-chat link, often in
Snapchat's or Instagram's in-app browser. Most visits are "do I owe anything, and how do I pay it."

## 1. One typeface, four sizes **(enforced)**

- Font: **Figtree** only (loaded with `next/font`; the CSP blocks Google Fonts links). No serif, no mono for UI text.
- Sizes, and only these:
  - `text-sm` 14px: small text (dates, officer, captions)
  - `text-base` 16px: body, table text, buttons, inputs (inputs under 16px make iPhone zoom in)
  - `text-xl` 20px: screen title and card titles
  - `text-amount` 32px: the one thing a screen is for. On a record, the money total. On the start screen,
    the question "Look up your JP fines". One per screen.
- Weights: 400 normal, 600 for titles and labels, 700 only for `text-amount`.
- Hierarchy comes from colour first (`text-muted-foreground` for secondary text), size second.
  Reason: AI screens reach for big bold headings everywhere; a phone screen has room for one loud thing.

## 2. Spacing scale **(enforced)**

- Allowed steps: 0, 4, 8, 12, 16, 24, 32, 48px (Tailwind `0 1 2 3 4 6 8 12`). Use `11` (44px) only for heights/sizes of tap targets.
- No arbitrary values like `p-[18px]` or `mt-5`. If something looks off, move one step up or down.
- Keep labels tight to their inputs (4–8px) and groups apart (24–32px). Proximity shows what belongs together.
- Nested corners: outer radius = inner radius + the padding between them (card `rounded-xl` 14px holding a 4px-padded
  item means the item is `rounded-lg` 10px).

## 3. Colour has to mean something **(enforced: no purple/violet/indigo/pink, no gradients)**

- Accent: **Beaver Orange `#D73F09`** (`primary`). Use it for at most two things per screen: the main action
  (Pay) and money owed. Rare colour is how it stays noticeable.
- Neutrals: the kit's zinc grey steps (`background`, `muted`, `muted-foreground`, `border`). Too loud? One step quieter. Too faint? One step louder.
- OSU secondary colours are status tints only, never decoration: Candela `#FDD26E` (pending),
  Reindeer Moss `#C4D6A4` (dismissed/overturned), Moondust `#C6DAE7` (paid), Seafoam `#B8DDE1` (labor).
- **Red (`danger`) is for social probation only**, because it is the one status with real consequences beyond money.
  Light: `#B42318` (6.57:1 on white), text `#912018` on fill `#FEF3F2`. Dark: `#F97066`, text `#FECDCA` on `#2A1215`.
- Status is never colour alone: always a word, plus an icon where it helps. Reason: colour-blind brothers and bright sunlight.
- Contrast: orange text on white is 4.56:1 (passes). On the dark background it is 4.36:1 (fails for small text),
  so in dark mode orange is a fill with white text, or text 20px+ only.
- Dark mode is supported; check every screen in both. It is switched with a **sliding switch** (sun on the left,
  moon on the right, a round thumb that springs between them; `role="switch"`, 44px tall tap area), not an icon button.
  Saved in localStorage `jp-theme`; first visit follows the phone's setting.

## 4. One icon set **(enforced)**

- **Lucide** only (`lucide-react`, already used by shadcn/ui). No emoji, no hand-drawn SVG icons, no second pack.
- Icon beside text: `size-4` (16px), never bigger than the text. Icon-only button: `size-5` icon inside a 44px button with an `aria-label`.
- Use an icon only where it carries meaning (status, copy, calendar, external link). Not on every heading.

## 5. Words: delete first **(enforced: no `·` middle dots, no typed arrows `→ ← ➜`, no emoji)**

- First pass on any screen is cutting. One heading per card at most. No eyebrow labels above headings,
  no section labels, no "Overview" headers, no text that repeats what a number or table already shows.
- Plain sentences, sentence case, second person ("You owe $35.00."). Money is always `$35.00`.
- Use the bylaw names the chapter uses ("House Clean"); put the section number (`§11-140`) in muted small text.
- Separate things with layout (rows, gaps), not symbols. Use real icons instead of typed arrows.
- Code names are literal: `owedTotal`, `button-hover`, `fineRow`. Not `quietButton`, `heroGlow`, `vibe`.

## 6. Real data, not perfect data

Read the schema (`supabase/`, `lib/types.ts`) before designing. Every screen must handle:
- a 40+ character name, a name with an apostrophe or hyphen, no roll number
- `amount` null ("No amount set"), `fining_officer` null ("No officer listed")
- $0.00 owed, one fine, 12+ fines, only pending fines, only past fines, nothing at all
- social probation, an overdue pending fine, a fine with a long description
- loading, network error, rate limited (429), no next JP posted yet
Fake data in mockups is messy on purpose. Smooth curves and round numbers hide layout bugs.

## 6b. What a record shows

- **Social probation alert** sits first on the record, above the money, and looks unlike every other card (red fill,
  red left edge, `ShieldAlert` icon, red `text-xl` title), because warnings that look like ordinary cards get ignored.
  It says, in short lines: what it means (no chapter social events), why (the bylaw reason with the real amount),
  how to lift it (pay; it comes off automatically once the Treasurer marks it paid) and the $15 fine for breaking it
  (§11-260). No animation beyond the record's normal opening. "Pay by" (not on it yet) is a calmer Candela callout.
- **Fines given (officers only):** "Fines you've given" with active (still pending) on the left and total on the
  right, split by a divider. Hidden for brothers who never fined anyone.
- **No remembered names:** every visit starts at the search. Owner decision 2026-12-19: one less thing to explain.
- Tabs for Owed, Pending and History, with counts.

## 7. Motion: fluid, and always tied to something happening **(enforced: no infinite animations, no blur filters)**

The site should feel alive: things open, slide and settle instead of popping in. Owner's call (2026-12-19).
- Use **Motion** (`motion/react`) with the shared presets in `_shared/motion.tsx` (mockups) so every screen moves
  the same way. Don't invent new curves per component.
- **Opening animations:** a screen's content enters as a short stagger (each block rises 8–12px and fades in,
  40–60ms apart, whole sequence under 500ms). The record opening after a pick, the start screen on first load,
  and tab content changing all use it.
- **Moving parts:** springs for things the user moves or toggles: the dark-mode slider thumb, the active-tab
  highlight, expanding past fines (height animates open and closed), the suggestion list, the sticky pay bar
  sliding up, Copied swapping in. Use layout animations so siblings glide instead of jumping.
- **Numbers:** the owed total may count up once when the record opens (under 600ms).
- Animate only `transform` and `opacity` (and height for expanding lists), because they stay smooth on cheap phones.
  No blur, no animated shadows or filters, no layout thrash.
- **Never:** looping or attention-seeking animation (spinning borders, pulsing, nudging), scroll-triggered reveals,
  or animation that delays a tap from working. One exception: the start screen's name field may play its single
  `name-cue` once on first load, because a brother from a group-chat link must see where to type first.
- **Reduced motion:** wrap pages in `<MotionConfig reducedMotion="user">` and keep the CSS rule; with motion off,
  everything appears instantly and still works.
- Reason: fluid motion makes the site feel finished and shows cause and effect (what opened, what changed);
  loops and blur stutter on cheap phones and are hard on people with vestibular or attention issues.

## 8. Accessibility

- Tap targets at least 44px tall. Everything works with a keyboard alone; focus ring is visible.
- Buttons say what they do ("Pay $35.00 on Venmo", not "Click here"). Links that leave the site say so.
- Form errors appear next to the field, in words, and are announced (`role="alert"`).
- Images (the crest) have alt text; decorative icons are `aria-hidden`.

## 9. Assume a first-time visitor

A brother may have never seen the site and won't read instructions. Every screen must make its first step
obvious without help:
- The start screen does one job: get a name typed. The name field is the biggest, highest-contrast control on it,
  with a visible label, an orange border (it is the main action) and a button that says what happens ("Find my fines").
- Say the steps in plain words where they happen: "Type your name", then "Tap your name" above the suggestion list.
- Nothing else competes above the fold on the start screen. Next JP and other info go below it.
- Every dead end says what to do next (no match, empty field, error).

## 10. Components

- shadcn/ui primitives (Button, Card, Dialog/AlertDialog, Input, Tabs, Skeleton, Sonner) from the vetted kit.
  Copy components in by hand; never run a kit's CLI (some send telemetry). See `ui-resources.md` for vetted kits.
- Confirm before anything hard to undo (AlertDialog; hold-to-confirm for deletes in admin).
- Every list has a designed empty state and a skeleton loading state.
- Show "Last updated" on records (when the data was fetched or last changed).
