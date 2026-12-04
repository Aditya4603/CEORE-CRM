// Premium split-screen login (shares AuthShell with the register page).
// The form reads the login result directly and shows errors in an inline Alert.
// Why custom error handling: @refinedev/antd's notification provider targets
// antd v5, but the app runs antd v6, so Refine's error notifications silently
// fail — a wrong password showed no message. This page shows it in an Alert.
import { useState } from "react";
import { useLogin } from "@refinedev/core";
import { Link } from "react-router";
import { Form, Input, Button, Typography, Alert, Checkbox, Divider } from "antd";
import { AuthShell, GoogleG } from "./authShell";

const { Text } = Typography;

type LoginVars = {
  email?: string;
  password?: string;
  remember?: boolean;
  providerName?: "google";
};

export const Login = () => {
  const loginMutation = useLogin<LoginVars>();
  const login = loginMutation.mutate;
  const isLoading =
    (loginMutation as unknown as { isPending?: boolean; isLoading?: boolean }).isPending ??
    (loginMutation as unknown as { isLoading?: boolean }).isLoading ??
    false;

  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const onFinish = (values: LoginVars) => {
    setErrorMsg(null);
    login(values, {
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
    <AuthShell title="Welcome back" subtitle="Sign in to your CEORE CRM account">
      <Button
        size="large"
        block
        icon={<GoogleG />}
        onClick={() => {
          setErrorMsg(null);
          login({ providerName: "google" });
        }}
        style={{
          marginTop: 20,
          height: 46,
          fontWeight: 500,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          gap: 10,
        }}
      >
        Continue with Google
      </Button>

      <Divider plain style={{ color: "#9aa0ad", fontSize: 13, margin: "20px 0 4px" }}>
        OR
      </Divider>

      {errorMsg && (
        <Alert
          type="error"
          showIcon
          message={errorMsg}
          style={{ margin: "18px 0 4px" }}
          closable
          onClose={() => setErrorMsg(null)}
        />
      )}

      <Form layout="vertical" onFinish={onFinish} requiredMark={false} style={{ marginTop: 20 }}>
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
          style={{ marginBottom: 10 }}
        >
          <Input.Password size="large" placeholder="Password" autoComplete="current-password" />
        </Form.Item>

        <div className="login-row">
          <Form.Item name="remember" valuePropName="checked" noStyle>
            <Checkbox>Remember me</Checkbox>
          </Form.Item>
        </div>

        <Button
          type="primary"
          htmlType="submit"
          size="large"
          block
          loading={isLoading}
          style={{ marginTop: 18, height: 46, fontSize: 15 }}
        >
          Sign in
        </Button>
      </Form>

      <div style={{ textAlign: "center", marginTop: 18 }}>
        <Text type="secondary">Don't have an account? </Text>
        <Link to="/register">Sign up</Link>
      </div>
    </AuthShell>
  );
};
