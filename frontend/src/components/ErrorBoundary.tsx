import { Component, type ErrorInfo, type ReactNode } from "react";

interface ErrorBoundaryProps {
  children: ReactNode;
  fallbackTitle?: string;
  compact?: boolean;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string | null;
}

export class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, errorMessage: null };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || "An unexpected display error occurred.",
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("CandleMind UI ErrorBoundary caught:", error, info.componentStack);
  }

  private handleReset = () => {
    this.setState({ hasError: false, errorMessage: null });
  };

  render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    if (this.props.compact) {
      return (
        <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/5 p-5 text-center">
          <p className="text-sm font-semibold text-ink">
            {this.props.fallbackTitle ?? "This widget ran into an error"}
          </p>
          <p className="max-w-md text-xs text-ink-secondary">
            {this.state.errorMessage}
          </p>
          <button
            type="button"
            onClick={this.handleReset}
            className="mt-1 rounded-lg border border-subtle bg-surface px-3 py-1.5 text-xs font-medium text-ink transition hover:border-brand/50"
          >
            Retry Widget
          </button>
        </div>
      );
    }

    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas px-4 text-ink">
        <div className="w-full max-w-md rounded-2xl border border-subtle bg-surface p-6 text-center shadow-lg">
          <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-full border border-rose-500/35 bg-rose-500/10 text-rose-400">
            !
          </div>
          <h1 className="text-base font-bold text-ink">
            {this.props.fallbackTitle ?? "Something went wrong"}
          </h1>
          <p className="mt-1.5 text-xs text-ink-secondary">
            {this.state.errorMessage}
          </p>
          <div className="mt-5 flex items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={this.handleReset}
              className="rounded-lg border border-subtle bg-surface-muted px-3.5 py-2 text-xs font-semibold text-ink transition hover:border-brand/50"
            >
              Try Again
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="rounded-lg bg-brand px-3.5 py-2 text-xs font-semibold text-slate-950 transition hover:brightness-110"
            >
              Reload Page
            </button>
          </div>
        </div>
      </div>
    );
  }
}
