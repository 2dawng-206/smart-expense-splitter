import { Prisma } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { fakeTx, withGroupMock } = vi.hoisted(() => ({ fakeTx: { tag: 'tx' }, withGroupMock: vi.fn() }));
vi.mock('../config/prisma', () => ({ prisma: fakeTx }));
vi.mock('../lib/withGroup', () => ({ withGroup: withGroupMock, withGroupReopen: vi.fn() }));
vi.mock('../repositories/member.repository');
vi.mock('../repositories/settlement.repository');
vi.mock('../repositories/user.repository');

import { memberRepository as members } from '../repositories/member.repository';
import { type SettlementRecord, settlementRepository as settlements } from '../repositories/settlement.repository';
import { userRepository as users } from '../repositories/user.repository';
import { settlementService } from './settlement.service';
import { ADMIN_USER, G, USER_B, USER_C, member } from './testkit';

const ADMIN_M = member({ id: 'm-admin', userId: ADMIN_USER, role: 'ADMIN' });
const B_M = member({ id: 'm-b', userId: USER_B, role: 'MEMBER', displayName: 'Bình' });
const C_M = member({ id: 'm-c', userId: USER_C, role: 'MEMBER', displayName: 'Chi' });
const VIRT = member({ id: 'm-v', userId: null, role: 'MEMBER', displayName: 'Nam' });
const BANK = { fullName: 'NGUYEN VAN A', bankCode: 'VCB', bankAccountNumber: '0123456789' };
const USERS: Record<string, ReturnType<typeof member>> = { [ADMIN_USER]: ADMIN_M, [USER_B]: B_M, [USER_C]: C_M };
const MEMBERS: Record<string, ReturnType<typeof member>> = { 'm-admin': ADMIN_M, 'm-b': B_M, 'm-c': C_M, 'm-v': VIRT };

const rec = (over: Partial<SettlementRecord> = {}): SettlementRecord => ({
  id: 's1', amount: 100_000, method: 'QR', referenceCode: 'SESABC123', proofImageUrl: null, status: 'AWAITING_PROOF', statusReason: null,
  createdAt: new Date(), submittedAt: null, confirmedAt: null,
  payer: { memberId: 'm-b', displayName: 'Bình', userId: USER_B, isActive: true },
  receiver: { memberId: 'm-admin', displayName: 'Admin', userId: ADMIN_USER, isActive: true, bank: { fullName: 'NGUYEN VAN A', bankCode: 'VCB', accountNumber: '0123456789' } },
  ...over,
});
const withParties = (payer: SettlementRecord['payer'], receiver: Partial<SettlementRecord['receiver']> = {}, over: Partial<SettlementRecord> = {}) =>
  rec({ payer, receiver: { ...rec().receiver, ...receiver }, ...over });
const P = { B: rec().payer, VIRT: { memberId: 'm-v', displayName: 'Nam', userId: null, isActive: true }, C: { memberId: 'm-c', displayName: 'Chi', userId: USER_C, isActive: true } };

const uniqueErr = (constraint: string) =>
  new Prisma.PrismaClientKnownRequestError('x', { code: 'P2010', clientVersion: 't', meta: { code: '23505', message: `duplicate key value violates unique constraint "${constraint}"` } });

beforeEach(() => {
  vi.resetAllMocks();
  withGroupMock.mockImplementation(async (_i: string, _m: string, fn: (t: unknown) => unknown) => fn(fakeTx));
  vi.mocked(members.findActiveByUser).mockImplementation(async (_d, _g, u) => USERS[u] ?? null);
  vi.mocked(members.findActiveById).mockImplementation(async (_d, _g, id) => MEMBERS[id] ?? null);
  vi.mocked(members.lockActiveForShare).mockImplementation(async (_d, _g, ids) => ids.filter((i) => MEMBERS[i]));
  vi.mocked(users.findBank).mockResolvedValue(BANK as never);
  vi.mocked(settlements.countInFlightForPair).mockResolvedValue(0);
  vi.mocked(settlements.upsertQrDraft).mockResolvedValue({ id: 's1', referenceCode: 'SESABC123', inserted: true });
  vi.mocked(settlements.createCash).mockResolvedValue('s1');
  vi.mocked(settlements.findInGroup).mockResolvedValue(rec());
  vi.mocked(settlements.transition).mockResolvedValue(1);
});

describe('create — QR', () => {
  const qr = { payerMemberId: 'm-b', receiverMemberId: 'm-admin', amount: 100_000, method: 'QR' as const };

  it("khóa 'share', khóa+kiểm tra 2 member, upsert nguyên tử kèm mã SES... và trả QR cho người trả", async () => {
    const r = await settlementService.create(G, USER_B, qr);
    expect(withGroupMock).toHaveBeenCalledWith(G, 'share', expect.any(Function));
    expect(members.lockActiveForShare).toHaveBeenCalledWith(fakeTx, G, ['m-b', 'm-admin']);
    const arg = vi.mocked(settlements.upsertQrDraft).mock.calls[0]![1];
    expect(arg).toMatchObject({ groupId: G, payerMemberId: 'm-b', receiverMemberId: 'm-admin', amount: 100_000, userId: USER_B });
    expect(arg.referenceCode).toMatch(/^SES[0-9A-Z]{6}$/);
    expect(r.reusedDraft).toBe(false);
    expect(r.settlement.payment).toMatchObject({
      qrImageUrl: 'https://img.vietqr.io/image/VCB-0123456789-compact2.png?amount=100000&addInfo=SESABC123&accountName=NGUYEN%20VAN%20A',
      transferContent: 'SESABC123',
      accountNumber: '0123456789',
    });
    expect(r.settlement.actions).toEqual(['SUBMIT_PROOF', 'CANCEL']);
  });

  it('bản nháp cũ được tái sử dụng (kể cả quá 24h): reusedDraft = true, mã cũ được giữ', async () => {
    vi.mocked(settlements.upsertQrDraft).mockResolvedValue({ id: 's1', referenceCode: 'SESABC123', inserted: false });
    const r = await settlementService.create(G, USER_B, qr);
    expect(r.reusedDraft).toBe(true);
  });

  it.each([
    ['người nhận là thành viên ảo', { receiverMemberId: 'm-v' }, () => undefined],
    ['người nhận chưa điền ngân hàng', {}, () => vi.mocked(users.findBank).mockResolvedValue(null)],
  ])('%s => 400 QR_NOT_AVAILABLE, không ghi gì', async (_n, over, setup) => {
    setup();
    await expect(settlementService.create(G, USER_B, { ...qr, ...over })).rejects.toMatchObject({ status: 400, code: 'QR_NOT_AVAILABLE' });
    expect(settlements.upsertQrDraft).not.toHaveBeenCalled();
  });

  it('người trả là thành viên ảo không có QR (không ai up chứng từ được)', async () => {
    await expect(settlementService.create(G, ADMIN_USER, { ...qr, payerMemberId: 'm-v' })).rejects.toMatchObject({ code: 'QR_NOT_AVAILABLE' });
  });

  it('cảnh báo trả trùng (không chặn cứng) khi cặp đã có PENDING/DISPUTED', async () => {
    vi.mocked(settlements.countInFlightForPair).mockResolvedValue(2);
    const r = await settlementService.create(G, USER_B, qr);
    expect(r.duplicateWarning).toEqual({ inFlightCount: 2 });
    expect(settlements.upsertQrDraft).toHaveBeenCalled(); // vẫn tạo
  });

  it('không có cảnh báo nếu chưa có giao dịch đang chờ', async () => {
    expect((await settlementService.create(G, USER_B, qr)).duplicateWarning).toBeNull();
  });
});

describe('create — CASH', () => {
  const cash = { payerMemberId: 'm-b', receiverMemberId: 'm-admin', amount: 50_000, method: 'CASH' as const };

  it('tạo thẳng PENDING qua createCash, không sinh mã, không cần thông tin ngân hàng', async () => {
    vi.mocked(settlements.findInGroup).mockResolvedValue(rec({ method: 'CASH', status: 'PENDING', referenceCode: null, submittedAt: new Date() }));
    const r = await settlementService.create(G, USER_B, cash);
    expect(settlements.createCash).toHaveBeenCalledWith(fakeTx, { groupId: G, payerMemberId: 'm-b', receiverMemberId: 'm-admin', amount: 50_000, method: 'CASH', userId: USER_B });
    expect(settlements.upsertQrDraft).not.toHaveBeenCalled();
    expect(users.findBank).not.toHaveBeenCalled();
    expect(r.settlement).toMatchObject({ status: 'PENDING', method: 'CASH', referenceCode: null, payment: null });
  });

  it('người nhận là thành viên ảo vẫn dùng được CASH', async () => {
    await expect(settlementService.create(G, USER_B, { ...cash, receiverMemberId: 'm-v' })).resolves.toBeTruthy();
  });

  it('Admin tạo CASH hộ người trả là thành viên ảo', async () => {
    await expect(settlementService.create(G, ADMIN_USER, { ...cash, payerMemberId: 'm-v', receiverMemberId: 'm-c' })).resolves.toBeTruthy();
  });
});

describe('create — phân quyền & kiểm tra dữ liệu', () => {
  const base = { payerMemberId: 'm-b', receiverMemberId: 'm-admin', amount: 1000, method: 'CASH' as const };

  it('người trả = người nhận => 400 trước khi mở transaction', async () => {
    await expect(settlementService.create(G, USER_B, { ...base, receiverMemberId: 'm-b' })).rejects.toMatchObject({ code: 'SAME_PARTY' });
    expect(withGroupMock).not.toHaveBeenCalled();
  });
  it('tạo thanh toán thay người khác => 403 (kể cả Admin, nếu người trả là thành viên thật)', async () => {
    await expect(settlementService.create(G, USER_C, base)).rejects.toMatchObject({ status: 403 });
    await expect(settlementService.create(G, ADMIN_USER, { ...base, receiverMemberId: 'm-c' })).rejects.toMatchObject({ status: 403 });
  });
  it('thành viên thường không tạo hộ thành viên ảo => 403', async () => {
    await expect(settlementService.create(G, USER_B, { ...base, payerMemberId: 'm-v', receiverMemberId: 'm-c' })).rejects.toMatchObject({ status: 403 });
  });
  it('member không thuộc nhóm / đã ẩn => 400 INVALID_MEMBERS', async () => {
    vi.mocked(members.lockActiveForShare).mockResolvedValue(['m-b']);
    await expect(settlementService.create(G, USER_B, base)).rejects.toMatchObject({ status: 400, code: 'INVALID_MEMBERS' });
    expect(settlements.createCash).not.toHaveBeenCalled();
  });
  it('người ngoài nhóm => 404', async () => {
    await expect(settlementService.create(G, 'stranger', base)).rejects.toMatchObject({ status: 404 });
  });
});

describe('create — retry reference_code & lỗi 23505', () => {
  const qr = { payerMemberId: 'm-b', receiverMemberId: 'm-admin', amount: 1000, method: 'QR' as const };

  it('trùng đúng constraint reference_code => sinh mã MỚI rồi thử lại (transaction mới) và thành công', async () => {
    vi.mocked(settlements.upsertQrDraft).mockRejectedValueOnce(uniqueErr('settlements_reference_code_key'));
    const r = await settlementService.create(G, USER_B, qr);
    expect(r.settlement.id).toBe('s1');
    expect(withGroupMock).toHaveBeenCalledTimes(2); // mỗi lần thử là một transaction
    const codes = vi.mocked(settlements.upsertQrDraft).mock.calls.map((c) => c[1].referenceCode);
    expect(codes).toHaveLength(2);
    expect(codes[0]).not.toBe(codes[1]);
  });

  it('trùng reference_code liên tiếp: dừng sau đúng 5 lần => 503', async () => {
    vi.mocked(settlements.upsertQrDraft).mockRejectedValue(uniqueErr('settlements_reference_code_key'));
    await expect(settlementService.create(G, USER_B, qr)).rejects.toMatchObject({ status: 503, code: 'REFERENCE_CODE_EXHAUSTED' });
    expect(settlements.upsertQrDraft).toHaveBeenCalledTimes(5);
  });

  it('thành công ở lần thử thứ 5', async () => {
    const m = vi.mocked(settlements.upsertQrDraft);
    for (let i = 0; i < 4; i++) m.mockRejectedValueOnce(uniqueErr('settlements_reference_code_key'));
    await expect(settlementService.create(G, USER_B, qr)).resolves.toBeTruthy();
    expect(m).toHaveBeenCalledTimes(5);
  });

  it.each(['uq_one_draft_per_pair', 'uq_member_user_active'])('23505 của constraint khác (%s) => 409 Conflict và KHÔNG retry', async (c) => {
    vi.mocked(settlements.upsertQrDraft).mockRejectedValue(uniqueErr(c));
    await expect(settlementService.create(G, USER_B, qr)).rejects.toMatchObject({ status: 409, code: 'CONFLICT' });
    expect(settlements.upsertQrDraft).toHaveBeenCalledTimes(1);
  });

  it('23505 không đọc được tên constraint => 409, không retry', async () => {
    vi.mocked(settlements.upsertQrDraft).mockRejectedValue(new Prisma.PrismaClientKnownRequestError('x', { code: 'P2010', clientVersion: 't', meta: { code: '23505', message: '?' } }));
    await expect(settlementService.create(G, USER_B, qr)).rejects.toMatchObject({ status: 409 });
    expect(settlements.upsertQrDraft).toHaveBeenCalledTimes(1);
  });

  it('lỗi không phải unique được ném tiếp, không retry', async () => {
    vi.mocked(settlements.upsertQrDraft).mockRejectedValue(new Error('db down'));
    await expect(settlementService.create(G, USER_B, qr)).rejects.toThrow('db down');
    expect(settlements.upsertQrDraft).toHaveBeenCalledTimes(1);
  });
});

describe('chuyển trạng thái', () => {
  const REAL_PAIR = { payer: P.B };
  const pending = (over: Partial<SettlementRecord> = {}) => rec({ status: 'PENDING', method: 'CASH', referenceCode: null, submittedAt: new Date(), ...over });

  it("SUBMIT_PROOF bởi người trả: AWAITING_PROOF -> PENDING, ghi chứng từ + submittedAt, khóa 'share', ràng buộc payerMemberId", async () => {
    const url = 'https://res.cloudinary.com/democloud/image/upload/v1/smart-expense-splitter/receipts/3f2b8c1e-7a4d-4e5f-9b6a-1c2d3e4f5a6b.jpg';
    await settlementService.submitProof(G, USER_B, 's1', url);
    expect(withGroupMock).toHaveBeenCalledWith(G, 'share', expect.any(Function));
    const arg = vi.mocked(settlements.transition).mock.calls[0]![1];
    expect(arg).toMatchObject({ groupId: G, settlementId: 's1', from: ['AWAITING_PROOF'], to: 'PENDING', payerMemberId: 'm-b' });
    expect(arg.data).toMatchObject({ proofImageUrl: url });
    expect(arg.data!.submittedAt).toBeInstanceOf(Date);
    expect(arg.receiverMemberId).toBeUndefined();
  });

  it('người nhận nộp chứng từ hộ => 403', async () => {
    await expect(settlementService.submitProof(G, ADMIN_USER, 's1', 'u')).rejects.toMatchObject({ status: 403 });
    expect(settlements.transition).not.toHaveBeenCalled();
  });

  it('CONFIRM bởi người nhận: updateMany kiểm tra ĐÚNG receiverMemberId và status IN (PENDING, DISPUTED), ghi người + thời điểm xác nhận', async () => {
    vi.mocked(settlements.findInGroup).mockResolvedValue(pending());
    await settlementService.confirm(G, ADMIN_USER, 's1');
    const arg = vi.mocked(settlements.transition).mock.calls[0]![1];
    expect(arg).toMatchObject({ from: ['PENDING', 'DISPUTED'], to: 'CONFIRMED', receiverMemberId: 'm-admin' });
    expect(arg.data).toMatchObject({ confirmedByUserId: ADMIN_USER });
    expect(arg.data!.confirmedAt).toBeInstanceOf(Date);
  });

  it('người trả tự xác nhận => 403', async () => {
    vi.mocked(settlements.findInGroup).mockResolvedValue(pending());
    await expect(settlementService.confirm(G, USER_B, 's1')).rejects.toMatchObject({ status: 403 });
  });

  it('Admin xác nhận hộ khi người nhận là thành viên ảo; không được khi người nhận là thành viên thật', async () => {
    vi.mocked(settlements.findInGroup).mockResolvedValue(pending({ receiver: { ...rec().receiver, memberId: 'm-v', userId: null, bank: null } }));
    await expect(settlementService.confirm(G, ADMIN_USER, 's1')).resolves.toBeTruthy();
    expect(vi.mocked(settlements.transition).mock.calls[0]![1]).toMatchObject({ receiverMemberId: 'm-v' });

    vi.mocked(settlements.findInGroup).mockResolvedValue(pending({ receiver: { ...rec().receiver, memberId: 'm-c', userId: USER_C } }));
    await expect(settlementService.confirm(G, ADMIN_USER, 's1')).rejects.toMatchObject({ status: 403 });
  });

  it('DISPUTE và REJECT lưu lý do vào status_reason', async () => {
    vi.mocked(settlements.findInGroup).mockResolvedValue(pending());
    await settlementService.dispute(G, ADMIN_USER, 's1', 'Chưa thấy tiền');
    expect(vi.mocked(settlements.transition).mock.calls[0]![1]).toMatchObject({ from: ['PENDING'], to: 'DISPUTED', data: { statusReason: 'Chưa thấy tiền' } });
    await settlementService.reject(G, ADMIN_USER, 's1', 'Sai số tiền');
    expect(vi.mocked(settlements.transition).mock.calls[1]![1]).toMatchObject({ from: ['PENDING', 'DISPUTED'], to: 'REJECTED', data: { statusReason: 'Sai số tiền' } });
  });

  it('Admin không tranh chấp/từ chối hộ (kể cả người nhận ảo)', async () => {
    vi.mocked(settlements.findInGroup).mockResolvedValue(pending({ receiver: { ...rec().receiver, memberId: 'm-v', userId: null, bank: null } }));
    await expect(settlementService.dispute(G, ADMIN_USER, 's1', 'abc')).rejects.toMatchObject({ status: 403 });
    await expect(settlementService.reject(G, ADMIN_USER, 's1', 'abc')).rejects.toMatchObject({ status: 403 });
  });

  it('CANCEL: người trả rút lại khi PENDING; Admin chỉ rút hộ khi người trả là thành viên ảo', async () => {
    vi.mocked(settlements.findInGroup).mockResolvedValue(pending());
    await settlementService.cancel(G, USER_B, 's1');
    expect(vi.mocked(settlements.transition).mock.calls[0]![1]).toMatchObject({ from: ['AWAITING_PROOF', 'PENDING'], to: 'CANCELLED' });

    await expect(settlementService.cancel(G, ADMIN_USER, 's1')).rejects.toMatchObject({ status: 403 });
    vi.mocked(settlements.findInGroup).mockResolvedValue(pending({ payer: P.VIRT, receiver: { ...rec().receiver, memberId: 'm-c', userId: USER_C } }));
    await expect(settlementService.cancel(G, ADMIN_USER, 's1')).resolves.toBeTruthy();
  });

  it('Admin hủy bản nháp của người khác (AWAITING_PROOF)', async () => {
    await expect(settlementService.cancel(G, ADMIN_USER, 's1')).resolves.toBeTruthy();
  });

  it('sai trạng thái => 409 INVALID_TRANSITION (vd xác nhận giao dịch đã CONFIRMED / hủy khi DISPUTED)', async () => {
    vi.mocked(settlements.findInGroup).mockResolvedValue(pending({ status: 'CONFIRMED' }));
    await expect(settlementService.confirm(G, ADMIN_USER, 's1')).rejects.toMatchObject({ status: 409, code: 'INVALID_TRANSITION' });
    vi.mocked(settlements.findInGroup).mockResolvedValue(pending({ status: 'DISPUTED' }));
    await expect(settlementService.cancel(G, USER_B, 's1')).rejects.toMatchObject({ code: 'INVALID_TRANSITION' });
    expect(settlements.transition).not.toHaveBeenCalled();
  });

  it('bị xử lý trước (count 0) => 409 SETTLEMENT_STATE_CHANGED và không đọc lại', async () => {
    vi.mocked(settlements.findInGroup).mockResolvedValue(pending());
    vi.mocked(settlements.transition).mockResolvedValue(0);
    await expect(settlementService.confirm(G, ADMIN_USER, 's1')).rejects.toMatchObject({ status: 409, code: 'SETTLEMENT_STATE_CHANGED' });
    expect(settlements.findInGroup).toHaveBeenCalledTimes(1);
  });

  it('RACE: người nhận bấm Xác nhận và Từ chối cùng lúc => đúng 1 thắng', async () => {
    vi.mocked(settlements.findInGroup).mockResolvedValue(pending());
    let taken = false;
    vi.mocked(settlements.transition).mockImplementation(async () => {
      if (taken) return 0; // điều kiện WHERE status IN (...) của DB chỉ cho 1 lệnh đổi được
      taken = true;
      return 1;
    });
    const results = await Promise.allSettled([settlementService.confirm(G, ADMIN_USER, 's1'), settlementService.reject(G, ADMIN_USER, 's1', 'Sai số tiền')]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect((results.find((r) => r.status === 'rejected') as PromiseRejectedResult).reason).toMatchObject({ code: 'SETTLEMENT_STATE_CHANGED' });
  });

  it('giao dịch của nhóm khác / không tồn tại => 404 (truy vấn luôn kèm groupId)', async () => {
    vi.mocked(settlements.findInGroup).mockResolvedValue(null);
    await expect(settlementService.confirm(G, ADMIN_USER, 'other')).rejects.toMatchObject({ status: 404 });
    expect(settlements.findInGroup).toHaveBeenCalledWith(fakeTx, G, 'other');
  });

  it('người ngoài nhóm => 404', async () => {
    await expect(settlementService.confirm(G, 'stranger', 's1')).rejects.toMatchObject({ status: 404 });
  });

  it('kết quả trả về là DTO đã đọc lại sau khi cập nhật (kèm actions mới)', async () => {
    vi.mocked(settlements.findInGroup)
      .mockResolvedValueOnce(pending())
      .mockResolvedValueOnce(pending({ status: 'CONFIRMED' }));
    const dto = await settlementService.confirm(G, ADMIN_USER, 's1');
    expect(dto).toMatchObject({ status: 'CONFIRMED', actions: [] });
    void REAL_PAIR;
  });
});

describe('list', () => {
  const now = Date.now();
  const hoursAgo = (h: number) => new Date(now - h * 3_600_000);

  it('bản nháp chỉ hiện cho NGƯỜI TRẢ và chỉ khi chưa quá 24h; PENDING/DISPUTED hiện cho cả nhóm', async () => {
    vi.mocked(settlements.listActive).mockResolvedValue([
      rec({ id: 'draft-new', createdAt: hoursAgo(1) }),
      rec({ id: 'draft-old', createdAt: hoursAgo(25) }),
      rec({ id: 'draft-of-c', createdAt: hoursAgo(1), payer: P.C }),
      rec({ id: 'pending-of-c', status: 'PENDING', payer: P.C, submittedAt: hoursAgo(2) }),
      rec({ id: 'disputed', status: 'DISPUTED', submittedAt: hoursAgo(2) }),
    ]);
    const list = await settlementService.list(G, USER_B, 'active');
    expect(list.map((s) => s.id)).toEqual(['draft-new', 'pending-of-c', 'disputed']);
  });

  it('thông tin ngân hàng/QR chỉ gửi cho người trả, người khác trong nhóm không thấy', async () => {
    vi.mocked(settlements.listActive).mockResolvedValue([rec({ id: 'p', status: 'PENDING', payer: P.C, submittedAt: hoursAgo(1) })]);
    const seenByOther = await settlementService.list(G, USER_B, 'active');
    expect(seenByOther[0]!.payment).toBeNull();
    const seenByPayer = await settlementService.list(G, USER_C, 'active');
    expect(seenByPayer[0]!.payment).not.toBeNull();
    expect(JSON.stringify(seenByOther)).not.toContain('0123456789');
  });

  it('không có QR khi giao dịch đã chốt hoặc người nhận chưa có ngân hàng', async () => {
    vi.mocked(settlements.listHistory).mockResolvedValue([rec({ status: 'CONFIRMED' })]);
    expect((await settlementService.list(G, USER_B, 'history'))[0]!.payment).toBeNull();
    vi.mocked(settlements.listActive).mockResolvedValue([rec({ status: 'PENDING', receiver: { ...rec().receiver, bank: null }, submittedAt: hoursAgo(1) })]);
    expect((await settlementService.list(G, USER_B, 'active'))[0]!.payment).toBeNull();
  });

  it('cờ overdue "Chờ xác nhận quá 24h" tính từ submittedAt', async () => {
    vi.mocked(settlements.listActive).mockResolvedValue([
      rec({ id: 'a', status: 'PENDING', submittedAt: hoursAgo(30), createdAt: hoursAgo(1) }),
      rec({ id: 'b', status: 'PENDING', submittedAt: hoursAgo(2), createdAt: hoursAgo(40) }),
    ]);
    const list = await settlementService.list(G, ADMIN_USER, 'active');
    expect(list.map((s) => [s.id, s.overdue])).toEqual([['a', true], ['b', false]]);
  });

  it('actions theo vai trò: người nhận thấy Xác nhận/Tranh chấp/Từ chối', async () => {
    vi.mocked(settlements.listActive).mockResolvedValue([rec({ status: 'PENDING', submittedAt: hoursAgo(1) })]);
    expect((await settlementService.list(G, ADMIN_USER, 'active'))[0]!.actions).toEqual(['CONFIRM', 'DISPUTE', 'REJECT']);
    expect((await settlementService.list(G, USER_B, 'active'))[0]!.actions).toEqual(['CANCEL']);
  });

  it('người ngoài nhóm => 404', async () => {
    await expect(settlementService.list(G, 'stranger', 'active')).rejects.toMatchObject({ status: 404 });
  });
});
