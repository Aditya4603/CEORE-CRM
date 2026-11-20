import type { AuthProvider } from "@refinedev/core";
import { supabaseClient } from "./supabaseClient";
import { clearAccountContext, getAccountContext } from "./identity";

export const authProvider: AuthProvider = {
  login: async ({ email, password }) => {
    const { data, error } = await supabaseClient.auth.signInWithPassword({
      email,
      password,
    });
    if (error) {
      return { success: false, error };
    }
    if (data?.session) {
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
    const { error } = await supabaseClient.auth.signOut();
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
