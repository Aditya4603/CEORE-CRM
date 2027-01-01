// Zoho-style list tools driven by a module's fields (crm_fields):
//  - FilterPanel: "Filter by" any field with type-aware conditions
//  - FilterChips: active conditions, removable one by one
//  - ViewBar: built-in + saved views (private or shared with the company)
// Company-added fields live in custom_fields, so they're filtered/sorted on
// the JSON path custom_fields->>cf_x (PostgREST supports that directly).
import { useMemo, useState } from "react";
import type { CrudFilter, CrudSort } from "@refinedev/core";
import { useList, useCreate, useDelete } from "@refinedev/core";
import {
  Button,
  Checkbox,
  DatePicker,
  Drawer,
  Empty,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
  Select,
  Space,
  Tag,
  Tooltip,
} from "antd";
import { DeleteOutlined, FilterOutlined, PlusOutlined, SaveOutlined } from "@ant-design/icons";
import dayjs from "dayjs";
import { LookupFilterSelect, usePipelines, type FieldDef } from "./fieldForm";
import { TagFilterSelect } from "./tags";

export type Cond = { field: string; op: string; value?: any; labels?: string[] };
export type ViewState = { conds: Cond[]; sorters: CrudSort[]; columns: string[]; layout: "list" | "kanban" };
type Option = { label: string; value: string };

// Record timestamps aren't in crm_fields but Zoho lets you filter/sort/show them.
export const timeFields = (): FieldDef[] =>
  [
    ["created_at", "Created Time"],
    ["updated_at", "Modified Time"],
  ].map(([api_name, label], i) => ({
    id: `__${api_name}`, api_name, label, field_type: "datetime", is_system: true, required: false,
    options: [], section: "", col: 1, position: 1000 + i, is_unused: false,
  }));

export const fieldPath = (f: FieldDef) => (f.is_system ? f.api_name : `custom_fields->>${f.api_name}`);

const KIND: Record<string, string> = {
  text: "text", textarea: "text", email: "text", phone: "text", url: "text",
  picklist: "list", multiselect: "list", user: "list", lookup: "list", pipeline: "list", stage: "list",
  number: "num", decimal: "num", currency: "num", percent: "num",
  date: "date", datetime: "date", checkbox: "bool", tags: "tags",
};
export const kindOf = (f?: FieldDef) => (f ? KIND[f.field_type] ?? "text" : "text");

export const OPS: Record<string, Option[]> = {
  text: [
    { value: "contains", label: "contains" },
    { value: "ncontains", label: "doesn't contain" },
    { value: "eq", label: "is" },
    { value: "startswith", label: "starts with" },
    { value: "null", label: "is empty" },
    { value: "nnull", label: "is not empty" },
  ],
  list: [
    { value: "in", label: "is" },
    { value: "nin", label: "isn't" },
    { value: "null", label: "is empty" },
    { value: "nnull", label: "is not empty" },
  ],
  num: [
    { value: "eq", label: "=" },
    { value: "gt", label: ">" },
    { value: "lt", label: "<" },
    { value: "between", label: "between" },
    { value: "null", label: "is empty" },
    { value: "nnull", label: "is not empty" },
  ],
  date: [
    { value: "today", label: "today" },
    { value: "last_n", label: "in the last … days" },
    { value: "between", label: "between" },
    { value: "lt", label: "before" },
    { value: "gt", label: "after" },
    { value: "null", label: "is empty" },
    { value: "nnull", label: "is not empty" },
  ],
  tags: [
    { value: "in", label: "has any of" },
    { value: "all", label: "has all of" },
    { value: "nin", label: "has none of" },
    { value: "null", label: "is empty" },
    { value: "nnull", label: "is not empty" },
  ],
  bool: [
    { value: "true", label: "is checked" },
    { value: "false", label: "is not checked" },
  ],
};
const NO_VALUE = new Set(["null", "nnull", "today", "true", "false"]);

export const isComplete = (c: Cond) =>
  !!c.field && !!c.op &&
  (NO_VALUE.has(c.op) ||
    (Array.isArray(c.value) ? c.value.length > 0 && c.value.every((v) => v !== null && v !== "") : c.value != null && c.value !== ""));

// One condition -> Refine filters for the Supabase data provider.
function toCrud(c: Cond, f: FieldDef): CrudFilter[] {
  const field = fieldPath(f);
  if (f.field_type === "tags") {
    const list = `{${((c.value as string[]) ?? []).map((v) => `"${v}"`).join(",")}}`;
    const op = ({ in: "ov", all: "cs", nin: "not.ov", null: "eq", nnull: "ne" } as Record<string, string>)[c.op];
    return [{ field, operator: op as any, value: list }];
  }
  const isDate = f.field_type === "date";
  const day = (d: any, end: boolean) =>
    isDate ? dayjs(d).format("YYYY-MM-DD") : (end ? dayjs(d).endOf("day") : dayjs(d).startOf("day")).toISOString();
  switch (c.op) {
    case "null":
      return [{ field, operator: "null", value: null }];
    case "nnull":
      return [{ field, operator: "nnull", value: null }];
    case "true":
    case "false":
      return [{ field, operator: "eq", value: c.op }];
    case "ncontains":
      return [{ field, operator: "ncontains", value: `%${c.value}%` }];
    case "nin":
      return [{ field, operator: "nin" as any, value: `(${(c.value as string[]).map((v) => `"${String(v).replace(/"/g, '\\"')}"`).join(",")})` }];
    case "today":
      return [{ field, operator: "between", value: [day(dayjs(), false), day(dayjs(), true)] }];
    case "last_n":
      return [{ field, operator: "gte", value: day(dayjs().subtract(Number(c.value), "day"), false) }];
    case "between":
      return kindOf(f) === "date"
        ? [{ field, operator: "between", value: [day(c.value[0], false), day(c.value[1], true)] }]
        : [{ field, operator: "between", value: c.value }];
    case "lt":
    case "gt":
      return [{
        field,
        operator: c.op,
        value: kindOf(f) === "date" ? day(c.value, c.op === "gt") : c.value,
      }];
    default:
      return [{ field, operator: c.op as any, value: c.value }];
  }
}

export function condsToFilters(conds: Cond[], fields: FieldDef[]): CrudFilter[] {
  return conds.filter(isComplete).flatMap((c) => {
    const f = fields.find((x) => x.api_name === c.field);
    return f ? toCrud(c, f) : [];
  });
}

// ---- Value input for one condition -----------------------------------------
export const ValueInput = ({
  cond, f, members, onChange,
}: { cond: Cond; f?: FieldDef; members: Option[]; onChange: (v: any, labels?: string[]) => void }) => {
  const { pipelines, stages } = usePipelines();
  if (!f || NO_VALUE.has(cond.op)) return null;
  const kind = kindOf(f);
  if (f.field_type === "lookup")
    return <LookupFilterSelect target={f.options?.target} value={cond.value} onChange={onChange} />;
  if (kind === "tags") return <TagFilterSelect value={cond.value} onChange={onChange} />;
  if (kind === "list") {
    let opts: Option[] = Array.isArray(f.options) ? f.options : [];
    if (f.field_type === "user") opts = members;
    if (f.field_type === "pipeline") opts = pipelines.map((p) => ({ label: p.name, value: p.id }));
    if (f.field_type === "stage") {
      const seen = new Set<string>();
      opts = stages.filter((s) => !seen.has(s.value) && seen.add(s.value)).map((s) => ({ label: s.label, value: s.value }));
    }
    return (
      <Select mode={opts.length ? "multiple" : "tags"} style={{ width: "100%" }} value={cond.value ?? []}
        options={opts} placeholder="Pick values" optionFilterProp="label"
        onChange={(v: string[], o: any) => onChange(v, ((o as any[]) || []).map((x) => String(x?.label ?? x?.value ?? "")))} />
    );
  }
  if (kind === "num") {
    return cond.op === "between" ? (
      <Space.Compact style={{ width: "100%" }}>
        <InputNumber style={{ width: "50%" }} placeholder="From" value={cond.value?.[0]} onChange={(v) => onChange([v, cond.value?.[1]])} />
        <InputNumber style={{ width: "50%" }} placeholder="To" value={cond.value?.[1]} onChange={(v) => onChange([cond.value?.[0], v])} />
      </Space.Compact>
    ) : (
      <InputNumber style={{ width: "100%" }} value={cond.value} onChange={onChange} />
    );
  }
  if (kind === "date") {
    if (cond.op === "last_n")
      return <InputNumber min={1} style={{ width: "100%" }} addonAfter="days" value={cond.value} onChange={onChange} />;
    if (cond.op === "between")
      return (
        <DatePicker.RangePicker style={{ width: "100%" }} format="DD MMM YYYY"
          value={cond.value ? [dayjs(cond.value[0]), dayjs(cond.value[1])] : null}
          onChange={(r) => onChange(r && r[0] && r[1] ? [r[0].format("YYYY-MM-DD"), r[1].format("YYYY-MM-DD")] : undefined)} />
      );
    return (
      <DatePicker style={{ width: "100%" }} format="DD MMM YYYY" value={cond.value ? dayjs(cond.value) : null}
        onChange={(d) => onChange(d ? d.format("YYYY-MM-DD") : undefined)} />
    );
  }
  return <Input value={cond.value} onChange={(e) => onChange(e.target.value)} placeholder="Value" />;
};

// ---- Filter drawer ----------------------------------------------------------
export const FilterPanel = ({
  open, onClose, fields, members, conds, onApply, title,
}: {
  open: boolean; onClose: () => void; fields: FieldDef[]; members: Option[];
  conds: Cond[]; onApply: (c: Cond[]) => void; title: string;
}) => {
  const [draft, setDraft] = useState<Cond[]>(conds);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) { setWasOpen(open); if (open) setDraft(conds.length ? conds : [{ field: "", op: "" }]); }

  const fieldOpts = fields.map((f) => ({ label: f.label, value: f.api_name }));
  const set = (i: number, patch: Partial<Cond>) => setDraft((d) => d.map((c, j) => (j === i ? { ...c, ...patch } : c)));

  return (
    <Drawer
      title={title}
      open={open}
      onClose={onClose}
      width={460}
      footer={
        <Space style={{ justifyContent: "flex-end", width: "100%" }}>
          <Button onClick={() => { onApply([]); onClose(); }}>Clear all</Button>
          <Button type="primary" onClick={() => { onApply(draft.filter(isComplete)); onClose(); }}>Apply filter</Button>
        </Space>
      }
    >
      <Space direction="vertical" style={{ width: "100%" }} size="middle">
        {draft.map((c, i) => {
          const f = fields.find((x) => x.api_name === c.field);
          return (
            <div key={i} style={{ border: "1px solid #eef0f6", borderRadius: 10, padding: 12, background: "#fafbff" }}>
              <Space.Compact style={{ width: "100%", marginBottom: 8 }}>
                <Select showSearch optionFilterProp="label" placeholder="Field" style={{ width: "60%" }}
                  value={c.field || undefined} options={fieldOpts}
                  onChange={(v) => { const nf = fields.find((x) => x.api_name === v); set(i, { field: v, op: OPS[kindOf(nf)][0].value, value: undefined }); }} />
                <Select style={{ width: "40%" }} value={c.op || undefined} placeholder="Condition"
                  options={OPS[kindOf(f)]} disabled={!f} onChange={(v) => set(i, { op: v, value: undefined })} />
              </Space.Compact>
              <div style={{ display: "flex", gap: 8 }}>
                <div style={{ flex: 1 }}>
                  <ValueInput cond={c} f={f} members={members} onChange={(v, labels) => set(i, { value: v, labels })} />
                </div>
                <Tooltip title="Remove">
                  <Button icon={<DeleteOutlined />} onClick={() => setDraft((d) => d.filter((_, j) => j !== i))} />
                </Tooltip>
              </div>
            </div>
          );
        })}
        <Button icon={<PlusOutlined />} block type="dashed" onClick={() => setDraft((d) => [...d, { field: "", op: "" }])}>
          Add condition
        </Button>
        <span style={{ color: "#868e96", fontSize: 12 }}>All conditions must match.</span>
      </Space>
    </Drawer>
  );
};

// ---- Active filter chips ---------------------------------------------------
export const FilterChips = ({
  conds, fields, members, onChange,
}: { conds: Cond[]; fields: FieldDef[]; members: Option[]; onChange: (c: Cond[]) => void }) => {
  if (!conds.length) return null;
  const describe = (c: Cond) => {
    const f = fields.find((x) => x.api_name === c.field);
    const op = OPS[kindOf(f)].find((o) => o.value === c.op)?.label ?? c.op;
    let v = "";
    if (Array.isArray(c.value) && c.labels?.length === c.value.length) {
      v = c.labels.join(", ");
    } else if (Array.isArray(c.value)) {
      const opts: Option[] = f?.field_type === "user" ? members : Array.isArray(f?.options) ? f!.options : [];
      v = c.value.map((x) => opts.find((o) => o.value === x)?.label ?? x).join(c.op === "between" ? " – " : ", ");
    } else if (c.value != null) v = c.op === "last_n" ? `${c.value} days` : String(c.value);
    return `${f?.label ?? c.field} ${op}${v ? ` ${v}` : ""}`;
  };
  return (
    <Space wrap size={[6, 6]}>
      {conds.map((c, i) => (
        <Tag key={i} closable color="blue" onClose={(e) => { e.preventDefault(); onChange(conds.filter((_, j) => j !== i)); }}>
          {describe(c)}
        </Tag>
      ))}
      <Button size="small" type="link" onClick={() => onChange([])}>Clear filters</Button>
    </Space>
  );
};

export const FilterButton = ({ count, onClick }: { count: number; onClick: () => void }) => (
  <Button icon={<FilterOutlined />} type={count ? "primary" : "default"} onClick={onClick}>
    Filter{count ? ` (${count})` : ""}
  </Button>
);

// ---- Views ------------------------------------------------------------------
export type BuiltInView = { id: string; name: string; state: Partial<ViewState> };

export const ViewBar = ({
  moduleApi, builtIns, viewId, current, onSelect, userId,
}: {
  moduleApi: string; builtIns: BuiltInView[]; viewId: string; current: ViewState;
  onSelect: (id: string, state: Partial<ViewState>) => void; userId?: string;
}) => {
  const { result, query } = useList({
    resource: "crm_views",
    filters: [{ field: "module_api", operator: "eq", value: moduleApi }],
    sorters: [{ field: "name", order: "asc" }],
    pagination: { pageSize: 200 },
  });
  const { mutateAsync: create } = useCreate();
  const { mutateAsync: remove } = useDelete();
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState("");
  const [shared, setShared] = useState(false);
  const saved = (result?.data as any[]) || [];

  const options = useMemo(() => {
    const mine = saved.filter((v) => v.owner_id === userId);
    const team = saved.filter((v) => v.owner_id !== userId);
    return [
      { label: "System views", options: builtIns.map((v) => ({ label: v.name, value: v.id })) },
      ...(mine.length ? [{ label: "My views", options: mine.map((v) => ({ label: v.shared ? `${v.name} (shared)` : v.name, value: v.id })) }] : []),
      ...(team.length ? [{ label: "Shared with me", options: team.map((v) => ({ label: v.name, value: v.id })) }] : []),
    ];
  }, [saved, builtIns, userId]);

  const pick = (id: string) => {
    const b = builtIns.find((v) => v.id === id);
    if (b) return onSelect(id, b.state);
    const v = saved.find((x) => x.id === id);
    if (v) onSelect(id, { conds: v.filters, sorters: v.sorters, columns: v.columns, layout: v.layout });
  };

  const save = async () => {
    const res: any = await create({
      resource: "crm_views",
      values: {
        module_api: moduleApi, name: name.trim(), shared,
        filters: current.conds, sorters: current.sorters, columns: current.columns, layout: current.layout,
      },
      successNotification: () => ({ type: "success", message: "View saved" }),
    });
    setSaving(false); setName(""); setShared(false);
    await query.refetch();
    onSelect(res.data.id, current);
  };

  const ownSelected = saved.find((v) => v.id === viewId && v.owner_id === userId);

  return (
    <Space wrap>
      <Select style={{ minWidth: 190 }} value={viewId} options={options} onChange={pick} loading={query.isLoading}
        notFoundContent={<Empty image={Empty.PRESENTED_IMAGE_SIMPLE} />} />
      <Button icon={<SaveOutlined />} onClick={() => setSaving(true)}>Save view</Button>
      {ownSelected ? (
        <Popconfirm title={`Delete view "${ownSelected.name}"?`} okText="Delete"
          onConfirm={async () => { await remove({ resource: "crm_views", id: ownSelected.id }); await query.refetch(); pick(builtIns[0].id); }}>
          <Button icon={<DeleteOutlined />} danger />
        </Popconfirm>
      ) : null}
      <Modal title="Save as view" open={saving} okText="Save" onOk={save} onCancel={() => setSaving(false)}
        okButtonProps={{ disabled: !name.trim() }}>
        <Space direction="vertical" style={{ width: "100%" }}>
          <Input placeholder="View name, e.g. IndiaMart leads this week" value={name} maxLength={80}
            onChange={(e) => setName(e.target.value)} onPressEnter={() => name.trim() && save()} />
          <Checkbox checked={shared} onChange={(e) => setShared(e.target.checked)}>Share with everyone in my company</Checkbox>
          <span style={{ color: "#868e96", fontSize: 12 }}>
            Saves the current filters, sort order, extra columns and List/Kanban layout.
          </span>
        </Space>
      </Modal>
    </Space>
  );
};
