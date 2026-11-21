import {
  List,
  Create,
  Edit,
  Show,
  useTable,
  useForm,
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
  Input,
  Row,
  Col,
  Select,
  InputNumber,
  Button,
  Popconfirm,
  Tag,
  Descriptions,
  Card,
  App,
} from "antd";
import {
  ThunderboltOutlined,
  MailOutlined,
  PhoneOutlined,
  DollarOutlined,
  ShopOutlined,
} from "@ant-design/icons";
import { useState } from "react";
import { useNavigate } from "react-router";
import {
  LEAD_STATUS,
  LEAD_SOURCES,
  CURRENCIES,
  labelFor,
  contactName,
} from "./options";
import { NameCell, StatusPill, Money } from "../components/ui";
import { RecordHeader } from "../components/RecordHeader";

// ---- List ----------------------------------------------------------------
export const LeadList = () => {
  const { tableProps } = useTable({
    sorters: { initial: [{ field: "created_at", order: "desc" }] },
  });
  return (
    <List title="Leads">
      <Table {...(tableProps as any)} rowKey="id">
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

// ---- Shared form fields --------------------------------------------------
const LeadFields = () => (
  <Row gutter={16}>
    <Col xs={24} md={12}>
      <Form.Item
        label="First name"
        name="first_name"
        rules={[{ required: true, message: "First name is required" }]}
      >
        <Input placeholder="e.g. Ravi" />
      </Form.Item>
    </Col>
    <Col xs={24} md={12}>
      <Form.Item label="Last name" name="last_name">
        <Input placeholder="e.g. Kumar" />
      </Form.Item>
    </Col>
    <Col xs={24} md={12}>
      <Form.Item label="Company (prospect)" name="company_name">
        <Input placeholder="Their company — no record needed yet" />
      </Form.Item>
    </Col>
    <Col xs={24} md={12}>
      <Form.Item label="Job title" name="title">
        <Input placeholder="e.g. Purchase Manager" />
      </Form.Item>
    </Col>
    <Col xs={24} md={12}>
      <Form.Item label="Email" name="email">
        <Input type="email" />
      </Form.Item>
    </Col>
    <Col xs={24} md={12}>
      <Form.Item label="Phone" name="phone">
        <Input />
      </Form.Item>
    </Col>
    <Col xs={24} md={8}>
      <Form.Item label="Status" name="status" initialValue="new">
        <Select options={LEAD_STATUS} />
      </Form.Item>
    </Col>
    <Col xs={24} md={8}>
      <Form.Item label="Source" name="source">
        <Select options={LEAD_SOURCES} allowClear placeholder="How did we meet?" />
      </Form.Item>
    </Col>
    <Col xs={12} md={5}>
      <Form.Item label="Est. value" name="est_value" initialValue={0}>
        <InputNumber
          style={{ width: "100%" }}
          min={0}
          formatter={(v) => `${v}`.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}
          parser={(v) => (v ? Number(v.replace(/,/g, "")) : 0) as any}
        />
      </Form.Item>
    </Col>
    <Col xs={12} md={3}>
      <Form.Item label="Currency" name="currency" initialValue="INR">
        <Select options={CURRENCIES} />
      </Form.Item>
    </Col>
    <Col xs={24}>
      <Form.Item label="Notes" name="notes">
        <Input.TextArea rows={3} placeholder="Context, requirements, next step…" />
      </Form.Item>
    </Col>
  </Row>
);

export const LeadCreate = () => {
  const { formProps, saveButtonProps } = useForm();
  return (
    <Create title="New lead" saveButtonProps={saveButtonProps}>
      <Form {...formProps} layout="vertical" className="crm-form">
        <LeadFields />
      </Form>
    </Create>
  );
};

export const LeadEdit = () => {
  const { formProps, saveButtonProps } = useForm();
  return (
    <Edit saveButtonProps={saveButtonProps}>
      <Form {...formProps} layout="vertical" className="crm-form">
        <LeadFields />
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
        <Descriptions column={1} size="small">
          <Descriptions.Item label="Source">
            {labelFor(LEAD_SOURCES, record?.source)}
          </Descriptions.Item>
          <Descriptions.Item label="Notes">{record?.notes || "—"}</Descriptions.Item>
          <Descriptions.Item label="Created">
            {record?.created_at ? <DateField value={record.created_at} /> : "—"}
          </Descriptions.Item>
        </Descriptions>
      </Card>
    </Show>
  );
};
