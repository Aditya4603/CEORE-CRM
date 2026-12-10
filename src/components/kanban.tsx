// Kanban view for any list: one column per value of a picklist field (e.g.
// Lead Status). Each column loads its own page from the server with the same
// filters/sort as the list, shows the true total, and drag-and-drop updates
// the field. Built for big lists (tens of thousands of leads).
import { useRef, useState } from "react";
import type { CrudFilter, CrudSort } from "@refinedev/core";
import { useInvalidate, useList, useUpdate } from "@refinedev/core";
import { Button, Card, Empty, Spin, Typography } from "antd";

const { Text } = Typography;
const PAGE = 20;

type Group = { label: string; value: string };

const Column = ({
  resource, field, group, filters, sorters, renderCard, onOpen, dragId, setDragId, onDropTo,
}: {
  resource: string; field: string; group: Group; filters: CrudFilter[]; sorters: CrudSort[];
  renderCard: (r: any) => React.ReactNode; onOpen: (r: any) => void;
  dragId: string | null; setDragId: (id: string | null) => void; onDropTo: (value: string) => void;
}) => {
  const [size, setSize] = useState(PAGE);
  const [over, setOver] = useState(false);
  const { result, query } = useList({
    resource,
    filters: [...filters, { field, operator: "eq", value: group.value }],
    sorters,
    pagination: { currentPage: 1, pageSize: size },
  });
  const rows = (result?.data as any[]) || [];
  const total = result?.total ?? 0;

  return (
    <div
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); onDropTo(group.value); }}
      style={{
        flex: "0 0 280px", width: 280, background: over ? "#eef2ff" : "#f4f6fb",
        border: over ? "1.5px dashed #3758f9" : "1px solid #eef0f6", borderRadius: 14, padding: 10, minHeight: 140,
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", padding: "4px 6px 10px" }}>
        <Text strong>{group.label}</Text>
        <Text type="secondary">{query.isLoading ? "…" : total.toLocaleString("en-IN")}</Text>
      </div>
      {query.isLoading ? (
        <Spin style={{ display: "block", margin: "20px auto" }} />
      ) : rows.length === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={<Text type="secondary" style={{ fontSize: 12 }}>Drop here</Text>} />
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {rows.map((r) => (
            <Card key={r.id} size="small" hoverable draggable
              onDragStart={() => setDragId(r.id)} onDragEnd={() => setDragId(null)} onClick={() => onOpen(r)}
              styles={{ body: { padding: 10 } }}
              style={{ cursor: "grab", borderRadius: 10, opacity: dragId === r.id ? 0.5 : 1 }}>
              {renderCard(r)}
            </Card>
          ))}
          {rows.length < total ? (
            <Button type="link" onClick={() => setSize((s) => s + PAGE)} loading={query.isFetching}>
              Show more ({(total - rows.length).toLocaleString("en-IN")} left)
            </Button>
          ) : null}
        </div>
      )}
    </div>
  );
};

export const KanbanBoard = ({
  resource, field, groups, filters, sorters, renderCard, onOpen,
}: {
  resource: string; field: string; groups: Group[]; filters: CrudFilter[]; sorters: CrudSort[];
  renderCard: (r: any) => React.ReactNode; onOpen: (r: any) => void;
}) => {
  const [dragId, setDragIdState] = useState<string | null>(null);
  // The ref is read on drop, so a fast drop never sees a stale (null) id.
  const dragRef = useRef<string | null>(null);
  const setDragId = (id: string | null) => {
    dragRef.current = id;
    setDragIdState(id);
  };
  const { mutate: update } = useUpdate();
  const invalidate = useInvalidate();
  const moveTo = (value: string) => {
    const id = dragRef.current;
    dragRef.current = null;
    if (!id) return;
    setDragIdState(null);
    update(
      { resource, id, values: { [field]: value }, successNotification: () => ({ type: "success", message: "Moved" }) },
      { onSuccess: () => invalidate({ resource, invalidates: ["list"] }) },
    );
  };
  return (
    <div style={{ display: "flex", gap: 14, overflowX: "auto", padding: "4px 2px 12px", alignItems: "flex-start" }}>
      {groups.map((g) => (
        <Column key={g.value} resource={resource} field={field} group={g} filters={filters} sorters={sorters}
          renderCard={renderCard} onOpen={onOpen} dragId={dragId} setDragId={setDragId} onDropTo={moveTo} />
      ))}
    </div>
  );
};
