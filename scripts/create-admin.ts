/**
 * Creates the first dashboard admin (or resets that person's password) and
 * prints the username + a generated password once. Everyone else is added by
 * an admin from the Team page.
 *
 * Usage:
 *   npx tsx scripts/create-admin.ts "<Full name>"
 */
import { config } from "dotenv";
config({ path: ".env.local" });
import { createAdminClient } from "@/lib/supabase/admin";
import { generatePassword, hashPassword } from "@/lib/auth/password";

async function main() {
  const name = (process.argv[2] ?? "").trim().replace(/\s+/g, " ");
  if (!name) {
    console.error('Usage: npx tsx scripts/create-admin.ts "<Full name>"');
    process.exit(1);
  }
  const username = name.toLowerCase().replace(/[^a-z0-9]+/g, "");
  const password = generatePassword();
  const { error } = await createAdminClient()
    .from("dashboard_members")
    .upsert({ name, username, role: "admin", active: true, password_hash: hashPassword(password) }, { onConflict: "username" });
  if (error) {
    console.error("Failed:", error.message);
    process.exit(1);
  }
  console.log(`Admin ready — sign in at /login\n  Username: ${username}\n  Password: ${password}\n(Change it after signing in: top-right menu → Change password.)`);
}

main();
