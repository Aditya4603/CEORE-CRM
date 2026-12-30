import {
  List,
  Create,
  Edit,
  Show,
  DateField,
} from "@refinedev/antd";
import { useShow, useOne } from "@refinedev/core";
import {
  Space,
  Form,
  Descriptions,
  Tabs,
  Card,
} from "antd";
import {
  DollarOutlined,
  PercentageOutlined,
  CalendarOutlined,
} from "@ant-design/icons";
import dayjs from "dayjs";
import { ModuleList } from "../components/moduleList";
import { ImportButton } from "./leadImport";
import { DEAL_STATUS, formatMoney } from "./options";
import { DealBoard } from "./deals-board";
import { StagePill, useStageLabel } from "../components/stagePill";
import { NameCell, StatusPill, Money } from "../components/ui";
import { RecordHeader } from "../components/RecordHeader";
import { RelatedActivities } from "../components/related";
import { RecordHistory } from "../components/history";
import { RecordComments } from "../components/comments";
import { TagEditor } from "../components/tags";
import { FieldDetails, FieldFormBody, useFieldForm } from "../components/fieldForm";

export const DealList = () => (
  <List title="Deals" headerButtons={({ defaultButtons }) => <><ImportButton moduleApi="deals" />{defaultButtons}</>}>
    <ModuleList
      moduleApi="deals"
      resource="crm_deals"
      plural="Deals"
      createPath="/deals/create"
      emptyHint="Deals track the sales you're working on, stage by stage. Converting a lead also creates one."
      emptyActions={<ImportButton moduleApi="deals" />}
      searchFields={["name"]}
      searchPlaceholder="Search deal name"
      defaultSort={[{ field: "created_at", order: "desc" }]}
      defaultLayout="kanban"
      boardLabel="Board"
      baseKeys={["name", "stage", "value", "probability", "expected_close_date", "status"]}
      extraViews={[
        { id: "open", name: "Open Deals", state: { conds: [{ field: "status", op: "in", value: ["open"] }] } },
        { id: "closing", name: "Closing this month", state: { conds: [
          { field: "status", op: "in", value: ["open"] },
          { field: "expected_close_date", op: "between",
            value: [dayjs().startOf("month").format("YYYY-MM-DD"), dayjs().endOf("month").format("YYYY-MM-DD")] },
        ] } },
      ]}
      baseColumns={() => [
        { title: "Deal", sortField: "name", render: (r) => <NameCell name={r.name} square /> },
        { title: "Stage", sortField: "stage", render: (r) => <StagePill pipelineId={r.pipeline_id} value={r.stage} /> },
        { title: "Value", sortField: "value", align: "right", render: (r) => <Money value={r.value} currency={r.currency} /> },
        { title: "Prob.", sortField: "probability", align: "right", render: (r) => (r.probability != null ? `${r.probability}%` : "—") },
        { title: "Expected close", sortField: "expected_close_date",
          render: (r) => (r.expected_close_date ? <DateField value={r.expected_close_date} format="DD MMM YYYY" /> : "—") },
        { title: "Status", sortField: "status", render: (r) => <StatusPill value={r.status} options={DEAL_STATUS} /> },
      ]}
      board={(filters, sorters) => <DealBoard filters={filters} sorters={sorters} />}
    />
  </List>
);

// Create / Edit: fields (incl. Pipeline -> Stage) come from Settings (crm_fields).
// Company -> Contact linking lives in the shared lookup field.
export const DealCreate = () => {
  const { formProps, saveButtonProps, footerButtons, footerButtonProps, bodyProps } = useFieldForm("deals");
  return (
    <Create title="New deal" saveButtonProps={saveButtonProps} footerButtons={footerButtons} footerButtonProps={footerButtonProps}>
      <Form {...formProps} layout="vertical" className="crm-form">
        <FieldFormBody {...bodyProps} isCreate />
      </Form>
    </Create>
  );
};

export const DealEdit = () => {
  const { formProps, saveButtonProps, footerButtons, footerButtonProps, bodyProps } = useFieldForm("deals");
  return (
    <Edit saveButtonProps={saveButtonProps} footerButtons={footerButtons} footerButtonProps={footerButtonProps}>
      <Form {...formProps} layout="vertical" className="crm-form">
        <FieldFormBody {...bodyProps} />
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
  const stageLabel = useStageLabel();
  const id = record?.id as string | undefined;
  const companyName = (orgRecord as any)?.name;
  return (
    <Show isLoading={query?.isLoading} title={record?.name}>
      <RecordHeader
        name={record?.name}
        square
        subtitle={[companyName, stageLabel(record?.pipeline_id, record?.stage)]
          .filter(Boolean)
          .join(" · ")}
        actions={
          <Space>
            <StagePill pipelineId={record?.pipeline_id} value={record?.stage} />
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
        tags={<TagEditor resource="crm_deals" record={record} />}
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
              key: "comments",
              label: "Comments",
              children: <RecordComments table="crm_deals" id={id} />,
            },
            {
              key: "details",
              label: "Details",
              children: (
                <>
                <FieldDetails moduleApi="deals" record={record} />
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
              children: <RecordHistory table="crm_deals" id={id} />,
            },
          ]}
        />
      </Card>
    </Show>
  );
};
