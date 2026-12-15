import { Layout, Dropdown, Button, Space, Typography, Badge, Popover, Empty, Grid } from "antd";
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
  MenuOutlined,
} from "@ant-design/icons";
import { useThemedLayoutContext } from "@refinedev/antd";
import { useGetIdentity, useList, useLogout } from "@refinedev/core";
import { useNavigate } from "react-router";
import { useState } from "react";
import dayjs from "dayjs";
import { EntityAvatar } from "./ui";
import { GlobalSearch } from "./GlobalSearch";
import { FollowUpAlerts } from "./followUps";

const { Text } = Typography;

// Bell = my open tasks that are overdue or due today (nothing else, no fake dot).
const NotificationBell = ({ userId }: { userId?: string }) => {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const { result, query } = useList({
    resource: "crm_activities",
    filters: [
      { field: "done", operator: "eq", value: false },
      { field: "owner_id", operator: "eq", value: userId },
      { field: "due_date", operator: "lte", value: dayjs().endOf("day").toISOString() },
    ],
    sorters: [{ field: "due_date", order: "asc" }],
    pagination: { pageSize: 8 },
    queryOptions: { enabled: !!userId, refetchInterval: 60_000 },
  });
  const items = (result?.data as any[]) || [];
  const total = result?.total ?? 0;
  const go = (path: string) => {
    setOpen(false);
    navigate(path);
  };
  const content = (
    <div style={{ width: "min(300px, calc(100vw - 145px))" }}>
      {query.isLoading ? (
        <Text type="secondary">Loading…</Text>
      ) : items.length === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="You're all caught up" style={{ margin: "8px 0" }} />
      ) : (
        <div style={{ display: "flex", flexDirection: "column" }}>
          {items.map((a) => {
            const overdue = dayjs(a.due_date).isBefore(dayjs().startOf("day"));
            return (
              <a key={a.id} onClick={() => go(`/activities/show/${a.id}`)}
                style={{ padding: "8px 4px", borderBottom: "1px solid #f1f3f5", color: "#101322" }}>
                <div style={{ fontWeight: 600 }}>{a.subject || a.type || "Task"}</div>
                <Text style={{ fontSize: 12 }} type={overdue ? "danger" : "secondary"}>
                  {overdue ? "Overdue · " : "Due today · "}
                  {dayjs(a.due_date).format("DD MMM, HH:mm")}
                </Text>
              </a>
            );
          })}
        </div>
      )}
      <div style={{ textAlign: "right", marginTop: 8 }}>
        <a onClick={() => go("/activities")}>All activities →</a>
      </div>
    </div>
  );
  return (
    <Popover trigger="click" placement="bottomRight" open={open} onOpenChange={setOpen}
      title={total ? `${total} task${total === 1 ? " needs" : "s need"} attention` : "Notifications"} content={content}>
      <Badge count={total} size="small" offset={[-4, 4]} color="#e8590c">
        <Button type="text" shape="circle" aria-label="Notifications"
          icon={<BellOutlined style={{ fontSize: 18, color: "#55596b" }} />} />
      </Badge>
    </Popover>
  );
};

export const Header = () => {
  const navigate = useNavigate();
  const { mutate: logout } = useLogout();
  const { setMobileSiderOpen } = useThemedLayoutContext();
  const menuInDrawer = Grid.useBreakpoint().lg === false; // same rule as the sidebar
  const { data: identity } = useGetIdentity<{ id?: string; name?: string; email?: string }>();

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
      className="crm-header"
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
      {menuInDrawer ? (
        <Button type="text" aria-label="Open menu" icon={<MenuOutlined />} onClick={() => setMobileSiderOpen(true)} />
      ) : null}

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
        <Button type="primary" icon={<PlusOutlined />} aria-label="New" className="crm-header-new">
          <Space size={6} className="crm-hide-phone">
            New
            <DownOutlined style={{ fontSize: 10 }} />
          </Space>
        </Button>
      </Dropdown>

      <NotificationBell userId={identity?.id} />
      <FollowUpAlerts userId={identity?.id} />

      <div className="crm-hide-phone" style={{ width: 1, height: 28, background: "#eef0f6" }} />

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
            <Text type="secondary" ellipsis style={{ fontSize: 11.5, maxWidth: 190 }}>
              {identity?.email || "CEORE CRM"}
            </Text>
          </div>
          <DownOutlined className="crm-hide-phone" style={{ fontSize: 10, color: "#9aa0ad" }} />
        </Space>
      </Dropdown>
    </Layout.Header>
  );
};
