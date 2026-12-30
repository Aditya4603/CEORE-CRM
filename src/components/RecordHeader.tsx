import { Card, Space, Typography } from "antd";
import { EntityAvatar } from "./ui";

const { Title, Text } = Typography;

export function RecordHeader({
  name,
  subtitle,
  square = false,
  meta,
  actions,
  tags,
}: {
  name?: string;
  subtitle?: React.ReactNode;
  square?: boolean;
  meta?: { icon: React.ReactNode; value: React.ReactNode }[];
  actions?: React.ReactNode;
  tags?: React.ReactNode;
}) {
  return (
    <Card styles={{ body: { padding: 20 } }} style={{ marginBottom: 16 }}>
      <div style={{ display: "flex", alignItems: "flex-start", gap: 16, flexWrap: "wrap" }}>
        <EntityAvatar name={name} size={56} square={square} />
        <div style={{ flex: 1, minWidth: 200 }}>
          <Title level={4} style={{ margin: 0 }}>
            {name || "—"}
          </Title>
          {subtitle ? <Text type="secondary">{subtitle}</Text> : null}
          {meta && meta.length ? (
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                gap: 18,
                marginTop: 14,
              }}
            >
              {meta
                .filter((m) => m.value)
                .map((m, i) => (
                  <Space key={i} size={6} style={{ color: "#55596b" }}>
                    <span style={{ color: "#868e96" }}>{m.icon}</span>
                    <Text>{m.value}</Text>
                  </Space>
                ))}
            </div>
          ) : null}
          {tags}
        </div>
        {actions ? <Space>{actions}</Space> : null}
      </div>
    </Card>
  );
}
