import {
  List,
  Create,
  Edit,
  Show,
  EmailField,
  DateField,
} from "@refinedev/antd";
import { useShow } from "@refinedev/core";
import { Form, Descriptions, Tabs, Card } from "antd";
import { RecordHistory } from "../components/history";
import { RecordComments } from "../components/comments";
import { TagEditor } from "../components/tags";
import { FieldDetails, FieldFormBody, useFieldForm } from "../components/fieldForm";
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
import { useTicketsTab } from "../components/tickets";
import { CompanyFinance } from "../components/CompanyFinance";
import { ModuleList } from "../components/moduleList";
import { ImportButton } from "./leadImport";

export const OrganizationList = () => (
  <List title="Companies" headerButtons={({ defaultButtons }) => <><ImportButton moduleApi="organizations" />{defaultButtons}</>}>
    <ModuleList
      moduleApi="organizations"
      resource="crm_organizations"
      plural="Companies"
      createPath="/organizations/create"
      emptyHint="Companies are the businesses you sell to."
      emptyActions={<ImportButton moduleApi="organizations" />}
      searchFields={["name", "email", "phone", "city", "industry"]}
      searchPlaceholder="Search company, email, phone, city"
      defaultSort={[{ field: "name", order: "asc" }]}
      baseKeys={["name", "industry", "city", "email", "phone"]}
      baseColumns={() => [
        { title: "Company", sortField: "name", render: (r) => <NameCell name={r.name} subtitle={r.industry} square /> },
        { title: "Industry", sortField: "industry", responsive: ["lg"], render: (r) => r.industry || "—" },
        { title: "City", sortField: "city", render: (r) => r.city || "—" },
        { title: "Email", sortField: "email", render: (r) => (r.email ? <EmailField value={r.email} /> : "—") },
        { title: "Phone", sortField: "phone", render: (r) => r.phone || "—" },
      ]}
    />
  </List>
);

// Create / Edit: fields come from Settings → Modules and Fields (crm_fields).
export const OrganizationCreate = () => {
  const { formProps, saveButtonProps, footerButtons, footerButtonProps, bodyProps } = useFieldForm("organizations");
  return (
    <Create title="New company" saveButtonProps={saveButtonProps} footerButtons={footerButtons} footerButtonProps={footerButtonProps}>
      <Form {...formProps} layout="vertical" className="crm-form">
        <FieldFormBody {...bodyProps} isCreate />
      </Form>
    </Create>
  );
};

export const OrganizationEdit = () => {
  const { formProps, saveButtonProps, footerButtons, footerButtonProps, bodyProps } = useFieldForm("organizations");
  return (
    <Edit saveButtonProps={saveButtonProps} footerButtons={footerButtons} footerButtonProps={footerButtonProps}>
      <Form {...formProps} layout="vertical" className="crm-form">
        <FieldFormBody {...bodyProps} />
      </Form>
    </Edit>
  );
};

export const OrganizationShow = () => {
  const { query } = useShow();
  const record: any = query?.data?.data;
  const id = record?.id as string | undefined;
  const ticketsTab = useTicketsTab("organization_id", record);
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
        tags={<TagEditor resource="crm_organizations" record={record} />}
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
            ...ticketsTab,
            {
              key: "comments",
              label: "Comments",
              children: <RecordComments table="crm_organizations" id={id} />,
            },
            {
              key: "details",
              label: "Details",
              children: (
                <>
                <FieldDetails moduleApi="organizations" record={record} />
                <Descriptions column={1} size="small">
                  <Descriptions.Item label="Created">
                    {record?.created_at ? <DateField value={record.created_at} /> : "—"}
                  </Descriptions.Item>
                </Descriptions>
                </>
              ),
            },
            {
              key: "history",
              label: "History",
              children: <RecordHistory table="crm_organizations" id={id} />,
            },
          ]}
        />
      </Card>
    </Show>
  );
};
