// Lead webhook settings: one secret link per company. Anything that POSTs to
// it (website form, IndiaMart, Facebook Ads, Zapier) creates a lead.
import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router";
import { Alert, App, Button, Card, Descriptions, Popconfirm, Space, Typography } from "antd";
import dayjs from "dayjs";
import { supabaseClient } from "../supabaseClient";

const BASE = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/crm-lead-webhook?key=`;

type Key = { token: string; created_at: string; last_used_at: string | null; lead_count: number };

export const LeadWebhook = () => {
  const navigate = useNavigate();
  const { message } = App.useApp();
  const [key, setKey] = useState<Key | null>(null);
  const [isAdmin, setIsAdmin] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    const { data: admin } = await supabaseClient.rpc("crm_is_admin");
    setIsAdmin(!!admin);
    const { data } = await supabaseClient
      .from("crm_webhook_keys")
      .select("token, created_at, last_used_at, lead_count")
      .is("revoked_at", null)
      .maybeSingle();
    setKey((data as Key) ?? null);
  };
  useEffect(() => { load(); }, []);

  const rotate = async () => {
    setBusy(true);
    const { error } = await supabaseClient.rpc("crm_webhook_rotate");
    setBusy(false);
    if (error) message.error(error.message);
    else { message.success("New webhook link created"); load(); }
  };

  // Posts to the real link, exactly like an outside app would.
  const sendTest = async () => {
    setBusy(true);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Test Lead", email: "test@example.com", mobile: "9999999999", message: "Sent from the webhook page. You can delete this lead." }),
      });
      const body = await res.json();
      if (!body.ok) throw new Error(body.error);
      message.success("It works! \"Test Lead\" is now in your Leads.");
      load();
    } catch (e) {
      message.error(`The test failed: ${(e as Error).message}`);
    }
    setBusy(false);
  };

  const url = key ? BASE + key.token : "";
  const example = `curl -X POST "${url || BASE + "YOUR_KEY"}" \\
  -H "Content-Type: application/json" \\
  -d '{"name":"Ravi Kumar","email":"ravi@example.com","mobile":"9876543210","company":"Ravi Traders","lead_source":"Website","message":"Need a demo"}'`;

  return (
    <Card
      title="Lead webhook"
      loading={isAdmin === null}
      extra={<Button onClick={() => navigate("/leads")}>Back to leads</Button>}
    >
      {isAdmin === false ? (
        <Alert type="info" showIcon message="Only admins can see or change the webhook link." />
      ) : (
        <Space direction="vertical" size="large" style={{ width: "100%" }}>
          <Typography.Paragraph type="secondary" style={{ marginBottom: 0 }}>
            Send leads into this CRM from your website form, IndiaMart, Facebook Ads, Zapier or any app that can
            call a webhook. Every request to this link creates one lead in your company.
          </Typography.Paragraph>

          {key ? (
            <>
              <div>
                <Typography.Text strong>Your webhook link (keep it private)</Typography.Text>
                <Typography.Paragraph copyable={{ text: url }} code style={{ wordBreak: "break-all", marginTop: 8 }}>
                  {url}
                </Typography.Paragraph>
              </div>
              <Descriptions size="small" column={{ xs: 1, md: 3 }}>
                <Descriptions.Item label="Leads received">{key.lead_count}</Descriptions.Item>
                <Descriptions.Item label="Last used">
                  {key.last_used_at ? dayjs(key.last_used_at).format("DD MMM YYYY HH:mm") : "Never"}
                </Descriptions.Item>
                <Descriptions.Item label="Created">{dayjs(key.created_at).format("DD MMM YYYY")}</Descriptions.Item>
              </Descriptions>
              <Space wrap>
              <Button type="primary" loading={busy} onClick={sendTest}>Send a test lead</Button>
              <Popconfirm
                title="Create a new link?"
                description="The current link stops working immediately. Update it everywhere you use it."
                okText="Create new link"
                onConfirm={rotate}
              >
                <Button loading={busy}>Regenerate link</Button>
              </Popconfirm>
              </Space>
            </>
          ) : (
            <Button type="primary" loading={busy} onClick={rotate}>
              Create webhook link
            </Button>
          )}

          <Card size="small" title="Fields you can send">
            <Typography.Paragraph style={{ marginBottom: 8 }}>
              Send JSON or normal form fields with a <Typography.Text code>POST</Typography.Text>. Field names are
              matched like the Zoho import, for example: <Typography.Text code>name</Typography.Text> (or first_name +
              last_name), <Typography.Text code>email</Typography.Text>, <Typography.Text code>phone</Typography.Text>,{" "}
              <Typography.Text code>mobile</Typography.Text>, <Typography.Text code>company</Typography.Text>,{" "}
              <Typography.Text code>lead_source</Typography.Text>, <Typography.Text code>city</Typography.Text>,{" "}
              <Typography.Text code>message</Typography.Text>, <Typography.Text code>lead_id</Typography.Text> (stops
              duplicates). Campaign details: <Typography.Text code>utm_source</Typography.Text>, utm_medium, utm_campaign,
              utm_term and utm_content.
            </Typography.Paragraph>
            <Typography.Paragraph style={{ marginBottom: 8 }}>
              Your own fields work too: send the field's label, e.g. <Typography.Text code>Product Name</Typography.Text>.
              Anything that doesn't match a field is added to the lead's Description, so nothing is lost.
            </Typography.Paragraph>
            <Typography.Paragraph code copyable style={{ whiteSpace: "pre-wrap", marginBottom: 0 }}>
              {example}
            </Typography.Paragraph>
          </Card>

          <Card size="small" title="Connect Shopify customers and orders">
            <ol style={{ paddingLeft: 20, margin: 0 }}>
              <li>In Shopify, open <b>Settings → Notifications → Webhooks</b> and click <b>Create webhook</b>.</li>
              <li>Event: <b>Customer creation</b> or <b>Order creation</b>. Format: <b>JSON</b>.</li>
              <li>URL: paste your webhook link above, then save.</li>
            </ol>
            <Typography.Paragraph type="secondary" style={{ margin: "8px 0 0" }}>
              Each Shopify customer becomes one lead, even if they order again. For a contact form on your store,
              use <Link to="/settings/forms">Web forms</Link> instead.
            </Typography.Paragraph>
          </Card>

          <Card size="small" title="Connect with Zapier">
            <ol style={{ paddingLeft: 20, margin: 0 }}>
              <li>In Zapier, pick your trigger (e.g. Facebook Lead Ads, Google Sheets, Typeform).</li>
              <li>Add an action: <b>Webhooks by Zapier</b> → <b>POST</b>.</li>
              <li>URL: paste your webhook link above. Payload Type: <b>json</b>.</li>
              <li>Under Data, add fields like name, email, mobile, company, lead_source and map them from the trigger.</li>
              <li>Test the step — the lead appears in Leads straight away.</li>
            </ol>
          </Card>
        </Space>
      )}
    </Card>
  );
};
