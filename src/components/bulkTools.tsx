// Bulk tools for module lists: act on selected rows or on every record that
// matches the current view (e.g. all 39k imported leads), and export to CSV.
// The database decides what is allowed (crm_bulk.sql + roles): a sales rep can
// never bulk-change or export records they could not see one by one.
import { useState } from "react";
import type { CrudFilter, CrudSort } from "@refinedev/core";
import { App, Button, Dropdown, Input, Modal, Select, Space, Typography } from "antd";
import { DeleteOutlined, DownloadOutlined, DownOutlined, EditOutlined } from "@ant-design/icons";
import dayjs from "dayjs";
import { supabaseClient } from "../supabaseClient";
import { dataProvider } from "../providers/dataProvider";
import { usePipelines, type FieldDef } from "./fieldForm";
import { labelFor } from "../pages/options";

const { Text } = Typography;
type Option = { label: string; value: string };
const PAGE = 1000;

// Every id (or row) matching the list's filters, fetched 1000 at a time.
async function fetchAll(resource: string, filters: CrudFilter[], sorters: CrudSort[], select?: string,
  onPage?: (n: number) => void) {
  const out: any[] = [];
  for (let page = 1; ; page++) {
    const { data } = await dataProvider.getList({
      resource, filters, sorters: sorters.length ? sorters : [{ field: "created_at", order: "desc" }],
      pagination: { currentPage: page, pageSize: PAGE, mode: "server" },
      meta: select ? { select } : undefined,
    } as any);
    out.push(...data);
    onPage?.(out.length);
    if (data.length < PAGE) return out;
  }
}

const chunks = <T,>(a: T[], n: number) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));

// ---- Bulk actions --------------------------------------------------------------
const BULK_FIELDS: Record<string, string[]> = { crm_leads: ["status", "source", "rating"] };

export const BulkBar = ({
  resource, plural, selected, total, pageCount, allMatching, setAllMatching, clear, filters, sorters, fields,
  members, role, onDone,
}: {
  resource: string;
  plural: string;
  selected: string[];
  total: number;
  pageCount: number;
  allMatching: boolean;
  setAllMatching: (v: boolean) => void;
  clear: () => void;
  filters: CrudFilter[];
  sorters: CrudSort[];
  fields: FieldDef[];
  members: Option[];
  role?: string | null;
  onDone: () => void;
}) => {
  const { message } = App.useApp();
  const [action, setAction] = useState<{ column: string; label: string; options: Option[] } | "delete" | null>(null);
  const [value, setValue] = useState<string>();
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const count = allMatching ? total : selected.length;
  const noun = plural.toLowerCase();

  const editable = [
    ...(role !== "rep" ? [{ column: "owner_id", label: "Owner", options: members }] : []),
    ...(BULK_FIELDS[resource] ?? []).map((api) => {
      const f = fields.find((x) => x.api_name === api);
      return f && Array.isArray(f.options) && f.options.length ? { column: api, label: f.label, options: f.options as Option[] } : null;
    }).filter(Boolean) as { column: string; label: string; options: Option[] }[],
  ];

  const run = async () => {
    setBusy(true);
    const key = "bulk";
    try {
      const ids: string[] = allMatching
        ? (await fetchAll(resource, filters, sorters, "id", (n) =>
            message.loading({ key, content: `Finding ${noun}… ${n.toLocaleString("en-IN")}`, duration: 0 }))).map((r) => r.id)
        : selected;
      let done = 0;
      for (const part of chunks(ids, PAGE)) {
        const { data, error } = action === "delete"
          ? await supabaseClient.rpc("crm_bulk_delete", { p_table: resource, p_ids: part })
          : await supabaseClient.rpc("crm_bulk_update", { p_table: resource, p_ids: part, p_column: (action as any).column, p_value: value });
        if (error) throw error;
        done += (data as number) || 0;
        message.loading({ key, content: `${action === "delete" ? "Deleting" : "Updating"}… ${done.toLocaleString("en-IN")} of ${ids.length.toLocaleString("en-IN")}`, duration: 0 });
      }
      const skipped = ids.length - done;
      message.success({ key, content: `${done.toLocaleString("en-IN")} ${noun} ${action === "delete" ? "deleted" : "updated"}${skipped ? ` · ${skipped} skipped (no access)` : ""}` });
      setAction(null);
      clear();
      onDone();
    } catch (e: any) {
      message.error({ key, content: e?.message || "Something went wrong" });
      onDone();
    } finally {
      setBusy(false);
    }
  };

  const open = (a: typeof action) => {
    setAction(a);
    setValue(undefined);
    setTyped("");
  };
  const needTyping = action === "delete" && count > 20;

  return (
    <Space wrap style={{ padding: "8px 12px", background: "#f0f4ff", borderRadius: 8, width: "100%", marginBottom: 8 }}>
      <Text strong>{count.toLocaleString("en-IN")} selected</Text>
      {!allMatching && selected.length >= pageCount && total > selected.length ? (
        <Button type="link" size="small" onClick={() => setAllMatching(true)}>
          Select all {total.toLocaleString("en-IN")} {noun} in this view
        </Button>
      ) : null}
      {editable.length ? (
        <Dropdown menu={{ items: editable.map((e) => ({ key: e.column, label: `Change ${e.label}`, onClick: () => open(e) })) }}>
          <Button size="small" icon={<EditOutlined />}>Change <DownOutlined /></Button>
        </Dropdown>
      ) : null}
      {role === "admin" ? (
        <Button size="small" danger icon={<DeleteOutlined />} onClick={() => open("delete")}>Delete</Button>
      ) : null}
      <Button size="small" type="text" onClick={clear}>Clear selection</Button>

      <Modal
        open={!!action}
        title={action === "delete" ? `Delete ${count.toLocaleString("en-IN")} ${noun}?` : `Change ${(action as any)?.label} of ${count.toLocaleString("en-IN")} ${noun}`}
        okText={action === "delete" ? "Delete" : "Update"}
        okButtonProps={{ danger: action === "delete", disabled: action === "delete" ? needTyping && typed !== String(count) : !value }}
        confirmLoading={busy}
        onOk={run}
        onCancel={() => !busy && setAction(null)}
        maskClosable={!busy}
      >
        {action === "delete" ? (
          <>
            <p>They move out of your CRM at once. An admin can restore them one by one from Settings → Audit log.</p>
            {needTyping ? (
              <>
                <p>Type <b>{count}</b> to confirm.</p>
                <Input value={typed} onChange={(e) => setTyped(e.target.value)} />
              </>
            ) : null}
          </>
        ) : action ? (
          <Select style={{ width: "100%" }} showSearch optionFilterProp="label" placeholder={`New ${action.label}`}
            options={action.options} value={value} onChange={setValue} />
        ) : null}
      </Modal>
    </Space>
  );
};

// ---- Export ---------------------------------------------------------------------
const csvCell = (v: unknown) => {
  const s = v == null ? "" : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export const ExportButton = ({ resource, plural, filters, sorters, fields, members }: {
  resource: string; plural: string; filters: CrudFilter[]; sorters: CrudSort[]; fields: FieldDef[]; members: Option[];
}) => {
  const { message } = App.useApp();
  const { pipelines, stages } = usePipelines();
  const [busy, setBusy] = useState(false);

  const text = (f: FieldDef, r: any) => {
    const v = f.is_system ? r[f.api_name] : r.custom_fields?.[f.api_name];
    if (v == null || v === "") return "";
    const opts = Array.isArray(f.options) ? f.options : [];
    switch (f.field_type) {
      case "picklist": return labelFor(opts, v);
      case "multiselect": return (Array.isArray(v) ? v : [v]).map((x) => labelFor(opts, x)).join("; ");
      case "user": return members.find((m) => m.value === v)?.label ?? v;
      case "pipeline": return (pipelines as any[]).find((p) => p.id === v)?.name ?? v;
      case "stage": return (stages as any[]).find((s) => s.pipeline_id === r.pipeline_id && s.value === v)?.label ?? v;
      case "checkbox": return v ? "Yes" : "No";
      case "datetime": return dayjs(v).format("YYYY-MM-DD HH:mm");
      default: return Array.isArray(v) ? v.join("; ") : typeof v === "object" ? JSON.stringify(v) : v;
    }
  };

  const run = async () => {
    setBusy(true);
    const key = "export";
    try {
      const rows = await fetchAll(resource, filters, sorters, undefined, (n) =>
        message.loading({ key, content: `Exporting… ${n.toLocaleString("en-IN")} ${plural.toLowerCase()}`, duration: 0 }));
      const cols = fields.filter((f) => f.field_type !== "lookup" || f.is_system);
      const lines = [
        ["Record Id", ...cols.map((f) => f.label)].map(csvCell).join(","),
        ...rows.map((r) => [r.id, ...cols.map((f) => text(f, r))].map(csvCell).join(",")),
      ];
      const blob = new Blob(["﻿" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `${plural}_${dayjs().format("YYYY-MM-DD_HHmm")}.csv`;
      a.click();
      URL.revokeObjectURL(a.href);
      message.success({ key, content: `Exported ${rows.length.toLocaleString("en-IN")} ${plural.toLowerCase()}` });
    } catch (e: any) {
      message.error({ key, content: e?.message || "Export failed" });
    } finally {
      setBusy(false);
    }
  };

  return <Button icon={<DownloadOutlined />} loading={busy} onClick={run}>Export</Button>;
};
