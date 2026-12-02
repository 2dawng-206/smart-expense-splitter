import { useRef, useState } from 'react';
import {
  type ExpenseFormState,
  type FormRow,
  exactRemaining,
  formStateFromExpense,
  initialFormState,
  parseMoney,
  previewOwed,
  validateForm,
} from '../lib/expenseForm';
import { formatVnd } from '../lib/format';
import { useSaveExpense, useUploadReceipt } from '../lib/queries';
import type { Expense, GroupDetail, SplitType } from '../lib/types';
import { Modal, btn } from './Modal';

const TYPES: { value: SplitType; label: string; hint: string }[] = [
  { value: 'EQUAL', label: 'Chia đều', hint: 'Mọi người được chọn chịu phần bằng nhau. Dư vài đồng được chia đều cho người đầu danh sách.' },
  { value: 'SHARE', label: 'Theo tỷ trọng', hint: 'Mỗi người có một tỷ trọng (vd người ở 2 phòng = 2, người ở 1 phòng = 1).' },
  { value: 'EXACT', label: 'Số tiền cụ thể', hint: 'Tự nhập số tiền từng người; tổng phải đúng bằng tổng hóa đơn.' },
];

/** Form tạo / sửa hóa đơn. Khi sửa, `expense.version` được gửi kèm để server khóa lạc quan (optimistic locking). */
export function ExpenseFormDialog(props: { group: GroupDetail; expense?: Expense; onClose: () => void }) {
  const { group, expense } = props;
  const active = group.members.filter((m) => m.isActive);
  const ids = active.map((m) => m.id);
  const [state, setState] = useState<ExpenseFormState>(() => (expense ? formStateFromExpense(expense, ids) : initialFormState(ids, group.myMemberId)));
  const [tried, setTried] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const save = useSaveExpense(group.id);
  const upload = useUploadReceipt(group.id);

  const { errors, payload } = validateForm(state);
  const preview = previewOwed(state);
  const remaining = exactRemaining(state);
  const nameOf = new Map(active.map((m) => [m.id, m.displayName]));

  const patchRow = (memberId: string, patch: Partial<FormRow>) =>
    setState((s) => ({ ...s, rows: s.rows.map((r) => (r.memberId === memberId ? { ...r, ...patch } : r)) }));
  const setAll = (included: boolean) => setState((s) => ({ ...s, rows: s.rows.map((r) => ({ ...r, included })) }));

  async function onPickFile(file: File | undefined) {
    if (!file) return;
    const url = await upload.mutateAsync(file).catch(() => null);
    if (url) setState((s) => ({ ...s, receiptImageUrl: url }));
  }

  function onSubmit() {
    setTried(true);
    if (!payload) return;
    save.mutate({ payload, edit: expense ? { id: expense.id, version: expense.version } : undefined }, { onSuccess: props.onClose });
  }

  const total = parseMoney(state.total);

  return (
    <Modal title={expense ? 'Sửa hóa đơn' : 'Thêm hóa đơn'} onClose={props.onClose}>
      <div className="space-y-4">
        <label className="block text-sm">
          Tiêu đề
          <input value={state.title} maxLength={200} onChange={(e) => setState({ ...state, title: e.target.value })} placeholder="Vd: Ăn lẩu tối thứ 7" className="mt-1 w-full rounded-lg border border-slate-300 p-2" />
        </label>

        <div className="grid grid-cols-2 gap-3">
          <label className="block text-sm">
            Tổng tiền (₫)
            <input value={state.total} inputMode="numeric" onChange={(e) => setState({ ...state, total: e.target.value.replace(/\D/g, '') })} className="mt-1 w-full rounded-lg border border-slate-300 p-2" />
            {total !== null && total > 0 && <span className="text-xs text-slate-500">{formatVnd(total)}</span>}
          </label>
          <label className="block text-sm">
            Ai đã trả?
            <select value={state.paidBy} onChange={(e) => setState({ ...state, paidBy: e.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 p-2">
              {active.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.displayName}
                  {m.isMe ? ' (bạn)' : ''}
                </option>
              ))}
            </select>
          </label>
        </div>

        <fieldset>
          <legend className="mb-1 text-sm">Cách chia</legend>
          <div className="grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-1 text-sm" role="radiogroup">
            {TYPES.map((t) => (
              <button
                key={t.value}
                type="button"
                role="radio"
                aria-checked={state.splitType === t.value}
                onClick={() => setState({ ...state, splitType: t.value })}
                className={`rounded-md px-2 py-1.5 ${state.splitType === t.value ? 'bg-white font-medium shadow-sm' : 'text-slate-600'}`}
              >
                {t.label}
              </button>
            ))}
          </div>
          <p className="mt-1 text-xs text-slate-500">{TYPES.find((t) => t.value === state.splitType)?.hint}</p>
        </fieldset>

        <div>
          <div className="mb-1 flex items-center justify-between text-sm">
            <span>Chia cho ai?</span>
            <span className="space-x-2 text-xs">
              <button type="button" className="text-emerald-700 underline" onClick={() => setAll(true)}>
                Chọn tất cả
              </button>
              <button type="button" className="text-slate-500 underline" onClick={() => setAll(false)}>
                Bỏ chọn
              </button>
            </span>
          </div>
          <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
            {state.rows.map((r) => (
              <li key={r.memberId} className="flex items-center gap-2 p-2 text-sm">
                <input type="checkbox" checked={r.included} onChange={(e) => patchRow(r.memberId, { included: e.target.checked })} aria-label={`Chia cho ${nameOf.get(r.memberId)}`} />
                <span className={`min-w-0 flex-1 truncate ${r.included ? '' : 'text-slate-400'}`}>{nameOf.get(r.memberId)}</span>
                {r.included && state.splitType === 'SHARE' && (
                  <input value={r.weight} inputMode="numeric" onChange={(e) => patchRow(r.memberId, { weight: e.target.value.replace(/\D/g, '') })} className="w-14 rounded border border-slate-300 p-1 text-center" aria-label="Tỷ trọng" />
                )}
                {r.included && state.splitType === 'EXACT' && (
                  <input value={r.amount} inputMode="numeric" placeholder="0" onChange={(e) => patchRow(r.memberId, { amount: e.target.value.replace(/\D/g, '') })} className="w-28 rounded border border-slate-300 p-1 text-right" aria-label="Số tiền" />
                )}
                {r.included && state.splitType !== 'EXACT' && <span className="w-28 text-right font-medium">{preview?.has(r.memberId) ? formatVnd(preview.get(r.memberId)!) : '—'}</span>}
              </li>
            ))}
          </ul>
          {state.splitType === 'EXACT' && (
            <p className={`mt-1 text-sm ${remaining === 0 ? 'text-emerald-700' : 'text-red-600'}`}>
              {remaining === 0 ? '✓ Đã chia đủ tổng hóa đơn' : remaining > 0 ? `Còn thiếu ${formatVnd(remaining)}` : `Đang vượt ${formatVnd(-remaining)}`}
            </p>
          )}
        </div>

        <div className="text-sm">
          <div className="mb-1">Ảnh hóa đơn gốc (không bắt buộc)</div>
          <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => void onPickFile(e.target.files?.[0])} />
          {state.receiptImageUrl ? (
            <div className="flex items-center gap-3">
              <img src={state.receiptImageUrl} alt="Ảnh hóa đơn" className="h-20 w-20 rounded-lg border object-cover" />
              <button type="button" className={btn.danger} onClick={() => setState({ ...state, receiptImageUrl: null })}>
                Gỡ ảnh
              </button>
            </div>
          ) : (
            <button type="button" className={btn.secondary} disabled={upload.isPending} onClick={() => fileRef.current?.click()}>
              {upload.isPending ? 'Đang nén & tải ảnh…' : '📷 Chọn ảnh'}
            </button>
          )}
          {upload.error && <p className="mt-1 text-red-600">{upload.error.message}</p>}
        </div>

        {tried && errors.length > 0 && (
          <ul className="list-inside list-disc rounded-lg bg-red-50 p-2 text-sm text-red-700">
            {errors.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        )}
        {save.error && <p className="rounded-lg bg-red-50 p-2 text-sm text-red-700">{save.error.message}</p>}

        <div className="flex justify-end gap-2">
          <button className={btn.secondary} onClick={props.onClose}>
            Đóng
          </button>
          <button className={btn.primary} disabled={save.isPending || upload.isPending} onClick={onSubmit}>
            {save.isPending ? 'Đang lưu…' : expense ? 'Lưu thay đổi' : 'Thêm hóa đơn'}
          </button>
        </div>
      </div>
    </Modal>
  );
}
