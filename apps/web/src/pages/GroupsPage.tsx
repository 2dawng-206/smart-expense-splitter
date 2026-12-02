import { Link } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { useGroups } from '../lib/queries';

export function GroupsPage() {
  const { state, logout } = useAuth();
  const groups = useGroups();
  return (
    <main className="mx-auto max-w-2xl space-y-4 p-4">
      <header className="flex items-center justify-between">
        <h1 className="text-xl font-bold">Nhóm của bạn</h1>
        <button onClick={() => void logout()} className="text-sm text-slate-500 underline">
          Đăng xuất {state.status === 'authed' ? `(${state.user.fullName})` : ''}
        </button>
      </header>
      {groups.isPending && <p className="text-slate-500">Đang tải…</p>}
      {groups.error && <p className="text-red-600">{groups.error.message}</p>}
      {groups.data?.length === 0 && <p className="text-slate-500">Bạn chưa tham gia nhóm nào.</p>}
      <ul className="space-y-2">
        {groups.data?.map((g) => (
          <li key={g.id}>
            <Link to={`/groups/${g.id}/settle`} className="flex items-center justify-between rounded-xl border border-slate-200 bg-white p-4 hover:border-emerald-400">
              <span className="font-medium">{g.name}</span>
              <span className="text-sm text-slate-500">
                {g.memberCount} thành viên · {g.status === 'ARCHIVED' ? 'đã lưu trữ' : 'Tất toán →'}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </main>
  );
}
