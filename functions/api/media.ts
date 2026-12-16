import { authorizeApiRequest, jsonResponse } from '../_lib/auth';
import { fetchRepoFileBytes } from '../_lib/github';
import { toPagesFunction } from '../_lib/pages';
import { assertValidImagePath } from '../_lib/validate';

async function handler(req: Request): Promise<Response> {
  if (req.method !== 'GET') {
    return jsonResponse({ error: 'Method Not Allowed' }, { status: 405 });
  }
  const auth = authorizeApiRequest(req);
  if (!auth.ok) {
    return jsonResponse({ error: auth.error }, { status: auth.status });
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

export const onRequest = toPagesFunction(handler);
