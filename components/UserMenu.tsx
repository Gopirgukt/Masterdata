"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { logoutAction } from "@/app/auth-actions";
import { useMe } from "@/lib/useMe";

/** Top-bar sign-in state: "Sign in" when viewing anonymously, otherwise the
 * member's name + role with Change password / Team (admin) / Sign out. */
export function UserMenu() {
  const { me, loading } = useMe();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const pathname = usePathname();

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  if (loading) return <span className="h-8 w-16" />;
  if (!me) {
    return (
      <Link
        href={`/login?next=${encodeURIComponent(pathname)}`}
        className="rounded-md bg-accent px-3 py-1.5 text-xs font-medium text-accent-ink hover:bg-accent-hover"
      >
        Sign in
      </Link>
    );
  }
  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex items-center gap-2 rounded-md border border-line-strong px-2.5 py-1.5 text-xs text-ink hover:border-ink-muted"
      >
        <span className="flex h-5 w-5 items-center justify-center rounded-full bg-accent text-[10px] font-semibold text-accent-ink">
          {me.name.slice(0, 1).toUpperCase()}
        </span>
        <span className="hidden max-w-[8rem] truncate sm:inline">{me.name}</span>
        <span className="hidden text-ink-muted sm:inline">· {me.role === "admin" ? "Admin" : "Editor"}</span>
      </button>
      {open && (
        <div className="absolute right-0 z-50 mt-1 w-48 rounded-lg border border-line bg-surface py-1 text-sm shadow-lg">
          <div className="border-b border-line px-3 py-2 text-xs text-ink-secondary sm:hidden">
            {me.name} · {me.role === "admin" ? "Admin" : "Editor"}
          </div>
          <Link href="/dashboard/account" onClick={() => setOpen(false)} className="block px-3 py-2 text-ink hover:bg-surface-hover">
            Change password
          </Link>
          {me.role === "admin" && (
            <Link href="/dashboard/team" onClick={() => setOpen(false)} className="block px-3 py-2 text-ink hover:bg-surface-hover">
              Team &amp; access
            </Link>
          )}
          <button
            onClick={async () => {
              await logoutAction();
              // A full load on purpose (not router.push): every component's
              // cached "who am I" must start fresh as signed out.
              // eslint-disable-next-line @next/next/no-location-assign-relative-destination
              window.location.assign("/dashboard");
            }}
            className="block w-full px-3 py-2 text-left text-danger hover:bg-surface-hover"
          >
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}
