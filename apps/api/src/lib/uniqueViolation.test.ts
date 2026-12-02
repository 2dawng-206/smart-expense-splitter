import { Prisma } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { isReferenceCodeViolation, parseUniqueViolation } from './uniqueViolation';

const err = (code: string, meta?: Record<string, unknown>) => new Prisma.PrismaClientKnownRequestError('boom', { code, clientVersion: 't', meta });

describe('parseUniqueViolation', () => {
  it('raw query (P2010 + 23505): đọc tên constraint từ message Postgres', () => {
    const v = parseUniqueViolation(err('P2010', { code: '23505', message: 'ERROR: duplicate key value violates unique constraint "settlements_reference_code_key"\nDETAIL: ...' }));
    expect(v).toEqual({ constraint: 'settlements_reference_code_key' });
    expect(isReferenceCodeViolation(v!)).toBe(true);
  });

  it('raw query khác constraint (vd bản nháp trùng cặp) KHÔNG phải reference_code', () => {
    const v = parseUniqueViolation(err('P2010', { code: '23505', message: 'duplicate key value violates unique constraint "uq_one_draft_per_pair"' }));
    expect(v).toEqual({ constraint: 'uq_one_draft_per_pair' });
    expect(isReferenceCodeViolation(v!)).toBe(false);
  });

  it('raw 23505 không đọc được tên constraint => constraint null => KHÔNG retry', () => {
    const v = parseUniqueViolation(err('P2010', { code: '23505', message: 'weird' }));
    expect(v).toEqual({ constraint: null });
    expect(isReferenceCodeViolation(v!)).toBe(false);
    expect(parseUniqueViolation(err('P2010', { code: '23505' }))).toEqual({ constraint: null });
  });

  it('Prisma Client thường (P2002): target dạng mảng hoặc chuỗi', () => {
    expect(parseUniqueViolation(err('P2002', { target: ['reference_code'] }))).toEqual({ constraint: 'reference_code' });
    expect(isReferenceCodeViolation(parseUniqueViolation(err('P2002', { target: ['reference_code'] }))!)).toBe(true);
    expect(parseUniqueViolation(err('P2002', { target: 'settlements_reference_code_key' }))).toEqual({ constraint: 'settlements_reference_code_key' });
    expect(parseUniqueViolation(err('P2002'))).toEqual({ constraint: null });
  });

  it('lỗi khác không phải unique => null', () => {
    expect(parseUniqueViolation(err('P2010', { code: '40P01', message: 'deadlock' }))).toBeNull();
    expect(parseUniqueViolation(err('P2025'))).toBeNull();
    expect(parseUniqueViolation(new Error('x'))).toBeNull();
    expect(parseUniqueViolation('x')).toBeNull();
  });
});
