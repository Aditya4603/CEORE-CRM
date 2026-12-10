import {
  List,
  Create,
  Edit,
  Show,
  useTable,
  EditButton,
  ShowButton,
  DeleteButton,
  DateField,
  getDefaultSortOrder,
} from "@refinedev/antd";
import { useShow, useCreate, useUpdate } from "@refinedev/core";
import type { CrudFilter, CrudSort } from "@refinedev/core";
import {
  Table,
  Space,
  Form,
  Button,
  Popconfirm,
  Tag,
  Descriptions,
  Card,
  App,
  Input,
  Select,
  Segmented,
} from "antd";
import {
  ThunderboltOutlined,
  MailOutlined,
  PhoneOutlined,
  DollarOutlined,
  ShopOutlined,
  UploadOutlined,
  ApiOutlined,
  AppstoreOutlined,
  UnorderedListOutlined,
} from "@ant-design/icons";
import { useEffect, useMemo, useState } from "react";
import dayjs from "dayjs";
import { useNavigate } from "react-router";
import {
  LEAD_STATUS,
  LEAD_SOURCES,
  labelFor,
  contactName,
} from "./options";
import { NameCell, StatusPill, Money } from "../components/ui";
import { RecordHeader } from "../components/RecordHeader";
import {
  FieldDetails,
  FieldFormBody,
  FieldValue,
  useFieldForm,
  useMembers,
  useModuleFields,
  type FieldDef,
} from "../components/fieldForm";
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
} from "../components/listTools";
import { KanbanBoard } from "../components/kanban";
import { useIdentity } from "../identity";

// ---- List ----------------------------------------------------------------
// Zoho-style: views (system + saved), Filter by any field, sort by any column,
// extra columns, List or Kanban. The current state is remembered per browser.
const STATE_KEY = "crm.leads.view";
const SEARCH_FIELDS = ["first_name", "last_name", "email", "phone", "mobile", "company_name"];
const DEFAULT_SORT: CrudSort[] = [{ field: "created_at", order: "desc" }];
const BASE_COLS = new Set(["first_name", "last_name", "company_name", "status", "source", "est_value"]);

type Saved = ViewState & { viewId: string; search: string };
function loadState(): Saved {
  const base: Saved = { viewId: "all", conds: [], sorters: DEFAULT_SORT, columns: [], layout: "list", search: "" };
  try {
    const s = JSON.parse(localStorage.getItem(STATE_KEY) || "null");
    if (s) return { ...base, ...s };
    return { ...base, columns: JSON.parse(localStorage.getItem("crm.leads.columns") || "[]") };
  } catch {
    return base;
  }
}

export const LeadList = () => {
  const navigate = useNavigate();
  const me = useIdentity();
  const { fields: formFields, isLoading: fieldsLoading } = useModuleFields("leads");
  const fields = useMemo(() => [...formFields, ...timeFields()], [formFields]);
  const members = useMembers();
  const [st, setSt] = useState<Saved>(loadState);
  const [filterOpen, setFilterOpen] = useState(false);
  const update = (patch: Partial<Saved>) =>
    setSt((s) => {
      const next = { ...s, ...patch };
      localStorage.setItem(STATE_KEY, JSON.stringify(next));
      return next;
    });

  const filters: CrudFilter[] = useMemo(() => {
    const out = condsToFilters(st.conds, fields);
    const q = st.search.trim();
    if (q) out.push({ operator: "or", value: SEARCH_FIELDS.map((field) => ({ field, operator: "contains", value: q })) });
    return out;
  }, [st.conds, st.search, fields]);

  const { tableProps, setFilters, sorters, setSorters } = useTable({
    syncWithLocation: false,
    sorters: { initial: st.sorters },
    queryOptions: { enabled: !fieldsLoading },
  });
  const filtersKey = JSON.stringify(filters);
  useEffect(() => { setFilters(filters, "replace"); }, [filtersKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (JSON.stringify(sorters) !== JSON.stringify(st.sorters)) update({ sorters }); }, [sorters]); // eslint-disable-line react-hooks/exhaustive-deps

  const builtIns: BuiltInView[] = [
    { id: "all", name: "All Leads", state: { conds: [] } },
    { id: "mine", name: "My Leads", state: { conds: me ? [{ field: "owner_id", op: "in", value: [me.userId] }] : [] } },
    { id: "today", name: "Today's Leads", state: { conds: [{ field: "created_at", op: "today" }] } },
    { id: "week", name: "Created in last 7 days", state: { conds: [{ field: "created_at", op: "last_n", value: 7 }] } },
  ];
  const selectView = (viewId: string, s: Partial<ViewState>) => {
    const next = { viewId, conds: s.conds ?? [], sorters: s.sorters?.length ? s.sorters : DEFAULT_SORT,
      ...(s.columns ? { columns: s.columns } : {}), ...(s.layout ? { layout: s.layout } : {}) };
    update(next);
    setSorters(next.sorters);
  };

  const statusField = formFields.find((f) => f.api_name === "status");
  const statusOpts = Array.isArray(statusField?.options) ? statusField!.options : LEAD_STATUS;
  const extraFields = st.columns.map((a) => fields.find((f) => f.api_name === a)).filter(Boolean) as FieldDef[];
  const sortProps = (field: string) => ({ dataIndex: field, sorter: true, sortOrder: getDefaultSortOrder(field, sorters) });

  return (
    <List
      title="Leads"
      headerButtons={({ defaultButtons }) => (
        <>
          <Button icon={<ApiOutlined />} onClick={() => navigate("/leads/webhook")}>Webhook</Button>
          <Button icon={<UploadOutlined />} onClick={() => navigate("/leads/import")}>Import</Button>
          {defaultButtons}
        </>
      )}
    >
      <Space direction="vertical" style={{ width: "100%", marginBottom: 12 }} size={10}>
        <Space wrap style={{ justifyContent: "space-between", width: "100%" }}>
          <ViewBar moduleApi="leads" builtIns={builtIns} viewId={st.viewId} userId={me?.userId}
            current={{ conds: st.conds, sorters, columns: st.columns, layout: st.layout }} onSelect={selectView} />
          <Segmented
            value={st.layout}
            onChange={(v) => update({ layout: v as "list" | "kanban" })}
            options={[
              { label: "List", value: "list", icon: <UnorderedListOutlined /> },
              { label: "Kanban", value: "kanban", icon: <AppstoreOutlined /> },
            ]}
          />
        </Space>
        <Space wrap>
          <Input.Search
            allowClear
            placeholder="Search name, email, phone, company"
            style={{ width: 300 }}
            defaultValue={st.search}
            onSearch={(q) => update({ search: q })}
          />
          <FilterButton count={st.conds.length} onClick={() => setFilterOpen(true)} />
          {st.layout === "list" ? (
            <Select
              mode="multiple"
              allowClear
              maxTagCount={2}
              placeholder="More columns"
              style={{ minWidth: 240 }}
              value={st.columns}
              onChange={(columns) => update({ columns })}
              optionFilterProp="label"
              options={fields.filter((f) => !BASE_COLS.has(f.api_name)).map((f) => ({ label: f.label, value: f.api_name }))}
            />
          ) : null}
        </Space>
        <FilterChips conds={st.conds} fields={fields} members={members} onChange={(conds) => update({ conds })} />
      </Space>
      <FilterPanel title="Filter leads by" open={filterOpen} onClose={() => setFilterOpen(false)}
        fields={fields} members={members} conds={st.conds} onApply={(conds) => update({ conds })} />

      {st.layout === "kanban" ? (
        <KanbanBoard
          resource="crm_leads"
          field="status"
          groups={statusOpts}
          filters={filters}
          sorters={sorters}
          onOpen={(r) => navigate(`/leads/show/${r.id}`)}
          renderCard={(r) => (
            <>
              <div style={{ fontWeight: 600, color: "#101322" }}>{contactName(r)}</div>
              {r.company_name ? <div style={{ color: "#868e96", fontSize: 12 }}>{r.company_name}</div> : null}
              <div style={{ display: "flex", justifyContent: "space-between", marginTop: 6, fontSize: 12 }}>
                <span style={{ color: "#868e96" }}>{r.source || "—"}</span>
                <span style={{ color: "#868e96" }}>{dayjs(r.created_at).format("DD MMM YY")}</span>
              </div>
            </>
          )}
        />
      ) : (
      <Table
        {...(tableProps as any)}
        rowKey="id"
        scroll={{ x: "max-content" }}
        pagination={{
          ...(tableProps.pagination as any),
          showSizeChanger: true,
          pageSizeOptions: [10, 20, 50, 100],
          showTotal: (t: number) => `Total: ${t.toLocaleString("en-IN")} leads`,
        }}
      >
        <Table.Column
          title="Lead"
          {...sortProps("last_name")}
          render={(_, r: any) => (
            <NameCell name={contactName(r)} subtitle={r.company_name || r.title} />
          )}
        />
        <Table.Column
          title="Company"
          responsive={["md"]}
          {...sortProps("company_name")}
          render={(v) => v || "—"}
        />
        <Table.Column
          title="Status"
          {...sortProps("status")}
          render={(v: string) => <StatusPill value={v} options={statusOpts} />}
        />
        <Table.Column
          title="Source"
          responsive={["lg"]}
          {...sortProps("source")}
          render={(v: string) => labelFor(LEAD_SOURCES, v)}
        />
        <Table.Column
          title="Est. value"
          align="right"
          {...sortProps("est_value")}
          render={(v, r: any) => <Money value={v} currency={r.currency} />}
        />
        {extraFields.map((f) => (
          <Table.Column
            key={f.api_name}
            title={f.label}
            {...sortProps(fieldPath(f))}
            render={(_, r: any) => <FieldValue f={f} record={r} members={members} />}
          />
        ))}
        <Table.Column
          title=""
          dataIndex="actions"
          width={120}
          render={(_, record: any) => (
            <Space>
              <ShowButton hideText size="small" recordItemId={record.id} />
              <EditButton hideText size="small" recordItemId={record.id} />
              <DeleteButton hideText size="small" recordItemId={record.id} />
            </Space>
          )}
        />
      </Table>
      )}
    </List>
  );
};

// ---- Create / Edit: fields come from Settings (crm_fields) ----------------
export const LeadCreate = () => {
  const { formProps, saveButtonProps, module, fields, isLoading } = useFieldForm("leads");
  return (
    <Create title="New lead" saveButtonProps={saveButtonProps}>
      <Form {...formProps} layout="vertical" className="crm-form">
        <FieldFormBody module={module} fields={fields} isLoading={isLoading} isCreate />
      </Form>
    </Create>
  );
};

export const LeadEdit = () => {
  const { formProps, saveButtonProps, module, fields, isLoading } = useFieldForm("leads");
  return (
    <Edit saveButtonProps={saveButtonProps}>
      <Form {...formProps} layout="vertical" className="crm-form">
        <FieldFormBody module={module} fields={fields} isLoading={isLoading} />
      </Form>
    </Edit>
  );
};

// ---- Convert: lead -> company + contact + deal ---------------------------
const ConvertButton = ({ lead }: { lead: any }) => {
  const { mutateAsync: createAsync } = useCreate();
  const { mutateAsync: updateAsync } = useUpdate();
  const navigate = useNavigate();
  const { message } = App.useApp();
  const [loading, setLoading] = useState(false);

  if (lead?.status === "converted") {
    return (
      <Space>
        <Tag color="green">Converted</Tag>
        {lead.converted_deal_id ? (
          <Button onClick={() => navigate(`/deals/show/${lead.converted_deal_id}`)}>
            View deal
          </Button>
        ) : null}
      </Space>
    );
  }

  const quiet = { successNotification: false, errorNotification: false } as const;

  const run = async () => {
    setLoading(true);
    try {
      const company = lead.company_name || contactName(lead);
      const org: any = await createAsync({
        resource: "crm_organizations",
        values: { name: company },
        ...quiet,
      });
      const orgId = org.data.id;

      const contact: any = await createAsync({
        resource: "crm_contacts",
        values: {
          first_name: lead.first_name,
          last_name: lead.last_name,
          email: lead.email,
          phone: lead.phone,
          title: lead.title,
          organization_id: orgId,
          status: "prospect",
          source: lead.source,
        },
        ...quiet,
      });
      const contactId = contact.data.id;

      const deal: any = await createAsync({
        resource: "crm_deals",
        values: {
          name: `${company} — opportunity`,
          organization_id: orgId,
          primary_contact_id: contactId,
          value: lead.est_value ?? 0,
          currency: lead.currency || "INR",
          stage: "qualified",
          status: "open",
          source: lead.source,
        },
        ...quiet,
      });
      const dealId = deal.data.id;

      await updateAsync({
        resource: "crm_leads",
        id: lead.id,
        values: {
          status: "converted",
          converted_at: new Date().toISOString(),
          converted_organization_id: orgId,
          converted_contact_id: contactId,
          converted_deal_id: dealId,
        },
        ...quiet,
      });

      message.success("Lead converted — company, contact and deal created");
      navigate(`/deals/show/${dealId}`);
    } catch (e: any) {
      message.error(e?.message || "Could not convert lead");
    } finally {
      setLoading(false);
    }
  };

  return (
    <Popconfirm
      title="Convert this lead?"
      description="Creates a Company, Contact and Deal, then marks the lead converted."
      okText="Convert"
      onConfirm={run}
    >
      <Button type="primary" icon={<ThunderboltOutlined />} loading={loading}>
        Convert to deal
      </Button>
    </Popconfirm>
  );
};

export const LeadShow = () => {
  const { query } = useShow();
  const record: any = query?.data?.data;
  return (
    <Show isLoading={query?.isLoading} title={contactName(record)}>
      <RecordHeader
        name={contactName(record)}
        subtitle={[record?.title, record?.company_name].filter(Boolean).join(" · ")}
        actions={
          <Space>
            <StatusPill value={record?.status} options={LEAD_STATUS} />
            {record ? <ConvertButton lead={record} /> : null}
          </Space>
        }
        meta={[
          { icon: <ShopOutlined />, value: record?.company_name },
          { icon: <MailOutlined />, value: record?.email },
          { icon: <PhoneOutlined />, value: record?.phone },
          {
            icon: <DollarOutlined />,
            value:
              record?.est_value != null ? (
                <Money value={record.est_value} currency={record.currency} />
              ) : null,
          },
        ]}
      />
      <Card styles={{ body: { paddingTop: 8 } }}>
        <FieldDetails moduleApi="leads" record={record} />
        <Descriptions column={1} size="small">
          <Descriptions.Item label="Created">
            {record?.created_at ? <DateField value={record.created_at} /> : "—"}
          </Descriptions.Item>
        </Descriptions>
      </Card>
    </Show>
  );
};
