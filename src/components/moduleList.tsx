// One Zoho-style list for any module (Leads, Contacts, Companies, Deals):
// views (system + saved), Filter by any field, sort by any column, extra
// columns, optional board layout. The current state is remembered per browser.
import { useTable, getDefaultSortOrder, EditButton, ShowButton, DeleteButton } from "@refinedev/antd";
import type { CrudFilter, CrudSort } from "@refinedev/core";
import { Table, Space, Input, Select, Segmented, Alert, Button, Empty, Grid } from "antd";
import { AppstoreOutlined, UnorderedListOutlined, PlusOutlined } from "@ant-design/icons";
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { FieldValue, useMembers, useModuleFields, type FieldDef } from "./fieldForm";
import {
  condsToFilters,
  fieldPath,
  FilterButton,
  FilterChips,
  FilterPanel,
  timeFields,
  ViewBar,
  type BuiltInView,
  type ViewState,
} from "./listTools";
import { useIdentity } from "../identity";
import { BulkBar, ExportButton } from "./bulkTools";
import { TAG_FIELD, TagList } from "./tags";

export type BaseColumn = {
  title: string;
  sortField?: string;
  align?: "right";
  responsive?: any;
  render: (r: any) => React.ReactNode;
};

type Saved = ViewState & { viewId: string; search: string };

export const ModuleList = ({
  moduleApi, resource, plural, searchFields, searchPlaceholder, defaultSort, baseColumns, baseKeys,
  extraViews = [], board, boardLabel = "Kanban", defaultLayout = "list", createPath, emptyHint, emptyActions,
}: {
  createPath: string; // "/leads/create"
  emptyHint?: string; // one line under "No leads yet"
  emptyActions?: React.ReactNode; // extra buttons in the empty state (Import, Webhook…)
  moduleApi: string;
  resource: string;
  plural: string; // "Leads"
  searchFields: string[];
  searchPlaceholder: string;
  defaultSort: CrudSort[];
  baseColumns: (fields: FieldDef[]) => BaseColumn[];
  baseKeys: string[]; // fields already shown, left out of "More columns"
  extraViews?: BuiltInView[];
  board?: (filters: CrudFilter[], sorters: CrudSort[], fields: FieldDef[]) => React.ReactNode;
  boardLabel?: string;
  defaultLayout?: "list" | "kanban";
}) => {
  const stateKey = `crm.${moduleApi}.view`;
  const me = useIdentity();
  const { fields: formFields, isLoading: fieldsLoading } = useModuleFields(moduleApi, { everyField: true });
  const fields = useMemo(() => [...formFields, TAG_FIELD, ...timeFields()], [formFields]);
  const members = useMembers();
  const [st, setSt] = useState<Saved>(() => {
    const base: Saved = { viewId: "all", conds: [], sorters: defaultSort, columns: [], layout: defaultLayout, search: "" };
    try {
      const s = JSON.parse(localStorage.getItem(stateKey) || "null");
      // A built-in view whose filter was removed is just "All".
      const filterViews = ["mine", "today", "week", ...extraViews.filter((v) => v.state.conds?.length).map((v) => v.id)];
      if (s && !s.conds?.length && filterViews.includes(s.viewId)) s.viewId = "all";
      if (s) return { ...base, ...s };
      return { ...base, columns: JSON.parse(localStorage.getItem(`crm.${moduleApi}.columns`) || "[]") };
    } catch {
      return base;
    }
  });
  const [filterOpen, setFilterOpen] = useState(false);
  const update = (patch: Partial<Saved>) =>
    setSt((s) => {
      const next = { ...s, ...patch };
      localStorage.setItem(stateKey, JSON.stringify(next));
      return next;
    });

  const filters: CrudFilter[] = useMemo(() => {
    const out = condsToFilters(st.conds, fields);
    const q = st.search.trim();
    if (q) out.push({ operator: "or", value: searchFields.map((field) => ({ field, operator: "contains", value: q })) });
    return out;
  }, [st.conds, st.search, fields, searchFields]);

  const { tableProps, tableQuery, setFilters, sorters, setSorters } = useTable({
    resource,
    syncWithLocation: false,
    sorters: { initial: st.sorters },
    queryOptions: { enabled: !fieldsLoading && st.layout === "list" },
  });
  const [selected, setSelected] = useState<string[]>([]);
  const [allMatching, setAllMatching] = useState(false);
  const clearSelection = () => {
    setSelected([]);
    setAllMatching(false);
  };
  const filtersKey = JSON.stringify(filters);
  useEffect(() => { setFilters(filters, "replace"); clearSelection(); }, [filtersKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (JSON.stringify(sorters) !== JSON.stringify(st.sorters)) update({ sorters }); }, [sorters]); // eslint-disable-line react-hooks/exhaustive-deps

  const builtIns: BuiltInView[] = [
    { id: "all", name: `All ${plural}`, state: { conds: [] } },
    { id: "mine", name: `My ${plural}`, state: { conds: me ? [{ field: "owner_id", op: "in", value: [me.userId] }] : [] } },
    ...extraViews,
    { id: "today", name: `Today's ${plural}`, state: { conds: [{ field: "created_at", op: "today" }] } },
    { id: "week", name: "Created in last 7 days", state: { conds: [{ field: "created_at", op: "last_n", value: 7 }] } },
  ];
  const selectView = (viewId: string, s: Partial<ViewState>) => {
    const next = { viewId, conds: s.conds ?? [], sorters: s.sorters?.length ? s.sorters : defaultSort,
      ...(s.columns ? { columns: s.columns } : {}), ...(s.layout ? { layout: s.layout } : {}) };
    update(next);
    setSorters(next.sorters);
  };

  // Once its filter is changed, a built-in view no longer is what its name says.
  const changeConds = (conds: ViewState["conds"]) =>
    update({ conds, ...(!conds.length || builtIns.some((v) => v.id === st.viewId) ? { viewId: "all" } : {}) });

  const keys = new Set([...baseKeys, "tags"]);
  const extraFields = st.columns.map((a) => fields.find((f) => f.api_name === a)).filter(Boolean) as FieldDef[];
  // Columns of fields that were deleted since they were picked are dropped.
  const liveColumns = fieldsLoading ? st.columns : extraFields.map((f) => f.api_name);
  const sortProps = (field?: string) =>
    field ? { dataIndex: field, sorter: true, sortOrder: getDefaultSortOrder(field, sorters) } : {};
  const isBoard = !!board && st.layout === "kanban";

  // Is anything narrowing the list? Then say so, with a one-click way back.
  const navigate = useNavigate();
  const isPhone = Grid.useBreakpoint().md === false;
  const [searchKey, setSearchKey] = useState(0);
  const narrowed = st.viewId !== "all" || st.conds.length > 0 || !!st.search.trim();
  const viewName = builtIns.find((v) => v.id === st.viewId)?.name ?? "a saved view";
  const showAll = () => {
    selectView("all", {});
    update({ search: "" });
    setSearchKey((k) => k + 1);
  };
  const noun = plural.toLowerCase();
  const emptyText = narrowed ? (
    <Empty description={`No ${noun} match this view`}>
      <Button onClick={showAll}>Show all {noun}</Button>
    </Empty>
  ) : (
    <Empty description={<><div style={{ fontWeight: 600, color: "#101322" }}>No {noun} yet</div>{emptyHint ? <div>{emptyHint}</div> : null}</>}>
      <Space wrap style={{ justifyContent: "center" }}>
        <Button type="primary" icon={<PlusOutlined />} onClick={() => navigate(createPath)}>
          Add your first {noun.replace(/s$/, "").replace(/ie$/, "y")}
        </Button>
        {emptyActions}
      </Space>
    </Empty>
  );

  return (
    <>
      <Space direction="vertical" style={{ width: "100%", marginBottom: 12 }} size={10}>
        {/* One toolbar row: view · search · filter · columns … export · layout (wraps on small screens) */}
        <div className="crm-list-toolbar" style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
          <ViewBar moduleApi={moduleApi} builtIns={builtIns} viewId={st.viewId} userId={me?.userId}
            current={{ conds: st.conds, sorters, columns: liveColumns, layout: st.layout }} onSelect={selectView} />
          <Input.Search key={searchKey} allowClear placeholder={searchPlaceholder} style={{ width: isPhone ? "100%" : 230 }}
            defaultValue={st.search} onSearch={(q) => update({ search: q })} />
          <FilterButton count={st.conds.length} onClick={() => setFilterOpen(true)} />
          {!isBoard ? (
            <Select mode="multiple" allowClear maxTagCount={1} placeholder="More columns" style={{ minWidth: 150, maxWidth: 260 }}
              value={liveColumns} onChange={(columns) => update({ columns })} optionFilterProp="label"
              options={fields.filter((f) => !keys.has(f.api_name)).map((f) => ({ label: f.label, value: f.api_name }))} />
          ) : null}
          {isPhone ? null : <div style={{ flex: 1 }} />}
          <ExportButton resource={resource} plural={plural} filters={filters} sorters={sorters} fields={fields} members={members} />
          {board ? (
            <Segmented
              value={st.layout}
              onChange={(v) => update({ layout: v as "list" | "kanban" })}
              options={[
                { label: "List", value: "list", icon: <UnorderedListOutlined /> },
                { label: boardLabel, value: "kanban", icon: <AppstoreOutlined /> },
              ]}
            />
          ) : null}
        </div>
        <FilterChips conds={st.conds} fields={fields} members={members} onChange={changeConds} />
        {narrowed ? (
          <Alert
            type="info"
            showIcon
            style={{ padding: "6px 12px" }}
            message={
              <span>
                Showing <b>{st.viewId !== "all" ? viewName : st.conds.length ? `filtered ${noun}` : noun}</b>
                {st.search.trim() ? <> matching “{st.search.trim()}”</> : null}. Some {noun} may be hidden.
              </span>
            }
            action={<Button size="small" onClick={showAll}>Show all {noun}</Button>}
          />
        ) : null}
      </Space>
      <FilterPanel title={`Filter ${plural.toLowerCase()} by`} open={filterOpen} onClose={() => setFilterOpen(false)}
        fields={fields} members={members} conds={st.conds} onApply={changeConds} />

      {isBoard ? (
        board!(filters, sorters, formFields)
      ) : (
        <>
        {selected.length ? (
          <BulkBar resource={resource} plural={plural} selected={selected}
            total={(tableProps.pagination as any)?.total ?? 0} pageCount={(tableProps.dataSource as any[])?.length ?? 0}
            allMatching={allMatching} setAllMatching={setAllMatching} clear={clearSelection}
            filters={filters} sorters={sorters} fields={formFields} members={members} role={me?.role}
            onDone={() => tableQuery.refetch()} />
        ) : null}
        <Table
          {...(tableProps as any)}
          rowKey="id"
          locale={{ emptyText }}
          // Phones have no room for the action buttons: tap a row to open it.
          onRow={(r: any) => isPhone ? {
            onClick: (e: React.MouseEvent) => {
              if ((e.target as HTMLElement).closest("a, button, input, .ant-table-selection-column")) return;
              navigate(createPath.replace(/create$/, `show/${r.id}`));
            },
          } : {}}
          rowSelection={{
            selectedRowKeys: selected,
            preserveSelectedRowKeys: true,
            onChange: (keys: React.Key[]) => {
              setSelected(keys as string[]);
              setAllMatching(false);
            },
          }}
          scroll={{ x: "max-content" }}
          pagination={{
            ...(tableProps.pagination as any),
            showSizeChanger: true,
            pageSizeOptions: [10, 20, 50, 100],
            showTotal: (t: number) => `Total: ${t.toLocaleString("en-IN")} ${plural.toLowerCase()}`,
          }}
        >
          {baseColumns(formFields).map((c) => (
            <Table.Column key={c.sortField ?? c.title} title={c.title} align={c.align} responsive={c.responsive}
              {...sortProps(c.sortField)} render={(_, r: any) => c.render(r)} />
          ))}
          {(tableProps.dataSource as any[] | undefined)?.some((r) => r.tags?.length) ? (
            <Table.Column key="tags" title="Tags" render={(_, r: any) => <TagList tags={r.tags} />} />
          ) : null}
          {extraFields.map((f) => (
            <Table.Column key={fieldPath(f)} title={f.label} {...sortProps(fieldPath(f))}
              render={(_, r: any) => <FieldValue f={f} record={r} members={members} />} />
          ))}
          <Table.Column
            title=""
            dataIndex="actions"
            width={120}
            responsive={["md"]}
            render={(_, record: any) => (
              <Space>
                <ShowButton hideText size="small" recordItemId={record.id} />
                <EditButton hideText size="small" recordItemId={record.id} />
                <DeleteButton hideText size="small" recordItemId={record.id} />
              </Space>
            )}
          />
        </Table>
        </>
      )}
    </>
  );
};

// Options of a picklist field as configured in Settings, else a fallback list.
export const fieldOptions = (fields: FieldDef[], api: string, fallback: { label: string; value: string }[]) => {
  const f = fields.find((x) => x.api_name === api);
  return Array.isArray(f?.options) && f!.options.length ? f!.options : fallback;
};
