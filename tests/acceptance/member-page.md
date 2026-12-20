# Member page: acceptance checklist

What "done" means for the redesigned member page (`app/page.tsx`, `app/_member/`). Written before review.
Do not edit this to make a change pass. Check every item on the Vercel preview at 375px wide, in light and dark.
API-level checks are automated in `member-page.api.mjs`.

## Start screen
- [ ] "Look up your JP fines" is the biggest text; the name field has a visible "Your name" label and an orange border.
- [ ] The field's orange ring plays once on load and never loops.
- [ ] Typing a name with a typo (e.g. a first name with one wrong letter) still lists the right brother under "Tap your name".
- [ ] "Find my fines" with an empty field says "Type your name first."
- [ ] A name that matches nobody shows the no-match help, not an empty list.
- [ ] There is no "Welcome back" card and no remembered brother.

## Record
- [ ] Picking a name opens the record with the rising stagger, and the owed total counts up once.
- [ ] Totals are right: owed = sum of upheld amounts only; pending is never counted as owed; fines with no amount say "No amount set".
- [ ] Social probation (owed over $20, or an owed fine older than 14 days): the red alert is first on the record, above the money,
      and says no social events, the reason with the amount and §10-270, how it lifts, and the $15 fine (§11-260).
- [ ] Under the limit with an owed fine: the calmer yellow "Pay by" note instead, no red.
- [ ] An officer sees "Fines you've given" with active on the left and total on the right; a non-officer sees nothing there.
- [ ] Owed, Pending and History tabs show counts, open on the first non-empty tab, and slide.
- [ ] Pay buttons open Venmo / Cash App with the owed amount filled in, in a new tab.
- [ ] Copy buttons copy the handle and show "Copied".
- [ ] Next JP shows the real date, or the not-scheduled copy when none is posted. Add to calendar downloads an .ics.
- [ ] On a phone, the sticky pay bar is hidden while the in-card pay button is on screen and slides up after scrolling past it.

## Look up a different name
- [ ] The search-style bar at the top and "Search again" at the bottom both run the same transition: the record fades and
      drops out, the start screen staggers back in, the name field gets focus.
- [ ] No underlined text buttons anywhere on the page.

## Errors
- [ ] A failed fines request shows "Couldn't load your fines" with Try again and Search again. Never "No fines on record".
- [ ] A 429 shows the "Too many lookups" card. The page never crashes or goes blank.

## Everywhere
- [ ] Dark mode is the sliding switch; switching it on the member page also applies on /admin (shared `data-theme`).
- [ ] No horizontal scroll at 375px, including the 40+ character names.
- [ ] /admin still loads and looks unchanged.
- [ ] No console errors on load or during the flow.
