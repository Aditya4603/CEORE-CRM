// Forms and detail views built from a module's field settings (crm_fields),
// Zoho-style: sections, two columns, order and "required" all come from the
// database, so Settings -> Modules & Fields can change them without code.
// Built-in fields bind to their real column; company-added fields (cf_*)
// bind to custom_fields.<api_name>.
import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useList, useOne, useBack } from "@refinedev/core";
import { useForm, useSelect } from "@refinedev/antd";
import {
  App,
  Button,
  Card,
  Checkbox,
  Col,
  DatePicker,
  Descriptions,
  Empty,
  Form,
  Grid,
  Input,
  InputNumber,
  Row,
  Select,
  Spin,
  Typography,
} from "antd";
import dayjs from "dayjs";
import { supabaseClient } from "../supabaseClient";
import { useIdentity } from "../identity";
import { contactName, labelFor } from "../pages/options";
import { Money } from "./ui";

export type FieldDef = {
  id: string;
  api_name: string;
  label: string;
  field_type: string;
  is_system: boolean;
  required: boolean;
  options: any;
  section: string;
  col: number;
  position: number;
  is_unused: boolean;
};

type Option = { label: string; value: string };

// Filled in automatically from ad links: shown on the lead, not on its form.
export const UTM_FIELDS = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content"];
// Kept up to date by the CRM itself (from the lead's follow-ups).
export const AUTO_FIELDS = [...UTM_FIELDS, "next_follow_up_at"];

// ---- Data hooks -----------------------------------------------------------
export type Layout = {
  id: string;
  module_id: string;
  name: string;
  is_standard: boolean;
  sections: string[] | null;
  placement: { field_id: string; section: string; col: number; position: number }[] | null;
  position: number;
};

// A module's layouts (Standard first) and which pipelines each deal layout uses.
export function useLayouts(moduleId?: string) {
  const { result, query } = useList<Layout>({
    resource: "crm_layouts",
    filters: [{ field: "module_id", operator: "eq", value: moduleId }],
    sorters: [{ field: "position", order: "asc" }],
    pagination: { pageSize: 100 },
    queryOptions: { enabled: !!moduleId },
  });
  const { result: links, query: linkQuery } = useList({
    resource: "crm_layout_pipelines",
    pagination: { pageSize: 1000 },
    queryOptions: { enabled: !!moduleId },
  });
  const layouts = useMemo(
    () => [...((result?.data as Layout[]) || [])].sort((a, b) => Number(b.is_standard) - Number(a.is_standard) || a.position - b.position),
    [result?.data],
  );
  const pipelinesOf = (layoutId?: string) =>
    ((links?.data as any[]) || []).filter((l) => l.layout_id === layoutId).map((l) => l.pipeline_id as string);
  return { layouts, pipelinesOf, isLoading: query.isLoading, refetch: () => Promise.all([query.refetch(), linkQuery.refetch()]) };
}

// Fields of one layout (default: Standard), placed in that layout's sections.
// everyField: every field used by any layout (for list columns and filters).
export function useModuleFields(moduleApi: string, opts: { layoutId?: string | null; everyField?: boolean } = {}) {
  const { result: modRes, query: modQuery } = useList({
    resource: "crm_modules",
    filters: [{ field: "api_name", operator: "eq", value: moduleApi }],
    pagination: { pageSize: 1 },
  });
  const baseModule = (modRes?.data as any[])?.[0];
  const { result: fieldRes, query: fieldQuery } = useList<FieldDef>({
    resource: "crm_fields",
    filters: [{ field: "module_id", operator: "eq", value: baseModule?.id }],
    sorters: [{ field: "position", order: "asc" }],
    pagination: { pageSize: 500 },
    queryOptions: { enabled: !!baseModule?.id },
  });
  const { layouts, pipelinesOf, isLoading: layoutsLoading } = useLayouts(baseModule?.id);
  const layout = layouts.find((l) => l.id === opts.layoutId) ?? layouts.find((l) => l.is_standard);

  const { module, fields } = useMemo(() => {
    const all = (fieldRes?.data as FieldDef[]) || [];
    if (opts.everyField) {
      const placed = new Set(layouts.flatMap((l) => (l.placement ?? []).map((p) => p.field_id)));
      return { module: baseModule, fields: all.filter((f) => !f.is_unused || placed.has(f.id)) };
    }
    if (!layout || layout.is_standard) return { module: baseModule, fields: all.filter((f) => !f.is_unused) };
    const byId = new Map(all.map((f) => [f.id, f]));
    const placedFields = (layout.placement ?? [])
      .filter((p) => byId.has(p.field_id))
      .map((p) => ({ ...byId.get(p.field_id)!, section: p.section, col: p.col, position: p.position, is_unused: false }));
    return { module: baseModule && { ...baseModule, sections: layout.sections ?? [] }, fields: placedFields };
  }, [fieldRes?.data, baseModule, layout, layouts, opts.everyField]);

  return {
    module,
    fields,
    layouts,
    layout,
    pipelineIds: layout ? pipelinesOf(layout.id) : [],
    isLoading: modQuery.isLoading || (!!baseModule?.id && (fieldQuery.isLoading || layoutsLoading)),
  };
}

// Pipelines the current form's layout may use (empty = all pipelines).
const LayoutPipelines = createContext<string[]>([]);

// Company members for "Owner" fields (crm_users RLS only shows your own row).
export function useMembers(): Option[] {
  const me = useIdentity();
  const [members, setMembers] = useState<Option[]>([]);
  useEffect(() => {
    supabaseClient.rpc("list_company_members").then(({ data }) => {
      setMembers(
        ((data as any[]) || []).map((m) => ({
          value: m.member_id,
          label: m.member_name || m.member_email,
        })),
      );
    });
  }, []);
  return useMemo(() => {
    // Sales reps can only own their own records (enforced by the database).
    if (me?.role === "rep") return [{ value: me.userId, label: me.name || me.email || "Me" }];
    const opts = [...members];
    if (me && !opts.some((o) => o.value === me.userId)) {
      opts.unshift({ value: me.userId, label: me.name || me.email || "Me" });
    }
    return opts;
  }, [members, me]);
}

export function usePipelines() {
  const { result: p } = useList({
    resource: "crm_pipelines",
    sorters: [{ field: "position", order: "asc" }],
    pagination: { pageSize: 100 },
  });
  const { result: s } = useList({
    resource: "crm_pipeline_stages",
    sorters: [{ field: "position", order: "asc" }],
    pagination: { pageSize: 500 },
  });
  return { pipelines: (p?.data as any[]) || [], stages: (s?.data as any[]) || [] };
}

// Lookup targets (module api_name -> table + how to show/search a row).
const LOOKUPS: Record<
  string,
  { resource: string; label: (r: any) => string; search: (q: string) => any[] }
> = {
  organizations: {
    resource: "crm_organizations",
    label: (r) => r?.name,
    search: (q) => [{ field: "name", operator: "contains", value: q }],
  },
  contacts: {
    resource: "crm_contacts",
    label: (r) => contactName(r),
    search: (q) => [
      {
        operator: "or",
        value: [
          { field: "first_name", operator: "contains", value: q },
          { field: "last_name", operator: "contains", value: q },
        ],
      },
    ],
  },
  leads: {
    resource: "crm_leads",
    label: (r) => (r ? contactName(r) : ""),
    search: (q) => [
      {
        operator: "or",
        value: [
          { field: "first_name", operator: "contains", value: q },
          { field: "last_name", operator: "contains", value: q },
          { field: "company_name", operator: "contains", value: q },
        ],
      },
    ],
  },
  deals: {
    resource: "crm_deals",
    label: (r) => r?.name,
    search: (q) => [{ field: "name", operator: "contains", value: q }],
  },
};

const fieldName = (f: FieldDef) => (f.is_system ? f.api_name : ["custom_fields", f.api_name]);
const fieldValue = (f: FieldDef, record: any) =>
  f.is_system ? record?.[f.api_name] : record?.custom_fields?.[f.api_name];
const listOptions = (f: FieldDef): Option[] => (Array.isArray(f.options) ? f.options : []);

// ---- Inputs that need their own data --------------------------------------
const LookupSelect = ({
  target,
  value,
  onChange,
  filterByOrg,
}: {
  target: string;
  value?: string;
  onChange?: (v: any) => void;
  filterByOrg?: boolean;
}) => {
  const cfg = LOOKUPS[target];
  const form = Form.useFormInstance();
  const orgId = Form.useWatch("organization_id", form) as string | undefined;
  const { selectProps } = useSelect<any>({
    resource: cfg.resource,
    optionLabel: cfg.label as any,
    optionValue: ((r: any) => r.id) as any,
    defaultValue: value,
    onSearch: cfg.search,
    // On a form with a Company field, contacts are limited to that company.
    filters:
      filterByOrg && orgId ? [{ field: "organization_id", operator: "eq", value: orgId }] : [],
  });

  // Picking a company auto-fills its first contact (keeps a valid choice).
  useEffect(() => {
    if (!filterByOrg || !orgId) return;
    const opts = (selectProps.options ?? []) as { value: any }[];
    if (opts.length === 0) return;
    if (!opts.some((o) => String(o.value) === String(value))) onChange?.(opts[0].value);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orgId, selectProps.options]);

  return (
    <Select {...(selectProps as any)} value={value} onChange={onChange} allowClear placeholder="Search…" />
  );
};

// Multi-pick of records (e.g. Company is Acme, Beta) for list filters.
// onChange also gives the picked names so filter chips can show them.
export const LookupFilterSelect = ({
  target,
  value,
  onChange,
}: {
  target: string;
  value?: string[];
  onChange: (v: string[], labels: string[]) => void;
}) => {
  const cfg = LOOKUPS[target];
  const { selectProps } = useSelect<any>({
    resource: cfg?.resource ?? "crm_organizations",
    optionLabel: (cfg?.label ?? ((r: any) => r?.name)) as any,
    optionValue: ((r: any) => r.id) as any,
    defaultValue: value,
    onSearch: cfg?.search,
  });
  return (
    <Select
      {...(selectProps as any)}
      mode="multiple"
      style={{ width: "100%" }}
      value={value ?? []}
      placeholder="Search…"
      onChange={(v: string[], opts: any) => onChange(v, ((opts as any[]) || []).map((o) => String(o?.label ?? "")))}
    />
  );
};

const PipelineSelect = ({
  value,
  onChange,
  isCreate,
}: {
  value?: string;
  onChange?: (v: any) => void;
  isCreate?: boolean;
}) => {
  const { pipelines: all } = usePipelines();
  // Only the pipelines linked to this layout (none linked = all pipelines).
  const allowed = useContext(LayoutPipelines);
  const pipelines = allowed.length ? all.filter((p) => allowed.includes(p.id)) : all;
  const allowedKey = allowed.join(",");
  useEffect(() => {
    if (!pipelines.length) return;
    const ok = pipelines.some((p) => p.id === value);
    if ((isCreate && !value) || (value && !ok)) {
      onChange?.((pipelines.find((p) => p.is_default) || pipelines[0]).id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isCreate, value, pipelines.length, allowedKey]);
  return (
    <Select
      value={value}
      onChange={onChange}
      options={pipelines.map((p) => ({ label: p.name, value: p.id }))}
    />
  );
};

// Stage list follows the chosen pipeline; switching pipeline resets the stage.
const StageSelect = ({ value, onChange }: { value?: string; onChange?: (v: any) => void }) => {
  const form = Form.useFormInstance();
  const pipelineId = Form.useWatch("pipeline_id", form);
  const { stages } = usePipelines();
  const mine = stages.filter((s) => s.pipeline_id === pipelineId);
  const options = mine.map((s) => ({ label: s.label, value: s.value }));
  // Picking a stage also fills Probability from that stage (it can still be edited).
  const pick = (v: string) => {
    onChange?.(v);
    const s = mine.find((x) => x.value === v);
    if (s && form.getFieldInstance?.("probability") !== undefined) form.setFieldValue("probability", s.probability);
  };
  useEffect(() => {
    if (mine.length && !mine.some((s) => s.value === value))
      pick((mine.find((s) => s.kind === "open") ?? mine[0]).value);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pipelineId, stages.length]);
  return <Select value={value} onChange={pick} options={options} />;
};

// ---- One field ------------------------------------------------------------
const numberFormat = {
  formatter: (v: any) => `${v ?? ""}`.replace(/\B(?=(\d{3})+(?!\d))/g, ","),
  parser: (v: any) => (v ? Number(String(v).replace(/,/g, "")) : null) as any,
};

const FieldItem = ({
  f,
  members,
  hasOrgField,
  hasStageField,
  isCreate,
}: {
  f: FieldDef;
  members: Option[];
  hasOrgField: boolean;
  hasStageField: boolean;
  isCreate: boolean;
}) => {
  const rules: any[] = f.required ? [{ required: true, message: `${f.label} is required` }] : [];
  if (f.field_type === "email") rules.push({ type: "email", message: "Enter a valid email" });
  const item: any = { label: f.label, name: fieldName(f), rules };
  let input: React.ReactNode;

  // A deal's status always follows its stage (the database enforces it).
  if (f.api_name === "status" && hasStageField) {
    return (
      <Form.Item {...item} rules={[]} extra="Set automatically from the stage">
        <Select options={listOptions(f)} disabled />
      </Form.Item>
    );
  }

  switch (f.field_type) {
    case "textarea":
      input = <Input.TextArea rows={3} />;
      break;
    case "picklist":
      input = <Select options={listOptions(f)} allowClear={!f.required} />;
      break;
    case "multiselect":
      input = <Select mode="multiple" options={listOptions(f)} allowClear />;
      break;
    case "date":
      item.getValueProps = (v: any) => ({ value: v ? dayjs(v) : undefined });
      item.normalize = (v: any) => (v ? dayjs(v).format("YYYY-MM-DD") : null);
      input = <DatePicker style={{ width: "100%" }} format="DD MMM YYYY" />;
      break;
    case "datetime":
      item.getValueProps = (v: any) => ({ value: v ? dayjs(v) : undefined });
      item.normalize = (v: any) => (v ? dayjs(v).toISOString() : null);
      input = <DatePicker showTime style={{ width: "100%" }} format="DD MMM YYYY HH:mm" />;
      break;
    case "number":
      input = <InputNumber style={{ width: "100%" }} precision={0} {...numberFormat} />;
      break;
    case "decimal":
    case "currency":
      input = <InputNumber style={{ width: "100%" }} min={0} {...numberFormat} />;
      break;
    case "percent":
      input = <InputNumber style={{ width: "100%" }} min={0} max={100} addonAfter="%" />;
      break;
    case "checkbox":
      item.valuePropName = "checked";
      input = <Checkbox />;
      break;
    case "user":
      input = <Select options={members} showSearch optionFilterProp="label" />;
      break;
    case "lookup":
      input = (
        <LookupSelect
          target={f.options?.target}
          filterByOrg={hasOrgField && f.options?.target === "contacts"}
        />
      );
      break;
    case "pipeline":
      input = <PipelineSelect isCreate={isCreate} />;
      break;
    case "stage":
      input = <StageSelect />;
      break;
    default: // text, email, phone, url
      input = <Input />;
  }
  return <Form.Item {...item}>{input}</Form.Item>;
};

// Groups fields into the module's sections, each with two columns.
function bySection(module: any, fields: FieldDef[]) {
  const order: string[] = Array.isArray(module?.sections) ? [...module.sections] : [];
  fields.forEach((f) => !order.includes(f.section) && order.push(f.section));
  const pos = (a: FieldDef, b: FieldDef) => a.position - b.position;
  return order
    .map((name) => {
      const fs = fields.filter((f) => f.section === name);
      return {
        name,
        col1: fs.filter((f) => f.col !== 2).sort(pos),
        col2: fs.filter((f) => f.col === 2).sort(pos),
      };
    })
    .filter((s) => s.col1.length + s.col2.length > 0);
}

// One column on phones: read the two columns row by row (left, right, left…).
const rowOrder = (a: FieldDef[], b: FieldDef[]) =>
  Array.from({ length: Math.max(a.length, b.length) }, (_, i) => [a[i], b[i]]).flat().filter(Boolean);

// ---- Form body (put inside <Form>) -----------------------------------------
export const FieldFormBody = ({
  module,
  fields: allFields,
  isLoading,
  isCreate = false,
  layouts = [],
  layoutId,
  onLayoutChange,
  pipelineIds = [],
  resetKey = 0,
}: {
  module: any;
  fields: FieldDef[];
  isLoading: boolean;
  isCreate?: boolean;
  layouts?: Layout[];
  layoutId?: string;
  onLayoutChange?: (id: string) => void;
  pipelineIds?: string[];
  resetKey?: number;
}) => {
  const fields = allFields.filter((f) => !AUTO_FIELDS.includes(f.api_name));
  const form = Form.useFormInstance();
  const members = useMembers();
  const me = useIdentity();
  const hasOrgField = fields.some((f) => f.api_name === "organization_id");
  const hasStageField = fields.some((f) => f.field_type === "stage");
  const isPhone = Grid.useBreakpoint().md === false;

  // New records: owner = me, required picklists start on their first option.
  useEffect(() => {
    if (!isCreate || !fields.length) return;
    const defaults: Record<string, any> = {};
    fields.forEach((f) => {
      if (!f.is_system || form.getFieldValue(f.api_name) != null) return;
      if (f.field_type === "user" && me) defaults[f.api_name] = me.userId;
      else if (f.api_name === "currency") defaults[f.api_name] = "INR";
      else if (f.field_type === "picklist" && f.required && listOptions(f).length)
        defaults[f.api_name] = listOptions(f)[0].value;
    });
    form.setFieldsValue(defaults);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isCreate, fields.length, me, resetKey]);

  if (isLoading) return <Spin style={{ display: "block", margin: "40px auto" }} />;
  if (!fields.length) return <Empty description="No fields are set up for this module" />;

  return (
    <LayoutPipelines.Provider value={pipelineIds}>
      {layouts.length > 1 && onLayoutChange ? (
        <Card size="small" style={{ marginBottom: 16 }}>
          <Form.Item label="Layout" style={{ marginBottom: 0 }}>
            <Select
              value={layoutId}
              onChange={onLayoutChange}
              options={layouts.map((l) => ({ label: l.name, value: l.id }))}
              style={{ maxWidth: 320 }}
            />
          </Form.Item>
        </Card>
      ) : null}
      {bySection(module, fields).map((s) => (isPhone ? { ...s, col1: rowOrder(s.col1, s.col2), col2: [] } : s)).map((s) => (
        <Card key={s.name} size="small" title={s.name} style={{ marginBottom: 16 }}>
          <Row gutter={24}>
            <Col xs={24} md={s.col2.length ? 12 : 24}>
              {s.col1.map((f) => (
                <FieldItem key={f.id} f={f} members={members} hasOrgField={hasOrgField} hasStageField={hasStageField} isCreate={isCreate} />
              ))}
            </Col>
            {s.col2.length ? (
              <Col xs={24} md={12}>
                {s.col2.map((f) => (
                  <FieldItem key={f.id} f={f} members={members} hasOrgField={hasOrgField} hasStageField={hasStageField} isCreate={isCreate} />
                ))}
              </Col>
            ) : null}
          </Row>
        </Card>
      ))}
    </LayoutPipelines.Provider>
  );
};

// Refine useForm + this module's fields. Saving merges custom_fields so values
// the form doesn't show (e.g. extra columns from an import) are never lost.
// The form follows the record's layout; new records can pick one.
const DUPLICATE_TABLES: Record<string, string> = {
  leads: "crm_leads", contacts: "crm_contacts", organizations: "crm_organizations",
};

// Records already in the CRM with the same email, phone/mobile or company name.
async function findDuplicates(table: string, v: any) {
  const ask = (phone?: string) =>
    supabaseClient.rpc("crm_find_duplicates", { p_table: table, p_email: v.email ?? null, p_phone: phone ?? null, p_name: v.name ?? null });
  const found = new Map<string, { label: string; matched: string }>();
  for (const phone of [v.phone, v.mobile !== v.phone ? v.mobile : undefined]) {
    if (phone === undefined && found.size) continue;
    const { data } = await ask(phone);
    ((data as any[]) || []).forEach((d) => found.set(d.id, { label: d.label || "(no name)", matched: d.matched }));
  }
  return [...found.values()];
}

export function useFieldForm(moduleApi: string) {
  // "Save & New" keeps the user on a fresh form; plain Save goes to the list.
  const andNew = useRef(false);
  const [resetKey, setResetKey] = useState(0);
  const { modal, message } = App.useApp();
  const back = useBack();
  const refineForm = useForm({
    redirect: false,
    onMutationSuccess: (data: any) => {
      if (andNew.current) {
        andNew.current = false;
        refineForm.form.resetFields();
        setResetKey((k) => k + 1);
        window.scrollTo({ top: 0 });
        message.success("Saved. Add the next one.");
      } else {
        refineForm.redirect("list", data?.data?.id);
      }
    },
  });
  const record = refineForm.query?.data?.data as any;
  const [chosen, setChosen] = useState<string>();
  const fieldsInfo = useModuleFields(moduleApi, { layoutId: chosen ?? record?.layout_id });
  const layout = fieldsInfo.layout;
  const formProps = {
    ...refineForm.formProps,
    onFinish: async (values: any) => {
      const save = () =>
        refineForm.onFinish({
          ...values,
          // Standard is stored as null (same as imported / webhook records).
          ...(layout ? { layout_id: layout.is_standard ? null : layout.id } : {}),
          custom_fields: { ...(record?.custom_fields ?? {}), ...(values?.custom_fields ?? {}) },
        });
      const table = DUPLICATE_TABLES[moduleApi];
      if (!refineForm.id && table) {
        const dups = await findDuplicates(table, values ?? {});
        if (dups.length) {
          return new Promise<void>((resolve) =>
            modal.confirm({
              title: "This may be a duplicate",
              content: (
                <div>
                  <div>Already in your CRM:</div>
                  <ul style={{ paddingLeft: 18, margin: "8px 0" }}>
                    {dups.map((d, i) => <li key={i}>{d.label} <Typography.Text type="secondary">(same {d.matched})</Typography.Text></li>)}
                  </ul>
                  <div>Save this one anyway?</div>
                </div>
              ),
              okText: "Save anyway",
              cancelText: "Don't save",
              onOk: async () => { await save(); resolve(); },
              onCancel: () => resolve(),
            }),
          );
        }
      }
      return save();
    },
  };
  const bodyProps = {
    module: fieldsInfo.module,
    fields: fieldsInfo.fields,
    isLoading: fieldsInfo.isLoading,
    layouts: fieldsInfo.layouts,
    layoutId: layout?.id,
    onLayoutChange: setChosen,
    pipelineIds: fieldsInfo.pipelineIds,
    resetKey,
  };
  const saving = !!refineForm.saveButtonProps.loading;
  const saveButtonProps = {
    ...refineForm.saveButtonProps,
    onClick: () => {
      andNew.current = false;
      refineForm.saveButtonProps.onClick?.();
    },
  };
  // Cancel · Save & New (new records only) · Save — shown in a bar that stays visible.
  const footerButtons = ({ defaultButtons }: { defaultButtons: React.ReactNode }) => (
    <>
      <Button onClick={() => back()} disabled={saving}>Cancel</Button>
      {!refineForm.id ? (
        <Button
          disabled={saving}
          onClick={() => {
            andNew.current = true;
            refineForm.form.submit();
          }}
        >
          Save &amp; New
        </Button>
      ) : null}
      {defaultButtons}
    </>
  );
  const footerButtonProps = { className: "crm-form-footer" };
  return { ...refineForm, formProps, saveButtonProps, footerButtons, footerButtonProps, record, ...fieldsInfo, bodyProps };
}

// ---- Read-only details -----------------------------------------------------
const LookupName = ({ target, id }: { target: string; id: string }) => {
  const cfg = LOOKUPS[target];
  const { result } = useOne({ resource: cfg?.resource, id, queryOptions: { enabled: !!cfg } });
  return <>{cfg?.label(result) || "—"}</>;
};

export const FieldValue = ({ f, record, members }: { f: FieldDef; record: any; members: Option[] }) => {
  const { pipelines, stages } = usePipelines();
  const v = fieldValue(f, record);
  if (f.field_type === "checkbox") return <>{v ? "Yes" : "No"}</>;
  if (v == null || v === "" || (Array.isArray(v) && !v.length)) return <>—</>;
  switch (f.field_type) {
    case "picklist":
      return <>{labelFor(listOptions(f), v)}</>;
    case "multiselect":
      return <>{(v as string[]).map((x) => labelFor(listOptions(f), x)).join(", ")}</>;
    case "date":
      return <>{dayjs(v).format("DD MMM YYYY")}</>;
    case "datetime":
      return <>{dayjs(v).format("DD MMM YYYY HH:mm")}</>;
    case "currency":
      return <Money value={v} currency={record?.currency} />;
    case "percent":
      return <>{v}%</>;
    case "user":
      return <>{members.find((m) => m.value === v)?.label || "—"}</>;
    case "lookup":
      return <LookupName target={f.options?.target} id={v} />;
    case "pipeline":
      return <>{pipelines.find((p) => p.id === v)?.name || "—"}</>;
    case "stage":
      return (
        <>
          {stages.find((s) => s.pipeline_id === record?.pipeline_id && s.value === v)?.label || v}
        </>
      );
    case "url":
      return (
        <a href={/^https?:\/\//.test(v) ? v : `https://${v}`} target="_blank" rel="noreferrer">
          {v}
        </a>
      );
    case "email":
      return <a href={`mailto:${v}`}>{v}</a>;
    default:
      return <span style={{ whiteSpace: "pre-wrap" }}>{String(v)}</span>;
  }
};

export const FieldDetails = ({ moduleApi, record }: { moduleApi: string; record: any }) => {
  const { module, fields, isLoading, layout, layouts } = useModuleFields(moduleApi, { layoutId: record?.layout_id });
  const members = useMembers();
  if (isLoading || !record) return <Spin />;
  return (
    <>
      {layouts.length > 1 && layout ? (
        <Descriptions size="small" column={1} style={{ marginBottom: 8 }}
          items={[{ key: "layout", label: "Layout", children: layout.name }]} />
      ) : null}
      {bySection(module, fields).map((s) => (
        <Descriptions
          key={s.name}
          title={s.name}
          size="small"
          column={{ xs: 1, md: 2 }}
          style={{ marginBottom: 16 }}
          items={[...s.col1, ...s.col2]
            .sort((a, b) => a.position - b.position || a.col - b.col)
            .map((f) => ({
              key: f.id,
              label: f.label,
              children: <FieldValue f={f} record={record} members={members} />,
            }))}
        />
      ))}
    </>
  );
};
