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
import { useShow } from "@refinedev/core";
import {
  Table,
  Space,
  Form,
  Input,
  Row,
  Col,
  Select,
  DatePicker,
  Switch,
  Tag,
  Descriptions,
  Empty,
  Button,
} from "antd";
import { PlusOutlined } from "@ant-design/icons";
import { Link } from "react-router";
import dayjs from "dayjs";
import {
  ACTIVITY_TYPES,
  labelFor,
  contactName,
} from "./options";

const dateTimeProps = {
  getValueProps: (value: any) => ({ value: value ? dayjs(value) : undefined }),
  normalize: (value: any) => (value ? dayjs(value).toISOString() : null),
};

const useOrgSelect = (defaultValue?: string) =>
  useSelect<{ id: string; name: string }>({ resource: "crm_organizations", optionLabel: "name", optionValue: "id", defaultValue });
const useContactSelect = (defaultValue?: string) =>
  useSelect<{ id: string; first_name: string; last_name: string }>({ resource: "crm_contacts", optionLabel: (c) => contactName(c), optionValue: "id", defaultValue });
const useDealSelect = (defaultValue?: string) =>
  useSelect<{ id: string; name: string }>({ resource: "crm_deals", optionLabel: "name", optionValue: "id", defaultValue });

export const ActivityList = () => {
  const { tableProps } = useTable({
    sorters: { initial: [{ field: "due_date", order: "asc" }] },
  });
  return (
    <List title="Activities">
      <Table
        {...(tableProps as any)}
        rowKey="id"
        locale={{
          emptyText: (
            <Empty description="No activities yet. Log calls, meetings and follow-ups here.">
              <Link to="/activities/create"><Button type="primary" icon={<PlusOutlined />}>Add an activity</Button></Link>
            </Empty>
          ),
        }}
      >
        <Table.Column
          dataIndex="type"
          title="Type"
          render={(v: string) => <Tag>{labelFor(ACTIVITY_TYPES, v)}</Tag>}
        />
        <Table.Column dataIndex="subject" title="Subject" render={(v) => v || "—"} />
        <Table.Column
          dataIndex="due_date"
          title="Due"
          render={(v: string) => (v ? <DateField value={v} format="DD MMM YYYY HH:mm" /> : "—")}
        />
        <Table.Column
          dataIndex="done"
          title="Done"
          render={(v: boolean) =>
            v ? <Tag color="green">Done</Tag> : <Tag color="default">Open</Tag>
          }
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

const ActivityFields = ({
  orgSelectProps,
  contactSelectProps,
  dealSelectProps,
}: {
  orgSelectProps: any;
  contactSelectProps: any;
  dealSelectProps: any;
}) => (
  <Row gutter={16}>
    <Col xs={24} md={8}>
      <Form.Item label="Type" name="type" initialValue="task">
        <Select options={ACTIVITY_TYPES} />
      </Form.Item>
    </Col>
    <Col xs={24} md={16}>
      <Form.Item label="Subject" name="subject">
        <Input placeholder="e.g. Follow-up call about quote" />
      </Form.Item>
    </Col>
    <Col xs={24}>
      <Form.Item label="Notes" name="description">
        <Input.TextArea rows={3} />
      </Form.Item>
    </Col>
    <Col xs={24} md={8}>
      <Form.Item label="Company" name="organization_id">
        <Select {...orgSelectProps} allowClear showSearch placeholder="Company" />
      </Form.Item>
    </Col>
    <Col xs={24} md={8}>
      <Form.Item label="Contact" name="contact_id">
        <Select {...contactSelectProps} allowClear showSearch placeholder="Contact" />
      </Form.Item>
    </Col>
    <Col xs={24} md={8}>
      <Form.Item label="Deal" name="deal_id">
        <Select {...dealSelectProps} allowClear showSearch placeholder="Deal" />
      </Form.Item>
    </Col>
    <Col xs={24} md={12}>
      <Form.Item label="Due date" name="due_date" {...dateTimeProps}>
        <DatePicker showTime style={{ width: "100%" }} />
      </Form.Item>
    </Col>
    <Col xs={24} md={12}>
      <Form.Item label="Done" name="done" valuePropName="checked" initialValue={false}>
        <Switch />
      </Form.Item>
    </Col>
  </Row>
);

export const ActivityCreate = () => {
  const { formProps, saveButtonProps } = useForm();
  const { selectProps: orgSelectProps } = useOrgSelect();
  const { selectProps: contactSelectProps } = useContactSelect();
  const { selectProps: dealSelectProps } = useDealSelect();
  return (
    <Create title="New activity" saveButtonProps={saveButtonProps}>
      <Form {...formProps} layout="vertical" className="crm-form">
        <ActivityFields
          orgSelectProps={orgSelectProps}
          contactSelectProps={contactSelectProps}
          dealSelectProps={dealSelectProps}
        />
      </Form>
    </Create>
  );
};

export const ActivityEdit = () => {
  const { formProps, saveButtonProps, query } = useForm();
  const record: any = query?.data?.data;
  const { selectProps: orgSelectProps } = useOrgSelect(record?.organization_id);
  const { selectProps: contactSelectProps } = useContactSelect(record?.contact_id);
  const { selectProps: dealSelectProps } = useDealSelect(record?.deal_id);
  return (
    <Edit saveButtonProps={saveButtonProps}>
      <Form {...formProps} layout="vertical" className="crm-form">
        <ActivityFields
          orgSelectProps={orgSelectProps}
          contactSelectProps={contactSelectProps}
          dealSelectProps={dealSelectProps}
        />
      </Form>
    </Edit>
  );
};

export const ActivityShow = () => {
  const { query } = useShow();
  const record: any = query?.data?.data;
  return (
    <Show isLoading={query?.isLoading} title={record?.subject || labelFor(ACTIVITY_TYPES, record?.type)}>
      <Descriptions column={1} bordered size="small">
        <Descriptions.Item label="Type">
          <Tag>{labelFor(ACTIVITY_TYPES, record?.type)}</Tag>
        </Descriptions.Item>
        <Descriptions.Item label="Subject">
          <TextField value={record?.subject || "—"} />
        </Descriptions.Item>
        <Descriptions.Item label="Notes">{record?.description || "—"}</Descriptions.Item>
        <Descriptions.Item label="Due">
          {record?.due_date ? <DateField value={record.due_date} format="DD MMM YYYY HH:mm" /> : "—"}
        </Descriptions.Item>
        <Descriptions.Item label="Done">
          {record?.done ? <Tag color="green">Done</Tag> : <Tag>Open</Tag>}
        </Descriptions.Item>
      </Descriptions>
    </Show>
  );
};
