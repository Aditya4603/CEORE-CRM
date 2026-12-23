// Find leads, Companies tab: search our own database (crm_directory) by a campaign's
// keywords and the filters, save matches as leads, and let admins import a CSV file.
import { useEffect, useState } from "react";
import { useInvalidate } from "@refinedev/core";
import { Alert, App, Button, Checkbox, Input, Modal, Select, Space, Table, Tag, Typography, Upload } from "antd";
import { MailOutlined, UploadOutlined } from "@ant-design/icons";
import dayjs from "dayjs";
import { supabaseClient } from "../supabaseClient";
import { parseCsv } from "../pages/leadImport";
import { callFinder, savedMessage, type Campaign, type Contact } from "./finderApi";
import { WriteEmails } from "./outreach";

const { Text } = Typography;

type Match = {
  id: string; name: string; website: string; industry: string | null; business_type: string | null; products: string | null;
  city: string | null; state: string | null; employees: string | null; turnover: string | null; description: string | null;
  contact_name: string | null; email: string | null; phone: string | null; consent_source: string | null;
  consent_on: string | null; matched: string[]; known: boolean; total: number; found?: Contact;
};

// Keep these the same as in crm_directory_import.
const BUSINESS_TYPES = ["Manufacturer", "Distributor", "Retailer", "Service", "Exporter"];
const EMPLOYEES = ["1-10", "11-50", "51-200", "201-1000", "1000+"];
const TURNOVER = ["Under 1 Cr", "1-10 Cr", "10-100 Cr", "100 Cr+"];

const HEADERS: Record<string, string> = {
  company: "name", "company name": "name", name: "name", website: "website", url: "website", industry: "industry",
  category: "industry", "business type": "business_type", products: "products", city: "city", state: "state",
  employees: "employees", turnover: "turnover", description: "description", "contact name": "contact_name",
  email: "email", phone: "phone", mobile: "phone", "consent source": "consent_source", "consent date": "consent_on",
};

const ImportCompanies = ({ onClose }: { onClose: () => void }) => {
  const [rows, setRows] = useState<Record<string, string>[]>([]);
  const [fileName, setFileName] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<{ saved: number; dropped: number; ignored: number } | null>(null);

  const load = async (file: File) => {
    setError(""); setResult(null); setRows([]); setFileName(file.name);
    const [header = [], ...data] = parseCsv(await file.text());
    const keys = header.map((h) => HEADERS[h.trim().toLowerCase().replace(/[\s_]+/g, " ")]);
    if (!keys.includes("name")) { setError('The file needs a "Company" column.'); return; }
    setRows(data.map((r) => {
      const row: Record<string, string> = {};
      keys.forEach((k, i) => { const v = (r[i] ?? "").trim(); if (k && v && !row[k]) row[k] = v; });
      if (row.consent_on && !(/^\d{4}-\d{2}-\d{2}$/.test(row.consent_on) && dayjs(row.consent_on).isValid())) delete row.consent_on;
      return row;
    }).filter((r) => r.name));
  };

  const run = async () => {
    setBusy(true); setError("");
    let saved = 0, dropped = 0, ignored = 0;
    try {
      for (let i = 0; i < rows.length; i += 500) {
        const { data, error: e } = await supabaseClient.rpc("crm_directory_import", { p_rows: rows.slice(i, i + 500) });
        if (e) throw new Error(`${e.message}. ${saved} companies were saved before this.`);
        saved += data.saved; dropped += data.contacts_dropped; ignored += data.values_ignored;
      }
      setResult({ saved, dropped, ignored });
    } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  };

  return (
    <Modal open title="Import companies" onCancel={onClose} okText={`Import ${rows.length || ""} companies`} onOk={run}
      confirmLoading={busy} okButtonProps={{ disabled: !rows.length || !agreed || !!result }} cancelText="Close">
      <Space orientation="vertical" style={{ width: "100%" }}>
        <Text>CSV columns: Company, Website, Industry, Business Type, Products, City, State, Employees, Turnover, Description.</Text>
        <Text type="secondary">
          Business Type: {BUSINESS_TYPES.join(", ")}. Employees: {EMPLOYEES.join(", ")}. Turnover: {TURNOVER.join(", ")}.
        </Text>
        <Text type="secondary">
          Contact Name, Email and Phone are kept only on rows that also have Consent Source (where the person agreed)
          and Consent Date (YYYY-MM-DD).
        </Text>
        <Upload accept=".csv,text/csv" showUploadList={false} beforeUpload={(f) => { load(f); return false; }}>
          <Button icon={<UploadOutlined />}>{fileName || "Choose CSV file"}</Button>
        </Upload>
        <Checkbox checked={agreed} onChange={(e) => setAgreed(e.target.checked)}>
          We have the right to use this data, and it was not copied from another website.
        </Checkbox>
        {error ? <Alert type="error" showIcon title={error} /> : null}
        {result ? (
          <Alert type="success" showIcon title={[
            `${result.saved} companies saved.`,
            result.dropped ? `Contact details were left out of ${result.dropped} rows with no consent record.` : "",
            result.ignored ? `${result.ignored} rows had a Business Type, Employees or Turnover that is not on the list, so it was left empty.` : "",
          ].filter(Boolean).join(" ")} />
        ) : null}
      </Space>
    </Modal>
  );
};

type Filters = { p_industry?: string; p_business_type?: string; p_state?: string; p_employees?: string; p_turnover?: string; p_city?: string };

export const CompanyMatches = ({ campaign, seller, onImported, onDrafted }: {
  campaign: Campaign; seller: { company: string; offer: string }; onImported: () => void; onDrafted: () => void;
}) => {
  const { message } = App.useApp();
  const invalidate = useInvalidate();
  const { keywords } = campaign;
  const [filters, setFilters] = useState<Filters>({});
  const [options, setOptions] = useState<{ total: number; industries: string[]; states: string[] } | null>(null);
  const [rows, setRows] = useState<Match[]>([]);
  const [loading, setLoading] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState<"" | "contact" | "save">("");
  const [writing, setWriting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [imports, setImports] = useState(0);
  const [isAdmin, setIsAdmin] = useState(false);

  useEffect(() => { supabaseClient.rpc("crm_is_admin").then(({ data }) => setIsAdmin(!!data)); }, []);
  useEffect(() => { supabaseClient.rpc("crm_directory_options").then(({ data }) => setOptions(data)); }, [imports]);

  // Searches again whenever the keywords or a filter change.
  useEffect(() => {
    let stale = false;
    setPicked([]);
    if (!keywords.length) { setRows([]); setLoading(false); return; }
    setLoading(true);
    supabaseClient.rpc("crm_directory_search", { p_keywords: keywords, ...filters }).then(({ data, error }) => {
      if (stale) return;
      if (error) message.error(error.message);
      setRows(data ?? []); setLoading(false);
    });
    return () => { stale = true; };
  }, [keywords, filters, imports]);

  const run = async (kind: typeof busy, work: () => Promise<void>) => {
    setBusy(kind);
    try { await work(); } catch (e: any) { message.error(e?.message || "Something went wrong"); } finally { setBusy(""); }
  };

  const chosen = rows.filter((r) => picked.includes(r.id) && !r.known);
  const noContact = chosen.filter((r) => !r.email && !r.found && r.website);

  const recipients = chosen.map((r) => ({ id: r.id, name: r.name, email: r.email || r.found?.email || "" })).filter((r) => r.email);

  const findContacts = () =>
    run("contact", async () => {
      for (const r of noContact) {
        const found = await callFinder({ action: "contact", company: r.name, website: r.website });
        setRows((all) => all.map((x) => (x.id === r.id ? { ...x, found } : x)));
      }
    });

  const save = () =>
    run("save", async () => {
      const { data, error } = await supabaseClient.rpc("crm_lead_finder_save", {
        p_rows: chosen.map((r) => ({
          external_id: `company:${r.id}`, last_name: r.contact_name || "", company_name: r.name, city: r.city,
          email: r.email || r.found?.email || null, phone: r.phone || r.found?.phone || null, website: r.website || null,
          notes: [
            `Campaign: ${campaign.name}`, `Matched keywords: ${r.matched.join(", ")}`, r.description,
            r.consent_source ? `Agreed to be contacted: ${r.consent_source}, ${r.consent_on}` : "",
            !r.email && r.found?.email ? "The email is published on the company's website." : "",
          ].filter(Boolean).join("\n"),
        })),
      });
      if (error) throw new Error(error.message);
      const saved = new Set(chosen.map((r) => r.id));
      setRows((all) => all.map((r) => (saved.has(r.id) ? { ...r, known: true } : r)));
      setPicked([]);
      invalidate({ resource: "crm_leads", invalidates: ["list"] });
      message.success(savedMessage(data));
    });

  const filter = (key: keyof Filters, label: string, values: string[]) => (
    <Select allowClear showSearch placeholder={label} aria-label={label} style={{ width: 165 }} value={filters[key]}
      onChange={(v) => setFilters((f) => ({ ...f, [key]: v }))} options={values.map((v) => ({ value: v, label: v }))} />
  );
  const setCity = (v: string) => {
    if (v.trim() !== (filters.p_city ?? "")) setFilters((f) => ({ ...f, p_city: v.trim() || undefined }));
  };
  const total = rows[0]?.total ?? 0;

  return (
    <>
      <Space wrap style={{ marginBottom: 12 }}>
        {filter("p_industry", "Industry", options?.industries ?? [])}
        {filter("p_business_type", "Business type", BUSINESS_TYPES)}
        {filter("p_state", "State", options?.states ?? [])}
        <Input allowClear placeholder="City" aria-label="City" style={{ width: 130 }} maxLength={100}
          onBlur={(e) => setCity(e.target.value)} onPressEnter={(e) => setCity(e.currentTarget.value)}
          onChange={(e) => { if (!e.target.value) setCity(""); }} />
        {filter("p_employees", "Employees", EMPLOYEES)}
        {filter("p_turnover", "Turnover", TURNOVER)}
      </Space>
      <Space wrap style={{ marginBottom: 12 }}>
        <Text strong>{total.toLocaleString("en-IN")} {total === 1 ? "company" : "companies"} found</Text>
        {total > rows.length ? <Text type="secondary">Showing the best {rows.length}</Text> : null}
        <Button icon={<MailOutlined />} onClick={findContacts} loading={busy === "contact"} disabled={!!busy || !noContact.length}>Find email on website</Button>
        <Button type="primary" onClick={() => setWriting(true)} disabled={!!busy || !recipients.length}>Write emails {recipients.length || ""}</Button>
        <Button onClick={save} loading={busy === "save"} disabled={!!busy || !chosen.length}>
          Save {chosen.length || ""} as lead{chosen.length === 1 ? "" : "s"}
        </Button>
        {isAdmin ? <Button icon={<UploadOutlined />} onClick={() => setImporting(true)}>Import companies</Button> : null}
      </Space>
      <Table<Match>
        rowKey="id" dataSource={rows} loading={loading} pagination={false} scroll={{ x: 700 }}
        locale={{ emptyText: options?.total === 0 ? "Your company database is empty. Import companies to start."
          : !keywords.length ? "Add search keywords above." : "No matching companies. Try other keywords or remove a filter." }}
        rowSelection={{
          selectedRowKeys: picked, onChange: (k) => setPicked(k as string[]), getCheckboxProps: (r) => ({ disabled: r.known }),
        }}
        columns={[
          { title: "Company", width: 170, render: (_, r) => (
            <div>
              <Space size={6}><Text strong>{r.name}</Text>{r.known ? <Tag color="green">In your CRM</Tag> : null}</Space>
              <div style={{ fontSize: 12.5, color: "#55596b" }}>{[r.website, r.city, r.state].filter(Boolean).join(" · ") || "—"}</div>
            </div>
          ) },
          { title: "What they do", render: (_, r) => (
            <div style={{ fontSize: 12.5 }}>
              <div><Text strong>{[r.industry, r.business_type].filter(Boolean).join(" · ")}</Text></div>
              {r.products ? <div>{r.products}</div> : null}
              {r.description}
              <div style={{ color: "#868e96" }}>{[r.employees && `${r.employees} employees`, r.turnover].filter(Boolean).join(" · ")}</div>
            </div>
          ) },
          { title: "Why it matches", width: 145, render: (_, r) => r.matched.map((m) => <Tag key={m} color="blue">{m}</Tag>) },
          { title: "Contact", width: 150, render: (_, r) => {
            const email = r.email || r.found?.email, phone = r.phone || r.found?.phone;
            return (
              <div style={{ fontSize: 12.5 }}>
                {r.contact_name ? <div>{r.contact_name}</div> : null}
                {email ? <div>{email} <Tag color="green">{r.email ? "agreed" : "published"}</Tag></div> : null}
                {phone ? <div>{phone}</div> : null}
                {!email && !phone ? <Text type="secondary">{r.found ? "Nothing published" : "—"}</Text> : null}
              </div>
            );
          } },
        ]}
      />
      {writing ? <WriteEmails campaign={campaign} seller={seller} recipients={recipients} onClose={() => setWriting(false)} onSaved={onDrafted} /> : null}
      {importing ? <ImportCompanies onClose={() => { setImporting(false); setImports((n) => n + 1); onImported(); }} /> : null}
    </>
  );
};
