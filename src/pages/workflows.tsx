// Settings → Workflow rules (Zoho-style): When something happens to a record, If the
// conditions match, Then do these actions, now or later. The rules run in the
// database (db/crm_workflows.sql); this page only edits them. Admins only (also there).
import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import {
  Alert, App, Button, Card, Checkbox, DatePicker, Drawer, Empty, Input, InputNumber, Popconfirm, Radio, Select, Space, Spin,
  Switch, Tag, TimePicker, Tooltip, Typography,
} from "antd";
import { ArrowLeftOutlined, DeleteOutlined, EditOutlined, HistoryOutlined, PlusOutlined, ThunderboltOutlined } from "@ant-design/icons";
import dayjs from "dayjs";
import { supabaseClient } from "../supabaseClient";
import { useMembers, useModuleFields, usePipelines, type FieldDef } from "../components/fieldForm";
import { isComplete, kindOf, OPS, timeFields, ValueInput, type Cond } from "../components/listTools";
import { TAG_FIELD, TagFilterSelect } from "../components/tags";
import { ACTIVITY_TYPES } from "./options";
import { AdminOnly } from "./settings";

const { Text, Title } = Typography;

type Action = { type: string; delay_hours?: number; delay_unit?: "hours" | "days"; [key: string]: any };
type Rule = {
  id?: string; name: string; module: string; trigger_type: string; trigger_field: string | null; offset_days: number;
  at_time: string; frequency: string; match_any: boolean; conditions: Cond[]; actions: Action[]; is_active: boolean;
};
type Stats = { rule_id: string; runs: number; failed: number; waiting: number; last_at: string | null };
type Run = { id: number; record_id: string; record_label: string; done: string[]; errors: string[]; at: string };

const MODULES = [
  { value: "leads", label: "Leads", one: "lead" },
  { value: "contacts", label: "Contacts", one: "contact" },
  { value: "organizations", label: "Companies", one: "company" },
  { value: "deals", label: "Deals", one: "deal" },
];
const oneOf = (module: string) => MODULES.find((m) => m.value === module)?.one ?? "record";
const triggers = (one: string) => [
  { value: "created", label: `A ${one} is created` },
  { value: "edited", label: `A ${one} is edited` },
  { value: "created_or_edited", label: `A ${one} is created or edited` },
  { value: "changed", label: "A field changes" },
  { value: "date", label: "A date arrives" },
];
const ACTIONS = [
  { value: "create_activity", label: "Create a follow-up" },
  { value: "assign", label: "Assign an owner" },
  { value: "update_field", label: "Change a field" },
  { value: "add_tags", label: "Add tags" },
];
const newAction = (type: string): Action => {
  if (type === "create_activity") return { type, kind: "call", subject: "Call {name}", due_value: 1, due_unit: "days", owner: "record" };
  if (type === "assign") return { type, users: [] };
  if (type === "add_tags") return { type, tags: [] };
  return { type };
};
const blank: Rule = {
  name: "", module: "leads", trigger_type: "created", trigger_field: null, offset_days: 0, at_time: "10:00",
  frequency: "every", match_any: false, conditions: [], actions: [newAction("create_activity")], is_active: true,
};
const READY: Record<string, { title: string; hint: string; rule: Partial<Rule> }> = {
  "new-lead": {
    title: "Call every new lead", hint: "Creates a call for the lead's owner, due the next day at 10:00.",
    rule: { name: "Call every new lead" },
  },
  "no-reply": {
    title: "Remind if a lead stays New", hint: "After 2 days, creates a follow-up only if the status is still New.",
    rule: {
      name: "Remind if a lead stays New", conditions: [{ field: "status", op: "in", value: ["new"], labels: ["New"] }],
      actions: [{ ...newAction("create_activity"), subject: "{name} is still New", due_value: 1, due_unit: "hours", delay_hours: 48, delay_unit: "days" }],
    },
  },
  "deal-close": {
    title: "Remind before a deal's close date", hint: "3 days before the expected close date, if the deal is still open.",
    rule: {
      name: "Remind before a deal's close date", module: "deals", trigger_type: "date", trigger_field: "expected_close_date", offset_days: -3,
      conditions: [{ field: "status", op: "in", value: ["open"], labels: ["Open"] }],
      actions: [{ ...newAction("create_activity"), subject: "Close date is near: {name}", due_value: 1, due_unit: "hours" }],
    },
  },
};

const plural = (n: number, one: string) => `${n.toLocaleString("en-IN")} ${one}${n === 1 ? "" : "s"}`;

// ---- History ------------------------------------------------------------------
const RunHistory = ({ rule, onClose }: { rule: (Rule & { id: string }) | null; onClose: () => void }) => {
  const [runs, setRuns] = useState<Run[] | null>(null);
  useEffect(() => {
    setRuns(null);
    if (!rule) return;
    supabaseClient.from("crm_workflow_runs").select("id, record_id, record_label, done, errors, at").eq("rule_id", rule.id)
      .order("at", { ascending: false }).limit(50).then(({ data }) => setRuns((data as Run[]) ?? []));
  }, [rule]);
  return (
    <Drawer open={!!rule} onClose={onClose} width={460} title={`History: ${rule?.name ?? ""}`}>
      <Text type="secondary">The last 50 times this rule ran.</Text>
      {!runs ? <Spin style={{ display: "block", margin: 40 }} /> : !runs.length ? <Empty style={{ marginTop: 40 }} description="This rule hasn't run yet" /> : runs.map((r) => (
        <div key={r.id} style={{ padding: "12px 0", borderBottom: "1px solid #f1f3f5" }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
            <Link to={`/${rule?.module}/show/${r.record_id}`}>{r.record_label || "Open record"}</Link>
            <Text type="secondary" style={{ fontSize: 12, whiteSpace: "nowrap" }}>{dayjs(r.at).format("DD MMM YYYY, HH:mm")}</Text>
          </div>
          {r.done.map((d, i) => <div key={i} style={{ fontSize: 13 }}>{d}</div>)}
          {r.errors.map((e, i) => <div key={i} style={{ fontSize: 13 }}><Text type="danger">Not done: {e}</Text></div>)}
        </div>
      ))}
    </Drawer>
  );
};

// ---- List ---------------------------------------------------------------------
export const Workflows = () => <AdminOnly><WorkflowsInner /></AdminOnly>;

const WorkflowsInner = () => {
  const navigate = useNavigate();
  const { message } = App.useApp();
  const [rules, setRules] = useState<(Rule & { id: string })[] | null>(null);
  const [stats, setStats] = useState<Stats[]>([]);
  const [history, setHistory] = useState<(Rule & { id: string }) | null>(null);

  const load = useCallback(async () => {
    const [r, s] = await Promise.all([
      supabaseClient.from("crm_workflow_rules").select("*").order("created_at"),
      supabaseClient.rpc("crm_workflow_stats"),
    ]);
    if (r.error) message.error(r.error.message);
    setRules((r.data as any[]) ?? []);
    setStats((s.data as Stats[]) ?? []);
  }, [message]);
  useEffect(() => { load(); }, [load]);

  const act = async (q: PromiseLike<{ error: { message: string } | null }>, done?: string) => {
    const { error } = await q;
    if (error) message.error(error.message);
    else if (done) message.success(done);
    load();
  };

  return (
    <Card>
      <Space style={{ width: "100%", justifyContent: "space-between", marginBottom: 8 }} wrap>
        <Space>
          <Button aria-label="Back to settings" icon={<ArrowLeftOutlined />} onClick={() => navigate("/settings")} />
          <Title level={4} style={{ margin: 0 }}><ThunderboltOutlined /> Workflow rules</Title>
        </Space>
        <Button type="primary" icon={<PlusOutlined />} onClick={() => navigate("/settings/workflows/new")}>New rule</Button>
      </Space>
      <Text type="secondary">
        Let the CRM do repeated work: when something happens, if it matches, do this. Imported records don't start rules.
      </Text>

      {!rules ? <Spin style={{ display: "block", margin: 40 }} /> : !rules.length ? (
        <>
          <Title level={5} style={{ marginTop: 24 }}>Start with a ready rule</Title>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(240px, 1fr))", gap: 12 }}>
            {Object.entries(READY).map(([key, t]) => (
              <Card key={key} hoverable size="small" onClick={() => navigate(`/settings/workflows/${key}`)}>
                <Text strong>{t.title}</Text>
                <div><Text type="secondary" style={{ fontSize: 13 }}>{t.hint}</Text></div>
              </Card>
            ))}
          </div>
        </>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 12, marginTop: 16 }}>
          {rules.map((r) => {
            const s = stats.find((x) => x.rule_id === r.id);
            return (
              <Card key={r.id} size="small">
                <div style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center" }}>
                  <div style={{ flex: "1 1 260px", minWidth: 0 }}>
                    <Space wrap>
                      <Text strong>{r.name}</Text>
                      <Tag>{MODULES.find((m) => m.value === r.module)?.label}</Tag>
                      {s?.failed ? <Tag color="red">{plural(s.failed, "problem")}</Tag> : null}
                    </Space>
                    <div>
                      <Text type="secondary" style={{ fontSize: 13 }}>
                        {triggers(oneOf(r.module)).find((t) => t.value === r.trigger_type)?.label} · {plural(r.conditions.length, "condition")} · {plural(r.actions.length, "action")}
                      </Text>
                    </div>
                    <div>
                      <Text type="secondary" style={{ fontSize: 13 }}>
                        {s?.runs ? `Ran ${plural(s.runs, "time")}, last ${dayjs(s.last_at).format("DD MMM YYYY, HH:mm")}` : "Not run yet"}
                        {s?.waiting ? ` · ${plural(s.waiting, "action")} waiting` : ""}
                      </Text>
                    </div>
                  </div>
                  <Space wrap>
                    <Tooltip title={r.is_active ? "Turn the rule off" : "Turn the rule on"}>
                      <Switch checked={r.is_active} aria-label={`${r.name} on or off`}
                        onChange={(is_active) => act(supabaseClient.from("crm_workflow_rules").update({ is_active }).eq("id", r.id))} />
                    </Tooltip>
                    <Button icon={<HistoryOutlined />} onClick={() => setHistory(r)}>History</Button>
                    <Button icon={<EditOutlined />} onClick={() => navigate(`/settings/workflows/${r.id}`)}>Edit</Button>
                    <Popconfirm title="Delete this rule?" description="Its history and waiting actions are deleted too. Your records stay."
                      okText="Delete" okButtonProps={{ danger: true }}
                      onConfirm={() => act(supabaseClient.from("crm_workflow_rules").delete().eq("id", r.id), "Rule deleted")}>
                      <Button danger icon={<DeleteOutlined />} aria-label={`Delete ${r.name}`} />
                    </Popconfirm>
                  </Space>
                </div>
              </Card>
            );
          })}
        </div>
      )}
      <RunHistory rule={history} onClose={() => setHistory(null)} />
    </Card>
  );
};

// ---- Editor -------------------------------------------------------------------
type Option = { label: string; value: string };

// Fields a rule may change: not links, the pipeline, or what the CRM keeps by itself.
const canChange = (module: string, f: FieldDef) =>
  !["lookup", "pipeline"].includes(f.field_type) && !["owner_id", "next_follow_up_at"].includes(f.api_name) &&
  !(module === "deals" && f.api_name === "status");

const NewValue = ({ f, module, members, value, onChange }: {
  f: FieldDef; module: string; members: Option[]; value: any; onChange: (v: any) => void;
}) => {
  const { stages } = usePipelines();
  const width = { width: "100%" };
  switch (f.field_type) {
    case "picklist":
    case "multiselect":
    case "user":
    case "stage": {
      let opts: Option[] = Array.isArray(f.options) ? f.options : [];
      if (f.field_type === "user") opts = members;
      if (f.field_type === "stage") opts = [...new Map(stages.map((s) => [s.value, { value: s.value, label: s.label }])).values()];
      // Converting a lead is more than a status: it also makes the deal.
      if (module === "leads" && f.api_name === "status") opts = opts.filter((o) => o.value !== "converted");
      return <Select style={width} mode={f.field_type === "multiselect" ? "multiple" : undefined} showSearch allowClear optionFilterProp="label"
        placeholder="New value" options={opts} value={value ?? undefined} onChange={(v) => onChange(v ?? null)} />;
    }
    case "checkbox":
      return <Checkbox checked={!!value} onChange={(e) => onChange(e.target.checked)}>Checked</Checkbox>;
    case "number":
    case "decimal":
    case "currency":
    case "percent":
      return <InputNumber style={width} placeholder="New value" min={0} max={f.field_type === "percent" ? 100 : undefined}
        precision={f.field_type === "number" ? 0 : undefined} value={value} onChange={onChange} />;
    case "date":
    case "datetime": {
      const time = f.field_type === "datetime";
      return <DatePicker style={width} showTime={time} format={time ? "DD MMM YYYY HH:mm" : "DD MMM YYYY"} value={value ? dayjs(value) : null}
        onChange={(d) => onChange(d ? (time ? d.toISOString() : d.format("YYYY-MM-DD")) : null)} />;
    }
    default:
      return <Input placeholder="New value" value={value ?? ""} maxLength={2000} onChange={(e) => onChange(e.target.value || null)} />;
  }
};

const ActionCard = ({ a, module, fields, members, onChange, onRemove }: {
  a: Action; module: string; fields: FieldDef[]; members: Option[]; onChange: (a: Action) => void; onRemove: () => void;
}) => {
  const set = (p: Partial<Action>) => onChange({ ...a, ...p });
  const field = fields.find((f) => f.api_name === a.field);
  const unit = a.delay_unit ?? "days";
  const per = unit === "days" ? 24 : 1;
  const later = !!a.delay_hours;
  return (
    <div style={{ border: "1px solid #eef0f6", borderRadius: 10, padding: 12, background: "#fafbff" }}>
      <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
        <Select style={{ flex: 1 }} value={a.type} options={ACTIONS} aria-label="Action"
          onChange={(type) => onChange({ ...newAction(type), delay_hours: a.delay_hours, delay_unit: a.delay_unit })} />
        <Tooltip title="Remove"><Button icon={<DeleteOutlined />} aria-label="Remove action" onClick={onRemove} /></Tooltip>
      </div>
      <Space direction="vertical" style={{ width: "100%" }}>
        {a.type === "create_activity" ? (
          <>
            <Space.Compact style={{ width: "100%" }}>
              <Select style={{ width: 120 }} value={a.kind} options={ACTIVITY_TYPES.filter((t) => t.value !== "note")} aria-label="Type" onChange={(kind) => set({ kind })} />
              <Input value={a.subject} maxLength={200} placeholder="Subject" aria-label="Subject" onChange={(e) => set({ subject: e.target.value })} />
            </Space.Compact>
            <Text type="secondary" style={{ fontSize: 12 }}>{"{name}"} becomes the {oneOf(module)}'s name.</Text>
            <Space wrap>
              <span>Due after</span>
              <InputNumber min={0} max={365} precision={0} style={{ width: 80 }} value={a.due_value} aria-label="Due after" onChange={(v) => set({ due_value: v ?? 0 })} />
              <Select style={{ width: 170 }} value={a.due_unit} aria-label="Hours or days" onChange={(due_unit) => set({ due_unit })}
                options={[{ value: "hours", label: "hours" }, { value: "days", label: "days, at 10:00" }]} />
              <span>for</span>
              <Select style={{ width: 200 }} value={a.owner} showSearch optionFilterProp="label" aria-label="For" onChange={(owner) => set({ owner })}
                options={[{ value: "record", label: `The ${oneOf(module)}'s owner` }, ...members]} />
            </Space>
            <Input.TextArea rows={2} maxLength={2000} placeholder="Note (optional)" value={a.note} onChange={(e) => set({ note: e.target.value })} />
          </>
        ) : a.type === "assign" ? (
          <>
            <Select mode="multiple" style={{ width: "100%" }} placeholder="Choose one or more people" optionFilterProp="label"
              options={members} value={a.users} aria-label="People" onChange={(users) => set({ users })} />
            <Text type="secondary" style={{ fontSize: 12 }}>With more than one person, they take turns: each new {oneOf(module)} goes to the next one.</Text>
          </>
        ) : a.type === "update_field" ? (
          <>
            <Select showSearch optionFilterProp="label" style={{ width: "100%" }} placeholder="Field" value={a.field} aria-label="Field to change"
              options={fields.filter((f) => canChange(module, f)).map((f) => ({ value: f.api_name, label: f.label }))}
              onChange={(v) => { const f = fields.find((x) => x.api_name === v)!; set({ field: v, label: f.label, value: f.field_type === "checkbox" ? true : null }); }} />
            {field ? <NewValue f={field} module={module} members={members} value={a.value} onChange={(value) => set({ value })} /> : null}
            {field && (a.value == null || (Array.isArray(a.value) && !a.value.length)) ? <Text type="warning" style={{ fontSize: 12 }}>With no value, this empties the field.</Text> : null}
          </>
        ) : (
          <TagFilterSelect allowNew value={a.tags} onChange={(tags) => set({ tags })} />
        )}
        <Space wrap style={{ marginTop: 4 }}>
          <Radio.Group value={later} onChange={(e) => set(e.target.value ? { delay_hours: per, delay_unit: unit } : { delay_hours: 0 })}
            options={[{ value: false, label: "Right away" }, { value: true, label: "Wait first" }]} />
          {later ? (
            <Space.Compact>
              <InputNumber min={1} max={365} precision={0} style={{ width: 80 }} value={a.delay_hours! / per} aria-label="Wait"
                onChange={(v) => set({ delay_hours: (v || 1) * per, delay_unit: unit })} />
              <Select style={{ width: 90 }} value={unit} aria-label="Wait unit" options={[{ value: "hours", label: "hours" }, { value: "days", label: "days" }]}
                onChange={(u: "hours" | "days") => set({ delay_unit: u, delay_hours: (a.delay_hours! / per) * (u === "days" ? 24 : 1) })} />
            </Space.Compact>
          ) : null}
        </Space>
        {later ? <Text type="secondary" style={{ fontSize: 12 }}>After the wait, it happens only if the conditions still match.</Text> : null}
      </Space>
    </div>
  );
};

export const WorkflowEditor = () => <AdminOnly><WorkflowEditorInner /></AdminOnly>;

const Step = ({ word, title, children }: { word: string; title: string; children: React.ReactNode }) => (
  <Card size="small" style={{ marginTop: 16 }} title={<Space><Tag color="blue" style={{ margin: 0 }}>{word}</Tag>{title}</Space>}>
    <Space direction="vertical" size="middle" style={{ width: "100%" }}>{children}</Space>
  </Card>
);

const WorkflowEditorInner = () => {
  const { id = "new" } = useParams();
  const isNew = id === "new" || !!READY[id];
  const navigate = useNavigate();
  const { message } = App.useApp();
  const members = useMembers();
  const [rule, setRule] = useState<Rule | null>(() => (isNew ? { ...blank, ...READY[id]?.rule } : null));
  const [missing, setMissing] = useState(false);
  const [saving, setSaving] = useState(false);
  const { fields: own, isLoading } = useModuleFields(rule?.module ?? "leads", { everyField: true });

  useEffect(() => {
    if (isNew) return;
    supabaseClient.from("crm_workflow_rules").select("*").eq("id", id).maybeSingle()
      .then(({ data }) => (data ? setRule(data as Rule) : setMissing(true)));
  }, [id, isNew]);

  if (missing) return <Card><Empty description="This rule does not exist"><Button onClick={() => navigate("/settings/workflows")}>Back to workflow rules</Button></Empty></Card>;
  if (!rule) return <Spin style={{ display: "block", margin: "80px auto" }} />;

  const fields = [...own, TAG_FIELD, ...timeFields()];
  const patch = (p: Partial<Rule>) => setRule({ ...rule, ...p });
  const setCond = (i: number, p: Partial<Cond>) => patch({ conditions: rule.conditions.map((c, j) => (j === i ? { ...c, ...p } : c)) });
  const one = oneOf(rule.module);
  const isEdit = rule.trigger_type === "edited" || rule.trigger_type === "created_or_edited";
  const dates = fields.filter((f) => ["date", "datetime"].includes(f.field_type));
  const dateOnly = fields.find((f) => f.api_name === rule.trigger_field)?.field_type === "date";
  const direction = rule.offset_days < 0 ? "before" : rule.offset_days > 0 ? "after" : "on";

  const save = async () => {
    if (!rule.name.trim()) return message.error("Give the rule a name");
    if (["changed", "date"].includes(rule.trigger_type) && !rule.trigger_field) return message.error("Choose the field that starts this rule");
    if (!rule.conditions.every(isComplete)) return message.error("Fill in every condition, or remove the empty ones");
    if (rule.actions.some((a) => a.type === "update_field" && !a.field)) return message.error("Choose the field to change");
    setSaving(true);
    const { name, module, trigger_type, trigger_field, offset_days, at_time, frequency, match_any, conditions, actions, is_active } = rule;
    const row = { name, module, trigger_type, trigger_field, offset_days, at_time, frequency, match_any, conditions, actions, is_active };
    const { error } = isNew
      ? await supabaseClient.from("crm_workflow_rules").insert(row)
      : await supabaseClient.from("crm_workflow_rules").update(row).eq("id", id);
    setSaving(false);
    if (error) return message.error(error.message);
    message.success(is_active ? "Rule saved. It works from now on." : "Rule saved. It is off.");
    navigate("/settings/workflows");
  };

  return (
    <div style={{ maxWidth: 820 }}>
      <Space style={{ width: "100%", justifyContent: "space-between" }} wrap>
        <Space>
          <Button aria-label="Back to workflow rules" icon={<ArrowLeftOutlined />} onClick={() => navigate("/settings/workflows")} />
          <Title level={4} style={{ margin: 0 }}>{isNew ? "New workflow rule" : "Edit workflow rule"}</Title>
        </Space>
        <Space>
          <Button onClick={() => navigate("/settings/workflows")}>Cancel</Button>
          <Button type="primary" loading={saving} onClick={save}>Save rule</Button>
        </Space>
      </Space>

      <Card size="small" style={{ marginTop: 16 }}>
        <Space wrap size="middle" style={{ width: "100%" }}>
          <Input style={{ width: 340, maxWidth: "100%" }} value={rule.name} maxLength={120} placeholder="Rule name" aria-label="Rule name" onChange={(e) => patch({ name: e.target.value })} />
          <Select style={{ width: 150 }} value={rule.module} options={MODULES} aria-label="Works on" disabled={!isNew}
            onChange={(module) => patch({ module, trigger_field: null, conditions: [], actions: [newAction("create_activity")] })} />
          <Space><Switch checked={rule.is_active} aria-label="Rule on or off" onChange={(is_active) => patch({ is_active })} />{rule.is_active ? "On" : "Off"}</Space>
        </Space>
      </Card>

      <Step word="When" title="What starts this rule?">
        <Space wrap>
          <Select style={{ width: 260 }} value={rule.trigger_type} options={triggers(one)} aria-label="Starts when"
            onChange={(trigger_type) => patch({ trigger_type, trigger_field: null, offset_days: 0, frequency: ["edited", "created_or_edited"].includes(trigger_type) ? "enter" : "every" })} />
          {rule.trigger_type === "changed" ? (
            <Select showSearch optionFilterProp="label" style={{ width: 240 }} placeholder="Which field" loading={isLoading} value={rule.trigger_field} aria-label="Which field"
              options={fields.filter((f) => !["updated_at", "created_at", "next_follow_up_at"].includes(f.api_name)).map((f) => ({ value: f.api_name, label: f.label }))}
              onChange={(trigger_field) => patch({ trigger_field })} />
          ) : null}
        </Space>
        {rule.trigger_type === "date" ? (
          <Space wrap>
            {direction !== "on" ? (
              <InputNumber min={1} max={365} precision={0} style={{ width: 110 }} addonAfter="days" value={Math.abs(rule.offset_days)} aria-label="Days"
                onChange={(v) => patch({ offset_days: (direction === "before" ? -1 : 1) * (v || 1) })} />
            ) : null}
            <Select style={{ width: 110 }} value={direction} aria-label="Before, on or after"
              options={[{ value: "before", label: "before" }, { value: "on", label: "on" }, { value: "after", label: "after" }]}
              onChange={(d) => patch({ offset_days: d === "on" ? 0 : (d === "before" ? -1 : 1) * (Math.abs(rule.offset_days) || 1) })} />
            <Select showSearch optionFilterProp="label" style={{ width: 220 }} placeholder="Which date" loading={isLoading} value={rule.trigger_field} aria-label="Which date"
              options={dates.map((f) => ({ value: f.api_name, label: f.label }))} onChange={(trigger_field) => patch({ trigger_field })} />
            {dateOnly ? (
              <TimePicker format="HH:mm" minuteStep={15} allowClear={false} needConfirm={false} value={dayjs(`2000-01-01T${rule.at_time}`)} aria-label="Time"
                onChange={(t) => t && patch({ at_time: t.format("HH:mm") })} />
            ) : null}
          </Space>
        ) : null}
        {isEdit || rule.trigger_type === "changed" ? (
          <Space wrap>
            <span>Run it</span>
            <Select style={{ width: 330, maxWidth: "100%" }} value={rule.frequency} aria-label="How often" onChange={(frequency) => patch({ frequency })}
              options={[
                ...(isEdit ? [{ value: "enter", label: `Each time the ${one} starts to match` }] : []),
                { value: "every", label: isEdit ? "On every edit that matches" : "Every time it changes" },
                { value: "once", label: `Only once for each ${one}` },
              ]} />
          </Space>
        ) : null}
      </Step>

      <Step word="If" title="Which records?">
        {rule.conditions.length ? null : <Text type="secondary">No conditions: the rule works for every {one}.</Text>}
        {rule.conditions.length > 1 ? (
          <Radio.Group value={rule.match_any} onChange={(e) => patch({ match_any: e.target.value })}
            options={[{ value: false, label: "All conditions match (AND)" }, { value: true, label: "Any condition matches (OR)" }]} />
        ) : null}
        {rule.conditions.map((c, i) => {
          const f = fields.find((x) => x.api_name === c.field);
          return (
            <div key={i} style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              <Select showSearch optionFilterProp="label" placeholder="Field" style={{ flex: "1 1 170px" }} value={c.field || undefined} aria-label="Condition field"
                options={fields.map((x) => ({ value: x.api_name, label: x.label }))}
                onChange={(v) => setCond(i, { field: v, op: OPS[kindOf(fields.find((x) => x.api_name === v))][0].value, value: undefined, labels: undefined })} />
              <Select style={{ flex: "0 1 150px" }} value={c.op || undefined} placeholder="Condition" disabled={!f} options={OPS[kindOf(f)]} aria-label="Condition"
                onChange={(op) => setCond(i, { op, value: undefined, labels: undefined })} />
              <div style={{ flex: "2 1 200px" }}><ValueInput cond={c} f={f} members={members} onChange={(value, labels) => setCond(i, { value, labels })} /></div>
              <Button icon={<DeleteOutlined />} aria-label="Remove condition" onClick={() => patch({ conditions: rule.conditions.filter((_, j) => j !== i) })} />
            </div>
          );
        })}
        <Button type="dashed" icon={<PlusOutlined />} disabled={rule.conditions.length >= 20} onClick={() => patch({ conditions: [...rule.conditions, { field: "", op: "" }] })}>Add condition</Button>
      </Step>

      <Step word="Then" title="What should the CRM do?">
        {rule.actions.length > 1 ? <Text type="secondary">Done from top to bottom. To give a follow-up to the new owner, put "Assign an owner" first.</Text> : null}
        {rule.actions.map((a, i) => (
          <ActionCard key={i} a={a} module={rule.module} fields={own} members={members}
            onChange={(next) => patch({ actions: rule.actions.map((x, j) => (j === i ? next : x)) })}
            onRemove={() => patch({ actions: rule.actions.filter((_, j) => j !== i) })} />
        ))}
        <Button type="dashed" icon={<PlusOutlined />} disabled={rule.actions.length >= 10} onClick={() => patch({ actions: [...rule.actions, newAction("create_activity")] })}>Add action</Button>
      </Step>
      <Alert style={{ marginTop: 16 }} type="info" showIcon message="What a rule changes doesn't start other rules. Waiting actions and date rules are checked every 5 minutes, in India time." />
    </div>
  );
};
