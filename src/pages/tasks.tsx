// Task Manager — a focused, read-first view over crm_activities.
// Buckets every open task by deadline (Overdue / Today / Upcoming / No date)
// plus Completed, with counts, and a one-click done/reopen toggle.
import { useMemo, useState } from "react";
import { useList, useUpdate } from "@refinedev/core";
import { EditButton, DeleteButton } from "@refinedev/antd";
import { Link } from "react-router";
import {
  Card,
  Row,
  Col,
  Table,
  Tag,
  Segmented,
  Typography,
  Space,
  Checkbox,
  Empty,
  Button,
} from "antd";
import {
  PlusOutlined,
  ClockCircleOutlined,
  WarningOutlined,
  CalendarOutlined,
  CheckCircleOutlined,
  InboxOutlined,
} from "@ant-design/icons";
import dayjs from "dayjs";
import { ACTIVITY_TYPES, labelFor, contactName } from "./options";
import { ErrorState } from "../components/feedback";

const { Title, Text } = Typography;

type Bucket = "overdue" | "today" | "upcoming" | "nodate" | "completed";

const bucketOf = (a: any): Bucket => {
  if (a.done) return "completed";
  if (!a.due_date) return "nodate";
  const d = dayjs(a.due_date);
  if (d.isBefore(dayjs().startOf("day"))) return "overdue";
  if (d.isAfter(dayjs().endOf("day"))) return "upcoming";
  return "today";
};

const STAT_CARDS: {
  key: Bucket;
  label: string;
  icon: React.ReactNode;
  color: string;
}[] = [
  { key: "overdue", label: "Overdue", icon: <WarningOutlined />, color: "#e03131" },
  { key: "today", label: "Due today", icon: <ClockCircleOutlined />, color: "#f08c00" },
  { key: "upcoming", label: "Upcoming", icon: <CalendarOutlined />, color: "#3758f9" },
  { key: "completed", label: "Completed", icon: <CheckCircleOutlined />, color: "#2b8a3e" },
];

export const Tasks = () => {
  const [view, setView] = useState<"open" | Bucket>("open");

  const { result, query } = useList({
    resource: "crm_activities",
    pagination: { pageSize: 1000, mode: "server" },
    sorters: [{ field: "due_date", order: "asc" }],
    meta: { select: "*, crm_leads(first_name, last_name)" },
  });

  const { mutate: update } = useUpdate();

  // Lookup maps so each task can show what it's attached to.
  const { result: orgsRes } = useList({ resource: "crm_organizations", pagination: { pageSize: 1000 } });
  const { result: contactsRes } = useList({ resource: "crm_contacts", pagination: { pageSize: 1000 } });
  const { result: dealsRes } = useList({ resource: "crm_deals", pagination: { pageSize: 1000 } });

  const orgMap = useMemo(
    () => new Map((orgsRes?.data ?? []).map((o: any) => [o.id, o.name])),
    [orgsRes],
  );
  const contactMap = useMemo(
    () => new Map((contactsRes?.data ?? []).map((c: any) => [c.id, contactName(c)])),
    [contactsRes],
  );
  const dealMap = useMemo(
    () => new Map((dealsRes?.data ?? []).map((d: any) => [d.id, d.name])),
    [dealsRes],
  );

  const tasks = (result?.data ?? []) as any[];

  const counts = useMemo(() => {
    const c: Record<Bucket, number> = {
      overdue: 0,
      today: 0,
      upcoming: 0,
      nodate: 0,
      completed: 0,
    };
    tasks.forEach((t) => {
      c[bucketOf(t)] += 1;
    });
    return c;
  }, [tasks]);

  const openCount = counts.overdue + counts.today + counts.upcoming + counts.nodate;

  const filtered = useMemo(() => {
    if (view === "open") return tasks.filter((t) => !t.done);
    return tasks.filter((t) => bucketOf(t) === view);
  }, [tasks, view]);

  if (query?.isError) {
    return <ErrorState onRetry={() => query.refetch()} />;
  }

  const relatedCell = (r: any) => {
    if (r.deal_id && dealMap.get(r.deal_id))
      return <Link to={`/deals/show/${r.deal_id}`}>{dealMap.get(r.deal_id)}</Link>;
    if (r.contact_id && contactMap.get(r.contact_id))
      return <Link to={`/contacts/show/${r.contact_id}`}>{contactMap.get(r.contact_id)}</Link>;
    if (r.organization_id && orgMap.get(r.organization_id))
      return <Link to={`/organizations/show/${r.organization_id}`}>{orgMap.get(r.organization_id)}</Link>;
    if (r.lead_id && r.crm_leads)
      return <Link to={`/leads/show/${r.lead_id}`}>{contactName(r.crm_leads)} (lead)</Link>;
    return <Text type="secondary">—</Text>;
  };

  const dueCell = (r: any) => {
    if (!r.due_date) return <Text type="secondary">No date</Text>;
    const d = dayjs(r.due_date);
    const b = bucketOf(r);
    const color = b === "overdue" ? "#e03131" : b === "today" ? "#f08c00" : undefined;
    return (
      <span style={{ color, fontWeight: b === "overdue" ? 600 : 400 }}>
        {d.format("DD MMM YYYY HH:mm")}
        {b === "overdue" && !r.done ? " · overdue" : ""}
      </span>
    );
  };

  const toggleDone = (r: any) =>
    update({
      resource: "crm_activities",
      id: r.id,
      values: { done: !r.done },
      mutationMode: "optimistic",
      successNotification: false,
    });

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, flexWrap: "wrap" }}>
        <div>
          <Title level={3} style={{ marginBottom: 2 }}>
            Activities
          </Title>
          <Text type="secondary">Your calls, meetings and tasks, sorted by deadline</Text>
        </div>
        <Link to="/activities/create">
          <Button type="primary" icon={<PlusOutlined />}>New activity</Button>
        </Link>
      </div>

      <Row gutter={[16, 16]} style={{ marginTop: 16, marginBottom: 8 }}>
        {STAT_CARDS.map((s) => (
          <Col xs={12} md={6} key={s.key}>
            <Card
              hoverable
              onClick={() => setView(s.key)}
              styles={{ body: { padding: 16 } }}
              style={{
                borderColor: view === s.key ? s.color : undefined,
                cursor: "pointer",
              }}
            >
              <Space direction="vertical" size={2}>
                <Space size={6} style={{ color: s.color }}>
                  {s.icon}
                  <Text type="secondary">{s.label}</Text>
                </Space>
                <Title level={2} style={{ margin: 0, color: s.color }}>
                  {counts[s.key]}
                </Title>
              </Space>
            </Card>
          </Col>
        ))}
      </Row>

      <Card styles={{ body: { paddingTop: 12 } }}>
        <div style={{ overflowX: "auto", marginBottom: 12 }}>
        <Segmented
          value={view}
          onChange={(v) => setView(v as any)}
          options={[
            { label: `Open (${openCount})`, value: "open", icon: <InboxOutlined /> },
            { label: `Overdue (${counts.overdue})`, value: "overdue" },
            { label: `Today (${counts.today})`, value: "today" },
            { label: `Upcoming (${counts.upcoming})`, value: "upcoming" },
            { label: `No date (${counts.nodate})`, value: "nodate" },
            { label: `Completed (${counts.completed})`, value: "completed" },
          ]}
        />
        </div>
        <Table
          dataSource={filtered}
          rowKey="id"
          loading={query?.isLoading}
          scroll={{ x: "max-content" }}
          pagination={{ pageSize: 12, hideOnSinglePage: true }}
          locale={{
            emptyText: (
              <Empty description={view === "open" && !tasks.length ? "No activities yet. Add calls, meetings and follow-ups so nothing slips." : "Nothing here"}>
                {view === "open" && !tasks.length ? (
                  <Link to="/activities/create"><Button type="primary" icon={<PlusOutlined />}>Add an activity</Button></Link>
                ) : null}
              </Empty>
            ),
          }}
        >
          <Table.Column
            title="Done"
            dataIndex="done"
            width={64}
            render={(v: boolean, r: any) => (
              <Checkbox checked={!!v} onChange={() => toggleDone(r)} />
            )}
          />
          <Table.Column
            title="Task"
            dataIndex="subject"
            render={(v: string, r: any) => (
              <Link
                to={`/activities/show/${r.id}`}
                style={{
                  textDecoration: r.done ? "line-through" : "none",
                  color: r.done ? "#868e96" : undefined,
                }}
              >
                {v || labelFor(ACTIVITY_TYPES, r.type)}
              </Link>
            )}
          />
          <Table.Column
            title="Type"
            dataIndex="type"
            responsive={["md"]}
            render={(v: string) => <Tag>{labelFor(ACTIVITY_TYPES, v)}</Tag>}
          />
          <Table.Column title="Related to" responsive={["md"]} render={(_, r: any) => relatedCell(r)} />
          <Table.Column title="Due" dataIndex="due_date" render={(_, r: any) => dueCell(r)} />
          <Table.Column
            title=""
            width={90}
            render={(_, r: any) => (
              <Space>
                <EditButton hideText size="small" resource="crm_activities" recordItemId={r.id} />
                <DeleteButton hideText size="small" resource="crm_activities" recordItemId={r.id}
                  onSuccess={() => query.refetch()} />
              </Space>
            )}
          />
        </Table>
      </Card>
    </div>
  );
};
