"use server";

import { cookies } from "next/headers";
import { createAdminClient } from "@/lib/supabase/admin";
import { SESSION_COOKIE, SESSION_DAYS, currentMember, requireAdmin, requireMember, signSession, type Member, type Role } from "@/lib/auth/session";
import { generatePassword, hashPassword, verifyPassword } from "@/lib/auth/password";

export type FormState = { error?: string; ok?: boolean; message?: string; next?: string };

// ---- Sign in / out / me ----

export async function getMe(): Promise<Member | null> {
  return currentMember();
}

export async function loginAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const username = String(formData.get("username") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  const next = String(formData.get("next") ?? "/dashboard");
  if (!username || !password) return { error: "Enter your username and password." };

  const supabase = createAdminClient();
  const { data: m } = await supabase
    .from("dashboard_members")
    .select("id, password_hash, active")
    .eq("username", username)
    .maybeSingle();
  // One message for every failure, so the form doesn't reveal which part was wrong.
  if (!m || !verifyPassword(password, m.password_hash)) return { error: "Incorrect username or password." };
  if (!m.active) return { error: "Your access has been turned off. Please contact the admin." };

  let token: string;
  try {
    token = signSession(m.id);
  } catch {
    // DASHBOARD_SESSION_SECRET isn't set on this deployment.
    return { error: "Sign-in isn't set up on this site yet. Please contact the admin." };
  }
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_DAYS * 86400,
  });
  await supabase.from("dashboard_members").update({ last_login_at: new Date().toISOString() }).eq("id", m.id);
  // The page does a full load to `next` (not a client redirect), so every
  // component's cached "who am I" starts fresh as the signed-in member.
  return { ok: true, next: next.startsWith("/dashboard") ? next : "/dashboard" };
}

// ---- Local testing only: sign in by name, no password ----
// Requested for checking on localhost (2026-10-12). Hard-disabled outside
// `next dev` (NODE_ENV is "production" in every build/deploy), so it can never
// work on the live site — there, a name alone would let anyone act as admin.

const DEV_ONLY = process.env.NODE_ENV === "development";

export async function listQuickSignIn(): Promise<{ name: string; username: string; role: Role }[]> {
  if (!DEV_ONLY) return [];
  const { data } = await createAdminClient()
    .from("dashboard_members")
    .select("name, username, role")
    .eq("active", true)
    .order("role")
    .order("name");
  return (data ?? []).map((m) => ({ name: m.name, username: m.username, role: m.role as Role }));
}

export async function quickSignInAction(username: string, next: string): Promise<FormState> {
  if (!DEV_ONLY) return { error: "Quick sign-in is only available on a local test copy." };
  const supabase = createAdminClient();
  const { data: m } = await supabase.from("dashboard_members").select("id, active").eq("username", username).maybeSingle();
  if (!m || !m.active) return { error: "That person doesn't have access." };
  (await cookies()).set(SESSION_COOKIE, signSession(m.id), { httpOnly: true, sameSite: "lax", path: "/", maxAge: SESSION_DAYS * 86400 });
  await supabase.from("dashboard_members").update({ last_login_at: new Date().toISOString() }).eq("id", m.id);
  return { ok: true, next: next.startsWith("/dashboard") ? next : "/dashboard" };
}

export async function logoutAction() {
  (await cookies()).delete({ name: SESSION_COOKIE, path: "/" });
}

export async function changePasswordAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const me = await requireMember();
  if ("error" in me) return me;
  const current = String(formData.get("current") ?? "");
  const next = String(formData.get("next") ?? "");
  if (next.length < 8) return { error: "Use at least 8 characters for the new password." };
  const supabase = createAdminClient();
  const { data } = await supabase.from("dashboard_members").select("password_hash").eq("id", me.id).single();
  if (!data || !verifyPassword(current, data.password_hash)) return { error: "Your current password is incorrect." };
  await supabase.from("dashboard_members").update({ password_hash: hashPassword(next) }).eq("id", me.id);
  return { ok: true, message: "Password changed." };
}

// ---- Team (admin only) ----

export type TeamMember = { id: string; name: string; username: string; role: Role; active: boolean; lastLoginAt: string | null };

export async function listTeam(): Promise<TeamMember[] | { error: string }> {
  const admin = await requireAdmin();
  if ("error" in admin) return admin;
  const { data } = await createAdminClient()
    .from("dashboard_members")
    .select("id, name, username, role, active, last_login_at")
    .order("role")
    .order("name");
  return (data ?? []).map((m) => ({
    id: m.id,
    name: m.name,
    username: m.username,
    role: m.role as Role,
    active: m.active,
    lastLoginAt: m.last_login_at,
  }));
}

/** Names of active members — for "assigned recruiter" pickers. Not secret. */
export async function listMemberNames(): Promise<string[]> {
  const { data } = await createAdminClient().from("dashboard_members").select("name").eq("active", true).order("name");
  return (data ?? []).map((m) => m.name);
}

function usernameFor(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "").slice(0, 30);
}

/** Adds a member; the generated password is returned once to hand over. */
export async function addMemberAction(name: string, role: Role): Promise<{ error?: string; username?: string; password?: string }> {
  const admin = await requireAdmin();
  if ("error" in admin) return admin;
  const clean = name.trim().replace(/\s+/g, " ");
  if (!clean || clean.length > 60) return { error: "Enter a name." };
  if (role !== "admin" && role !== "editor") return { error: "Choose a role." };
  const username = usernameFor(clean);
  if (!username) return { error: "Use letters or numbers in the name." };
  const password = generatePassword();
  const { error } = await createAdminClient()
    .from("dashboard_members")
    .insert({ name: clean, username, role, password_hash: hashPassword(password) });
  if (error) return { error: error.message.includes("duplicate") ? `${clean} (or username "${username}") already exists.` : "Couldn't add the member." };
  return { username, password };
}

export async function resetMemberPasswordAction(id: string): Promise<{ error?: string; username?: string; password?: string }> {
  const admin = await requireAdmin();
  if ("error" in admin) return admin;
  const password = generatePassword();
  const { data, error } = await createAdminClient()
    .from("dashboard_members")
    .update({ password_hash: hashPassword(password) })
    .eq("id", id)
    .select("username")
    .single();
  if (error || !data) return { error: "Couldn't reset the password." };
  return { username: data.username, password };
}

/** Keeps at least one active admin, so the team can't lock itself out. */
async function wouldRemoveLastAdmin(id: string): Promise<boolean> {
  const { data } = await createAdminClient().from("dashboard_members").select("id").eq("role", "admin").eq("active", true);
  return (data ?? []).length === 1 && data![0].id === id;
}

export async function setMemberActiveAction(id: string, active: boolean): Promise<{ error?: string }> {
  const admin = await requireAdmin();
  if ("error" in admin) return admin;
  if (!active && (await wouldRemoveLastAdmin(id))) return { error: "You can't turn off the only admin." };
  const { error } = await createAdminClient().from("dashboard_members").update({ active }).eq("id", id);
  return error ? { error: "Couldn't update access." } : {};
}

export async function setMemberRoleAction(id: string, role: Role): Promise<{ error?: string }> {
  const admin = await requireAdmin();
  if ("error" in admin) return admin;
  if (role !== "admin" && role !== "editor") return { error: "Choose a role." };
  if (role === "editor" && (await wouldRemoveLastAdmin(id))) return { error: "You can't remove the only admin." };
  const { error } = await createAdminClient().from("dashboard_members").update({ role }).eq("id", id);
  return error ? { error: "Couldn't change the role." } : {};
}
