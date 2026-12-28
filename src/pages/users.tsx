// Settings → Users and roles (admins): who is in this CRM company, their role,
// invites and removals. The database enforces every rule (crm_roles.sql):
//   Admin     – everything, incl. Settings, Audit log and users.
//   Manager   – sees and edits every record; no Settings.
//   Sales rep – sees and edits only records they own.
import { useEffect, useState } from "react";
import { Authenticated } from "@refinedev/core";
import { Navigate, useNavigate, useSearchParams } from "react-router";
import { Alert, App, Button, Card, Form, Input, Popconfirm, Select, Space, Table, Tag, Typography } from "antd";
import { ArrowLeftOutlined, TeamOutlined, UserAddOutlined } from "@ant-design/icons";
import { supabaseClient } from "../supabaseClient";
import { getAccountContext, useIdentity } from "../identity";
import { AdminOnly } from "./settings";

const { Text, Title } = Typography;

export const ROLE_OPTIONS = [
  { value: "admin", label: "Admin" },
  { value: "manager", label: "Manager" },
  { value: "rep", label: "Sales rep" },
];
export const roleLabel = (r?: string | null) => ROLE_OPTIONS.find((o) => o.value === r)?.label ?? r ?? "";

type User = { id: string; name: string | null; email: string | null; role: string; created_at: string };
type Invite = { id: string; email: string; role: string; token: string; created_at: string };

export const UsersSettings = () => (
  <AdminOnly>
    <UsersInner />
  </AdminOnly>
);

const UsersInner = () => {
  const navigate = useNavigate();
  const me = useIdentity();
  const { message } = App.useApp();
  const [users, setUsers] = useState<User[]>([]);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [form] = Form.useForm();

  const load = async () => {
    const ctx = await getAccountContext();
    if (!ctx) return;
    const [u, i] = await Promise.all([
      supabaseClient.from("crm_users").select("id, name, email, role, created_at")
        .eq("account_id", ctx.accountId).order("created_at"),
      supabaseClient.from("crm_invites").select("id, email, role, token, created_at")
        .eq("account_id", ctx.accountId).eq("status", "pending").order("created_at"),
    ]);
    setUsers((u.data as User[]) || []);
    setInvites((i.data as Invite[]) || []);
    setLoading(false);
  };
  useEffect(() => {
    load();
  }, []);

  const run = async (key: string, fn: () => PromiseLike<{ error: any }>, ok: string) => {
    setBusy(key);
    const { error } = await fn();
    setBusy(null);
    if (error) message.error(error.message);
    else message.success(ok);
    await load();
  };

  const invite = async (v: { email: string; role: string }) => {
    setBusy("invite");
    const { error } = await supabaseClient.rpc("create_crm_invite", { p_email: v.email, p_role: v.role });
    setBusy(null);
    if (error) return message.error(error.message);
    message.success(`Invite created for ${v.email.trim().toLowerCase()}. Now copy the link and send it to them.`);
    form.resetFields(["email"]);
    load();
  };

  return (
    <Card>
      <Space align="center" style={{ marginBottom: 8 }}>
        <Button type="text" icon={<ArrowLeftOutlined />} onClick={() => navigate("/settings")} />
        <Title level={4} style={{ margin: 0 }}><TeamOutlined /> Users and roles</Title>
      </Space>
      <div>
        <Text type="secondary">
          <b>Admin</b>: everything, including Settings. <b>Manager</b>: sees and edits all records, no Settings.{" "}
          <b>Sales rep</b>: sees and edits only the records they own.
        </Text>
      </div>

      <Table<User>
        style={{ marginTop: 16 }}
        rowKey="id"
        loading={loading}
        dataSource={users}
        pagination={false}
        columns={[
          {
            title: "Name",
            render: (_, u) => (
              <Space>
                <Text strong>{u.name || u.email}</Text>
                {u.id === me?.userId ? <Tag>You</Tag> : null}
              </Space>
            ),
          },
          { title: "Email", dataIndex: "email" },
          {
            title: "Role",
            width: 180,
            render: (_, u) => (
              <Select
                style={{ width: 150 }}
                value={u.role}
                options={ROLE_OPTIONS}
                loading={busy === `role-${u.id}`}
                onChange={(r) =>
                  run(`role-${u.id}`, () => supabaseClient.rpc("crm_set_user_role", { p_user: u.id, p_role: r }),
                    `${u.name || u.email} is now ${roleLabel(r)}`)
                }
              />
            ),
          },
          {
            title: "",
            width: 110,
            render: (_, u) =>
              u.id === me?.userId ? null : (
                <Popconfirm
                  title={`Remove ${u.name || u.email}?`}
                  description="They lose access to this CRM at once. Their records stay here."
                  okText="Remove"
                  okButtonProps={{ danger: true }}
                  onConfirm={() =>
                    run(`rm-${u.id}`, () => supabaseClient.rpc("crm_remove_user", { p_user: u.id }),
                      `${u.name || u.email} removed`)
                  }
                >
                  <Button danger size="small" loading={busy === `rm-${u.id}`}>Remove</Button>
                </Popconfirm>
              ),
          },
        ]}
      />

      <Title level={5} style={{ marginTop: 28 }}><UserAddOutlined /> Invite someone</Title>
      <Alert
        type="info"
        showIcon
        style={{ marginBottom: 12 }}
        title="After you click Invite, copy the invite link from the list below and send it to them yourself, by email or WhatsApp. They open it, sign up or log in with this same email, then click Accept."
      />
      <Form form={form} layout="inline" initialValues={{ role: "rep" }} onFinish={invite}>
        <Form.Item name="email" rules={[{ required: true, type: "email", message: "Enter a valid email" }]}>
          <Input placeholder="name@company.com" style={{ width: 260 }} />
        </Form.Item>
        <Form.Item name="role">
          <Select options={ROLE_OPTIONS} style={{ width: 140 }} />
        </Form.Item>
        <Button type="primary" htmlType="submit" loading={busy === "invite"}>Invite</Button>
      </Form>

      {invites.length ? (
        <Table<Invite>
          style={{ marginTop: 16 }}
          rowKey="id"
          size="small"
          pagination={false}
          dataSource={invites}
          columns={[
            { title: "Pending invite", dataIndex: "email" },
            { title: "Role", dataIndex: "role", render: (r) => roleLabel(r) },
            {
              title: "Invite link",
              render: (_, i) => (
                <Text copyable={{ text: `${window.location.origin}/join?t=${i.token}` }}>Copy link</Text>
              ),
            },
            {
              title: "",
              width: 110,
              render: (_, i) => (
                <Button size="small" loading={busy === `inv-${i.id}`}
                  onClick={() =>
                    run(`inv-${i.id}`, () => supabaseClient.from("crm_invites").update({ status: "revoked" }).eq("id", i.id),
                      "Invite cancelled")
                  }>
                  Cancel
                </Button>
              ),
            },
          ]}
        />
      ) : null}
    </Card>
  );
};

// The secret part of an invite link, kept until the person has signed up or logged in.
const INVITE_KEY = "crm-invite";

// /join?t=... : remember the invite, then sign up, log in or go to the Dashboard.
export const Join = () => {
  const [params] = useSearchParams();
  const token = params.get("t");
  if (token) localStorage.setItem(INVITE_KEY, token);
  return (
    <Authenticated key="join" fallback={<Navigate to="/register" replace />}>
      <Navigate to="/" replace />
    </Authenticated>
  );
};

// Shown to someone who has been invited into another company's CRM. Joining needs
// the link: the email address alone is not proof of who they are.
export const PendingInvites = () => {
  const me = useIdentity();
  const { message } = App.useApp();
  const [token, setToken] = useState(() => localStorage.getItem(INVITE_KEY));
  const [items, setItems] = useState<{ id: string; role: string; invited_by_name: string | null }[] | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!me?.email) return;
    supabaseClient.rpc("my_pending_invites").then(({ data, error }) => {
      if (!error) setItems((data as any[]) || []);
    });
  }, [me?.email]);

  const forget = () => {
    localStorage.removeItem(INVITE_KEY);
    setToken(null);
  };

  if (!items) return null;
  if (!items.length) {
    return token ? (
      <Alert
        type="warning"
        showIcon
        style={{ marginBottom: 16 }}
        title="This invite link does not work for your login."
        description={`You are logged in as ${me?.email}. The link may be for another email address, already used or cancelled. Log in with the invited email, or ask your admin for a new link.`}
        action={<Button onClick={forget}>Dismiss</Button>}
      />
    ) : null;
  }
  const one = items.length === 1 ? items[0] : null;
  return (
    <Alert
      type="info"
      showIcon
      style={{ marginBottom: 16 }}
      title={one
        ? `${one.invited_by_name || "A company"} invited you to join their CRM as ${roleLabel(one.role)}.`
        : "You have been invited to join another company's CRM."}
      description={token
        ? "Joining moves you into their company: you will work on their leads and deals."
        : "To join, open the invite link from their admin. If you don't have it, ask them to send it to you."}
      action={token ? (
        <Button type="primary" loading={busy}
          onClick={async () => {
            setBusy(true);
            const { error } = await supabaseClient.rpc("accept_crm_invite", { p_token: token });
            setBusy(false);
            if (error) return message.error(error.message);
            forget();
            await getAccountContext(true);
            window.location.assign("/");
          }}>
          Accept
        </Button>
      ) : undefined}
    />
  );
};
