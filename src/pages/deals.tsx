import {
  List,
  Create,
  Edit,
  Show,
  useTable,
  useForm,
  useSelect,
  EditButton,
  ShowButton,
  DeleteButton,
  DateField,
} from "@refinedev/antd";
import { useShow, useOne } from "@refinedev/core";
import {
  Table,
  Space,
  Form,
  Input,
  Row,
  Col,
  Select,
  InputNumber,
  DatePicker,
  Descriptions,
  Segmented,
  Tabs,
  Card,
} from "antd";
import {
  AppstoreOutlined,
  UnorderedListOutlined,
  DollarOutlined,
  PercentageOutlined,
  CalendarOutlined,
} from "@ant-design/icons";
import { useEffect, useState } from "react";
import dayjs from "dayjs";
import {
  DEAL_STAGES,
  DEAL_STATUS,
  CURRENCIES,
  LEAD_SOURCES,
  formatMoney,
  labelFor,
  contactName,
} from "./options";
import { DealBoard } from "./deals-board";
import { NameCell, StatusPill, Money } from "../components/ui";
import { RecordHeader } from "../components/RecordHeader";
import { RelatedActivities } from "../components/related";

const useOrgSelect = (defaultValue?: string) =>
  useSelect<{ id: string; name: string }>({
    resource: "crm_organizations",
    optionLabel: "name",
    optionValue: "id",
    defaultValue,
  });

const useContactSelect = (defaultValue?: string, organizationId?: string) =>
  useSelect<{ id: string; first_name: string; last_name: string }>({
    resource: "crm_contacts",
    optionLabel: (c) => contactName(c),
    optionValue: "id",
    defaultValue,
    // When a company is chosen on the deal, only show that company's contacts.
    filters: organizationId
      ? [{ field: "organization_id", operator: "eq", value: organizationId }]
      : [],
  });

const dateProps = {
  getValueProps: (value: any) => ({ value: value ? dayjs(value) : undefined }),
  normalize: (value: any) => (value ? dayjs(value).format("YYYY-MM-DD") : null),
};

const DealTable = () => {
  const { tableProps } = useTable({
    sorters: { initial: [{ field: "created_at", order: "desc" }] },
  });
  return (
    <Table {...(tableProps as any)} rowKey="id">
      <Table.Column
        dataIndex="name"
        title="Deal"
        sorter
        render={(v: string) => <NameCell name={v} square />}
      />
      <Table.Column
        dataIndex="stage"
        title="Stage"
        render={(v: string) => <StatusPill value={v} options={DEAL_STAGES} />}
      />
      <Table.Column
        dataIndex="value"
        title="Value"
        align="right"
        sorter
        render={(v, r: any) => <Money value={v} currency={r.currency} />}
      />
      <Table.Column
        dataIndex="probability"
        title="Prob."
        align="right"
        render={(v) => (v != null ? `${v}%` : "—")}
      />
      <Table.Column
        dataIndex="expected_close_date"
        title="Expected close"
        render={(v: string) => (v ? <DateField value={v} format="DD MMM YYYY" /> : "—")}
      />
      <Table.Column
        dataIndex="status"
        title="Status"
        render={(v: string) => <StatusPill value={v} options={DEAL_STATUS} />}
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
  );
};

export const DealList = () => {
  const [view, setView] = useState<"board" | "list">("board");
  return (
    <List
      title="Deals"
      headerButtons={({ defaultButtons }) => (
        <>
          <Segmented
            value={view}
            onChange={(v) => setView(v as "board" | "list")}
            options={[
              { label: "Board", value: "board", icon: <AppstoreOutlined /> },
              { label: "List", value: "list", icon: <UnorderedListOutlined /> },
            ]}
          />
          {defaultButtons}
        </>
      )}
    >
      {view === "board" ? <DealBoard /> : <DealTable />}
    </List>
  );
};

const DealFields = ({
  orgSelectProps,
  contactSelectProps,
}: {
  orgSelectProps: any;
  contactSelectProps: any;
}) => (
  <Row gutter={16}>
    <Col xs={24} md={16}>
      <Form.Item
        label="Deal name"
        name="name"
        rules={[{ required: true, message: "Deal name is required" }]}
      >
        <Input placeholder="e.g. Align Industry — Annual supply" />
      </Form.Item>
    </Col>
    <Col xs={24} md={8}>
      <Form.Item label="Stage" name="stage" initialValue="lead">
        <Select options={DEAL_STAGES} />
      </Form.Item>
    </Col>
    <Col xs={24} md={12}>
      <Form.Item label="Company" name="organization_id">
        <Select {...orgSelectProps} allowClear showSearch placeholder="Company" />
      </Form.Item>
    </Col>
    <Col xs={24} md={12}>
      <Form.Item label="Primary contact" name="primary_contact_id">
        <Select {...contactSelectProps} allowClear showSearch placeholder="Contact" />
      </Form.Item>
    </Col>
    <Col xs={24} md={8}>
      <Form.Item label="Value" name="value" initialValue={0}>
        <InputNumber
          style={{ width: "100%" }}
          min={0}
          formatter={(v) => `${v}`.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}
          parser={(v) => (v ? Number(v.replace(/,/g, "")) : 0) as any}
        />
      </Form.Item>
    </Col>
    <Col xs={24} md={8}>
      <Form.Item label="Currency" name="currency" initialValue="INR">
        <Select options={CURRENCIES} />
      </Form.Item>
    </Col>
    <Col xs={24} md={8}>
      <Form.Item label="Probability (%)" name="probability" initialValue={0}>
        <InputNumber style={{ width: "100%" }} min={0} max={100} />
      </Form.Item>
    </Col>
    <Col xs={24} md={8}>
      <Form.Item label="Expected close date" name="expected_close_date" {...dateProps}>
        <DatePicker style={{ width: "100%" }} />
      </Form.Item>
    </Col>
    <Col xs={24} md={8}>
      <Form.Item label="Status" name="status" initialValue="open">
        <Select options={DEAL_STATUS} />
      </Form.Item>
    </Col>
    <Col xs={24} md={8}>
      <Form.Item label="Source" name="source">
        <Select options={LEAD_SOURCES} allowClear />
      </Form.Item>
    </Col>
  </Row>
);

// Form body that keeps Company and Primary contact interconnected: when a
// company is selected, the contact list filters to that company and the first
// contact is auto-filled. Lives inside <Form> so it can watch the field.
const DealFormBody = ({ record }: { record?: any }) => {
  const form = Form.useFormInstance();
  const watchedOrg = Form.useWatch("organization_id", form);
  const orgId = (watchedOrg ?? record?.organization_id) as string | undefined;

  const { selectProps: orgSelectProps } = useOrgSelect(record?.organization_id);
  const { selectProps: contactSelectProps } = useContactSelect(
    record?.primary_contact_id,
    orgId,
  );

  // Auto-fill primary contact from the chosen company. Keeps a valid existing
  // choice; only picks the first contact when the current one isn't in the
  // company (so switching companies re-points the contact).
  useEffect(() => {
    if (!orgId) return;
    const opts = (contactSelectProps.options ?? []) as { value: any }[];
    if (opts.length === 0) return;
    const current = form.getFieldValue("primary_contact_id");
    const stillValid = opts.some((o) => String(o.value) === String(current));
    if (!stillValid) form.setFieldValue("primary_contact_id", opts[0]?.value);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orgId, contactSelectProps.options]);

  return (
    <DealFields orgSelectProps={orgSelectProps} contactSelectProps={contactSelectProps} />
  );
};

export const DealCreate = () => {
  const { formProps, saveButtonProps } = useForm();
  return (
    <Create title="New deal" saveButtonProps={saveButtonProps}>
      <Form {...formProps} layout="vertical" className="crm-form">
        <DealFormBody />
      </Form>
    </Create>
  );
};

export const DealEdit = () => {
  const { formProps, saveButtonProps, query } = useForm();
  const record: any = query?.data?.data;
  return (
    <Edit saveButtonProps={saveButtonProps}>
      <Form {...formProps} layout="vertical" className="crm-form">
        <DealFormBody record={record} />
      </Form>
    </Edit>
  );
};

export const DealShow = () => {
  const { query } = useShow();
  const record: any = query?.data?.data;
  const { result: orgRecord } = useOne({
    resource: "crm_organizations",
    id: record?.organization_id,
    queryOptions: { enabled: !!record?.organization_id },
  });
  const id = record?.id as string | undefined;
  const companyName = (orgRecord as any)?.name;
  return (
    <Show isLoading={query?.isLoading} title={record?.name}>
      <RecordHeader
        name={record?.name}
        square
        subtitle={[companyName, labelFor(DEAL_STAGES, record?.stage)]
          .filter(Boolean)
          .join(" · ")}
        actions={
          <Space>
            <StatusPill value={record?.stage} options={DEAL_STAGES} />
            <StatusPill value={record?.status} options={DEAL_STATUS} />
          </Space>
        }
        meta={[
          {
            icon: <DollarOutlined />,
            value: (
              <strong>{formatMoney(record?.value, record?.currency)}</strong>
            ),
          },
          {
            icon: <PercentageOutlined />,
            value: record?.probability != null ? `${record.probability}% likely` : null,
          },
          {
            icon: <CalendarOutlined />,
            value: record?.expected_close_date ? (
              <DateField value={record.expected_close_date} format="DD MMM YYYY" />
            ) : null,
          },
        ]}
      />
      <Card styles={{ body: { paddingTop: 8 } }}>
        <Tabs
          items={[
            {
              key: "activities",
              label: "Activities",
              children: <RelatedActivities field="deal_id" value={id} />,
            },
            {
              key: "details",
              label: "Details",
              children: (
                <Descriptions column={1} size="small">
                  <Descriptions.Item label="Company">{companyName || "—"}</Descriptions.Item>
                  <Descriptions.Item label="Source">
                    {labelFor(LEAD_SOURCES, record?.source)}
                  </Descriptions.Item>
                  <Descriptions.Item label="Created">
                    {record?.created_at ? <DateField value={record.created_at} /> : "—"}
                  </Descriptions.Item>
                </Descriptions>
              ),
            },
          ]}
        />
      </Card>
    </Show>
  );
};
