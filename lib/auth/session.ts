import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { createAdminClient } from "@/lib/supabase/admin";

// Server-only. Dashboard sign-in: a signed (HMAC), HTTP-only cookie holding
// the member's id. Every write action calls requireMember()/requireAdmin(),
// which re-read the member from the database — so turning someone's access
// off, or changing their role, takes effect on their very next action.

export const SESSION_COOKIE = "hb_session";
export const SESSION_DAYS = 14;

export type Role = "admin" | "editor";
export type Member = { id: string; name: string; username: string; role: Role };

function secret(): string {
  const s = process.env.DASHBOARD_SESSION_SECRET;
  if (!s || s.length < 32) throw new Error("DASHBOARD_SESSION_SECRET is missing or too short (need 32+ characters).");
  return s;
}

export function signSession(memberId: string): string {
  const payload = Buffer.from(JSON.stringify({ m: memberId, exp: Date.now() + SESSION_DAYS * 864e5 })).toString("base64url");
  return `${payload}.${createHmac("sha256", secret()).update(payload).digest("base64url")}`;
}

function readSession(token: string | undefined): string | null {
  if (!token) return null;
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return null;
  const a = Buffer.from(sig);
  const b = Buffer.from(createHmac("sha256", secret()).update(payload).digest("base64url"));
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const { m, exp } = JSON.parse(Buffer.from(payload, "base64url").toString()) as { m: string; exp: number };
    return exp > Date.now() ? m : null;
  } catch {
    return null;
  }
}

/** The signed-in, still-active member — or null (viewing is open to all). */
export async function currentMember(): Promise<Member | null> {
  const id = readSession((await cookies()).get(SESSION_COOKIE)?.value);
  if (!id) return null;
  const { data } = await createAdminClient()
    .from("dashboard_members")
    .select("id, name, username, role, active")
    .eq("id", id)
    .maybeSingle();
  if (!data || !data.active) return null;
  return { id: data.id, name: data.name, username: data.username, role: data.role as Role };
}

export async function requireMember(): Promise<Member | { error: string }> {
  return (await currentMember()) ?? { error: "Please sign in to make changes." };
}

export async function requireAdmin(): Promise<Member | { error: string }> {
  const m = await currentMember();
  if (!m) return { error: "Please sign in to make changes." };
  return m.role === "admin" ? m : { error: "Only an admin can do this." };
}
