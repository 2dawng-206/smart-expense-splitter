import { type ReactNode, useEffect } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from './lib/auth';
import { GroupPage } from './pages/GroupPage';
import { GroupsPage } from './pages/GroupsPage';
import { JoinPage } from './pages/JoinPage';
import { LoginPage } from './pages/LoginPage';

const POST_LOGIN_KEY = 'postLoginPath';

/** Chưa đăng nhập => nhớ trang đang mở (vd link mời /join/<mã>) để quay lại sau khi đăng nhập Google. */
function RequireAuth({ children }: { children: ReactNode }) {
  const { state } = useAuth();
  const location = useLocation();
  if (state.status === 'loading') return <p className="p-6 text-slate-500">Đang đăng nhập…</p>;
  if (state.status === 'anon') {
    try {
      sessionStorage.setItem(POST_LOGIN_KEY, location.pathname);
    } catch {
      /* sessionStorage không khả dụng */
    }
    return <Navigate to="/login" replace />;
  }
  return children;
}

function Home() {
  const navigate = useNavigate();
  useEffect(() => {
    try {
      const target = sessionStorage.getItem(POST_LOGIN_KEY);
      if (target && target !== '/') {
        sessionStorage.removeItem(POST_LOGIN_KEY);
        navigate(target, { replace: true });
      }
    } catch {
      /* bỏ qua */
    }
  }, [navigate]);
  return <GroupsPage />;
}
export function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/" element={<RequireAuth><Home /></RequireAuth>} />
      <Route path="/join/:code" element={<RequireAuth><JoinPage /></RequireAuth>} />
      <Route path="/groups/:groupId/:tab?" element={<RequireAuth><GroupPage /></RequireAuth>} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
