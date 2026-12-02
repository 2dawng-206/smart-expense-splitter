import { z } from 'zod';

const id = z.string().uuid();
const name = z.string().trim().min(1).max(100);

export const groupParams = z.object({ groupId: id });
export const memberParams = z.object({ groupId: id, memberId: id });
export const claimParams = z.object({ groupId: id, claimId: id });

export const createGroupBody = z.object({ name });
export const updateGroupBody = z.object({ name });
export const joinGroupBody = z.object({ code: z.string().trim().regex(/^[0-9a-fA-F]{32}$/, 'Mã mời không hợp lệ') });
export const groupListQuery = z.object({ status: z.enum(['ACTIVE', 'ARCHIVED']).optional() });

export const virtualMemberBody = z.object({ displayName: z.string().trim().min(1).max(50) });

export const createClaimBody = z.object({ targetMemberId: id });
export const claimListQuery = z.object({ status: z.enum(['PENDING', 'APPROVED', 'REJECTED']).optional() });
