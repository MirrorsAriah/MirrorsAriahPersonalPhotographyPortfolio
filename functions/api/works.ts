import { authorizeApiRequest, jsonResponse } from '../_lib/auth';
import { listWorksFromRepo } from '../_lib/github';
import { toPagesFunction } from '../_lib/pages';

async function handler(req: Request): Promise<Response> {
  if (req.method !== 'GET') {
    return jsonResponse({ error: 'Method Not Allowed' }, { status: 405 });
  }
  const auth = authorizeApiRequest(req);
  if (!auth.ok) {
    return jsonResponse({ error: auth.error }, { status: auth.status });
  }

  try {
    const works = await listWorksFromRepo();
    return jsonResponse({ works });
  } catch (err) {
    const message = err instanceof Error ? err.message : '读取作品列表失败';
    return jsonResponse({ error: message }, { status: 500 });
  }
}

export const onRequest = toPagesFunction(handler);
