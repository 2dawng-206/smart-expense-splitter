import { STATUS_LABEL, formatDateTime, formatVnd } from '../lib/format';
import type { Settlement, SettlementAction } from '../lib/types';
import { btn } from './Modal';

const BADGE: Record<Settlement['status'], string> = {
  AWAITING_PROOF: 'bg-slate-100 text-slate-700',
  PENDING: 'bg-amber-100 text-amber-800',
  DISPUTED: 'bg-red-100 text-red-700',
  CONFIRMED: 'bg-emerald-100 text-emerald-800',
  REJECTED: 'bg-red-100 text-red-700',
  CANCELLED: 'bg-slate-100 text-slate-500',
};

/** Một giao dịch + các nút hành động theo `actions` do server trả về. */
export function SettlementCard(props: {
  settlement: Settlement;
  busy: boolean;
  onResume: (s: Settlement) => void;
  onAction: (s: Settlement, action: Exclude<SettlementAction, 'SUBMIT_PROOF'>) => void;
}) {
  const s = props.settlement;
  const has = (a: SettlementAction) => s.actions.includes(a);
  const who = `${s.payer.isMe ? 'Bạn' : s.payer.displayName} → ${s.receiver.isMe ? 'Bạn' : s.receiver.displayName}`;

  return (
    <li className="rounded-xl border border-slate-200 bg-white p-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="font-medium">{who}</div>
          <div className="text-lg font-semibold">{formatVnd(s.amount)}</div>
          <div className="text-xs text-slate-500">
            {s.method === 'QR' ? `VietQR · ${s.referenceCode ?? ''}` : 'Tiền mặt'}
            {s.submittedAt && ` · gửi ${formatDateTime(s.submittedAt)}`}
          </div>
        </div>
        <div className="flex flex-col items-end gap-1">
          <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${BADGE[s.status]}`}>{STATUS_LABEL[s.status]}</span>
          {s.overdue && <span className="rounded-full bg-red-50 px-2 py-0.5 text-xs font-medium text-red-700">Chờ xác nhận quá 24h</span>}
        </div>
      </div>

      {s.statusReason && <p className="mt-2 rounded-lg bg-slate-50 p-2 text-sm text-slate-700">Lý do: {s.statusReason}</p>}
      {s.proofImageUrl && (
        <a href={s.proofImageUrl} target="_blank" rel="noreferrer" className="mt-2 inline-block text-sm text-emerald-700 underline">
          Xem ảnh chứng từ
        </a>
      )}

      {s.actions.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {has('SUBMIT_PROOF') && (
            <button className={btn.small} disabled={props.busy} onClick={() => props.onResume(s)}>
              Tải chứng từ
            </button>
          )}
          {has('CONFIRM') && (
            <button className={btn.small} disabled={props.busy} onClick={() => props.onAction(s, 'CONFIRM')}>
              Đã nhận tiền
            </button>
          )}
          {has('DISPUTE') && (
            <button className={btn.smallOutline} disabled={props.busy} onClick={() => props.onAction(s, 'DISPUTE')}>
              Chưa thấy tiền
            </button>
          )}
          {has('REJECT') && (
            <button className={btn.danger} disabled={props.busy} onClick={() => props.onAction(s, 'REJECT')}>
              Từ chối
            </button>
          )}
          {has('CANCEL') && (
            <button className={btn.danger} disabled={props.busy} onClick={() => props.onAction(s, 'CANCEL')}>
              {s.status === 'AWAITING_PROOF' ? 'Hủy' : 'Rút lại'}
            </button>
          )}
        </div>
      )}
    </li>
  );
}
