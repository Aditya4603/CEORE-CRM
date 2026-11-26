// Premium split-screen login.
// Left: branded gradient panel (CEORE mark, headline, value points).
// Right: the sign-in form with INLINE error feedback.
// Why custom error handling: @refinedev/antd's notification provider targets
// antd v5, but the app runs antd v6, so Refine's error notifications silently
// fail — a wrong password showed no message. This page reads the login result
// directly and shows the error in an Alert.
import { useState } from "react";
import { useLogin } from "@refinedev/core";
import { Link } from "react-router";
import { Form, Input, Button, Typography, Alert, Checkbox, Divider } from "antd";
import { CheckCircleFilled } from "@ant-design/icons";

const { Title, Text } = Typography;

type LoginVars = {
  email?: string;
  password?: string;
  remember?: boolean;
  providerName?: "google";
};

// Google's "G" mark for the OAuth button.
const GoogleG = () => (
  <svg width="18" height="18" viewBox="0 0 18 18" xmlns="http://www.w3.org/2000/svg">
    <path d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92c1.7-1.57 2.68-3.88 2.68-6.62z" fill="#4285F4" />
    <path d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.8.54-1.84.86-3.04.86-2.34 0-4.32-1.58-5.03-3.7H.96v2.33A9 9 0 0 0 9 18z" fill="#34A853" />
    <path d="M3.97 10.72A5.4 5.4 0 0 1 3.68 9c0-.6.1-1.18.29-1.72V4.95H.96A9 9 0 0 0 0 9c0 1.45.35 2.82.96 4.05l3.01-2.33z" fill="#FBBC05" />
    <path d="M9 3.58c1.32 0 2.5.46 3.44 1.35l2.58-2.58C13.47.9 11.43 0 9 0A9 9 0 0 0 .96 4.95l3.01 2.33C4.68 5.16 6.66 3.58 9 3.58z" fill="#EA4335" />
  </svg>
);

// CEORE brand mark (two-people + growth-arrow), tintable for dark/light use.
const CrmMark = ({ size = 34, white = false }: { size?: number; white?: boolean }) => {
  const fill = white ? "#ffffff" : "url(#loginMark)";
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="loginMark" x1="4" y1="36" x2="36" y2="4" gradientUnits="userSpaceOnUse">
          <stop stopColor="#4263eb" />
          <stop offset="1" stopColor="#22c3d6" />
        </linearGradient>
      </defs>
      <circle cx="26.5" cy="12" r="4" fill={fill} opacity="0.8" />
      <path d="M20 24.5c0-3.8 2.9-6.1 6.5-6.1s6.5 2.3 6.5 6.1z" fill={fill} opacity="0.8" />
      <circle cx="15" cy="14" r="5" fill={fill} />
      <path d="M5.5 29c0-5 4.3-7.7 9.5-7.7s9.5 2.7 9.5 7.7z" fill={fill} />
      <path d="M25 33 L34.5 23.5" stroke={fill} strokeWidth="2.8" strokeLinecap="round" />
      <path d="M28.6 23.2 L34.8 23.2 L34.8 29.4" stroke={fill} strokeWidth="2.8" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
};

const VALUE_POINTS = [
  "See every deal, contact and company at a glance",
  "Tasks and follow-ups that never slip",
  "Connected live to your CEORE boardroom",
];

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
    <div className="login-split">
      {/* Left — branded gradient panel */}
      <div className="login-brand">
        <div className="login-brand-glow" />
        <div className="login-brand-grid" />
        <div className="login-orb orb1" />
        <div className="login-orb orb2" />
        <div className="login-orb orb3" />
        <div className="login-particles">
          {Array.from({ length: 22 }).map((_, i) => (
            <span
              key={i}
              className="login-particle"
              style={{
                left: `${(i * 4.5 + 3) % 100}%`,
                width: `${5 + (i % 4) * 2}px`,
                height: `${5 + (i % 4) * 2}px`,
                animationDuration: `${9 + (i % 6) * 2.2}s`,
                animationDelay: `${(i * 0.6) % 9}s`,
              }}
            />
          ))}
        </div>

        {/* CRM-themed motion: a climbing "business growth" chart that
            continuously draws itself, with a glowing dot tracing the line. */}
        <svg
          className="login-chart"
          viewBox="0 0 620 720"
          preserveAspectRatio="xMidYMax slice"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="loginChartFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#ffffff" stopOpacity="0.16" />
              <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
            </linearGradient>
          </defs>
          <path
            className="login-chart-area"
            d="M0,580 L90,540 L180,560 L270,460 L360,490 L450,360 L540,390 L620,250 L620,720 L0,720 Z"
            fill="url(#loginChartFill)"
          />
          <path
            className="login-chart-line"
            d="M0,580 L90,540 L180,560 L270,460 L360,490 L450,360 L540,390 L620,250"
            fill="none"
            stroke="#e0ecff"
            strokeOpacity="0.6"
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle className="login-chart-dot" r="5.5" fill="#ffffff">
            <animateMotion
              dur="7s"
              repeatCount="indefinite"
              keyPoints="0;1;1"
              keyTimes="0;0.75;1"
              calcMode="linear"
              path="M0,580 L90,540 L180,560 L270,460 L360,490 L450,360 L540,390 L620,250"
            />
          </circle>
        </svg>

        <div className="login-brand-inner">
          <div className="login-wordmark">
            <CrmMark size={30} white />
            <span>CEORE</span>
          </div>
          <h1 className="login-headline">
            Run your whole business<br />from one place.
          </h1>
          <p className="login-sub">
            The command center for growth — pipeline, contacts, tasks and
            intelligence, together.
          </p>
          <ul className="login-points">
            {VALUE_POINTS.map((p) => (
              <li key={p}>
                <CheckCircleFilled className="login-point-ic" />
                {p}
              </li>
            ))}
          </ul>
        </div>
        <div className="login-brand-footer">© {new Date().getFullYear()} CEORE</div>
      </div>

      {/* Right — sign-in form */}
      <div className="login-form-side">
        <div className="login-card">
          <div className="login-mobile-brand">
            <CrmMark size={30} />
            <span>CEORE</span>
          </div>

          <Title level={2} style={{ marginBottom: 2 }}>
            Welcome back
          </Title>
          <Text type="secondary">Sign in to your CEORE CRM account</Text>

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
        </div>
      </div>
    </div>
  );
};
