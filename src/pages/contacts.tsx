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
  EmailField,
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
  Tag,
  Descriptions,
} from "antd";
import {
  CONTACT_STATUS,
  LEAD_SOURCES,
  contactName,
  labelFor,
  stageColor,
} from "./options";

const useOrgSelect = (defaultValue?: string) =>
  useSelect({
    resource: "crm_organizations",
    optionLabel: "name",
    optionValue: "id",
    defaultValue,
  });

export const ContactList = () => {
  const { tableProps } = useTable({
    sorters: { initial: [{ field: "created_at", order: "desc" }] },
  });
  return (
    <List title="Contacts">
      <Table {...tableProps} rowKey="id">
        <Table.Column
          title="Name"
          render={(_, r: any) => <strong>{contactName(r)}</strong>}
        />
        <Table.Column dataIndex="title" title="Title" render={(v) => v || "—"} />
        <Table.Column
          dataIndex="email"
          title="Email"
          render={(v: string) => (v ? <EmailField value={v} /> : "—")}
        />
        <Table.Column dataIndex="phone" title="Phone" render={(v) => v || "—"} />
        <Table.Column
          dataIndex="status"
          title="Status"
          render={(v: string) => (
            <Tag color={stageColor(v)}>{labelFor(CONTACT_STATUS, v)}</Tag>
          )}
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

const ContactFields = ({ orgSelectProps }: { orgSelectProps: any }) => (
  <>
    <Row gutter={16}>
      <Col xs={24} md={12}>
        <Form.Item label="First name" name="first_name">
          <Input />
        </Form.Item>
      </Col>
      <Col xs={24} md={12}>
        <Form.Item label="Last name" name="last_name">
          <Input />
        </Form.Item>
      </Col>
      <Col xs={24} md={12}>
        <Form.Item label="Job title" name="title">
          <Input placeholder="e.g. Purchase Manager" />
        </Form.Item>
      </Col>
      <Col xs={24} md={12}>
        <Form.Item label="Company" name="organization_id">
          <Select
            {...orgSelectProps}
            allowClear
            showSearch
            placeholder="Link to a company"
          />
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
      <Col xs={24} md={12}>
        <Form.Item label="Mobile" name="mobile">
          <Input />
        </Form.Item>
      </Col>
      <Col xs={24} md={12}>
        <Form.Item label="Status" name="status" initialValue="lead">
          <Select options={CONTACT_STATUS} />
        </Form.Item>
      </Col>
      <Col xs={24} md={12}>
        <Form.Item label="Lead source" name="source">
          <Select options={LEAD_SOURCES} allowClear placeholder="How did we meet?" />
        </Form.Item>
      </Col>
    </Row>
  </>
);

export const ContactCreate = () => {
  const { formProps, saveButtonProps } = useForm();
  const { selectProps } = useOrgSelect();
  return (
    <Create title="New contact" saveButtonProps={saveButtonProps}>
      <Form {...formProps} layout="vertical" className="crm-form">
        <ContactFields orgSelectProps={selectProps} />
      </Form>
    </Create>
  );
};

export const ContactEdit = () => {
  const { formProps, saveButtonProps, query } = useForm();
  const { selectProps } = useOrgSelect(query?.data?.data?.organization_id as string);
  return (
    <Edit saveButtonProps={saveButtonProps}>
      <Form {...formProps} layout="vertical" className="crm-form">
        <ContactFields orgSelectProps={selectProps} />
      </Form>
    </Edit>
  );
};

export const ContactShow = () => {
  const { query } = useShow();
  const record: any = query?.data?.data;
  const { data: orgData } = useOne({
    resource: "crm_organizations",
    id: record?.organization_id,
    queryOptions: { enabled: !!record?.organization_id },
  });
  return (
    <Show isLoading={query?.isLoading} title={contactName(record)}>
      <Descriptions column={1} bordered size="small">
        <Descriptions.Item label="Name">
          <TextField value={contactName(record)} />
        </Descriptions.Item>
        <Descriptions.Item label="Title">{record?.title || "—"}</Descriptions.Item>
        <Descriptions.Item label="Company">
          {(orgData?.data as any)?.name || "—"}
        </Descriptions.Item>
        <Descriptions.Item label="Email">
          {record?.email ? <EmailField value={record.email} /> : "—"}
        </Descriptions.Item>
        <Descriptions.Item label="Phone">{record?.phone || "—"}</Descriptions.Item>
        <Descriptions.Item label="Mobile">{record?.mobile || "—"}</Descriptions.Item>
        <Descriptions.Item label="Status">
          <Tag color={stageColor(record?.status)}>
            {labelFor(CONTACT_STATUS, record?.status)}
          </Tag>
        </Descriptions.Item>
        <Descriptions.Item label="Source">
          {labelFor(LEAD_SOURCES, record?.source)}
        </Descriptions.Item>
        <Descriptions.Item label="Created">
          {record?.created_at ? <DateField value={record.created_at} /> : "—"}
        </Descriptions.Item>
      </Descriptions>
    </Show>
  );
};
