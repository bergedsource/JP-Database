import { createServiceClient } from "@/lib/supabase/service";
import { NextRequest, NextResponse } from "next/server";
import { isRateLimited, getIP, statsLimiter } from "@/lib/rate-limit";
import { unstable_cache } from "next/cache";
import { ALL_FINES_TAG } from "@/lib/fines-cache";

// "Fines you've given" on the member page: how many fines this brother has written as a
// fining officer (total) and how many of those are still pending at JP (active).
// fines.fining_officer is free text, matched case-insensitively against his roster name.
// Reads only the public views (no notes). Cached 5 minutes per brother: an officer's counts
// change when OTHER brothers' fines change, so the per-brother fines tag can't clear it;
// table-wide writes still clear it through ALL_FINES_TAG. Two head-only count queries on a
// small table, at most once per brother per 5 minutes, keeps Nano disk IO negligible.

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Names with LIKE wildcards are refused below; this is a second guard.
const literal = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

export type OfficerStats = { active: number; total: number } | null;

function cachedStats(id: string) {
  return unstable_cache(
    async (): Promise<OfficerStats> => {
      const service = createServiceClient();
      const { data: member, error: memberError } = await service
        .from("public_members").select("name").eq("id", id).maybeSingle();
      if (memberError) throw memberError;
      const name = member?.name?.trim();
      // PostgREST treats * (and % _) in ilike values as wildcards. Real names never contain them,
      // so refuse rather than risk matching other officers' fines.
      if (!name || /[*%_\\]/.test(name)) return null;

      const base = () => service.from("public_member_fines")
        .select("id", { count: "exact", head: true })
        .ilike("fining_officer", literal(name));
      const [total, active] = await Promise.all([base(), base().eq("status", "pending")]);
      if (total.error) throw total.error;
      if (active.error) throw active.error;
      const t = total.count ?? 0;
      return t > 0 ? { active: active.count ?? 0, total: t } : null;
    },
    ["officer-stats", id],
    { tags: [ALL_FINES_TAG], revalidate: 300 },
  )();
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (await isRateLimited(statsLimiter, getIP(req))) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  }
  const { id } = await params;
  if (!id || !UUID_RE.test(id)) return NextResponse.json({ error: "Bad member id" }, { status: 400 });

  try {
    const stats = await cachedStats(id);
    return NextResponse.json({ stats }, { headers: { "Cache-Control": "private, no-cache" } });
  } catch {
    return NextResponse.json({ error: "Something went wrong. Try again." }, { status: 500 });
  }
}
