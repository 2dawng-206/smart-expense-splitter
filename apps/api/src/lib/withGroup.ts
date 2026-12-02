import { prisma } from '../config/prisma';
import type { Db } from './db';
import { AppError } from './errors';

/**
 * Helper mở đầu MỌI transaction ghi trong phạm vi một nhóm.
 *
 *  - 'share'  (FOR SHARE)  : ghi vào bảng CON (expenses, settlements, member_claims, thêm/duyệt member...).
 *                            Nhiều transaction cùng giữ SHARE được => không chặn nhau, nhưng chặn được 'update'.
 *  - 'update' (FOR UPDATE) : lưu trữ nhóm, xóa mềm thành viên, và MỌI UPDATE trực tiếp lên bảng `groups`
 *                            (đổi tên, đổi invite_code). Chờ hết các SHARE rồi mới chạy => nhóm "đứng yên".
 *
 * Vì sao cấm bọc UPDATE groups trong FOR SHARE: hai transaction cùng giữ SHARE rồi cùng đòi nâng lên
 * quyền UPDATE sẽ chờ lẫn nhau => Deadlock (lock-upgrade). Nên ngay từ đầu phải xin FOR UPDATE.
 */
export type LockMode = 'share' | 'update';

const TX_OPTIONS = { maxWait: 5_000, timeout: 10_000 } as const;

async function lockGroupRow(tx: Db, groupId: string, mode: LockMode): Promise<string | null> {
  // `FOR SHARE` / `FOR UPDATE` không tham số hóa được => 2 câu literal riêng biệt.
  const rows =
    mode === 'update'
      ? await tx.$queryRaw<{ status: string }[]>`
          SELECT status::text AS status FROM groups WHERE id = ${groupId}::uuid FOR UPDATE`
      : await tx.$queryRaw<{ status: string }[]>`
          SELECT status::text AS status FROM groups WHERE id = ${groupId}::uuid FOR SHARE`;
  return rows[0]?.status ?? null;
}

const notFound = () => new AppError(404, 'GROUP_NOT_FOUND', 'Không tìm thấy nhóm');

export function withGroup<T>(groupId: string, mode: LockMode, fn: (tx: Db) => Promise<T>): Promise<T> {
  return prisma.$transaction(async (tx) => {
    const status = await lockGroupRow(tx, groupId, mode);
    if (status === null) throw notFound();
    if (status !== 'ACTIVE') throw new AppError(409, 'GROUP_ARCHIVED', 'Nhóm đã được lưu trữ, hãy mở lại nhóm trước');
    return fn(tx);
  }, TX_OPTIONS);
}

/** Mở lại nhóm (ARCHIVED -> ACTIVE): luôn FOR UPDATE và KHÔNG yêu cầu ACTIVE (ngược lại: yêu cầu đang ARCHIVED). */
export function withGroupReopen<T>(groupId: string, fn: (tx: Db) => Promise<T>): Promise<T> {
  return prisma.$transaction(async (tx) => {
    const status = await lockGroupRow(tx, groupId, 'update');
    if (status === null) throw notFound();
    if (status !== 'ARCHIVED') throw new AppError(409, 'GROUP_NOT_ARCHIVED', 'Nhóm đang hoạt động, không cần mở lại');
    return fn(tx);
  }, TX_OPTIONS);
}
