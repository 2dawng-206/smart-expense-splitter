import { useState } from 'react';
import { formatVnd } from '../lib/format';
import { useBalances, useSettlementAction, useSettlements } from '../lib/queries';
import { countInFlight, splitSettleBlocks } from '../lib/settleBlocks';
import type { Settlement, SettlementAction, SuggestedTransfer } from '../lib/types';
import { BankInfoCard } from './BankInfoCard';
import { PayDialog, type PayTarget } from './PayDialog';
import { ReasonDialog } from './ReasonDialog';
import { SettlementCard } from './SettlementCard';
import { btn } from './Modal';

type PayState = { target: PayTarget; draft?: Settlement } | null;
type ReasonState = { settlement: Settlement; action: 'DISPUTE' | 'REJECT' } | null;

/** Tab "Tất toán" với 2 khối: Bạn cần trả · Bạn cần nhận. */
export function SettleTab({ groupId }: { groupId: string }) {
  const balances = useBalances(groupId);
  const settlements = useSettlements(groupId);
  const act = useSettlementAction(groupId);
  const [pay, setPay] = useState<PayState>(null);
  const [reason, setReason] = useState<ReasonState>(null);

  if (balances.isPending || settlements.isPending) return <p className="p-4 text-slate-500">Đang tải… (máy chủ có thể mất ~30 giây khi khởi động lại)</p>;
  if (balances.error || settlements.error) return <p className="p-4 text-red-600">{(balances.error ?? settlements.error)?.message}</p>;

  const me = balances.data.members.find((m) => m.isMe);
  const myMemberId = me?.memberId ?? null;
  const blocks = splitSettleBlocks({ myMemberId, suggestedTransfers: balances.data.suggestedTransfers, settlements: settlements.data });
  const memberById = new Map(balances.data.members.map((m) => [m.memberId, m]));

  const startPay = (t: SuggestedTransfer) =>
    setPay({
      target: { receiverMemberId: t.to.memberId, receiverName: t.to.displayName, canReceiveQr: memberById.get(t.to.memberId)?.canReceiveQr ?? false, amount: t.amount },
    });

  const resumeDraft = (s: Settlement) =>
    setPay({ draft: s, target: { receiverMemberId: s.receiver.memberId, receiverName: s.receiver.displayName, canReceiveQr: true, amount: s.amount } });

  const onAction = (s: Settlement, action: Exclude<SettlementAction, 'SUBMIT_PROOF'>) => {
    if (action === 'DISPUTE' || action === 'REJECT') return setReason({ settlement: s, action });
    act.mutate({ id: s.id, action });
  };

  const cards = (list: Settlement[]) =>
    list.map((s) => <SettlementCard key={s.id} settlement={s} busy={act.isPending} onResume={resumeDraft} onAction={onAction} />);

  return (
    <div className="space-y-6">
      <BankInfoCard />
      {act.error && <p className="rounded-lg bg-red-50 p-2 text-sm text-red-700">{act.error.message}</p>}

      <section aria-labelledby="owe">
        <h2 id="owe" className="mb-2 text-base font-semibold">
          Bạn cần trả
        </h2>
        {blocks.youOwe.suggestions.length === 0 && blocks.youOwe.settlements.length === 0 && <Empty text="Bạn không còn khoản nào cần trả 🎉" />}
        <ul className="space-y-2">
          {blocks.youOwe.suggestions.map((t) => (
            <li key={`${t.from.memberId}-${t.to.memberId}`} className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3">
              <div>
                <div className="text-sm text-slate-600">Gợi ý: trả cho</div>
                <div className="font-medium">{t.to.displayName}</div>
                <div className="text-lg font-semibold">{formatVnd(t.amount)}</div>
              </div>
              <button className={btn.primary} onClick={() => startPay(t)}>
                Thanh toán
              </button>
            </li>
          ))}
          {cards(blocks.youOwe.settlements)}
        </ul>
      </section>

      <section aria-labelledby="recv">
        <h2 id="recv" className="mb-2 text-base font-semibold">
          Bạn cần nhận
        </h2>
        {blocks.owedToYou.suggestions.length === 0 && blocks.owedToYou.settlements.length === 0 && <Empty text="Chưa có khoản nào đang chờ bạn nhận" />}
        <ul className="space-y-2">
          {blocks.owedToYou.suggestions.map((t) => (
            <li key={`${t.from.memberId}-${t.to.memberId}`} className="rounded-xl border border-slate-200 bg-white p-3">
              <div className="text-sm text-slate-600">Bạn sẽ nhận từ</div>
              <div className="font-medium">{t.from.displayName}</div>
              <div className="text-lg font-semibold">{formatVnd(t.amount)}</div>
            </li>
          ))}
          {cards(blocks.owedToYou.settlements)}
        </ul>
      </section>

      {pay && myMemberId && (
        <PayDialog
          groupId={groupId}
          myMemberId={myMemberId}
          target={pay.target}
          draft={pay.draft}
          inFlightCount={countInFlight(settlements.data, myMemberId, pay.target.receiverMemberId)}
          onClose={() => setPay(null)}
        />
      )}
      {reason && (
        <ReasonDialog
          title={reason.action === 'DISPUTE' ? 'Chưa thấy tiền' : 'Từ chối khoản thanh toán'}
          hint={reason.action === 'DISPUTE' ? 'Giao dịch chuyển sang “Đang tranh chấp”; bạn sẽ chốt sau khi đối chiếu ngoài đời.' : 'Giao dịch bị từ chối và không được tính vào số dư.'}
          busy={act.isPending}
          error={act.error?.message}
          onClose={() => setReason(null)}
          onSubmit={(text) => act.mutate({ id: reason.settlement.id, action: reason.action, reason: text }, { onSuccess: () => setReason(null) })}
        />
      )}
    </div>
  );
}

const Empty = ({ text }: { text: string }) => <p className="rounded-xl border border-dashed border-slate-300 p-4 text-center text-sm text-slate-500">{text}</p>;
