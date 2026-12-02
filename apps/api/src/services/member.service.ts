import { prisma } from '../config/prisma';
import { AppError } from '../lib/errors';
import { withGroup } from '../lib/withGroup';
import { claimRepository } from '../repositories/claim.repository';
import { memberRepository } from '../repositories/member.repository';
import { settlementRepository } from '../repositories/settlement.repository';
import { requireMember } from './access';
import { toMemberDto } from './mappers';

export const memberService = {
  async listMembers(groupId: string, userId: string) {
    await requireMember(prisma, groupId, userId);
    const members = await memberRepository.listByGroup(prisma, groupId);
    return members.map((m) => toMemberDto(m, userId));
  },

  /** Thêm thành viên ảo (người chưa có tài khoản) = ghi bảng con => FOR SHARE. Mọi thành viên active đều được thêm. */
  addVirtualMember(groupId: string, userId: string, displayName: string) {
    return withGroup(groupId, 'share', async (tx) => {
      await requireMember(tx, groupId, userId);
      const member = await memberRepository.create(tx, { groupId, userId: null, displayName, role: 'MEMBER' });
      return toMemberDto(member, userId);
    });
  },

  /**
   * Xóa mềm (is_active=false) = Admin ẩn ai đó, hoặc tự rời nhóm. FOR UPDATE để khi đang ẩn
   * không có hóa đơn/settlement/claim nào đang được ghi cho nhóm này.
   * Hệ quả: hủy bản nháp QR liên quan; từ chối các claim PENDING liên quan.
   */
  removeMember(groupId: string, actorUserId: string, memberId: string) {
    return withGroup(groupId, 'update', async (tx) => {
      const actor = await requireMember(tx, groupId, actorUserId);
      const target = await memberRepository.findActiveById(tx, groupId, memberId);
      if (!target) throw new AppError(404, 'MEMBER_NOT_FOUND', 'Không tìm thấy thành viên');

      const isSelf = target.id === actor.id;
      if (actor.role !== 'ADMIN' && !isSelf) {
        throw new AppError(403, 'FORBIDDEN', 'Bạn chỉ có thể tự rời nhóm, không thể xóa người khác');
      }
      // Nhờ FOR UPDATE, hai Admin cùng "rời nhóm" không thể cùng thấy admins = 2
      if (target.role === 'ADMIN' && (await memberRepository.countActiveAdmins(tx, groupId)) <= 1) {
        throw new AppError(409, 'LAST_ADMIN', 'Đây là Admin cuối cùng của nhóm, không thể xóa/rời. Hãy lưu trữ nhóm nếu muốn đóng.');
      }

      if ((await memberRepository.deactivate(tx, groupId, memberId)) !== 1) {
        throw new AppError(409, 'MEMBER_ALREADY_REMOVED', 'Thành viên đã bị ẩn trước đó');
      }
      await settlementRepository.cancelDraftsForMember(tx, groupId, memberId);
      await claimRepository.rejectPendingForTarget(tx, groupId, memberId);
      if (target.userId) await claimRepository.rejectPendingByClaimant(tx, groupId, target.userId);
    });
  },
};
