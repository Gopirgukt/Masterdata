"use client";

import { Suspense, useActionState, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { listQuickSignIn, loginAction, quickSignInAction, type FormState } from "@/app/auth-actions";

const inputClass =
  "w-full rounded-md border border-line-strong bg-surface px-3 py-2 text-sm text-ink outline-none transition-colors hover:border-ink-muted focus:border-accent focus:ring-2 focus:ring-accent-soft";

/** Local testing only — the server returns no names (and refuses the action)
 * outside `next dev`, so this renders nothing on the live site. */
function QuickSignIn({ next }: { next: string }) {
  const [people, setPeople] = useState<{ name: string; username: string; role: string }[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    listQuickSignIn().then(setPeople);
  }, []);
  if (people.length === 0) return null;
  return (
    <div className="mt-5 border-t border-line pt-4">
      <p className="text-xs font-medium text-ink-secondary">Quick sign-in — local testing only (off on the live site)</p>
      <div className="mt-2 flex flex-wrap gap-2">
        {people.map((p) => (
          <button
            key={p.username}
            disabled={!!busy}
            onClick={async () => {
              setBusy(p.username);
              setError(null);
              const r = await quickSignInAction(p.username, next);
              if (r.ok && r.next) window.location.assign(r.next);
              else {
                setError(r.error ?? "Couldn't sign in.");
                setBusy(null);
              }
            }}
            className="rounded-full border border-line-strong px-3 py-1 text-sm text-ink hover:border-accent hover:text-accent disabled:opacity-60"
          >
            {busy === p.username ? "Signing in…" : p.name}
            <span className="ml-1 text-xs text-ink-muted">{p.role === "admin" ? "Admin" : "Editor"}</span>
          </button>
        ))}
      </div>
      {error && <p className="mt-2 text-sm text-danger">{error}</p>}
    </div>
  );
}

function LoginForm() {
  const next = useSearchParams().get("next") ?? "/dashboard";
  const [state, action, pending] = useActionState<FormState, FormData>(loginAction, {});
  useEffect(() => {
    if (state.ok && state.next) window.location.assign(state.next); // full load — see loginAction
  }, [state]);
  return (
    <main className="flex min-h-dvh items-center justify-center bg-page px-4 py-10">
      <div className="w-full max-w-sm rounded-xl border border-line bg-surface p-6 shadow-sm">
        <div className="mb-6 flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-md bg-accent text-sm font-semibold text-accent-ink">H</span>
          <div>
            <div className="text-sm font-semibold text-ink">HireBoard</div>
            <div className="text-xs text-ink-secondary">Sign in to make changes</div>
          </div>
        </div>
        <form action={action} className="flex flex-col gap-4">
          <input type="hidden" name="next" value={next} />
          <label className="flex flex-col gap-1.5 text-sm text-ink-secondary">
            Username
            <input name="username" autoComplete="username" required className={inputClass} />
          </label>
          <label className="flex flex-col gap-1.5 text-sm text-ink-secondary">
            Password
            <input name="password" type="password" autoComplete="current-password" required className={inputClass} />
          </label>
          {state.error && (
            <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">
              {state.error}
            </p>
          )}
          <button
            type="submit"
            disabled={pending}
            className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-accent-ink hover:bg-accent-hover disabled:opacity-60"
          >
            {pending || state.ok ? "Signing in…" : "Sign in"}
          </button>
        </form>
        <QuickSignIn next={next} />
        <p className="mt-4 text-center text-xs text-ink-secondary">
          Just looking? <Link href="/dashboard" className="text-accent hover:underline">View the dashboard</Link> — no sign-in
          needed.
        </p>
      </div>
    </main>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}
