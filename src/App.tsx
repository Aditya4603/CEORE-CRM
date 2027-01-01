import { Refine, Authenticated } from "@refinedev/core";
import { liveProvider } from "@refinedev/supabase";
import {
  ThemedLayout,
  ThemedSider,
  ThemedTitle,
  ErrorComponent,
  useNotificationProvider,
} from "@refinedev/antd";
import "@refinedev/antd/dist/reset.css";
import {
  DashboardOutlined,
  TeamOutlined,
  ContactsOutlined,
  FundOutlined,
  CarryOutOutlined,
  FunnelPlotOutlined,
  SettingOutlined,
  AimOutlined,
} from "@ant-design/icons";
import { ConfigProvider, App as AntdApp } from "antd";
import { BrowserRouter, Routes, Route, Outlet, Navigate } from "react-router";
import routerBindings, {
  NavigateToResource,
  CatchAllNavigate,
} from "@refinedev/react-router";

import { supabaseClient } from "./supabaseClient";
import { authProvider } from "./authProvider";
import { dataProvider } from "./providers/dataProvider";
import { coreTheme } from "./theme";
import { Header } from "./components/Header";
import { ErrorBoundary } from "./components/feedback";
import { AGENT_NAME } from "./components/finderApi";
import {
  Dashboard,
  Login,
  Register,
  OrganizationList,
  OrganizationCreate,
  OrganizationEdit,
  OrganizationShow,
  ContactList,
  ContactCreate,
  ContactEdit,
  ContactShow,
  DealList,
  DealCreate,
  DealEdit,
  DealShow,
  LeadList,
  LeadCreate,
  LeadEdit,
  LeadShow,
  RecordImport,
  LeadWebhook,
  LeadFinder,
  Tasks,
  ActivityCreate,
  ActivityEdit,
  ActivityShow,
  SettingsHome,
  LayoutEditor,
  PipelinesSettings,
  AuditLog,
  Join,
  UsersSettings,
  WebForms,
  WebFormEditor,
  Workflows,
  WorkflowEditor,
} from "./pages";

// CRM brand mark — two people + a growth arrow (relationships + growth),
// so the logo reads as a CRM rather than Refine's default placeholder.
const CrmMark = () => (
  <svg
    width="30"
    height="30"
    viewBox="0 0 40 40"
    xmlns="http://www.w3.org/2000/svg"
    style={{ flex: "0 0 auto" }}
  >
    <defs>
      <linearGradient id="crmMark" x1="4" y1="36" x2="36" y2="4" gradientUnits="userSpaceOnUse">
        <stop stopColor="#4263eb" />
        <stop offset="1" stopColor="#22c3d6" />
      </linearGradient>
    </defs>
    <circle cx="26.5" cy="12" r="4" fill="url(#crmMark)" opacity="0.8" />
    <path d="M20 24.5c0-3.8 2.9-6.1 6.5-6.1s6.5 2.3 6.5 6.1z" fill="url(#crmMark)" opacity="0.8" />
    <circle cx="15" cy="14" r="5" fill="url(#crmMark)" />
    <path d="M5.5 29c0-5 4.3-7.7 9.5-7.7s9.5 2.7 9.5 7.7z" fill="url(#crmMark)" />
    <path d="M25 33 L34.5 23.5" stroke="url(#crmMark)" strokeWidth="2.8" strokeLinecap="round" />
    <path
      d="M28.6 23.2 L34.8 23.2 L34.8 29.4"
      stroke="url(#crmMark)"
      strokeWidth="2.8"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

const CoreTitle = (props: any) => (
  <ThemedTitle {...props} icon={<CrmMark />} text="CEORE-CRM" />
);

// Menu without Logout: that lives in the profile menu (top right).
const CoreSider = (props: any) => (
  <ThemedSider {...props} render={({ items }) => <>{items}</>} />
);

const resource = (name: string, path: string, label: string, icon: React.ReactNode) => ({
  name,
  list: `/${path}`,
  create: `/${path}/create`,
  edit: `/${path}/edit/:id`,
  show: `/${path}/show/:id`,
  meta: { label, canDelete: true, icon },
});

function App() {
  return (
    <BrowserRouter>
      <ConfigProvider theme={coreTheme}>
        <AntdApp>
          <Refine
            dataProvider={dataProvider}
            liveProvider={liveProvider(supabaseClient)}
            authProvider={authProvider}
            routerProvider={routerBindings}
            notificationProvider={useNotificationProvider}
            resources={[
              {
                name: "dashboard",
                list: "/",
                meta: { label: "Dashboard", icon: <DashboardOutlined /> },
              },
              {
                name: "agent",
                list: "/agent",
                meta: { label: AGENT_NAME, icon: <AimOutlined /> },
              },
              resource("crm_leads", "leads", "Leads", <FunnelPlotOutlined />),
              resource("crm_organizations", "organizations", "Companies", <TeamOutlined />),
              resource("crm_contacts", "contacts", "Contacts", <ContactsOutlined />),
              resource("crm_deals", "deals", "Deals", <FundOutlined />),
              resource("crm_activities", "activities", "Activities", <CarryOutOutlined />),
              {
                name: "settings",
                list: "/settings",
                meta: { label: "Settings", icon: <SettingOutlined /> },
              },
            ]}
            options={{ syncWithLocation: true, warnWhenUnsavedChanges: true }}
          >
            <Routes>
              <Route path="/join" element={<Join />} />
              <Route
                element={
                  <Authenticated
                    key="authenticated"
                    fallback={<CatchAllNavigate to="/login" />}
                  >
                    <ThemedLayout Title={CoreTitle} Header={Header} Sider={CoreSider}>
                      <ErrorBoundary>
                        <Outlet />
                      </ErrorBoundary>
                    </ThemedLayout>
                  </Authenticated>
                }
              >
                <Route index element={<Dashboard />} />
                <Route path="/agent" element={<LeadFinder />} />

                <Route path="/leads">
                  <Route index element={<LeadList />} />
                  <Route path="create" element={<LeadCreate />} />
                  <Route path="import" element={<RecordImport key="leads" moduleApi="leads" />} />
                  <Route path="webhook" element={<LeadWebhook />} />
                  <Route path="find" element={<Navigate to="/agent" replace />} />
                  <Route path="edit/:id" element={<LeadEdit />} />
                  <Route path="show/:id" element={<LeadShow />} />
                </Route>

                <Route path="/tasks" element={<Navigate to="/activities" replace />} />

                <Route path="/organizations">
                  <Route index element={<OrganizationList />} />
                  <Route path="create" element={<OrganizationCreate />} />
                  <Route path="import" element={<RecordImport key="organizations" moduleApi="organizations" />} />
                  <Route path="edit/:id" element={<OrganizationEdit />} />
                  <Route path="show/:id" element={<OrganizationShow />} />
                </Route>

                <Route path="/contacts">
                  <Route index element={<ContactList />} />
                  <Route path="create" element={<ContactCreate />} />
                  <Route path="import" element={<RecordImport key="contacts" moduleApi="contacts" />} />
                  <Route path="edit/:id" element={<ContactEdit />} />
                  <Route path="show/:id" element={<ContactShow />} />
                </Route>

                <Route path="/deals">
                  <Route index element={<DealList />} />
                  <Route path="create" element={<DealCreate />} />
                  <Route path="import" element={<RecordImport key="deals" moduleApi="deals" />} />
                  <Route path="edit/:id" element={<DealEdit />} />
                  <Route path="show/:id" element={<DealShow />} />
                </Route>

                <Route path="/activities">
                  <Route index element={<Tasks />} />
                  <Route path="create" element={<ActivityCreate />} />
                  <Route path="edit/:id" element={<ActivityEdit />} />
                  <Route path="show/:id" element={<ActivityShow />} />
                </Route>

                <Route path="/settings">
                  <Route index element={<SettingsHome />} />
                  <Route path="modules/:api" element={<LayoutEditor />} />
                  <Route path="pipelines" element={<PipelinesSettings />} />
                  <Route path="audit-log" element={<AuditLog />} />
                  <Route path="users" element={<UsersSettings />} />
                  <Route path="forms" element={<WebForms />} />
                  <Route path="forms/:id" element={<WebFormEditor />} />
                  <Route path="workflows" element={<Workflows />} />
                  <Route path="workflows/:id" element={<WorkflowEditor />} />
                </Route>

                <Route path="*" element={<ErrorComponent />} />
              </Route>

              <Route
                element={
                  <Authenticated key="auth-pages" fallback={<Outlet />}>
                    <NavigateToResource resource="dashboard" />
                  </Authenticated>
                }
              >
                <Route path="/login" element={<Login />} />
                <Route path="/register" element={<Register />} />
              </Route>
            </Routes>
          </Refine>
        </AntdApp>
      </ConfigProvider>
    </BrowserRouter>
  );
}

export default App;
