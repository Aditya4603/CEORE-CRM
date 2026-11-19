// Resolves the logged-in user's CRM identity (their crm_users row) and the
// account_id (tenant) every record must be stamped with. Cached after first
// load; cleared on logout. RLS lets a user read only their own crm_users row.
import { useEffect, useState } from "react";
import { supabaseClient } from "./supabaseClient";

export type AccountContext = {
  userId: string;
  accountId: string;
  name?: string | null;
  email?: string | null;
  role?: string | null;
};

let cached: AccountContext | null = null;
let inflight: Promise<AccountContext | null> | null = null;

export async function getAccountContext(
  force = false,
): Promise<AccountContext | null> {
  if (cached && !force) return cached;
  if (inflight && !force) return inflight;

  inflight = (async () => {
    const { data: authData } = await supabaseClient.auth.getUser();
    const user = authData?.user;
    if (!user) {
      cached = null;
      return null;
    }
    const { data, error } = await supabaseClient
      .from("crm_users")
      .select("account_id, name, email, role")
      .eq("id", user.id)
      .single();

    if (error || !data?.account_id) {
      // Authenticated, but no crm_users row provisioned yet.
      cached = null;
      return null;
    }
    cached = {
      userId: user.id,
      accountId: data.account_id as string,
      name: data.name,
      email: data.email,
      role: data.role,
    };
    return cached;
  })();

  try {
    return await inflight;
  } finally {
    inflight = null;
  }
}

export function clearAccountContext() {
  cached = null;
}

// React hook for components that want to show "who am I" info.
export function useIdentity() {
  const [ctx, setCtx] = useState<AccountContext | null>(cached);
  useEffect(() => {
    let alive = true;
    getAccountContext().then((c) => {
      if (alive) setCtx(c);
    });
    return () => {
      alive = false;
    };
  }, []);
  return ctx;
}
