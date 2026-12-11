// Settings → Audit log (admins): every create / change / delete in the CRM,
// filterable, with Restore for deleted records. Written by database triggers.
import { useEffect, useState } from "react";
import { useTable } from "@refinedev/antd";
import { useInvalidate, type CrudFilter } from "@refinedev/core";
import { useNavigate } from "react-router";
import { App, Button, Card, DatePicker, Popconfirm, Select, Space, Table, Tag, Typography } from "antd";
import { ArrowLeftOutlined, HistoryOutlined } from "@ant-design/icons";
import dayjs, { type Dayjs } from "dayjs";
import { supabaseClient } from "../supabaseClient";
import { useMembers } from "../components/fieldForm";
import { ACTION_TAG, ChangeList, SHOW_PATH, TABLE_LABELS, useWho } from "../components/history";
import { AdminOnly } from "./settings";

const { Text, Title } = Typography;
const RESTORABLE = new Set(["crm_leads", "crm_contacts", "crm_organizations", "crm_deals", "crm_activities"]);

export const AuditLog = () => (
  <AdminOnly>
    <AuditLogInner />
  </AdminOnly>
);

const AuditLogInner = () => {
  const navigate = useNavigate();
  const { message } = App.useApp();
  const invalidate = useInvalidate();
  const who = useWho();
  const members = useMembers();
  const [table, setTable] = useState<string>();
  const [action, setAction] = useState<string>();
  const [user, setUser] = useState<string>();
  const [range, setRange] = useState<[Dayjs, Dayjs] | null>(null);

  const { tableProps, setFilters } = useTable({
    resource: "crm_audit_log",
    syncWithLocation: false,
    sorters: { initial: [{ field: "changed_at", order: "desc" }] },
    pagination: { pageSize: 25 },
  });

  const key = JSON.stringify([table, action, user, range?.map((d) => d.toISOString())]);
  useEffect(() => {
    const f: CrudFilter[] = [];
    if (table) f.push({ field: "table_name", operator: "eq", value: table });
    if (action) f.push({ field: "action", operator: "eq", value: action });
    if (user === "system") f.push({ field: "changed_by", operator: "null", value: true });
    else if (user) f.push({ field: "changed_by", operator: "eq", value: user });
    if (range) {
      f.push({ field: "changed_at", operator: "gte", value: range[0].startOf("day").toISOString() });
      f.push({ field: "changed_at", operator: "lte", value: range[1].endOf("day").toISOString() });
    }
    setFilters(f, "replace");
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  const restore = async (row: any) => {
    const { error } = await supabaseClient.rpc("crm_restore_record", { p_log_id: row.id });
    if (error) return message.error(error.message);
    message.success(`${TABLE_LABELS[row.table_name]} "${row.record_label ?? ""}" restored`);
    invalidate({ resource: "crm_audit_log", invalidates: ["list"] });
  };

  return (
    <Card>
      <Space style={{ marginBottom: 8 }}>
        <Button type="text" icon={<ArrowLeftOutlined />} onClick={() => navigate("/settings")} />
        <Title level={4} style={{ margin: 0 }}><HistoryOutlined /> Audit log</Title>
      </Space>
      <div><Text type="secondary">Every create, change and delete in your CRM: who did it and when. Deleted records can be restored.</Text></div>
      <Space wrap style={{ margin: "16px 0" }}>
        <Select allowClear placeholder="All modules" style={{ width: 160 }} value={table} onChange={setTable}
          options={Object.entries(TABLE_LABELS).map(([value, label]) => ({ value, label }))} />
        <Select allowClear placeholder="All actions" style={{ width: 150 }} value={action} onChange={setAction}
          options={Object.entries(ACTION_TAG).map(([value, a]) => ({ value, label: a.label }))} />
        <Select allowClear placeholder="All users" style={{ width: 200 }} value={user} onChange={setUser}
          showSearch optionFilterProp="label"
          options={[...members, { value: "system", label: "System / webhook" }]} />
        <DatePicker.RangePicker value={range as any} onChange={(v) => setRange(v as any)} format="DD MMM YYYY" />
      </Space>
      <Table {...(tableProps as any)} rowKey="id" size="middle"
        expandable={{
          rowExpandable: (r: any) => r.action === "update",
          expandedRowRender: (r: any) => <ChangeList table={r.table_name} changes={r.changes} />,
        }}>
        <Table.Column title="When" dataIndex="changed_at" width={170}
          render={(v) => dayjs(v).format("DD MMM YYYY, HH:mm")} />
        <Table.Column title="Who" dataIndex="changed_by" render={(v) => who(v)} />
        <Table.Column title="Action" dataIndex="action" width={110}
          render={(v) => <Tag color={ACTION_TAG[v]?.color}>{ACTION_TAG[v]?.label ?? v}</Tag>} />
        <Table.Column title="Module" dataIndex="table_name" width={110} render={(v) => TABLE_LABELS[v] ?? v} />
        <Table.Column title="Record" dataIndex="record_label"
          render={(v, r: any) =>
            SHOW_PATH[r.table_name] && r.action !== "delete" ? (
              <a onClick={() => navigate(`${SHOW_PATH[r.table_name]}${r.record_id}`)}>{v || "(no name)"}</a>
            ) : (v || "(no name)")} />
        <Table.Column title="Details" render={(_, r: any) =>
          r.action === "update" ? <Text type="secondary">{Object.keys(r.changes ?? {}).length} field(s) changed</Text>
          : r.action === "delete" && RESTORABLE.has(r.table_name) ? (
            <Popconfirm title="Restore this record?" description="It comes back with the same values it had when deleted."
              okText="Restore" onConfirm={() => restore(r)}>
              <Button size="small">Restore</Button>
            </Popconfirm>
          ) : null} />
      </Table>
    </Card>
  );
};
