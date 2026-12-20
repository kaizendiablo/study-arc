import React, { Component, Suspense, type ReactNode } from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";

interface LazyViewErrorBoundaryProps {
  viewName: string;
  children: ReactNode;
}

interface LazyViewErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class LazyViewErrorBoundary extends Component<
  LazyViewErrorBoundaryProps,
  LazyViewErrorBoundaryState
> {
  state: LazyViewErrorBoundaryState = {
    hasError: false,
    errorMessage: "",
  };

  static getDerivedStateFromError(error: unknown): LazyViewErrorBoundaryState {
    return {
      hasError: true,
      errorMessage:
        error instanceof Error
          ? error.message
          : "Failed to load this view module.",
    };
  }

  componentDidUpdate(prevProps: LazyViewErrorBoundaryProps) {
    if (prevProps.viewName !== this.props.viewName && this.state.hasError) {
      this.setState({ hasError: false, errorMessage: "" });
    }
  }

  private handleRetry = () => {
    this.setState({ hasError: false, errorMessage: "" });
    if (typeof window !== "undefined") {
      window.location.reload();
    }
  };

  render() {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          className="rounded-2xl border border-rose-200 dark:border-rose-800/80 bg-rose-50 dark:bg-rose-950/35 p-6 space-y-3"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
            <div className="min-w-0 space-y-1">
              <h2 className="text-sm font-semibold text-rose-900 dark:text-rose-100">
                Could not load {this.props.viewName}
              </h2>
              <p className="text-xs text-rose-800/90 dark:text-rose-200/85">
                {this.state.errorMessage || "A view chunk failed to download. Check your connection or reload the page."}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={this.handleRetry}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-rose-600 hover:bg-rose-500 text-white transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reload view</span>
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}

export const LazyViewFallback: React.FC<{ label: string }> = ({ label }) => (
  <div
    className="space-y-5"
    role="status"
    aria-busy="true"
    aria-label={`Loading ${label}`}
  >
    <div className="h-32 rounded-2xl bg-slate-200/60 dark:bg-slate-900/75 border border-slate-200/80 dark:border-slate-800/80 animate-pulse" />
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
      <div className="h-36 rounded-2xl bg-slate-200/50 dark:bg-slate-900/65 border border-slate-200/80 dark:border-slate-800/80 animate-pulse" />
      <div className="h-36 rounded-2xl bg-slate-200/50 dark:bg-slate-900/65 border border-slate-200/80 dark:border-slate-800/80 animate-pulse" />
      <div className="h-36 rounded-2xl bg-slate-200/50 dark:bg-slate-900/65 border border-slate-200/80 dark:border-slate-800/80 animate-pulse" />
    </div>
  </div>
);

export const LazyViewContainer: React.FC<{
  viewName: string;
  children: ReactNode;
}> = ({ viewName, children }) => (
  <LazyViewErrorBoundary viewName={viewName}>
    <Suspense fallback={<LazyViewFallback label={viewName} />}>
      {children}
    </Suspense>
  </LazyViewErrorBoundary>
);
