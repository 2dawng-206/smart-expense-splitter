import { Link, useParams } from 'react-router-dom';
import { SettleTab } from '../components/SettleTab';

export function SettlePage() {
  const { groupId } = useParams();
  if (!groupId) return null;
  return (
    <main className="mx-auto max-w-2xl space-y-4 p-4">
      <header className="flex items-center gap-3">
        <Link to="/" className="text-sm text-slate-500 underline">
          ← Nhóm
        </Link>
        <h1 className="text-xl font-bold">Tất toán</h1>
      </header>
      {/* Các tab Hóa đơn / Thành viên sẽ được thêm ở bước sau */}
      <SettleTab groupId={groupId} />
    </main>
  );
}
