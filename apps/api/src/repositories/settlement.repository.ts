import type { Prisma, SettlementMethod } from '@prisma/client';
import type { SettlementStatus } from '../domain/settlementMachine';
import type { Db } from '../lib/db';
import { toBigInt, toSafeNumber } from '../lib/money';

const settlementSelect = {
  id: true,
  amount: true,
  method: true,
  referenceCode: true,
  proofImageUrl: true,
  status: true,
  statusReason: true,
  createdAt: true,
  submittedAt: true,
  confirmedAt: true,
  payerMember: { select: { id: true, displayName: true, userId: true, isActive: true } },
  receiverMember: {
    select: {
      id: true,
      displayName: true,
      userId: true,
      isActive: true,
      user: { select: { fullName: true, bankCode: true, bankAccountNumber: true } },
    },
  },
} satisfies Prisma.SettlementSelect;

type SettlementRow = Prisma.SettlementGetPayload<{ select: typeof settlementSelect }>;

export interface SettlementRecord {
  id: string;
  amount: number;
  method: SettlementMethod;
  referenceCode: string | null;
  proofImageUrl: string | null;
  status: SettlementStatus;
  statusReason: string | null;
  createdAt: Date;
  submittedAt: Date | null;
  confirmedAt: Date | null;
  payer: { memberId: string; displayName: string; userId: string | null; isActive: boolean };
  receiver: {
    memberId: string;
    displayName: string;
    userId: string | null;
    isActive: boolean;
    bank: { fullName: string; bankCode: string; accountNumber: string } | null;
  };
}

/** Convert bigint -> number ngay ở Repository. `bank` chỉ có khi người nhận đã điền đủ mã ngân hàng + số tài khoản. */
export function mapSettlement(row: SettlementRow): SettlementRecord {
  const u = row.receiverMember.user;
  return {
    id: row.id,
    amount: toSafeNumber(row.amount),
    method: row.method,
    referenceCode: row.referenceCode,
    proofImageUrl: row.proofImageUrl,
    status: row.status,
    statusReason: row.statusReason,
    createdAt: row.createdAt,
    submittedAt: row.submittedAt,
    confirmedAt: row.confirmedAt,
    payer: {
      memberId: row.payerMember.id,
      displayName: row.payerMember.displayName,
      userId: row.payerMember.userId,
      isActive: row.payerMember.isActive,
    },
    receiver: {
      memberId: row.receiverMember.id,
      displayName: row.receiverMember.displayName,
      userId: row.receiverMember.userId,
      isActive: row.receiverMember.isActive,
      bank: u?.bankCode && u.bankAccountNumber ? { fullName: u.fullName, bankCode: u.bankCode, accountNumber: u.bankAccountNumber } : null,
    },
  };
}

export const settlementRepository = {
  /** Hệ thống tự hủy bản nháp QR (AWAITING_PROOF) khi nhóm bị lưu trữ / thành viên bị ẩn. */
  async cancelDraftsForMember(db: Db, groupId: string, memberId: string): Promise<number> {
    const r = await db.settlement.updateMany({
      where: { groupId, status: 'AWAITING_PROOF', OR: [{ payerMemberId: memberId }, { receiverMemberId: memberId }] },
      data: { status: 'CANCELLED' },
    });
    return r.count;
  },

  async cancelAllDrafts(db: Db, groupId: string): Promise<number> {
    const r = await db.settlement.updateMany({ where: { groupId, status: 'AWAITING_PROOF' }, data: { status: 'CANCELLED' } });
    return r.count;
  },

  /**
   * UPSERT NGUYÊN TỬ bản nháp QR trong 1 câu SQL (không "đọc rồi ghi" nên không có race):
   *  - Chưa có bản nháp (group, payer, receiver, status = AWAITING_PROOF) => INSERT với reference_code mới.
   *  - Đã có (kể cả bản nháp quá 24h đang bị ẩn) => chỉ cập nhật amount + created_at, GIỮ NGUYÊN reference_code.
   * Predicate của ON CONFLICT phải trùng khớp partial index `uq_one_draft_per_pair`.
   * `(xmax = 0)` = true nếu vừa INSERT mới, false nếu tái sử dụng bản nháp cũ.
   * Nếu reference_code trùng (UNIQUE) Postgres ném 23505 => service sinh mã mới rồi thử lại trong transaction mới.
   */
  async upsertQrDraft(
    db: Db,
    p: { groupId: string; payerMemberId: string; receiverMemberId: string; amount: number; referenceCode: string; userId: string },
  ): Promise<{ id: string; referenceCode: string; inserted: boolean }> {
    const rows = await db.$queryRaw<{ id: string; reference_code: string; inserted: boolean }[]>`
      INSERT INTO settlements (group_id, payer_member_id, receiver_member_id, amount, method, reference_code, status, created_by_user_id)
      VALUES (${p.groupId}::uuid, ${p.payerMemberId}::uuid, ${p.receiverMemberId}::uuid, ${toBigInt(p.amount)}::bigint,
              'QR'::"SettlementMethod", ${p.referenceCode}, 'AWAITING_PROOF'::"SettlementStatus", ${p.userId}::uuid)
      ON CONFLICT (group_id, payer_member_id, receiver_member_id) WHERE status = 'AWAITING_PROOF'
      DO UPDATE SET amount = EXCLUDED.amount, created_at = now()
      RETURNING id::text AS id, reference_code, (xmax = 0) AS inserted`;
    const row = rows[0]!;
    return { id: row.id, referenceCode: row.reference_code, inserted: row.inserted };
  },

  /** Tiền mặt: tạo thẳng PENDING, reference_code = NULL, submitted_at = NOW(). */
  async createCash(
    db: Db,
    p: { groupId: string; payerMemberId: string; receiverMemberId: string; amount: number; userId: string },
  ): Promise<string> {
    const row = await db.settlement.create({
      data: {
        groupId: p.groupId,
        payerMemberId: p.payerMemberId,
        receiverMemberId: p.receiverMemberId,
        amount: toBigInt(p.amount),
        method: 'CASH',
        referenceCode: null,
        status: 'PENDING',
        submittedAt: new Date(),
        createdByUserId: p.userId,
      },
      select: { id: true },
    });
    return row.id;
  },

  async findInGroup(db: Db, groupId: string, id: string): Promise<SettlementRecord | null> {
    const row = await db.settlement.findFirst({ where: { id, groupId }, select: settlementSelect });
    return row && mapSettlement(row);
  },

  async listActive(db: Db, groupId: string): Promise<SettlementRecord[]> {
    const rows = await db.settlement.findMany({
      where: { groupId, status: { in: ['AWAITING_PROOF', 'PENDING', 'DISPUTED'] } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: settlementSelect,
    });
    return rows.map(mapSettlement);
  },

  async listHistory(db: Db, groupId: string, limit = 50): Promise<SettlementRecord[]> {
    const rows = await db.settlement.findMany({
      where: { groupId, status: { in: ['CONFIRMED', 'REJECTED', 'CANCELLED'] } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit,
      select: settlementSelect,
    });
    return rows.map(mapSettlement);
  },

  /** Số giao dịch đang chờ xác nhận / tranh chấp của cặp này (để cảnh báo trả trùng, KHÔNG chặn cứng). */
  countInFlightForPair(db: Db, groupId: string, payerMemberId: string, receiverMemberId: string): Promise<number> {
    return db.settlement.count({
      where: { groupId, payerMemberId, receiverMemberId, status: { in: ['PENDING', 'DISPUTED'] } },
    });
  },

  /**
   * Chuyển trạng thái NGUYÊN TỬ: chỉ đổi nếu dòng vẫn đang ở một trong các trạng thái `from`
   * (và đúng người trả / người nhận nếu được truyền). count = 0 nghĩa là ai đó đã xử lý trước.
   */
  async transition(
    db: Db,
    p: {
      groupId: string;
      settlementId: string;
      from: readonly SettlementStatus[];
      to: SettlementStatus;
      payerMemberId?: string;
      receiverMemberId?: string;
      data?: Prisma.SettlementUncheckedUpdateManyInput;
    },
  ): Promise<number> {
    const r = await db.settlement.updateMany({
      where: {
        id: p.settlementId,
        groupId: p.groupId,
        status: { in: [...p.from] },
        ...(p.payerMemberId && { payerMemberId: p.payerMemberId }),
        ...(p.receiverMemberId && { receiverMemberId: p.receiverMemberId }),
      },
      data: { ...p.data, status: p.to },
    });
    return r.count;
  },
};
