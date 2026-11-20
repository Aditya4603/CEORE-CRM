import { useList } from "@refinedev/core";
import { Row, Col, Card, Statistic, Alert, Tag, Typography, Empty } from "antd";
import { LinkOutlined, DisconnectOutlined } from "@ant-design/icons";
import { formatMoney } from "../pages/options";

const { Text } = Typography;

// "Sales + finance together" view for a company.
// Sales numbers are REAL (rolled up from this CRM's deals).
// Tally finance (revenue booked, receivables) is pulled from the C-ORE
// boardroom once this company is linked to its Tally customer — until that
// backend link is configured we show the link status, never fake numbers.
export function CompanyFinance({
  organizationId,
  tallyPartyName,
}: {
  organizationId?: string;
  tallyPartyName?: string | null;
}) {
  const { result } = useList({
    resource: "crm_deals",
    filters: [{ field: "organization_id", operator: "eq", value: organizationId || "" }],
    pagination: { pageSize: 500 },
    queryOptions: { enabled: !!organizationId },
  });

  const deals = (result?.data as any[]) || [];
  const won = deals.filter((d) => d.status === "won");
  const open = deals.filter((d) => d.status === "open");
  const wonValue = won.reduce((s, d) => s + Number(d.value || 0), 0);
  const openValue = open.reduce((s, d) => s + Number(d.value || 0), 0);

  const linked = !!(tallyPartyName && tallyPartyName.trim());

  return (
    <div>
      {linked ? (
        <Alert
          type="success"
          showIcon
          icon={<LinkOutlined />}
          style={{ marginBottom: 16 }}
          message={
            <span>
              Linked to Tally customer <Tag color="blue">{tallyPartyName}</Tag>
            </span>
          }
          description="This company is matched to its Tally ledger. Finance figures below are pulled from your C-ORE boardroom once the connection is live."
        />
      ) : (
        <Alert
          type="warning"
          showIcon
          icon={<DisconnectOutlined />}
          style={{ marginBottom: 16 }}
          message="Not linked to Tally"
          description="Add the exact Tally ledger / party name in the company's details to connect its finance data from the C-ORE boardroom."
        />
      )}

      <Text type="secondary" style={{ fontSize: 12, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.04em" }}>
        Sales (from this CRM)
      </Text>
      <Row gutter={[16, 16]} style={{ marginTop: 10, marginBottom: 20 }}>
        <Col xs={12} md={8}>
          <Card styles={{ body: { padding: 16 } }}>
            <Statistic title="Won business" value={formatMoney(wonValue)} />
            <Text type="secondary" style={{ fontSize: 12 }}>{won.length} won deals</Text>
          </Card>
        </Col>
        <Col xs={12} md={8}>
          <Card styles={{ body: { padding: 16 } }}>
            <Statistic title="Open pipeline" value={formatMoney(openValue)} />
            <Text type="secondary" style={{ fontSize: 12 }}>{open.length} open deals</Text>
          </Card>
        </Col>
        <Col xs={24} md={8}>
          <Card styles={{ body: { padding: 16 } }}>
            <Statistic title="Total deals" value={deals.length} />
            <Text type="secondary" style={{ fontSize: 12 }}>all time</Text>
          </Card>
        </Col>
      </Row>

      <Text type="secondary" style={{ fontSize: 12, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.04em" }}>
        Finance (from Tally · C-ORE boardroom)
      </Text>
      <Card style={{ marginTop: 10 }} styles={{ body: { padding: 16 } }}>
        <Empty
          image={Empty.PRESENTED_IMAGE_SIMPLE}
          description={
            linked
              ? "Revenue booked & outstanding receivables will appear here once the C-ORE boardroom finance connection is enabled for this account."
              : "Link this company to its Tally ledger to pull finance data here."
          }
        />
      </Card>
    </div>
  );
}
