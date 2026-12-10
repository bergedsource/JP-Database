import { revalidateTag } from "next/cache";

// Each brother's public fine list (/api/member-fines/[id]) is cached in Next's data
// cache under his own tag for up to an hour, so repeat lookups don't touch Supabase
// (Nano's disk IO budget is tiny). Every route that writes a fine clears the affected
// brother's tag the moment it succeeds, so he sees the change on his next lookup.
// One tag per brother, never one shared tag: on JP night a shared tag would wipe
// everyone's cache on every decision and cost more reads than it saves.

export const memberFinesTag = (memberId: string) => `member-fines:${memberId}`;

// Whole-table changes (session close, nightly cron, yearly wipe) clear every brother.
export const ALL_FINES_TAG = "member-fines";

export function finesChanged(memberIds: Iterable<string | null | undefined>): void {
  for (const id of new Set(memberIds)) {
    if (!id) continue;
    try {
      revalidateTag(memberFinesTag(id), { expire: 0 });
    } catch {
      // Outside a request (e.g. a script): nothing cached to clear.
    }
  }
}

export function allFinesChanged(): void {
  try {
    revalidateTag(ALL_FINES_TAG, { expire: 0 });
  } catch {}
}
