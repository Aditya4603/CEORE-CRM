// Settings → Modules & Fields, with a Zoho-style Layout Editor:
// drag a field type from the palette into any section/column, drag fields to
// reorder, ⋯ menu per field (edit, required, unused, delete), new sections,
// "Unused Items" to bring hidden fields back. Saved in one transaction by the
// crm_save_layout RPC (admins only; the database blocks unsafe changes).
import { useEffect, useState } from "react";
import { useList } from "@refinedev/core";
import { useNavigate, useParams, useSearchParams } from "react-router";
import {
  Alert,
  App,
  Button,
  Card,
  Checkbox,
  Dropdown,
  Empty,
  Form,
  Input,
  Modal,
  Result,
  Select,
  Spin,
  Tag,
  Tooltip,
  Typography,
} from "antd";
import {
  AlignLeftOutlined,
  ApartmentOutlined,
  ArrowLeftOutlined,
  BarsOutlined,
  CalendarOutlined,
  CheckSquareOutlined,
  DollarOutlined,
  EllipsisOutlined,
  FieldNumberOutlined,
  FieldTimeOutlined,
  FontSizeOutlined,
  FormOutlined,
  HistoryOutlined,
  HolderOutlined,
  LinkOutlined,
  LockOutlined,
  MailOutlined,
  NodeIndexOutlined,
  NumberOutlined,
  PercentageOutlined,
  PhoneOutlined,
  PlusOutlined,
  SearchOutlined,
  SettingOutlined,
  ThunderboltOutlined,
  UnorderedListOutlined,
  UserOutlined,
} from "@ant-design/icons";
import { supabaseClient } from "../supabaseClient";
import { useLayouts, usePipelines, type FieldDef, type Layout } from "../components/fieldForm";

const { Text, Title } = Typography;

// ---- Admin check ------------------------------------------------------------
function useIsAdmin() {
  const [isAdmin, setIsAdmin] = useState<boolean | null>(null);
  useEffect(() => {
    supabaseClient.rpc("crm_is_admin").then(({ data }) => setIsAdmin(!!data));
  }, []);
  return isAdmin;
}

export const AdminOnly = ({ children }: { children: React.ReactNode }) => {
  const isAdmin = useIsAdmin();
  if (isAdmin === null) return <Spin style={{ display: "block", margin: "80px auto" }} />;
  if (!isAdmin)
    return <Result status="403" title="Admins only" subTitle="Ask your company admin to change modules and fields." />;
  return <>{children}</>;
};

// ---- Field types ------------------------------------------------------------
const TYPES: { type: string; label: string; icon: React.ReactNode }[] = [
  { type: "text", label: "Single Line", icon: <FontSizeOutlined /> },
  { type: "textarea", label: "Multi-Line", icon: <AlignLeftOutlined /> },
  { type: "email", label: "Email", icon: <MailOutlined /> },
  { type: "phone", label: "Phone", icon: <PhoneOutlined /> },
  { type: "picklist", label: "Pick List", icon: <UnorderedListOutlined /> },
  { type: "multiselect", label: "Multi-Select", icon: <BarsOutlined /> },
  { type: "date", label: "Date", icon: <CalendarOutlined /> },
  { type: "datetime", label: "Date/Time", icon: <FieldTimeOutlined /> },
  { type: "number", label: "Number", icon: <NumberOutlined /> },
  { type: "currency", label: "Currency", icon: <DollarOutlined /> },
  { type: "decimal", label: "Decimal", icon: <FieldNumberOutlined /> },
  { type: "percent", label: "Percent", icon: <PercentageOutlined /> },
  { type: "checkbox", label: "Checkbox", icon: <CheckSquareOutlined /> },
  { type: "url", label: "URL", icon: <LinkOutlined /> },
  { type: "lookup", label: "Lookup", icon: <SearchOutlined /> },
  { type: "user", label: "User", icon: <UserOutlined /> },
];
const EXTRA_ICONS: Record<string, React.ReactNode> = { pipeline: <ApartmentOutlined />, stage: <NodeIndexOutlined /> };
const typeIcon = (t: string) => TYPES.find((x) => x.type === t)?.icon ?? EXTRA_ICONS[t] ?? <FontSizeOutlined />;
const typeLabel = (t: string) => TYPES.find((x) => x.type === t)?.label ?? t;
const HAS_OPTIONS = new Set(["picklist", "multiselect"]);
const LOOKUP_TARGETS = [
  { label: "Companies", value: "organizations" },
  { label: "Contacts", value: "contacts" },
  { label: "Deals", value: "deals" },
];

// ---- Settings home: list of modules -----------------------------------------
const MODULE_ORDER = ["leads", "contacts", "organizations", "deals"];

export const SettingsHome = () => {
  const navigate = useNavigate();
  const { result, query } = useList({ resource: "crm_modules", pagination: { pageSize: 50 } });
  const mods = ((result?.data as any[]) || [])
    .filter((m) => MODULE_ORDER.includes(m.api_name))
    .sort((a, b) => MODULE_ORDER.indexOf(a.api_name) - MODULE_ORDER.indexOf(b.api_name));
  return (
    <AdminOnly>
      <Title level={3} style={{ marginBottom: 2 }}>Settings</Title>
      <Text type="secondary">Set up the CRM for your company</Text>
      <Card style={{ marginTop: 16 }}>
        <Title level={4} style={{ marginTop: 0 }}><SettingOutlined /> Modules and Fields</Title>
        <Text type="secondary">Choose a module to change its form: add your own fields, sections and required fields.</Text>
        {query.isLoading ? <Spin style={{ display: "block", margin: 40 }} /> : (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))", gap: 12, marginTop: 16 }}>
            {mods.map((m) => (
              <Card key={m.id} hoverable size="small" onClick={() => navigate(`/settings/modules/${m.api_name}`)}>
                <Text strong>{m.label}</Text>
                <div><Text type="secondary" style={{ fontSize: 12 }}>Edit layout →</Text></div>
              </Card>
            ))}
          </div>
        )}
        <Title level={4} style={{ marginTop: 28 }}><ApartmentOutlined /> Pipelines</Title>
        <Text type="secondary">Create sales pipelines and set their stages, like Zoho.</Text>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))", gap: 12, marginTop: 16 }}>
          <Card hoverable size="small" onClick={() => navigate("/settings/pipelines")}>
            <Text strong>Pipelines and stages</Text>
            <div><Text type="secondary" style={{ fontSize: 12 }}>Manage →</Text></div>
          </Card>
        </div>
        <Title level={4} style={{ marginTop: 28 }}><FormOutlined /> Lead capture</Title>
        <Text type="secondary">Bring leads in from your website, Shopify, IndiaMart, Facebook Ads and other apps.</Text>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))", gap: 12, marginTop: 16 }}>
          <Card hoverable size="small" onClick={() => navigate("/settings/forms")}>
            <Text strong>Web forms</Text>
            <div><Text type="secondary" style={{ fontSize: 12 }}>Build a form →</Text></div>
          </Card>
          <Card hoverable size="small" onClick={() => navigate("/leads/webhook")}>
            <Text strong>Lead webhook</Text>
            <div><Text type="secondary" style={{ fontSize: 12 }}>Connect an app →</Text></div>
          </Card>
        </div>
        <Title level={4} style={{ marginTop: 28 }}><ThunderboltOutlined /> Automation</Title>
        <Text type="secondary">Let the CRM assign leads, create follow-ups and update records by itself.</Text>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))", gap: 12, marginTop: 16 }}>
          <Card hoverable size="small" onClick={() => navigate("/settings/workflows")}>
            <Text strong>Workflow rules</Text>
            <div><Text type="secondary" style={{ fontSize: 12 }}>Manage →</Text></div>
          </Card>
        </div>
        <Title level={4} style={{ marginTop: 28 }}><HistoryOutlined /> Security</Title>
        <Text type="secondary">Who can see what, and who created, changed or deleted what.</Text>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))", gap: 12, marginTop: 16 }}>
          <Card hoverable size="small" onClick={() => navigate("/settings/audit-log")}>
            <Text strong>Audit log</Text>
            <div><Text type="secondary" style={{ fontSize: 12 }}>View →</Text></div>
          </Card>
          <Card hoverable size="small" onClick={() => navigate("/settings/users")}>
            <Text strong>Users and roles</Text>
            <div><Text type="secondary" style={{ fontSize: 12 }}>Manage →</Text></div>
          </Card>
        </div>
      </Card>
    </AdminOnly>
  );
};

// ---- Layout editor -------------------------------------------------------------
type Draft = FieldDef & { key: string; is_locked?: boolean };
type Drag = { kind: "type"; type: string } | { kind: "field"; key: string } | null;
let seq = 0;

export const LayoutEditor = () => (
  <AdminOnly>
    <LayoutEditorInner />
  </AdminOnly>
);

const LayoutEditorInner = () => {
  const { api = "leads" } = useParams();
  const navigate = useNavigate();
  const { message, modal } = App.useApp();
  const { result: modRes, query: modQuery } = useList({
    resource: "crm_modules",
    filters: [{ field: "api_name", operator: "eq", value: api }],
    pagination: { pageSize: 1 },
  });
  const module = (modRes?.data as any[])?.[0];
  const { result: fieldRes, query: fieldQuery } = useList<Draft>({
    resource: "crm_fields",
    filters: [{ field: "module_id", operator: "eq", value: module?.id }],
    sorters: [{ field: "position", order: "asc" }],
    pagination: { pageSize: 500 },
    queryOptions: { enabled: !!module?.id },
  });

  const [sections, setSections] = useState<string[]>([]);
  const [fields, setFields] = useState<Draft[]>([]);
  const [deleted, setDeleted] = useState<string[]>([]);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [drag, setDrag] = useState<Drag>(null);
  const [overKey, setOverKey] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ draft: Draft; isNew: boolean } | null>(null);
  const [layoutModal, setLayoutModal] = useState<"new" | "settings" | null>(null);

  // Which layout is being edited (?layout=<id>; default Standard).
  const [params, setParams] = useSearchParams();
  const { layouts, pipelinesOf, refetch: refetchLayouts, isLoading: layoutsLoading } = useLayouts(module?.id);
  const standard = layouts.find((l) => l.is_standard);
  const current = layouts.find((l) => l.id === params.get("layout")) ?? standard;
  const isStd = !current || current.is_standard;
  const { pipelines } = usePipelines();

  // Load (and re-load after save / cancel).
  const reset = () => {
    const all = ((fieldRes?.data as Draft[]) || []).map((f) => ({ ...f, key: f.id }));
    let rows = all;
    let secs: string[];
    if (current && !current.is_standard) {
      // Another layout: its own sections and placement; fields not placed are unused here.
      const placed = new Map((current.placement ?? []).map((p) => [p.field_id, p]));
      rows = all.map((f) => {
        const p = placed.get(f.id);
        return p ? { ...f, section: p.section, col: p.col, position: p.position, is_unused: false } : { ...f, is_unused: true };
      });
      secs = [...(current.sections ?? [])];
    } else {
      secs = Array.isArray(module?.sections) ? [...module.sections] : [];
    }
    rows.filter((f) => !f.is_unused).forEach((f) => !secs.includes(f.section) && secs.push(f.section));
    rows.sort((a, b) => secs.indexOf(a.section) - secs.indexOf(b.section) || a.col - b.col || a.position - b.position);
    setSections(secs);
    setFields(rows);
    setDeleted([]);
    setDirty(false);
  };
  useEffect(reset, [fieldRes?.data, module?.sections, current]); // eslint-disable-line react-hooks/exhaustive-deps

  const switchLayout = (id: string) => {
    const go = () => setParams(id === standard?.id ? {} : { layout: id });
    if (dirty) modal.confirm({ title: "Discard your changes?", okText: "Discard", onOk: go });
    else go();
  };

  const change = (fn: (f: Draft[]) => Draft[]) => { setFields(fn); setDirty(true); };
  const inLayout = fields.filter((f) => !f.is_unused);
  const unused = fields.filter((f) => f.is_unused);

  // Put field `key` into section/col, before `beforeKey` (or at the column end).
  const place = (list: Draft[], f: Draft, section: string, col: number, beforeKey?: string) => {
    const rest = list.filter((x) => x.key !== f.key);
    const moved = { ...f, section, col, is_unused: false };
    let idx = beforeKey ? rest.findIndex((x) => x.key === beforeKey) : -1;
    if (idx < 0) {
      const colIdx = rest.map((x, i) => (!x.is_unused && x.section === section && x.col === col ? i : -1)).filter((i) => i >= 0);
      idx = colIdx.length ? colIdx[colIdx.length - 1] + 1 : rest.length;
    }
    rest.splice(idx, 0, moved);
    return rest;
  };

  const onDrop = (section: string, col: number, beforeKey?: string) => {
    setOverKey(null);
    const d = drag;
    setDrag(null);
    if (!d) return;
    if (d.kind === "field") {
      const f = fields.find((x) => x.key === d.key);
      if (f && f.key !== beforeKey) change((list) => place(list, f, section, col, beforeKey));
      return;
    }
    const draft: Draft = {
      key: `new-${++seq}`, id: "", api_name: "", label: "", field_type: d.type, is_system: false, required: false,
      options: d.type === "lookup" ? { target: "organizations" } : [], section, col, position: 0, is_unused: false,
    };
    setEditing({ draft: { ...draft, ...(beforeKey ? { _before: beforeKey } : {}) } as Draft, isNew: true });
  };

  const saveProps = (d: Draft, isNew: boolean) => {
    if (isNew) change((list) => place(list, d, d.section, d.col, (d as any)._before));
    else change((list) => list.map((x) => (x.key === d.key ? d : x)));
    setEditing(null);
  };

  const moveToUnused = (f: Draft) => change((list) => list.map((x) => (x.key === f.key ? { ...x, is_unused: true } : x)));
  const removeField = (f: Draft) =>
    modal.confirm({
      title: `Delete field "${f.label}"?`,
      content: "It is removed from every layout, and values saved in it are no longer shown. This can't be undone after you save.",
      okText: "Delete", okButtonProps: { danger: true },
      onOk: () => {
        change((list) => list.filter((x) => x.key !== f.key));
        if (f.id) setDeleted((d) => [...d, f.id]);
      },
    });

  const addSection = () => {
    let name = "New Section";
    for (let i = 2; sections.includes(name); i++) name = `New Section ${i}`;
    setSections((s) => [...s, name]);
    setDirty(true);
  };
  const renameSection = (old: string, name: string) => {
    const n = name.trim();
    if (!n || n === old) return;
    if (sections.includes(n)) return message.warning("A section with that name already exists");
    setSections((s) => s.map((x) => (x === old ? n : x)));
    change((list) => list.map((f) => (f.section === old ? { ...f, section: n } : f)));
  };
  const removeSection = (name: string) => {
    const inside = inLayout.filter((f) => f.section === name);
    if (inside.some((f) => f.is_locked)) return message.warning("This section has mandatory fields. Move them to another section first.");
    if (sections.length === 1) return message.warning("A layout needs at least one section");
    modal.confirm({
      title: `Remove section "${name}"?`,
      content: inside.length ? `Its ${inside.length} field(s) move to Unused Items.` : undefined,
      okText: "Remove",
      onOk: () => {
        setSections((s) => s.filter((x) => x !== name));
        change((list) => list.map((f) => (f.section === name && !f.is_unused ? { ...f, is_unused: true } : f)));
      },
    });
  };

  const save = async () => {
    // Positions follow the on-screen order within each section/column.
    const counters = new Map<string, number>();
    const payload = fields.map((f) => {
      const k = `${f.section}|${f.col}`;
      const position = (counters.get(k) ?? 0) + 1;
      counters.set(k, position);
      return {
        id: f.id || null, label: f.label, field_type: f.field_type, required: f.required, options: f.options,
        section: sections.includes(f.section) ? f.section : sections[0], col: f.col, position, is_unused: f.is_unused,
      };
    });
    setSaving(true);
    const { data, error } = await supabaseClient.rpc("crm_save_layout", {
      p_module_id: module.id, p_sections: sections, p_fields: payload, p_deleted: deleted,
      p_layout_id: isStd ? null : current!.id,
    });
    setSaving(false);
    if (error) return message.error(error.message);
    message.success(`Layout saved${data?.inserted ? ` · ${data.inserted} new field(s)` : ""}`);
    await Promise.all([modQuery.refetch(), fieldQuery.refetch(), refetchLayouts()]);
  };

  const cancel = () => {
    if (!dirty) return navigate("/settings");
    modal.confirm({ title: "Discard your changes?", okText: "Discard", onOk: reset });
  };

  if (modQuery.isLoading || (module && (fieldQuery.isLoading || layoutsLoading))) return <Spin style={{ display: "block", margin: "80px auto" }} />;
  if (!module) return <Result status="404" title="Module not found" />;

  const fieldMenu = (f: Draft) => ({
    items: [
      { key: "edit", label: "Edit properties" },
      ...(!f.is_locked ? [{ key: "req", label: f.required ? "Make optional" : "Mark as required" }] : []),
      ...(!f.is_locked ? [{ key: "unused", label: "Move to Unused Items" }] : []),
      ...(!f.is_system ? [{ key: "delete", label: "Delete field", danger: true }] : []),
    ],
    onClick: ({ key }: { key: string }) => {
      if (key === "edit") setEditing({ draft: { ...f }, isNew: false });
      if (key === "req") change((list) => list.map((x) => (x.key === f.key ? { ...x, required: !x.required } : x)));
      if (key === "unused") moveToUnused(f);
      if (key === "delete") removeField(f);
    },
  });

  // Render functions (not components) so a re-render mid-drag keeps the same DOM.
  const fieldRow = (f: Draft) => (
    <div
      key={f.key}
      draggable
      onDragStart={(e) => { e.stopPropagation(); setDrag({ kind: "field", key: f.key }); }}
      onDragEnd={() => { setDrag(null); setOverKey(null); }}
      onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); setOverKey(f.key); }}
      onDrop={(e) => { e.preventDefault(); e.stopPropagation(); onDrop(f.section, f.col, f.key); }}
      style={{
        display: "flex", alignItems: "center", gap: 8, padding: "8px 10px", marginBottom: 6, background: "#fff",
        border: "1px solid #e6e9f2", borderLeft: f.required ? "3px solid #e03131" : "1px solid #e6e9f2", borderRadius: 6,
        borderTop: overKey === f.key && drag ? "2px solid #3758f9" : undefined, cursor: "grab",
        opacity: drag?.kind === "field" && drag.key === f.key ? 0.4 : 1,
      }}
    >
      <HolderOutlined style={{ color: "#adb5bd" }} />
      <span style={{ color: "#868e96" }}>{typeIcon(f.field_type)}</span>
      <span style={{ flex: 1 }}>{f.label}</span>
      {f.is_locked ? <Tooltip title="Mandatory field"><LockOutlined style={{ color: "#adb5bd" }} /></Tooltip> : null}
      {!f.id ? <Tag color="blue" style={{ marginInlineEnd: 0 }}>new</Tag> : null}
      <Dropdown menu={fieldMenu(f)} trigger={["click"]}>
        <Button type="text" size="small" icon={<EllipsisOutlined />} />
      </Dropdown>
    </div>
  );

  const columnZone = (section: string, col: number) => {
    const list = inLayout.filter((f) => f.section === section && f.col === col);
    const zoneKey = `zone|${section}|${col}`;
    return (
      <div
        key={zoneKey}
        onDragOver={(e) => { e.preventDefault(); setOverKey(zoneKey); }}
        onDrop={(e) => { e.preventDefault(); onDrop(section, col); }}
        style={{ flex: 1, minHeight: 60, padding: 4, borderRadius: 8,
          background: overKey === zoneKey && drag ? "#eef2ff" : "transparent" }}
      >
        {list.map(fieldRow)}
        <div style={{ border: "1px dashed #d0d5e2", borderRadius: 6, padding: 8, textAlign: "center", color: "#adb5bd", fontSize: 12 }}>
          Drop a field here
        </div>
      </div>
    );
  };

  return (
    <div style={{ display: "flex", gap: 16, alignItems: "flex-start" }}>
      {/* Palette */}
      <Card size="small" style={{ width: 260, position: "sticky", top: 80, flex: "0 0 260px" }}
        styles={{ body: { padding: 12 } }}>
        <Text strong>New Fields</Text>
        <div style={{ fontSize: 12, color: "#868e96", margin: "2px 0 8px" }}>Drag a field into the form</div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
          {TYPES.map((t) => (
            <div key={t.type} draggable
              onDragStart={() => setDrag({ kind: "type", type: t.type })}
              onDragEnd={() => { setDrag(null); setOverKey(null); }}
              style={{ border: "1px solid #e6e9f2", borderRadius: 6, padding: "6px 8px", fontSize: 12, cursor: "grab",
                background: "#fafbff", display: "flex", gap: 6, alignItems: "center", whiteSpace: "nowrap", overflow: "hidden" }}>
              {t.icon} {t.label}
            </div>
          ))}
        </div>
        <Button block icon={<PlusOutlined />} style={{ marginTop: 10 }} onClick={addSection}>New Section</Button>
        <div style={{ marginTop: 14 }}>
          <Text strong>Unused Items</Text> <Tag>{unused.length}</Tag>
          <div style={{ fontSize: 12, color: "#868e96", margin: "2px 0 6px" }}>Hidden from the form. Drag one back to use it.</div>
          <div style={{ maxHeight: 260, overflowY: "auto" }}>
            {unused.map((f) => (
              <div key={f.key} draggable
                onDragStart={() => setDrag({ kind: "field", key: f.key })}
                onDragEnd={() => { setDrag(null); setOverKey(null); }}
                style={{ display: "flex", alignItems: "center", gap: 6, padding: "5px 8px", marginBottom: 4,
                  border: "1px dashed #d0d5e2", borderRadius: 6, fontSize: 12, cursor: "grab" }}>
                {typeIcon(f.field_type)} <span style={{ flex: 1 }}>{f.label}</span>
                {!f.is_system ? (
                  <Button type="text" size="small" danger onClick={() => removeField(f)}>Delete</Button>
                ) : null}
              </div>
            ))}
          </div>
        </div>
      </Card>

      {/* Form canvas */}
      <div style={{ flex: 1, minWidth: 0 }}>
        <Card size="small" style={{ marginBottom: 12 }} styles={{ body: { display: "flex", alignItems: "center", gap: 12 } }}>
          <Button type="text" icon={<ArrowLeftOutlined />} onClick={() => navigate("/settings")} />
          <Title level={5} style={{ margin: 0 }}>{module.label} · Layout</Title>
          <Select value={current?.id} onChange={switchLayout} style={{ minWidth: 180 }}
            options={layouts.map((l) => ({ label: l.name, value: l.id }))} />
          <Button icon={<PlusOutlined />} onClick={() => setLayoutModal("new")}>New layout</Button>
          <Button icon={<SettingOutlined />} onClick={() => setLayoutModal("settings")} disabled={!current}>Layout settings</Button>
          <div style={{ flex: 1 }} />
          {dirty ? <Tag color="orange">Unsaved changes</Tag> : null}
          <Button onClick={cancel}>Cancel</Button>
          <Button type="primary" loading={saving} disabled={!dirty} onClick={save}>Save</Button>
        </Card>
        {module.api_name === "deals" && current ? (
          <Alert type="info" showIcon style={{ marginBottom: 12 }}
            title={(() => {
              const ids = pipelinesOf(current.id);
              return ids.length
                ? `Deals with this layout can use: ${ids.map((id) => pipelines.find((p) => p.id === id)?.name ?? "…").join(", ")}`
                : "Deals with this layout can use every pipeline.";
            })()} />
        ) : null}
        {!isStd ? (
          <Alert type="warning" showIcon style={{ marginBottom: 12 }}
            title="Field names, choices and 'required' are shared by all layouts. A field you add here starts hidden on the other layouts." />
        ) : null}
        <Card styles={{ body: { background: "#f6f7fb" } }}>
          <Title level={5} style={{ marginTop: 0 }}>Create {module.singular_label || module.label}</Title>
          {sections.map((s) => (
            <Card key={s} size="small" style={{ marginBottom: 14 }}
              title={
                <Typography.Text editable={{ onChange: (v) => renameSection(s, v), tooltip: "Rename section" }} strong>
                  {s}
                </Typography.Text>
              }
              extra={<Button size="small" type="text" danger onClick={() => removeSection(s)}>Remove</Button>}>
              <div style={{ display: "flex", gap: 14 }}>
                {columnZone(s, 1)}
                {columnZone(s, 2)}
              </div>
            </Card>
          ))}
          {!sections.length ? <Empty description="No sections" /> : null}
        </Card>
      </div>

      {editing ? (
        <FieldPropsModal
          draft={editing.draft}
          isNew={editing.isNew}
          onCancel={() => setEditing(null)}
          onSave={(d) => saveProps(d, editing.isNew)}
        />
      ) : null}
      {layoutModal === "new" ? (
        <NewLayoutModal module={module} layouts={layouts} pipelines={pipelines}
          onCancel={() => setLayoutModal(null)}
          onDone={async (id) => { setLayoutModal(null); await refetchLayouts(); setParams({ layout: id }); }} />
      ) : null}
      {layoutModal === "settings" && current ? (
        <LayoutSettingsModal module={module} layout={current} layouts={layouts} pipelines={pipelines}
          linked={pipelinesOf(current.id)}
          onCancel={() => setLayoutModal(null)}
          onDone={async (deleted) => { setLayoutModal(null); await refetchLayouts(); if (deleted) setParams({}); }} />
      ) : null}
    </div>
  );
};

// ---- Layouts: create / settings ------------------------------------------------
const NewLayoutModal = ({
  module, layouts, pipelines, onCancel, onDone,
}: { module: any; layouts: Layout[]; pipelines: any[]; onCancel: () => void; onDone: (id: string) => void }) => {
  const { message } = App.useApp();
  const [form] = Form.useForm();
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    const v = await form.validateFields();
    setBusy(true);
    const { data, error } = await supabaseClient.rpc("crm_create_layout", {
      p_module_id: module.id, p_name: v.name.trim(), p_clone_from: v.clone_from, p_pipelines: v.pipelines ?? [],
    });
    setBusy(false);
    if (error) return message.error(error.message);
    message.success(`Layout "${v.name.trim()}" created`);
    onDone(data as string);
  };
  return (
    <Modal open title={`New ${module.label} layout`} okText="Create layout" onOk={submit} confirmLoading={busy}
      onCancel={onCancel} destroyOnHidden>
      <Form form={form} layout="vertical" initialValues={{ clone_from: layouts.find((l) => l.is_standard)?.id }}>
        <Form.Item label="Layout name" name="name" rules={[{ required: true, whitespace: true, message: "Enter a name" }]}>
          <Input autoFocus maxLength={60} placeholder="e.g. Turing Retail" />
        </Form.Item>
        <Form.Item label="Start as a copy of" name="clone_from">
          <Select options={layouts.map((l) => ({ label: l.name, value: l.id }))} />
        </Form.Item>
        {module.api_name === "deals" ? (
          <Form.Item label="Pipelines for this layout" name="pipelines"
            extra="Deals with this layout can only use these pipelines. Leave empty for all pipelines.">
            <Select mode="multiple" allowClear placeholder="All pipelines"
              options={pipelines.map((p) => ({ label: p.name, value: p.id }))} />
          </Form.Item>
        ) : null}
      </Form>
    </Modal>
  );
};

const LayoutSettingsModal = ({
  module, layout, layouts, pipelines, linked, onCancel, onDone,
}: {
  module: any; layout: Layout; layouts: Layout[]; pipelines: any[]; linked: string[];
  onCancel: () => void; onDone: (deleted: boolean) => void;
}) => {
  const { message, modal } = App.useApp();
  const [form] = Form.useForm();
  const [busy, setBusy] = useState(false);
  const others = layouts.filter((l) => l.id !== layout.id);
  const [target, setTarget] = useState(layouts.find((l) => l.is_standard)?.id);
  const isDeals = module.api_name === "deals";

  const submit = async () => {
    const v = await form.validateFields();
    setBusy(true);
    const { error } = await supabaseClient.rpc("crm_update_layout", {
      p_id: layout.id, p_name: v.name.trim(), p_pipelines: isDeals ? v.pipelines ?? [] : null,
    });
    setBusy(false);
    if (error) return message.error(error.message);
    message.success("Layout updated");
    onDone(false);
  };

  const remove = () =>
    modal.confirm({
      title: `Delete layout "${layout.name}"?`,
      content: `Records that use it move to "${others.find((l) => l.id === target)?.name}". This can't be undone.`,
      okText: "Delete layout", okButtonProps: { danger: true },
      onOk: async () => {
        const t = others.find((l) => l.id === target);
        const { data, error } = await supabaseClient.rpc("crm_delete_layout", {
          p_id: layout.id, p_target: t?.is_standard ? null : t?.id,
        });
        if (error) { message.error(error.message); throw error; }
        message.success(`Layout deleted${data ? ` · ${data} record(s) moved` : ""}`);
        onDone(true);
      },
    });

  return (
    <Modal open title={`Layout settings · ${layout.name}`} okText="Save" onOk={submit} confirmLoading={busy}
      onCancel={onCancel} destroyOnHidden>
      <Form form={form} layout="vertical" initialValues={{ name: layout.name, pipelines: linked }}>
        <Form.Item label="Layout name" name="name" rules={[{ required: true, whitespace: true, message: "Enter a name" }]}>
          <Input maxLength={60} />
        </Form.Item>
        {isDeals ? (
          <Form.Item label="Pipelines for this layout" name="pipelines"
            extra="Deals with this layout can only use these pipelines. Leave empty for all pipelines.">
            <Select mode="multiple" allowClear placeholder="All pipelines"
              options={pipelines.map((p) => ({ label: p.name, value: p.id }))} />
          </Form.Item>
        ) : null}
      </Form>
      {!layout.is_standard ? (
        <Card size="small" title="Delete this layout" style={{ marginTop: 8, borderColor: "#ffccc7" }}>
          <div style={{ marginBottom: 8 }}>Move its records to:</div>
          <Select value={target} onChange={setTarget} style={{ width: "100%", marginBottom: 10 }}
            options={others.map((l) => ({ label: l.name, value: l.id }))} />
          <Button danger onClick={remove}>Delete layout</Button>
        </Card>
      ) : (
        <Text type="secondary">The Standard layout can be renamed but not deleted.</Text>
      )}
    </Modal>
  );
};

// ---- Field properties ---------------------------------------------------------
const FieldPropsModal = ({
  draft, isNew, onCancel, onSave,
}: { draft: Draft; isNew: boolean; onCancel: () => void; onSave: (d: Draft) => void }) => {
  const [form] = Form.useForm();
  const opts: { label: string; value: string }[] = Array.isArray(draft.options) ? draft.options : [];
  const hasOptions = HAS_OPTIONS.has(draft.field_type);
  const submit = async () => {
    const v = await form.validateFields();
    let options = draft.options;
    if (hasOptions) {
      // Keep stored values for existing choices; new choices store their label.
      options = (v.options as string[]).map((label) => opts.find((o) => o.label === label) ?? { label, value: label });
    }
    if (draft.field_type === "lookup" && isNew) options = { target: v.target };
    onSave({ ...draft, label: v.label.trim(), required: draft.is_locked ? true : !!v.required, options });
  };
  return (
    <Modal open title={`${isNew ? "New" : "Edit"} ${typeLabel(draft.field_type)} field`} okText={isNew ? "Add field" : "Done"}
      onOk={submit} onCancel={onCancel} destroyOnHidden>
      <Form form={form} layout="vertical" preserve={false}
        initialValues={{ label: draft.label, required: draft.required, options: opts.map((o) => o.label),
          target: draft.options?.target ?? "organizations" }}>
        <Form.Item label="Field label" name="label" rules={[{ required: true, whitespace: true, message: "Enter a label" }]}>
          <Input autoFocus maxLength={60} placeholder="e.g. Product Name" />
        </Form.Item>
        {hasOptions ? (
          <Form.Item label="Choices" name="options" extra="Type a choice and press Enter."
            rules={[{ required: true, type: "array", min: 1, message: "Add at least one choice" }]}>
            <Select mode="tags" open={false} placeholder="e.g. Robot X, Robot Y" tokenSeparators={[","]} />
          </Form.Item>
        ) : null}
        {draft.field_type === "lookup" ? (
          <Form.Item label="Look up" name="target" extra={isNew ? undefined : "Can't be changed after the field is created."}>
            <Select options={LOOKUP_TARGETS} disabled={!isNew} />
          </Form.Item>
        ) : null}
        <Form.Item name="required" valuePropName="checked">
          <Checkbox disabled={draft.is_locked}>Required{draft.is_locked ? " (mandatory field)" : ""}</Checkbox>
        </Form.Item>
      </Form>
    </Modal>
  );
};
