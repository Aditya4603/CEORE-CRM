// Follow-ups: activities linked to a lead (crm_activities.lead_id).
// - LeadFollowUps: the box on a lead page, with "Schedule follow-up".
// - FollowUpAlerts: pops up a reminder when one of my follow-ups is due,
//   while the CRM is open (the bell keeps listing overdue ones).
import { useEffect, useState } from "react";
import { useCreate, useInvalidate, useList, useUpdate } from "@refinedev/core";
import { useNavigate } from "react-router";
import { App, Button, Card, Checkbox, DatePicker, Empty, Form, Input, Modal, Select, Space, Tag, Typography } from "antd";
import { BellOutlined, PlusOutlined } from "@ant-design/icons";
import dayjs, { type Dayjs } from "dayjs";
import { ACTIVITY_TYPES, contactName, labelFor } from "../pages/options";
import { useMembers } from "./fieldForm";
import { useIdentity } from "../identity";

const { Text } = Typography;

const isOverdue = (a: any) => !a.done && a.due_date && dayjs(a.due_date).isBefore(dayjs());

export const DueText = ({ a }: { a: any }) => {
  if (!a.due_date) return <Text type="secondary">No date</Text>;
  const d = dayjs(a.due_date);
  const today = d.isSame(dayjs(), "day");
  const color = a.done ? "#868e96" : isOverdue(a) ? "#e03131" : today ? "#f08c00" : undefined;
  return (
    <span style={{ color, fontWeight: !a.done && (isOverdue(a) || today) ? 600 : 400 }}>
      {d.format("ddd, DD MMM YYYY · HH:mm")}
      {!a.done && isOverdue(a) ? " · overdue" : !a.done && today ? " · today" : ""}
    </span>
  );
};

// Quick picks: the usual "call them back" times, then any date and time.
const PRESETS: { label: string; at: () => Dayjs }[] = [
  { label: "In 1 hour", at: () => dayjs().add(1, "hour").startOf("minute") },
  { label: "Tomorrow 10:00", at: () => dayjs().add(1, "day").hour(10).minute(0).second(0) },
  { label: "In 3 days", at: () => dayjs().add(3, "day").hour(10).minute(0).second(0) },
  { label: "Next week", at: () => dayjs().add(7, "day").hour(10).minute(0).second(0) },
];

// Lets the browser show reminders while the CRM tab is in the background.
const askToNotify = () => {
  if (typeof Notification !== "undefined" && Notification.permission === "default") {
    Notification.requestPermission().catch(() => undefined);
  }
};

export const ScheduleFollowUp = ({ lead, open, onClose }: { lead: any; open: boolean; onClose: () => void }) => {
  const [form] = Form.useForm();
  const me = useIdentity();
  const members = useMembers();
  const { mutateAsync: create } = useCreate();
  const invalidate = useInvalidate();
  const { message } = App.useApp();
  const [saving, setSaving] = useState(false);
  const due = Form.useWatch("due_date", form) as Dayjs | undefined;

  useEffect(() => {
    if (open) {
      form.resetFields();
      form.setFieldsValue({
        type: "call",
        subject: `Follow up with ${contactName(lead)}`,
        due_date: PRESETS[1].at(),
        owner_id: me?.userId,
      });
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    const v = await form.validateFields();
    setSaving(true);
    try {
      await create({
        resource: "crm_activities",
        values: {
          type: v.type,
          subject: v.subject?.trim() || `Follow up with ${contactName(lead)}`,
          description: v.description?.trim() || null,
          due_date: v.due_date.toISOString(),
          owner_id: v.owner_id || me?.userId,
          lead_id: lead.id,
          done: false,
        },
        successNotification: false,
      });
      invalidate({ resource: "crm_leads", invalidates: ["detail", "list"], id: lead.id });
      message.success(`Follow-up set for ${v.due_date.format("ddd, DD MMM · HH:mm")}`);
      askToNotify();
      onClose();
    } catch (e: any) {
      message.error(e?.message || "Could not save the follow-up");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal title="Schedule follow-up" open={open} onCancel={onClose} onOk={save} okText="Save follow-up"
      confirmLoading={saving} destroyOnHidden>
      <Form form={form} layout="vertical" requiredMark={false}>
        <Form.Item label="When" name="due_date" rules={[{ required: true, message: "Pick a date and time" }]}
          extra={due && due.isBefore(dayjs()) ? <Text type="warning">This time has already passed.</Text> : null}>
          <DatePicker showTime={{ format: "HH:mm", minuteStep: 5 }} format="ddd, DD MMM YYYY · HH:mm" style={{ width: "100%" }} />
        </Form.Item>
        <Space wrap size={6} style={{ marginTop: -12, marginBottom: 16 }}>
          {PRESETS.map((p) => (
            <Tag.CheckableTag key={p.label} checked={!!due && due.isSame(p.at(), "minute")}
              onChange={() => form.setFieldsValue({ due_date: p.at() })}
              style={{ border: "1px solid #dfe3ec", padding: "2px 10px" }}>
              {p.label}
            </Tag.CheckableTag>
          ))}
        </Space>
        <Space.Compact block>
          <Form.Item label="Type" name="type" style={{ width: 140 }}>
            <Select options={ACTIVITY_TYPES.filter((t) => t.value !== "note")} />
          </Form.Item>
          <Form.Item label="Subject" name="subject" style={{ flex: 1 }}>
            <Input maxLength={200} />
          </Form.Item>
        </Space.Compact>
        <Form.Item label="Note" name="description">
          <Input.TextArea rows={2} placeholder="What to talk about (optional)" maxLength={2000} />
        </Form.Item>
        <Form.Item label="Remind" name="owner_id">
          <Select options={members} showSearch optionFilterProp="label" placeholder="Me" />
        </Form.Item>
      </Form>
    </Modal>
  );
};

export const LeadFollowUps = ({ lead }: { lead: any }) => {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const { mutate: update } = useUpdate();
  const invalidate = useInvalidate();
  const { result, query } = useList({
    resource: "crm_activities",
    filters: [{ field: "lead_id", operator: "eq", value: lead?.id }],
    sorters: [{ field: "done", order: "asc" }, { field: "due_date", order: "asc" }],
    pagination: { pageSize: 50 },
    queryOptions: { enabled: !!lead?.id },
  });
  const rows = (result?.data as any[]) || [];

  const toggle = (a: any) =>
    update(
      { resource: "crm_activities", id: a.id, values: { done: !a.done }, successNotification: false },
      { onSuccess: () => invalidate({ resource: "crm_leads", invalidates: ["detail", "list"], id: lead.id }) },
    );

  return (
    <Card title="Follow-ups" style={{ marginTop: 16 }} loading={query.isLoading}
      extra={<Button type="primary" size="small" icon={<PlusOutlined />} onClick={() => setOpen(true)}>Schedule follow-up</Button>}>
      {rows.length === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No follow-up planned. Schedule one so this lead doesn't go cold." />
      ) : (
        <div style={{ display: "flex", flexDirection: "column" }}>
          {rows.map((a) => (
            <div key={a.id} style={{ display: "flex", gap: 12, alignItems: "flex-start", padding: "10px 0", borderBottom: "1px solid #f1f3f5" }}>
              <Checkbox checked={!!a.done} onChange={() => toggle(a)} style={{ marginTop: 2 }} aria-label="Done" />
              <div style={{ flex: 1, minWidth: 0, cursor: "pointer" }} onClick={() => navigate(`/activities/show/${a.id}`)}>
                <div style={{ fontWeight: 600, color: a.done ? "#868e96" : "#101322", textDecoration: a.done ? "line-through" : "none" }}>
                  <Tag style={{ marginRight: 6 }}>{labelFor(ACTIVITY_TYPES, a.type)}</Tag>
                  {a.subject || "Follow-up"}
                </div>
                <div style={{ fontSize: 12.5, marginTop: 2 }}><DueText a={a} /></div>
                {a.description ? <div style={{ fontSize: 12.5, color: "#55596b", marginTop: 2, whiteSpace: "pre-wrap" }}>{a.description}</div> : null}
              </div>
            </div>
          ))}
        </div>
      )}
      {lead ? <ScheduleFollowUp lead={lead} open={open} onClose={() => setOpen(false)} /> : null}
    </Card>
  );
};

// ---- Reminder pop-up --------------------------------------------------------
const SEEN_KEY = "crm.followUpAlerts.seen";
const GRACE_MS = 15 * 60_000; // a reminder missed by up to 15 minutes still pops up
const seen = (): string[] => {
  try { return JSON.parse(localStorage.getItem(SEEN_KEY) || "[]"); } catch { return []; }
};

export const FollowUpAlerts = ({ userId }: { userId?: string }) => {
  const { notification } = App.useApp();
  const navigate = useNavigate();
  const { mutate: update } = useUpdate();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(t);
  }, []);

  // Today's and tomorrow's open activities of mine (same filter all day long).
  const { result } = useList({
    resource: "crm_activities",
    filters: [
      { field: "done", operator: "eq", value: false },
      { field: "owner_id", operator: "eq", value: userId },
      { field: "due_date", operator: "gte", value: dayjs().startOf("day").toISOString() },
      { field: "due_date", operator: "lte", value: dayjs().add(1, "day").endOf("day").toISOString() },
    ],
    sorters: [{ field: "due_date", order: "asc" }],
    pagination: { pageSize: 50 },
    meta: { select: "*, crm_leads(first_name, last_name, company_name)" },
    queryOptions: { enabled: !!userId, refetchInterval: 60_000 },
  });

  useEffect(() => {
    const items = (result?.data as any[]) || [];
    const done = seen();
    items.forEach((a) => {
      const due = dayjs(a.due_date).valueOf();
      const key = `${a.id}@${a.due_date}`;
      if (due > now || now - due > GRACE_MS || done.includes(key)) return;
      done.push(key);
      const who = a.crm_leads ? contactName(a.crm_leads) : "";
      const title = `${labelFor(ACTIVITY_TYPES, a.type)} due now`;
      const body = [a.subject, who && !String(a.subject || "").includes(who) ? who : ""].filter(Boolean).join(" · ");
      const openIt = () => {
        notification.destroy(key);
        navigate(a.lead_id ? `/leads/show/${a.lead_id}` : `/activities/show/${a.id}`);
      };
      notification.open({
        key,
        message: title,
        description: body || "Follow-up",
        icon: <BellOutlined style={{ color: "#f08c00" }} />,
        duration: 0,
        actions: (
          <Space>
            <Button size="small" onClick={() => {
              update({ resource: "crm_activities", id: a.id, values: { done: true }, successNotification: false });
              notification.destroy(key);
            }}>Mark done</Button>
            <Button size="small" type="primary" onClick={openIt}>Open</Button>
          </Space>
        ),
      });
      if (document.hidden && typeof Notification !== "undefined" && Notification.permission === "granted") {
        const n = new Notification(title, { body: body || "Follow-up", tag: key });
        n.onclick = () => { window.focus(); openIt(); n.close(); };
      }
    });
    localStorage.setItem(SEEN_KEY, JSON.stringify(done.slice(-200)));
  }, [result, now]); // eslint-disable-line react-hooks/exhaustive-deps

  return null;
};
