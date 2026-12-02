import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { formatDateTime } from '../lib/format';
import { useClaims, useGroupAdminActions, useMemberActions } from '../lib/queries';
import type { Claim, GroupDetail, Member } from '../lib/types';
import { btn } from './Modal';

const CLAIM_LABEL = { PENDING: 'Chờ duyệt', APPROVED: 'Đã duyệt', REJECTED: 'Bị từ chối' } as const;
const CLAIM_BADGE = { PENDING: 'bg-amber-100 text-amber-800', APPROVED: 'bg-emerald-100 text-emerald-800', REJECTED: 'bg-slate-100 text-slate-600' } as const;

const origin = () => (typeof window === 'undefined' ? '' : window.location.origin);

/** Tab Thành viên: mời, thành viên ảo, xóa mềm/rời nhóm, luồng claim hồ sơ ảo, quản trị nhóm. */
export function MembersTab({ group }: { group: GroupDetail }) {
  const navigate = useNavigate();
  const { state: auth } = useAuth();
  const myEmail = auth.status === 'authed' ? auth.user.email : null;
  const claims = useClaims(group.id);
  const actions = useMemberActions(group.id);
  const admin = useGroupAdminActions(group.id);
  const [name, setName] = useState('');
  const isAdmin = group.myRole === 'ADMIN';
  const archived = group.status === 'ARCHIVED';

  const active = group.members.filter((m) => m.isActive);
  const hidden = group.members.filter((m) => !m.isActive);
  const virtualTargets = active.filter((m) => m.isVirtual);
  const allClaims = claims.data ?? [];
  const mine = allClaims.filter((c) => c.claimant.email === myEmail); // Admin nhận cả claim của người khác nên phải lọc ra claim của chính mình
  const hasPending = mine.some((c) => c.status === 'PENDING');
  const pendingForReview = isAdmin ? allClaims.filter((c) => c.status === 'PENDING') : [];
  const othersHistory = isAdmin ? allClaims.filter((c) => c.status !== 'PENDING' && c.claimant.email !== myEmail) : [];
  const error = actions.addVirtual.error ?? actions.remove.error ?? actions.createClaim.error ?? actions.reviewClaim.error ?? admin.regenerateInvite.error ?? admin.archive.error ?? admin.reopen.error;

  const onRemove = (m: Member) => {
    const self = m.isMe;
    const msg = self ? 'Rời nhóm này? Hồ sơ của bạn sẽ bị ẩn (lịch sử chia tiền vẫn được giữ).' : `Ẩn “${m.displayName}” khỏi nhóm? Các hóa đơn có người này sẽ bị khóa không sửa được.`;
    if (window.confirm(msg)) actions.remove.mutate(m.id, { onSuccess: () => self && navigate('/') });
  };

  return (
    <div className="space-y-6">
      {error && <p className="rounded-lg bg-red-50 p-2 text-sm text-red-700">{error.message}</p>}

      {/* ----------------------------- Mời thành viên ----------------------------- */}
      <section aria-labelledby="invite" className="space-y-2">
        <h2 id="invite" className="text-base font-semibold">Mời thành viên</h2>
        {group.invite ? (
          <div className="rounded-xl border border-slate-200 bg-white p-3 text-sm">
            <div className="break-all rounded-lg bg-slate-50 p-2 font-mono text-xs">{`${origin()}/join/${group.invite.code}`}</div>
            <p className="mt-1 text-xs text-slate-500">Hết hạn lúc {formatDateTime(group.invite.expiresAt)}. Ai có link và đăng nhập đều vào được nhóm — chỉ gửi cho người tin cậy.</p>
            <div className="mt-2 flex gap-2">
              <button className={btn.small} onClick={() => void navigator.clipboard?.writeText(`${origin()}/join/${group.invite!.code}`)}>
                Sao chép link
              </button>
              <button className={btn.smallOutline} disabled={archived || admin.regenerateInvite.isPending} onClick={() => window.confirm('Tạo link mới? Link cũ sẽ hết hiệu lực ngay.') && admin.regenerateInvite.mutate()}>
                Tạo link mới
              </button>
            </div>
          </div>
        ) : (
          <p className="rounded-xl border border-dashed border-slate-300 p-3 text-sm text-slate-500">Chỉ Admin của nhóm xem và tạo được link mời.</p>
        )}
      </section>

      {/* ----------------------------- Danh sách thành viên ----------------------------- */}
      <section aria-labelledby="members" className="space-y-2">
        <h2 id="members" className="text-base font-semibold">Thành viên ({active.length})</h2>
        <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
          {active.map((m) => (
            <li key={m.id} className="flex items-center gap-2 p-3 text-sm">
              <span className="min-w-0 flex-1">
                <span className="font-medium">{m.displayName}</span>
                {m.isMe && <Tag tone="emerald">Bạn</Tag>}
                {m.role === 'ADMIN' && <Tag tone="sky">Admin</Tag>}
                {m.isVirtual && <Tag tone="slate">Ảo</Tag>}
              </span>
              {(m.isMe || (isAdmin && !archived)) && (
                <button className={btn.danger} disabled={archived || actions.remove.isPending} onClick={() => onRemove(m)}>
                  {m.isMe ? 'Rời nhóm' : 'Ẩn'}
                </button>
              )}
            </li>
          ))}
        </ul>
        {hidden.length > 0 && <p className="text-xs text-slate-500">Đã ẩn/rời nhóm: {hidden.map((m) => m.displayName).join(', ')}</p>}

        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim()) actions.addVirtual.mutate(name.trim(), { onSuccess: () => setName('') });
          }}
        >
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={50} placeholder="Thêm người chưa có tài khoản (vd: Nam)" className="min-w-0 flex-1 rounded-lg border border-slate-300 p-2 text-sm" disabled={archived} />
          <button className={btn.primary} disabled={archived || !name.trim() || actions.addVirtual.isPending}>
            Thêm
          </button>
        </form>
        <p className="text-xs text-slate-500">Thành viên ảo vẫn được chia tiền. Khi người đó có tài khoản, họ có thể “nhận lại” hồ sơ để thừa hưởng lịch sử.</p>
      </section>

      {/* ----------------------------- Claim ----------------------------- */}
      <section aria-labelledby="claims" className="space-y-3">
        <h2 id="claims" className="text-base font-semibold">Nhận lại hồ sơ thành viên ảo</h2>
        <p className="text-xs text-slate-500">
          Nếu ai đó từng thêm bạn dưới tên một thành viên ảo, hãy chọn đúng hồ sơ đó. Admin duyệt xong, toàn bộ lịch sử chia tiền của hồ sơ ảo sẽ thuộc về tài khoản của bạn.
          Điều kiện: hồ sơ hiện tại của bạn chưa có giao dịch nào.
        </p>

        {virtualTargets.length === 0 ? (
          <p className="rounded-xl border border-dashed border-slate-300 p-3 text-sm text-slate-500">Nhóm chưa có thành viên ảo nào.</p>
        ) : (
          <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
            {virtualTargets.map((m) => (
              <li key={m.id} className="flex items-center justify-between gap-2 p-3 text-sm">
                <span>{m.displayName}</span>
                <button
                  className={btn.smallOutline}
                  disabled={archived || hasPending || actions.createClaim.isPending}
                  onClick={() => window.confirm(`Gửi yêu cầu nhận hồ sơ “${m.displayName}”?`) && actions.createClaim.mutate(m.id)}
                >
                  Đây là tôi
                </button>
              </li>
            ))}
          </ul>
        )}
        {hasPending && <p className="text-xs text-amber-700">Bạn đang có một yêu cầu chờ duyệt; chờ Admin xử lý trước khi gửi yêu cầu khác.</p>}

        {isAdmin && pendingForReview.length > 0 && (
          <div className="space-y-2">
            <h3 className="text-sm font-medium">Yêu cầu chờ bạn duyệt</h3>
            <ul className="space-y-2">
              {pendingForReview.map((c) => (
                <ClaimReview key={c.id} claim={c} busy={actions.reviewClaim.isPending || archived} onDecide={(decision) => actions.reviewClaim.mutate({ claimId: c.id, decision })} />
              ))}
            </ul>
          </div>
        )}

        {mine.length > 0 && <ClaimList title="Yêu cầu của bạn" claims={mine} />}
        {othersHistory.length > 0 && <ClaimList title="Lịch sử yêu cầu của thành viên" claims={othersHistory} showClaimant />}
      </section>

      {/* ----------------------------- Quản trị nhóm ----------------------------- */}
      {isAdmin && (
        <section aria-labelledby="admin" className="space-y-2">
          <h2 id="admin" className="text-base font-semibold">Quản trị nhóm</h2>
          {archived ? (
            <button className={btn.primary} disabled={admin.reopen.isPending} onClick={() => admin.reopen.mutate()}>
              Mở lại nhóm
            </button>
          ) : (
            <button className={btn.danger} disabled={admin.archive.isPending} onClick={() => window.confirm('Lưu trữ nhóm? Nhóm chuyển sang chỉ đọc và các bản nháp QR chưa nộp chứng từ sẽ bị hủy.') && admin.archive.mutate()}>
              Lưu trữ nhóm
            </button>
          )}
        </section>
      )}
    </div>
  );
}

function ClaimList({ title, claims, showClaimant }: { title: string; claims: Claim[]; showClaimant?: boolean }) {
  return (
    <div>
      <h3 className="mb-1 text-sm font-medium">{title}</h3>
      <ul className="space-y-1 text-sm">
        {claims.map((c) => (
          <li key={c.id} className="flex items-center justify-between rounded-lg bg-white p-2">
            <span>
              {showClaimant && <b>{c.claimant.fullName} → </b>}
              Hồ sơ “{c.target.displayName}”
            </span>
            <span className={`rounded-full px-2 py-0.5 text-xs ${CLAIM_BADGE[c.status]}`}>{CLAIM_LABEL[c.status]}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function ClaimReview({ claim, busy, onDecide }: { claim: Claim; busy: boolean; onDecide: (d: 'approve' | 'reject') => void }) {
  return (
    <li className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm">
      <div>
        <b>{claim.claimant.fullName}</b> <span className="text-slate-500">({claim.claimant.email})</span>
      </div>
      <div className="text-slate-700">muốn nhận hồ sơ “{claim.target.displayName}”</div>
      <div className="mt-2 flex gap-2">
        <button className={btn.small} disabled={busy} onClick={() => onDecide('approve')}>
          Duyệt
        </button>
        <button className={btn.danger} disabled={busy} onClick={() => onDecide('reject')}>
          Từ chối
        </button>
      </div>
    </li>
  );
}

const TONE = { emerald: 'bg-emerald-100 text-emerald-800', sky: 'bg-sky-100 text-sky-800', slate: 'bg-slate-100 text-slate-600' } as const;
const Tag = ({ tone, children }: { tone: keyof typeof TONE; children: string }) => <span className={`ml-1.5 rounded-full px-2 py-0.5 text-xs ${TONE[tone]}`}>{children}</span>;
