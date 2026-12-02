import type { User } from './types';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

// Access token chỉ nằm trong bộ nhớ (không localStorage); refresh token là cookie httpOnly.
let accessToken: string | null = null;

export interface Session {
  accessToken: string;
  user: User;
}

async function requestRefresh(): Promise<Session | null> {
  const res = await fetch('/api/auth/refresh', { method: 'POST' });
  if (!res.ok) {
    accessToken = null;
    return null;
  }
  const session = (await res.json()) as Session;
  accessToken = session.accessToken;
  return session;
}

/**
 * SINGLE-FLIGHT: mọi request đang cùng gặp 401 (TanStack Query bắn nhiều query song song) dùng CHUNG một
 * Promise gọi /api/auth/refresh, thay vì mỗi request tự refresh một lần.
 */
let refreshInFlight: Promise<Session | null> | null = null;
export function refreshSession(): Promise<Session | null> {
  refreshInFlight ??= requestRefresh().finally(() => {
    refreshInFlight = null;
  });
  return refreshInFlight;
}

export function clearSession(): void {
  accessToken = null;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const RETRYABLE = new Set([502, 503, 504]); // Render đang cold start

interface Options {
  method?: string;
  json?: unknown;
  form?: FormData;
}

async function send(path: string, o: Options): Promise<Response> {
  const headers: Record<string, string> = {};
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
  if (o.json !== undefined) headers['Content-Type'] = 'application/json';
  return fetch(path, {
    method: o.method ?? 'GET',
    headers,
    body: o.form ?? (o.json !== undefined ? JSON.stringify(o.json) : undefined),
  });
}

export async function api<T>(path: string, o: Options = {}): Promise<T> {
  const safeToRetry = (o.method ?? 'GET') === 'GET';
  let res = await send(path, o);

  // Cold start: chỉ tự thử lại với GET (POST/PUT thử lại có thể tạo trùng)
  for (let i = 0; safeToRetry && RETRYABLE.has(res.status) && i < 4; i++) {
    await sleep(1500 * (i + 1));
    res = await send(path, o);
  }

  if (res.status === 401) {
    const session = await refreshSession();
    if (session) res = await send(path, o);
  }

  if (!res.ok) {
    let code = 'HTTP_ERROR';
    let message = `Lỗi ${res.status}`;
    try {
      const body = (await res.json()) as { error?: { code?: string; message?: string } };
      code = body.error?.code ?? code;
      message = body.error?.message ?? message;
    } catch {
      /* body không phải JSON */
    }
    throw new ApiError(res.status, code, message);
  }
  return res.status === 204 ? (undefined as T) : ((await res.json()) as T);
}

/** Gọi khi tải trang để đánh thức Render/Neon; thử lại khi 502/503/504 hoặc mất kết nối. */
export async function warmUpApi(): Promise<void> {
  for (let i = 0; i < 6; i++) {
    try {
      const res = await fetch('/api/health');
      if (!RETRYABLE.has(res.status)) return;
    } catch {
      /* mạng chưa sẵn sàng */
    }
    await sleep(2000);
  }
}
