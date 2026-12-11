import type { Config } from '@netlify/functions';
import { jsonResponse, verifySession } from './_lib/auth';
import { listWorksFromRepo } from './_lib/github';

export const config: Config = {
  path: '/api/works',
};

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== 'GET') {
    return jsonResponse({ error: 'Method Not Allowed' }, { status: 405 });
  }
  if (!verifySession(req)) {
    return jsonResponse({ error: '未登录或会话已过期' }, { status: 401 });
  }

  try {
    const works = await listWorksFromRepo();
    return jsonResponse({ works });
  } catch (err) {
    const message = err instanceof Error ? err.message : '读取作品列表失败';
    return jsonResponse({ error: message }, { status: 500 });
  }
}
