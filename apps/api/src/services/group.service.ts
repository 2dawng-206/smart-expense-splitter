import { randomBytes } from 'node:crypto';
import type { GroupStatus } from '@prisma/client';
import { prisma } from '../config/prisma';
import type { Db } from '../lib/db';
import { AppError } from '../lib/errors';
import { isUniqueViolation } from '../lib/prismaErrors';
import { withGroup, withGroupReopen } from '../lib/withGroup';
import { groupRepository } from '../repositories/group.repository';
import { memberRepository } from '../repositories/member.repository';
import { settlementRepository } from '../repositories/settlement.repository';
import { userRepository } from '../repositories/user.repository';
import { requireAdmin } from './access';
import { toMemberDto } from './mappers';

const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const newInviteCode = () => randomBytes(16).toString('hex'); // 32 ký tự hex, 128 bit ngẫu nhiên
const newInviteExpiry = () => new Date(Date.now() + INVITE_TTL_MS);

const groupNotFound = () => new AppError(404, 'GROUP_NOT_FOUND', 'Không tìm thấy nhóm');

/** Chi tiết nhóm cho 1 người xem. Mã mời chỉ lộ cho Admin. */
async function buildDetail(db: Db, groupId: string, userId: string) {
  const [group, me] = await Promise.all([
    groupRepository.findById(db, groupId),
    memberRepository.findActiveByUser(db, groupId, userId),
  ]);
  if (!group || !me) throw groupNotFound();
  const members = await memberRepository.listByGroup(db, groupId);
  return {
    id: group.id,
    name: group.name,
    status: group.status,
    createdAt: group.createdAt,
    myMemberId: me.id,
    myRole: me.role,
    invite: me.role === 'ADMIN' ? { code: group.inviteCode, expiresAt: group.inviteExpiresAt } : null,
    members: members.map((m) => toMemberDto(m, userId)),
  };
}

export const groupService = {
  async listMyGroups(userId: string, status?: GroupStatus) {
    const rows = await groupRepository.listForUser(prisma, userId, status);
    return rows.map((g) => ({
      id: g.id,
      name: g.name,
      status: g.status,
      createdAt: g.createdAt,
      myRole: g.members[0]?.role ?? 'MEMBER',
      memberCount: g._count.members,
    }));
  },

  async getGroup(groupId: string, userId: string) {
    return buildDetail(prisma, groupId, userId);
  },

  /** Nhóm mới chưa ai thấy => không cần khóa. Người tạo tự động là ADMIN. */
  async createGroup(userId: string, name: string) {
    const user = await userRepository.findPublicById(userId);
    if (!user) throw new AppError(401, 'UNAUTHORIZED', 'Tài khoản không tồn tại');
    const groupId = await prisma.$transaction(async (tx) => {
      const group = await groupRepository.create(tx, {
        name,
        inviteCode: newInviteCode(),
        inviteExpiresAt: newInviteExpiry(),
        createdByUserId: userId,
      });
      await memberRepository.create(tx, { groupId: group.id, userId, displayName: user.fullName, role: 'ADMIN' });
      return group.id;
    });
    return buildDetail(prisma, groupId, userId);
  },

  /** UPDATE bảng groups => FOR UPDATE. */
  renameGroup(groupId: string, userId: string, name: string) {
    return withGroup(groupId, 'update', async (tx) => {
      await requireAdmin(tx, groupId, userId);
      await groupRepository.updateName(tx, groupId, name);
      return buildDetail(tx, groupId, userId);
    });
  },

  /** UPDATE groups.status => FOR UPDATE. Hủy luôn các bản nháp QR đang chờ chứng từ. */
  archiveGroup(groupId: string, userId: string) {
    return withGroup(groupId, 'update', async (tx) => {
      await requireAdmin(tx, groupId, userId);
      await groupRepository.setStatus(tx, groupId, 'ARCHIVED');
      await settlementRepository.cancelAllDrafts(tx, groupId);
      return buildDetail(tx, groupId, userId);
    });
  },

  /** Mở lại: FOR UPDATE riêng, không yêu cầu ACTIVE. */
  reopenGroup(groupId: string, userId: string) {
    return withGroupReopen(groupId, async (tx) => {
      await requireAdmin(tx, groupId, userId);
      await groupRepository.setStatus(tx, groupId, 'ACTIVE');
      return buildDetail(tx, groupId, userId);
    });
  },

  /** Đổi invite_code = UPDATE groups => FOR UPDATE. Mã cũ vô hiệu ngay. */
  regenerateInvite(groupId: string, userId: string) {
    return withGroup(groupId, 'update', async (tx) => {
      await requireAdmin(tx, groupId, userId);
      const group = await groupRepository.setInvite(tx, groupId, newInviteCode(), newInviteExpiry());
      return { code: group.inviteCode, expiresAt: group.inviteExpiresAt };
    });
  },

  /**
   * Vào nhóm bằng mã mời. Thêm member = ghi bảng con => FOR SHARE.
   * Đọc lại nhóm SAU khi giữ khóa: nếu Admin vừa đổi mã (FOR UPDATE) thì ta thấy mã mới và từ chối mã cũ.
   * Idempotent: đã là thành viên thì trả lại nhóm; bấm đúp đồng thời bị chặn bởi uq_member_user_active (P2002).
   */
  async joinByCode(userId: string, code: string) {
    const normalized = code.toLowerCase();
    const found = await groupRepository.findByInviteCode(prisma, normalized);
    if (!found) throw new AppError(404, 'INVITE_NOT_FOUND', 'Mã mời không tồn tại hoặc đã bị thay');
    const groupId = found.id;

    try {
      return await withGroup(groupId, 'share', async (tx) => {
        const group = await groupRepository.findById(tx, groupId);
        if (!group || group.inviteCode !== normalized) {
          throw new AppError(404, 'INVITE_NOT_FOUND', 'Mã mời không tồn tại hoặc đã bị thay');
        }
        if (group.inviteExpiresAt.getTime() <= Date.now()) {
          throw new AppError(410, 'INVITE_EXPIRED', 'Mã mời đã hết hạn, hãy xin Admin tạo mã mới');
        }
        const existing = await memberRepository.findActiveByUser(tx, groupId, userId);
        if (!existing) {
          const user = await userRepository.findPublicById(userId);
          if (!user) throw new AppError(401, 'UNAUTHORIZED', 'Tài khoản không tồn tại');
          await memberRepository.create(tx, { groupId, userId, displayName: user.fullName, role: 'MEMBER' });
        }
        return buildDetail(tx, groupId, userId);
      });
    } catch (err) {
      if (isUniqueViolation(err)) return buildDetail(prisma, groupId, userId); // đã join đồng thời
      throw err;
    }
  },
};
