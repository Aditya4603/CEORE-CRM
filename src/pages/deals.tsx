import {
  List,
  Create,
  Edit,
  Show,
  useTable,
  EditButton,
  ShowButton,
  DeleteButton,
  DateField,
} from "@refinedev/antd";
import { useShow, useOne } from "@refinedev/core";
import {
  Table,
  Space,
  Form,
  Descriptions,
  Segmented,
  Tabs,
  Card,
} from "antd";
import {
  AppstoreOutlined,
  UnorderedListOutlined,
  DollarOutlined,
  PercentageOutlined,
  CalendarOutlined,
} from "@ant-design/icons";
import { useState } from "react";
import {
  DEAL_STAGES,
  DEAL_STATUS,
  formatMoney,
  labelFor,
} from "./options";
import { DealBoard } from "./deals-board";
import { NameCell, StatusPill, Money } from "../components/ui";
import { RecordHeader } from "../components/RecordHeader";
import { RelatedActivities } from "../components/related";
import { FieldDetails, FieldFormBody, useFieldForm } from "../components/fieldForm";

const DealTable = () => {
  const { tableProps } = useTable({
    sorters: { initial: [{ field: "created_at", order: "desc" }] },
  });
  return (
    <Table {...(tableProps as any)} rowKey="id">
      <Table.Column
        dataIndex="name"
        title="Deal"
        sorter
        render={(v: string) => <NameCell name={v} square />}
      />
      <Table.Column
        dataIndex="stage"
        title="Stage"
        render={(v: string) => <StatusPill value={v} options={DEAL_STAGES} />}
      />
      <Table.Column
        dataIndex="value"
        title="Value"
        align="right"
        sorter
        render={(v, r: any) => <Money value={v} currency={r.currency} />}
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
        render={(v: string) => <StatusPill value={v} options={DEAL_STATUS} />}
      />
      <Table.Column
        title=""
        dataIndex="actions"
        width={120}
        render={(_, record: any) => (
          <Space>
            <ShowButton hideText size="small" recordItemId={record.id} />
            <EditButton hideText size="small" recordItemId={record.id} />
            <DeleteButton hideText size="small" recordItemId={record.id} />
          </Space>
        )}
      />
    </Table>
  );
};

export const DealList = () => {
  const [view, setView] = useState<"board" | "list">("board");
  return (
    <List
      title="Deals"
      headerButtons={({ defaultButtons }) => (
        <>
          <Segmented
            value={view}
            onChange={(v) => setView(v as "board" | "list")}
            options={[
              { label: "Board", value: "board", icon: <AppstoreOutlined /> },
              { label: "List", value: "list", icon: <UnorderedListOutlined /> },
            ]}
          />
          {defaultButtons}
        </>
      )}
    >
      {view === "board" ? <DealBoard /> : <DealTable />}
    </List>
  );
};

// Create / Edit: fields (incl. Pipeline -> Stage) come from Settings (crm_fields).
// Company -> Contact linking lives in the shared lookup field.
export const DealCreate = () => {
  const { formProps, saveButtonProps, module, fields, isLoading } = useFieldForm("deals");
  return (
    <Create title="New deal" saveButtonProps={saveButtonProps}>
      <Form {...formProps} layout="vertical" className="crm-form">
        <FieldFormBody module={module} fields={fields} isLoading={isLoading} isCreate />
      </Form>
    </Create>
  );
};

export const DealEdit = () => {
  const { formProps, saveButtonProps, module, fields, isLoading } = useFieldForm("deals");
  return (
    <Edit saveButtonProps={saveButtonProps}>
      <Form {...formProps} layout="vertical" className="crm-form">
        <FieldFormBody module={module} fields={fields} isLoading={isLoading} />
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
  const id = record?.id as string | undefined;
  const companyName = (orgRecord as any)?.name;
  return (
    <Show isLoading={query?.isLoading} title={record?.name}>
      <RecordHeader
        name={record?.name}
        square
        subtitle={[companyName, labelFor(DEAL_STAGES, record?.stage)]
          .filter(Boolean)
          .join(" · ")}
        actions={
          <Space>
            <StatusPill value={record?.stage} options={DEAL_STAGES} />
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
          ]}
        />
      </Card>
    </Show>
  );
};
