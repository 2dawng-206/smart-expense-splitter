import { beforeEach, describe, expect, it, vi } from 'vitest';

const { fakeTx, withGroupMock } = vi.hoisted(() => ({ fakeTx: { tag: 'tx' }, withGroupMock: vi.fn() }));
vi.mock('../config/prisma', () => ({ prisma: fakeTx }));
vi.mock('../lib/withGroup', () => ({ withGroup: withGroupMock, withGroupReopen: vi.fn() }));
vi.mock('../repositories/member.repository');
vi.mock('../repositories/expense.repository');

import type { ExpenseRecord } from '../repositories/expense.repository';
import { expenseRepository as expenses } from '../repositories/expense.repository';
import { memberRepository as members } from '../repositories/member.repository';
import type { ExpenseInput } from '../schemas/expense.schema';
import { expenseService } from './expense.service';
import { ADMIN_USER, G, USER_B, member } from './testkit';

const M1 = 'aaaaaaaa-0000-4000-8000-000000000001';
const M2 = 'aaaaaaaa-0000-4000-8000-000000000002';
const M3 = 'aaaaaaaa-0000-4000-8000-000000000003';
const E = 'eeeeeeee-0000-4000-8000-000000000001';

const input = (over: Record<string, unknown> = {}) =>
  ({ title: 'Ăn tối', totalAmount: 100, paidByMemberId: M1, splitType: 'EQUAL', splits: [{ memberId: M1 }, { memberId: M2 }, { memberId: M3 }], ...over }) as ExpenseInput;

const record = (over: Partial<ExpenseRecord> = {}): ExpenseRecord => ({
  id: E, title: 'Ăn tối', totalAmount: 100, splitType: 'EQUAL', receiptImageUrl: null, version: 3,
  createdAt: new Date(0), updatedAt: new Date(0), createdByUserId: ADMIN_USER,
  paidBy: { id: M1, displayName: 'A', isActive: true },
  splits: [M1, M2, M3].map((memberId) => ({ memberId, displayName: memberId.slice(-1), isActive: true, shareWeight: 1, owedAmount: 33 })),
  ...over,
});

beforeEach(() => {
  vi.resetAllMocks();
  withGroupMock.mockImplementation(async (_i: string, _m: string, fn: (t: unknown) => unknown) => fn(fakeTx));
  vi.mocked(members.findActiveByUser).mockResolvedValue(member());
  vi.mocked(members.lockActiveForShare).mockImplementation(async (_d, _g, ids) => ids);
  vi.mocked(expenses.create).mockResolvedValue(record());
  vi.mocked(expenses.findInGroup).mockResolvedValue(record());
  vi.mocked(expenses.updateWithVersion).mockResolvedValue(1);
  vi.mocked(expenses.softDelete).mockResolvedValue(1);
});

describe('create', () => {
  it("ghi bảng con => 'share'; chia dư tính ở service rồi ghi xuống kèm payload chuẩn hóa", async () => {
    await expenseService.create(G, ADMIN_USER, input());
    expect(withGroupMock).toHaveBeenCalledWith(G, 'share', expect.any(Function));
    const arg = vi.mocked(expenses.create).mock.calls[0]![1];
    expect(arg.groupId).toBe(G);
    expect(arg.userId).toBe(ADMIN_USER);
    expect(arg.fields).toMatchObject({ title: 'Ăn tối', totalAmount: 100, splitType: 'EQUAL', paidByMemberId: M1, receiptImageUrl: null });
    expect(arg.splits.map((s) => s.owedAmount)).toEqual([34, 33, 33]);
    expect(arg.splits.reduce((a, s) => a + s.owedAmount, 0)).toBe(100);
  });

  it('kiểm tra + khóa đúng tập member duy nhất (người trả trùng người được chia chỉ tính 1 lần)', async () => {
    await expenseService.create(G, ADMIN_USER, input());
    expect(members.lockActiveForShare).toHaveBeenCalledWith(fakeTx, G, [M1, M2, M3]);
  });

  it('người trả không nằm trong splits vẫn phải được kiểm tra', async () => {
    await expenseService.create(G, ADMIN_USER, input({ paidByMemberId: 'mm-payer', splits: [{ memberId: M2 }] }));
    expect(members.lockActiveForShare).toHaveBeenCalledWith(fakeTx, G, ['mm-payer', M2]);
  });

  it('chỉ cần 1 member_id không thuộc nhóm / đã ẩn => 400 INVALID_MEMBERS, không ghi gì', async () => {
    vi.mocked(members.lockActiveForShare).mockImplementation(async (_d, _g, ids) => ids.slice(0, -1));
    await expect(expenseService.create(G, ADMIN_USER, input())).rejects.toMatchObject({ status: 400, code: 'INVALID_MEMBERS' });
    expect(expenses.create).not.toHaveBeenCalled();
  });

  it('người trả thuộc nhóm khác (IDOR) => 400', async () => {
    vi.mocked(members.lockActiveForShare).mockImplementation(async (_d, _g, ids) => ids.filter((id) => id !== M1));
    await expect(expenseService.create(G, ADMIN_USER, input())).rejects.toMatchObject({ code: 'INVALID_MEMBERS' });
  });

  it('lỗi số liệu chia (EXACT lệch tổng) => 400 TRƯỚC khi mở transaction/giữ khóa', async () => {
    const bad = input({ splitType: 'EXACT', splits: [{ memberId: M1, amount: 60 }, { memberId: M2, amount: 39 }] });
    await expect(expenseService.create(G, ADMIN_USER, bad)).rejects.toMatchObject({ status: 400, code: 'SPLIT_SUM_MISMATCH' });
    expect(withGroupMock).not.toHaveBeenCalled();
  });

  it('SHARE chia theo trọng số', async () => {
    await expenseService.create(G, ADMIN_USER, input({ splitType: 'SHARE', splits: [{ memberId: M1, weight: 1 }, { memberId: M2, weight: 3 }] }));
    const arg = vi.mocked(expenses.create).mock.calls[0]![1];
    expect(arg.splits).toEqual([
      { memberId: M1, shareWeight: 1, owedAmount: 25 },
      { memberId: M2, shareWeight: 3, owedAmount: 75 },
    ]);
  });

  it('người ngoài nhóm => 404', async () => {
    vi.mocked(members.findActiveByUser).mockResolvedValue(null);
    await expect(expenseService.create(G, 'stranger', input())).rejects.toMatchObject({ status: 404 });
    expect(expenses.create).not.toHaveBeenCalled();
  });

  it('receiptImageUrl được lưu, thiếu thì là null', async () => {
    const url = 'https://res.cloudinary.com/democloud/image/upload/v1/smart-expense-splitter/receipts/3f2b8c1e-7a4d-4e5f-9b6a-1c2d3e4f5a6b.jpg';
    await expenseService.create(G, ADMIN_USER, input({ receiptImageUrl: url }));
    expect(vi.mocked(expenses.create).mock.calls[0]![1].fields.receiptImageUrl).toBe(url);
  });

  it('DTO: totalAmount là number, locked=false, createdByMe đúng', async () => {
    const dto = await expenseService.create(G, ADMIN_USER, input());
    expect(typeof dto.totalAmount).toBe('number');
    expect(dto).toMatchObject({ locked: false, createdByMe: true, version: 3 });
    expect(await expenseService.create(G, USER_B, input())).toMatchObject({ createdByMe: false });
  });
});

describe('update (optimistic locking)', () => {
  it('thành công: khóa member -> updateWithVersion -> thay splits, đúng thứ tự', async () => {
    const order: string[] = [];
    vi.mocked(members.lockActiveForShare).mockImplementation(async (_d, _g, ids) => (order.push('lockMembers'), ids));
    vi.mocked(expenses.updateWithVersion).mockImplementation(async () => (order.push('bumpVersion'), 1));
    vi.mocked(expenses.replaceSplits).mockImplementation(async () => void order.push('replaceSplits'));
    await expenseService.update(G, ADMIN_USER, E, 3, input());
    expect(order).toEqual(['lockMembers', 'bumpVersion', 'replaceSplits']);
    expect(expenses.updateWithVersion).toHaveBeenCalledWith(fakeTx, expect.objectContaining({ groupId: G, expenseId: E, version: 3, userId: ADMIN_USER }));
    expect(withGroupMock).toHaveBeenCalledWith(G, 'share', expect.any(Function));
  });

  it('truy vấn hóa đơn luôn kèm groupId (expenseId của nhóm khác => 404)', async () => {
    vi.mocked(expenses.findInGroup).mockResolvedValue(null);
    await expect(expenseService.update(G, ADMIN_USER, E, 3, input())).rejects.toMatchObject({ status: 404, code: 'EXPENSE_NOT_FOUND' });
    expect(expenses.findInGroup).toHaveBeenCalledWith(fakeTx, G, E);
    expect(expenses.updateWithVersion).not.toHaveBeenCalled();
  });

  it('version client cũ hơn DB => 409 VERSION_CONFLICT, không ghi', async () => {
    await expect(expenseService.update(G, ADMIN_USER, E, 2, input())).rejects.toMatchObject({ status: 409, code: 'VERSION_CONFLICT' });
    expect(expenses.updateWithVersion).not.toHaveBeenCalled();
    expect(expenses.replaceSplits).not.toHaveBeenCalled();
  });

  it('thua cuộc đua (updateWithVersion count 0) => 409 và KHÔNG thay splits', async () => {
    vi.mocked(expenses.updateWithVersion).mockResolvedValue(0);
    await expect(expenseService.update(G, ADMIN_USER, E, 3, input())).rejects.toMatchObject({ status: 409, code: 'VERSION_CONFLICT' });
    expect(expenses.replaceSplits).not.toHaveBeenCalled();
  });

  it('RACE: 2 người cùng sửa từ version 3 => đúng 1 thành công, 1 bị 409, splits chỉ thay 1 lần', async () => {
    let dbVersion = 3;
    vi.mocked(expenses.updateWithVersion).mockImplementation(async (_d, p) => {
      if (p.version !== dbVersion) return 0; // điều kiện nguyên tử `WHERE version = ?`
      dbVersion += 1;
      return 1;
    });
    const results = await Promise.allSettled([
      expenseService.update(G, ADMIN_USER, E, 3, input({ title: 'Bản của A' })),
      expenseService.update(G, USER_B, E, 3, input({ title: 'Bản của B' })),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect((results.find((r) => r.status === 'rejected') as PromiseRejectedResult).reason).toMatchObject({ status: 409, code: 'VERSION_CONFLICT' });
    expect(expenses.replaceSplits).toHaveBeenCalledTimes(1);
  });

  describe('khóa hóa đơn có thành viên bị ẩn', () => {
    const hiddenSplit = record({
      splits: [
        { memberId: M1, displayName: 'A', isActive: true, shareWeight: 1, owedAmount: 50 },
        { memberId: M2, displayName: 'B', isActive: false, shareWeight: 1, owedAmount: 50 },
      ],
    });
    const hiddenPayer = record({ paidBy: { id: M1, displayName: 'A', isActive: false } });

    it.each([
      ['một người được chia bị ẩn', hiddenSplit],
      ['người trả bị ẩn', hiddenPayer],
    ])('sửa: %s => 409 EXPENSE_LOCKED, không ghi gì', async (_n, rec) => {
      vi.mocked(expenses.findInGroup).mockResolvedValue(rec);
      await expect(expenseService.update(G, ADMIN_USER, E, 3, input())).rejects.toMatchObject({ status: 409, code: 'EXPENSE_LOCKED' });
      expect(expenses.updateWithVersion).not.toHaveBeenCalled();
    });

    it.each([
      ['một người được chia bị ẩn', hiddenSplit],
      ['người trả bị ẩn', hiddenPayer],
    ])('xóa: %s => 409 EXPENSE_LOCKED', async (_n, rec) => {
      vi.mocked(expenses.findInGroup).mockResolvedValue(rec);
      await expect(expenseService.remove(G, ADMIN_USER, E, 3)).rejects.toMatchObject({ code: 'EXPENSE_LOCKED' });
      expect(expenses.softDelete).not.toHaveBeenCalled();
    });

    it('đọc: vẫn xem được nhưng đánh dấu locked = true', async () => {
      vi.mocked(expenses.findInGroup).mockResolvedValue(hiddenSplit);
      expect(await expenseService.get(G, ADMIN_USER, E)).toMatchObject({ locked: true });
    });
  });

  it('payload mới chứa thành viên đã ẩn/ngoài nhóm => 400 INVALID_MEMBERS', async () => {
    vi.mocked(members.lockActiveForShare).mockImplementation(async (_d, _g, ids) => ids.slice(1));
    await expect(expenseService.update(G, ADMIN_USER, E, 3, input())).rejects.toMatchObject({ code: 'INVALID_MEMBERS' });
    expect(expenses.updateWithVersion).not.toHaveBeenCalled();
  });

  it('lỗi số liệu chia => 400 trước khi mở transaction', async () => {
    await expect(expenseService.update(G, ADMIN_USER, E, 3, input({ splitType: 'EXACT', splits: [{ memberId: M1, amount: 1 }] }))).rejects.toMatchObject({ code: 'SPLIT_SUM_MISMATCH' });
    expect(withGroupMock).not.toHaveBeenCalled();
  });

  it('hóa đơn biến mất sau khi cập nhật => 404', async () => {
    vi.mocked(expenses.findInGroup).mockResolvedValueOnce(record()).mockResolvedValueOnce(null);
    await expect(expenseService.update(G, ADMIN_USER, E, 3, input())).rejects.toMatchObject({ status: 404 });
  });
});

describe('remove (xóa mềm)', () => {
  it("xóa theo version, khóa 'share'", async () => {
    await expenseService.remove(G, ADMIN_USER, E, 3);
    expect(withGroupMock).toHaveBeenCalledWith(G, 'share', expect.any(Function));
    expect(expenses.softDelete).toHaveBeenCalledWith(fakeTx, { groupId: G, expenseId: E, version: 3, userId: ADMIN_USER });
  });
  it('version cũ => 409', async () => {
    await expect(expenseService.remove(G, ADMIN_USER, E, 1)).rejects.toMatchObject({ code: 'VERSION_CONFLICT' });
    expect(expenses.softDelete).not.toHaveBeenCalled();
  });
  it('thua cuộc đua (count 0) => 409', async () => {
    vi.mocked(expenses.softDelete).mockResolvedValue(0);
    await expect(expenseService.remove(G, ADMIN_USER, E, 3)).rejects.toMatchObject({ status: 409 });
  });
  it('đã xóa / nhóm khác => 404', async () => {
    vi.mocked(expenses.findInGroup).mockResolvedValue(null);
    await expect(expenseService.remove(G, ADMIN_USER, E, 3)).rejects.toMatchObject({ status: 404 });
  });
  it('người ngoài nhóm => 404', async () => {
    vi.mocked(members.findActiveByUser).mockResolvedValue(null);
    await expect(expenseService.remove(G, 'stranger', E, 3)).rejects.toMatchObject({ status: 404 });
  });
});

describe('get / list', () => {
  it('get: người ngoài nhóm => 404; không có hóa đơn => 404', async () => {
    vi.mocked(members.findActiveByUser).mockResolvedValue(null);
    await expect(expenseService.get(G, 'stranger', E)).rejects.toMatchObject({ status: 404 });
    vi.mocked(members.findActiveByUser).mockResolvedValue(member());
    vi.mocked(expenses.findInGroup).mockResolvedValue(null);
    await expect(expenseService.get(G, ADMIN_USER, E)).rejects.toMatchObject({ code: 'EXPENSE_NOT_FOUND' });
  });

  it('list: phân trang qua nextCursor, mọi hóa đơn có locked/createdByMe', async () => {
    vi.mocked(expenses.list).mockResolvedValue({ items: [record(), record({ id: 'e2', createdByUserId: USER_B })], nextCursor: 'e2' });
    const res = await expenseService.list(G, ADMIN_USER, { limit: 2 });
    expect(expenses.list).toHaveBeenCalledWith(fakeTx, G, { limit: 2 });
    expect(res.nextCursor).toBe('e2');
    expect(res.expenses.map((e) => e.createdByMe)).toEqual([true, false]);
  });
});
