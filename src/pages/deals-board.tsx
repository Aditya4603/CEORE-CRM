import { useMemo, useState } from "react";
import { useList, useUpdate } from "@refinedev/core";
import type { CrudFilter } from "@refinedev/core";
import { useNavigate } from "react-router";
import { Card, Typography, Spin, Empty } from "antd";
import dayjs from "dayjs";
import { DEAL_STAGES, formatMoney } from "./options";
import { EntityAvatar } from "../components/ui";
import { ErrorState } from "../components/feedback";

const { Text } = Typography;

type Deal = {
  id: string;
  name: string;
  stage: string;
  status: string;
  value?: number;
  currency?: string;
  probability?: number;
  organization_id?: string;
  expected_close_date?: string;
};

export const DealBoard = ({ filters = [] }: { filters?: CrudFilter[] }) => {
  const navigate = useNavigate();
  const { mutate: update } = useUpdate();
  const [dragId, setDragId] = useState<string | null>(null);
  const [overStage, setOverStage] = useState<string | null>(null);

  const { result, query } = useList<Deal>({
    resource: "crm_deals",
    filters,
    pagination: { pageSize: 500 },
  });
  const { result: orgResult } = useList({
    resource: "crm_organizations",
    pagination: { pageSize: 500 },
  });
  const isLoading = query.isLoading;

  const orgName = useMemo(() => {
    const m = new Map<string, string>();
    ((orgResult?.data as any[]) || []).forEach((o) => m.set(o.id, o.name));
    return m;
  }, [orgResult]);

  const deals = (result?.data as Deal[]) || [];

  const columns = DEAL_STAGES.map((s) => {
    const items = deals.filter((d) => d.stage === s.value);
    return {
      ...s,
      items,
      total: items.reduce((sum, d) => sum + Number(d.value || 0), 0),
    };
  });

  const moveTo = (dealId: string, stage: string) => {
    const deal = deals.find((d) => d.id === dealId);
    if (!deal || deal.stage === stage) return;
    const values: Record<string, unknown> = { stage };
    if (stage === "won") {
      values.status = "won";
      values.closed_at = new Date().toISOString();
    } else if (stage === "lost") {
      values.status = "lost";
      values.closed_at = new Date().toISOString();
    } else {
      values.status = "open";
      values.closed_at = null;
    }
    update({
      resource: "crm_deals",
      id: dealId,
      values,
      mutationMode: "optimistic",
      successNotification: () => ({
        type: "success",
        message: `Moved to ${stage}`,
      }),
    });
  };

  if (query.isError) {
    return <ErrorState error={query.error} onRetry={() => query.refetch()} />;
  }

  if (isLoading) {
    return (
      <div style={{ display: "grid", placeItems: "center", minHeight: 240 }}>
        <Spin />
      </div>
    );
  }

  return (
    <div
      style={{
        display: "flex",
        gap: 14,
        overflowX: "auto",
        padding: "4px 2px 12px",
        alignItems: "flex-start",
      }}
    >
      {columns.map((col) => (
        <div
          key={col.value}
          onDragOver={(e) => {
            e.preventDefault();
            setOverStage(col.value);
          }}
          onDragLeave={() => setOverStage((s) => (s === col.value ? null : s))}
          onDrop={(e) => {
            e.preventDefault();
            if (dragId) moveTo(dragId, col.value);
            setDragId(null);
            setOverStage(null);
          }}
          style={{
            flex: "0 0 290px",
            width: 290,
            background: overStage === col.value ? "#eef2ff" : "#f4f6fb",
            border:
              overStage === col.value ? "1.5px dashed #3758f9" : "1px solid #eef0f6",
            borderRadius: 14,
            padding: 10,
            minHeight: 140,
            transition: "background .12s, border-color .12s",
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              padding: "4px 6px 10px",
            }}
          >
            <Text strong style={{ textTransform: "capitalize" }}>
              <span
                style={{
                  display: "inline-block",
                  width: 8,
                  height: 8,
                  borderRadius: 999,
                  background: colorDot(col.value),
                  marginRight: 8,
                }}
              />
              {col.label}
              <Text type="secondary" style={{ fontWeight: 400 }}>
                {"  "}
                {col.items.length}
              </Text>
            </Text>
            <Text type="secondary" style={{ fontSize: 12 }}>
              {formatMoney(col.total)}
            </Text>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {col.items.length === 0 ? (
              <div style={{ padding: "16px 0" }}>
                <Empty
                  image={Empty.PRESENTED_IMAGE_SIMPLE}
                  description={<Text type="secondary" style={{ fontSize: 12 }}>Drop here</Text>}
                />
              </div>
            ) : (
              col.items.map((d) => (
                <Card
                  key={d.id}
                  size="small"
                  draggable
                  onDragStart={() => setDragId(d.id)}
                  onDragEnd={() => setDragId(null)}
                  onClick={() => navigate(`/deals/show/${d.id}`)}
                  styles={{ body: { padding: 12 } }}
                  style={{
                    cursor: "grab",
                    borderRadius: 10,
                    boxShadow: "0 1px 2px rgba(16,19,34,.06)",
                    opacity: dragId === d.id ? 0.5 : 1,
                  }}
                  hoverable
                >
                  <div style={{ fontWeight: 600, color: "#101322", marginBottom: 6 }}>
                    {d.name}
                  </div>
                  {d.organization_id && orgName.get(d.organization_id) ? (
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 6,
                        marginBottom: 8,
                      }}
                    >
                      <EntityAvatar name={orgName.get(d.organization_id)} size={18} square />
                      <Text type="secondary" style={{ fontSize: 12 }}>
                        {orgName.get(d.organization_id)}
                      </Text>
                    </div>
                  ) : null}
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                    }}
                  >
                    <Text strong style={{ color: stageColorHex(col.value) }}>
                      {formatMoney(d.value, d.currency)}
                    </Text>
                    <Text type="secondary" style={{ fontSize: 11 }}>
                      {d.expected_close_date
                        ? dayjs(d.expected_close_date).format("DD MMM")
                        : `${d.probability ?? 0}%`}
                    </Text>
                  </div>
                </Card>
              ))
            )}
          </div>
        </div>
      ))}
    </div>
  );
};

function colorDot(stage: string) {
  const map: Record<string, string> = {
    lead: "#868e96",
    qualified: "#3758f9",
    proposal: "#f08c00",
    negotiation: "#e8590c",
    won: "#2b8a3e",
    lost: "#e03131",
  };
  return map[stage] || "#868e96";
}
function stageColorHex(stage: string) {
  return colorDot(stage);
}
