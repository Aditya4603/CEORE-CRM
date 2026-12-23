// Find leads, emails: connect the company's mailbox, write one email per campaign,
// then approve, send and record the answers. Nothing is sent without a click here.
import { useEffect, useState } from "react";
import { useInvalidate } from "@refinedev/core";
import { Link } from "react-router";
import { Alert, App, Button, Card, Form, Input, InputNumber, Modal, Popconfirm, Select, Space, Table, Tag, Typography } from "antd";
import { GoogleOutlined, MailOutlined, RobotOutlined, SettingOutlined } from "@ant-design/icons";
import dayjs from "dayjs";
import { supabaseClient } from "../supabaseClient";
import { callOutreach, type Campaign } from "./finderApi";

const { Text, Paragraph } = Typography;

const rpc = async (fn: string, args?: Record<string, unknown>) => {
  const { data, error } = await supabaseClient.rpc(fn, args);
  if (error) throw new Error(error.message);
  return data;
};

// ---- Write emails for the chosen companies ------------------------------------
export type Recipient = { id: string; name: string };

export const WriteEmails = ({ campaign, seller, recipients, onClose, onSaved }: {
  campaign: Campaign; seller: { company: string; offer: string }; recipients: Recipient[]; onClose: () => void; onSaved: () => void;
}) => {
  const { message } = App.useApp();
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState<"" | "write" | "save">("");
  const fill = (text: string, name: string) => text.split("{{company}}").join(name);

  const run = async (kind: typeof busy, work: () => Promise<void>) => {
    setBusy(kind);
    try { await work(); } catch (e: any) { message.error(e.message); } finally { setBusy(""); }
  };
  const write = () => run("write", async () => {
    const r = await callOutreach({ action: "write", campaign: campaign.name, why: campaign.why, ...seller });
    setSubject(r.subject); setBody(r.body);
  });
  const save = () => run("save", async () => {
    const r = await rpc("crm_outreach_draft", {
      p_campaign: campaign.name,
      p_rows: recipients.map((c) => ({ directory_id: c.id, subject: fill(subject, c.name), body: fill(body, c.name) })),
    });
    message.success(`${r.created} draft${r.created === 1 ? "" : "s"} saved${r.skipped ? `. ${r.skipped} skipped: already emailed or unsubscribed` : ""}. Nothing is sent yet.`);
    onSaved();
  });

  return (
    <Modal open width={680} title={`Email ${recipients.length} ${recipients.length === 1 ? "company" : "companies"}`} onCancel={onClose}
      okText="Save drafts" onOk={save} confirmLoading={busy === "save"} okButtonProps={{ disabled: !!busy || !subject.trim() || !body.trim() }}>
      <Space orientation="vertical" style={{ width: "100%" }}>
        <Button icon={<RobotOutlined />} onClick={write} loading={busy === "write"} disabled={!!busy}>{body ? "Write again with AI" : "Write with AI"}</Button>
        <Input value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={200} placeholder="Subject" aria-label="Subject" />
        <Input.TextArea value={body} onChange={(e) => setBody(e.target.value)} maxLength={5000} rows={10} aria-label="Message"
          placeholder={"Hello {{company}} team,\n\n…"} />
        <Text type="secondary">{"{{company}}"} becomes each company's name. Your name, address and an unsubscribe link are added under every email.</Text>
        {body ? (
          <Card size="small" title={`Preview: ${recipients[0].name}`}>
            <Text strong>{fill(subject, recipients[0].name)}</Text>
            <Paragraph style={{ whiteSpace: "pre-wrap", margin: "8px 0 0" }}>{fill(body, recipients[0].name)}</Paragraph>
          </Card>
        ) : null}
      </Space>
    </Modal>
  );
};

// ---- Mailbox --------------------------------------------------------------------
// Connect with Google: the admin allows sending once on Google's page, then comes back to /agent.
const STATE_KEY = "crm_google_state";
const googleRedirect = () => `${window.location.origin}/agent`;
export const isGoogleReturn = () => {
  const q = new URLSearchParams(window.location.search);
  return q.has("state") && (q.has("code") || q.has("error"));
};
const startGoogle = async () => {
  const state = crypto.randomUUID();
  const { url } = await callOutreach({ action: "google_url", redirect: googleRedirect(), state });
  sessionStorage.setItem(STATE_KEY, state);
  window.location.assign(url);
};
// Reads Google's answer once and clears it from the address bar. True when a mailbox was connected.
const finishGoogle = async () => {
  if (!isGoogleReturn()) return false;
  const q = new URLSearchParams(window.location.search);
  const expected = sessionStorage.getItem(STATE_KEY);
  sessionStorage.removeItem(STATE_KEY);
  window.history.replaceState(window.history.state, "", "/agent");
  if (q.has("error")) throw new Error("Google was not connected.");
  // Only an answer to our own click counts, so nobody can slip in their mailbox with a link.
  if (!expected || q.get("state") !== expected) throw new Error("This Google link has expired. Please connect again.");
  await callOutreach({ action: "google_connect", redirect: googleRedirect(), code: q.get("code") });
  return true;
};

type Mailbox = { provider: "smtp" | "google"; from_name: string; from_email: string; host: string; username: string; address: string; daily_limit: number; used_today: number };

// All use port 465. Zoho has two servers for its Indian accounts; the one that accepts the login is kept.
const PROVIDERS: Record<string, { label: string; hosts: string[]; help: string }> = {
  hostinger: { label: "Hostinger", hosts: ["smtp.hostinger.com"], help: "The password of this mailbox, not of your Hostinger account." },
  zoho: { label: "Zoho Mail", hosts: ["smtppro.zoho.in", "smtp.zoho.in"], help: "If two-step login is on, create an app password in Zoho and use it here." },
  titan: { label: "Titan", hosts: ["smtp.titan.email"], help: "The password of this mailbox. Titan must allow other email apps in its settings." },
  yahoo: { label: "Yahoo", hosts: ["smtp.mail.yahoo.com"], help: "Yahoo needs an app password, not your normal one." },
  other: { label: "Other email", hosts: [], help: "Some providers need an app password." },
};
const providerOf = (host?: string) => Object.keys(PROVIDERS).find((k) => PROVIDERS[k].hosts.includes(host ?? "")) ?? "other";

const MailboxForm = ({ mailbox, onClose }: { mailbox: Mailbox | null; onClose: () => void }) => {
  const { message } = App.useApp();
  const [form] = Form.useForm();
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<"choose" | "google" | "smtp">(mailbox?.provider ?? "choose");
  const [provider, setProvider] = useState(providerOf(mailbox?.host));
  const google = mode === "google", other = provider === "other";
  const connect = async () => {
    setBusy(true);
    try { await startGoogle(); } catch (e: any) { message.error(e.message); setBusy(false); }
  };
  const run = async (work: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try { await work(); message.success(done); onClose(); } catch (e: any) { message.error(e.message); } finally { setBusy(false); }
  };
  const save = (v: any) => run(() => google ? rpc("crm_mailbox_details", {
    p_from_name: v.from_name, p_address: v.address, p_daily_limit: v.daily_limit,
  }) : callOutreach({
    action: "mailbox_save", from_name: v.from_name, from_email: v.from_email, password: v.password || "", address: v.address, daily_limit: v.daily_limit,
    // The saved server and username stay as they are unless a new login is typed.
    hosts: other ? [v.host] : !v.password && mailbox ? [mailbox.host] : PROVIDERS[provider].hosts,
    username: other ? v.username : v.from_email,
  }), google ? "Mailbox saved" : "Mailbox connected");
  const need = [{ required: true, message: "Required" }];
  if (mode === "choose") return (
    <Modal open title="Which email should we send from?" onCancel={onClose} footer={null}>
      <Space orientation="vertical" style={{ width: "100%" }}>
        <Button type="primary" size="large" block icon={<GoogleOutlined />} onClick={connect} loading={busy}>Connect with Google</Button>
        <Text type="secondary">For Gmail and Google Workspace. You do this once. The CRM can only send emails; it cannot read your inbox.</Text>
        <Text strong style={{ display: "block", marginTop: 12 }}>Or use another email</Text>
        <Space wrap>
          {Object.entries(PROVIDERS).map(([k, p]) => (
            <Button key={k} disabled={busy} onClick={() => { setProvider(k); setMode("smtp"); }}>{p.label}</Button>
          ))}
        </Space>
      </Space>
    </Modal>
  );
  return (
    <Modal open title={google || mailbox ? "Your mailbox" : `Connect ${PROVIDERS[provider].label}`} onCancel={onClose} okText={google || mailbox ? "Save" : "Connect"} onOk={form.submit} confirmLoading={busy}
      footer={(buttons) => (
        <Space style={{ width: "100%", justifyContent: "flex-end" }}>
          {mailbox ? (
            <Popconfirm title="Remove this mailbox?" description="Emails cannot be sent until you connect one again." okText="Remove"
              onConfirm={() => run(() => rpc("crm_mailbox_remove"), "Mailbox removed")}>
              <Button danger disabled={busy}>Remove</Button>
            </Popconfirm>
          ) : null}
          {!mailbox ? <Button disabled={busy} onClick={() => setMode("choose")}>Back</Button> : null}
          {buttons}
        </Space>
      )}>
      <Form form={form} layout="vertical" onFinish={save} initialValues={mailbox ?? { daily_limit: 20 }}>
        {google ? (
          <Alert type="success" showIcon style={{ marginBottom: 16 }} title={`Connected: ${mailbox!.from_email}`}
            action={<Button size="small" onClick={connect} disabled={busy}>Connect again</Button>} />
        ) : null}
        <Form.Item name="from_name" label="Sender name" rules={need}><Input maxLength={100} placeholder="Priya from ABC Foods" /></Form.Item>
        {google ? null : <>
        <Form.Item name="from_email" label="Sender email" rules={[...need, { type: "email", message: "Enter an email address" }]}><Input placeholder="sales@yourcompany.com" /></Form.Item>
        {other ? <>
          <Form.Item name="host" label="Mail server (SMTP)" rules={need} extra="Your email provider can tell you. It must allow port 465 (SSL).">
            <Input placeholder="mail.yourcompany.com" />
          </Form.Item>
          <Form.Item name="username" label="Username" rules={need}><Input autoComplete="off" placeholder="Usually your email address" /></Form.Item>
        </> : null}
        <Form.Item name="password" label="Password" rules={mailbox ? [] : need}
          extra={`${PROVIDERS[provider].help} It is stored encrypted and never shown again.`}>
          <Input.Password autoComplete="new-password" placeholder={mailbox ? "Leave empty to keep the saved one" : ""} />
        </Form.Item>
        </>}
        <Form.Item name="address" label="Business postal address" rules={need} extra="Shown under every email, so people know who is writing.">
          <Input.TextArea rows={2} maxLength={300} />
        </Form.Item>
        <Form.Item name="daily_limit" label="Emails per day" rules={need} extra="Start low. Sending too many too soon puts your mailbox in spam.">
          <InputNumber min={1} max={100} precision={0} />
        </Form.Item>
      </Form>
    </Modal>
  );
};

// ---- Outreach list --------------------------------------------------------------
type Email = {
  id: string; company_name: string; campaign: string; subject: string; body: string;
  status: string; error: string | null; lead_id: string | null; sent_at: string | null;
};
const STATUS: Record<string, { label: string; color?: string }> = {
  draft: { label: "Draft" }, approved: { label: "Not confirmed", color: "orange" }, sending: { label: "Not confirmed", color: "orange" },
  sent: { label: "Sent", color: "blue" }, failed: { label: "Failed", color: "red" }, interested: { label: "Interested", color: "green" },
  not_interested: { label: "Not interested" }, unsubscribed: { label: "Unsubscribed", color: "volcano" },
};
const unsent = (e: Email) => e.status === "draft" || e.status === "failed";

export const OutreachList = () => {
  const { message, modal } = App.useApp();
  const invalidate = useInvalidate();
  const [emails, setEmails] = useState<Email[]>([]);
  const [loading, setLoading] = useState(true);
  const [mailbox, setMailbox] = useState<Mailbox | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [filter, setFilter] = useState<string>();
  const [editing, setEditing] = useState<Email | null>(null);
  const [settings, setSettings] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    const [list, box] = await Promise.all([
      supabaseClient.from("crm_outreach")
        .select("id, company_name, campaign, subject, body, status, error, lead_id, sent_at")
        .order("created_at", { ascending: false }).limit(500),
      supabaseClient.rpc("crm_mailbox_get"),
    ]);
    if (list.error || box.error) message.error((list.error ?? box.error)!.message);
    setEmails((list.data as Email[]) ?? []); setMailbox(box.data ?? null); setLoading(false);
  };
  useEffect(() => {
    finishGoogle().then((connected) => { if (connected) { message.success("Google connected"); setSettings(true); } })
      .catch((e) => message.error(e.message, 8)).finally(load);
    supabaseClient.rpc("crm_is_admin").then(({ data }) => setIsAdmin(!!data));
  }, []);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    try { await work(); } catch (e: any) { message.error(e.message); }
    await load(); setBusy(false);
  };

  const chosen = emails.filter((e) => picked.includes(e.id) && unsent(e));
  const ready = !!mailbox?.from_name && !!mailbox.address; // Google is connected before these are filled in
  const left = mailbox ? Math.max(mailbox.daily_limit - mailbox.used_today, 0) : 0;

  const send = () => modal.confirm({
    title: `Send ${chosen.length} email${chosen.length === 1 ? "" : "s"} now?`,
    content: `They go out from ${mailbox!.from_email} and cannot be taken back.`,
    okText: "Send",
    onOk: () => run(async () => {
      const r = { sent: 0, failed: 0, skipped: 0, problem: "" };
      for (let i = 0; i < chosen.length && !r.problem; i += 10) {
        const x = await callOutreach({ action: "send", ids: chosen.slice(i, i + 10).map((e) => e.id) });
        r.sent += x.sent; r.failed += x.failed; r.skipped += x.skipped; r.problem = x.problem;
      }
      setPicked([]);
      const text = [`${r.sent} sent`, r.failed && `${r.failed} failed`, r.skipped && `${r.skipped} skipped`, r.problem].filter(Boolean).join(". ");
      if (r.failed) message.error(text, 8); else message.success(text);
    }),
  });

  const answer = (e: Email, value: string) => run(async () => {
    await rpc("crm_outreach_answer", { p_id: e.id, p_answer: value });
    if (value === "interested") {
      invalidate({ resource: "crm_leads", invalidates: ["list"] });
      message.success(`${e.company_name} is now a lead`);
    }
  });

  return (
    <Card>
      {!loading && !mailbox ? (
        <Alert type="info" showIcon style={{ marginBottom: 16 }} title="Connect your mailbox to send emails"
          description={isAdmin ? "Emails go out from your own address, and replies come back to it." : "Ask your company admin to connect it."} />
      ) : null}
      {mailbox && !ready ? (
        <Alert type="warning" showIcon style={{ marginBottom: 16 }} title="Add your sender name and postal address to start sending"
          action={isAdmin ? <Button size="small" onClick={() => setSettings(true)}>Add now</Button> : null} />
      ) : null}
      <Space wrap style={{ marginBottom: 12 }}>
        <Button type="primary" icon={<MailOutlined />} onClick={send} loading={busy} disabled={!ready || !chosen.length || chosen.length > left}>
          Approve and send {chosen.length || ""}
        </Button>
        <Popconfirm title="Delete these drafts?" onConfirm={() => run(async () => { await rpc("crm_outreach_discard", { p_ids: chosen.map((e) => e.id) }); setPicked([]); })}>
          <Button disabled={busy || !chosen.length}>Delete drafts</Button>
        </Popconfirm>
        <Select allowClear placeholder="All statuses" aria-label="Status" style={{ width: 160 }} value={filter} onChange={setFilter}
          options={["draft", "sent", "failed", "interested", "not_interested", "unsubscribed"].map((s) => ({ value: s, label: STATUS[s].label }))} />
        {isAdmin ? <Button icon={<SettingOutlined />} onClick={() => setSettings(true)}>{mailbox ? "Mailbox" : "Connect mailbox"}</Button> : null}
        {mailbox ? <Text type={chosen.length > left ? "danger" : "secondary"}>{left} of {mailbox.daily_limit} emails left today</Text> : null}
      </Space>
      <Table<Email>
        rowKey="id" dataSource={emails.filter((e) => !filter || e.status === filter)} loading={loading} scroll={{ x: 760 }}
        pagination={{ pageSize: 20, hideOnSinglePage: true }}
        locale={{ emptyText: "No emails yet. Choose companies in a campaign, then click Write emails." }}
        rowSelection={{ selectedRowKeys: picked, onChange: (k) => setPicked(k as string[]), getCheckboxProps: (e) => ({ disabled: !unsent(e) }) }}
        columns={[
          { title: "Company", width: 210, render: (_, e) => (
            <Text strong>{e.company_name}</Text>
          ) },
          { title: "Email", render: (_, e) => (
            <div><Button type="link" style={{ padding: 0, height: "auto", whiteSpace: "normal", textAlign: "left" }} onClick={() => setEditing(e)}>{e.subject}</Button>
              <div style={{ fontSize: 12.5, color: "#868e96" }}>{e.campaign}</div></div>
          ) },
          { title: "Status", width: 170, render: (_, e) => (
            <div><Tag color={STATUS[e.status].color}>{STATUS[e.status].label}</Tag>
              {e.sent_at ? <div style={{ fontSize: 12.5, color: "#868e96" }}>{dayjs(e.sent_at).format("D MMM, h:mm A")}</div> : null}
              {e.error ? <div style={{ fontSize: 12.5 }}>{e.error}</div> : null}
              {STATUS[e.status].label === "Not confirmed" ? <div style={{ fontSize: 12.5 }}>Check your Sent folder.</div> : null}</div>
          ) },
          { title: "Their reply", width: 190, render: (_, e) =>
            e.lead_id ? <Link to={`/leads/show/${e.lead_id}`}>Open lead</Link>
              : e.status === "sent" || e.status === "not_interested" ? (
                <Select size="small" style={{ width: 170 }} placeholder="Add their answer" aria-label={`Answer from ${e.company_name}`} disabled={busy}
                  value={e.status === "sent" ? undefined : e.status} onChange={(v) => answer(e, v)}
                  options={[{ value: "interested", label: "Interested" }, { value: "not_interested", label: "Not interested" }, { value: "unsubscribed", label: "Asked to stop" }]} />
              ) : null },
        ]}
      />
      {settings && !loading ? <MailboxForm key={mailbox?.from_email} mailbox={mailbox} onClose={() => { setSettings(false); load(); }} /> : null}
      {editing ? <EditEmail email={editing} onClose={() => { setEditing(null); load(); }} /> : null}
    </Card>
  );
};

const EditEmail = ({ email, onClose }: { email: Email; onClose: () => void }) => {
  const { message } = App.useApp();
  const [subject, setSubject] = useState(email.subject);
  const [body, setBody] = useState(email.body);
  const locked = !unsent(email);
  const save = async () => {
    try { await rpc("crm_outreach_edit", { p_id: email.id, p_subject: subject, p_body: body }); onClose(); } catch (e: any) { message.error(e.message); }
  };
  return (
    <Modal open width={680} title={`To ${email.company_name}`} onCancel={onClose} onOk={locked ? onClose : save} okText={locked ? "Close" : "Save"}
      cancelButtonProps={{ style: locked ? { display: "none" } : undefined }}>
      <Space orientation="vertical" style={{ width: "100%" }}>
        <Input value={subject} readOnly={locked} onChange={(e) => setSubject(e.target.value)} maxLength={200} aria-label="Subject" />
        <Input.TextArea value={body} readOnly={locked} onChange={(e) => setBody(e.target.value)} maxLength={5000} rows={12} aria-label="Message" />
      </Space>
    </Modal>
  );
};
