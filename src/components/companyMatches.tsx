// Lead Finder: search the company's own database (crm_directory) by keywords,
// save matches as leads, and let admins import companies from a CSV file.
import { useEffect, useState } from "react";
import { useInvalidate } from "@refinedev/core";
import { Alert, App, Button, Checkbox, Modal, Space, Table, Tag, Typography, Upload } from "antd";
import { DatabaseOutlined, MailOutlined, UploadOutlined } from "@ant-design/icons";
import dayjs from "dayjs";
import { supabaseClient } from "../supabaseClient";
import { parseCsv } from "../pages/leadImport";
import { callFinder, type Contact } from "../pages/leadFinder";

const { Text } = Typography;

type Match = {
  id: string; name: string; website: string; industry: string | null; city: string | null; description: string | null;
  contact_name: string | null; email: string | null; phone: string | null; consent_source: string | null;
  consent_on: string | null; matched: string[]; known: boolean; found?: Contact;
};

const HEADERS: Record<string, string> = {
  company: "name", "company name": "name", name: "name", website: "website", url: "website", industry: "industry",
  category: "industry", city: "city", description: "description", products: "description", "contact name": "contact_name",
  email: "email", phone: "phone", mobile: "phone", "consent source": "consent_source", "consent date": "consent_on",
};

const ImportCompanies = ({ onClose }: { onClose: () => void }) => {
  const [rows, setRows] = useState<Record<string, string>[]>([]);
  const [fileName, setFileName] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<{ saved: number; dropped: number } | null>(null);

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
    let saved = 0, dropped = 0;
    try {
      for (let i = 0; i < rows.length; i += 500) {
        const { data, error: e } = await supabaseClient.rpc("crm_directory_import", { p_rows: rows.slice(i, i + 500) });
        if (e) throw new Error(`${e.message}. ${saved} companies were saved before this.`);
        saved += data.saved; dropped += data.contacts_dropped;
      }
      setResult({ saved, dropped });
    } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  };

  return (
    <Modal open title="Import companies" onCancel={onClose} okText={`Import ${rows.length || ""} companies`} onOk={run}
      confirmLoading={busy} okButtonProps={{ disabled: !rows.length || !agreed || !!result }} cancelText="Close">
      <Space orientation="vertical" style={{ width: "100%" }}>
        <Text>CSV columns: Company, Website, Industry, City, Description.</Text>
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
          <Alert type="success" showIcon title={`${result.saved} companies saved.${result.dropped ? ` Contact details were left out of ${result.dropped} rows with no consent record.` : ""}`} />
        ) : null}
      </Space>
    </Modal>
  );
};

export const CompanyMatches = ({ keywords, city, searchNo }: { keywords: string[]; city: string; searchNo: number }) => {
  const { message } = App.useApp();
  const invalidate = useInvalidate();
  const [rows, setRows] = useState<Match[] | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState<"" | "search" | "contact" | "save">("");
  const [importing, setImporting] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);

  useEffect(() => { supabaseClient.rpc("crm_is_admin").then(({ data }) => setIsAdmin(!!data)); }, []);

  const run = async (kind: typeof busy, work: () => Promise<void>) => {
    setBusy(kind);
    try { await work(); } catch (e: any) { message.error(e?.message || "Something went wrong"); } finally { setBusy(""); }
  };

  const search = () =>
    run("search", async () => {
      const { data, error } = await supabaseClient.rpc("crm_directory_search", { p_keywords: keywords, p_city: city || null });
      if (error) throw new Error(error.message);
      setRows(data); setPicked([]);
    });

  // The page asks for a search once AI has filled in the keywords.
  useEffect(() => { if (searchNo && keywords.length) search(); }, [searchNo]);

  const chosen = (rows ?? []).filter((r) => picked.includes(r.id) && !r.known);
  const noContact = chosen.filter((r) => !r.email && !r.found && r.website);

  const findContacts = () =>
    run("contact", async () => {
      for (const r of noContact) {
        const found = await callFinder({ action: "contact", company: r.name, website: r.website });
        setRows((all) => all!.map((x) => (x.id === r.id ? { ...x, found } : x)));
      }
    });

  const save = () =>
    run("save", async () => {
      const { data, error } = await supabaseClient.rpc("crm_lead_finder_save", {
        p_rows: chosen.map((r) => ({
          external_id: `company:${r.id}`, last_name: r.contact_name || "", company_name: r.name, city: r.city,
          email: r.email || r.found?.email || null, phone: r.phone || r.found?.phone || null, website: r.website || null,
          notes: [
            `Matched keywords: ${r.matched.join(", ")}`, r.description,
            r.consent_source ? `Agreed to be contacted: ${r.consent_source}, ${r.consent_on}` : "",
            !r.email && r.found?.email ? "The email is published on the company's website." : "",
          ].filter(Boolean).join("\n"),
        })),
      });
      if (error) throw new Error(error.message);
      const saved = new Set(chosen.map((r) => r.id));
      setRows((all) => all!.map((r) => (saved.has(r.id) ? { ...r, known: true } : r)));
      setPicked([]);
      invalidate({ resource: "crm_leads", invalidates: ["list"] });
      message.success(`${data.inserted} lead${data.inserted === 1 ? "" : "s"} saved${data.skipped ? `, ${data.skipped} already in your CRM` : ""}`);
    });

  return (
    <>
      <Space wrap>
        <Button type="primary" icon={<DatabaseOutlined />} onClick={search} loading={busy === "search"} disabled={!!busy || !keywords.length}>Find companies</Button>
        {isAdmin ? <Button icon={<UploadOutlined />} onClick={() => setImporting(true)}>Import companies</Button> : null}
        <Text type="secondary">Searches your own company database. No credits used.</Text>
      </Space>

      {rows ? (
        <>
          <Space wrap style={{ margin: "16px 0 12px" }}>
            <Text strong>{rows.length} {rows.length === 1 ? "company" : "companies"} found</Text>
            <Button icon={<MailOutlined />} onClick={findContacts} loading={busy === "contact"} disabled={!!busy || !noContact.length}>Find email on website</Button>
            <Button type="primary" onClick={save} loading={busy === "save"} disabled={!!busy || !chosen.length}>
              Save {chosen.length || ""} as lead{chosen.length === 1 ? "" : "s"}
            </Button>
          </Space>
          <Table<Match>
            rowKey="id" dataSource={rows} pagination={false} scroll={{ x: 800 }}
            locale={{ emptyText: "No matching companies in your database. Try other keywords, remove the city, or import more companies." }}
            rowSelection={{
              selectedRowKeys: picked, onChange: (k) => setPicked(k as string[]), getCheckboxProps: (r) => ({ disabled: r.known }),
            }}
            columns={[
              { title: "Company", render: (_, r) => (
                <div>
                  <Space size={6}><Text strong>{r.name}</Text>{r.known ? <Tag color="green">In your CRM</Tag> : null}</Space>
                  <div style={{ fontSize: 12.5, color: "#55596b" }}>{[r.website, r.city].filter(Boolean).join(" · ") || "—"}</div>
                </div>
              ) },
              { title: "What they do", render: (_, r) => (
                <div style={{ fontSize: 12.5 }}>{r.industry ? <div><Text strong>{r.industry}</Text></div> : null}{r.description}</div>
              ) },
              { title: "Why it matches", width: 220, render: (_, r) => r.matched.map((m) => <Tag key={m} color="blue">{m}</Tag>) },
              { title: "Contact", width: 230, render: (_, r) => {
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
        </>
      ) : null}
      {importing ? <ImportCompanies onClose={() => setImporting(false)} /> : null}
    </>
  );
};
