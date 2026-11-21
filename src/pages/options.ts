// Shared dropdown options + small formatters used across CRM pages.

export const DEAL_STAGES = [
  { label: "Lead", value: "lead" },
  { label: "Qualified", value: "qualified" },
  { label: "Proposal", value: "proposal" },
  { label: "Negotiation", value: "negotiation" },
  { label: "Won", value: "won" },
  { label: "Lost", value: "lost" },
];

export const DEAL_STATUS = [
  { label: "Open", value: "open" },
  { label: "Won", value: "won" },
  { label: "Lost", value: "lost" },
];

export const CONTACT_STATUS = [
  { label: "Lead", value: "lead" },
  { label: "Prospect", value: "prospect" },
  { label: "Customer", value: "customer" },
  { label: "Inactive", value: "inactive" },
];

export const LEAD_STATUS = [
  { label: "New", value: "new" },
  { label: "Contacted", value: "contacted" },
  { label: "Qualified", value: "qualified" },
  { label: "Unqualified", value: "unqualified" },
  { label: "Converted", value: "converted" },
];

export const ACTIVITY_TYPES = [
  { label: "Call", value: "call" },
  { label: "Meeting", value: "meeting" },
  { label: "Email", value: "email" },
  { label: "Task", value: "task" },
  { label: "Note", value: "note" },
];

export const LEAD_SOURCES = [
  { label: "Referral", value: "referral" },
  { label: "Website", value: "website" },
  { label: "Cold outreach", value: "cold_outreach" },
  { label: "Event", value: "event" },
  { label: "Partner", value: "partner" },
  { label: "Other", value: "other" },
];

export const CURRENCIES = [
  { label: "INR ₹", value: "INR" },
  { label: "USD $", value: "USD" },
  { label: "EUR €", value: "EUR" },
];

const STAGE_COLORS: Record<string, string> = {
  lead: "default",
  qualified: "blue",
  proposal: "gold",
  negotiation: "orange",
  won: "green",
  lost: "red",
  open: "blue",
  prospect: "cyan",
  customer: "green",
  inactive: "default",
  // lead statuses
  new: "default",
  contacted: "blue",
  unqualified: "red",
  converted: "green",
};

export const stageColor = (v?: string) =>
  (v && STAGE_COLORS[v]) || "default";

export const labelFor = (
  opts: { label: string; value: string }[],
  v?: string,
) => opts.find((o) => o.value === v)?.label ?? v ?? "—";

export function formatMoney(value?: number | string, currency = "INR") {
  const n = Number(value ?? 0);
  if (Number.isNaN(n)) return "—";
  try {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency,
      maximumFractionDigits: 0,
    }).format(n);
  } catch {
    return `${currency} ${n.toLocaleString("en-IN")}`;
  }
}

export const contactName = (c?: {
  first_name?: string | null;
  last_name?: string | null;
}) =>
  [c?.first_name, c?.last_name].filter(Boolean).join(" ").trim() ||
  "(no name)";
