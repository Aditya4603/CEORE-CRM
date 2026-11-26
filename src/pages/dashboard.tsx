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

export const Dashboard = () => {
  const navigate = useNavigate();
  const { data: identity } = useGetIdentity<{ name?: string; email?: string }>();
  const firstName = (identity?.name || identity?.email || "there").split(/[\s@]/)[0];
  const hour = dayjs().hour();
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";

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
      <div className="crm-welcome">
        <span className="crm-eyebrow">{greeting}</span>
        <Title level={2} style={{ margin: "2px 0 4px", textTransform: "capitalize" }}>
          Welcome back, {firstName}
        </Title>
        <Text type="secondary">Here's your sales pipeline at a glance</Text>
      </div>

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
