import {
  List,
  Create,
  Edit,
  Show,
  EmailField,
  DateField,
} from "@refinedev/antd";
import { useShow, useOne } from "@refinedev/core";
import { Form, Descriptions, Tabs, Card } from "antd";
import { MailOutlined, PhoneOutlined, MobileOutlined } from "@ant-design/icons";
import { CONTACT_STATUS, contactName } from "./options";
import { RecordHistory } from "../components/history";
import { RecordComments } from "../components/comments";
import { TagEditor } from "../components/tags";
import { FieldDetails, FieldFormBody, useFieldForm } from "../components/fieldForm";
import { NameCell, StatusPill } from "../components/ui";
import { RecordHeader } from "../components/RecordHeader";
import { RelatedActivities } from "../components/related";
import { useTicketsTab } from "../components/tickets";
import { ModuleList } from "../components/moduleList";
import { ImportButton } from "./leadImport";

export const ContactList = () => (
  <List title="Contacts" headerButtons={({ defaultButtons }) => <><ImportButton moduleApi="contacts" />{defaultButtons}</>}>
    <ModuleList
      moduleApi="contacts"
      resource="crm_contacts"
      plural="Contacts"
      createPath="/contacts/create"
      emptyHint="Contacts are the people you deal with at your customer companies."
      emptyActions={<ImportButton moduleApi="contacts" />}
      searchFields={["first_name", "last_name", "email", "phone", "mobile", "title"]}
      searchPlaceholder="Search name, email, phone, title"
      defaultSort={[{ field: "created_at", order: "desc" }]}
      baseKeys={["first_name", "last_name", "title", "email", "phone"]}
      baseColumns={() => [
        { title: "Name", sortField: "last_name", render: (r) => <NameCell name={contactName(r)} subtitle={r.title} /> },
        { title: "Title", sortField: "title", responsive: ["lg"], render: (r) => r.title || "—" },
        { title: "Email", sortField: "email", render: (r) => (r.email ? <EmailField value={r.email} /> : "—") },
        { title: "Phone", sortField: "phone", render: (r) => r.phone || "—" },
      ]}
    />
  </List>
);

// Create / Edit: fields come from Settings → Modules and Fields (crm_fields).
export const ContactCreate = () => {
  const { formProps, saveButtonProps, footerButtons, footerButtonProps, bodyProps } = useFieldForm("contacts");
  return (
    <Create title="New contact" saveButtonProps={saveButtonProps} footerButtons={footerButtons} footerButtonProps={footerButtonProps}>
      <Form {...formProps} layout="vertical" className="crm-form">
        <FieldFormBody {...bodyProps} isCreate />
      </Form>
    </Create>
  );
};

export const ContactEdit = () => {
  const { formProps, saveButtonProps, footerButtons, footerButtonProps, bodyProps } = useFieldForm("contacts");
  return (
    <Edit saveButtonProps={saveButtonProps} footerButtons={footerButtons} footerButtonProps={footerButtonProps}>
      <Form {...formProps} layout="vertical" className="crm-form">
        <FieldFormBody {...bodyProps} />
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
  const ticketsTab = useTicketsTab("contact_id", record);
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
        tags={<TagEditor resource="crm_contacts" record={record} />}
      />
      <Card styles={{ body: { paddingTop: 8 } }}>
        <Tabs
          items={[
            {
              key: "activities",
              label: "Activities",
              children: <RelatedActivities field="contact_id" value={id} />,
            },
            ...ticketsTab,
            {
              key: "comments",
              label: "Comments",
              children: <RecordComments table="crm_contacts" id={id} />,
            },
            {
              key: "details",
              label: "Details",
              children: (
                <>
                <FieldDetails moduleApi="contacts" record={record} />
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
              children: <RecordHistory table="crm_contacts" id={id} />,
            },
          ]}
        />
      </Card>
    </Show>
  );
};
