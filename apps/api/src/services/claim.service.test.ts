import { Prisma } from '@prisma/client';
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
import { claimService } from './claim.service';
import { ADMIN_USER, G, USER_B, USER_C, claim, member } from './testkit';

const ADMIN = member();
const OWN = member({ id: 'm-own', userId: USER_B, displayName: 'Bình', role: 'MEMBER' });
const VIRTUAL = member({ id: 'm-virtual', userId: null, displayName: 'Nam', role: 'MEMBER' });

/** Mặc định: ADMIN_USER là Admin, USER_B có hồ sơ riêng OWN. Mỗi test ghi đè phần cần khác. */
function happyPath() {
  vi.mocked(members.findActiveByUser).mockImplementation(async (_db, _g, userId) =>
    userId === ADMIN_USER ? ADMIN : userId === USER_B ? OWN : null,
  );
  vi.mocked(members.findActiveById).mockResolvedValue(VIRTUAL);
  vi.mocked(members.hasFinancialActivity).mockResolvedValue(false);
  vi.mocked(members.deactivateOwn).mockResolvedValue(1);
  vi.mocked(members.attachUserToVirtual).mockResolvedValue(1);
  vi.mocked(claims.findInGroup).mockResolvedValue(claim());
  vi.mocked(claims.review).mockResolvedValue(1);
  vi.mocked(claims.rejectOthersForTarget).mockResolvedValue(0);
  vi.mocked(claims.create).mockResolvedValue(claim());
}

beforeEach(() => {
  vi.resetAllMocks();
  withGroupMock.mockImplementation(async (_id: string, _mode: string, fn: (t: unknown) => unknown) => fn(fakeTx));
  happyPath();
});

describe('createClaim', () => {
  it("ghi bảng con member_claims => khóa 'share'", async () => {
    await claimService.createClaim(G, USER_B, 'm-virtual');
    expect(withGroupMock).toHaveBeenCalledWith(G, 'share', expect.any(Function));
    expect(claims.create).toHaveBeenCalledWith(fakeTx, { groupId: G, targetMemberId: 'm-virtual', claimantUserId: USER_B });
  });

  it('chỉ được nhận hồ sơ ảo', async () => {
    vi.mocked(members.findActiveById).mockResolvedValue(member({ id: 'm-real', userId: USER_C }));
    await expect(claimService.createClaim(G, USER_B, 'm-real')).rejects.toMatchObject({ code: 'TARGET_NOT_VIRTUAL' });
    expect(claims.create).not.toHaveBeenCalled();
  });

  it('hồ sơ hiện tại đã có giao dịch => 409 (MVP không gộp 2 hồ sơ có giao dịch)', async () => {
    vi.mocked(members.hasFinancialActivity).mockResolvedValue(true);
    await expect(claimService.createClaim(G, USER_B, 'm-virtual')).rejects.toMatchObject({ status: 409, code: 'CLAIMANT_HAS_TRANSACTIONS' });
  });

  it('đích không thuộc nhóm / đã ẩn => 404', async () => {
    vi.mocked(members.findActiveById).mockResolvedValue(null);
    await expect(claimService.createClaim(G, USER_B, 'x')).rejects.toMatchObject({ status: 404, code: 'MEMBER_NOT_FOUND' });
  });

  it('đã có claim PENDING (P2002 từ uq_one_pending_claim_per_user_group) => 409 CLAIM_ALREADY_PENDING', async () => {
    vi.mocked(claims.create).mockRejectedValue(new Prisma.PrismaClientKnownRequestError('dup', { code: 'P2002', clientVersion: 't' }));
    await expect(claimService.createClaim(G, USER_B, 'm-virtual')).rejects.toMatchObject({ status: 409, code: 'CLAIM_ALREADY_PENDING' });
  });

  it('người không thuộc nhóm => 404 (không lộ nhóm)', async () => {
    await expect(claimService.createClaim(G, 'stranger', 'm-virtual')).rejects.toMatchObject({ status: 404 });
  });
});

describe('approveClaim', () => {
  it("giữ khóa 'share' và thực hiện đúng thứ tự: ẩn hồ sơ riêng -> kiểm tra giao dịch -> gắn user -> APPROVED -> từ chối claim khác", async () => {
    const order: string[] = [];
    vi.mocked(members.deactivateOwn).mockImplementation(async () => (order.push('hideOwn'), 1));
    vi.mocked(members.hasFinancialActivity).mockImplementation(async () => (order.push('checkTx'), false));
    vi.mocked(members.attachUserToVirtual).mockImplementation(async () => (order.push('attach'), 1));
    vi.mocked(claims.review).mockImplementation(async () => (order.push('approve'), 1));
    vi.mocked(claims.rejectOthersForTarget).mockImplementation(async () => (order.push('rejectOthers'), 0));

    await claimService.approveClaim(G, ADMIN_USER, 'c1');

    expect(withGroupMock).toHaveBeenCalledWith(G, 'share', expect.any(Function));
    expect(order).toEqual(['hideOwn', 'checkTx', 'attach', 'approve', 'rejectOthers']);
    expect(claims.review).toHaveBeenCalledWith(fakeTx, { groupId: G, claimId: 'c1', to: 'APPROVED', reviewerUserId: ADMIN_USER });
    expect(claims.rejectOthersForTarget).toHaveBeenCalledWith(fakeTx, {
      groupId: G, targetMemberId: 'm-virtual', exceptClaimId: 'c1', reviewerUserId: ADMIN_USER,
    });
    expect(settlements.cancelDraftsForMember).toHaveBeenCalledWith(fakeTx, G, 'm-own');
  });

  it('gắn user kèm điều kiện nguyên tử và giữ nguyên vai trò của hồ sơ cũ', async () => {
    vi.mocked(members.findActiveByUser).mockImplementation(async (_d, _g, u) =>
      u === ADMIN_USER ? ADMIN : member({ id: 'm-own', userId: USER_B, role: 'ADMIN' }),
    );
    await claimService.approveClaim(G, ADMIN_USER, 'c1');
    expect(members.attachUserToVirtual).toHaveBeenCalledWith(fakeTx, {
      groupId: G, targetMemberId: 'm-virtual', userId: USER_B, role: 'ADMIN',
    });
  });

  it('thành viên thường không được duyệt => 403, không ghi gì', async () => {
    await expect(claimService.approveClaim(G, USER_B, 'c1')).rejects.toMatchObject({ status: 403 });
    expect(members.deactivateOwn).not.toHaveBeenCalled();
    expect(claims.review).not.toHaveBeenCalled();
  });

  it('claim không tồn tại trong nhóm này => 404 (chống IDOR claimId của nhóm khác)', async () => {
    vi.mocked(claims.findInGroup).mockResolvedValue(null);
    await expect(claimService.approveClaim(G, ADMIN_USER, 'c-other-group')).rejects.toMatchObject({ status: 404, code: 'CLAIM_NOT_FOUND' });
    expect(claims.findInGroup).toHaveBeenCalledWith(fakeTx, G, 'c-other-group');
  });

  it('claim không còn PENDING => 409 và không ghi gì', async () => {
    vi.mocked(claims.findInGroup).mockResolvedValue(claim({ status: 'APPROVED' }));
    await expect(claimService.approveClaim(G, ADMIN_USER, 'c1')).rejects.toMatchObject({ status: 409, code: 'CLAIM_ALREADY_HANDLED' });
    expect(members.deactivateOwn).not.toHaveBeenCalled();
  });

  it('claimant đã có giao dịch => 409, KHÔNG gắn user, KHÔNG đổi trạng thái claim (rollback việc ẩn hồ sơ)', async () => {
    vi.mocked(members.hasFinancialActivity).mockResolvedValue(true);
    await expect(claimService.approveClaim(G, ADMIN_USER, 'c1')).rejects.toMatchObject({ code: 'CLAIMANT_HAS_TRANSACTIONS' });
    expect(members.attachUserToVirtual).not.toHaveBeenCalled();
    expect(claims.review).not.toHaveBeenCalled();
  });

  it('hồ sơ ảo đã bị claim khác chiếm (attach count = 0) => 409 và claim KHÔNG được chuyển APPROVED', async () => {
    vi.mocked(members.attachUserToVirtual).mockResolvedValue(0);
    await expect(claimService.approveClaim(G, ADMIN_USER, 'c1')).rejects.toMatchObject({ status: 409, code: 'CLAIM_ALREADY_HANDLED' });
    expect(claims.review).not.toHaveBeenCalled();
    expect(claims.rejectOthersForTarget).not.toHaveBeenCalled();
  });

  it('cùng claim bị duyệt đúp (review count = 0) => 409', async () => {
    vi.mocked(claims.review).mockResolvedValue(0);
    await expect(claimService.approveClaim(G, ADMIN_USER, 'c1')).rejects.toMatchObject({ code: 'CLAIM_ALREADY_HANDLED' });
    expect(claims.rejectOthersForTarget).not.toHaveBeenCalled();
  });

  it('claimant không còn là thành viên active => 409', async () => {
    vi.mocked(members.findActiveByUser).mockImplementation(async (_d, _g, u) => (u === ADMIN_USER ? ADMIN : null));
    await expect(claimService.approveClaim(G, ADMIN_USER, 'c1')).rejects.toMatchObject({ code: 'CLAIMANT_NOT_ACTIVE' });
  });

  it('RACE: 2 Admin duyệt 2 claim khác nhau cho CÙNG hồ sơ ảo => đúng 1 thành công, 1 bị 409', async () => {
    // Mô phỏng điều kiện nguyên tử của DB: lần attach đầu tiên thắng, các lần sau thấy user_id đã khác NULL
    let taken = false;
    vi.mocked(members.attachUserToVirtual).mockImplementation(async () => {
      if (taken) return 0;
      taken = true;
      return 1;
    });
    vi.mocked(claims.findInGroup).mockImplementation(async (_d, _g, id) =>
      claim({ id, claimantUserId: id === 'c1' ? USER_B : 'user-d' }),
    );
    vi.mocked(members.findActiveByUser).mockImplementation(async (_d, _g, u) =>
      u === ADMIN_USER ? ADMIN : member({ id: `own-${u}`, userId: u, role: 'MEMBER' }),
    );

    const results = await Promise.allSettled([
      claimService.approveClaim(G, ADMIN_USER, 'c1'),
      claimService.approveClaim(G, ADMIN_USER, 'c2'),
    ]);

    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const failed = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
    expect(failed.reason).toMatchObject({ status: 409, code: 'CLAIM_ALREADY_HANDLED' });
    expect(claims.review).toHaveBeenCalledTimes(1); // chỉ claim thắng được chuyển APPROVED
  });
});

describe('rejectClaim', () => {
  it('Admin từ chối: PENDING -> REJECTED', async () => {
    await claimService.rejectClaim(G, ADMIN_USER, 'c1');
    expect(claims.review).toHaveBeenCalledWith(fakeTx, { groupId: G, claimId: 'c1', to: 'REJECTED', reviewerUserId: ADMIN_USER });
  });
  it('thành viên thường => 403', async () => {
    await expect(claimService.rejectClaim(G, USER_B, 'c1')).rejects.toMatchObject({ status: 403 });
  });
  it('đã được xử lý (count 0) => 409', async () => {
    vi.mocked(claims.review).mockResolvedValue(0);
    await expect(claimService.rejectClaim(G, ADMIN_USER, 'c1')).rejects.toMatchObject({ status: 409 });
  });
});

describe('listClaims', () => {
  it('Admin xem tất cả claim của nhóm', async () => {
    vi.mocked(claims.listForGroup).mockResolvedValue([claim()]);
    const rows = await claimService.listClaims(G, ADMIN_USER);
    expect(claims.listForGroup).toHaveBeenCalled();
    expect(rows[0]).toMatchObject({ id: 'c1', target: { displayName: 'Nam' } });
  });
  it('thành viên thường chỉ xem claim của chính mình', async () => {
    vi.mocked(claims.listForUser).mockResolvedValue([]);
    await claimService.listClaims(G, USER_B);
    expect(claims.listForUser).toHaveBeenCalledWith(fakeTx, G, USER_B, undefined);
    expect(claims.listForGroup).not.toHaveBeenCalled();
  });
});
