import { Avatar, Tag, Typography } from "antd";
import { formatMoney, labelFor, stageColor } from "../pages/options";

const { Text } = Typography;

// Deterministic, pleasant avatar color from a seed string.
const AVATAR_COLORS = [
  "#3758f9",
  "#7048e8",
  "#0ca678",
  "#e8590c",
  "#1098ad",
  "#d6336c",
  "#5c7cfa",
  "#f08c00",
  "#2b8a3e",
  "#9c36b5",
];

export function seedColor(seed?: string) {
  const s = seed || "?";
  let hash = 0;
  for (let i = 0; i < s.length; i++) hash = (hash * 31 + s.charCodeAt(i)) >>> 0;
  return AVATAR_COLORS[hash % AVATAR_COLORS.length];
}

export function initials(name?: string) {
  const parts = (name || "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function EntityAvatar({
  name,
  size = 34,
  square = false,
}: {
  name?: string;
  size?: number;
  square?: boolean;
}) {
  return (
    <Avatar
      size={size}
      shape={square ? "square" : "circle"}
      style={{
        backgroundColor: seedColor(name),
        color: "#fff",
        fontWeight: 600,
        fontSize: Math.round(size * 0.4),
        flex: "0 0 auto",
      }}
    >
      {initials(name)}
    </Avatar>
  );
}

// Name cell with avatar + optional subtitle (used across list views).
export function NameCell({
  name,
  subtitle,
  square = false,
}: {
  name?: string;
  subtitle?: React.ReactNode;
  square?: boolean;
}) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
      <EntityAvatar name={name} square={square} />
      <div style={{ minWidth: 0 }}>
        <div style={{ fontWeight: 600, color: "#101322", lineHeight: 1.3 }}>
          {name || "—"}
        </div>
        {subtitle ? (
          <Text type="secondary" style={{ fontSize: 12 }}>
            {subtitle}
          </Text>
        ) : null}
      </div>
    </div>
  );
}

export function StatusPill({
  value,
  options,
}: {
  value?: string;
  options: { label: string; value: string }[];
}) {
  return (
    <Tag
      color={stageColor(value)}
      style={{ borderRadius: 999, paddingInline: 10, fontWeight: 500, border: "none" }}
    >
      {labelFor(options, value)}
    </Tag>
  );
}

export function Money({ value, currency }: { value?: number | string; currency?: string }) {
  return <span style={{ fontVariantNumeric: "tabular-nums" }}>{formatMoney(value, currency)}</span>;
}
