import type { ClaimRow } from '../repositories/claim.repository';
import type { MemberRow } from '../repositories/member.repository';

/** Không trả userId/email của thành viên ra ngoài: chỉ cần biết ảo hay thật, và có phải mình không. */
export function toMemberDto(m: MemberRow, myUserId: string) {
  return {
    id: m.id,
    displayName: m.displayName,
    role: m.role,
    isActive: m.isActive,
    isVirtual: m.userId === null,
    isMe: m.userId === myUserId,
    avatarUrl: m.user?.avatarUrl ?? null,
  };
}

export function toClaimDto(c: ClaimRow) {
  return {
    id: c.id,
    status: c.status,
    createdAt: c.createdAt,
    target: { id: c.targetMember.id, displayName: c.targetMember.displayName },
    claimant: { fullName: c.claimant.fullName, email: c.claimant.email, avatarUrl: c.claimant.avatarUrl },
  };
}
