import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'Unexpected rendering error.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[Luma ErrorBoundary]', error, info.componentStack);
  }

  handleReload = (): void => {
    try {
      window.location.reload();
    } catch {
      this.setState({ hasError: false, message: '' });
    }
  };

  render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-[100dvh] w-full bg-[#0B0D12] text-zinc-100 flex items-center justify-center p-6">
        <div className="w-full max-w-md rounded-3xl bg-[#12151E] border border-white/10 p-7 text-center space-y-4 shadow-2xl">
          <img
            src="/luma-logo.png"
            alt="Luma"
            className="w-14 h-14 mx-auto bg-transparent object-contain"
          />
          <h1 className="font-display text-xl font-semibold text-white">
            Something went wrong
          </h1>
          <p className="text-sm text-zinc-400 break-words leading-relaxed">
            {this.state.message}
          </p>
          <button
            type="button"
            onClick={this.handleReload}
            className="min-h-[44px] px-6 rounded-full bg-white text-[#0B0D12] text-sm font-semibold hover:bg-zinc-200 transition-colors"
          >
            Reload Luma
          </button>
        </div>
      </div>
    );
  }
}
