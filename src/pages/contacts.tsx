import {
  List,
  Create,
  Edit,
  Show,
  useForm,
  useSelect,
  EmailField,
  DateField,
} from "@refinedev/antd";
import { useShow, useOne } from "@refinedev/core";
import {
  Form,
  Input,
  Row,
  Col,
  Select,
  Descriptions,
  Tabs,
  Card,
} from "antd";
import { MailOutlined, PhoneOutlined, MobileOutlined } from "@ant-design/icons";
import {
  CONTACT_STATUS,
  LEAD_SOURCES,
  contactName,
  labelFor,
} from "./options";
import { NameCell, StatusPill } from "../components/ui";
import { RecordHeader } from "../components/RecordHeader";
import { RelatedActivities } from "../components/related";
import { ModuleList, fieldOptions } from "../components/moduleList";

const useOrgSelect = (defaultValue?: string) =>
  useSelect<{ id: string; name: string }>({
    resource: "crm_organizations",
    optionLabel: "name",
    optionValue: "id",
    defaultValue,
  });

export const ContactList = () => (
  <List title="Contacts">
    <ModuleList
      moduleApi="contacts"
      resource="crm_contacts"
      plural="Contacts"
      searchFields={["first_name", "last_name", "email", "phone", "mobile", "title"]}
      searchPlaceholder="Search name, email, phone, title"
      defaultSort={[{ field: "created_at", order: "desc" }]}
      baseKeys={["first_name", "last_name", "title", "email", "phone", "status"]}
      baseColumns={(fields) => [
        { title: "Name", sortField: "last_name", render: (r) => <NameCell name={contactName(r)} subtitle={r.title} /> },
        { title: "Title", sortField: "title", responsive: ["lg"], render: (r) => r.title || "—" },
        { title: "Email", sortField: "email", render: (r) => (r.email ? <EmailField value={r.email} /> : "—") },
        { title: "Phone", sortField: "phone", render: (r) => r.phone || "—" },
        { title: "Status", sortField: "status",
          render: (r) => <StatusPill value={r.status} options={fieldOptions(fields, "status", CONTACT_STATUS)} /> },
      ]}
    />
  </List>
);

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
  const id = record?.id as string | undefined;
  const { result: orgRecord } = useOne({
    resource: "crm_organizations",
    id: record?.organization_id,
    queryOptions: { enabled: !!record?.organization_id },
  });
  const companyName = (orgRecord as any)?.name;
  return (
    <Show isLoading={query?.isLoading} title={contactName(record)}>
      <RecordHeader
        name={contactName(record)}
        subtitle={[record?.title, companyName].filter(Boolean).join(" · ")}
        actions={<StatusPill value={record?.status} options={CONTACT_STATUS} />}
        meta={[
          {
            icon: <MailOutlined />,
            value: record?.email ? <EmailField value={record.email} /> : null,
          },
          { icon: <PhoneOutlined />, value: record?.phone },
          { icon: <MobileOutlined />, value: record?.mobile },
        ]}
      />
      <Card styles={{ body: { paddingTop: 8 } }}>
        <Tabs
          items={[
            {
              key: "activities",
              label: "Activities",
              children: <RelatedActivities field="contact_id" value={id} />,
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
