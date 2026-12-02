// Dữ liệu giả dùng chung cho unit test của các service (không chứa test).
export const G = '11111111-1111-4111-8111-111111111111';
export const ADMIN_USER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
export const USER_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
export const USER_C = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

export const member = (over: Record<string, unknown> = {}) => ({
  id: 'm-admin',
  userId: ADMIN_USER,
  displayName: 'Admin',
  role: 'ADMIN' as 'ADMIN' | 'MEMBER',
  isActive: true,
  user: { avatarUrl: null as string | null },
  ...over,
});

export const claim = (over: Record<string, unknown> = {}) => ({
  id: 'c1',
  status: 'PENDING' as 'PENDING' | 'APPROVED' | 'REJECTED',
  createdAt: new Date('2026-12-01T00:00:00Z'),
  claimantUserId: USER_B,
  targetMemberId: 'm-virtual',
  targetMember: { id: 'm-virtual', displayName: 'Nam' },
  claimant: { fullName: 'Bình', email: 'b@x.com', avatarUrl: null },
  ...over,
});
