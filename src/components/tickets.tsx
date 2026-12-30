// Support tickets from CEORE Desk (desk.ceore.si), a separate app on the same database.
// The tab is there only for people who also have Desk access; the database decides
// which tickets they get.
import { useEffect, useState } from "react";
import { useList } from "@refinedev/core";
import { Button, Empty, List as AntList, Skeleton, Tag } from "antd";
import dayjs from "dayjs";
import { supabaseClient } from "../supabaseClient";

const DESK_URL = "https://desk.ceore.si";
const STATUS: Record<string, [string, string]> = {
  open: ["Open", "blue"],
  on_hold: ["On hold", "gold"],
  escalated: ["Escalated", "red"],
  closed: ["Closed", "green"],
};

function RelatedTickets({ field, value }: { field: "contact_id" | "organization_id"; value: string }) {
  const { result, query } = useList({
    resource: "desk_tickets",
    filters: [{ field, operator: "eq", value }],
    sorters: [{ field: "updated_at", order: "desc" }],
    pagination: { pageSize: 50 },
    meta: { select: "id, number, subject, status, updated_at" },
  });
  if (query.isLoading) return <Skeleton active />;
  if (query.isError) return <Empty description="Could not load tickets. Please refresh the page." />;
  const rows = (result?.data as any[]) || [];
  if (!rows.length)
    return (
      <Empty description="No tickets yet">
        <Button href={DESK_URL} target="_blank" rel="noreferrer">Open Desk</Button>
      </Empty>
    );
  return (
    <AntList
      dataSource={rows}
      renderItem={(t: any) => (
        <AntList.Item actions={[<Tag key="s" color={STATUS[t.status]?.[1]}>{STATUS[t.status]?.[0] ?? t.status}</Tag>]}>
          <AntList.Item.Meta
            title={
              <a href={`${DESK_URL}/tickets/${t.id}`} target="_blank" rel="noreferrer">
                #{t.number} {t.subject}
              </a>
            }
            description={`Updated ${dayjs(t.updated_at).format("DD MMM YYYY, HH:mm")}`}
          />
        </AntList.Item>
      )}
    />
  );
}

// The extra tab for a contact or company page: empty without Desk access.
export function useTicketsTab(field: "contact_id" | "organization_id", record?: { id: string; account_id: string }) {
  const account = record?.account_id;
  const [allowed, setAllowed] = useState(false);
  useEffect(() => {
    if (!account) return;
    let alive = true;
    supabaseClient.rpc("desk_role", { p_account: account }).then(({ data }) => {
      if (alive) setAllowed(!!data);
    });
    return () => {
      alive = false;
    };
  }, [account]);
  return allowed && record
    ? [{ key: "tickets", label: "Tickets", children: <RelatedTickets field={field} value={record.id} /> }]
    : [];
}
