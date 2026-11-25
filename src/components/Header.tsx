import { Layout, Dropdown, Button, Space, Typography, Badge } from "antd";
import {
  PlusOutlined,
  DownOutlined,
  TeamOutlined,
  ContactsOutlined,
  FundOutlined,
  CarryOutOutlined,
  FunnelPlotOutlined,
  LogoutOutlined,
  BellOutlined,
} from "@ant-design/icons";
import { useGetIdentity, useLogout } from "@refinedev/core";
import { useNavigate } from "react-router";
import { EntityAvatar } from "./ui";
import { GlobalSearch } from "./GlobalSearch";

const { Text } = Typography;

export const Header = () => {
  const navigate = useNavigate();
  const { mutate: logout } = useLogout();
  const { data: identity } = useGetIdentity<{ name?: string; email?: string }>();

  const newItems = [
    { key: "l", icon: <FunnelPlotOutlined />, label: "Lead", path: "/leads/create" },
    { key: "o", icon: <TeamOutlined />, label: "Company", path: "/organizations/create" },
    { key: "c", icon: <ContactsOutlined />, label: "Contact", path: "/contacts/create" },
    { key: "d", icon: <FundOutlined />, label: "Deal", path: "/deals/create" },
    { key: "a", icon: <CarryOutOutlined />, label: "Activity", path: "/activities/create" },
  ];

  const displayName = identity?.name || identity?.email || "Account";

  return (
    <Layout.Header
      style={{
        position: "sticky",
        top: 0,
        zIndex: 10,
        height: 64,
        padding: "0 24px",
        background: "#ffffff",
        borderBottom: "1px solid #eef0f6",
        display: "flex",
        alignItems: "center",
        gap: 16,
      }}
    >
      {/* Global search — grows to fill the left side */}
      <div style={{ flex: 1, display: "flex", minWidth: 0 }}>
        <GlobalSearch />
      </div>

      <Dropdown
        trigger={["click"]}
        menu={{
          items: newItems.map((i) => ({ key: i.key, icon: i.icon, label: i.label })),
          onClick: ({ key }) => {
            const item = newItems.find((i) => i.key === key);
            if (item) navigate(item.path);
          },
        }}
      >
        <Button type="primary" icon={<PlusOutlined />}>
          <Space size={6}>
            New
            <DownOutlined style={{ fontSize: 10 }} />
          </Space>
        </Button>
      </Dropdown>

      <Badge dot offset={[-4, 4]} color="#e8590c">
        <Button
          type="text"
          shape="circle"
          icon={<BellOutlined style={{ fontSize: 18, color: "#55596b" }} />}
        />
      </Badge>

      <div style={{ width: 1, height: 28, background: "#eef0f6" }} />

      <Dropdown
        trigger={["click"]}
        menu={{
          items: [
            {
              key: "who",
              label: (
                <div style={{ padding: "2px 2px 6px" }}>
                  <div style={{ fontWeight: 600, color: "#101322" }}>{displayName}</div>
                  <Text type="secondary" style={{ fontSize: 12 }}>
                    {identity?.email || ""}
                  </Text>
                </div>
              ),
              disabled: true,
            },
            { type: "divider" },
            {
              key: "logout",
              icon: <LogoutOutlined />,
              label: "Log out",
              onClick: () => logout(),
            },
          ],
        }}
      >
        <Space style={{ cursor: "pointer" }} size={10}>
          <EntityAvatar name={displayName} size={34} />
          <div style={{ lineHeight: 1.2 }} className="crm-header-who">
            <div style={{ fontWeight: 600, color: "#101322", fontSize: 13.5 }}>
              {displayName}
            </div>
            <Text type="secondary" style={{ fontSize: 11.5 }}>
              CEORE CRM
            </Text>
          </div>
          <DownOutlined style={{ fontSize: 10, color: "#9aa0ad" }} />
        </Space>
      </Dropdown>
    </Layout.Header>
  );
};
