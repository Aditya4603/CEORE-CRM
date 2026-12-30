import {
  List,
  Create,
  Edit,
  Show,
  DateField,
} from "@refinedev/antd";
import { useShow, useCreate, useUpdate } from "@refinedev/core";
import {
  Space,
  Form,
  Button,
  Popconfirm,
  Tag,
  Descriptions,
  Card,
  App,
  Dropdown,
} from "antd";
import {
  ThunderboltOutlined,
  MailOutlined,
  PhoneOutlined,
  DollarOutlined,
  ShopOutlined,
  UploadOutlined,
  ApiOutlined,
  EllipsisOutlined,
  FormOutlined,
} from "@ant-design/icons";
import { useState } from "react";
import dayjs from "dayjs";
import { useNavigate } from "react-router";
import {
  LEAD_STATUS,
  LEAD_SOURCES,
  labelFor,
  contactName,
} from "./options";
import { NameCell, StatusPill, Money } from "../components/ui";
import { RecordHeader } from "../components/RecordHeader";
import { FieldDetails, FieldFormBody, useFieldForm } from "../components/fieldForm";
import { RecordHistory } from "../components/history";
import { RecordComments } from "../components/comments";
import { TagEditor } from "../components/tags";
import { ModuleList, fieldOptions } from "../components/moduleList";
import { KanbanBoard } from "../components/kanban";
import { DueText, LeadFollowUps } from "../components/followUps";
import { supabaseClient } from "../supabaseClient";

// ---- List (shared Zoho-style list: views, filters, sort, columns, Kanban) --
export const LeadList = () => {
  const navigate = useNavigate();
  return (
    <List
      title="Leads"
      headerButtons={({ defaultButtons }) => (
        <>
          <Dropdown
            trigger={["click"]}
            menu={{
              items: [
                { key: "import", icon: <UploadOutlined />, label: "Import leads (Zoho, Excel, CSV)" },
                { key: "webhook", icon: <ApiOutlined />, label: "Connect a lead source (webhook, Zapier)" },
                { key: "forms", icon: <FormOutlined />, label: "Web forms (Shopify, website)" },
              ],
              onClick: ({ key }) => navigate(key === "forms" ? "/settings/forms" : `/leads/${key}`),
            }}
          >
            <Button icon={<EllipsisOutlined />}>More</Button>
          </Dropdown>
          {defaultButtons}
        </>
      )}
    >
      <ModuleList
        moduleApi="leads"
        resource="crm_leads"
        plural="Leads"
        createPath="/leads/create"
        emptyHint="Add one by hand, import them from Zoho or Excel, or connect your website form."
        emptyActions={
          <>
            <Button icon={<UploadOutlined />} onClick={() => navigate("/leads/import")}>Import leads</Button>
            <Button icon={<ApiOutlined />} onClick={() => navigate("/leads/webhook")}>Connect a lead source</Button>
          </>
        }
        searchFields={["first_name", "last_name", "email", "phone", "mobile", "company_name"]}
        searchPlaceholder="Search name, email, phone, company"
        defaultSort={[{ field: "created_at", order: "desc" }]}
        baseKeys={["first_name", "last_name", "company_name", "status", "source", "est_value", "next_follow_up_at"]}
        baseColumns={(fields) => [
          { title: "Lead", sortField: "last_name",
            render: (r) => <NameCell name={contactName(r)} subtitle={r.company_name || r.title} /> },
          { title: "Company", sortField: "company_name", responsive: ["md"], render: (r) => r.company_name || "—" },
          { title: "Status", sortField: "status",
            render: (r) => <StatusPill value={r.status} options={fieldOptions(fields, "status", LEAD_STATUS)} /> },
          { title: "Source", sortField: "source", responsive: ["lg"], render: (r) => labelFor(LEAD_SOURCES, r.source) },
          { title: "Est. value", sortField: "est_value", align: "right",
            render: (r) => <Money value={r.est_value} currency={r.currency} /> },
          { title: "Next follow-up", sortField: "next_follow_up_at", responsive: ["md"],
            render: (r) => r.next_follow_up_at ? <DueText a={{ due_date: r.next_follow_up_at }} /> : "—" },
        ]}
        board={(filters, sorters, fields) => (
          <KanbanBoard
            resource="crm_leads"
            field="status"
            groups={fieldOptions(fields, "status", LEAD_STATUS)}
            filters={filters}
            sorters={sorters}
            onOpen={(r) => navigate(`/leads/show/${r.id}`)}
            renderCard={(r) => (
              <>
                <div style={{ fontWeight: 600, color: "#101322" }}>{contactName(r)}</div>
                {r.company_name ? <div style={{ color: "#868e96", fontSize: 12 }}>{r.company_name}</div> : null}
                <div style={{ display: "flex", justifyContent: "space-between", marginTop: 6, fontSize: 12 }}>
                  <span style={{ color: "#868e96" }}>{r.source || "—"}</span>
                  <span style={{ color: "#868e96" }}>{dayjs(r.created_at).format("DD MMM YY")}</span>
                </div>
              </>
            )}
          />
        )}
      />
    </List>
  );
};

// ---- Create / Edit: fields come from Settings (crm_fields) ----------------
export const LeadCreate = () => {
  const { formProps, saveButtonProps, footerButtons, footerButtonProps, bodyProps } = useFieldForm("leads");
  return (
    <Create title="New lead" saveButtonProps={saveButtonProps} footerButtons={footerButtons} footerButtonProps={footerButtonProps}>
      <Form {...formProps} layout="vertical" className="crm-form">
        <FieldFormBody {...bodyProps} isCreate />
      </Form>
    </Create>
  );
};

export const LeadEdit = () => {
  const { formProps, saveButtonProps, footerButtons, footerButtonProps, bodyProps } = useFieldForm("leads");
  return (
    <Edit saveButtonProps={saveButtonProps} footerButtons={footerButtons} footerButtonProps={footerButtonProps}>
      <Form {...formProps} layout="vertical" className="crm-form">
        <FieldFormBody {...bodyProps} />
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
          tags: lead.tags,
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
          // Stage left out on purpose: the database puts the deal in the first
          // open stage of the company's default pipeline (stages are editable).
          source: lead.source,
          tags: lead.tags,
        },
        ...quiet,
      });
      const dealId = deal.data.id;

      // The lead's follow-ups now also belong to the new deal, contact and company
      // (they stay linked to the lead too, so its history is kept).
      const { error: moveErr } = await supabaseClient
        .from("crm_activities")
        .update({ deal_id: dealId, contact_id: contactId, organization_id: orgId })
        .eq("lead_id", lead.id);
      if (moveErr) throw moveErr;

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
      description="Creates a Company, Contact and Deal, moves the lead's follow-ups to them, then marks the lead converted."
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
        tags={<TagEditor resource="crm_leads" record={record} />}
      />
      <Card styles={{ body: { paddingTop: 8 } }}>
        <FieldDetails moduleApi="leads" record={record} />
        <Descriptions column={1} size="small">
          <Descriptions.Item label="Created">
            {record?.created_at ? <DateField value={record.created_at} /> : "—"}
          </Descriptions.Item>
        </Descriptions>
      </Card>
      {record ? <LeadFollowUps lead={record} /> : null}
      <Card title="Comments" style={{ marginTop: 16 }}>
        <RecordComments table="crm_leads" id={record?.id} />
      </Card>
      <Card title="History" style={{ marginTop: 16 }}>
        <RecordHistory table="crm_leads" id={record?.id} />
      </Card>
    </Show>
  );
};
