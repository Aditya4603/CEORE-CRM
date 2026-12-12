import type { AuthProvider } from "@refinedev/core";
import { supabaseClient } from "./supabaseClient";
import { clearAccountContext, getAccountContext } from "./identity";

export const authProvider: AuthProvider = {
  login: async ({ email, password, providerName }) => {
    // Google (and any OAuth) sign-in: send the user to the provider, then back.
    // The same Supabase project powers the CEORE boardroom, so a Google account
    // used there logs straight into the CRM too.
    if (providerName) {
      clearAccountContext();
      const { error } = await supabaseClient.auth.signInWithOAuth({
        provider: providerName,
        options: { redirectTo: window.location.origin },
      });
      if (error) {
        return { success: false, error };
      }
      // supabase-js redirects the browser to the provider; we just wait for it.
      return { success: true };
    }

    const { data, error } = await supabaseClient.auth.signInWithPassword({
      email,
      password,
    });
    if (error) {
      return { success: false, error };
    }
    if (data?.session) {
      clearAccountContext();
      return { success: true, redirectTo: "/" };
    }
    return {
      success: false,
      error: { name: "Login failed", message: "Invalid email or password" },
    };
  },
  register: async ({ email, password, name }) => {
    const { data, error } = await supabaseClient.auth.signUp({
      email,
      password,
      options: { data: name ? { name } : undefined },
    });
    if (error) {
      return { success: false, error };
    }
    // Supabase hides "email already registered" (to avoid account enumeration) by
    // returning a user with an empty identities array and no session. Surface it
    // clearly instead of a silent no-op.
    if (data?.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
      return {
        success: false,
        error: {
          name: "Email already in use",
          message:
            "An account with this email already exists. Please sign in instead — if you signed up with Google, use Continue with Google.",
        },
      };
    }
    // A DB trigger provisions this user's CRM tenant (crm_users row) on signup.
    if (data?.session) {
      // Email confirmation is off → user is signed in immediately.
      clearAccountContext();
      return { success: true, redirectTo: "/" };
    }
    // Email confirmation is on → ask them to confirm, then log in.
    return {
      success: true,
      redirectTo: "/login",
      successNotification: {
        message: "Account created",
        description: "Check your email to confirm, then sign in.",
      },
    };
  },
  logout: async () => {
    // "local" = this device only. The default signs the user out on every device,
    // and in both the CRM and Tasks, because they share one login.
    const { error } = await supabaseClient.auth.signOut({ scope: "local" });
    clearAccountContext();
    if (error) {
      return { success: false, error };
    }
    return { success: true, redirectTo: "/login" };
  },
  check: async () => {
    const { data } = await supabaseClient.auth.getSession();
    if (data?.session) {
      return { authenticated: true };
    }
    return { authenticated: false, redirectTo: "/login" };
  },
  getPermissions: async () => null,
  getIdentity: async () => {
    const { data } = await supabaseClient.auth.getUser();
    if (!data?.user) return null;
    // Prime the account cache so the first create is already stamped.
    const ctx = await getAccountContext();
    return {
      id: data.user.id,
      name: ctx?.name || data.user.email,
      email: data.user.email,
    };
  },
  onError: async (error) => {
    return { error };
  },
};
