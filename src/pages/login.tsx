// Custom login page with INLINE error feedback.
// Why custom: @refinedev/antd's notification provider targets antd v5, but the
// app runs antd v6, so Refine's error notifications silently fail — a wrong
// password showed no message and looked like an endless spinner. This page reads
// the login result directly and shows the error in an Alert, independent of the
// notification provider.
import { useState } from "react";
import { useLogin } from "@refinedev/core";
import { Link } from "react-router";
import { Card, Form, Input, Button, Typography, Alert, Checkbox } from "antd";

const { Title, Text } = Typography;

type LoginVars = { email: string; password: string; remember?: boolean };

// CEORE brand mark (same two-people + growth-arrow used in the sidebar).
const CrmMark = () => (
  <svg width="34" height="34" viewBox="0 0 40 40" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="loginMark" x1="4" y1="36" x2="36" y2="4" gradientUnits="userSpaceOnUse">
        <stop stopColor="#4263eb" />
        <stop offset="1" stopColor="#22c3d6" />
      </linearGradient>
    </defs>
    <circle cx="26.5" cy="12" r="4" fill="url(#loginMark)" opacity="0.8" />
    <path d="M20 24.5c0-3.8 2.9-6.1 6.5-6.1s6.5 2.3 6.5 6.1z" fill="url(#loginMark)" opacity="0.8" />
    <circle cx="15" cy="14" r="5" fill="url(#loginMark)" />
    <path d="M5.5 29c0-5 4.3-7.7 9.5-7.7s9.5 2.7 9.5 7.7z" fill="url(#loginMark)" />
    <path d="M25 33 L34.5 23.5" stroke="url(#loginMark)" strokeWidth="2.8" strokeLinecap="round" />
    <path d="M28.6 23.2 L34.8 23.2 L34.8 29.4" stroke="url(#loginMark)" strokeWidth="2.8" fill="none" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const Login = () => {
  const loginMutation = useLogin<LoginVars>();
  const login = loginMutation.mutate;
  // Refine v5 (TanStack Query v5) exposes isPending; fall back to isLoading.
  const isLoading =
    (loginMutation as unknown as { isPending?: boolean; isLoading?: boolean }).isPending ??
    (loginMutation as unknown as { isLoading?: boolean }).isLoading ??
    false;

  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const onFinish = (values: LoginVars) => {
    setErrorMsg(null);
    login(values, {
      // login() resolves (does not throw) on bad credentials, returning
      // { success: false, error }. Surface that error ourselves.
      onSuccess: (data: unknown) => {
        const res = data as { success?: boolean; error?: { message?: string } };
        if (res && res.success === false) {
          setErrorMsg(res.error?.message || "Invalid email or password.");
        }
      },
      onError: (error: unknown) => {
        const e = error as { message?: string };
        setErrorMsg(e?.message || "Something went wrong. Please try again.");
      },
    });
  };

  return (
    <div
      style={{
        minHeight: "100vh",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 24,
      }}
    >
      <Card style={{ width: 400, maxWidth: "100%" }} styles={{ body: { padding: 28 } }}>
        <div style={{ textAlign: "center", marginBottom: 20 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 10, marginBottom: 6 }}>
            <CrmMark />
            <Title level={3} style={{ margin: 0 }}>
              CEORE-CRM
            </Title>
          </div>
          <Text type="secondary">Sign in to your account</Text>
        </div>

        {errorMsg && (
          <Alert
            type="error"
            showIcon
            message={errorMsg}
            style={{ marginBottom: 16 }}
            closable
            onClose={() => setErrorMsg(null)}
          />
        )}

        <Form layout="vertical" onFinish={onFinish} requiredMark={false}>
          <Form.Item
            label="Email"
            name="email"
            rules={[
              { required: true, message: "Please enter your email" },
              { type: "email", message: "Enter a valid email address" },
            ]}
          >
            <Input size="large" placeholder="you@company.com" autoComplete="email" />
          </Form.Item>

          <Form.Item
            label="Password"
            name="password"
            rules={[{ required: true, message: "Please enter your password" }]}
          >
            <Input.Password size="large" placeholder="Password" autoComplete="current-password" />
          </Form.Item>

          <Form.Item name="remember" valuePropName="checked" style={{ marginBottom: 12 }}>
            <Checkbox>Remember me</Checkbox>
          </Form.Item>

          <Button type="primary" htmlType="submit" size="large" block loading={isLoading}>
            Sign in
          </Button>
        </Form>

        <div style={{ textAlign: "center", marginTop: 16 }}>
          <Text type="secondary">Don't have an account? </Text>
          <Link to="/register">Sign up</Link>
        </div>
      </Card>
    </div>
  );
};
