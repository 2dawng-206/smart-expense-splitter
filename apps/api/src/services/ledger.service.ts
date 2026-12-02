import { Prisma } from '@prisma/client';
import { env } from '../config/env';
import { prisma } from '../config/prisma';
import { computeBalances } from '../domain/ledger';
import { optimizeTransfers } from '../domain/settleOptimizer';
import { ledgerRepository } from '../repositories/ledger.repository';
import { requireMember } from './access';

export const ledgerService = {
  /**
   * Số dư của nhóm + gợi ý chuyển tiền tối ưu. Tính hoàn toàn khi đọc, chỉ đọc nên KHÔNG cần khóa nhóm,
   * nhưng dùng transaction REPEATABLE READ để hóa đơn / chia tiền / settlement đến từ cùng một snapshot
   * (nếu không, một hóa đơn đang được sửa giữa 2 truy vấn có thể làm số dư lệch).
   */
  async getBalances(groupId: string, userId: string) {
    const me = await requireMember(prisma, groupId, userId);

    const { members, expenses, settlements } = await prisma.$transaction(
      (tx) => ledgerRepository.loadInputs(tx, groupId),
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );

    // Có assert Σ net = 0 và Σ effective_net = 0 bên trong
    const balances = computeBalances(
      members.map((m) => m.id),
      expenses,
      settlements,
    );

    // Gợi ý chuyển tiền tính trên effective_net (đã tính cả các khoản đang chờ xác nhận / tranh chấp)
    const { algorithm, transfers } = optimizeTransfers(
      balances.map((b) => ({ memberId: b.memberId, amount: b.effectiveNet })),
      { dpThreshold: env.DP_THRESHOLD },
    );

    const info = new Map(members.map((m) => [m.id, m]));
    const who = (id: string) => ({ memberId: id, displayName: info.get(id)!.displayName });

    return {
      algorithm,
      members: balances
        .map((b) => {
          const m = info.get(b.memberId)!;
          return {
            memberId: b.memberId,
            displayName: m.displayName,
            isActive: m.isActive,
            isVirtual: m.userId === null,
            isMe: b.memberId === me.id,
            canReceiveQr: m.userId !== null && m.hasBankInfo,
            net: b.net,
            effectiveNet: b.effectiveNet,
          };
        })
        // Chỉ để hiển thị (không dính tới logic tiền): người đang hoạt động trước, rồi theo tên
        .sort((a, b) => Number(b.isActive) - Number(a.isActive) || a.displayName.localeCompare(b.displayName) || (a.memberId < b.memberId ? -1 : 1)),
      suggestedTransfers: transfers.map((t) => ({ from: who(t.fromMemberId), to: who(t.toMemberId), amount: t.amount })),
    };
  },
};
