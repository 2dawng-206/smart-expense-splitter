import { Link, Navigate, useParams } from 'react-router-dom';
import { BalancesTab } from '../components/BalancesTab';
import { ExpensesTab } from '../components/ExpensesTab';
import { MembersTab } from '../components/MembersTab';
import { SettleTab } from '../components/SettleTab';
import { useGroup } from '../lib/queries';

export const TABS = [
  { key: 'expenses', label: 'Hóa đơn' },
  { key: 'balances', label: 'Số dư' },
  { key: 'settle', label: 'Tất toán' },
  { key: 'members', label: 'Thành viên' },
] as const;
type TabKey = (typeof TABS)[number]['key'];

export function GroupPage() {
  const { groupId, tab } = useParams();
  if (!groupId) return null;
  const current = TABS.find((t) => t.key === tab)?.key;
  if (!current) return <Navigate to={`/groups/${groupId}/expenses`} replace />;
  return <GroupView groupId={groupId} tab={current} />;
}

function GroupView({ groupId, tab }: { groupId: string; tab: TabKey }) {
  const group = useGroup(groupId);

  return (
    <main className="mx-auto max-w-2xl space-y-4 p-4">
      <header className="flex items-center gap-3">
        <Link to="/" className="text-sm text-slate-500 underline">
          ← Nhóm
        </Link>
        <h1 className="min-w-0 flex-1 truncate text-xl font-bold">{group.data?.name ?? 'Đang tải…'}</h1>
        {group.data && <span className="text-xs text-slate-500">{group.data.myRole === 'ADMIN' ? 'Admin' : 'Thành viên'}</span>}
      </header>

      <nav className="grid grid-cols-4 gap-1 rounded-xl bg-slate-100 p-1 text-sm" aria-label="Các tab của nhóm">
        {TABS.map((t) => (
          <Link key={t.key} to={`/groups/${groupId}/${t.key}`} aria-current={t.key === tab ? 'page' : undefined} className={`rounded-lg px-2 py-2 text-center ${t.key === tab ? 'bg-white font-semibold shadow-sm' : 'text-slate-600'}`}>
            {t.label}
          </Link>
        ))}
      </nav>

      {group.isPending && <p className="text-slate-500">Đang tải nhóm… (máy chủ có thể mất ~30 giây khi khởi động lại)</p>}
      {group.error && <p className="text-red-600">{group.error.message}</p>}
      {group.data?.status === 'ARCHIVED' && <p className="rounded-lg bg-amber-50 p-2 text-sm text-amber-900">Nhóm đã được lưu trữ: chỉ xem được, không thêm hay sửa dữ liệu. Admin có thể mở lại ở tab Thành viên.</p>}

      {group.data && tab === 'expenses' && <ExpensesTab group={group.data} />}
      {group.data && tab === 'balances' && <BalancesTab groupId={groupId} />}
      {group.data && tab === 'settle' && <SettleTab groupId={groupId} />}
      {group.data && tab === 'members' && <MembersTab group={group.data} />}
    </main>
  );
}
