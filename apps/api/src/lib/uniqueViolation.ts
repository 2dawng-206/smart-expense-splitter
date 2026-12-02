import { Prisma } from '@prisma/client';

export interface UniqueViolation {
  /** Tên constraint/cột vi phạm (nếu đọc được), vd `settlements_reference_code_key` */
  constraint: string | null;
}

/**
 * Nhận diện lỗi Postgres 23505 (unique violation) dù nó đến từ đâu:
 *  - P2002: Prisma Client thường (meta.target)
 *  - P2010 + meta.code = '23505': câu $queryRaw / $executeRaw (message chứa `constraint "<tên>"`)
 * Trả về null nếu không phải lỗi unique.
 */
export function parseUniqueViolation(err: unknown): UniqueViolation | null {
  if (!(err instanceof Prisma.PrismaClientKnownRequestError)) return null;
  const meta = (err.meta ?? {}) as Record<string, unknown>;

  if (err.code === 'P2002') {
    const target = meta.target;
    return { constraint: Array.isArray(target) ? target.join(',') : typeof target === 'string' ? target : null };
  }
  if (err.code === 'P2010' && meta.code === '23505') {
    const message = typeof meta.message === 'string' ? meta.message : '';
    return { constraint: /constraint "([^"]+)"/.exec(message)?.[1] ?? null };
  }
  return null;
}

/** Đúng constraint UNIQUE của settlements.reference_code? (chỉ khi đó mới được sinh mã mới và thử lại) */
export function isReferenceCodeViolation(v: UniqueViolation): boolean {
  return v.constraint !== null && v.constraint.includes('reference_code');
}
