import type { Config } from '@netlify/functions';
import { jsonResponse, verifyOrigin, verifySession } from './_lib/auth';
import { createGitBlob } from './_lib/github';
import {
  assertValidImagePath,
  decodeAndValidateImageBase64,
  sanitizeUploadFilename,
  toRelativeAssetPath,
} from './_lib/validate';

export const config: Config = {
  path: '/api/upload-blob',
};

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method Not Allowed' }, { status: 405 });
  }
  if (!verifyOrigin(req)) {
    return jsonResponse({ error: '非法请求来源' }, { status: 403 });
  }
  if (!verifySession(req)) {
    return jsonResponse({ error: '未登录或会话已过期' }, { status: 401 });
  }

  let body: { filename?: unknown; contentBase64?: unknown };
  try {
    body = (await req.json()) as { filename?: unknown; contentBase64?: unknown };
  } catch {
    return jsonResponse({ error: '无效的 JSON 请求体' }, { status: 400 });
  }

  try {
    const { buffer, format } = decodeAndValidateImageBase64(String(body.contentBase64 ?? ''));
    const rawPath = sanitizeUploadFilename(String(body.filename ?? 'photo.jpg'));
    const ext = format === 'jpeg' ? 'jpg' : format;
    const normalizedPath = rawPath.replace(/\.[^.]+$/, `.${ext}`);
    const validPath = assertValidImagePath(normalizedPath);

    const sha = await createGitBlob(buffer.toString('base64'));
    return jsonResponse({
      path: validPath,
      relativePath: toRelativeAssetPath(validPath),
      sha,
      size: buffer.length,
      format,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : '上传图片失败';
    return jsonResponse({ error: message }, { status: 400 });
  }
}
