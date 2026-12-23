// Shared by the Find leads page and its Companies and People tabs.
import { supabaseClient } from "../supabaseClient";

// The product name, shown in the menu and on the page. The address is /agent, so it survives a rename.
export const AGENT_NAME = "Find leads";

export type Contact = { website: string; email: string; emailKind: "" | "person" | "company"; guess: string; phone: string };

// One group of buyers. `count` is how many companies in our database match its keywords.
export type Campaign = {
  id: number; name: string; why: string; industry: string; keywords: string[]; jobTitles: string[]; count: number | null;
};

const call = async (fn: string, body: Record<string, unknown>) => {
  const { data, error } = await supabaseClient.functions.invoke(fn, { body });
  if (error) {
    // The function's own message is in the response body.
    const detail = await (error as any).context?.json?.().catch(() => null);
    throw new Error(detail?.error || "Lead Finder did not answer. Please try again.");
  }
  return data;
};
export const callFinder = (body: Record<string, unknown>) => call("crm-lead-finder", body);
export const callOutreach = (body: Record<string, unknown>) => call("crm-outreach", body);

export const savedMessage = (r: { inserted: number; skipped: number }) =>
  `${r.inserted} lead${r.inserted === 1 ? "" : "s"} saved${r.skipped ? `, ${r.skipped} already in your CRM` : ""}`;
