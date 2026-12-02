import { Navigate } from 'react-router-dom';
import { useAuth } from '../lib/auth';

export function LoginPage() {
  const { state } = useAuth();
  if (state.status === 'authed') return <Navigate to="/" replace />;
  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col items-center justify-center gap-6 p-6 text-center">
      <h1 className="text-2xl font-bold">Smart Expense Splitter</h1>
      <p className="text-slate-600">Chia hóa đơn nhóm, theo dõi số dư và thanh toán qua VietQR.</p>
      {/* Điều hướng cả trang (không phải fetch) để Google redirect và cookie hoạt động */}
      <a href="/api/auth/google" className="w-full rounded-lg bg-emerald-600 px-4 py-3 font-medium text-white hover:bg-emerald-700">
        Đăng nhập với Google
      </a>
    </main>
  );
}
