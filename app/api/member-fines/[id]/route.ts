import { createServiceClient } from "@/lib/supabase/service";
import { NextRequest, NextResponse } from "next/server";
import { isRateLimited, getIP, publicLimiter } from "@/lib/rate-limit";
import { unstable_cache } from "next/cache";
import { ALL_FINES_TAG, memberFinesTag } from "@/lib/fines-cache";

const COLUMNS =
  "id, member_id, fine_type, description, amount, status, term, date_issued, date_resolved, fining_officer, created_at";

// Cached per brother for up to an hour; any fine write for him clears it at once
// (lib/fines-cache.ts). A failed read throws, so errors are never cached.
// Reads the curated `public_member_fines` view (see migration_public_read_views
// .sql). The view has no `notes` column, so that private field is unreachable
// here regardless of the select.
function cachedFines(id: string) {
  return unstable_cache(
    async () => {
      const { data, error } = await createServiceClient()
        .from("public_member_fines")
        .select(COLUMNS)
        .eq("member_id", id)
        .order("date_issued", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
    ["member-fines", id],
    { tags: [memberFinesTag(id), ALL_FINES_TAG], revalidate: 3600 },
  )();
}

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  if (await isRateLimited(publicLimiter, getIP(_req))) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  }

  const { id } = await params;
  if (!id) return NextResponse.json([], { status: 400 });

  try {
    const data = await cachedFines(id);
    // No CDN caching: the CDN can't be cleared when a fine changes; the data cache can.
    return NextResponse.json(data, { headers: { "Cache-Control": "private, no-cache" } });
  } catch {
    return NextResponse.json([], { status: 500 });
  }
}
