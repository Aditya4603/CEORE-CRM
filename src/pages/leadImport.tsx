// Import leads from a Zoho (or other CRM) CSV export.
// 1. Pick file -> 2. Map columns (auto-matched) -> 3. Import in batches.
// Columns that aren't built-in become company fields (cf_*, stored in
// custom_fields) so every value in the export is kept and shown on the lead.
// Re-importing the same file updates leads by their Zoho "Record Id".
import { useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { useInvalidate } from "@refinedev/core";
import { Alert, Button, Card, Progress, Select, Space, Table, Typography, Upload } from "antd";
import { InboxOutlined } from "@ant-design/icons";
import dayjs from "dayjs";
import { supabaseClient } from "../supabaseClient";
import { getAccountContext } from "../identity";
import { useModuleFields, useMembers, type FieldDef } from "../components/fieldForm";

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
// Zoho export names -> built-in lead columns (others match by field label).
const ALIASES: Record<string, string> = {
  "record id": "external_id",
  "lead owner": OWNER,
  company: "company_name",
  "lead source": "source",
  "lead status": "status",
  "created time": "created_at",
  description: "notes",
  designation: "title",
  "email secondary": "secondary_email",
};
// Zoho bookkeeping columns we don't keep (our CRM tracks these itself).
const IGNORE = new Set([
  "lead name", "created by", "modified by", "modified time", "exchange rate",
  "change log time", "is converted", "locked",
]);
const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

const DATETIME_RE = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2})?$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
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
function convert(v: string, type: string): any {
  if (v === "") return undefined;
  switch (type) {
    case "number": {
      const n = parseInt(v.replace(/,/g, ""), 10);
      return Number.isFinite(n) ? n : undefined;
    }
    case "decimal":
    case "currency":
    case "percent": {
      const n = Number(v.replace(/,/g, ""));
      return Number.isFinite(n) ? n : undefined;
    }
    case "checkbox":
      return /^(true|yes|1)$/i.test(v);
    case "datetime":
      return dayjs(v).isValid() ? dayjs(v).toISOString() : undefined;
    case "date":
      return dayjs(v).isValid() ? dayjs(v).format("YYYY-MM-DD") : undefined;
    default:
      return v;
  }
}

export const LeadImport = () => {
  const navigate = useNavigate();
  const invalidate = useInvalidate();
  const { module, fields: visibleFields, isLoading } = useModuleFields("leads");
  const members = useMembers();
  const [fileName, setFileName] = useState("");
  const [rows, setRows] = useState<string[][]>([]);
  const [cols, setCols] = useState<Col[]>([]);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [result, setResult] = useState<{ inserted: number; updated: number; fieldsAdded: number } | null>(null);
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
        let target = ALIASES[key] ?? byLabel.get(key) ?? (byApi.has(key) ? key : NEW);
        if (filled === 0 || IGNORE.has(key) || key.endsWith(".id")) target = SKIP;
        if (target !== NEW && target !== SKIP) {
          if (used.has(target)) target = SKIP; // one column per field
          else used.add(target);
        }
        return { index, header: h.trim(), filled, sample: values.find(Boolean)?.slice(0, 60) ?? "", target, type: inferType(values) };
      }),
    );
  };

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
          if (c.target === OWNER || c.target === "external_id" || c.target === "created_at")
            return { c, api: c.target, type: c.target === "created_at" ? "datetime" : "text", system: true };
          const f = byApi.get(c.target)!;
          return { c, api: f.api_name, type: f.field_type, system: f.is_system };
        });

      // 2. Build rows (owner matched by name; last row wins per Record Id).
      const memberByName = new Map(members.map((m) => [norm(String(m.label)), m.value]));
      const out = new Map<string, any>();
      rows.forEach((r, i) => {
        const rec: any = { custom_fields: {} };
        for (const m of mapped) {
          const raw = (r[m.c.index] ?? "").trim();
          if (m.api === OWNER) { const id = memberByName.get(norm(raw)); if (id) rec.owner_id = id; continue; }
          const v = convert(raw, m.type);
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
      let inserted = 0, updated = 0;
      setProgress({ done: 0, total: records.length });
      for (let i = 0; i < records.length; i += BATCH) {
        const { data, error: e } = await supabaseClient.rpc("crm_import_leads", { p_rows: records.slice(i, i + BATCH) });
        if (e) throw new Error(`Stopped at rows ${i + 1}-${i + BATCH}: ${e.message}. Rows before this are saved; importing the file again is safe.`);
        inserted += (data as any).inserted; updated += (data as any).updated;
        setProgress({ done: Math.min(i + BATCH, records.length), total: records.length });
      }
      setResult({ inserted, updated, fieldsAdded: toCreate.length });
      invalidate({ resource: "crm_leads", invalidates: ["list"] });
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
    { label: "Lead Owner (match by name)", value: OWNER },
    { label: "Record Id (for re-import)", value: "external_id" },
    { label: "Created Time", value: "created_at" },
    ...fields.filter((f) => f.api_name !== OWNER).map((f) => ({ label: f.label, value: f.api_name })),
  ];
  const counts = {
    fields: cols.filter((c) => c.target !== NEW && c.target !== SKIP).length,
    added: cols.filter((c) => c.target === NEW).length,
    skipped: cols.filter((c) => c.target === SKIP).length,
  };

  return (
    <Card title="Import leads" extra={<Button onClick={() => navigate("/leads")}>Back to leads</Button>} loading={isLoading}>
      <Space direction="vertical" style={{ width: "100%" }} size="large">
        <Upload.Dragger
          accept=".csv,text/csv"
          showUploadList={false}
          beforeUpload={(file) => { load(file); return false; }}
          disabled={running}
        >
          <p className="ant-upload-drag-icon"><InboxOutlined /></p>
          <p className="ant-upload-text">{fileName || "Click or drop a CSV file here"}</p>
          <p className="ant-upload-hint">Zoho: Leads → ⋯ → Export Leads → CSV. Other CRMs: any CSV with a header row.</p>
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
                message={`${unmatchedOwners.length} lead owner(s) aren't users in this CRM yet — their leads will be owned by you: ${unmatchedOwners.slice(0, 8).join(", ")}${unmatchedOwners.length > 8 ? "…" : ""}`}
              />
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
            <Button type="primary" onClick={run} loading={running} disabled={!!result}>
              Import {rows.length.toLocaleString("en-IN")} leads
            </Button>
          </>
        ) : null}

        {progress ? <Progress percent={Math.round((progress.done / Math.max(progress.total, 1)) * 100)} format={() => `${progress.done.toLocaleString("en-IN")} / ${progress.total.toLocaleString("en-IN")}`} /> : null}
        {error ? <Alert type="error" showIcon message={error} /> : null}
        {result ? (
          <Alert
            type="success"
            showIcon
            message={`Done: ${result.inserted.toLocaleString("en-IN")} new leads, ${result.updated.toLocaleString("en-IN")} updated, ${result.fieldsAdded} new fields added.`}
            action={<Button onClick={() => navigate("/leads")}>View leads</Button>}
          />
        ) : null}
      </Space>
    </Card>
  );
};
