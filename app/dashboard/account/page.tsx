"use client";

import { LoadingState } from "@/components/Loader";
import { useActionState } from "react";
import Link from "next/link";
import { changePasswordAction, type FormState } from "@/app/auth-actions";
import { useMe } from "@/lib/useMe";

const inputClass =
  "w-full rounded-md border border-line-strong bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-accent focus:ring-2 focus:ring-accent-soft";

export default function AccountPage() {
  const { me, loading } = useMe();
  const [state, action, pending] = useActionState<FormState, FormData>(changePasswordAction, {});

  if (loading) return <LoadingState lines={3} />;
  if (!me)
    return (
      <p className="text-sm text-ink-secondary">
        <Link href="/login?next=/dashboard/account" className="text-accent hover:underline">Sign in</Link> to change your password.
      </p>
    );

  return (
    <div className="max-w-sm rounded-lg border border-line bg-surface p-5">
      <h2 className="text-base font-semibold text-ink">Change password</h2>
      <p className="mt-1 text-sm text-ink-secondary">
        Signed in as <span className="text-ink">{me.name}</span> ({me.username}).
      </p>
      <form action={action} className="mt-4 flex flex-col gap-3">
        <label className="flex flex-col gap-1.5 text-sm text-ink-secondary">
          Current password
          <input name="current" type="password" autoComplete="current-password" required className={inputClass} />
        </label>
        <label className="flex flex-col gap-1.5 text-sm text-ink-secondary">
          New password (8+ characters)
          <input name="next" type="password" autoComplete="new-password" minLength={8} required className={inputClass} />
        </label>
        {state.error && <p className="text-sm text-danger">{state.error}</p>}
        {state.ok && <p className="text-sm text-success">{state.message}</p>}
        <button
          disabled={pending}
          className="self-start rounded-md bg-accent px-4 py-2 text-sm font-medium text-accent-ink hover:bg-accent-hover disabled:opacity-60"
        >
          {pending ? "Saving…" : "Change password"}
        </button>
      </form>
    </div>
  );
}
