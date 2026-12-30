// Comments on a lead, contact, company or deal: who wrote what, and when.
// The database decides access (crm_comments.sql): anyone who can open the record
// can comment; only the writer edits; the writer or an admin deletes.
import { useState } from "react";
import { useInvalidate, useList } from "@refinedev/core";
import { Alert, App, Button, Empty, Input, Popconfirm, Space, Spin, Tag, Typography } from "antd";
import dayjs from "dayjs";
import { supabaseClient } from "../supabaseClient";
import { useIdentity } from "../identity";
import { EntityAvatar } from "./ui";
import { useWho } from "./history";

const { Text } = Typography;
const MAX = 5000;

// Records made by converting a lead also show that lead's comments.
const FROM_LEAD: Record<string, string> = {
  crm_deals: "converted_deal_id",
  crm_contacts: "converted_contact_id",
  crm_organizations: "converted_organization_id",
};

export const RecordComments = ({ table, id }: { table: string; id?: string }) => {
  const me = useIdentity();
  const who = useWho();
  const invalidate = useInvalidate();
  const { message } = App.useApp();
  const [text, setText] = useState("");
  const [editing, setEditing] = useState<{ id: string; body: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const leadField = FROM_LEAD[table];
  const { result: leads, query: leadsQuery } = useList({
    resource: "crm_leads",
    filters: [{ field: leadField, operator: "eq", value: id }],
    pagination: { pageSize: 20 },
    meta: { select: "id" },
    queryOptions: { enabled: !!id && !!leadField },
  });
  const ids = [id, ...((leads?.data as any[]) || []).map((l) => l.id)];
  const { result, query } = useList({
    resource: "crm_comments",
    filters: [{ field: "record_id", operator: "in", value: ids }],
    sorters: [{ field: "created_at", order: "desc" }],
    pagination: { pageSize: 200 },
    queryOptions: { enabled: !!id && (!leadField || !leadsQuery.isLoading) },
  });
  const rows = (result?.data as any[]) || [];

  // Runs one change; true when it was saved.
  const save = async (change: PromiseLike<{ error: any; data: any[] | null }>) => {
    setBusy(true);
    const { error, data } = await change;
    setBusy(false);
    if (error || !data?.length) {
      message.error(error?.message || "Not saved. You may no longer have access to this comment.");
      return false;
    }
    invalidate({ resource: "crm_comments", invalidates: ["list"] });
    return true;
  };
  const comments = () => supabaseClient.from("crm_comments");
  const add = async () => {
    const body = text.trim();
    if (body && !busy && (await save(comments().insert({ table_name: table, record_id: id, body }).select("id")))) setText("");
  };
  const saveEdit = async () => {
    const body = editing!.body.trim();
    if (body && (await save(comments().update({ body }).eq("id", editing!.id).select("id")))) setEditing(null);
  };

  return (
    <div style={{ maxWidth: 820 }}>
      <Input.TextArea value={text} onChange={(e) => setText(e.target.value)} maxLength={MAX} autoSize={{ minRows: 2, maxRows: 8 }}
        placeholder="Write a comment. Everyone who can open this record sees it." aria-label="Write a comment"
        onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) add(); }} />
      <div style={{ textAlign: "right", margin: "8px 0 16px" }}>
        <Button type="primary" onClick={add} loading={busy && !editing} disabled={!text.trim() || !id}>Add comment</Button>
      </div>
      {query.isError ? (
        <Alert type="error" showIcon message="Couldn't load the comments"
          action={<Button size="small" onClick={() => query.refetch()}>Retry</Button>} />
      ) : query.isLoading ? <Spin /> : !rows.length ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No comments yet" /> : null}
      {rows.map((c) => {
        const mine = c.author_id === me?.userId;
        const name = who(c.author_id);
        return (
          <div key={c.id} style={{ display: "flex", gap: 12, padding: "12px 0", borderTop: "1px solid #eef0f6" }}>
            <EntityAvatar name={name} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <Text strong>{name}</Text>{" "}
              <Text type="secondary" style={{ fontSize: 12 }}>
                {dayjs(c.created_at).format("DD MMM YYYY, HH:mm")}{c.edited_at ? " · edited" : ""}
              </Text>{" "}
              {c.table_name !== table ? <Tag>From the lead</Tag> : null}
              {editing?.id === c.id ? (
                <>
                  <Input.TextArea value={editing!.body} maxLength={MAX} autoSize={{ minRows: 2, maxRows: 8 }} autoFocus
                    onChange={(e) => setEditing({ id: c.id, body: e.target.value })} style={{ margin: "6px 0" }} aria-label="Edit comment" />
                  <Space>
                    <Button size="small" type="primary" loading={busy} disabled={!editing!.body.trim()} onClick={saveEdit}>Save</Button>
                    <Button size="small" onClick={() => setEditing(null)}>Cancel</Button>
                  </Space>
                </>
              ) : (
                <>
                  <div style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{c.body}</div>
                  <Space size={0} style={{ marginLeft: -7 }}>
                    {mine ? <Button size="small" type="text" onClick={() => setEditing({ id: c.id, body: c.body })}>Edit</Button> : null}
                    {mine || me?.role === "admin" ? (
                      <Popconfirm title="Delete this comment?" description="This can't be undone." okText="Delete" okButtonProps={{ danger: true }}
                        onConfirm={() => save(comments().delete().eq("id", c.id).select("id"))}>
                        <Button size="small" type="text" danger>Delete</Button>
                      </Popconfirm>
                    ) : null}
                  </Space>
                </>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
};
