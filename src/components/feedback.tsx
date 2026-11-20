import { Component, type ReactNode } from "react";
import { Alert, Button, Result } from "antd";
import { ReloadOutlined } from "@ant-design/icons";

// Inline error for a single data panel — never let a failed query look like
// an empty "0" result.
export function ErrorState({
  error,
  onRetry,
}: {
  error?: unknown;
  onRetry?: () => void;
}) {
  return (
    <Alert
      type="error"
      showIcon
      message="Couldn't load this data"
      description={
        (error as any)?.message ||
        "A network or server error occurred. Please retry."
      }
      action={
        onRetry ? (
          <Button size="small" icon={<ReloadOutlined />} onClick={onRetry}>
            Retry
          </Button>
        ) : undefined
      }
      style={{ margin: 8 }}
    />
  );
}

// Catches render-time crashes anywhere in the app so the user sees a recover
// screen instead of a blank white page.
export class ErrorBoundary extends Component<
  { children: ReactNode },
  { error?: Error }
> {
  state: { error?: Error } = { error: undefined };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error) {
    // Hook a real error tracker (Sentry, etc.) here before production.
    console.error("CRM error boundary caught:", error);
  }

  render() {
    if (this.state.error) {
      return (
        <Result
          status="error"
          title="Something went wrong"
          subTitle={this.state.error.message}
          extra={
            <Button
              type="primary"
              icon={<ReloadOutlined />}
              onClick={() => {
                this.setState({ error: undefined });
                location.reload();
              }}
            >
              Reload
            </Button>
          }
        />
      );
    }
    return this.props.children;
  }
}
