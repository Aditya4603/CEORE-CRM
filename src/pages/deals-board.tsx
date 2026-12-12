// Deals board: one pipeline at a time (like Zoho), one column per stage of that
// pipeline. Columns page from the server, so counts are exact for any size.
// Dropping a card only changes its stage; the database sets status, closed
// date and probability from the stage.
import { useMemo, useState } from "react";
import { useList } from "@refinedev/core";
import type { CrudFilter, CrudSort } from "@refinedev/core";
import { useNavigate } from "react-router";
import { Select, Space, Spin, Typography } from "antd";
import dayjs from "dayjs";
import { formatMoney } from "./options";
import { EntityAvatar } from "../components/ui";
import { KanbanBoard } from "../components/kanban";
import { usePipelines } from "../components/fieldForm";

const { Text } = Typography;
const KEY = "crm.deals.pipeline";

export const DealBoard = ({ filters = [], sorters = [] }: { filters?: CrudFilter[]; sorters?: CrudSort[] }) => {
  const navigate = useNavigate();
  const { pipelines, stages } = usePipelines();
  const [picked, setPicked] = useState<string | null>(() => localStorage.getItem(KEY));

  const pipeline =
    pipelines.find((p) => p.id === picked) || pipelines.find((p) => p.is_default) || pipelines[0];

  const { result: orgResult } = useList({
    resource: "crm_organizations",
    pagination: { pageSize: 500 },
  });
  const orgName = useMemo(() => {
    const m = new Map<string, string>();
    ((orgResult?.data as any[]) || []).forEach((o) => m.set(o.id, o.name));
    return m;
  }, [orgResult]);

  if (!pipeline) return <Spin style={{ display: "block", margin: "40px auto" }} />;

  const groups = stages
    .filter((s) => s.pipeline_id === pipeline.id)
    .map((s) => ({ label: s.label, value: s.value }));

  return (
    <>
      {pipelines.length > 1 ? (
        <Space style={{ marginBottom: 12 }}>
          <Text type="secondary">Pipeline</Text>
          <Select
            style={{ minWidth: 220 }}
            value={pipeline.id}
            options={pipelines.map((p) => ({ value: p.id, label: p.is_default ? `${p.name} (default)` : p.name }))}
            onChange={(v) => {
              setPicked(v);
              localStorage.setItem(KEY, v);
            }}
          />
        </Space>
      ) : null}
      <KanbanBoard
        key={pipeline.id}
        resource="crm_deals"
        field="stage"
        groups={groups}
        filters={[...filters, { field: "pipeline_id", operator: "eq", value: pipeline.id }]}
        sorters={sorters}
        onOpen={(d) => navigate(`/deals/show/${d.id}`)}
        sum={{ field: "value", currencyField: "currency", format: (v, c) => formatMoney(v, c) }}
        renderCard={(d) => (
          <>
            <div style={{ fontWeight: 600, color: "#101322", marginBottom: 6 }}>{d.name}</div>
            {d.organization_id && orgName.get(d.organization_id) ? (
              <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 8 }}>
                <EntityAvatar name={orgName.get(d.organization_id)} size={18} square />
                <Text type="secondary" style={{ fontSize: 12 }}>
                  {orgName.get(d.organization_id)}
                </Text>
              </div>
            ) : null}
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <Text strong>{formatMoney(d.value, d.currency)}</Text>
              <Text type="secondary" style={{ fontSize: 11 }}>
                {d.expected_close_date ? dayjs(d.expected_close_date).format("DD MMM") : `${d.probability ?? 0}%`}
              </Text>
            </div>
          </>
        )}
      />
    </>
  );
};
