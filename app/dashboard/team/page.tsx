"use client";

import { LoadingState } from "@/components/Loader";
import { useCallback, useEffect, useState, useTransition } from "react";
import Link from "next/link";
import {
  addMemberAction,
  listTeam,
  resetMemberPasswordAction,
  setMemberActiveAction,
  setMemberRoleAction,
  type TeamMember,
} from "@/app/auth-actions";
import { useMe } from "@/lib/useMe";
import type { Role } from "@/lib/auth/session";
import { Badge } from "@/components/Badge";
import { Table, Th, Td, Tr, EmptyRow, LoadingRow } from "@/components/Table";

// Admin-only: who can make changes in the dashboard. Viewing stays open to
// everyone; members sign in to edit (editors: candidate data; admins: also
// companies and this page). Passwords are generated here and shown once.

const inputClass =
  "rounded-md border border-line-strong bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-accent focus:ring-2 focus:ring-accent-soft";
const btn = "rounded-md border px-2.5 py-1 text-xs font-medium transition-colors disabled:opacity-60";

function formatWhen(iso: string | null): string {
  return iso
    ? new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })
    : "never";
}

export default function TeamPage() {
  const { me, loading: meLoading } = useMe();
  const [team, setTeam] = useState<TeamMember[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [handover, setHandover] = useState<{ name: string; username: string; password: string } | null>(null);
  const [name, setName] = useState("");
  const [role, setRole] = useState<Role>("editor");
  const [pending, startTransition] = useTransition();

  const load = useCallback(async () => {
    const r = await listTeam();
    if ("error" in r) setError(r.error);
    else setTeam(r);
  }, []);
  useEffect(() => {
    if (me?.role === "admin") load();
  }, [me, load]);

  const run = (fn: () => Promise<{ error?: string; username?: string; password?: string }>, who?: string) =>
    startTransition(async () => {
      setError(null);
      const r = await fn();
      if (r.error) return setError(r.error);
      if (r.password && r.username) setHandover({ name: who ?? r.username, username: r.username, password: r.password });
      await load();
    });

  if (meLoading) return <LoadingState lines={3} />;
  if (!me || me.role !== "admin")
    return (
      <p className="text-sm text-ink-secondary">
        Only an admin can manage team access.{" "}
        {!me && (
          <Link href="/login?next=/dashboard/team" className="text-accent hover:underline">
            Sign in
          </Link>
        )}
      </p>
    );

  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const message = handover
    ? `Hi ${handover.name},\n\nYou now have edit access to HireBoard.\nSign in: ${origin}/login\nUsername: ${handover.username}\nPassword: ${handover.password}\n\nPlease change your password after signing in (top-right menu → Change password).`
    : "";

  return (
    <div className="flex max-w-4xl flex-col gap-6">
      <section className="rounded-lg border border-line bg-surface p-5">
        <h2 className="text-base font-semibold text-ink">Add a person</h2>
        <p className="mt-1 text-sm text-ink-secondary">
          Everyone can view the dashboard. People added here can sign in and make changes: <b>Editors</b> update
          candidate data; <b>Admins</b> also create companies and manage this list.
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const who = name.trim();
            run(() => addMemberAction(who, role), who);
            setName("");
          }}
          className="mt-3 flex flex-wrap items-center gap-2"
        >
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name, e.g. Gopichand" required maxLength={60} className={`${inputClass} w-56`} />
          <select value={role} onChange={(e) => setRole(e.target.value as Role)} className={inputClass}>
            <option value="editor">Editor</option>
            <option value="admin">Admin</option>
          </select>
          <button disabled={pending} className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-accent-ink hover:bg-accent-hover disabled:opacity-60">
            Add
          </button>
        </form>
        {handover && (
          <div className="mt-4 rounded-lg border border-accent/40 bg-accent-soft p-4">
            <p className="text-sm font-medium text-ink">Send this to {handover.name} — the password is shown only once.</p>
            <pre className="mt-2 whitespace-pre-wrap rounded-md bg-surface p-3 font-sans text-sm text-ink">{message}</pre>
            <button
              onClick={() => navigator.clipboard.writeText(message)}
              className={`${btn} mt-2 border-line-strong text-ink-secondary hover:text-ink`}
            >
              Copy message
            </button>
          </div>
        )}
        {error && <p className="mt-3 text-sm text-danger">{error}</p>}
      </section>

      <Table>
        <thead>
          <tr>
            <Th>Name</Th>
            <Th>Username</Th>
            <Th>Role</Th>
            <Th>Access</Th>
            <Th>Last sign-in</Th>
            <Th> </Th>
          </tr>
        </thead>
        <tbody>
          {!team ? (
            <LoadingRow colSpan={6} />
          ) : team.length === 0 ? (
            <EmptyRow colSpan={6} />
          ) : (
            team.map((m) => (
              <Tr key={m.id}>
                <Td className="font-medium">
                  {m.name}
                  {m.id === me.id && <span className="ml-1 text-xs text-ink-muted">(you)</span>}
                </Td>
                <Td>{m.username}</Td>
                <Td>
                  <select
                    value={m.role}
                    disabled={pending}
                    onChange={(e) => run(() => setMemberRoleAction(m.id, e.target.value as Role))}
                    className="rounded-md border border-line-strong bg-surface px-2 py-1 text-sm"
                  >
                    <option value="editor">Editor</option>
                    <option value="admin">Admin</option>
                  </select>
                </Td>
                <Td>
                  <Badge tone={m.active ? "success" : "danger"}>{m.active ? "Active" : "Off"}</Badge>
                </Td>
                <Td>{formatWhen(m.lastLoginAt)}</Td>
                <Td>
                  <span className="flex flex-wrap gap-1.5">
                    <button disabled={pending} onClick={() => run(() => resetMemberPasswordAction(m.id), m.name)} className={`${btn} border-line-strong text-ink-secondary hover:text-ink`}>
                      Reset password
                    </button>
                    <button
                      disabled={pending}
                      onClick={() => run(() => setMemberActiveAction(m.id, !m.active))}
                      className={`${btn} ${m.active ? "border-danger/50 text-danger" : "border-success/50 text-success"}`}
                    >
                      {m.active ? "Turn off" : "Turn on"}
                    </button>
                  </span>
                </Td>
              </Tr>
            ))
          )}
        </tbody>
      </Table>
    </div>
  );
}
