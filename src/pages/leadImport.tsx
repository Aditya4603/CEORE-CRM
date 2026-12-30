// Import leads, companies, contacts or deals from a Zoho (or other CRM) CSV export.
// 1. Pick file -> 2. Map columns (auto-matched) -> 3. Import in batches.
// Contacts and deals are linked to companies by Zoho id, then by name, so the
// order is companies -> contacts -> deals.
// Columns that aren't built-in become company fields (cf_*, stored in
// custom_fields) so every value in the export is kept and shown on the record.
// Re-importing the same file updates records by their Zoho "Record Id".
import { useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { useInvalidate } from "@refinedev/core";
import { Alert, Button, Card, Progress, Select, Space, Table, Typography, Upload } from "antd";
import { InboxOutlined, UploadOutlined } from "@ant-design/icons";
import dayjs from "dayjs";
import { supabaseClient } from "../supabaseClient";
import { getAccountContext } from "../identity";
import { useModuleFields, useMembers, usePipelines, type FieldDef } from "../components/fieldForm";

const BATCH = 500;
const NEW = "__new__";
const SKIP = "__skip__";
const OWNER = "owner_id";
const NEW_SECTION = "Additional Information";

// ---- CSV ------------------------------------------------------------------
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++; }
        else quoted = false;
      } else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

// ---- Column matching -----------------------------------------------------
type ModuleApi = "leads" | "organizations" | "contacts" | "deals";
// Links to other records, resolved by the database (crm_import_records).
const LINKS: Record<string, string> = {
  org_name: "Company (match by name)",
  org_external_id: "Company Record Id",
  contact_name: "Contact (match by name)",
  contact_external_id: "Contact Record Id",
};
const COMPANY_LINK = {
  "account name": "org_name", "company name": "org_name", company: "org_name",
  "account name.id": "org_external_id", "company name.id": "org_external_id",
};
// Zoho export names -> built-in columns (others match by field label).
// hidden: fields that can't be filled from a column (links, set by the pipeline).
const MODULES: Record<ModuleApi, {
  path: string; resource: string; plural: string; zoho: string;
  aliases: Record<string, string>; links: string[]; ignore: string[]; hidden: string[];
}> = {
  leads: {
    path: "/leads", resource: "crm_leads", plural: "leads", zoho: "Leads", links: [], ignore: ["lead name"], hidden: [],
    aliases: {
      "lead owner": OWNER, company: "company_name", "lead source": "source", "lead status": "status",
      description: "notes", designation: "title", "email secondary": "secondary_email",
    },
  },
  organizations: {
    path: "/organizations", resource: "crm_organizations", plural: "companies", zoho: "Accounts", links: [], ignore: [], hidden: [],
    aliases: {
      "account owner": OWNER, "company owner": OWNER, "account name": "name", employees: "size_band",
      "billing street": "address", "billing city": "city", "billing state": "state", "billing country": "country",
    },
  },
  contacts: {
    path: "/contacts", resource: "crm_contacts", plural: "contacts", zoho: "Contacts",
    links: ["org_name", "org_external_id"], ignore: ["contact name", "full name"], hidden: ["organization_id"],
    aliases: { "contact owner": OWNER, designation: "title", ...COMPANY_LINK },
  },
  deals: {
    path: "/deals", resource: "crm_deals", plural: "deals", zoho: "Deals",
    links: Object.keys(LINKS), ignore: [], hidden: ["organization_id", "primary_contact_id", "pipeline_id", "status"],
    aliases: {
      "deal owner": OWNER, "reason for loss": "lost_reason", ...COMPANY_LINK,
      "contact name": "contact_name", contact: "contact_name", "contact name.id": "contact_external_id",
    },
  },
};
const ALIASES: Record<string, string> = { "record id": "external_id", "created time": "created_at", tag: "tags", tags: "tags" };
// Zoho bookkeeping columns we don't keep (our CRM tracks these itself).
const IGNORE = new Set([
  "created by", "modified by", "modified time", "exchange rate",
  "change log time", "is converted", "locked",
]);
const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

const DATETIME_RE = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2})?$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
// Exports in the user's own format, e.g. 25/12/2025 or 12-25-2025 04:30 PM.
const LOCAL_DATE_RE = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})(\s.*)?$/;
// Day first unless some value in the column can only be month first.
const isMonthFirst = (values: string[]) => values.some((v) => Number(LOCAL_DATE_RE.exec(v)?.[2]) > 12);
function parseDate(v: string, monthFirst: boolean) {
  const m = LOCAL_DATE_RE.exec(v);
  if (!m) return dayjs(v);
  const [day, month] = monthFirst ? [m[2], m[1]] : [m[1], m[2]];
  if (Number(month) > 12) return dayjs("");
  return dayjs(`${m[3]}/${month}/${day}${m[4] ?? ""}`);
}
function inferType(values: string[]): string {
  const vs = values.filter(Boolean);
  if (vs.length && vs.every((v) => DATETIME_RE.test(v))) return "datetime";
  if (vs.length && vs.every((v) => DATE_RE.test(v))) return "date";
  if (vs.some((v) => v.length > 255)) return "textarea";
  return "text";
}

function slug(label: string, taken: Set<string>) {
  const base = "cf_" + (label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 44) || "field");
  let name = base;
  for (let i = 2; taken.has(name); i++) name = `${base}_${i}`;
  taken.add(name);
  return name;
}

type Col = { index: number; header: string; filled: number; sample: string; target: string; type: string };

// Turn one CSV cell into the value stored for its target field.
function convert(v: string, type: string, monthFirst: boolean): any {
  if (v === "") return undefined;
  switch (type) {
    case "number": {
      const n = parseInt(v.replace(/,/g, ""), 10);
      return Number.isFinite(n) ? n : undefined;
    }
    case "decimal":
    case "currency":
    case "percent": {
      const n = Number(v.replace(/^[^\d-]+|[%\s]+$|,/g, "")); // "₹ 1,50,000", "25%"
      return Number.isFinite(n) ? n : undefined;
    }
    case "checkbox":
      return /^(true|yes|1)$/i.test(v);
    case "datetime":
      return parseDate(v, monthFirst).isValid() ? parseDate(v, monthFirst).toISOString() : undefined;
    case "date":
      return parseDate(v, monthFirst).isValid() ? parseDate(v, monthFirst).format("YYYY-MM-DD") : undefined;
    default:
      return v;
  }
}

export const ImportButton = ({ moduleApi }: { moduleApi: ModuleApi }) => {
  const navigate = useNavigate();
  const m = MODULES[moduleApi];
  return <Button icon={<UploadOutlined />} onClick={() => navigate(`${m.path}/import`)}>Import {m.plural}</Button>;
};

export const RecordImport = ({ moduleApi }: { moduleApi: ModuleApi }) => {
  const mod = MODULES[moduleApi];
  const navigate = useNavigate();
  const invalidate = useInvalidate();
  const { module, fields: visibleFields, isLoading } = useModuleFields(moduleApi);
  const members = useMembers();
  const { pipelines, stages } = usePipelines();
  const [pipelineId, setPipelineId] = useState<string>();
  const [stageMap, setStageMap] = useState<Record<string, string>>({}); // stage in file -> our stage
  const [fileName, setFileName] = useState("");
  const [rows, setRows] = useState<string[][]>([]);
  const [cols, setCols] = useState<Col[]>([]);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [result, setResult] = useState<{ inserted: number; updated: number; fieldsAdded: number; noCompany: number; noContact: number } | null>(null);
  const [error, setError] = useState("");
  const [running, setRunning] = useState(false);

  const fields = visibleFields as FieldDef[];
  const byApi = useMemo(() => new Map(fields.map((f) => [f.api_name, f])), [fields]);

  const load = async (file: File) => {
    setError(""); setResult(null); setProgress(null);
    const all = parseCsv(await file.text());
    if (all.length < 2) { setError("The file has no data rows."); return; }
    const [header, ...data] = all;
    const byLabel = new Map(fields.map((f) => [norm(f.label), f.api_name]));
    const used = new Set<string>();
    setFileName(file.name);
    setRows(data);
    setCols(
      header.map((h, index) => {
        const values = data.map((r) => (r[index] ?? "").trim());
        // Zoho fills untouched number/checkbox columns with 0/false: count those as empty.
        const filled = values.filter((v) => v !== "" && v !== "0" && v.toLowerCase() !== "false").length;
        const key = norm(h);
        let target = mod.aliases[key] ?? ALIASES[key] ?? byLabel.get(key) ?? (byApi.has(key) ? key : NEW);
        if (mod.hidden.includes(target)) target = NEW;
        if (filled === 0 || IGNORE.has(key) || mod.ignore.includes(key) || (key.endsWith(".id") && !mod.aliases[key])) target = SKIP;
        if (target !== NEW && target !== SKIP) {
          if (used.has(target)) target = SKIP; // one column per field
          else used.add(target);
        }
        return { index, header: h.trim(), filled, sample: values.find(Boolean)?.slice(0, 60) ?? "", target, type: inferType(values) };
      }),
    );
  };

  // Deals: every stage in the file must become a stage of the chosen pipeline.
  const pipeline: string | undefined = pipelineId ?? pipelines.find((p) => p.is_default)?.id ?? pipelines[0]?.id;
  const pipelineStages = stages.filter((s) => s.pipeline_id === pipeline);
  const stageCol = moduleApi === "deals" ? cols.find((c) => c.target === "stage") : undefined;
  const fileStages = useMemo(
    () => (stageCol ? [...new Set(rows.map((r) => (r[stageCol.index] ?? "").trim()).filter(Boolean))] : []),
    [stageCol, rows],
  );
  const stageFor = (name: string): string | undefined => {
    if (pipelineStages.some((s) => s.value === stageMap[name])) return stageMap[name];
    const key = norm(name);
    const same = pipelineStages.find((s) => norm(s.label) === key || s.value === key);
    const kind = /^closed[ -]*won$/.test(key) ? "won" : /^closed[ -]*lost/.test(key) ? "lost" : "";
    return (same ?? pipelineStages.find((s) => s.kind === kind))?.value;
  };
  const stagesMissing = fileStages.filter((s) => !stageFor(s)).length;

  const run = async () => {
    setRunning(true); setError(""); setResult(null);
    try {
      const ctx = await getAccountContext();
      if (!ctx || !module) throw new Error("Not signed in to a CRM company");

      // 1. Create company fields for "New field" columns.
      const taken = new Set(fields.map((f) => f.api_name));
      let pos = Math.max(0, ...fields.filter((f) => f.section === NEW_SECTION).map((f) => f.position));
      const newCols = cols.filter((c) => c.target === NEW);
      const toCreate = newCols.map((c, i) => ({
        account_id: ctx.accountId,
        module_id: module.id,
        api_name: slug(c.header, taken),
        label: c.header.slice(0, 120),
        field_type: c.type,
        section: NEW_SECTION,
        col: (i % 2) + 1,
        position: i % 2 === 0 ? ++pos : pos,
      }));
      if (toCreate.length) {
        const { error: e } = await supabaseClient.from("crm_fields").insert(toCreate);
        if (e) throw new Error(`Could not add fields (only admins can): ${e.message}`);
      }
      const mapped = cols
        .filter((c) => c.target !== SKIP)
        .map((c) => {
          if (c.target === NEW) {
            const nf = toCreate[newCols.indexOf(c)];
            return { c, api: nf.api_name, type: nf.field_type, system: false };
          }
          if (c.target === OWNER || c.target in LINKS || c.target === "external_id" || c.target === "tags" || c.target === "created_at")
            return { c, api: c.target, type: c.target === "created_at" ? "datetime" : "text", system: true };
          const f = byApi.get(c.target)!;
          return { c, api: f.api_name, type: f.field_type, system: f.is_system };
        });

      const monthFirst = new Map(mapped.map((m) => [m, isMonthFirst(rows.map((r) => (r[m.c.index] ?? "").trim()))]));

      // 2. Build rows (owner matched by name; last row wins per Record Id).
      const memberByName = new Map(members.map((m) => [norm(String(m.label)), m.value]));
      const out = new Map<string, any>();
      rows.forEach((r, i) => {
        const rec: any = { custom_fields: {} };
        if (moduleApi === "deals") rec.pipeline_id = pipeline;
        for (const m of mapped) {
          const raw = (r[m.c.index] ?? "").trim();
          if (m.api === OWNER) { const id = memberByName.get(norm(raw)); if (id) rec.owner_id = id; continue; }
          if (moduleApi === "deals" && m.api === "stage") { rec.stage = stageFor(raw); continue; }
          if (m.api === "tags") { rec.tags = raw.split(/[,;]/).map((t) => t.trim()).filter(Boolean); continue; }
          const v = convert(raw, m.type, monthFirst.get(m)!);
          if (v === undefined) continue;
          if (m.system) rec[m.api] = v;
          else rec.custom_fields[m.api] = v;
        }
        out.set(rec.external_id ? `x:${rec.external_id}` : `r:${i}`, rec);
      });
      const records = [...out.values()];

      // 3. Picklist values from the file become options (e.g. Zoho statuses).
      for (const f of fields.filter((f) => f.field_type === "picklist" || f.field_type === "multiselect")) {
        const opts = Array.isArray(f.options) ? f.options : [];
        const have = new Set(opts.map((o: any) => o.value));
        const extra = new Set<string>();
        records.forEach((r) => {
          const v = f.is_system ? r[f.api_name] : r.custom_fields[f.api_name];
          if (typeof v === "string" && !have.has(v)) extra.add(v);
        });
        if (extra.size) {
          await supabaseClient.from("crm_fields")
            .update({ options: [...opts, ...[...extra].map((v) => ({ label: v, value: v }))] })
            .eq("id", f.id);
        }
      }

      // 4. Send in batches.
      let inserted = 0, updated = 0, noCompany = 0, noContact = 0;
      setProgress({ done: 0, total: records.length });
      for (let i = 0; i < records.length; i += BATCH) {
        const { data, error: e } = moduleApi === "leads"
          ? await supabaseClient.rpc("crm_import_leads", { p_rows: records.slice(i, i + BATCH) })
          : await supabaseClient.rpc("crm_import_records", { p_module: moduleApi, p_rows: records.slice(i, i + BATCH) });
        if (e) throw new Error(`Stopped at rows ${i + 1}-${i + BATCH}: ${e.message}. Rows before this are saved; importing the file again is safe.`);
        inserted += (data as any).inserted; updated += (data as any).updated;
        noCompany += (data as any).no_company ?? 0; noContact += (data as any).no_contact ?? 0;
        setProgress({ done: Math.min(i + BATCH, records.length), total: records.length });
      }
      setResult({ inserted, updated, fieldsAdded: toCreate.length, noCompany, noContact });
      invalidate({ resource: mod.resource, invalidates: ["list"] });
      invalidate({ resource: "crm_fields", invalidates: ["list"] });
    } catch (e: any) {
      setError(e?.message || String(e));
    } finally {
      setRunning(false);
    }
  };

  const unmatchedOwners = useMemo(() => {
    const oc = cols.find((c) => c.target === OWNER);
    if (!oc) return [];
    const names = new Set(members.map((m) => norm(String(m.label))));
    return [...new Set(rows.map((r) => (r[oc.index] ?? "").trim()).filter((n) => n && !names.has(norm(n))))];
  }, [cols, rows, members]);

  const targetOptions = [
    { label: "➕ New field", value: NEW },
    { label: "Don't import", value: SKIP },
    { label: "Owner (match by name)", value: OWNER },
    { label: "Record Id (for re-import)", value: "external_id" },
    { label: "Created Time", value: "created_at" },
    { label: "Tags", value: "tags" },
    ...mod.links.map((k) => ({ label: LINKS[k], value: k })),
    ...fields.filter((f) => f.api_name !== OWNER && !mod.hidden.includes(f.api_name)).map((f) => ({ label: f.label, value: f.api_name })),
  ];
  const counts = {
    fields: cols.filter((c) => c.target !== NEW && c.target !== SKIP).length,
    added: cols.filter((c) => c.target === NEW).length,
    skipped: cols.filter((c) => c.target === SKIP).length,
  };

  return (
    <Card title={`Import ${mod.plural}`} extra={<Button onClick={() => navigate(mod.path)}>Back to {mod.plural}</Button>} loading={isLoading}>
      <Space direction="vertical" style={{ width: "100%" }} size="large">
        {mod.links.length ? (
          <Alert type="info" showIcon message={`Import companies first, then contacts${moduleApi === "deals" ? ", then deals" : ""}, so the links between them are kept.`} />
        ) : null}
        <Upload.Dragger
          accept=".csv,text/csv"
          showUploadList={false}
          beforeUpload={(file) => { load(file); return false; }}
          disabled={running}
        >
          <p className="ant-upload-drag-icon"><InboxOutlined /></p>
          <p className="ant-upload-text">{fileName || "Click or drop a CSV file here"}</p>
          <p className="ant-upload-hint">Zoho: {mod.zoho} → ⋯ → Export {mod.zoho} → CSV. Other CRMs: any CSV with a header row.</p>
        </Upload.Dragger>

        {cols.length ? (
          <>
            <Typography.Text>
              {rows.length.toLocaleString("en-IN")} rows · {cols.length} columns — {counts.fields} go to existing fields,{" "}
              {counts.added} become new fields, {counts.skipped} skipped (empty or Zoho bookkeeping).
            </Typography.Text>
            {unmatchedOwners.length ? (
              <Alert
                type="info"
                showIcon
                message={`${unmatchedOwners.length} owner(s) aren't users in this CRM yet — their ${mod.plural} will be owned by you: ${unmatchedOwners.slice(0, 8).join(", ")}${unmatchedOwners.length > 8 ? "…" : ""}`}
              />
            ) : null}
            {fileStages.length ? (
              <Card size="small" title="Deal stages">
                <Space direction="vertical" style={{ width: "100%" }}>
                  <Space>Pipeline
                    <Select style={{ minWidth: 220 }} value={pipeline} onChange={setPipelineId} disabled={running}
                      options={pipelines.map((p) => ({ label: p.name, value: p.id }))} />
                  </Space>
                  {fileStages.map((s) => (
                    <Space key={s}>
                      <span style={{ display: "inline-block", width: 260 }}>{s}</span>→
                      <Select style={{ minWidth: 220 }} placeholder="Choose a stage" value={stageFor(s)} disabled={running}
                        status={stageFor(s) ? undefined : "error"} onChange={(v) => setStageMap((m) => ({ ...m, [s]: v }))}
                        options={pipelineStages.map((x) => ({ label: x.label, value: x.value }))} />
                    </Space>
                  ))}
                  <Typography.Text type="secondary">Need the same stages as Zoho? Add them in Settings → Pipelines first.</Typography.Text>
                </Space>
              </Card>
            ) : null}
            <Table
              size="small"
              rowKey="index"
              dataSource={cols}
              pagination={{ pageSize: 50 }}
              columns={[
                { title: "Column in file", dataIndex: "header" },
                { title: "Filled", dataIndex: "filled", width: 90, render: (n: number) => n.toLocaleString("en-IN") },
                { title: "Example", dataIndex: "sample", ellipsis: true },
                {
                  title: "Import as",
                  width: 280,
                  render: (_: any, c: Col) => (
                    <Select
                      style={{ width: "100%" }}
                      value={c.target}
                      showSearch
                      optionFilterProp="label"
                      options={targetOptions}
                      onChange={(v) => setCols((cs) => cs.map((x) => (x.index === c.index ? { ...x, target: v } : x)))}
                      disabled={running}
                    />
                  ),
                },
              ]}
            />
            <Button type="primary" onClick={run} loading={running} disabled={!!result || stagesMissing > 0}>
              Import {rows.length.toLocaleString("en-IN")} {mod.plural}
            </Button>
          </>
        ) : null}

        {progress ? <Progress percent={Math.round((progress.done / Math.max(progress.total, 1)) * 100)} format={() => `${progress.done.toLocaleString("en-IN")} / ${progress.total.toLocaleString("en-IN")}`} /> : null}
        {error ? <Alert type="error" showIcon message={error} /> : null}
        {result ? (
          <Alert
            type="success"
            showIcon
            message={`Done: ${result.inserted.toLocaleString("en-IN")} new ${mod.plural}, ${result.updated.toLocaleString("en-IN")} updated, ${result.fieldsAdded} new fields added.`}
            action={<Button onClick={() => navigate(mod.path)}>View {mod.plural}</Button>}
          />
        ) : null}
        {result && result.noCompany + result.noContact > 0 ? (
          <Alert
            type="warning"
            showIcon
            message={`Not linked: ${result.noCompany.toLocaleString("en-IN")} without a matching company${moduleApi === "deals" ? `, ${result.noContact.toLocaleString("en-IN")} without a matching contact` : ""}. Import the missing records, then import this file again to link them.`}
          />
        ) : null}
      </Space>
    </Card>
  );
};
