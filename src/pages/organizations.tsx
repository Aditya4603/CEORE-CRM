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
  EmailField,
  UrlField,
  DateField,
} from "@refinedev/antd";
import { useShow } from "@refinedev/core";
import { Table, Space, Form, Input, Row, Col, Typography, Descriptions, Tabs, Card } from "antd";
import {
  GlobalOutlined,
  MailOutlined,
  PhoneOutlined,
  EnvironmentOutlined,
} from "@ant-design/icons";
import { NameCell } from "../components/ui";
import { RecordHeader } from "../components/RecordHeader";
import {
  RelatedContacts,
  RelatedDeals,
  RelatedActivities,
} from "../components/related";
import { CompanyFinance } from "../components/CompanyFinance";

const { Title } = Typography;

export const OrganizationList = () => {
  const { tableProps } = useTable({ sorters: { initial: [{ field: "name", order: "asc" }] } });
  return (
    <List title="Companies">
      <Table {...(tableProps as any)} rowKey="id">
        <Table.Column
          dataIndex="name"
          title="Company"
          sorter
          render={(v: string, r: any) => <NameCell name={v} subtitle={r.industry} square />}
        />
        <Table.Column dataIndex="industry" title="Industry" responsive={["lg"]} />
        <Table.Column dataIndex="city" title="City" />
        <Table.Column
          dataIndex="email"
          title="Email"
          render={(v: string) => (v ? <EmailField value={v} /> : "—")}
        />
        <Table.Column dataIndex="phone" title="Phone" render={(v) => v || "—"} />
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

const OrganizationForm = () => (
  <>
    <Row gutter={16}>
      <Col xs={24} md={12}>
        <Form.Item
          label="Company name"
          name="name"
          rules={[{ required: true, message: "Company name is required" }]}
        >
          <Input placeholder="e.g. Align Industry" />
        </Form.Item>
      </Col>
      <Col xs={24} md={12}>
        <Form.Item label="Website" name="website">
          <Input placeholder="https://" />
        </Form.Item>
      </Col>
      <Col xs={24} md={12}>
        <Form.Item label="Industry" name="industry">
          <Input placeholder="e.g. Manufacturing" />
        </Form.Item>
      </Col>
      <Col xs={24} md={12}>
        <Form.Item label="Company size" name="size_band">
          <Input placeholder="e.g. 11-50" />
        </Form.Item>
      </Col>
      <Col xs={24} md={12}>
        <Form.Item label="Email" name="email">
          <Input type="email" placeholder="name@company.com" />
        </Form.Item>
      </Col>
      <Col xs={24} md={12}>
        <Form.Item label="Phone" name="phone">
          <Input />
        </Form.Item>
      </Col>
    </Row>

    <Title level={5} style={{ marginTop: 8 }}>
      Address
    </Title>
    <Row gutter={16}>
      <Col xs={24}>
        <Form.Item label="Street address" name="address">
          <Input />
        </Form.Item>
      </Col>
      <Col xs={24} md={8}>
        <Form.Item label="City" name="city">
          <Input />
        </Form.Item>
      </Col>
      <Col xs={24} md={8}>
        <Form.Item label="State" name="state">
          <Input />
        </Form.Item>
      </Col>
      <Col xs={24} md={8}>
        <Form.Item label="Country" name="country">
          <Input />
        </Form.Item>
      </Col>
    </Row>

    <Title level={5} style={{ marginTop: 8 }}>
      Tally link (optional)
    </Title>
    <Form.Item
      label="Tally party / ledger name"
      name="tally_party_name"
      help="Used to match this company to its Tally customer in the C-ORE boardroom."
    >
      <Input placeholder="Exact Tally ledger name" />
    </Form.Item>
  </>
);

export const OrganizationCreate = () => {
  const { formProps, saveButtonProps } = useForm();
  return (
    <Create title="New company" saveButtonProps={saveButtonProps}>
      <Form {...formProps} layout="vertical" className="crm-form">
        <OrganizationForm />
      </Form>
    </Create>
  );
};

export const OrganizationEdit = () => {
  const { formProps, saveButtonProps } = useForm();
  return (
    <Edit saveButtonProps={saveButtonProps}>
      <Form {...formProps} layout="vertical" className="crm-form">
        <OrganizationForm />
      </Form>
    </Edit>
  );
};

export const OrganizationShow = () => {
  const { query } = useShow();
  const record: any = query?.data?.data;
  const id = record?.id as string | undefined;
  return (
    <Show isLoading={query?.isLoading} title={record?.name}>
      <RecordHeader
        name={record?.name}
        square
        subtitle={[record?.industry, record?.size_band].filter(Boolean).join(" · ")}
        meta={[
          {
            icon: <GlobalOutlined />,
            value: record?.website ? (
              <a href={record.website} target="_blank" rel="noreferrer">
                {record.website}
              </a>
            ) : null,
          },
          {
            icon: <MailOutlined />,
            value: record?.email ? <EmailField value={record.email} /> : null,
          },
          { icon: <PhoneOutlined />, value: record?.phone },
          {
            icon: <EnvironmentOutlined />,
            value: [record?.city, record?.state, record?.country]
              .filter(Boolean)
              .join(", "),
          },
        ]}
      />
      <Card styles={{ body: { paddingTop: 8 } }}>
        <Tabs
          items={[
            {
              key: "contacts",
              label: "Contacts",
              children: <RelatedContacts organizationId={id} />,
            },
            {
              key: "deals",
              label: "Deals",
              children: <RelatedDeals organizationId={id} />,
            },
            {
              key: "finance",
              label: "Finance & Tally",
              children: (
                <CompanyFinance
                  organizationId={id}
                  tallyPartyName={record?.tally_party_name}
                />
              ),
            },
            {
              key: "activities",
              label: "Activities",
              children: <RelatedActivities field="organization_id" value={id} />,
            },
            {
              key: "details",
              label: "Details",
              children: (
                <Descriptions column={1} size="small">
                  <Descriptions.Item label="Website">
                    {record?.website ? <UrlField value={record.website} /> : "—"}
                  </Descriptions.Item>
                  <Descriptions.Item label="Address">
                    {[record?.address, record?.city, record?.state, record?.country]
                      .filter(Boolean)
                      .join(", ") || "—"}
                  </Descriptions.Item>
                  <Descriptions.Item label="Tally party name">
                    {record?.tally_party_name || "—"}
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
