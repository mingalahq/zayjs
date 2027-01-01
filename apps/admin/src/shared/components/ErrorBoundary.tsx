import { IconAlertTriangle as AlertTriangle, IconRotate as RotateCcw } from "@tabler/icons-react";
import { Button, Card } from "@zay/ui";
import { Component, type ErrorInfo, type ReactNode } from "react";
import { getErrorMessage } from "@/shared/lib/format";

interface ErrorBoundaryProps {
  children: ReactNode;
  resetKey?: string;
  title?: string;
}

interface ErrorBoundaryState {
  error: Error | null;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("[Admin] Failed to render component", {
      error,
      componentStack: info.componentStack,
    });
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps) {
    if (prevProps.resetKey !== this.props.resetKey && this.state.error) {
      this.setState({ error: null });
    }
  }

  render() {
    if (this.state.error) {
      return (
        <Card className="mx-auto my-8 max-w-lg text-center">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-rose-50 text-rose-600">
            <AlertTriangle className="h-5 w-5" />
          </div>
          <h1 className="mt-4 text-base font-semibold text-slate-900">
            {this.props.title ?? "Something went wrong"}
          </h1>
          <p className="mt-1 text-xs text-slate-500">
            {getErrorMessage(
              this.state.error,
              "An unexpected error occurred while rendering this page.",
            )}
          </p>
          <div className="mt-5 flex justify-center">
            <Button variant="secondary" onClick={() => this.setState({ error: null })}>
              <RotateCcw className="h-3.5 w-3.5" />
              Try Again
            </Button>
          </div>
        </Card>
      );
    }

    return this.props.children;
  }
}
