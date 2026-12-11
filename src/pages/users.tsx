// Settings → Users and roles (admins): who is in this CRM company, their role,
// invites and removals. The database enforces every rule (crm_roles.sql):
//   Admin     – everything, incl. Settings, Audit log and users.
//   Manager   – sees and edits every record; no Settings.
//   Sales rep – sees and edits only records they own.
import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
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
type Invite = { id: string; email: string; role: string; created_at: string };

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
      supabaseClient.from("crm_invites").select("id, email, role, created_at")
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
    message.success(`Invite created for ${v.email.trim().toLowerCase()}`);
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
        title="They sign up or log in at crm.ceore.si with this email, then accept the invite shown on their Dashboard."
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

// Shown to someone who has been invited into another company's CRM.
export const PendingInvites = () => {
  const me = useIdentity();
  const { message } = App.useApp();
  const [items, setItems] = useState<{ token: string; role: string; by: string | null }[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!me?.email) return;
    Promise.all([
      supabaseClient.from("crm_invites").select("id, token, role, account_id")
        .eq("status", "pending").ilike("email", me.email).neq("account_id", me.accountId),
      supabaseClient.rpc("my_pending_invites"),
    ]).then(([inv, names]) => {
      const byId = new Map(((names.data as any[]) || []).map((n) => [n.id, n.invited_by_name]));
      setItems(((inv.data as any[]) || []).map((i) => ({ token: i.token, role: i.role, by: byId.get(i.id) ?? null })));
    });
  }, [me?.email, me?.accountId]);

  if (!items.length) return null;
  return (
    <>
      {items.map((i) => (
        <Alert
          key={i.token}
          type="info"
          showIcon
          style={{ marginBottom: 16 }}
          title={`${i.by || "A company"} invited you to join their CRM as ${roleLabel(i.role)}.`}
          description="Joining moves you into their company: you will work on their leads and deals."
          action={
            <Button type="primary" loading={busy}
              onClick={async () => {
                setBusy(true);
                const { error } = await supabaseClient.rpc("accept_crm_invite", { p_token: i.token });
                setBusy(false);
                if (error) return message.error(error.message);
                await getAccountContext(true);
                window.location.assign("/");
              }}>
              Accept
            </Button>
          }
        />
      ))}
    </>
  );
};
