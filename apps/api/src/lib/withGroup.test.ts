import { beforeEach, describe, expect, it, vi } from 'vitest';

const { queryRaw, tx } = vi.hoisted(() => {
  const queryRaw = vi.fn();
  return { queryRaw, tx: { $queryRaw: queryRaw } };
});
vi.mock('../config/prisma', () => ({ prisma: { $transaction: vi.fn((cb: (t: unknown) => unknown) => cb(tx)) } }));

import { withGroup, withGroupReopen } from './withGroup';

const GROUP_ID = '11111111-1111-4111-8111-111111111111';
const sqlOf = (call: unknown[]) => (call[0] as string[]).join('?').replace(/\s+/g, ' ');
const lockStatus = (status: string | null) => queryRaw.mockResolvedValue(status === null ? [] : [{ status }]);

beforeEach(() => queryRaw.mockReset());

describe('withGroup', () => {
  it("mode 'share' khóa bằng FOR SHARE (không phải FOR UPDATE) và truyền groupId làm tham số", async () => {
    lockStatus('ACTIVE');
    await withGroup(GROUP_ID, 'share', async () => 'ok');
    const sql = sqlOf(queryRaw.mock.calls[0]!);
    expect(sql).toContain('FROM groups');
    expect(sql).toContain('FOR SHARE');
    expect(sql).not.toContain('FOR UPDATE');
    expect(queryRaw.mock.calls[0]![1]).toBe(GROUP_ID);
  });

  it("mode 'update' khóa bằng FOR UPDATE", async () => {
    lockStatus('ACTIVE');
    await withGroup(GROUP_ID, 'update', async () => 'ok');
    const sql = sqlOf(queryRaw.mock.calls[0]!);
    expect(sql).toContain('FOR UPDATE');
    expect(sql).not.toContain('FOR SHARE');
  });

  it('khóa được lấy TRƯỚC khi chạy logic và kết quả của fn được trả về', async () => {
    lockStatus('ACTIVE');
    const order: string[] = [];
    queryRaw.mockImplementation(async () => {
      order.push('lock');
      return [{ status: 'ACTIVE' }];
    });
    const result = await withGroup(GROUP_ID, 'share', async (t) => {
      order.push('fn');
      expect(t).toBe(tx);
      return 42;
    });
    expect(order).toEqual(['lock', 'fn']);
    expect(result).toBe(42);
  });

  it('nhóm không tồn tại => 404 và không chạy fn', async () => {
    lockStatus(null);
    const fn = vi.fn();
    await expect(withGroup(GROUP_ID, 'share', fn)).rejects.toMatchObject({ status: 404, code: 'GROUP_NOT_FOUND' });
    expect(fn).not.toHaveBeenCalled();
  });

  it.each(['share', 'update'] as const)("nhóm ARCHIVED => 409 GROUP_ARCHIVED (mode %s), không chạy fn", async (mode) => {
    lockStatus('ARCHIVED');
    const fn = vi.fn();
    await expect(withGroup(GROUP_ID, mode, fn)).rejects.toMatchObject({ status: 409, code: 'GROUP_ARCHIVED' });
    expect(fn).not.toHaveBeenCalled();
  });

  it('lỗi trong fn được ném ra nguyên vẹn (để Prisma rollback)', async () => {
    lockStatus('ACTIVE');
    await expect(withGroup(GROUP_ID, 'share', async () => { throw new Error('boom'); })).rejects.toThrow('boom');
  });
});

describe('withGroupReopen', () => {
  it('luôn FOR UPDATE và chấp nhận nhóm ARCHIVED (không check ACTIVE)', async () => {
    lockStatus('ARCHIVED');
    const fn = vi.fn(async () => 'reopened');
    await expect(withGroupReopen(GROUP_ID, fn)).resolves.toBe('reopened');
    expect(sqlOf(queryRaw.mock.calls[0]!)).toContain('FOR UPDATE');
    expect(fn).toHaveBeenCalledOnce();
  });

  it('nhóm đang ACTIVE => 409 GROUP_NOT_ARCHIVED', async () => {
    lockStatus('ACTIVE');
    const fn = vi.fn();
    await expect(withGroupReopen(GROUP_ID, fn)).rejects.toMatchObject({ status: 409, code: 'GROUP_NOT_ARCHIVED' });
    expect(fn).not.toHaveBeenCalled();
  });

  it('nhóm không tồn tại => 404', async () => {
    lockStatus(null);
    await expect(withGroupReopen(GROUP_ID, vi.fn())).rejects.toMatchObject({ status: 404 });
  });
});
