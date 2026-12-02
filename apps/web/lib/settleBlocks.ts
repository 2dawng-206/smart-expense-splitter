import type { Settlement, SuggestedTransfer } from './types';

export interface Block {
  /** Gợi ý chuyển tiền tối ưu (từ sổ cái, tính trên effective_net) */
  suggestions: SuggestedTransfer[];
  /** Giao dịch đang diễn ra */
  settlements: Settlement[];
}

export interface SettleBlocks {
  youOwe: Block;
  owedToYou: Block;
}

/**
 * Tab Tất toán gồm 2 khối:
 *  1. "Bạn cần trả"  : gợi ý mình là người trả + giao dịch mình đã tạo (bản nháp / chờ xác nhận / tranh chấp)
 *  2. "Bạn cần nhận" : gợi ý mình là người nhận + giao dịch người khác trả cho mình cần mình xử lý
 * Mỗi giao dịch chỉ xuất hiện ở MỘT khối. Giao dịch giữa 2 người khác mà mình không xử lý được thì ẩn.
 * Admin xử lý hộ thành viên ảo cũng thấy giao dịch đó (server trả `actions` chứa hành động được phép).
 */
export function splitSettleBlocks(p: {
  myMemberId: string | null;
  suggestedTransfers: SuggestedTransfer[];
  settlements: Settlement[];
}): SettleBlocks {
  const me = p.myMemberId;
  const incoming = (s: Settlement) => s.receiver.isMe || s.actions.includes('CONFIRM');
  const outgoing = (s: Settlement) => s.payer.isMe || (s.payer.isVirtual && s.actions.length > 0);

  return {
    youOwe: {
      suggestions: p.suggestedTransfers.filter((t) => me !== null && t.from.memberId === me),
      settlements: p.settlements.filter((s) => !incoming(s) && outgoing(s)),
    },
    owedToYou: {
      suggestions: p.suggestedTransfers.filter((t) => me !== null && t.to.memberId === me),
      settlements: p.settlements.filter(incoming),
    },
  };
}

/** Số giao dịch đang chờ xác nhận / tranh chấp của cặp (payer -> receiver): dùng để cảnh báo trả trùng (không chặn cứng). */
export function countInFlight(settlements: Settlement[], payerMemberId: string, receiverMemberId: string): number {
  return settlements.filter(
    (s) => s.payer.memberId === payerMemberId && s.receiver.memberId === receiverMemberId && (s.status === 'PENDING' || s.status === 'DISPUTED'),
  ).length;
}
