import crypto from 'node:crypto';
import type { Config } from '@netlify/functions';
import { createOAuthStateCookie, getRequestOrigin, getSessionSecret } from './_lib/auth';

export const config: Config = {
  path: '/api/oauth/github',
};

function redirectWithError(origin: string, message: string): Response {
  const url = new URL('/admin/', origin);
  url.searchParams.set('error', message);
  return Response.redirect(url.toString(), 302);
}

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== 'GET') {
    return new Response('Method Not Allowed', { status: 405 });
  }

  const origin = getRequestOrigin(req);
  const clientId = process.env.GITHUB_OAUTH_CLIENT_ID?.trim();
  const clientSecret = process.env.GITHUB_OAUTH_CLIENT_SECRET?.trim();

  if (!clientId || !clientSecret || !getSessionSecret()) {
    return redirectWithError(
      origin,
      'GitHub OAuth 登录尚未配置完整（需配置 CLIENT_ID / CLIENT_SECRET / SESSION_SECRET）',
    );
  }

  const state = crypto.randomBytes(24).toString('hex');
  const stateCookie = createOAuthStateCookie(state, req);
  const callbackUrl = new URL('/api/oauth/github/callback', origin).toString();

  const authUrl = new URL('https://github.com/login/oauth/authorize');
  authUrl.searchParams.set('client_id', clientId);
  authUrl.searchParams.set('redirect_uri', callbackUrl);
  authUrl.searchParams.set('scope', 'read:user');
  authUrl.searchParams.set('state', state);

  return new Response(null, {
    status: 302,
    headers: {
      Location: authUrl.toString(),
      'Set-Cookie': stateCookie,
      'Cache-Control': 'no-store',
    },
  });
}
