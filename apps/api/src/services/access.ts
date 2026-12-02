import type { Db } from '../lib/db';
import { AppError } from '../lib/errors';
import { type MemberRow, memberRepository } from '../repositories/member.repository';

/**
 * Người gọi phải là thành viên ACTIVE của nhóm. Không phải thành viên => 404 (không lộ nhóm có tồn tại hay không).
 * Gọi BÊN TRONG transaction (sau khi đã khóa nhóm) để trạng thái thành viên không đổi giữa chừng.
 */
export async function requireMember(db: Db, groupId: string, userId: string): Promise<MemberRow> {
  const member = await memberRepository.findActiveByUser(db, groupId, userId);
  if (!member) throw new AppError(404, 'GROUP_NOT_FOUND', 'Không tìm thấy nhóm');
  return member;
}

export async function requireAdmin(db: Db, groupId: string, userId: string): Promise<MemberRow> {
  const member = await requireMember(db, groupId, userId);
  if (member.role !== 'ADMIN') throw new AppError(403, 'FORBIDDEN', 'Chỉ Admin của nhóm mới được thực hiện thao tác này');
  return member;
}
