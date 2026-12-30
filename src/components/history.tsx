// Change history (crm_audit_log): a "History" timeline on every record and
// helpers shared with Settings → Audit log. The log is written by database
// triggers, so it covers screens, imports, webhooks and API calls alike.
import { useMemo } from "react";
import { useList } from "@refinedev/core";
import { Empty, Spin, Tag, Timeline, Typography } from "antd";
import dayjs from "dayjs";
import { useMembers, usePipelines, type FieldDef } from "./fieldForm";
import { labelFor } from "../pages/options";

const { Text } = Typography;

export const TABLE_LABELS: Record<string, string> = {
  crm_leads: "Lead",
  crm_contacts: "Contact",
  crm_organizations: "Company",
  crm_deals: "Deal",
  crm_activities: "Activity",
  crm_fields: "Field",
  crm_pipelines: "Pipeline",
  crm_users: "User",
};
export const SHOW_PATH: Record<string, string> = {
  crm_leads: "/leads/show/",
  crm_contacts: "/contacts/show/",
  crm_organizations: "/organizations/show/",
  crm_deals: "/deals/show/",
};
export const ACTION_TAG: Record<string, { color: string; label: string }> = {
  insert: { color: "green", label: "Created" },
  update: { color: "blue", label: "Changed" },
  delete: { color: "red", label: "Deleted" },
  restore: { color: "purple", label: "Restored" },
};

// Columns that are bookkeeping, not something a person changed.
const HIDDEN = new Set(["id", "account_id", "created_at", "updated_at", "custom_fields"]);

// Labels and types of every field, by table, so history reads "Lead Status: New → Contacted".
export function useFieldCatalog() {
  const { result: mods } = useList({ resource: "crm_modules", pagination: { pageSize: 100 } });
  const { result: flds } = useList<FieldDef>({ resource: "crm_fields", pagination: { pageSize: 5000 } });
  return useMemo(() => {
    const tableOf = new Map(((mods?.data as any[]) || []).map((m) => [m.id, m.table_name]));
    const byKey = new Map<string, FieldDef>();
    ((flds?.data as any[]) || []).forEach((f) => {
      const t = tableOf.get(f.module_id);
      if (t) byKey.set(`${t}|${f.is_system ? f.api_name : `custom_fields.${f.api_name}`}`, f);
    });
    return (table: string, key: string) => byKey.get(`${table}|${key}`);
  }, [mods?.data, flds?.data]);
}

const pretty = (key: string) =>
  key.replace(/^custom_fields\./, "").replace(/^cf_/, "").replace(/_id$/, "").replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

export function useFormatChange() {
  const catalog = useFieldCatalog();
  const members = useMembers();
  const { pipelines } = usePipelines();
  return (table: string, key: string, v: any) => {
    const f = catalog(table, key);
    const label = f?.label ?? pretty(key);
    let text: string;
    if (v === null || v === undefined || v === "" || (key === "tags" && !v.length)) text = "empty";
    else if (typeof v === "boolean") text = v ? "Yes" : "No";
    else if (f?.field_type === "picklist") text = String(labelFor(Array.isArray(f.options) ? f.options : [], v));
    else if (f?.field_type === "multiselect" && Array.isArray(v))
      text = v.map((x) => labelFor(Array.isArray(f.options) ? f.options : [], x)).join(", ");
    else if (f?.field_type === "user" || key === "owner_id") text = members.find((m) => m.value === v)?.label ?? "another user";
    else if (key === "pipeline_id") text = pipelines.find((p) => p.id === v)?.name ?? "a deleted pipeline";
    else if (key === "tags") text = v.join(", ");
    else if (typeof v === "object") text = JSON.stringify(v);
    else text = String(v);
    if (text.length > 120) text = `${text.slice(0, 117)}…`;
    return { label, text };
  };
}

export const ChangeList = ({ table, changes }: { table: string; changes: Record<string, { old: any; new: any }> }) => {
  const fmt = useFormatChange();
  const keys = Object.keys(changes || {}).filter((k) => !HIDDEN.has(k));
  if (!keys.length) return null;
  return (
    <div>
      {keys.map((k) => {
        const o = fmt(table, k, changes[k].old);
        const n = fmt(table, k, changes[k].new);
        return (
          <div key={k} style={{ fontSize: 13 }}>
            <Text strong>{o.label}:</Text> <Text delete type="secondary">{o.text}</Text> → <Text>{n.text}</Text>
          </div>
        );
      })}
    </div>
  );
};

export const useWho = () => {
  const members = useMembers();
  return (id?: string | null) => (id ? members.find((m) => m.value === id)?.label ?? "A former user" : "System / webhook");
};

// Timeline for one record.
export const RecordHistory = ({ table, id }: { table: string; id?: string }) => {
  const who = useWho();
  const { result, query } = useList({
    resource: "crm_audit_log",
    filters: [
      { field: "table_name", operator: "eq", value: table },
      { field: "record_id", operator: "eq", value: id },
    ],
    sorters: [{ field: "changed_at", order: "desc" }],
    pagination: { pageSize: 200 },
    queryOptions: { enabled: !!id },
  });
  const rows = (result?.data as any[]) || [];
  if (query.isLoading) return <Spin />;
  if (!rows.length) return <Empty description="No history yet. Changes made from now on appear here." />;
  return (
    <Timeline
      style={{ marginTop: 12 }}
      items={rows.map((r) => ({
        color: ACTION_TAG[r.action]?.color,
        children: (
          <div>
            <div>
              <Tag color={ACTION_TAG[r.action]?.color}>{ACTION_TAG[r.action]?.label ?? r.action}</Tag>
              <Text strong>{who(r.changed_by)}</Text>
              <Text type="secondary"> · {dayjs(r.changed_at).format("DD MMM YYYY, HH:mm")}</Text>
            </div>
            {r.action === "update" ? <ChangeList table={table} changes={r.changes} /> : null}
          </div>
        ),
      }))}
    />
  );
};
