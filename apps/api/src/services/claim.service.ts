import { prisma } from '../config/prisma';
import { AppError } from '../lib/errors';
import { isUniqueViolation } from '../lib/prismaErrors';
import { withGroup } from '../lib/withGroup';
import { claimRepository } from '../repositories/claim.repository';
import { memberRepository } from '../repositories/member.repository';
import { settlementRepository } from '../repositories/settlement.repository';
import type { ClaimStatus } from '@prisma/client';
import { requireAdmin, requireMember } from './access';
import { toClaimDto, toMemberDto } from './mappers';

const claimNotFound = () => new AppError(404, 'CLAIM_NOT_FOUND', 'Không tìm thấy yêu cầu nhận hồ sơ');
const alreadyHandled = () =>
  new AppError(409, 'CLAIM_ALREADY_HANDLED', 'Yêu cầu này đã được xử lý (hoặc hồ sơ đã có người nhận)');

export const claimService = {
  /**
   * Thành viên (đã vào nhóm bằng mã mời) xin "nhận" hồ sơ ảo của mình để thừa hưởng lịch sử chia tiền.
   * Ghi member_claims = bảng con => FOR SHARE. MVP không hỗ trợ gộp 2 hồ sơ đều đã có giao dịch.
   */
  async createClaim(groupId: string, userId: string, targetMemberId: string) {
    try {
      return await withGroup(groupId, 'share', async (tx) => {
        const me = await requireMember(tx, groupId, userId);
        const target = await memberRepository.findActiveById(tx, groupId, targetMemberId);
        if (!target) throw new AppError(404, 'MEMBER_NOT_FOUND', 'Không tìm thấy thành viên');
        if (target.userId !== null) throw new AppError(409, 'TARGET_NOT_VIRTUAL', 'Chỉ có thể nhận hồ sơ thành viên ảo');
        if (await memberRepository.hasFinancialActivity(tx, me.id)) {
          throw new AppError(409, 'CLAIMANT_HAS_TRANSACTIONS', 'Hồ sơ hiện tại của bạn đã có giao dịch, MVP chưa hỗ trợ gộp hồ sơ');
        }
        return toClaimDto(await claimRepository.create(tx, { groupId, targetMemberId, claimantUserId: userId }));
      });
    } catch (err) {
      // uq_one_pending_claim_per_user_group
      if (isUniqueViolation(err)) throw new AppError(409, 'CLAIM_ALREADY_PENDING', 'Bạn đang có một yêu cầu chờ duyệt trong nhóm này');
      throw err;
    }
  },

  /** Admin thấy toàn bộ claim của nhóm; thành viên thường chỉ thấy claim của chính mình. */
  async listClaims(groupId: string, userId: string, status?: ClaimStatus) {
    const me = await requireMember(prisma, groupId, userId);
    const rows =
      me.role === 'ADMIN'
        ? await claimRepository.listForGroup(prisma, groupId, status)
        : await claimRepository.listForUser(prisma, groupId, userId, status);
    return rows.map(toClaimDto);
  },

  /**
   * DUYỆT CLAIM — chống race condition khi 2 Admin bấm cùng lúc. Giữ FOR SHARE (ghi bảng con).
   * Mọi bước ghi đều là UPDATE có điều kiện nguyên tử và kiểm tra count === 1; sai là ném lỗi => ROLLBACK cả transaction:
   *   1. Ẩn hồ sơ riêng của claimant rồi kiểm tra chưa có giao dịch (phải ẩn trước, nếu không uq_member_user_active bị vi phạm khi gắn user vào hồ sơ ảo)
   *   2. Gắn user vào hồ sơ ảo WHERE user_id IS NULL AND is_active  -> chỉ MỘT claim thắng
   *   3. Chuyển claim PENDING -> APPROVED (WHERE status = 'PENDING') -> chống duyệt đúp cùng claim
   *   4. Các claim PENDING khác cùng đích -> REJECTED
   */
  approveClaim(groupId: string, adminUserId: string, claimId: string) {
    return withGroup(groupId, 'share', async (tx) => {
      await requireAdmin(tx, groupId, adminUserId);

      const claim = await claimRepository.findInGroup(tx, groupId, claimId);
      if (!claim) throw claimNotFound();
      if (claim.status !== 'PENDING') throw alreadyHandled();

      const own = await memberRepository.findActiveByUser(tx, groupId, claim.claimantUserId);
      if (!own) throw new AppError(409, 'CLAIMANT_NOT_ACTIVE', 'Người yêu cầu không còn trong nhóm');

      // 1. Ẩn hồ sơ riêng TRƯỚC rồi mới kiểm tra giao dịch: UPDATE giữ row-lock trên hồ sơ này, và nếu có hóa đơn
      //    vừa được commit song song thì bước kiểm tra ngay sau đó sẽ thấy nó => ném lỗi => rollback cả việc ẩn.
      const hidden = await memberRepository.deactivateOwn(tx, { groupId, memberId: own.id, userId: claim.claimantUserId });
      if (hidden !== 1) throw alreadyHandled();
      if (await memberRepository.hasFinancialActivity(tx, own.id)) {
        throw new AppError(409, 'CLAIMANT_HAS_TRANSACTIONS', 'Hồ sơ hiện tại của người yêu cầu đã có giao dịch, MVP chưa hỗ trợ gộp');
      }
      await settlementRepository.cancelDraftsForMember(tx, groupId, own.id);

      // 2 (giữ nguyên vai trò của hồ sơ cũ để Admin không mất quyền khi nhận hồ sơ)
      const attached = await memberRepository.attachUserToVirtual(tx, {
        groupId,
        targetMemberId: claim.targetMemberId,
        userId: claim.claimantUserId,
        role: own.role,
      });
      if (attached !== 1) throw alreadyHandled();

      // 3
      const approved = await claimRepository.review(tx, { groupId, claimId, to: 'APPROVED', reviewerUserId: adminUserId });
      if (approved !== 1) throw alreadyHandled();

      // 4
      await claimRepository.rejectOthersForTarget(tx, {
        groupId,
        targetMemberId: claim.targetMemberId,
        exceptClaimId: claimId,
        reviewerUserId: adminUserId,
      });

      const member = await memberRepository.findActiveById(tx, groupId, claim.targetMemberId);
      if (!member) throw alreadyHandled();
      return toMemberDto(member, claim.claimantUserId);
    });
  },

  rejectClaim(groupId: string, adminUserId: string, claimId: string) {
    return withGroup(groupId, 'share', async (tx) => {
      await requireAdmin(tx, groupId, adminUserId);
      const claim = await claimRepository.findInGroup(tx, groupId, claimId);
      if (!claim) throw claimNotFound();
      const n = await claimRepository.review(tx, { groupId, claimId, to: 'REJECTED', reviewerUserId: adminUserId });
      if (n !== 1) throw alreadyHandled();
    });
  },
};
