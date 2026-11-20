import { Layout, Dropdown, Button, Space, Avatar, Typography } from "antd";
import {
  PlusOutlined,
  DownOutlined,
  TeamOutlined,
  ContactsOutlined,
  FundOutlined,
  CarryOutOutlined,
  LogoutOutlined,
} from "@ant-design/icons";
import { useGetIdentity, useLogout } from "@refinedev/core";
import { useNavigate } from "react-router";
import { EntityAvatar } from "./ui";

const { Text } = Typography;

export const Header = () => {
  const navigate = useNavigate();
  const { mutate: logout } = useLogout();
  const { data: identity } = useGetIdentity<{ name?: string; email?: string }>();

  const newItems = [
    { key: "o", icon: <TeamOutlined />, label: "Company", path: "/organizations/create" },
    { key: "c", icon: <ContactsOutlined />, label: "Contact", path: "/contacts/create" },
    { key: "d", icon: <FundOutlined />, label: "Deal", path: "/deals/create" },
    { key: "a", icon: <CarryOutOutlined />, label: "Activity", path: "/activities/create" },
  ];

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
        justifyContent: "flex-end",
        gap: 16,
      }}
    >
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
          <Space>
            New
            <DownOutlined style={{ fontSize: 10 }} />
          </Space>
        </Button>
      </Dropdown>

      <Dropdown
        trigger={["click"]}
        menu={{
          items: [
            {
              key: "logout",
              icon: <LogoutOutlined />,
              label: "Log out",
              onClick: () => logout(),
            },
          ],
        }}
      >
        <Space style={{ cursor: "pointer" }}>
          <EntityAvatar name={identity?.name || identity?.email} size={32} />
          <Text strong style={{ color: "#101322" }}>
            {identity?.name || identity?.email || "Account"}
          </Text>
        </Space>
      </Dropdown>
    </Layout.Header>
  );
};
