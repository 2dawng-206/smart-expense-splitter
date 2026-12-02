import { useState } from 'react';
import { useAuth } from '../lib/auth';
import { useUpdateBank } from '../lib/queries';
import { btn } from './Modal';

/** Người nhận cần điền tài khoản ngân hàng thì người khác mới tạo được VietQR để trả cho mình. */
export function BankInfoCard() {
  const { state, setUser } = useAuth();
  const user = state.status === 'authed' ? state.user : null;
  const [editing, setEditing] = useState(false);
  const [bankCode, setBankCode] = useState(user?.bankCode ?? '');
  const [account, setAccount] = useState(user?.bankAccountNumber ?? '');
  const save = useUpdateBank((u) => {
    setUser(u);
    setEditing(false);
  });

  if (!user) return null;
  const hasBank = Boolean(user.bankCode && user.bankAccountNumber);

  if (!editing) {
    return (
      <div className={`flex items-center justify-between gap-3 rounded-xl border p-3 text-sm ${hasBank ? 'border-slate-200 bg-white' : 'border-amber-300 bg-amber-50'}`}>
        <span>
          {hasBank ? (
            <>
              Tài khoản nhận tiền: <b>{user.bankCode}</b> · {user.bankAccountNumber}
            </>
          ) : (
            'Bạn chưa cập nhật tài khoản nhận tiền — người khác chỉ trả được bằng tiền mặt cho bạn.'
          )}
        </span>
        <button className={btn.smallOutline} onClick={() => setEditing(true)}>
          {hasBank ? 'Sửa' : 'Cập nhật'}
        </button>
      </div>
    );
  }

  return (
    <form
      className="space-y-2 rounded-xl border border-slate-200 bg-white p-3 text-sm"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate({ bankCode, bankAccountNumber: account });
      }}
    >
      <div className="flex gap-2">
        <input value={bankCode} onChange={(e) => setBankCode(e.target.value)} placeholder="Mã ngân hàng (VCB, MB…)" className="w-40 rounded-lg border border-slate-300 p-2" required />
        <input value={account} onChange={(e) => setAccount(e.target.value)} placeholder="Số tài khoản" inputMode="numeric" className="flex-1 rounded-lg border border-slate-300 p-2" required />
      </div>
      {save.error && <p className="text-red-600">{save.error.message}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" className={btn.secondary} onClick={() => setEditing(false)}>
          Hủy
        </button>
        <button className={btn.primary} disabled={save.isPending}>
          Lưu
        </button>
      </div>
    </form>
  );
}
