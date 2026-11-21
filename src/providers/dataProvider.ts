// Wraps the Supabase data provider so every new record is automatically
// stamped with the logged-in user's account_id (required by RLS) and, where
// the table has one, owner_id = the current user. Forms never deal with these
// fields — they're injected here, in one place, so it can't be forgotten.
import { dataProvider as supabaseDataProvider } from "@refinedev/supabase";
import type { DataProvider } from "@refinedev/core";
import { supabaseClient } from "../supabaseClient";
import { getAccountContext } from "../identity";

const base = supabaseDataProvider(supabaseClient);

// Tables that carry account_id (RLS tenant key).
const ACCOUNT_RESOURCES = new Set([
  "crm_organizations",
  "crm_contacts",
  "crm_deals",
  "crm_activities",
  "crm_leads",
  "crm_tags",
]);

// Subset that also has an owner_id column.
const OWNER_RESOURCES = new Set([
  "crm_organizations",
  "crm_contacts",
  "crm_deals",
  "crm_activities",
  "crm_leads",
]);

async function stamp(resource: string, variables: any) {
  if (!ACCOUNT_RESOURCES.has(resource)) return variables;
  const ctx = await getAccountContext();
  if (!ctx) return variables;
  const v = { ...(variables ?? {}) };
  if (v.account_id == null) v.account_id = ctx.accountId;
  if (OWNER_RESOURCES.has(resource) && v.owner_id == null) {
    v.owner_id = ctx.userId;
  }
  return v;
}

export const dataProvider: DataProvider = {
  ...base,
  create: async (params) => {
    const variables = await stamp(params.resource, params.variables);
    return base.create({ ...params, variables });
  },
  createMany: async (params: any) => {
    const list = Array.isArray(params.variables) ? params.variables : [];
    const variables = await Promise.all(
      list.map((item: any) => stamp(params.resource, item)),
    );
    return (base as any).createMany({ ...params, variables });
  },
} as DataProvider;
