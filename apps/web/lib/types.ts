export interface User {
  id: string;
  email: string;
  fullName: string;
  avatarUrl: string | null;
  bankCode: string | null;
  bankAccountNumber: string | null;
}

export interface GroupSummary {
  id: string;
  name: string;
  status: 'ACTIVE' | 'ARCHIVED';
  myRole: 'ADMIN' | 'MEMBER';
  memberCount: number;
}

export type SettlementStatus = 'AWAITING_PROOF' | 'PENDING' | 'CONFIRMED' | 'DISPUTED' | 'REJECTED' | 'CANCELLED';
export type SettlementAction = 'SUBMIT_PROOF' | 'CANCEL' | 'CONFIRM' | 'DISPUTE' | 'REJECT';

export interface SettlementParty {
  memberId: string;
  displayName: string;
  isVirtual: boolean;
  isMe: boolean;
}

/** Chỉ có khi người xem là NGƯỜI TRẢ của giao dịch QR đang cần chuyển/đối soát. */
export interface Payment {
  qrImageUrl: string;
  bankCode: string;
  accountNumber: string;
  accountName: string;
  transferContent: string;
}

export interface Settlement {
  id: string;
  status: SettlementStatus;
  method: 'QR' | 'CASH';
  amount: number;
  referenceCode: string | null;
  proofImageUrl: string | null;
  statusReason: string | null;
  createdAt: string;
  submittedAt: string | null;
  confirmedAt: string | null;
  /** "Chờ xác nhận quá 24h" (tính từ submittedAt, do server quyết định) */
  overdue: boolean;
  payer: SettlementParty;
  receiver: SettlementParty;
  /** Các hành động người xem được phép (server là nguồn sự thật, UI chỉ hiển thị nút) */
  actions: SettlementAction[];
  payment: Payment | null;
}

export interface BalanceMember {
  memberId: string;
  displayName: string;
  isActive: boolean;
  isVirtual: boolean;
  isMe: boolean;
  canReceiveQr: boolean;
  net: number;
  effectiveNet: number;
}

export interface SuggestedTransfer {
  from: { memberId: string; displayName: string };
  to: { memberId: string; displayName: string };
  amount: number;
}

export interface Balances {
  algorithm: 'DP' | 'GREEDY';
  members: BalanceMember[];
  suggestedTransfers: SuggestedTransfer[];
}

export interface CreateSettlementResult {
  settlement: Settlement;
  reusedDraft: boolean;
  duplicateWarning: { inFlightCount: number } | null;
}
