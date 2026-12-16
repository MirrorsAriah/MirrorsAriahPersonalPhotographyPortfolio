import type { Config } from '@netlify/functions';
import {
  clearRateLimit,
  clearSessionCookie,
  createSessionCookie,
  getAuthCapabilities,
  getClientIp,
  getSessionSecret,
  isRateLimited,
  jsonResponse,
  recordFailedAttempt,
  safeEqual,
  sleep,
  verifyOrigin,
  verifySession,
} from './_lib/auth';

export const config: Config = {
  path: '/api/auth',
};

export default async function handler(req: Request): Promise<Response> {
  if (req.method === 'GET') {
    const session = verifySession(req);
    return jsonResponse({
      authenticated: Boolean(session),
      user: session?.sub ?? null,
      method: session?.method ?? null,
      capabilities: getAuthCapabilities(),
    });
  }

  if (!verifyOrigin(req)) {
    return jsonResponse({ error: '非法请求来源' }, { status: 403 });
  }

  if (req.method === 'DELETE') {
    return jsonResponse(
      { authenticated: false },
      {
        status: 200,
        headers: {
          'Set-Cookie': clearSessionCookie(req),
        },
      },
    );
  }

  if (req.method === 'POST') {
    if (!getSessionSecret()) {
      return jsonResponse({ error: '服务器未配置 SESSION_SECRET 环境变量' }, { status: 500 });
    }
    const expectedPassword = process.env.ADMIN_PASSWORD;
    if (!expectedPassword) {
      return jsonResponse(
        { error: '服务器未开启账密登录（未配置 ADMIN_PASSWORD）' },
        { status: 400 },
      );
    }

    const ip = getClientIp(req);
    if (isRateLimited(ip)) {
      return jsonResponse({ error: '登录尝试过于频繁，请 10 分钟后再试' }, { status: 429 });
    }

    let body: { username?: unknown; password?: unknown };
    try {
      body = (await req.json()) as { username?: unknown; password?: unknown };
    } catch {
      return jsonResponse({ error: '请求格式错误' }, { status: 400 });
    }

    const username = typeof body.username === 'string' ? body.username.trim() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    const expectedUsername = process.env.ADMIN_USERNAME?.trim() || 'MirrorsAriah';

    const ok = safeEqual(username, expectedUsername) && safeEqual(password, expectedPassword);
    if (!ok) {
      recordFailedAttempt(ip);
      await sleep(300);
      return jsonResponse({ error: '管理员账号或密码错误' }, { status: 401 });
    }

    clearRateLimit(ip);
    const cookie = createSessionCookie({ sub: expectedUsername, method: 'password' }, req);
    return jsonResponse(
      { authenticated: true, user: expectedUsername, method: 'password' },
      {
        status: 200,
        headers: {
          'Set-Cookie': cookie,
        },
      },
    );
  }

  return jsonResponse({ error: 'Method Not Allowed' }, { status: 405 });
}
