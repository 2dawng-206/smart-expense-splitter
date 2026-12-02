import { useState } from 'react';
import { formatDateTime, formatVnd } from '../lib/format';
import { useDeleteExpense, useExpenses } from '../lib/queries';
import type { Expense, GroupDetail } from '../lib/types';
import { ExpenseFormDialog } from './ExpenseFormDialog';
import { btn } from './Modal';

const TYPE_LABEL = { EQUAL: 'Chia đều', SHARE: 'Theo tỷ trọng', EXACT: 'Số tiền cụ thể' } as const;

/** Tab Hóa đơn: danh sách (phân trang), thêm / sửa / xóa. */
export function ExpensesTab({ group }: { group: GroupDetail }) {
  const q = useExpenses(group.id);
  const del = useDeleteExpense(group.id);
  const [form, setForm] = useState<{ expense?: Expense } | null>(null);
  const archived = group.status === 'ARCHIVED';
  const expenses = q.data?.pages.flatMap((p) => p.expenses) ?? [];

  const onDelete = (e: Expense) => {
    if (window.confirm(`Xóa hóa đơn “${e.title}”? Số dư sẽ được tính lại.`)) del.mutate({ id: e.id, version: e.version });
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-base font-semibold">Hóa đơn</h2>
        <button className={btn.primary} disabled={archived} onClick={() => setForm({})}>
          + Thêm hóa đơn
        </button>
      </div>

      {del.error && <p className="rounded-lg bg-red-50 p-2 text-sm text-red-700">{del.error.message}</p>}
      {q.isPending && <p className="text-slate-500">Đang tải…</p>}
      {q.error && <p className="text-red-600">{q.error.message}</p>}
      {q.data && expenses.length === 0 && <p className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">Chưa có hóa đơn nào. Bấm “Thêm hóa đơn” để bắt đầu chia tiền.</p>}

      <ul className="space-y-2">
        {expenses.map((e) => (
          <li key={e.id} className="rounded-xl border border-slate-200 bg-white p-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="truncate font-medium">{e.title}</div>
                <div className="text-xs text-slate-500">
                  {e.paidBy.displayName} trả · {TYPE_LABEL[e.splitType]} · {formatDateTime(e.createdAt)}
                </div>
              </div>
              <div className="text-right text-lg font-semibold">{formatVnd(e.totalAmount)}</div>
            </div>

            {e.locked && <p className="mt-2 rounded-lg bg-amber-50 p-2 text-xs text-amber-800">🔒 Có thành viên đã rời/bị ẩn khỏi nhóm nên hóa đơn này không thể sửa hoặc xóa (vẫn được tính vào số dư).</p>}

            <details className="mt-2 text-sm">
              <summary className="cursor-pointer text-emerald-700">Chi tiết phần chia ({e.splits.length} người)</summary>
              <ul className="mt-1 space-y-0.5">
                {e.splits.map((s) => (
                  <li key={s.memberId} className="flex justify-between">
                    <span className={s.isActive ? '' : 'text-slate-400 line-through'}>
                      {s.displayName}
                      {e.splitType === 'SHARE' && <span className="text-slate-500"> (×{s.shareWeight})</span>}
                    </span>
                    <span>{formatVnd(s.owedAmount)}</span>
                  </li>
                ))}
              </ul>
            </details>

            <div className="mt-2 flex flex-wrap items-center gap-2">
              {e.receiptImageUrl && (
                <a href={e.receiptImageUrl} target="_blank" rel="noreferrer">
                  <img src={e.receiptImageUrl} alt="Ảnh hóa đơn" className="h-10 w-10 rounded border object-cover" />
                </a>
              )}
              <span className="flex-1" />
              <button className={btn.smallOutline} disabled={archived || e.locked} onClick={() => setForm({ expense: e })}>
                Sửa
              </button>
              <button className={btn.danger} disabled={archived || e.locked || del.isPending} onClick={() => onDelete(e)}>
                Xóa
              </button>
            </div>
          </li>
        ))}
      </ul>

      {q.hasNextPage && (
        <button className={`${btn.secondary} w-full`} disabled={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()}>
          {q.isFetchingNextPage ? 'Đang tải…' : 'Xem thêm'}
        </button>
      )}

      {form && <ExpenseFormDialog group={group} expense={form.expense} onClose={() => setForm(null)} />}
    </div>
  );
}
