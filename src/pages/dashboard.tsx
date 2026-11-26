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
  formatMoney,
  labelFor,
  stageColor,
} from "./options";
import { EntityAvatar, Money, StatusPill } from "../components/ui";
import { ErrorState } from "../components/feedback";

const { Title, Text } = Typography;

const StatCard = ({
  title,
  value,
  icon,
  accent,
}: {
  title: string;
  value: React.ReactNode;
  icon: React.ReactNode;
  accent: string;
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
      </div>
    </div>
  </Card>
);

// Animated time-of-day icon for the greeting — sunrise in the morning,
// a bright sun in the afternoon, a crescent moon at night.
const GreetingIcon = ({ period }: { period: "morning" | "afternoon" | "evening" }) => {
  if (period === "evening") {
    return (
      <span className="greet-icon" aria-hidden="true">
        <svg width="34" height="34" viewBox="0 0 40 40" fill="none" xmlns="http://www.w3.org/2000/svg">
          <path
            className="greet-moon"
            d="M28.5 24.8A11.2 11.2 0 0 1 15 9.4a0.85 0.85 0 0 0-1.1-1.06A13 13 0 1 0 29.6 25.9a0.85 0.85 0 0 0-1.1-1.1z"
            fill="#c7d2fe"
          />
          <circle className="greet-star s1" cx="30" cy="9" r="1.5" fill="#fde68a" />
          <circle className="greet-star s2" cx="33.5" cy="15" r="1" fill="#fde68a" />
          <circle className="greet-star s3" cx="25.5" cy="5.5" r="0.9" fill="#fde68a" />
        </svg>
      </span>
    );
  }
  if (period === "morning") {
    return (
      <span className="greet-icon" aria-hidden="true">
        <svg width="34" height="34" viewBox="0 0 40 40" fill="none" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <linearGradient id="sunriseGrad" x1="20" y1="13" x2="20" y2="27" gradientUnits="userSpaceOnUse">
              <stop stopColor="#ffd166" />
              <stop offset="1" stopColor="#ff8c42" />
            </linearGradient>
          </defs>
          <g className="greet-sunrise-rays" stroke="#ffb703" strokeWidth="1.7" strokeLinecap="round">
            <line x1="20" y1="3.5" x2="20" y2="8.5" />
            <line x1="8.5" y1="9" x2="12" y2="12.5" />
            <line x1="31.5" y1="9" x2="28" y2="12.5" />
            <line x1="4.5" y1="20.5" x2="9" y2="20.5" />
            <line x1="35.5" y1="20.5" x2="31" y2="20.5" />
          </g>
          <path className="greet-sunrise-sun" d="M11 26.5a9 9 0 0 1 18 0z" fill="url(#sunriseGrad)" />
          <line x1="5" y1="29" x2="35" y2="29" stroke="#ffb703" strokeWidth="2.2" strokeLinecap="round" />
        </svg>
      </span>
    );
  }
  // afternoon
  return (
    <span className="greet-icon" aria-hidden="true">
      <svg width="34" height="34" viewBox="0 0 40 40" fill="none" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <radialGradient id="sunGrad" cx="0.5" cy="0.45" r="0.55">
            <stop stopColor="#ffe08a" />
            <stop offset="1" stopColor="#f59e0b" />
          </radialGradient>
        </defs>
        <g className="greet-sun-rays" stroke="#f6a609" strokeWidth="1.9" strokeLinecap="round">
          <line x1="20" y1="2.5" x2="20" y2="7.5" />
          <line x1="20" y1="32.5" x2="20" y2="37.5" />
          <line x1="2.5" y1="20" x2="7.5" y2="20" />
          <line x1="32.5" y1="20" x2="37.5" y2="20" />
          <line x1="7.8" y1="7.8" x2="11.3" y2="11.3" />
          <line x1="28.7" y1="28.7" x2="32.2" y2="32.2" />
          <line x1="32.2" y1="7.8" x2="28.7" y2="11.3" />
          <line x1="11.3" y1="28.7" x2="7.8" y2="32.2" />
        </g>
        <circle className="greet-sun-core" cx="20" cy="20" r="8" fill="url(#sunGrad)" />
      </svg>
    </span>
  );
};

export const Dashboard = () => {
  const navigate = useNavigate();
  const { data: identity } = useGetIdentity<{ name?: string; email?: string }>();
  const firstName = (identity?.name || identity?.email || "there").split(/[\s@]/)[0];
  const hour = dayjs().hour();
  const period: "morning" | "afternoon" | "evening" =
    hour < 12 ? "morning" : hour < 17 ? "afternoon" : "evening";
  const greeting =
    period === "morning"
      ? "Good morning"
      : period === "afternoon"
        ? "Good afternoon"
        : "Good evening";

  const { result: dealsResult, query: dealsQuery } = useList({
    resource: "crm_deals",
    pagination: { pageSize: 500 },
  });
  const { result: actsResult } = useList({
    resource: "crm_activities",
    pagination: { pageSize: 500 },
  });
  const { result: orgsResult } = useList({
    resource: "crm_organizations",
    pagination: { pageSize: 1 },
  });

  const dealsLoading = dealsQuery.isLoading;
  const deals = (dealsResult?.data as any[]) || [];
  const activities = (actsResult?.data as any[]) || [];

  if (dealsQuery.isError) {
    return (
      <div style={{ padding: 24 }}>
        <Title level={3} style={{ marginBottom: 16 }}>
          Overview
        </Title>
        <ErrorState error={dealsQuery.error} onRetry={() => dealsQuery.refetch()} />
      </div>
    );
  }

  const openDeals = deals.filter((d) => d.status === "open");
  const pipelineValue = openDeals.reduce((s, d) => s + Number(d.value || 0), 0);

  const startOfMonth = dayjs().startOf("month");
  const wonThisMonth = deals.filter(
    (d) =>
      d.status === "won" &&
      (d.closed_at || d.updated_at) &&
      dayjs(d.closed_at || d.updated_at).isAfter(startOfMonth),
  );
  const wonValue = wonThisMonth.reduce((s, d) => s + Number(d.value || 0), 0);

  const openActivities = activities.filter((a) => !a.done);
  const upcoming = [...openActivities]
    .filter((a) => a.due_date)
    .sort((a, b) => dayjs(a.due_date).valueOf() - dayjs(b.due_date).valueOf())
    .slice(0, 6);

  // Pipeline by stage (open deals only)
  const openStages = DEAL_STAGES.filter((s) => s.value !== "won" && s.value !== "lost");
  const byStage = openStages.map((s) => {
    const items = openDeals.filter((d) => d.stage === s.value);
    return {
      ...s,
      count: items.length,
      value: items.reduce((sum, d) => sum + Number(d.value || 0), 0),
    };
  });
  const maxStageValue = Math.max(1, ...byStage.map((s) => s.value));

  const recentDeals = [...deals]
    .sort((a, b) => dayjs(b.created_at).valueOf() - dayjs(a.created_at).valueOf())
    .slice(0, 5);

  return (
    <div style={{ padding: 24 }}>
      <Title level={3} style={{ marginBottom: 4, textTransform: "capitalize" }}>
        {greeting}, {firstName} <GreetingIcon period={period} />
      </Title>
      <Text type="secondary">Here's your sales pipeline at a glance</Text>

      <Row gutter={[16, 16]} style={{ marginTop: 20 }}>
        <Col xs={12} lg={6}>
          <StatCard
            title="Open deals"
            value={openDeals.length}
            icon={<FundOutlined />}
            accent="#3758f9"
          />
        </Col>
        <Col xs={12} lg={6}>
          <StatCard
            title="Pipeline value"
            value={formatMoney(pipelineValue)}
            icon={<RiseOutlined />}
            accent="#0ca678"
          />
        </Col>
        <Col xs={12} lg={6}>
          <StatCard
            title="Won this month"
            value={formatMoney(wonValue)}
            icon={<TrophyOutlined />}
            accent="#f08c00"
          />
        </Col>
        <Col xs={12} lg={6}>
          <StatCard
            title="Open tasks"
            value={openActivities.length}
            icon={<CarryOutOutlined />}
            accent="#7048e8"
          />
        </Col>
      </Row>

      <Row gutter={[16, 16]} style={{ marginTop: 4 }}>
        <Col xs={24} lg={14}>
          <Card
            title="Pipeline by stage"
            loading={dealsLoading}
            extra={<a onClick={() => navigate("/deals")}>View board →</a>}
          >
            {openDeals.length === 0 ? (
              <Empty description="No open deals yet" />
            ) : (
              <Space direction="vertical" style={{ width: "100%" }} size={16}>
                {byStage.map((s) => (
                  <div key={s.value}>
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        marginBottom: 6,
                      }}
                    >
                      <Text strong>
                        <Tag color={stageColor(s.value)} style={{ borderRadius: 999 }}>
                          {s.label}
                        </Tag>
                        <Text type="secondary">{s.count} deals</Text>
                      </Text>
                      <Text strong>{formatMoney(s.value)}</Text>
                    </div>
                    <Progress
                      percent={Math.round((s.value / maxStageValue) * 100)}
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
                      <StatusPill key="s" value={d.stage} options={DEAL_STAGES} />,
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
