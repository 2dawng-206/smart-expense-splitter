import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { btn } from '../components/Modal';
import { useAuth } from '../lib/auth';
import { useCreateGroup, useGroups, useJoinGroup } from '../lib/queries';

export function GroupsPage() {
  const { state, logout } = useAuth();
  const navigate = useNavigate();
  const groups = useGroups();
  const create = useCreateGroup();
  const join = useJoinGroup();
  const [name, setName] = useState('');
  const [code, setCode] = useState('');

  // Chấp nhận cả mã trần lẫn link đầy đủ người dùng dán vào
  const extractCode = (v: string) => v.trim().split('/').pop() ?? '';

  return (
    <main className="mx-auto max-w-2xl space-y-5 p-4">
      <header className="flex items-center justify-between">
        <h1 className="text-xl font-bold">Nhóm của bạn</h1>
        <button onClick={() => void logout()} className="text-sm text-slate-500 underline">
          Đăng xuất {state.status === 'authed' ? `(${state.user.fullName})` : ''}
        </button>
      </header>

      {groups.isPending && <p className="text-slate-500">Đang tải… (máy chủ có thể mất ~30 giây khi khởi động lại)</p>}
      {groups.error && <p className="text-red-600">{groups.error.message}</p>}
      {groups.data?.length === 0 && <p className="rounded-xl border border-dashed border-slate-300 p-4 text-center text-sm text-slate-500">Bạn chưa tham gia nhóm nào. Tạo nhóm mới hoặc dán link mời bên dưới.</p>}
      <ul className="space-y-2">
        {groups.data?.map((g) => (
          <li key={g.id}>
            <Link to={`/groups/${g.id}/expenses`} className="flex items-center justify-between rounded-xl border border-slate-200 bg-white p-4 hover:border-emerald-400">
              <span className="font-medium">{g.name}</span>
              <span className="text-sm text-slate-500">
                {g.memberCount} thành viên{g.status === 'ARCHIVED' ? ' · đã lưu trữ' : ''}
              </span>
            </Link>
          </li>
        ))}
      </ul>

      <form
        className="space-y-2 rounded-xl border border-slate-200 bg-white p-3"
        onSubmit={(e) => {
          e.preventDefault();
          create.mutate(name.trim(), { onSuccess: (g) => navigate(`/groups/${g.id}/expenses`) });
        }}
      >
        <label className="block text-sm font-medium">Tạo nhóm mới</label>
        <div className="flex gap-2">
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={100} placeholder="Vd: Nhà trọ 12A" className="min-w-0 flex-1 rounded-lg border border-slate-300 p-2 text-sm" />
          <button className={btn.primary} disabled={!name.trim() || create.isPending}>
            Tạo
          </button>
        </div>
        {create.error && <p className="text-sm text-red-600">{create.error.message}</p>}
      </form>

      <form
        className="space-y-2 rounded-xl border border-slate-200 bg-white p-3"
        onSubmit={(e) => {
          e.preventDefault();
          join.mutate(extractCode(code), { onSuccess: (g) => navigate(`/groups/${g.id}/expenses`) });
        }}
      >
        <label className="block text-sm font-medium">Tham gia bằng link / mã mời</label>
        <div className="flex gap-2">
          <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="Dán link mời vào đây" className="min-w-0 flex-1 rounded-lg border border-slate-300 p-2 text-sm" />
          <button className={btn.secondary} disabled={!code.trim() || join.isPending}>
            Tham gia
          </button>
        </div>
        {join.error && <p className="text-sm text-red-600">{join.error.message}</p>}
      </form>
    </main>
  );
}
