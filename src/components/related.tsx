import { useList } from "@refinedev/core";
import { useNavigate } from "react-router";
import { List as AntList, Empty, Tag, Button } from "antd";
import { PlusOutlined } from "@ant-design/icons";
import dayjs from "dayjs";
import { StagePill } from "./stagePill";
import {
  ACTIVITY_TYPES,
  CONTACT_STATUS,
  contactName,
  labelFor,
} from "../pages/options";
import { EntityAvatar, Money, StatusPill } from "./ui";

type Filter = { field: string; value: string };

const useFiltered = (resource: string, filter: Filter, enabled = true) =>
  useList({
    resource,
    filters: [{ field: filter.field, operator: "eq", value: filter.value }],
    pagination: { pageSize: 50 },
    queryOptions: { enabled: enabled && !!filter.value },
  });

export function RelatedContacts({ organizationId }: { organizationId?: string }) {
  const navigate = useNavigate();
  const { result } = useFiltered("crm_contacts", {
    field: "organization_id",
    value: organizationId || "",
  });
  const rows = (result?.data as any[]) || [];
  if (!rows.length) return <Empty description="No contacts yet" />;
  return (
    <AntList
      dataSource={rows}
      renderItem={(c: any) => (
        <AntList.Item
          style={{ cursor: "pointer" }}
          onClick={() => navigate(`/contacts/show/${c.id}`)}
          actions={[<StatusPill key="s" value={c.status} options={CONTACT_STATUS} />]}
        >
          <AntList.Item.Meta
            avatar={<EntityAvatar name={contactName(c)} />}
            title={contactName(c)}
            description={[c.title, c.email].filter(Boolean).join(" · ") || "—"}
          />
        </AntList.Item>
      )}
    />
  );
}

export function RelatedDeals({ organizationId }: { organizationId?: string }) {
  const navigate = useNavigate();
  const { result } = useFiltered("crm_deals", {
    field: "organization_id",
    value: organizationId || "",
  });
  const rows = (result?.data as any[]) || [];
  if (!rows.length) return <Empty description="No deals yet" />;
  return (
    <AntList
      dataSource={rows}
      renderItem={(d: any) => (
        <AntList.Item
          style={{ cursor: "pointer" }}
          onClick={() => navigate(`/deals/show/${d.id}`)}
          actions={[
            <StagePill key="s" pipelineId={d.pipeline_id} value={d.stage} />,
            <Money key="v" value={d.value} currency={d.currency} />,
          ]}
        >
          <AntList.Item.Meta
            avatar={<EntityAvatar name={d.name} square />}
            title={d.name}
            description={
              d.expected_close_date
                ? `Close ${dayjs(d.expected_close_date).format("DD MMM YYYY")}`
                : "No close date"
            }
          />
        </AntList.Item>
      )}
    />
  );
}

export function RelatedActivities({
  field,
  value,
}: {
  field: "organization_id" | "contact_id" | "deal_id";
  value?: string;
}) {
  const navigate = useNavigate();
  const { result } = useFiltered("crm_activities", { field, value: value || "" });
  const rows = (result?.data as any[]) || [];
  if (!rows.length) return <Empty description="No activities logged" />;
  return (
    <AntList
      dataSource={rows}
      renderItem={(a: any) => (
        <AntList.Item
          style={{ cursor: "pointer" }}
          onClick={() => navigate(`/activities/show/${a.id}`)}
          actions={[
            a.done ? (
              <Tag key="d" color="green">
                Done
              </Tag>
            ) : (
              <Tag key="d">Open</Tag>
            ),
          ]}
        >
          <AntList.Item.Meta
            title={
              <span>
                <Tag>{labelFor(ACTIVITY_TYPES, a.type)}</Tag>
                {a.subject || "—"}
              </span>
            }
            description={
              a.due_date ? dayjs(a.due_date).format("ddd, DD MMM YYYY · HH:mm") : "No due date"
            }
          />
        </AntList.Item>
      )}
    />
  );
}

export function AddRelatedButton({ label, to }: { label: string; to: string }) {
  const navigate = useNavigate();
  return (
    <Button size="small" icon={<PlusOutlined />} onClick={() => navigate(to)}>
      {label}
    </Button>
  );
}
