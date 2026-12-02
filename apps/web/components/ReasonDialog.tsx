import { useState } from 'react';
import { Modal, btn } from './Modal';

/** Hộp thoại nhập lý do — bắt buộc với "Chưa thấy tiền" (DISPUTED) và "Từ chối" (REJECTED). */
export function ReasonDialog(props: { title: string; hint: string; busy: boolean; error?: string; onSubmit: (reason: string) => void; onClose: () => void }) {
  const [reason, setReason] = useState('');
  const valid = reason.trim().length >= 3;
  return (
    <Modal title={props.title} onClose={props.onClose}>
      <p className="mb-2 text-sm text-slate-600">{props.hint}</p>
      <textarea
        autoFocus
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        maxLength={500}
        rows={3}
        className="w-full rounded-lg border border-slate-300 p-2 text-sm"
        placeholder="Nhập lý do (bắt buộc)"
      />
      {props.error && <p className="mt-2 text-sm text-red-600">{props.error}</p>}
      <div className="mt-4 flex justify-end gap-2">
        <button className={btn.secondary} onClick={props.onClose}>
          Đóng
        </button>
        <button className={btn.primary} disabled={!valid || props.busy} onClick={() => props.onSubmit(reason.trim())}>
          Xác nhận
        </button>
      </div>
    </Modal>
  );
}
