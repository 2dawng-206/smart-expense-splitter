import { useRef, useState } from 'react';
import { compressImage } from '../lib/compressImage';
import { formatVnd } from '../lib/format';
import { useCreateSettlement, useSubmitProof } from '../lib/queries';
import type { Settlement } from '../lib/types';
import { Modal, btn } from './Modal';

export interface PayTarget {
  receiverMemberId: string;
  receiverName: string;
  canReceiveQr: boolean;
  amount: number;
}

type Step = 'choose' | 'qr' | 'done';

/**
 * Luồng thanh toán của NGƯỜI TRẢ:
 *   choose (số tiền + QR/tiền mặt) -> qr (hiện VietQR, tải chứng từ) -> done
 * `draft`: tiếp tục một bản nháp QR đang chờ chứng từ (đi thẳng vào bước qr).
 */
export function PayDialog(props: {
  groupId: string;
  myMemberId: string;
  target: PayTarget;
  draft?: Settlement;
  inFlightCount: number;
  onClose: () => void;
}) {
  const { groupId, myMemberId, target, draft } = props;
  const [step, setStep] = useState<Step>(draft ? 'qr' : 'choose');
  const [amount, setAmount] = useState(String(target.amount));
  const [method, setMethod] = useState<'QR' | 'CASH'>(target.canReceiveQr ? 'QR' : 'CASH');
  const [settlement, setSettlement] = useState<Settlement | null>(draft ?? null);
  const [note, setNote] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const create = useCreateSettlement(groupId);
  const submitProof = useSubmitProof(groupId);
  const amountNum = Number(amount);
  const amountValid = Number.isInteger(amountNum) && amountNum >= 1 && amountNum <= 10_000_000_000;

  async function onContinue() {
    const r = await create.mutateAsync({ payerMemberId: myMemberId, receiverMemberId: target.receiverMemberId, amount: amountNum, method });
    if (method === 'CASH') return setStep('done');
    setSettlement(r.settlement);
    if (r.reusedDraft) setNote('Đã dùng lại bản nháp trước đó (giữ nguyên mã chuyển khoản).');
    setStep('qr');
  }

  async function onPickFile(file: File | undefined) {
    if (!file || !settlement) return;
    setUploadError(null);
    try {
      await submitProof.mutateAsync({ id: settlement.id, file: await compressImage(file) });
      setStep('done');
    } catch (e) {
      setUploadError(e instanceof Error ? e.message : 'Tải ảnh thất bại');
    }
  }

  const p = settlement?.payment;

  return (
    <Modal title={`Thanh toán cho ${target.receiverName}`} onClose={props.onClose}>
      {step === 'choose' && (
        <div className="space-y-4">
          {props.inFlightCount > 0 && (
            <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
              ⚠ Bạn đang có {props.inFlightCount} khoản trả cho người này chưa được xác nhận. Hãy chắc chắn không trả trùng (vẫn có thể tiếp tục).
            </div>
          )}
          <label className="block text-sm">
            Số tiền (VND)
            <input value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ''))} inputMode="numeric" className="mt-1 w-full rounded-lg border border-slate-300 p-2 text-lg" />
            {amountValid && <span className="text-slate-500">{formatVnd(amountNum)}</span>}
          </label>

          <fieldset className="space-y-2 text-sm">
            <label className={`flex items-start gap-2 rounded-lg border p-3 ${method === 'QR' ? 'border-emerald-500 bg-emerald-50' : 'border-slate-200'} ${!target.canReceiveQr ? 'opacity-60' : ''}`}>
              <input type="radio" checked={method === 'QR'} disabled={!target.canReceiveQr} onChange={() => setMethod('QR')} className="mt-1" />
              <span>
                <b>Chuyển khoản VietQR</b>
                <br />
                <span className="text-slate-500">
                  {target.canReceiveQr ? 'Quét mã, chuyển khoản rồi tải ảnh chứng từ.' : `${target.receiverName} là thành viên ảo hoặc chưa cập nhật tài khoản ngân hàng.`}
                </span>
              </span>
            </label>
            <label className={`flex items-start gap-2 rounded-lg border p-3 ${method === 'CASH' ? 'border-emerald-500 bg-emerald-50' : 'border-slate-200'}`}>
              <input type="radio" checked={method === 'CASH'} onChange={() => setMethod('CASH')} className="mt-1" />
              <span>
                <b>Tiền mặt</b>
                <br />
                <span className="text-slate-500">Gửi yêu cầu, người nhận xác nhận khi đã nhận tiền.</span>
              </span>
            </label>
          </fieldset>

          {create.error && <p className="text-sm text-red-600">{create.error.message}</p>}
          <div className="flex justify-end gap-2">
            <button className={btn.secondary} onClick={props.onClose}>
              Đóng
            </button>
            <button className={btn.primary} disabled={!amountValid || create.isPending} onClick={() => void onContinue()}>
              {create.isPending ? 'Đang tạo…' : 'Tiếp tục'}
            </button>
          </div>
        </div>
      )}

      {step === 'qr' && settlement && (
        <div className="space-y-4 text-center">
          {note && <p className="rounded-lg bg-sky-50 p-2 text-sm text-sky-800">{note}</p>}
          {p ? (
            <>
              <img src={p.qrImageUrl} alt={`Mã VietQR chuyển ${formatVnd(settlement.amount)}`} className="mx-auto w-64 rounded-lg border border-slate-200" />
              <dl className="mx-auto max-w-xs space-y-1 text-left text-sm">
                <Row label="Số tiền" value={formatVnd(settlement.amount)} />
                <Row label="Ngân hàng" value={p.bankCode} />
                <Row label="Số tài khoản" value={p.accountNumber} copy />
                <Row label="Chủ tài khoản" value={p.accountName} />
                <Row label="Nội dung CK" value={p.transferContent} copy />
              </dl>
              <p className="text-xs text-slate-500">Giữ nguyên nội dung chuyển khoản để người nhận đối soát.</p>
            </>
          ) : (
            <p className="text-sm text-slate-600">Không có thông tin QR cho giao dịch này.</p>
          )}

          <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => void onPickFile(e.target.files?.[0])} />
          {(uploadError || submitProof.error) && <p className="text-sm text-red-600">{uploadError ?? submitProof.error?.message}</p>}
          <button className={`${btn.primary} w-full`} disabled={submitProof.isPending} onClick={() => fileRef.current?.click()}>
            {submitProof.isPending ? 'Đang nén & tải ảnh…' : 'Tôi đã chuyển — tải ảnh chứng từ'}
          </button>
          <button className={`${btn.secondary} w-full`} onClick={props.onClose}>
            Để sau (giữ bản nháp)
          </button>
        </div>
      )}

      {step === 'done' && (
        <div className="space-y-4 text-center">
          <div className="text-4xl">✅</div>
          <p className="text-sm text-slate-700">Đã gửi! {target.receiverName} sẽ xác nhận khi nhận được tiền. Trạng thái hiển thị ở mục “Chờ xác nhận”.</p>
          <button className={btn.primary} onClick={props.onClose}>
            Xong
          </button>
        </div>
      )}
    </Modal>
  );
}

function Row({ label, value, copy }: { label: string; value: string; copy?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <dt className="text-slate-500">{label}</dt>
      <dd className="flex items-center gap-2 font-medium">
        {value}
        {copy && (
          <button className="text-xs text-emerald-700 underline" onClick={() => void navigator.clipboard?.writeText(value)}>
            Sao chép
          </button>
        )}
      </dd>
    </div>
  );
}
