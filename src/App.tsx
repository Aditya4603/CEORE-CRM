import { Refine, Authenticated } from "@refinedev/core";
import { dataProvider, liveProvider } from "@refinedev/supabase";
import {
  ThemedLayout,
  ErrorComponent,
  AuthPage,
  useNotificationProvider,
  RefineThemes,
} from "@refinedev/antd";
import "@refinedev/antd/dist/reset.css";
import { ConfigProvider, App as AntdApp } from "antd";
import { BrowserRouter, Routes, Route, Outlet } from "react-router";
import routerBindings, {
  NavigateToResource,
  CatchAllNavigate,
} from "@refinedev/react-router";
import { AntdInferencer } from "@refinedev/inferencer/antd";

import { supabaseClient } from "./supabaseClient";
import { authProvider } from "./authProvider";

const resource = (name: string, path: string, label: string) => ({
  name,
  list: `/${path}`,
  create: `/${path}/create`,
  edit: `/${path}/edit/:id`,
  show: `/${path}/show/:id`,
  meta: { label, canDelete: true },
});

function App() {
  return (
    <BrowserRouter>
      <ConfigProvider theme={RefineThemes.Blue}>
        <AntdApp>
          <Refine
            dataProvider={dataProvider(supabaseClient)}
            liveProvider={liveProvider(supabaseClient)}
            authProvider={authProvider}
            routerProvider={routerBindings}
            notificationProvider={useNotificationProvider}
            resources={[
              resource("crm_organizations", "organizations", "Companies"),
              resource("crm_contacts", "contacts", "Contacts"),
              resource("crm_deals", "deals", "Deals"),
              resource("crm_activities", "activities", "Activities"),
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
                    <ThemedLayout
                      Title={() => (
                        <strong style={{ padding: "0 12px", fontSize: 16 }}>
                          C-ORE CRM
                        </strong>
                      )}
                    >
                      <Outlet />
                    </ThemedLayout>
                  </Authenticated>
                }
              >
                <Route
                  index
                  element={<NavigateToResource resource="crm_organizations" />}
                />
                {["organizations", "contacts", "deals", "activities"].map(
                  (p) => (
                    <Route key={p} path={`/${p}`}>
                      <Route index element={<AntdInferencer />} />
                      <Route path="create" element={<AntdInferencer />} />
                      <Route path="edit/:id" element={<AntdInferencer />} />
                      <Route path="show/:id" element={<AntdInferencer />} />
                    </Route>
                  ),
                )}
                <Route path="*" element={<ErrorComponent />} />
              </Route>

              <Route
                element={
                  <Authenticated key="auth-pages" fallback={<Outlet />}>
                    <NavigateToResource resource="crm_organizations" />
                  </Authenticated>
                }
              >
                <Route
                  path="/login"
                  element={
                    <AuthPage
                      type="login"
                      title={<h2 style={{ margin: 0 }}>C-ORE CRM</h2>}
                      registerLink={false}
                      forgotPasswordLink={false}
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
