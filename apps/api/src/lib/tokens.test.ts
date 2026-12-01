import { describe, expect, it } from 'vitest';
import { hashToken, safeEqual, signAccessToken, signRefreshToken, verifyAccessToken, verifyRefreshToken } from './tokens';

describe('tokens', () => {
  it('access token: ký rồi verify ra đúng userId', () => {
    expect(verifyAccessToken(signAccessToken('user-1'))).toBe('user-1');
  });

  it('refresh token: ký rồi verify ra đúng userId', () => {
    expect(verifyRefreshToken(signRefreshToken('user-2'))).toBe('user-2');
  });

  it('không dùng nhầm loại token (khác secret + khác typ)', () => {
    expect(() => verifyAccessToken(signRefreshToken('u'))).toThrow();
    expect(() => verifyRefreshToken(signAccessToken('u'))).toThrow();
  });

  it('từ chối token rác', () => {
    expect(() => verifyAccessToken('abc.def.ghi')).toThrow();
  });

  it('hashToken ổn định, safeEqual đúng/sai', () => {
    const t = signRefreshToken('u');
    expect(hashToken(t)).toHaveLength(64);
    expect(safeEqual(hashToken(t), hashToken(t))).toBe(true);
    expect(safeEqual(hashToken(t), hashToken(t + 'x'))).toBe(false);
    expect(safeEqual('a', 'ab')).toBe(false);
  });
});
