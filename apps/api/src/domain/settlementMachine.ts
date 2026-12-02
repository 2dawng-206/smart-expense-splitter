/**
 * STATE MACHINE 6 trạng thái của `settlements` (thuần, không đụng DB/HTTP).
 *
 *   AWAITING_PROOF --SUBMIT_PROOF--> PENDING --CONFIRM--> CONFIRMED
 *        |                             |  \--DISPUTE--> DISPUTED --CONFIRM--> CONFIRMED
 *        |                             |  \--REJECT---> REJECTED   \--REJECT--> REJECTED
 *        \--CANCEL--> CANCELLED        \--CANCEL--> CANCELLED
 *
 * CONFIRMED / REJECTED / CANCELLED là trạng thái cuối. Hệ thống còn tự hủy AWAITING_PROOF khi
 * lưu trữ nhóm / ẩn thành viên (thực hiện ở repository, không phải hành động của người dùng).
 */
export type SettlementStatus = 'AWAITING_PROOF' | 'PENDING' | 'CONFIRMED' | 'DISPUTED' | 'REJECTED' | 'CANCELLED';
export type SettlementAction = 'SUBMIT_PROOF' | 'CANCEL' | 'CONFIRM' | 'DISPUTE' | 'REJECT';

export const ALL_ACTIONS: readonly SettlementAction[] = ['SUBMIT_PROOF', 'CANCEL', 'CONFIRM', 'DISPUTE', 'REJECT'];

/** Người thao tác đứng ở vị trí nào trong giao dịch này. isPayer/isReceiver chỉ đúng với THÀNH VIÊN THẬT (có tài khoản). */
export interface Actor {
  isPayer: boolean;
  isReceiver: boolean;
  isAdmin: boolean;
}

export interface Parties {
  payerIsVirtual: boolean;
  receiverIsVirtual: boolean;
}

interface Rule {
  from: readonly SettlementStatus[];
  to: SettlementStatus;
  requiresReason: boolean;
  allowed: (actor: Actor, parties: Parties, status: SettlementStatus) => boolean;
}

const RULES: Record<SettlementAction, Rule> = {
  // Người trả up ảnh chứng từ
  SUBMIT_PROOF: { from: ['AWAITING_PROOF'], to: 'PENDING', requiresReason: false, allowed: (a) => a.isPayer },
  // Bản nháp: người trả hoặc Admin. Đã nộp chứng từ (PENDING): người trả rút lại, Admin chỉ rút hộ khi người trả là thành viên ảo.
  CANCEL: {
    from: ['AWAITING_PROOF', 'PENDING'],
    to: 'CANCELLED',
    requiresReason: false,
    allowed: (a, p, status) => a.isPayer || (a.isAdmin && (status === 'AWAITING_PROOF' || p.payerIsVirtual)),
  },
  // Người nhận xác nhận; Admin chỉ xác nhận hộ khi người nhận là thành viên ảo
  CONFIRM: {
    from: ['PENDING', 'DISPUTED'],
    to: 'CONFIRMED',
    requiresReason: false,
    allowed: (a, p) => a.isReceiver || (a.isAdmin && p.receiverIsVirtual),
  },
  // Tranh chấp / từ chối: chỉ người nhận, bắt buộc nhập lý do
  DISPUTE: { from: ['PENDING'], to: 'DISPUTED', requiresReason: true, allowed: (a) => a.isReceiver },
  REJECT: { from: ['PENDING', 'DISPUTED'], to: 'REJECTED', requiresReason: true, allowed: (a) => a.isReceiver },
};

export type TransitionCheck =
  | { ok: true; to: SettlementStatus; from: readonly SettlementStatus[]; requiresReason: boolean }
  | { ok: false; code: 'INVALID_TRANSITION' | 'FORBIDDEN' };

/** Hành động này có hợp lệ ở trạng thái hiện tại không (INVALID_TRANSITION), và người này có quyền không (FORBIDDEN)? */
export function checkTransition(
  action: SettlementAction,
  status: SettlementStatus,
  actor: Actor,
  parties: Parties,
): TransitionCheck {
  const rule = RULES[action];
  if (!rule.from.includes(status)) return { ok: false, code: 'INVALID_TRANSITION' };
  if (!rule.allowed(actor, parties, status)) return { ok: false, code: 'FORBIDDEN' };
  return { ok: true, to: rule.to, from: rule.from, requiresReason: rule.requiresReason };
}

/** Các hành động người này được phép làm lúc này (UI dùng để hiện nút; server vẫn kiểm tra lại khi thực thi). */
export function allowedActions(status: SettlementStatus, actor: Actor, parties: Parties): SettlementAction[] {
  return ALL_ACTIONS.filter((action) => checkTransition(action, status, actor, parties).ok);
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Nhãn "Chờ xác nhận quá 24h": tính từ submitted_at (KHÔNG phải created_at). */
export function isAwaitingConfirmOverdue(status: SettlementStatus, submittedAt: Date | null, now: Date): boolean {
  return status === 'PENDING' && submittedAt !== null && now.getTime() - submittedAt.getTime() > DAY_MS;
}

/** Bản nháp QR quá 24h bị ẩn khỏi danh sách (vẫn tái sử dụng được khi người trả bấm "Thanh toán" lại). */
export function isDraftVisible(createdAt: Date, now: Date): boolean {
  return now.getTime() - createdAt.getTime() <= DAY_MS;
}
