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
  TextField,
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
  Tag,
  Descriptions,
} from "antd";
import dayjs from "dayjs";
import {
  DEAL_STAGES,
  DEAL_STATUS,
  CURRENCIES,
  LEAD_SOURCES,
  formatMoney,
  labelFor,
  stageColor,
  contactName,
} from "./options";

const useOrgSelect = (defaultValue?: string) =>
  useSelect({
    resource: "crm_organizations",
    optionLabel: "name",
    optionValue: "id",
    defaultValue,
  });

const useContactSelect = (defaultValue?: string) =>
  useSelect({
    resource: "crm_contacts",
    optionLabel: (c: any) => contactName(c),
    optionValue: "id",
    defaultValue,
  });

const dateProps = {
  getValueProps: (value: any) => ({ value: value ? dayjs(value) : undefined }),
  normalize: (value: any) => (value ? dayjs(value).format("YYYY-MM-DD") : null),
};

export const DealList = () => {
  const { tableProps } = useTable({
    sorters: { initial: [{ field: "created_at", order: "desc" }] },
  });
  return (
    <List title="Deals">
      <Table {...tableProps} rowKey="id">
        <Table.Column dataIndex="name" title="Deal" sorter />
        <Table.Column
          dataIndex="stage"
          title="Stage"
          render={(v: string) => <Tag color={stageColor(v)}>{labelFor(DEAL_STAGES, v)}</Tag>}
        />
        <Table.Column
          dataIndex="value"
          title="Value"
          align="right"
          sorter
          render={(v, r: any) => formatMoney(v, r.currency)}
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
          render={(v: string) => <Tag color={stageColor(v)}>{labelFor(DEAL_STATUS, v)}</Tag>}
        />
        <Table.Column
          title="Actions"
          dataIndex="actions"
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

export const DealCreate = () => {
  const { formProps, saveButtonProps } = useForm();
  const { selectProps: orgSelectProps } = useOrgSelect();
  const { selectProps: contactSelectProps } = useContactSelect();
  return (
    <Create title="New deal" saveButtonProps={saveButtonProps}>
      <Form {...formProps} layout="vertical" className="crm-form">
        <DealFields orgSelectProps={orgSelectProps} contactSelectProps={contactSelectProps} />
      </Form>
    </Create>
  );
};

export const DealEdit = () => {
  const { formProps, saveButtonProps, query } = useForm();
  const record: any = query?.data?.data;
  const { selectProps: orgSelectProps } = useOrgSelect(record?.organization_id);
  const { selectProps: contactSelectProps } = useContactSelect(record?.primary_contact_id);
  return (
    <Edit saveButtonProps={saveButtonProps}>
      <Form {...formProps} layout="vertical" className="crm-form">
        <DealFields orgSelectProps={orgSelectProps} contactSelectProps={contactSelectProps} />
      </Form>
    </Edit>
  );
};

export const DealShow = () => {
  const { query } = useShow();
  const record: any = query?.data?.data;
  const { data: orgData } = useOne({
    resource: "crm_organizations",
    id: record?.organization_id,
    queryOptions: { enabled: !!record?.organization_id },
  });
  return (
    <Show isLoading={query?.isLoading} title={record?.name}>
      <Descriptions column={1} bordered size="small">
        <Descriptions.Item label="Deal">
          <TextField value={record?.name} />
        </Descriptions.Item>
        <Descriptions.Item label="Stage">
          <Tag color={stageColor(record?.stage)}>{labelFor(DEAL_STAGES, record?.stage)}</Tag>
        </Descriptions.Item>
        <Descriptions.Item label="Company">
          {(orgData?.data as any)?.name || "—"}
        </Descriptions.Item>
        <Descriptions.Item label="Value">
          {formatMoney(record?.value, record?.currency)}
        </Descriptions.Item>
        <Descriptions.Item label="Probability">
          {record?.probability != null ? `${record.probability}%` : "—"}
        </Descriptions.Item>
        <Descriptions.Item label="Expected close">
          {record?.expected_close_date ? (
            <DateField value={record.expected_close_date} format="DD MMM YYYY" />
          ) : (
            "—"
          )}
        </Descriptions.Item>
        <Descriptions.Item label="Status">
          <Tag color={stageColor(record?.status)}>{labelFor(DEAL_STATUS, record?.status)}</Tag>
        </Descriptions.Item>
        <Descriptions.Item label="Source">
          {labelFor(LEAD_SOURCES, record?.source)}
        </Descriptions.Item>
      </Descriptions>
    </Show>
  );
};
