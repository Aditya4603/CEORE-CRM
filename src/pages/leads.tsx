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
} from "@refinedev/antd";
import { useShow, useCreate, useUpdate } from "@refinedev/core";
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
} from "antd";
import {
  ThunderboltOutlined,
  MailOutlined,
  PhoneOutlined,
  DollarOutlined,
  ShopOutlined,
  UploadOutlined,
  ApiOutlined,
} from "@ant-design/icons";
import { useState } from "react";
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
} from "../components/fieldForm";

// ---- List ----------------------------------------------------------------
const COLS_KEY = "crm.leads.columns";
const SEARCH_FIELDS = ["first_name", "last_name", "email", "phone", "mobile", "company_name"];

export const LeadList = () => {
  const navigate = useNavigate();
  const { tableProps, setFilters } = useTable({
    sorters: { initial: [{ field: "created_at", order: "desc" }] },
  });
  const { fields } = useModuleFields("leads");
  const members = useMembers();
  // Extra columns the user picked (Zoho-style column chooser), kept per browser.
  const [extra, setExtra] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem(COLS_KEY) || "[]"); } catch { return []; }
  });
  const pickExtra = (v: string[]) => { setExtra(v); localStorage.setItem(COLS_KEY, JSON.stringify(v)); };
  const shown = new Set(["first_name", "last_name", "company_name", "status", "source", "est_value"]);
  const extraFields = extra.map((a) => fields.find((f) => f.api_name === a)).filter(Boolean) as any[];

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
      <Space wrap style={{ marginBottom: 12 }}>
        <Input.Search
          allowClear
          placeholder="Search name, email, phone, company"
          style={{ width: 320 }}
          onSearch={(q) =>
            setFilters(
              q.trim()
                ? [{ operator: "or", value: SEARCH_FIELDS.map((field) => ({ field, operator: "contains", value: q.trim() })) }]
                : [],
              "replace",
            )
          }
        />
        <Select
          mode="multiple"
          allowClear
          maxTagCount={2}
          placeholder="More columns"
          style={{ minWidth: 260 }}
          value={extra}
          onChange={pickExtra}
          optionFilterProp="label"
          options={fields.filter((f) => !shown.has(f.api_name)).map((f) => ({ label: f.label, value: f.api_name }))}
        />
      </Space>
      <Table {...(tableProps as any)} rowKey="id" scroll={{ x: "max-content" }}>
        <Table.Column
          title="Lead"
          render={(_, r: any) => (
            <NameCell name={contactName(r)} subtitle={r.company_name || r.title} />
          )}
        />
        <Table.Column
          dataIndex="company_name"
          title="Company"
          responsive={["md"]}
          render={(v) => v || "—"}
        />
        <Table.Column
          dataIndex="status"
          title="Status"
          render={(v: string) => <StatusPill value={v} options={LEAD_STATUS} />}
        />
        <Table.Column
          dataIndex="source"
          title="Source"
          responsive={["lg"]}
          render={(v: string) => labelFor(LEAD_SOURCES, v)}
        />
        <Table.Column
          dataIndex="est_value"
          title="Est. value"
          align="right"
          sorter
          render={(v, r: any) => <Money value={v} currency={r.currency} />}
        />
        {extraFields.map((f) => (
          <Table.Column
            key={f.api_name}
            title={f.label}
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
