import { prisma } from '../config/prisma';
import {
  type Actor,
  type Parties,
  type SettlementAction,
  allowedActions,
  checkTransition,
  isAwaitingConfirmOverdue,
  isDraftVisible,
} from '../domain/settlementMachine';
import type { Db } from '../lib/db';
import { AppError } from '../lib/errors';
import { generateReferenceCode } from '../lib/referenceCode';
import { isReferenceCodeViolation, parseUniqueViolation } from '../lib/uniqueViolation';
import { buildVietQrUrl } from '../lib/vietqr';
import { withGroup } from '../lib/withGroup';
import { memberRepository, type MemberRow } from '../repositories/member.repository';
import { type SettlementRecord, settlementRepository } from '../repositories/settlement.repository';
import { userRepository } from '../repositories/user.repository';
import { requireMember } from './access';

const MAX_REFERENCE_ATTEMPTS = 5;

interface Viewer {
  userId: string;
  role: 'ADMIN' | 'MEMBER';
}

const actorOf = (v: Viewer, s: SettlementRecord): Actor => ({
  isPayer: s.payer.userId !== null && s.payer.userId === v.userId,
  isReceiver: s.receiver.userId !== null && s.receiver.userId === v.userId,
  isAdmin: v.role === 'ADMIN',
});

const partiesOf = (s: SettlementRecord): Parties => ({
  payerIsVirtual: s.payer.userId === null,
  receiverIsVirtual: s.receiver.userId === null,
});

/**
 * DTO gửi cho một người xem cụ thể.
 * `payment` (QR + số tài khoản người nhận) CHỈ hiện cho NGƯỜI TRẢ khi giao dịch QR còn đang cần chuyển/đối soát:
 * thông tin ngân hàng của người nhận không lộ cho các thành viên khác trong danh sách.
 */
export function toSettlementDto(s: SettlementRecord, viewer: Viewer, now = new Date()) {
  const actor = actorOf(viewer, s);
  const showPayment = s.method === 'QR' && actor.isPayer && (s.status === 'AWAITING_PROOF' || s.status === 'PENDING');
  const bank = s.receiver.bank;
  return {
    id: s.id,
    status: s.status,
    method: s.method,
    amount: s.amount,
    referenceCode: s.referenceCode,
    proofImageUrl: s.proofImageUrl,
    statusReason: s.statusReason,
    createdAt: s.createdAt,
    submittedAt: s.submittedAt,
    confirmedAt: s.confirmedAt,
    overdue: isAwaitingConfirmOverdue(s.status, s.submittedAt, now),
    payer: { memberId: s.payer.memberId, displayName: s.payer.displayName, isVirtual: s.payer.userId === null, isMe: actor.isPayer },
    receiver: { memberId: s.receiver.memberId, displayName: s.receiver.displayName, isVirtual: s.receiver.userId === null, isMe: actor.isReceiver },
    actions: allowedActions(s.status, actor, partiesOf(s)),
    payment:
      showPayment && bank && s.referenceCode
        ? {
            qrImageUrl: buildVietQrUrl({ bankCode: bank.bankCode, accountNumber: bank.accountNumber, amount: s.amount, content: s.referenceCode, accountName: bank.fullName }),
            bankCode: bank.bankCode,
            accountNumber: bank.accountNumber,
            accountName: bank.fullName,
            transferContent: s.referenceCode,
          }
        : null,
  };
}

interface CreateInput {
  payerMemberId: string;
  receiverMemberId: string;
  amount: number;
  method: 'QR' | 'CASH';
}

async function loadParties(tx: Db, groupId: string, input: CreateInput): Promise<{ payer: MemberRow; receiver: MemberRow }> {
  // Kiểm tra + khóa (FOR SHARE) cả 2 dòng thành viên: phải thuộc ĐÚNG nhóm và đang active
  const locked = await memberRepository.lockActiveForShare(tx, groupId, [input.payerMemberId, input.receiverMemberId]);
  const payer = locked.includes(input.payerMemberId) ? await memberRepository.findActiveById(tx, groupId, input.payerMemberId) : null;
  const receiver = locked.includes(input.receiverMemberId) ? await memberRepository.findActiveById(tx, groupId, input.receiverMemberId) : null;
  if (!payer || !receiver) throw new AppError(400, 'INVALID_MEMBERS', 'Người trả hoặc người nhận không thuộc nhóm này hoặc đã bị ẩn');
  return { payer, receiver };
}

async function createInTx(tx: Db, groupId: string, userId: string, input: CreateInput, referenceCode: string) {
  const me = await requireMember(tx, groupId, userId);
  const { payer, receiver } = await loadParties(tx, groupId, input);

  // Chỉ chính người trả được tạo; riêng người trả là thành viên ảo thì Admin tạo hộ
  const mayCreate = payer.userId === userId || (payer.userId === null && me.role === 'ADMIN');
  if (!mayCreate) throw new AppError(403, 'FORBIDDEN', 'Bạn chỉ có thể tạo thanh toán cho chính mình (Admin được tạo hộ thành viên ảo)');

  if (input.method === 'QR') {
    // Người nhận là thành viên ảo hoặc chưa điền ngân hàng => không sinh VietQR, chỉ mở CASH
    const bank = receiver.userId === null ? null : await userRepository.findBank(tx, receiver.userId);
    if (payer.userId === null || !bank) {
      throw new AppError(400, 'QR_NOT_AVAILABLE', 'Không thể tạo VietQR (người nhận là thành viên ảo hoặc chưa cập nhật tài khoản ngân hàng, hoặc người trả là thành viên ảo). Hãy chọn tiền mặt.');
    }
  }

  // Đếm TRƯỚC khi ghi để giao dịch vừa tạo không tự tính vào cảnh báo
  const inFlight = await settlementRepository.countInFlightForPair(tx, groupId, input.payerMemberId, input.receiverMemberId);

  let id: string;
  let reusedDraft = false;
  if (input.method === 'QR') {
    const r = await settlementRepository.upsertQrDraft(tx, { groupId, ...input, referenceCode, userId });
    id = r.id;
    reusedDraft = !r.inserted;
  } else {
    id = await settlementRepository.createCash(tx, { groupId, ...input, userId });
  }

  const record = await settlementRepository.findInGroup(tx, groupId, id);
  if (!record) throw new AppError(404, 'SETTLEMENT_NOT_FOUND', 'Không tìm thấy giao dịch');
  return {
    settlement: toSettlementDto(record, { userId, role: me.role }),
    reusedDraft,
    duplicateWarning: inFlight > 0 ? { inFlightCount: inFlight } : null,
  };
}

interface TransitionExtra {
  proofImageUrl?: string;
  reason?: string;
}

export const settlementService = {
  /** Danh sách giao dịch của nhóm. Bản nháp chỉ hiện cho người trả và chỉ khi chưa quá 24h. */
  async list(groupId: string, userId: string, scope: 'active' | 'history') {
    const me = await requireMember(prisma, groupId, userId);
    const now = new Date();
    const rows = scope === 'active' ? await settlementRepository.listActive(prisma, groupId) : await settlementRepository.listHistory(prisma, groupId);
    const viewer = { userId, role: me.role };
    return rows
      .filter((s) => s.status !== 'AWAITING_PROOF' || (actorOf(viewer, s).isPayer && isDraftVisible(s.createdAt, now)))
      .map((s) => toSettlementDto(s, viewer, now));
  },

  /**
   * Tạo thanh toán. Ghi bảng con => FOR SHARE.
   * QR: upsert nguyên tử bản nháp; nếu trùng đúng constraint reference_code => sinh mã mới, thử lại (tối đa 5 lần).
   *     Một statement lỗi làm hỏng cả transaction Postgres nên mỗi lần thử là một transaction mới.
   * Mọi lỗi 23505 khác => 409 Conflict.
   */
  async create(groupId: string, userId: string, input: CreateInput) {
    if (input.payerMemberId === input.receiverMemberId) {
      throw new AppError(400, 'SAME_PARTY', 'Người trả và người nhận phải khác nhau');
    }
    if (input.method === 'CASH') {
      return withGroup(groupId, 'share', (tx) => createInTx(tx, groupId, userId, input, ''));
    }

    for (let attempt = 1; attempt <= MAX_REFERENCE_ATTEMPTS; attempt++) {
      try {
        return await withGroup(groupId, 'share', (tx) => createInTx(tx, groupId, userId, input, generateReferenceCode()));
      } catch (err) {
        const violation = parseUniqueViolation(err);
        if (!violation) throw err;
        if (!isReferenceCodeViolation(violation)) throw new AppError(409, 'CONFLICT', 'Dữ liệu bị trùng, vui lòng thử lại');
        // trùng mã đối soát: vòng lặp sinh mã mới
      }
    }
    throw new AppError(503, 'REFERENCE_CODE_EXHAUSTED', 'Không tạo được mã đối soát, vui lòng thử lại');
  },

  submitProof(groupId: string, userId: string, settlementId: string, proofImageUrl: string) {
    return runTransition(groupId, userId, settlementId, 'SUBMIT_PROOF', { proofImageUrl });
  },
  cancel(groupId: string, userId: string, settlementId: string) {
    return runTransition(groupId, userId, settlementId, 'CANCEL', {});
  },
  confirm(groupId: string, userId: string, settlementId: string) {
    return runTransition(groupId, userId, settlementId, 'CONFIRM', {});
  },
  dispute(groupId: string, userId: string, settlementId: string, reason: string) {
    return runTransition(groupId, userId, settlementId, 'DISPUTE', { reason });
  },
  reject(groupId: string, userId: string, settlementId: string, reason: string) {
    return runTransition(groupId, userId, settlementId, 'REJECT', { reason });
  },
};

/** Thực thi một chuyển trạng thái: kiểm tra quyền bằng state machine rồi UPDATE nguyên tử có điều kiện. */
async function runTransition(groupId: string, userId: string, settlementId: string, action: SettlementAction, extra: TransitionExtra) {
  return withGroup(groupId, 'share', async (tx) => {
    const me = await requireMember(tx, groupId, userId);
    const record = await settlementRepository.findInGroup(tx, groupId, settlementId);
    if (!record) throw new AppError(404, 'SETTLEMENT_NOT_FOUND', 'Không tìm thấy giao dịch');

    const check = checkTransition(action, record.status, actorOf({ userId, role: me.role }, record), partiesOf(record));
    if (!check.ok) {
      throw check.code === 'FORBIDDEN'
        ? new AppError(403, 'FORBIDDEN', 'Bạn không có quyền thực hiện thao tác này')
        : new AppError(409, 'INVALID_TRANSITION', `Không thể thực hiện thao tác này khi giao dịch đang ở trạng thái ${record.status}`);
    }

    const now = new Date();
    const changed = await settlementRepository.transition(tx, {
      groupId,
      settlementId,
      from: check.from,
      to: check.to,
      // Ràng buộc đúng bên theo quyền đã kiểm tra: người trả khi nộp chứng từ; người nhận khi xác nhận/tranh chấp/từ chối
      ...(action === 'SUBMIT_PROOF' && { payerMemberId: record.payer.memberId }),
      ...((action === 'CONFIRM' || action === 'DISPUTE' || action === 'REJECT') && { receiverMemberId: record.receiver.memberId }),
      data:
        action === 'SUBMIT_PROOF'
          ? { proofImageUrl: extra.proofImageUrl!, submittedAt: now }
          : action === 'CONFIRM'
            ? { confirmedByUserId: userId, confirmedAt: now }
            : action === 'DISPUTE' || action === 'REJECT'
              ? { statusReason: extra.reason! }
              : {},
    });
    if (changed !== 1) {
      throw new AppError(409, 'SETTLEMENT_STATE_CHANGED', 'Giao dịch vừa được người khác xử lý, hãy tải lại');
    }

    const updated = await settlementRepository.findInGroup(tx, groupId, settlementId);
    if (!updated) throw new AppError(404, 'SETTLEMENT_NOT_FOUND', 'Không tìm thấy giao dịch');
    return toSettlementDto(updated, { userId, role: me.role }, now);
  });
}
