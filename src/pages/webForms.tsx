// Settings → Web forms (Zoho-style): build a lead form with a live preview,
// then copy its code into Shopify, WordPress or any website. Changes show on
// the website without pasting the code again. Admins only (also in the database).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router";
import {
  Alert, App, Button, Card, Col, ColorPicker, Empty, Form, Input, Modal, Popconfirm, Row, Select, Space, Spin,
  Switch, Tabs, Tag, Tooltip, Typography,
} from "antd";
import {
  ArrowDownOutlined, ArrowLeftOutlined, ArrowUpOutlined, CodeOutlined, DeleteOutlined, EditOutlined,
  FormOutlined, LinkOutlined, PlusOutlined,
} from "@ant-design/icons";
import dayjs from "dayjs";
import { supabaseClient } from "../supabaseClient";
import { useIdentity } from "../identity";
import { AUTO_FIELDS, useMembers, useModuleFields, type FieldDef } from "../components/fieldForm";
import type { FormSettings } from "../webform/main";
import { AdminOnly } from "./settings";

const { Text, Title, Paragraph } = Typography;

type FormField = { api_name: string; label: string; required: boolean };
type WebForm = {
  id: string;
  name: string;
  fields: FormField[];
  settings: FormSettings;
  lead_source: string;
  owner_id: string | null;
  is_active: boolean;
  lead_count: number;
  last_lead_at: string | null;
};

// Filled in by the CRM, or of no use to a visitor.
const NOT_ON_FORMS = new Set(["status", "source", "rating", "currency", "owner_id", ...AUTO_FIELDS]);
const NO_VISITOR_INPUT = new Set(["lookup", "user", "pipeline", "stage"]);
const START_FIELDS = ["first_name", "last_name", "email", "mobile", "company_name", "notes"];
const START_REQUIRED = new Set(["last_name", "mobile"]);

const formUrl = (id: string) => `${window.location.origin}/form.html?id=${id}`;

// Remembers the campaign (utm_…) a visitor came from while they browse the site.
const SAVE_UTM = `(function () {
  var q = new URLSearchParams(location.search), u = {};
  ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content"].forEach(function (k) { if (q.get(k)) u[k] = q.get(k); });
  try { if (Object.keys(u).length) sessionStorage.setItem("ceore_utm", JSON.stringify(u)); } catch (e) {}
})();`;
const trackingCode = `<script>\n${SAVE_UTM}\n</script>`;

// The height is only a first guess; the script sets the exact one. If a site
// removes the script, the form still works.
const embedCode = (f: WebForm) => `<iframe id="ceore-form-${f.id}" src="${formUrl(f.id)}" title="Contact form" style="width:100%;height:${220 + f.fields.length * 88}px;border:0"></iframe>
<script>
${SAVE_UTM}
window.addEventListener("message", function (e) {
  if (e.origin !== "${window.location.origin}" || !e.data || e.data.ceoreForm !== "${f.id}") return;
  if (e.data.height) document.getElementById("ceore-form-${f.id}").style.height = e.data.height + "px";
  try { e.source.postMessage({ ceoreUtm: JSON.parse(sessionStorage.getItem("ceore_utm") || "{}") }, e.origin); } catch (x) {}
  if (/^https?:/i.test(e.data.redirect || "")) window.location.href = e.data.redirect;
});
</script>`;

// ---- "Get code" window --------------------------------------------------------
const CodeModal = ({ form, onClose }: { form: WebForm | null; onClose: () => void }) => {
  if (!form) return null;
  const code = (
    <div style={{ position: "relative", marginTop: 12 }}>
      <pre style={{ background: "#f5f7fb", padding: 12, borderRadius: 8, fontSize: 12, whiteSpace: "pre-wrap", wordBreak: "break-all", maxHeight: 220, overflow: "auto", margin: 0 }}>
        {embedCode(form)}
      </pre>
      <Paragraph copyable={{ text: embedCode(form), tooltips: ["Copy code", "Copied"] }} style={{ margin: "8px 0 0" }}>
        <Text strong>Copy code</Text>
      </Paragraph>
      <details style={{ marginTop: 12 }}>
        <summary style={{ cursor: "pointer", fontWeight: 600 }}>Running ads? Track which campaign each lead came from</summary>
        <Paragraph type="secondary" style={{ margin: "8px 0" }}>
          The form code already does this when the ad opens the page with the form. If your ads open other pages,
          also paste this once before <Text code>{"</head>"}</Text> in your site's theme
          (Shopify: Online Store → Themes → ⋯ → Edit code → theme.liquid).
        </Paragraph>
        <pre style={{ background: "#f5f7fb", padding: 12, borderRadius: 8, fontSize: 12, whiteSpace: "pre-wrap", wordBreak: "break-all", maxHeight: 160, overflow: "auto", margin: 0 }}>
          {trackingCode}
        </pre>
        <Paragraph copyable={{ text: trackingCode, tooltips: ["Copy code", "Copied"] }} style={{ margin: "8px 0 0" }}>
          <Text strong>Copy tracking code</Text>
        </Paragraph>
      </details>
    </div>
  );
  const steps = (items: React.ReactNode[]) => (
    <ol style={{ paddingLeft: 20, margin: 0 }}>{items.map((s, i) => <li key={i} style={{ marginBottom: 4 }}>{s}</li>)}</ol>
  );
  return (
    <Modal open onCancel={onClose} footer={null} width={680} title={`Add "${form.name}" to your website`}>
      {!form.is_active ? <Alert type="warning" showIcon message="This form is off. Turn it on, or visitors will see “This form is not available”." /> : null}
      <Tabs
        items={[
          {
            key: "shopify", label: "Shopify",
            children: <>{steps([
              <>In Shopify, open <b>Online Store → Themes → Customize</b>.</>,
              <>Go to the page where you want the form, such as Contact.</>,
              <>Click <b>Add section → Custom Liquid</b>.</>,
              <>Paste the code below and click <b>Save</b>.</>,
            ])}{code}</>,
          },
          {
            key: "wordpress", label: "WordPress",
            children: <>{steps([
              <>Edit the page where you want the form.</>,
              <>Add a <b>Custom HTML</b> block.</>,
              <>Paste the code below and click <b>Update</b>.</>,
            ])}{code}</>,
          },
          {
            key: "other", label: "Any website",
            children: <>{steps([<>Paste this code in the page's HTML, where the form should appear.</>])}{code}</>,
          },
          {
            key: "link", label: "Direct link",
            children: (
              <>
                <Paragraph>No website needed. Share this link on WhatsApp, Instagram or email, or turn it into a QR code.</Paragraph>
                <Paragraph copyable={{ text: formUrl(form.id) }} code style={{ wordBreak: "break-all" }}>{formUrl(form.id)}</Paragraph>
                <Paragraph type="secondary">
                  To see which campaign a lead came from, add UTM values to the end of the link, for example:
                </Paragraph>
                <Paragraph copyable={{ text: `${formUrl(form.id)}&utm_source=instagram&utm_medium=social&utm_campaign=diwali_sale` }} code style={{ wordBreak: "break-all" }}>
                  {formUrl(form.id)}&amp;utm_source=instagram&amp;utm_medium=social&amp;utm_campaign=diwali_sale
                </Paragraph>
                <Button icon={<LinkOutlined />} href={formUrl(form.id)} target="_blank">Open the form</Button>
              </>
            ),
          },
        ]}
      />
    </Modal>
  );
};

// ---- List ------------------------------------------------------------------------
export const WebForms = () => <AdminOnly><WebFormsInner /></AdminOnly>;

const WebFormsInner = () => {
  const navigate = useNavigate();
  const { message } = App.useApp();
  const [forms, setForms] = useState<WebForm[] | null>(null);
  const [codeFor, setCodeFor] = useState<WebForm | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabaseClient.from("crm_web_forms").select("*").order("created_at", { ascending: false });
    if (error) message.error(error.message);
    setForms((data as WebForm[]) ?? []);
  }, [message]);
  useEffect(() => { load(); }, [load]);

  const setActive = async (f: WebForm, is_active: boolean) => {
    const { error } = await supabaseClient.from("crm_web_forms").update({ is_active }).eq("id", f.id);
    if (error) message.error(error.message);
    load();
  };
  const remove = async (f: WebForm) => {
    const { error } = await supabaseClient.from("crm_web_forms").delete().eq("id", f.id);
    if (error) message.error(error.message);
    else message.success("Form deleted");
    load();
  };

  return (
    <Card>
      <Space style={{ width: "100%", justifyContent: "space-between", marginBottom: 8 }} wrap>
        <Space>
          <Button aria-label="Back to settings" icon={<ArrowLeftOutlined />} onClick={() => navigate("/settings")} />
          <Title level={4} style={{ margin: 0 }}><FormOutlined /> Web forms</Title>
        </Space>
        <Button type="primary" icon={<PlusOutlined />} onClick={() => navigate("/settings/forms/new")}>New form</Button>
      </Space>
      <Text type="secondary">
        Put a form on Shopify, WordPress or any website. Every submission becomes a lead here.
      </Text>

      {!forms ? <Spin style={{ display: "block", margin: 40 }} /> : !forms.length ? (
        <Empty style={{ margin: "40px 0" }} description="No web forms yet. Create one and paste its code into your website." />
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 12, marginTop: 16 }}>
          {forms.map((f) => (
            <Card key={f.id} size="small">
              <div style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center" }}>
                <div style={{ flex: "1 1 220px", minWidth: 0 }}>
                  <Space wrap><Text strong>{f.name}</Text>{f.is_active ? <Tag color="green">On</Tag> : <Tag>Off</Tag>}</Space>
                  <div>
                    <Text type="secondary" style={{ fontSize: 13 }}>
                      {f.lead_count.toLocaleString("en-IN")} {f.lead_count === 1 ? "lead" : "leads"}
                      {f.last_lead_at ? ` · last one ${dayjs(f.last_lead_at).format("DD MMM YYYY, HH:mm")}` : " · none received yet"}
                    </Text>
                  </div>
                </div>
                <Space wrap>
                  <Tooltip title={f.is_active ? "Turn the form off" : "Turn the form on"}>
                    <Switch checked={f.is_active} onChange={(v) => setActive(f, v)} aria-label={`${f.name} on or off`} />
                  </Tooltip>
                  <Button icon={<CodeOutlined />} onClick={() => setCodeFor(f)}>Get code</Button>
                  <Button icon={<EditOutlined />} onClick={() => navigate(`/settings/forms/${f.id}`)}>Edit</Button>
                  <Popconfirm
                    title="Delete this form?"
                    description="It stops working on every website that uses it. Leads already received stay."
                    okText="Delete" okButtonProps={{ danger: true }} onConfirm={() => remove(f)}
                  >
                    <Button danger icon={<DeleteOutlined />} aria-label={`Delete ${f.name}`} />
                  </Popconfirm>
                </Space>
              </div>
            </Card>
          ))}
        </div>
      )}
      <CodeModal form={codeFor} onClose={() => setCodeFor(null)} />
    </Card>
  );
};

// ---- Editor -------------------------------------------------------------------------
// The preview is the real public page in an iframe, fed with the unsaved form.
const Preview = ({ settings, fields, defs }: { settings: FormSettings; fields: FormField[]; defs: FieldDef[] }) => {
  const ref = useRef<HTMLIFrameElement>(null);
  const [ready, setReady] = useState(0);
  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      if (e.source === ref.current?.contentWindow && e.data?.ceorePreviewReady) setReady((n) => n + 1);
    };
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, []);
  useEffect(() => {
    if (!ready) return;
    const shown = fields.flatMap((f) => {
      const d = defs.find((x) => x.api_name === f.api_name);
      return d ? [{ ...f, label: f.label.trim() || d.label, type: d.field_type, options: Array.isArray(d.options) ? d.options : [] }] : [];
    });
    ref.current?.contentWindow?.postMessage({ ceorePreview: { ok: true, settings, fields: shown } }, window.location.origin);
  }, [ready, settings, fields, defs]);
  return (
    <iframe ref={ref} src="/form.html?preview=1" title="Form preview"
      style={{ width: "100%", height: 620, border: "1px solid #eef0f6", borderRadius: 12, background: "#fff" }} />
  );
};

export const WebFormEditor = () => <AdminOnly><WebFormEditorInner /></AdminOnly>;

const WebFormEditorInner = () => {
  const { id = "new" } = useParams();
  const isNew = id === "new";
  const navigate = useNavigate();
  const { message } = App.useApp();
  const me = useIdentity();
  const members = useMembers();
  const { fields: allFields, isLoading } = useModuleFields("leads", { everyField: true });
  const defs = useMemo(() => allFields.filter((f) => !NOT_ON_FORMS.has(f.api_name) && !NO_VISITOR_INPUT.has(f.field_type)), [allFields]);
  const sources = allFields.find((f) => f.api_name === "source")?.options;

  const [form, setForm] = useState<WebForm | null>(null);
  const [missing, setMissing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<WebForm | null>(null); // just created: show its code

  useEffect(() => {
    if (form || isLoading || !defs.length || !me) return;
    if (isNew) {
      setForm({
        id: "", name: "", is_active: true, lead_count: 0, last_lead_at: null, owner_id: me.userId, lead_source: "website",
        settings: { title: "Contact us", description: "", button: "Submit", color: "#3758f9", success: "Thank you! We will contact you soon.", redirect: "" },
        fields: START_FIELDS.filter((a) => defs.some((d) => d.api_name === a))
          .map((a) => ({ api_name: a, label: a === "notes" ? "Message" : "", required: START_REQUIRED.has(a) })),
      });
    } else {
      supabaseClient.from("crm_web_forms").select("*").eq("id", id).maybeSingle()
        .then(({ data }) => (data ? setForm(data as WebForm) : setMissing(true)));
    }
  }, [form, id, isNew, isLoading, defs, me]);

  if (missing) return <Card><Empty description="This form does not exist"><Button onClick={() => navigate("/settings/forms")}>Back to web forms</Button></Empty></Card>;
  if (!form) return <Spin style={{ display: "block", margin: "80px auto" }} />;

  const patch = (p: Partial<WebForm>) => setForm({ ...form, ...p });
  const set = (p: Partial<FormSettings>) => patch({ settings: { ...form.settings, ...p } });
  const setField = (i: number, p: Partial<FormField>) => patch({ fields: form.fields.map((f, j) => (j === i ? { ...f, ...p } : f)) });
  const move = (i: number, by: number) => {
    const next = [...form.fields];
    [next[i], next[i + by]] = [next[i + by], next[i]];
    patch({ fields: next });
  };
  const usable = form.fields.filter((f) => defs.some((d) => d.api_name === f.api_name));
  const available = defs.filter((d) => !form.fields.some((f) => f.api_name === d.api_name));

  const save = async () => {
    const redirect = (form.settings.redirect ?? "").trim();
    if (!form.name.trim()) return message.error("Give the form a name");
    if (!usable.length) return message.error("Add at least one field");
    if (redirect && !/^https?:\/\/\S+\.\S+/i.test(redirect)) return message.error("The thank-you page must start with https://");
    setSaving(true);
    const row = {
      name: form.name.trim(), fields: usable, settings: { ...form.settings, redirect },
      lead_source: form.lead_source, owner_id: form.owner_id, is_active: form.is_active,
    };
    const q = isNew
      ? supabaseClient.from("crm_web_forms").insert(row).select().single()
      : supabaseClient.from("crm_web_forms").update(row).eq("id", id).select().single();
    const { data, error } = await q;
    setSaving(false);
    if (error) return message.error(error.message);
    message.success("Form saved");
    if (isNew) setSaved(data as WebForm);
    else navigate("/settings/forms");
  };

  return (
    <Card>
      <Space style={{ width: "100%", justifyContent: "space-between", marginBottom: 16 }} wrap>
        <Space>
          <Button aria-label="Back to web forms" icon={<ArrowLeftOutlined />} onClick={() => navigate("/settings/forms")} />
          <Title level={4} style={{ margin: 0 }}>{isNew ? "New web form" : "Edit web form"}</Title>
        </Space>
        <Space>
          <Button onClick={() => navigate("/settings/forms")}>Cancel</Button>
          <Button type="primary" loading={saving} onClick={save}>Save form</Button>
        </Space>
      </Space>
      <Row gutter={[24, 24]}>
        <Col xs={24} lg={14}>
          <Form layout="vertical" component="div">
            <Form.Item label="Form name" required extra="Only your team sees this">
              <Input value={form.name} maxLength={120} placeholder="Shopify contact form" onChange={(e) => patch({ name: e.target.value })} />
            </Form.Item>

            <Title level={5}>Fields</Title>
            <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 12 }}>
              {form.fields.map((f, i) => {
                const d = defs.find((x) => x.api_name === f.api_name);
                if (!d) return null;
                return (
                  <div key={f.api_name} style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", border: "1px solid #eef0f6", borderRadius: 10, padding: 8 }}>
                    <Input style={{ flex: "1 1 180px" }} value={f.label} placeholder={d.label} maxLength={120}
                      aria-label={`Label for ${d.label}`} onChange={(e) => setField(i, { label: e.target.value })} />
                    <Space size={4}>
                      <Switch size="small" checked={f.required} onChange={(v) => setField(i, { required: v })} aria-label={`${d.label} required`} />
                      <Text type="secondary" style={{ fontSize: 13 }}>Required</Text>
                      <Button type="text" size="small" icon={<ArrowUpOutlined />} aria-label={`Move ${d.label} up`} disabled={i === 0} onClick={() => move(i, -1)} />
                      <Button type="text" size="small" icon={<ArrowDownOutlined />} aria-label={`Move ${d.label} down`} disabled={i === form.fields.length - 1} onClick={() => move(i, 1)} />
                      <Button type="text" size="small" danger icon={<DeleteOutlined />} aria-label={`Remove ${d.label}`}
                        onClick={() => patch({ fields: form.fields.filter((_, j) => j !== i) })} />
                    </Space>
                  </div>
                );
              })}
            </div>
            <Select
              showSearch optionFilterProp="label" value={null} placeholder="+ Add a field" style={{ width: "100%", marginBottom: 4 }}
              options={available.map((d) => ({ value: d.api_name, label: d.label }))}
              onChange={(api: string | null) => api && patch({ fields: [...form.fields, { api_name: api, label: "", required: false }] })}
            />
            <Paragraph type="secondary" style={{ fontSize: 13 }}>
              Need another question? Add the field in Settings → Leads first, then it appears here.
            </Paragraph>

            <Title level={5}>Look and text</Title>
            <Form.Item label="Title"><Input value={form.settings.title} maxLength={120} onChange={(e) => set({ title: e.target.value })} /></Form.Item>
            <Form.Item label="Text under the title"><Input.TextArea rows={2} maxLength={500} value={form.settings.description} onChange={(e) => set({ description: e.target.value })} /></Form.Item>
            <Row gutter={16}>
              <Col xs={24} sm={12}><Form.Item label="Button text"><Input value={form.settings.button} maxLength={40} onChange={(e) => set({ button: e.target.value })} /></Form.Item></Col>
              <Col xs={24} sm={12}><Form.Item label="Button colour"><ColorPicker value={form.settings.color} disabledAlpha showText format="hex" disabledFormat onChange={(c) => set({ color: c.toHexString() })} /></Form.Item></Col>
            </Row>

            <Title level={5}>After submitting</Title>
            <Form.Item label="Thank-you message"><Input.TextArea rows={2} maxLength={300} value={form.settings.success} onChange={(e) => set({ success: e.target.value })} /></Form.Item>
            <Form.Item label="Open this page instead (optional)" extra="For example, a thank-you page on your website">
              <Input value={form.settings.redirect} placeholder="https://yourshop.com/pages/thank-you" onChange={(e) => set({ redirect: e.target.value })} />
            </Form.Item>

            <Title level={5}>New leads</Title>
            <Row gutter={16}>
              <Col xs={24} sm={12}><Form.Item label="Lead source">
                <Select value={form.lead_source} options={Array.isArray(sources) && sources.length ? sources : [{ value: "website", label: "Website" }]} onChange={(v) => patch({ lead_source: v })} />
              </Form.Item></Col>
              <Col xs={24} sm={12}><Form.Item label="Lead owner">
                <Select value={form.owner_id ?? undefined} showSearch optionFilterProp="label" options={members} placeholder="Choose a user" onChange={(v) => patch({ owner_id: v })} />
              </Form.Item></Col>
            </Row>
          </Form>
        </Col>
        <Col xs={24} lg={10}>
          <div style={{ position: "sticky", top: 80 }}>
            <Title level={5} style={{ marginTop: 0 }}>Preview</Title>
            <Preview settings={form.settings} fields={usable} defs={defs} />
          </div>
        </Col>
      </Row>
      <CodeModal form={saved} onClose={() => navigate("/settings/forms")} />
    </Card>
  );
};
