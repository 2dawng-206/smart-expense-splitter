import { Link, useNavigate, useParams } from 'react-router-dom';
import { btn } from '../components/Modal';
import { useJoinGroup } from '../lib/queries';

/** Mở từ link mời `/join/<mã>`: người dùng xác nhận rồi mới vào nhóm. */
export function JoinPage() {
  const { code } = useParams();
  const navigate = useNavigate();
  const join = useJoinGroup();
  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col items-center justify-center gap-4 p-6 text-center">
      <h1 className="text-xl font-bold">Bạn được mời vào một nhóm</h1>
      <p className="text-sm text-slate-600">Tham gia để cùng ghi hóa đơn, xem số dư và thanh toán cho nhau.</p>
      {join.error && <p className="rounded-lg bg-red-50 p-2 text-sm text-red-700">{join.error.message}</p>}
      <button className={`${btn.primary} w-full py-3`} disabled={!code || join.isPending} onClick={() => code && join.mutate(code, { onSuccess: (g) => navigate(`/groups/${g.id}/expenses`, { replace: true }) })}>
        {join.isPending ? 'Đang tham gia…' : 'Tham gia nhóm'}
      </button>
      <Link to="/" className="text-sm text-slate-500 underline">
        Để sau
      </Link>
    </main>
  );
}
