import crypto from 'node:crypto';

export const SESSION_COOKIE = 'dl_admin_session';
export const OAUTH_STATE_COOKIE = 'dl_oauth_state';
const SESSION_TTL_SEC = 60 * 60 * 24 * 7; // 7 天
const RATE_WINDOW_MS = 10 * 60 * 1000; // 10 分钟
const RATE_MAX_FAILURES = 8;

const failedAttempts = new Map<string, number[]>();

export interface SessionPayload {
  sub: string;
  method: 'password' | 'github';
  iat: number;
  exp: number;
}

export interface AuthCapabilities {
  password: boolean;
  github: boolean;
  githubToken: boolean;
  sessionSecret: boolean;
}

export function jsonResponse(data: unknown, init: ResponseInit = {}): Response {
  const headers = new Headers(init.headers);
  if (!headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json; charset=utf-8');
  }
  headers.set('Cache-Control', 'no-store');
  return new Response(JSON.stringify(data), { ...init, headers });
}

export function parseCookies(req: Request): Record<string, string> {
  const raw = req.headers.get('cookie');
  if (!raw) return {};
  const result: Record<string, string> = {};
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    try {
      result[key] = decodeURIComponent(value);
    } catch {
      result[key] = value;
    }
  }
  return result;
}

export function safeEqual(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

export function getSessionSecret(): string | null {
  const secret = process.env.SESSION_SECRET?.trim();
  return secret && secret.length > 0 ? secret : null;
}

function signToken(payload: object, secret: string): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifySignedToken<T>(token: string, secret: string): T | null {
  const dot = token.indexOf('.');
  if (dot <= 0) return null;
  const encoded = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  if (!encoded || !sig) return null;
  const expected = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  if (!safeEqual(sig, expected)) return null;
  try {
    return JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as T;
  } catch {
    return null;
  }
}

export function getRequestOrigin(req: Request): string {
  const proto = req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim();
  const host =
    req.headers.get('x-forwarded-host')?.split(',')[0]?.trim() || req.headers.get('host')?.trim();
  if (proto && host) {
    return `${proto}://${host}`;
  }
  return new URL(req.url).origin;
}

function isHttpsRequest(req: Request): boolean {
  return getRequestOrigin(req).startsWith('https://');
}

function formatCookie(name: string, value: string, req: Request, maxAgeSec: number): string {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSec}`,
  ];
  if (isHttpsRequest(req)) {
    parts.push('Secure');
  }
  return parts.join('; ');
}

export function createSessionCookie(
  input: { sub: string; method: 'password' | 'github' },
  req: Request,
): string {
  const secret = getSessionSecret();
  if (!secret) {
    throw new Error('缺少 SESSION_SECRET 环境变量，无法签发登录会话');
  }
  const now = Math.floor(Date.now() / 1000);
  const payload: SessionPayload = {
    sub: input.sub,
    method: input.method,
    iat: now,
    exp: now + SESSION_TTL_SEC,
  };
  return formatCookie(SESSION_COOKIE, signToken(payload, secret), req, SESSION_TTL_SEC);
}

export function clearSessionCookie(req: Request): string {
  return formatCookie(SESSION_COOKIE, '', req, 0);
}

export function createOAuthStateCookie(state: string, req: Request): string {
  const secret = getSessionSecret();
  if (!secret) {
    throw new Error('缺少 SESSION_SECRET 环境变量，无法发起 OAuth 校验');
  }
  const signed = signToken({ state, exp: Date.now() + 10 * 60 * 1000 }, secret);
  return formatCookie(OAUTH_STATE_COOKIE, signed, req, 600);
}

export function verifyOAuthStateCookie(req: Request, stateFromQuery: string): boolean {
  const secret = getSessionSecret();
  if (!secret || !stateFromQuery) return false;
  const cookies = parseCookies(req);
  const raw = cookies[OAUTH_STATE_COOKIE];
  if (!raw) return false;
  const parsed = verifySignedToken<{ state?: string; exp?: number }>(raw, secret);
  if (!parsed || typeof parsed.state !== 'string' || typeof parsed.exp !== 'number') {
    return false;
  }
  if (parsed.exp < Date.now()) return false;
  return safeEqual(parsed.state, stateFromQuery);
}

export function clearOAuthStateCookie(req: Request): string {
  return formatCookie(OAUTH_STATE_COOKIE, '', req, 0);
}

export function verifySession(req: Request): SessionPayload | null {
  const secret = getSessionSecret();
  if (!secret) return null;
  const cookies = parseCookies(req);
  const token = cookies[SESSION_COOKIE];
  if (!token) return null;
  const payload = verifySignedToken<SessionPayload>(token, secret);
  if (!payload || typeof payload.sub !== 'string' || typeof payload.exp !== 'number') {
    return null;
  }
  if (payload.exp <= Math.floor(Date.now() / 1000)) {
    return null;
  }
  return payload;
}

export function verifyOrigin(req: Request): boolean {
  const origin = req.headers.get('origin');
  if (!origin) return false;
  try {
    return new URL(origin).origin === getRequestOrigin(req);
  } catch {
    return false;
  }
}

export function getClientIp(req: Request): string {
  return (
    req.headers.get('x-nf-client-connection-ip')?.trim() ||
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    'unknown'
  );
}

export function isRateLimited(ip: string): boolean {
  const now = Date.now();
  const list = (failedAttempts.get(ip) ?? []).filter((ts) => now - ts < RATE_WINDOW_MS);
  failedAttempts.set(ip, list);
  return list.length >= RATE_MAX_FAILURES;
}

export function recordFailedAttempt(ip: string): void {
  const now = Date.now();
  const list = (failedAttempts.get(ip) ?? []).filter((ts) => now - ts < RATE_WINDOW_MS);
  list.push(now);
  failedAttempts.set(ip, list);
}

export function clearRateLimit(ip: string): void {
  failedAttempts.delete(ip);
}

export function getAllowedGithubUsers(): string[] {
  const raw = process.env.ALLOWED_GITHUB_USERS?.trim() || 'MirrorsAriah';
  return raw
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
}

export function verifyApiKey(req: Request): boolean {
  const expected = process.env.SITE_API_KEY?.trim();
  if (!expected) return false;
  const auth = req.headers.get('authorization')?.trim();
  if (!auth) return false;
  const match = auth.match(/^Bearer\s+(.+)$/i);
  if (!match) return false;
  return safeEqual(match[1].trim(), expected);
}

export type ApiAuthResult =
  { ok: true; via: 'apiKey' | 'session' } | { ok: false; status: 401 | 403 | 429; error: string };

export function authorizeApiRequest(
  req: Request,
  opts: { requireOriginForSession?: boolean } = {},
): ApiAuthResult {
  const authHeader = req.headers.get('authorization')?.trim();
  if (authHeader) {
    const ip = getClientIp(req);
    if (isRateLimited(ip)) {
      return { ok: false, status: 429, error: '失败次数过多，请 10 分钟后再试' };
    }
    if (verifyApiKey(req)) {
      clearRateLimit(ip);
      return { ok: true, via: 'apiKey' };
    }
    recordFailedAttempt(ip);
    return { ok: false, status: 401, error: 'API 密钥无效或服务端未配置 SITE_API_KEY' };
  }

  if (opts.requireOriginForSession && !verifyOrigin(req)) {
    return { ok: false, status: 403, error: '非法请求来源' };
  }
  if (!verifySession(req)) {
    return { ok: false, status: 401, error: '未登录或会话已过期' };
  }
  return { ok: true, via: 'session' };
}

export function getAuthCapabilities(): AuthCapabilities {
  return {
    password: Boolean(process.env.ADMIN_PASSWORD?.trim()),
    github: Boolean(
      process.env.GITHUB_OAUTH_CLIENT_ID?.trim() && process.env.GITHUB_OAUTH_CLIENT_SECRET?.trim(),
    ),
    githubToken: Boolean(process.env.GITHUB_TOKEN?.trim()),
    sessionSecret: Boolean(getSessionSecret()),
  };
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
