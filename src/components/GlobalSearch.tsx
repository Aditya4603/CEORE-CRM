import { useState } from "react";
import { AutoComplete, Input, Typography } from "antd";
import { SearchOutlined } from "@ant-design/icons";
import { useList } from "@refinedev/core";
import { useNavigate } from "react-router";
import { EntityAvatar } from "./ui";
import { contactName } from "../pages/options";

const { Text } = Typography;

// A live global search across the three core record types. Typing queries
// Supabase (ilike) for each; selecting a result jumps to its detail page.
export const GlobalSearch = () => {
  const navigate = useNavigate();
  const [q, setQ] = useState("");
  const enabled = q.trim().length >= 2;

  const { result: orgs } = useList({
    resource: "crm_organizations",
    pagination: { pageSize: 5 },
    filters: [{ field: "name", operator: "contains", value: q }],
    queryOptions: { enabled },
  });
  const { result: contacts } = useList({
    resource: "crm_contacts",
    pagination: { pageSize: 5 },
    filters: [
      {
        operator: "or",
        value: [
          { field: "first_name", operator: "contains", value: q },
          { field: "last_name", operator: "contains", value: q },
        ],
      },
    ],
    queryOptions: { enabled },
  });
  const { result: deals } = useList({
    resource: "crm_deals",
    pagination: { pageSize: 5 },
    filters: [{ field: "name", operator: "contains", value: q }],
    queryOptions: { enabled },
  });

  const row = (name: string, sub: string, square = false) => (
    <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "2px 0" }}>
      <EntityAvatar name={name} size={28} square={square} />
      <div style={{ minWidth: 0 }}>
        <div style={{ fontWeight: 600, color: "#1a1f2e", lineHeight: 1.2 }}>{name}</div>
        <Text type="secondary" style={{ fontSize: 11.5 }}>
          {sub}
        </Text>
      </div>
    </div>
  );

  const group = (label: string, items: any[]) =>
    items.length
      ? [
          {
            label: (
              <Text style={{ fontSize: 11, fontWeight: 700, letterSpacing: "0.05em", color: "#9aa0ad" }}>
                {label.toUpperCase()}
              </Text>
            ),
            options: items,
          },
        ]
      : [];

  const options = enabled
    ? [
        ...group(
          "Companies",
          ((orgs?.data as any[]) || []).map((o) => ({
            value: `organizations:${o.id}`,
            label: row(o.name || "—", "Company"),
          })),
        ),
        ...group(
          "Contacts",
          ((contacts?.data as any[]) || []).map((c) => ({
            value: `contacts:${c.id}`,
            label: row(contactName(c) || "—", c.email || "Contact"),
          })),
        ),
        ...group(
          "Deals",
          ((deals?.data as any[]) || []).map((d) => ({
            value: `deals:${d.id}`,
            label: row(d.name || "—", "Deal", true),
          })),
        ),
      ]
    : [];

  return (
    <AutoComplete
      value={q}
      options={options}
      onChange={setQ}
      onSelect={(val: string) => {
        const [resource, id] = val.split(":");
        navigate(`/${resource}/show/${id}`);
        setQ("");
      }}
      popupMatchSelectWidth={360}
      style={{ width: "100%", maxWidth: 420 }}
      notFoundContent={enabled ? "No matches" : null}
    >
      <Input
        size="large"
        allowClear
        prefix={<SearchOutlined style={{ color: "#9aa0ad" }} />}
        placeholder="Search companies, contacts, deals…"
        style={{ borderRadius: 999, background: "#f5f7fb" }}
        variant="filled"
      />
    </AutoComplete>
  );
};
