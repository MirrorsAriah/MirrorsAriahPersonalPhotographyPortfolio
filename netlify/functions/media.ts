import type { Config } from '@netlify/functions';
import { jsonResponse, verifySession } from './_lib/auth';
import { fetchRepoFileBytes } from './_lib/github';
import { assertValidImagePath } from './_lib/validate';

export const config: Config = {
  path: '/api/media',
};

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== 'GET') {
    return jsonResponse({ error: 'Method Not Allowed' }, { status: 405 });
  }
  if (!verifySession(req)) {
    return jsonResponse({ error: '未登录或会话已过期' }, { status: 401 });
  }

  const target = new URL(req.url).searchParams.get('path') || '';
  try {
    const validPath = assertValidImagePath(target);
    const { buffer, contentType } = await fetchRepoFileBytes(validPath);
    return new Response(buffer, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Cache-Control': 'private, max-age=3600',
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : '读取图片失败';
    return jsonResponse({ error: message }, { status: 400 });
  }
}
