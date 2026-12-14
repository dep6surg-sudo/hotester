import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface State {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  State
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      errorMessage: error.message || 'An unexpected error occurred.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('Application ErrorBoundary caught:', error, info);
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    let parsedDetail = this.state.errorMessage;
    try {
      const obj = JSON.parse(this.state.errorMessage);
      if (obj && typeof obj === 'object' && 'error' in obj) {
        parsedDetail = `${obj.error} (${obj.operationType ?? 'op'} ${obj.path ?? ''})`;
      }
    } catch {
      // plain error string
    }

    const isDbUnconfigured = parsedDetail
      .toLowerCase()
      .includes('database_url');

    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-lg w-full bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex items-center gap-3 text-red-700">
            <AlertTriangle className="w-6 h-6 shrink-0" />
            <h2 className="text-lg font-bold">
              حدث خطأ أثناء الاتصال بالنظام / System Error
            </h2>
          </div>
          <p className="text-sm text-slate-600 leading-relaxed">
            {isDbUnconfigured
              ? 'يرجى التأكد من إضافة رابط اتصال قاعدة بيانات Neon (DATABASE_URL) في إعدادات Secrets.'
              : 'تعذر إتمام العملية الحالية. يرجى إعادة المحاولة أو التأكد من تسجيل الدخول بحسابك المعتمد.'}
          </p>
          <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-xs font-mono-tabular text-slate-700 break-words">
            {parsedDetail}
          </div>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-teal-800 hover:bg-teal-900 rounded-lg transition-colors"
          >
            <RefreshCw className="w-4 h-4" />
            <span>إعادة تحميل الصفحة / Reload</span>
          </button>
        </div>
      </div>
    );
  }
}
