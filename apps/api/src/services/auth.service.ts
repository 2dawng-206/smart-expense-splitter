import { randomBytes } from 'node:crypto';
import { OAuth2Client } from 'google-auth-library';
import { env } from '../config/env';
import { AppError } from '../lib/errors';
import { hashToken, safeEqual, signAccessToken, signRefreshToken, verifyRefreshToken } from '../lib/tokens';
import { type PublicUser, userRepository } from '../repositories/user.repository';

// redirect_uri LẤY TỪ ENV, không dựng từ req.host (tránh Host header injection / lệch domain sau proxy)
export const GOOGLE_REDIRECT_URI = `${env.FRONTEND_URL}/api/auth/google/callback`;

const oauthClient = new OAuth2Client({
  clientId: env.GOOGLE_CLIENT_ID,
  clientSecret: env.GOOGLE_CLIENT_SECRET,
  redirectUri: GOOGLE_REDIRECT_URI,
});

export const authService = {
  /** Tạo URL đăng nhập Google + `state` ngẫu nhiên (controller lưu vào cookie để đối chiếu ở callback). */
  createGoogleLoginRedirect(): { url: string; state: string } {
    const state = randomBytes(32).toString('base64url');
    const url = oauthClient.generateAuthUrl({
      access_type: 'online',
      scope: ['openid', 'email', 'profile'],
      prompt: 'select_account',
      state,
    });
    return { url, state };
  },

  /** Đổi code lấy id_token, xác thực với Google, upsert user, phát refresh token (lưu hash). */
  async loginWithGoogleCode(code: string): Promise<{ user: PublicUser; refreshToken: string }> {
    let idToken: string | null | undefined;
    try {
      const { tokens } = await oauthClient.getToken(code);
      idToken = tokens.id_token;
    } catch {
      throw new AppError(400, 'GOOGLE_EXCHANGE_FAILED', 'Không đổi được mã đăng nhập Google');
    }
    if (!idToken) throw new AppError(400, 'GOOGLE_EXCHANGE_FAILED', 'Google không trả id_token');

    let payload;
    try {
      const ticket = await oauthClient.verifyIdToken({ idToken, audience: env.GOOGLE_CLIENT_ID });
      payload = ticket.getPayload();
    } catch {
      throw new AppError(401, 'GOOGLE_TOKEN_INVALID', 'id_token Google không hợp lệ');
    }
    if (!payload?.email || payload.email_verified !== true) {
      throw new AppError(403, 'EMAIL_NOT_VERIFIED', 'Email Google chưa được xác minh');
    }

    const email = payload.email.toLowerCase();
    const user = await userRepository.upsertByEmail({
      email,
      fullName: payload.name?.trim() || email.split('@')[0] || email,
      avatarUrl: payload.picture ?? null,
    });

    // Không rotate: mỗi lần đăng nhập phát 1 refresh token mới, ghi đè hash cũ (1 phiên/user).
    const refreshToken = signRefreshToken(user.id);
    await userRepository.setRefreshTokenHash(user.id, hashToken(refreshToken));
    return { user, refreshToken };
  },

  /** Đổi refresh token (cookie) lấy access token mới. Token phải khớp hash trong DB (còn hiệu lực, chưa bị thu hồi). */
  async refresh(refreshToken: string): Promise<{ accessToken: string; user: PublicUser }> {
    const userId = verifyRefreshToken(refreshToken);
    const record = await userRepository.findForRefresh(userId);
    if (!record?.refreshTokenHash || !safeEqual(record.refreshTokenHash, hashToken(refreshToken))) {
      throw new AppError(401, 'UNAUTHORIZED', 'Phiên đăng nhập đã hết hạn hoặc bị thu hồi');
    }
    const { refreshTokenHash: _omit, ...user } = record;
    return { accessToken: signAccessToken(user.id), user };
  },

  /** Thu hồi: xóa hash nếu refresh token gửi lên đúng là phiên hiện tại. Token rác/cũ bị bỏ qua. */
  async logout(refreshToken: string | undefined): Promise<void> {
    if (!refreshToken) return;
    try {
      const userId = verifyRefreshToken(refreshToken);
      const record = await userRepository.findForRefresh(userId);
      if (record?.refreshTokenHash && safeEqual(record.refreshTokenHash, hashToken(refreshToken))) {
        await userRepository.setRefreshTokenHash(userId, null);
      }
    } catch (err) {
      if (!(err instanceof AppError)) throw err;
    }
  },

  async getMe(userId: string): Promise<PublicUser> {
    const user = await userRepository.findPublicById(userId);
    if (!user) throw new AppError(401, 'UNAUTHORIZED', 'Tài khoản không tồn tại');
    return user;
  },
};
