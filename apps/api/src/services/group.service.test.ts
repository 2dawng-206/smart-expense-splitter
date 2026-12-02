import { Prisma } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { fakeTx, withGroupMock, reopenMock } = vi.hoisted(() => ({
  fakeTx: { tag: 'tx', $transaction: vi.fn() },
  withGroupMock: vi.fn(),
  reopenMock: vi.fn(),
}));
vi.mock('../config/prisma', () => ({ prisma: fakeTx }));
vi.mock('../lib/withGroup', () => ({ withGroup: withGroupMock, withGroupReopen: reopenMock }));
vi.mock('../repositories/group.repository');
vi.mock('../repositories/member.repository');
vi.mock('../repositories/settlement.repository');
vi.mock('../repositories/user.repository');

import { groupRepository as groups } from '../repositories/group.repository';
import { memberRepository as members } from '../repositories/member.repository';
import { settlementRepository as settlements } from '../repositories/settlement.repository';
import { userRepository as users } from '../repositories/user.repository';
import { groupService } from './group.service';
import { ADMIN_USER, G, USER_B, member } from './testkit';

const CODE = 'a'.repeat(32);
const FUTURE = new Date(Date.now() + 3_600_000);
const group = (over: Record<string, unknown> = {}) => ({
  id: G, name: 'Nhóm trọ', inviteCode: CODE, inviteExpiresAt: FUTURE, status: 'ACTIVE' as const,
  createdByUserId: ADMIN_USER, createdAt: new Date('2026-12-01T00:00:00Z'), ...over,
});
const ADMIN = member();
const REGULAR = member({ id: 'm-b', userId: USER_B, displayName: 'Bình', role: 'MEMBER' });
const lockFns = (fn: (t: unknown) => unknown) => fn(fakeTx);

beforeEach(() => {
  vi.resetAllMocks();
  withGroupMock.mockImplementation(async (_i: string, _m: string, fn: (t: unknown) => unknown) => lockFns(fn));
  reopenMock.mockImplementation(async (_i: string, fn: (t: unknown) => unknown) => lockFns(fn));
  fakeTx.$transaction.mockImplementation(async (cb: (t: unknown) => unknown) => cb(fakeTx));
  vi.mocked(groups.findById).mockResolvedValue(group() as never);
  vi.mocked(groups.updateName).mockResolvedValue(group() as never);
  vi.mocked(groups.setStatus).mockResolvedValue(group() as never);
  vi.mocked(members.findActiveByUser).mockImplementation(async (_d, _g, u) =>
    u === ADMIN_USER ? ADMIN : u === USER_B ? REGULAR : null,
  );
  vi.mocked(members.listByGroup).mockResolvedValue([ADMIN, REGULAR]);
  vi.mocked(users.findPublicById).mockResolvedValue({ id: USER_B, email: 'b@x.com', fullName: 'Bình', avatarUrl: null, bankCode: null, bankAccountNumber: null });
});

describe('chọn đúng chế độ khóa (chống lock-upgrade deadlock)', () => {
  it("mọi UPDATE trực tiếp lên bảng groups => 'update': đổi tên, lưu trữ, đổi invite_code", async () => {
    vi.mocked(groups.setInvite).mockResolvedValue(group() as never);
    await groupService.renameGroup(G, ADMIN_USER, 'Tên mới');
    await groupService.archiveGroup(G, ADMIN_USER);
    await groupService.regenerateInvite(G, ADMIN_USER);
    expect(withGroupMock.mock.calls.map((c) => c[1])).toEqual(['update', 'update', 'update']);
    expect(withGroupMock).not.toHaveBeenCalledWith(G, 'share', expect.anything());
  });

  it('mở lại nhóm dùng withGroupReopen riêng (FOR UPDATE, không check ACTIVE)', async () => {
    await groupService.reopenGroup(G, ADMIN_USER);
    expect(reopenMock).toHaveBeenCalledOnce();
    expect(withGroupMock).not.toHaveBeenCalled();
    expect(groups.setStatus).toHaveBeenCalledWith(fakeTx, G, 'ACTIVE');
  });

  it("vào nhóm (thêm member = ghi bảng con) => 'share'", async () => {
    vi.mocked(groups.findByInviteCode).mockResolvedValue({ id: G });
    vi.mocked(members.findActiveByUser).mockResolvedValueOnce(null).mockResolvedValue(REGULAR);
    vi.mocked(members.create).mockResolvedValue(REGULAR);
    await groupService.joinByCode(USER_B, CODE);
    expect(withGroupMock).toHaveBeenCalledWith(G, 'share', expect.any(Function));
  });
});

describe('quyền Admin', () => {
  it.each([
    ['đổi tên', () => groupService.renameGroup(G, USER_B, 'x')],
    ['lưu trữ', () => groupService.archiveGroup(G, USER_B)],
    ['mở lại', () => groupService.reopenGroup(G, USER_B)],
    ['đổi mã mời', () => groupService.regenerateInvite(G, USER_B)],
  ])('thành viên thường %s => 403', async (_n, run) => {
    await expect(run()).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
    expect(groups.updateName).not.toHaveBeenCalled();
    expect(groups.setStatus).not.toHaveBeenCalled();
  });

  it('người ngoài nhóm => 404', async () => {
    await expect(groupService.renameGroup(G, 'stranger', 'x')).rejects.toMatchObject({ status: 404 });
  });
});

describe('lưu trữ / chi tiết nhóm', () => {
  it('lưu trữ: set ARCHIVED và hệ thống hủy mọi bản nháp QR đang chờ chứng từ', async () => {
    await groupService.archiveGroup(G, ADMIN_USER);
    expect(groups.setStatus).toHaveBeenCalledWith(fakeTx, G, 'ARCHIVED');
    expect(settlements.cancelAllDrafts).toHaveBeenCalledWith(fakeTx, G);
  });

  it('mã mời chỉ hiện cho Admin', async () => {
    const asAdmin = await groupService.getGroup(G, ADMIN_USER);
    const asMember = await groupService.getGroup(G, USER_B);
    expect(asAdmin.invite).toEqual({ code: CODE, expiresAt: FUTURE });
    expect(asMember.invite).toBeNull();
    expect(asMember.myRole).toBe('MEMBER');
  });
});

describe('createGroup', () => {
  it('tạo nhóm + người tạo là ADMIN, mã mời 32 hex, hạn 7 ngày', async () => {
    vi.mocked(groups.create).mockResolvedValue(group() as never);
    vi.mocked(members.create).mockResolvedValue(ADMIN);
    const detail = await groupService.createGroup(ADMIN_USER, 'Nhóm trọ');
    const data = vi.mocked(groups.create).mock.calls[0]![1];
    expect(data.inviteCode).toMatch(/^[0-9a-f]{32}$/);
    expect(data.inviteExpiresAt.getTime() - Date.now()).toBeGreaterThan(6.9 * 86_400_000);
    expect(data.createdByUserId).toBe(ADMIN_USER);
    expect(members.create).toHaveBeenCalledWith(fakeTx, expect.objectContaining({ groupId: G, userId: ADMIN_USER, role: 'ADMIN' }));
    expect(detail.id).toBe(G);
  });
});

describe('joinByCode', () => {
  beforeEach(() => vi.mocked(groups.findByInviteCode).mockResolvedValue({ id: G }));

  it('mã không tồn tại => 404', async () => {
    vi.mocked(groups.findByInviteCode).mockResolvedValue(null);
    await expect(groupService.joinByCode(USER_B, CODE)).rejects.toMatchObject({ status: 404, code: 'INVITE_NOT_FOUND' });
    expect(withGroupMock).not.toHaveBeenCalled();
  });

  it('Admin vừa đổi mã giữa chừng (đọc lại sau khi giữ khóa thấy mã khác) => 404', async () => {
    vi.mocked(groups.findById).mockResolvedValue(group({ inviteCode: 'b'.repeat(32) }) as never);
    await expect(groupService.joinByCode(USER_B, CODE)).rejects.toMatchObject({ code: 'INVITE_NOT_FOUND' });
    expect(members.create).not.toHaveBeenCalled();
  });

  it('mã hết hạn => 410', async () => {
    vi.mocked(groups.findById).mockResolvedValue(group({ inviteExpiresAt: new Date(Date.now() - 1000) }) as never);
    await expect(groupService.joinByCode(USER_B, CODE)).rejects.toMatchObject({ status: 410, code: 'INVITE_EXPIRED' });
  });

  it('người mới: tạo thành viên MEMBER với tên lấy từ tài khoản', async () => {
    vi.mocked(members.findActiveByUser).mockResolvedValueOnce(null).mockResolvedValue(REGULAR);
    vi.mocked(members.create).mockResolvedValue(REGULAR);
    await groupService.joinByCode(USER_B, CODE.toUpperCase()); // mã được chuẩn hóa chữ thường
    expect(groups.findByInviteCode).toHaveBeenCalledWith(fakeTx, CODE);
    expect(members.create).toHaveBeenCalledWith(fakeTx, { groupId: G, userId: USER_B, displayName: 'Bình', role: 'MEMBER' });
  });

  it('đã là thành viên: idempotent, không tạo dòng mới', async () => {
    await groupService.joinByCode(USER_B, CODE);
    expect(members.create).not.toHaveBeenCalled();
  });

  it('bấm đúp đồng thời (P2002 từ uq_member_user_active) => trả nhóm bình thường, không lỗi', async () => {
    vi.mocked(members.findActiveByUser).mockResolvedValueOnce(null).mockResolvedValue(REGULAR);
    vi.mocked(members.create).mockRejectedValue(new Prisma.PrismaClientKnownRequestError('dup', { code: 'P2002', clientVersion: 't' }));
    const detail = await groupService.joinByCode(USER_B, CODE);
    expect(detail.id).toBe(G);
  });

  it('lỗi khác P2002 được ném tiếp', async () => {
    vi.mocked(members.findActiveByUser).mockResolvedValue(null);
    vi.mocked(members.create).mockRejectedValue(new Error('db down'));
    await expect(groupService.joinByCode(USER_B, CODE)).rejects.toThrow('db down');
  });
});

describe('listMyGroups', () => {
  it('ánh xạ vai trò của chính user và số thành viên active', async () => {
    vi.mocked(groups.listForUser).mockResolvedValue([
      { id: G, name: 'N', status: 'ACTIVE', createdAt: new Date(), members: [{ role: 'ADMIN' }], _count: { members: 3 } },
    ] as never);
    expect(await groupService.listMyGroups(ADMIN_USER)).toMatchObject([{ id: G, myRole: 'ADMIN', memberCount: 3 }]);
  });
});
