import { getCurrentRole } from "@/lib/admin-auth";
import { createServiceClient } from "@/lib/supabase/service";
import { isRateLimited, getIP, adminLimiter } from "@/lib/rate-limit";
import { NextRequest, NextResponse } from "next/server";
import { finesChanged } from "@/lib/fines-cache";

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  // Destructive write — rate-limit like the other admin mutation routes.
  if (await isRateLimited(adminLimiter, getIP(req))) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  }

  const current = await getCurrentRole();
  if (!current) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  const { amount } = await req.json();

  let newAmount: number | null = null;
  if (amount != null && amount !== "") {
    const parsed = parseFloat(amount);
    if (!isFinite(parsed) || parsed < 0 || parsed > 10000) {
      return NextResponse.json({ error: "Amount must be between $0 and $10,000" }, { status: 400 });
    }
    newAmount = Math.round(parsed * 100) / 100;
  }

  const service = createServiceClient();

  if (current.role !== "owner" && current.role !== "root") {
    const { data: fine } = await service
      .from("fines")
      .select("created_by_user_id, status")
      .eq("id", id)
      .single();

    if (!fine || fine.created_by_user_id !== current.userId) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    // Admins may only adjust their own fines while they're still pending.
    if (fine.status !== "pending") {
      return NextResponse.json({ error: "Only pending fines can be changed" }, { status: 403 });
    }
  }

  const { data: fine } = await service
    .from("fines")
    .select("fine_type, member_id, members(name)")
    .eq("id", id)
    .single();

  const { error } = await service.from("fines").update({ amount: newAmount }).eq("id", id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  if (fine) {
    const memberName = (fine as unknown as { members?: { name: string } }).members?.name ?? "Unknown";
    const table = current.role === "root" ? "system_events" : "audit_logs";
    await service.from(table).insert({
      admin_email: current.email,
      action: "Adjusted Fine Amount",
      details: `${memberName} — ${fine.fine_type}: amount changed to ${newAmount != null ? `$${newAmount.toFixed(2)}` : "none"}`,
    });
  }

  finesChanged([fine?.member_id]);
  return NextResponse.json({ success: true });
}
