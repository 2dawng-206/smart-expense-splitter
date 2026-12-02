import { describe, expect, it } from 'vitest';
import { countInFlight, splitSettleBlocks } from './settleBlocks';
import type { Settlement, SettlementAction, SuggestedTransfer } from './types';

const party = (memberId: string, isMe = false, isVirtual = false) => ({ memberId, displayName: memberId, isMe, isVirtual });
const s = (id: string, over: Partial<Settlement> & { payerId?: string; receiverId?: string; me?: 'payer' | 'receiver' | null; payerVirtual?: boolean; actions?: SettlementAction[] }): Settlement => {
  const { payerId = 'p', receiverId = 'r', me = null, payerVirtual = false, ...rest } = over;
  return {
    id, status: 'PENDING', method: 'CASH', amount: 100, referenceCode: null, proofImageUrl: null, statusReason: null,
    createdAt: '2026-12-01T00:00:00Z', submittedAt: '2026-12-01T00:00:00Z', confirmedAt: null, overdue: false, actions: [], payment: null,
    payer: party(payerId, me === 'payer', payerVirtual), receiver: party(receiverId, me === 'receiver'), ...rest,
  } as Settlement;
};
const t = (from: string, to: string, amount = 100): SuggestedTransfer => ({ from: { memberId: from, displayName: from }, to: { memberId: to, displayName: to }, amount });

describe('splitSettleBlocks — 2 khối', () => {
  it('gợi ý: mình là người trả => khối "cần trả"; mình là người nhận => khối "cần nhận"; của người khác bị ẩn', () => {
    const b = splitSettleBlocks({ myMemberId: 'me', suggestedTransfers: [t('me', 'a'), t('b', 'me'), t('x', 'y')], settlements: [] });
    expect(b.youOwe.suggestions.map((x) => x.to.memberId)).toEqual(['a']);
    expect(b.owedToYou.suggestions.map((x) => x.from.memberId)).toEqual(['b']);
  });

  it('giao dịch mình là người trả (nháp / chờ / tranh chấp) => "cần trả"', () => {
    const list = [s('1', { me: 'payer', payerId: 'me', status: 'AWAITING_PROOF', actions: ['SUBMIT_PROOF', 'CANCEL'] }), s('2', { me: 'payer', payerId: 'me', actions: ['CANCEL'] })];
    const b = splitSettleBlocks({ myMemberId: 'me', suggestedTransfers: [], settlements: list });
    expect(b.youOwe.settlements.map((x) => x.id)).toEqual(['1', '2']);
    expect(b.owedToYou.settlements).toEqual([]);
  });

  it('giao dịch người khác trả cho mình => "cần nhận" (có nút xác nhận/tranh chấp/từ chối)', () => {
    const list = [s('3', { me: 'receiver', receiverId: 'me', actions: ['CONFIRM', 'DISPUTE', 'REJECT'] })];
    const b = splitSettleBlocks({ myMemberId: 'me', suggestedTransfers: [], settlements: list });
    expect(b.owedToYou.settlements.map((x) => x.id)).toEqual(['3']);
    expect(b.youOwe.settlements).toEqual([]);
  });

  it('Admin xác nhận hộ người nhận ảo => khối "cần nhận"; rút hộ người trả ảo => khối "cần trả"', () => {
    const list = [
      s('4', { receiverId: 'virt', actions: ['CONFIRM'] }),
      s('5', { payerId: 'virt', payerVirtual: true, actions: ['CANCEL'] }),
    ];
    const b = splitSettleBlocks({ myMemberId: 'admin', suggestedTransfers: [], settlements: list });
    expect(b.owedToYou.settlements.map((x) => x.id)).toEqual(['4']);
    expect(b.youOwe.settlements.map((x) => x.id)).toEqual(['5']);
  });

  it('giao dịch giữa 2 người khác mà mình không xử lý được thì ẩn khỏi cả 2 khối; mỗi giao dịch chỉ ở 1 khối', () => {
    const list = [s('6', { payerId: 'x', receiverId: 'y' }), s('7', { me: 'receiver', receiverId: 'me', actions: ['CONFIRM'] })];
    const b = splitSettleBlocks({ myMemberId: 'me', suggestedTransfers: [], settlements: list });
    const all = [...b.youOwe.settlements, ...b.owedToYou.settlements].map((x) => x.id);
    expect(all).toEqual(['7']);
  });

  it('chưa biết mình là ai (myMemberId null) => không có gợi ý nào', () => {
    const b = splitSettleBlocks({ myMemberId: null, suggestedTransfers: [t('a', 'b')], settlements: [] });
    expect(b.youOwe.suggestions).toEqual([]);
    expect(b.owedToYou.suggestions).toEqual([]);
  });
});

describe('countInFlight (cảnh báo trả trùng)', () => {
  const list = [
    s('a', { payerId: 'me', receiverId: 'r', status: 'PENDING' }),
    s('b', { payerId: 'me', receiverId: 'r', status: 'DISPUTED' }),
    s('c', { payerId: 'me', receiverId: 'r', status: 'AWAITING_PROOF' }),
    s('d', { payerId: 'me', receiverId: 'other', status: 'PENDING' }),
  ];
  it('chỉ đếm PENDING/DISPUTED của đúng cặp', () => expect(countInFlight(list, 'me', 'r')).toBe(2));
  it('không có thì bằng 0', () => expect(countInFlight(list, 'me', 'zzz')).toBe(0));
});
