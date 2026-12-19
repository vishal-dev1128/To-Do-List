import React from 'react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message || 'Something went wrong.' };
  }

  componentDidCatch(error: Error) {
    console.error('ACE ErrorBoundary:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          className="min-h-screen flex items-center justify-center p-6"
          style={{ backgroundColor: '#050505', color: '#ffffff' }}
        >
          <div className="max-w-md w-full rounded-3xl p-6 border border-white/15 bg-white/5 backdrop-blur-xl text-center space-y-4">
            <h1 className="text-xl font-semibold">Something interrupted ACE</h1>
            <p className="text-sm text-zinc-400">
              Your locally saved tasks are safe. Reload to continue.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-5 py-2.5 rounded-xl text-sm font-semibold bg-white text-black"
            >
              Reload App
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
