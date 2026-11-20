import { Refine, Authenticated } from "@refinedev/core";
import { liveProvider } from "@refinedev/supabase";
import {
  ThemedLayout,
  ThemedTitle,
  ErrorComponent,
  AuthPage,
  useNotificationProvider,
} from "@refinedev/antd";
import "@refinedev/antd/dist/reset.css";
import {
  DashboardOutlined,
  TeamOutlined,
  ContactsOutlined,
  FundOutlined,
  CarryOutOutlined,
} from "@ant-design/icons";
import { ConfigProvider, App as AntdApp } from "antd";
import { BrowserRouter, Routes, Route, Outlet } from "react-router";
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
import {
  Dashboard,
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
  ActivityList,
  ActivityCreate,
  ActivityEdit,
  ActivityShow,
} from "./pages";

// CRM brand mark — a rounded tile in the brand colour with a contacts glyph,
// so the logo reads as a CRM rather than Refine's default placeholder.
const CrmMark = () => (
  <div
    style={{
      width: 30,
      height: 30,
      borderRadius: 9,
      background: "linear-gradient(135deg, #3758f9 0%, #5c7cfa 100%)",
      display: "grid",
      placeItems: "center",
      color: "#fff",
      boxShadow: "0 2px 6px rgba(55,88,249,0.35)",
      flex: "0 0 auto",
    }}
  >
    <ContactsOutlined style={{ fontSize: 17 }} />
  </div>
);

const CoreTitle = (props: any) => (
  <ThemedTitle {...props} icon={<CrmMark />} text="C-ORE CRM" />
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
              resource("crm_organizations", "organizations", "Companies", <TeamOutlined />),
              resource("crm_contacts", "contacts", "Contacts", <ContactsOutlined />),
              resource("crm_deals", "deals", "Deals", <FundOutlined />),
              resource("crm_activities", "activities", "Activities", <CarryOutOutlined />),
            ]}
            options={{ syncWithLocation: true, warnWhenUnsavedChanges: true }}
          >
            <Routes>
              <Route
                element={
                  <Authenticated
                    key="authenticated"
                    fallback={<CatchAllNavigate to="/login" />}
                  >
                    <ThemedLayout Title={CoreTitle} Header={Header}>
                      <ErrorBoundary>
                        <Outlet />
                      </ErrorBoundary>
                    </ThemedLayout>
                  </Authenticated>
                }
              >
                <Route index element={<Dashboard />} />

                <Route path="/organizations">
                  <Route index element={<OrganizationList />} />
                  <Route path="create" element={<OrganizationCreate />} />
                  <Route path="edit/:id" element={<OrganizationEdit />} />
                  <Route path="show/:id" element={<OrganizationShow />} />
                </Route>

                <Route path="/contacts">
                  <Route index element={<ContactList />} />
                  <Route path="create" element={<ContactCreate />} />
                  <Route path="edit/:id" element={<ContactEdit />} />
                  <Route path="show/:id" element={<ContactShow />} />
                </Route>

                <Route path="/deals">
                  <Route index element={<DealList />} />
                  <Route path="create" element={<DealCreate />} />
                  <Route path="edit/:id" element={<DealEdit />} />
                  <Route path="show/:id" element={<DealShow />} />
                </Route>

                <Route path="/activities">
                  <Route index element={<ActivityList />} />
                  <Route path="create" element={<ActivityCreate />} />
                  <Route path="edit/:id" element={<ActivityEdit />} />
                  <Route path="show/:id" element={<ActivityShow />} />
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
                <Route
                  path="/login"
                  element={
                    <AuthPage
                      type="login"
                      title={<CoreTitle collapsed={false} />}
                      forgotPasswordLink={false}
                    />
                  }
                />
                <Route
                  path="/register"
                  element={
                    <AuthPage
                      type="register"
                      title={<CoreTitle collapsed={false} />}
                    />
                  }
                />
              </Route>
            </Routes>
          </Refine>
        </AntdApp>
      </ConfigProvider>
    </BrowserRouter>
  );
}

export default App;
