import {
  Create,
  Edit,
  Show,
  useForm,
  useSelect,
  TextField,
  DateField,
} from "@refinedev/antd";
import { useShow, useOne } from "@refinedev/core";
import { Link } from "react-router";
import {
  Form,
  Input,
  Row,
  Col,
  Select,
  DatePicker,
  Switch,
  Tag,
  Descriptions,
} from "antd";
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
const useLeadSelect = (defaultValue?: string) =>
  useSelect<any>({
    resource: "crm_leads", optionLabel: (l: any) => contactName(l), optionValue: (l: any) => l.id, defaultValue,
    onSearch: (q) => [{ operator: "or", value: ["first_name", "last_name", "company_name"].map((field) => ({ field, operator: "contains", value: q })) }],
  });

const ActivityFields = ({
  orgSelectProps,
  contactSelectProps,
  dealSelectProps,
  leadSelectProps,
}: {
  orgSelectProps: any;
  contactSelectProps: any;
  dealSelectProps: any;
  leadSelectProps: any;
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
    <Col xs={24} md={6}>
      <Form.Item label="Lead" name="lead_id">
        <Select {...leadSelectProps} allowClear showSearch filterOption={false} placeholder="Lead" />
      </Form.Item>
    </Col>
    <Col xs={24} md={6}>
      <Form.Item label="Company" name="organization_id">
        <Select {...orgSelectProps} allowClear showSearch placeholder="Company" />
      </Form.Item>
    </Col>
    <Col xs={24} md={6}>
      <Form.Item label="Contact" name="contact_id">
        <Select {...contactSelectProps} allowClear showSearch placeholder="Contact" />
      </Form.Item>
    </Col>
    <Col xs={24} md={6}>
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
  const { selectProps: leadSelectProps } = useLeadSelect();
  return (
    <Create title="New activity" saveButtonProps={saveButtonProps}>
      <Form {...formProps} layout="vertical" className="crm-form">
        <ActivityFields
          orgSelectProps={orgSelectProps}
          contactSelectProps={contactSelectProps}
          dealSelectProps={dealSelectProps}
          leadSelectProps={leadSelectProps}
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
  const { selectProps: leadSelectProps } = useLeadSelect(record?.lead_id);
  return (
    <Edit saveButtonProps={saveButtonProps}>
      <Form {...formProps} layout="vertical" className="crm-form">
        <ActivityFields
          orgSelectProps={orgSelectProps}
          contactSelectProps={contactSelectProps}
          dealSelectProps={dealSelectProps}
          leadSelectProps={leadSelectProps}
        />
      </Form>
    </Edit>
  );
};

const LeadLink = ({ id }: { id: string }) => {
  const { result } = useOne({ resource: "crm_leads", id });
  return <Link to={`/leads/show/${id}`}>{result ? contactName(result as any) : "Open lead"}</Link>;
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
        {record?.lead_id ? (
          <Descriptions.Item label="Lead"><LeadLink id={record.lead_id} /></Descriptions.Item>
        ) : null}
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
