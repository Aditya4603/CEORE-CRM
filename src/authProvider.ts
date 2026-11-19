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
