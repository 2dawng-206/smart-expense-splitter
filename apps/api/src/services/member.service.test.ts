import { beforeEach, describe, expect, it, vi } from 'vitest';

const { fakeTx, withGroupMock } = vi.hoisted(() => ({ fakeTx: { tag: 'tx' }, withGroupMock: vi.fn() }));
vi.mock('../config/prisma', () => ({ prisma: fakeTx }));
vi.mock('../lib/withGroup', () => ({ withGroup: withGroupMock, withGroupReopen: vi.fn() }));
vi.mock('../repositories/member.repository');
vi.mock('../repositories/claim.repository');
vi.mock('../repositories/settlement.repository');

import { claimRepository as claims } from '../repositories/claim.repository';
import { memberRepository as members } from '../repositories/member.repository';
import { settlementRepository as settlements } from '../repositories/settlement.repository';
import { memberService } from './member.service';
import { ADMIN_USER, G, USER_B, member } from './testkit';

const ADMIN = member();
const REGULAR = member({ id: 'm-b', userId: USER_B, displayName: 'Bình', role: 'MEMBER' });
const VIRTUAL = member({ id: 'm-virtual', userId: null, displayName: 'Nam', role: 'MEMBER' });

beforeEach(() => {
  vi.resetAllMocks();
  withGroupMock.mockImplementation(async (_id: string, _mode: string, fn: (t: unknown) => unknown) => fn(fakeTx));
  vi.mocked(members.findActiveByUser).mockImplementation(async (_d, _g, u) =>
    u === ADMIN_USER ? ADMIN : u === USER_B ? REGULAR : null,
  );
  vi.mocked(members.findActiveById).mockImplementation(async (_d, _g, id) =>
    ({ 'm-admin': ADMIN, 'm-b': REGULAR, 'm-virtual': VIRTUAL }[id] ?? null),
  );
  vi.mocked(members.countActiveAdmins).mockResolvedValue(2);
  vi.mocked(members.deactivate).mockResolvedValue(1);
});

describe('addVirtualMember', () => {
  it("ghi bảng con => 'share'; tạo hồ sơ ảo: userId = null, role = MEMBER", async () => {
    vi.mocked(members.create).mockResolvedValue(VIRTUAL);
    const dto = await memberService.addVirtualMember(G, USER_B, 'Nam');
    expect(withGroupMock).toHaveBeenCalledWith(G, 'share', expect.any(Function));
    expect(members.create).toHaveBeenCalledWith(fakeTx, { groupId: G, userId: null, displayName: 'Nam', role: 'MEMBER' });
    expect(dto).toMatchObject({ isVirtual: true, role: 'MEMBER' });
    expect(dto).not.toHaveProperty('userId'); // không lộ userId
  });

  it('người ngoài nhóm không được thêm => 404', async () => {
    await expect(memberService.addVirtualMember(G, 'stranger', 'Nam')).rejects.toMatchObject({ status: 404 });
    expect(members.create).not.toHaveBeenCalled();
  });
});

describe('removeMember (xóa mềm)', () => {
  it("dùng khóa 'update' (FOR UPDATE), không bao giờ 'share'", async () => {
    await memberService.removeMember(G, ADMIN_USER, 'm-virtual');
    expect(withGroupMock).toHaveBeenCalledWith(G, 'update', expect.any(Function));
  });

  it('Admin ẩn thành viên ảo: hủy bản nháp QR + từ chối claim PENDING nhắm vào hồ sơ đó', async () => {
    await memberService.removeMember(G, ADMIN_USER, 'm-virtual');
    expect(members.deactivate).toHaveBeenCalledWith(fakeTx, G, 'm-virtual');
    expect(settlements.cancelDraftsForMember).toHaveBeenCalledWith(fakeTx, G, 'm-virtual');
    expect(claims.rejectPendingForTarget).toHaveBeenCalledWith(fakeTx, G, 'm-virtual');
    expect(claims.rejectPendingByClaimant).not.toHaveBeenCalled(); // hồ sơ ảo không có user
  });

  it('thành viên thật bị ẩn/rời: claim PENDING do chính user đó gửi cũng bị từ chối', async () => {
    await memberService.removeMember(G, USER_B, 'm-b'); // tự rời
    expect(claims.rejectPendingByClaimant).toHaveBeenCalledWith(fakeTx, G, USER_B);
  });

  it('thành viên thường KHÔNG được xóa người khác => 403, không ghi gì', async () => {
    await expect(memberService.removeMember(G, USER_B, 'm-virtual')).rejects.toMatchObject({ status: 403 });
    expect(members.deactivate).not.toHaveBeenCalled();
  });

  it('thành viên thường được tự rời nhóm', async () => {
    await expect(memberService.removeMember(G, USER_B, 'm-b')).resolves.toBeUndefined();
    expect(members.deactivate).toHaveBeenCalledWith(fakeTx, G, 'm-b');
  });

  it('Admin cuối cùng không thể rời/bị xóa => 409 LAST_ADMIN', async () => {
    vi.mocked(members.countActiveAdmins).mockResolvedValue(1);
    await expect(memberService.removeMember(G, ADMIN_USER, 'm-admin')).rejects.toMatchObject({ status: 409, code: 'LAST_ADMIN' });
    expect(members.deactivate).not.toHaveBeenCalled();
  });

  it('còn >= 2 Admin thì 1 Admin được rời', async () => {
    await expect(memberService.removeMember(G, ADMIN_USER, 'm-admin')).resolves.toBeUndefined();
  });

  it('memberId không thuộc nhóm/đã ẩn => 404 (chống IDOR)', async () => {
    await expect(memberService.removeMember(G, ADMIN_USER, 'm-of-other-group')).rejects.toMatchObject({ status: 404, code: 'MEMBER_NOT_FOUND' });
    expect(members.findActiveById).toHaveBeenCalledWith(fakeTx, G, 'm-of-other-group');
  });

  it('bị người khác ẩn trước (count 0) => 409, không hủy gì thêm', async () => {
    vi.mocked(members.deactivate).mockResolvedValue(0);
    await expect(memberService.removeMember(G, ADMIN_USER, 'm-virtual')).rejects.toMatchObject({ status: 409 });
    expect(settlements.cancelDraftsForMember).not.toHaveBeenCalled();
  });
});

describe('listMembers', () => {
  it('trả isVirtual / isMe, không lộ userId', async () => {
    vi.mocked(members.listByGroup).mockResolvedValue([ADMIN, REGULAR, VIRTUAL]);
    const list = await memberService.listMembers(G, USER_B);
    expect(list.map((m) => [m.id, m.isVirtual, m.isMe])).toEqual([
      ['m-admin', false, false],
      ['m-b', false, true],
      ['m-virtual', true, false],
    ]);
    expect(list[0]).not.toHaveProperty('userId');
  });
  it('người ngoài nhóm => 404', async () => {
    await expect(memberService.listMembers(G, 'stranger')).rejects.toMatchObject({ status: 404 });
  });
});
