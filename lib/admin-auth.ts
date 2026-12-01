import { createClient } from "@/lib/supabase/server";
import { cookies } from "next/headers";

export type AdminRole = "owner" | "admin" | "root" | null;

/** The database didn't answer the role lookup (as opposed to "not an admin"). */
export class RoleLookupError extends Error {}

const busy = () =>
  new Response(
    JSON.stringify({ error: "The database is busy right now. Wait a minute and try again." }),
    { status: 503 }
  );

/**
 * Get the current logged-in user's role from admin_roles.
 * Returns null if not authenticated or not in admin_roles.
 */
type CurrentRole = { userId: string; role: AdminRole; email: string } | null;

// Most admin routes call requireAuth()/requireOwner() AND getCurrentRole(); each
// used to run its own auth + admin_roles lookup. cookies() is the same object for
// the whole request (and only that request), so key a per-request memo on it.
const roleMemo = new WeakMap<object, Promise<CurrentRole>>();

export async function getCurrentRole(): Promise<CurrentRole> {
  const store = await cookies();
  let p = roleMemo.get(store);
  if (!p) {
    p = lookupRole();
    roleMemo.set(store, p);
  }
  return p;
}

async function lookupRole(): Promise<CurrentRole> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;

  const { data, error } = await supabase
    .from("admin_roles")
    .select("role, email")
    .eq("user_id", user.id)
    .maybeSingle();

  // A slow or out-of-IO database used to surface here as "Forbidden" to real owners.
  if (error) throw new RoleLookupError(error.message);
  if (!data) return null;
  return { userId: user.id, role: data.role as AdminRole, email: data.email };
}

/**
 * Require elevated role. Returns 403 response if not authorized.
 * Usage: const check = await requireOwner(); if (check) return check;
 */
export async function requireOwner(): Promise<Response | null> {
  let current;
  try {
    current = await getCurrentRole();
  } catch (e) {
    if (e instanceof RoleLookupError) return busy();
    throw e;
  }
  if (!current || (current.role !== "owner" && current.role !== "root")) {
    return new Response(JSON.stringify({ error: "Forbidden" }), { status: 403 });
  }
  return null;
}

/**
 * Require any authenticated admin role (owner or admin).
 */
export async function requireAuth(): Promise<Response | null> {
  let current;
  try {
    current = await getCurrentRole();
  } catch (e) {
    if (e instanceof RoleLookupError) return busy();
    throw e;
  }
  if (!current) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 });
  }
  return null;
}
