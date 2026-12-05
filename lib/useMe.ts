"use client";

import { useEffect, useState } from "react";
import { getMe } from "@/app/auth-actions";
import type { Member } from "@/lib/auth/session";

// Who's signed in, for showing/hiding edit controls. Fetched once per page
// load and shared by every component; the server still checks the role on
// every write, so this is only about what the UI offers.
let cached: Promise<Member | null> | null = null;

export function useMe(): { me: Member | null; loading: boolean } {
  const [state, setState] = useState<{ me: Member | null; loading: boolean }>({ me: null, loading: true });
  useEffect(() => {
    cached ??= getMe();
    let alive = true;
    cached.then((me) => alive && setState({ me, loading: false }));
    return () => {
      alive = false;
    };
  }, []);
  return state;
}
