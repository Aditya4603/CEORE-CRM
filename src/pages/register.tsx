// Custom sign-up page (shares AuthShell with login).
// Replaces @refinedev/antd's default <AuthPage type="register" />, whose
// notifications target antd v5 and so silently fail on antd v6 — that was the
// "Sign up does nothing / just flashes" bug. This page reads the register
// result directly and shows inline success/error, with a password show/hide
// toggle (Input.Password) and plain-language error messages.
import { useState } from "react";
import { useRegister, useLogin } from "@refinedev/core";
import { Link } from "react-router";
import { Form, Input, Button, Typography, Alert, Divider } from "antd";
import { AuthShell, GoogleG } from "./authShell";

const { Text } = Typography;

type RegisterVars = { email?: string; password?: string };

// Turn Supabase's raw auth errors into something a user understands.
const friendly = (msg?: string): string => {
  const m = (msg || "").toLowerCase();
  if (m.includes("already") || m.includes("registered") || m.includes("exists")) {
    return "An account with this email already exists. Please sign in instead — if you signed up with Google, use “Continue with Google”.";
  }
  if (m.includes("password") && (m.includes("6") || m.includes("short") || m.includes("least") || m.includes("weak"))) {
    return "Password must be at least 6 characters.";
  }
  if (m.includes("valid email") || m.includes("invalid email")) {
    return "Please enter a valid email address.";
  }
  return msg || "Could not create your account. Please try again.";
};

export const Register = () => {
  const registerMutation = useRegister<RegisterVars>();
  const doRegister = registerMutation.mutate;
  const loginMutation = useLogin<{ providerName?: "google" }>();
  const login = loginMutation.mutate;

  const isLoading =
    (registerMutation as unknown as { isPending?: boolean; isLoading?: boolean }).isPending ??
    (registerMutation as unknown as { isLoading?: boolean }).isLoading ??
    false;

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [okMsg, setOkMsg] = useState<string | null>(null);

  const onFinish = (values: RegisterVars) => {
    setErrorMsg(null);
    setOkMsg(null);
    doRegister(values, {
      onSuccess: (data: unknown) => {
        const res = data as {
          success?: boolean;
          error?: { message?: string };
          redirectTo?: string;
        };
        if (res && res.success === false) {
          setErrorMsg(friendly(res.error?.message));
        } else if (res && res.redirectTo === "/login") {
          // Email-confirmation path: account made, needs confirming before sign-in.
          setOkMsg("Account created! Check your email to confirm, then sign in.");
        }
        // success + redirectTo "/" => Refine logs them in and navigates to the dashboard.
      },
      onError: (error: unknown) => {
        const e = error as { message?: string };
        setErrorMsg(friendly(e?.message));
      },
    });
  };

  return (
    <AuthShell title="Create your account" subtitle="One login for your CRM, Tasks and CEORE boardroom">
      <Button
        size="large"
        block
        icon={<GoogleG />}
        onClick={() => {
          setErrorMsg(null);
          setOkMsg(null);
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
      {okMsg && (
        <Alert type="success" showIcon message={okMsg} style={{ margin: "18px 0 4px" }} />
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
          rules={[
            { required: true, message: "Please enter a password" },
            { min: 6, message: "Password must be at least 6 characters" },
          ]}
          style={{ marginBottom: 10 }}
        >
          <Input.Password size="large" placeholder="Create a password" autoComplete="new-password" />
        </Form.Item>

        <Button
          type="primary"
          htmlType="submit"
          size="large"
          block
          loading={isLoading}
          style={{ marginTop: 18, height: 46, fontSize: 15 }}
        >
          Sign up
        </Button>
      </Form>

      <div style={{ textAlign: "center", marginTop: 18 }}>
        <Text type="secondary">Have an account? </Text>
        <Link to="/login">Sign in</Link>
      </div>
    </AuthShell>
  );
};
