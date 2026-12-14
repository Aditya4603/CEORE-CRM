// "Get started" checklist on the dashboard for admins of a new company.
// Every step is ticked from real data, and the card hides itself once all are
// done (or when the admin dismisses it).
import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { Button, Card, Progress, Tag, Typography } from "antd";
import { CheckCircleFilled } from "@ant-design/icons";
import { supabaseClient } from "../supabaseClient";
import { useIdentity } from "../identity";

const { Text } = Typography;

type Step = { key: string; title: string; hint: string; path: string; action: string; done: boolean };

const count = async (table: string, accountId: string, extra?: (q: any) => any) => {
  let q = supabaseClient.from(table).select("id", { count: "exact", head: true }).eq("account_id", accountId);
  if (extra) q = extra(q);
  const { count: n } = await q;
  return n ?? 0;
};

export const GettingStarted = () => {
  const me = useIdentity();
  const navigate = useNavigate();
  const [steps, setSteps] = useState<Step[] | null>(null);
  const hideKey = me ? `crm.gettingStarted.hidden.${me.accountId}` : "";
  const [hidden, setHidden] = useState(() => !!hideKey && localStorage.getItem(hideKey) === "1");

  useEffect(() => {
    if (!me || me.role !== "admin") return;
    setHidden(localStorage.getItem(`crm.gettingStarted.hidden.${me.accountId}`) === "1");
    const a = me.accountId;
    Promise.all([
      count("crm_leads", a),
      count("crm_users", a),
      count("crm_invites", a, (q) => q.eq("status", "pending")),
      count("crm_webhook_keys", a, (q) => q.is("revoked_at", null)),
      count("crm_web_forms", a),
      count("crm_deals", a),
      count("crm_activities", a),
    ]).then(([leads, users, invites, hooks, forms, deals, acts]) =>
      setSteps([
        { key: "leads", title: "Add your leads", hint: "Import from Zoho or Excel, or add one by hand.",
          path: "/leads/import", action: "Import leads", done: leads > 0 },
        { key: "team", title: "Invite your team", hint: "Give each salesperson a login and a role.",
          path: "/settings/users", action: "Invite", done: users > 1 || invites > 0 },
        { key: "source", title: "Connect a lead source", hint: "Website form, IndiaMart, Facebook Ads or Zapier.",
          path: "/leads/webhook", action: "Connect", done: hooks + forms > 0 },
        { key: "deal", title: "Create your first deal", hint: "Track a sale through your pipeline stages.",
          path: "/deals/create", action: "Add deal", done: deals > 0 },
        { key: "task", title: "Plan a follow-up", hint: "Add a call or meeting so nothing slips.",
          path: "/activities/create", action: "Add task", done: acts > 0 },
      ]),
    );
  }, [me]);

  if (!me || me.role !== "admin" || hidden || !steps) return null;
  const done = steps.filter((s) => s.done).length;
  if (done === steps.length) return null;

  return (
    <Card
      style={{ marginBottom: 16 }}
      title={<span>Get your CRM ready <Text type="secondary" style={{ fontWeight: 400 }}>· {done} of {steps.length} done</Text></span>}
      extra={
        <a onClick={() => { localStorage.setItem(hideKey, "1"); setHidden(true); }}>Hide</a>
      }
    >
      <Progress percent={Math.round((done / steps.length) * 100)} showInfo={false} strokeColor="#3758f9" style={{ marginBottom: 8 }} />
      {steps.map((s) => (
        <div key={s.key} style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 0", borderTop: "1px solid #f1f3f5" }}>
          <CheckCircleFilled style={{ fontSize: 20, color: s.done ? "#0ca678" : "#dee2e6" }} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 600, color: "#101322" }}>
              {s.title}{s.done ? <Tag color="green" style={{ marginLeft: 8 }}>Done</Tag> : null}
            </div>
            {!s.done ? <Text type="secondary" style={{ fontSize: 12.5 }}>{s.hint}</Text> : null}
          </div>
          {!s.done ? <Button size="small" onClick={() => navigate(s.path)}>{s.action}</Button> : (
            <Button size="small" type="link" aria-label={`Open: ${s.title}`} onClick={() => navigate(s.path)}>Open</Button>
          )}
        </div>
      ))}
    </Card>
  );
};
