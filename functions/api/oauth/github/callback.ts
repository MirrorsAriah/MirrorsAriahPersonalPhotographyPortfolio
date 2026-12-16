import type { Config } from '@netlify/functions';
import {
  clearOAuthStateCookie,
  createSessionCookie,
  getAllowedGithubUsers,
  getRequestOrigin,
  getSessionSecret,
  verifyOAuthStateCookie,
} from './_lib/auth';

export const config: Config = {
  path: '/api/oauth/github/callback',
};

function redirectWithError(origin: string, message: string, clearStateCookie: string): Response {
  const url = new URL('/admin/', origin);
  url.searchParams.set('error', message);
  const headers = new Headers();
  headers.set('Location', url.toString());
  headers.set('Cache-Control', 'no-store');
  headers.append('Set-Cookie', clearStateCookie);
  return new Response(null, { status: 302, headers });
}

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== 'GET') {
    return new Response('Method Not Allowed', { status: 405 });
  }

  const origin = getRequestOrigin(req);
  const clearState = clearOAuthStateCookie(req);
  const params = new URL(req.url).searchParams;

  const oauthErr = params.get('error_description') || params.get('error');
  if (oauthErr) {
    return redirectWithError(origin, `GitHub 授权取消或失败：${oauthErr}`, clearState);
  }

  const code = params.get('code') || '';
  const state = params.get('state') || '';
  if (!code || !verifyOAuthStateCookie(req, state)) {
    return redirectWithError(
      origin,
      'GitHub 登录状态校验失败（state 无效或已过期），请重试',
      clearState,
    );
  }

  const clientId = process.env.GITHUB_OAUTH_CLIENT_ID?.trim();
  const clientSecret = process.env.GITHUB_OAUTH_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret || !getSessionSecret()) {
    return redirectWithError(origin, '服务器 OAuth 环境变量配置不完整', clearState);
  }

  const callbackUrl = new URL('/api/oauth/github/callback', origin).toString();
  const tokenRes = await fetch('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      'User-Agent': 'Dreamland-Photography-Admin',
    },
    body: JSON.stringify({
      client_id: clientId,
      client_secret: clientSecret,
      code,
      redirect_uri: callbackUrl,
    }),
  });

  if (!tokenRes.ok) {
    return redirectWithError(origin, '换取 GitHub 访问令牌失败，请重试', clearState);
  }

  const tokenData = (await tokenRes.json()) as { access_token?: string; error?: string };
  if (!tokenData.access_token) {
    return redirectWithError(origin, tokenData.error || '未能取得 GitHub 访问令牌', clearState);
  }

  const userRes = await fetch('https://api.github.com/user', {
    headers: {
      Authorization: `Bearer ${tokenData.access_token}`,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'Dreamland-Photography-Admin',
    },
  });

  if (!userRes.ok) {
    return redirectWithError(origin, '读取 GitHub 用户信息失败', clearState);
  }

  const user = (await userRes.json()) as { login?: string };
  const login = user.login?.trim();
  if (!login) {
    return redirectWithError(origin, '无法识别当前 GitHub 账号名', clearState);
  }

  const allowed = getAllowedGithubUsers();
  if (!allowed.includes(login.toLowerCase())) {
    return redirectWithError(origin, `GitHub 账号 @${login} 不在管理员白名单中`, clearState);
  }

  const sessionCookie = createSessionCookie({ sub: login, method: 'github' }, req);
  const adminUrl = new URL('/admin/', origin).toString();
  const headers = new Headers();
  headers.set('Location', adminUrl);
  headers.set('Cache-Control', 'no-store');
  headers.append('Set-Cookie', sessionCookie);
  headers.append('Set-Cookie', clearState);

  return new Response(null, { status: 302, headers });
}
