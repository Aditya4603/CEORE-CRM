import { useEffect, useState } from "react";
import { useList, useGetIdentity } from "@refinedev/core";
import { useNavigate } from "react-router";
import {
  Row,
  Col,
  Card,
  Typography,
  Progress,
  List as AntList,
  Empty,
  Tag,
  Space,
} from "antd";
import {
  FundOutlined,
  TrophyOutlined,
  CarryOutOutlined,
  RiseOutlined,
} from "@ant-design/icons";
import dayjs from "dayjs";
import {
  DEAL_STAGES,
  labelFor,
  moneyTotals,
} from "./options";
import { EntityAvatar, Money } from "../components/ui";
import { StagePill, kindColor } from "../components/stagePill";
import { usePipelines } from "../components/fieldForm";
import { ErrorState } from "../components/feedback";
import { PendingInvites } from "./users";
import { GettingStarted } from "../components/gettingStarted";
import { supabaseClient } from "../supabaseClient";

const { Title, Text } = Typography;

const StatCard = ({
  title,
  value,
  icon,
  accent,
  note,
}: {
  title: string;
  value: React.ReactNode;
  icon: React.ReactNode;
  accent: string;
  note?: React.ReactNode;
}) => (
  <Card
    className="crm-stat-card"
    style={{ "--stat-accent": accent } as React.CSSProperties}
    styles={{ body: { padding: "20px 22px" } }}
  >
    <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
      <div
        style={{
          width: 52,
          height: 52,
          borderRadius: 14,
          background: `linear-gradient(135deg, ${accent}26, ${accent}0d)`,
          color: accent,
          display: "grid",
          placeItems: "center",
          fontSize: 24,
          flex: "0 0 auto",
        }}
      >
        {icon}
      </div>
      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: 13, color: "#6b7180", fontWeight: 500, marginBottom: 2 }}>
          {title}
        </div>
        <div
          style={{
            fontSize: 26,
            fontWeight: 800,
            color: "#0f1422",
            lineHeight: 1.1,
            letterSpacing: "-0.02em",
          }}
        >
          {value}
        </div>
        {note ? <div style={{ fontSize: 12, marginTop: 4 }}>{note}</div> : null}
      </div>
    </div>
  </Card>
);

// Small time-of-day symbol for the greeting eyebrow — sunrise / sun / moon.
const EyebrowIcon = ({ period }: { period: "morning" | "afternoon" | "evening" }) => {
  if (period === "evening") {
    return (
      <svg className="crm-eyebrow-ic" width="15" height="15" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path d="M21 12.9A9 9 0 1 1 11.1 3a7 7 0 0 0 9.9 9.9z" fill="#7b86c4" />
      </svg>
    );
  }
  if (period === "morning") {
    return (
      <svg className="crm-eyebrow-ic" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#f3a712" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" xmlns="http://www.w3.org/2000/svg">
        <path d="M6 16a6 6 0 0 1 12 0" fill="#f3a7121f" />
        <line x1="3" y1="16" x2="21" y2="16" />
        <line x1="12" y1="3" x2="12" y2="5.5" />
        <line x1="5" y1="8.6" x2="6.8" y2="10.3" />
        <line x1="19" y1="8.6" x2="17.2" y2="10.3" />
      </svg>
    );
  }
  // afternoon — full sun with slowly rotating rays
  return (
    <svg className="crm-eyebrow-ic" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#f3a712" strokeWidth="2" strokeLinecap="round" xmlns="http://www.w3.org/2000/svg">
      <circle cx="12" cy="12" r="4.2" fill="#f3a7121f" />
      <g className="eb-rays">
        <line x1="12" y1="1.8" x2="12" y2="4.4" />
        <line x1="12" y1="19.6" x2="12" y2="22.2" />
        <line x1="1.8" y1="12" x2="4.4" y2="12" />
        <line x1="19.6" y1="12" x2="22.2" y2="12" />
        <line x1="4.7" y1="4.7" x2="6.6" y2="6.6" />
        <line x1="17.4" y1="17.4" x2="19.3" y2="19.3" />
        <line x1="19.3" y1="4.7" x2="17.4" y2="6.6" />
        <line x1="6.6" y1="17.4" x2="4.7" y2="19.3" />
      </g>
    </svg>
  );
};

// Totals over every record, added up by the database (crm_dashboard_totals.sql).
type Totals = {
  stages: { pipeline_id: string; stage: string; currency: string; count: number; value: number }[];
  won: { currency: string; value: number }[];
  tasks: { open: number; due_today: number; overdue: number };
};
// Other currencies go under the main total.
const otherMoney = (totals: string[]) =>
  totals.length > 1 ? <Text strong style={{ fontSize: 14 }}>+ {totals.slice(1).join(" + ")}</Text> : null;

function useTotals() {
  const [totals, setTotals] = useState<Totals>();
  const [error, setError] = useState<any>();
  const load = async () => {
    setError(undefined);
    const day = dayjs().startOf("day");
    const { data, error: e } = await supabaseClient.rpc("crm_dashboard_totals", {
      p_month_start: day.startOf("month").toISOString(),
      p_day_start: day.toISOString(),
      p_day_end: day.add(1, "day").toISOString(),
    });
    if (e) setError(e);
    else setTotals(data as Totals);
  };
  useEffect(() => { load(); }, []);
  return { totals, error, load };
}

export const Dashboard = () => {
  const navigate = useNavigate();
  const { data: identity } = useGetIdentity<{ name?: string; email?: string }>();
  const firstName = (identity?.name || identity?.email || "there").split(/[\s@]/)[0];
  const hour = dayjs().hour();
  const period: "morning" | "afternoon" | "evening" =
    hour < 12 ? "morning" : hour < 17 ? "afternoon" : "evening";
  const greeting =
    period === "morning" ? "Good morning" : period === "afternoon" ? "Good afternoon" : "Good evening";

  const { totals, error, load } = useTotals();
  const { result: recentResult } = useList({
    resource: "crm_deals",
    sorters: [{ field: "created_at", order: "desc" }],
    pagination: { pageSize: 5 },
  });
  const { result: upcomingResult } = useList({
    resource: "crm_activities",
    filters: [{ field: "done", operator: "eq", value: false }, { field: "due_date", operator: "nnull", value: null }],
    sorters: [{ field: "due_date", order: "asc" }],
    pagination: { pageSize: 6 },
  });
  const { pipelines, stages } = usePipelines();
  const { result: orgsResult } = useList({
    resource: "crm_organizations",
    pagination: { pageSize: 1 },
  });

  const recentDeals = (recentResult?.data as any[]) || [];
  const upcoming = (upcomingResult?.data as any[]) || [];

  if (error) {
    return (
      <div style={{ padding: 24 }}>
        <Title level={3} style={{ marginBottom: 16 }}>
          Overview
        </Title>
        <ErrorState error={error} onRetry={load} />
      </div>
    );
  }

  const openStages = totals?.stages ?? [];
  const openDeals = openStages.reduce((s, x) => s + x.count, 0);
  const pipelineMoney = moneyTotals(openStages);
  const wonMoney = moneyTotals(totals?.won ?? []);
  const { open: openTasks, due_today: dueToday, overdue } = totals?.tasks ?? { open: 0, due_today: 0, overdue: 0 };

  // Pipeline by stage (open deals only), using each company's own pipelines.
  const pipelineName = (id: string) => pipelines.find((p) => p.id === id)?.name ?? "";
  const byStage = stages
    .filter((s) => s.kind === "open")
    .sort(
      (a, b) =>
        pipelines.findIndex((p) => p.id === a.pipeline_id) - pipelines.findIndex((p) => p.id === b.pipeline_id) ||
        a.position - b.position,
    )
    .map((s) => {
      const sums = openStages.filter((x) => x.pipeline_id === s.pipeline_id && x.stage === s.value);
      const count = sums.reduce((n, x) => n + x.count, 0);
      return {
        key: s.id,
        stage: s.value,
        label: pipelines.length > 1 ? `${pipelineName(s.pipeline_id)} · ${s.label}` : s.label,
        count,
        money: moneyTotals(sums).join(" + "),
        // Values in different currencies can't be compared: then the bar shows the number of deals.
        size: pipelineMoney.length > 1 ? count : sums.reduce((n, x) => n + Number(x.value), 0),
      };
    })
    .filter((s) => pipelines.length === 1 || s.count > 0);
  const maxStageSize = Math.max(1, ...byStage.map((s) => s.size));

  return (
    <div>
      <PendingInvites />
      <div className="crm-welcome">
        <span className="crm-eyebrow">
          <EyebrowIcon period={period} />
          {greeting}
        </span>
        <Title level={2} style={{ margin: "2px 0 4px", textTransform: "capitalize" }}>
          Welcome back, {firstName}
        </Title>
        <Text type="secondary">Here's your sales pipeline at a glance</Text>
      </div>

      <GettingStarted />

      <Row gutter={[16, 16]} style={{ marginTop: 20 }}>
        <Col xs={12} lg={6}>
          <StatCard
            title="Open deals"
            value={totals ? openDeals.toLocaleString("en-IN") : "…"}
            icon={<FundOutlined />}
            accent="#3758f9"
          />
        </Col>
        <Col xs={12} lg={6}>
          <StatCard
            title="Pipeline value"
            value={totals ? pipelineMoney[0] : "…"}
            note={otherMoney(pipelineMoney)}
            icon={<RiseOutlined />}
            accent="#0ca678"
          />
        </Col>
        <Col xs={12} lg={6}>
          <StatCard
            title="Won this month"
            value={totals ? wonMoney[0] : "…"}
            note={otherMoney(wonMoney)}
            icon={<TrophyOutlined />}
            accent="#f08c00"
          />
        </Col>
        <Col xs={12} lg={6}>
          <StatCard
            title="Open tasks"
            value={totals ? openTasks.toLocaleString("en-IN") : "…"}
            note={dueToday || overdue ? (
              <a onClick={() => navigate("/activities")}>
                <span style={{ color: "#f08c00" }}>{dueToday} due today</span>
                {overdue ? <span style={{ color: "#e03131" }}> · {overdue} overdue</span> : null}
              </a>
            ) : totals ? <Text type="secondary">Nothing due today</Text> : null}
            icon={<CarryOutOutlined />}
            accent="#7048e8"
          />
        </Col>
      </Row>

      <Row gutter={[16, 16]} style={{ marginTop: 4 }}>
        <Col xs={24} lg={14}>
          <Card
            title="Pipeline by stage"
            loading={!totals}
            extra={<a onClick={() => navigate("/deals")}>View board →</a>}
          >
            {openDeals === 0 ? (
              <Empty description="No open deals yet" />
            ) : (
              <Space direction="vertical" style={{ width: "100%" }} size={16}>
                {byStage.map((s) => (
                  <div key={s.key}>
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        marginBottom: 6,
                      }}
                    >
                      <Text strong>
                        <Tag color={kindColor("open", s.stage)} style={{ borderRadius: 999 }}>
                          {s.label}
                        </Tag>
                        <Text type="secondary">{s.count} deals</Text>
                      </Text>
                      <Text strong>{s.money}</Text>
                    </div>
                    <Progress
                      percent={Math.round((s.size / maxStageSize) * 100)}
                      showInfo={false}
                      strokeColor="#3758f9"
                      trailColor="#eef0f6"
                    />
                  </div>
                ))}
              </Space>
            )}
          </Card>
        </Col>

        <Col xs={24} lg={10}>
          <Card
            title="Upcoming activities"
            extra={<a onClick={() => navigate("/activities")}>All →</a>}
          >
            {upcoming.length === 0 ? (
              <Empty description="Nothing scheduled" />
            ) : (
              <AntList
                dataSource={upcoming}
                renderItem={(a: any) => (
                  <AntList.Item
                    style={{ cursor: "pointer" }}
                    onClick={() => navigate(`/activities/show/${a.id}`)}
                  >
                    <AntList.Item.Meta
                      title={a.subject || labelFor(DEAL_STAGES, a.type)}
                      description={
                        a.due_date ? dayjs(a.due_date).format("ddd, DD MMM · HH:mm") : "—"
                      }
                    />
                    <Tag>{a.type}</Tag>
                  </AntList.Item>
                )}
              />
            )}
          </Card>
        </Col>
      </Row>

      <Row style={{ marginTop: 16 }}>
        <Col span={24}>
          <Card
            title="Recent deals"
            extra={<a onClick={() => navigate("/deals")}>View all →</a>}
          >
            {recentDeals.length === 0 ? (
              <Empty description="No deals yet" />
            ) : (
              <AntList
                dataSource={recentDeals}
                renderItem={(d: any) => (
                  <AntList.Item
                    style={{ cursor: "pointer" }}
                    onClick={() => navigate(`/deals/show/${d.id}`)}
                    actions={[
                      <StagePill key="s" pipelineId={d.pipeline_id} value={d.stage} />,
                      <Money key="v" value={d.value} currency={d.currency} />,
                    ]}
                  >
                    <AntList.Item.Meta
                      avatar={<EntityAvatar name={d.name} square />}
                      title={d.name}
                      description={
                        d.expected_close_date
                          ? `Close ${dayjs(d.expected_close_date).format("DD MMM YYYY")}`
                          : "No close date"
                      }
                    />
                  </AntList.Item>
                )}
              />
            )}
          </Card>
        </Col>
      </Row>

      <div style={{ height: 1 }} data-orgs={orgsResult?.total ?? 0} />
    </div>
  );
};
