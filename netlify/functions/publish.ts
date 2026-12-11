import type { Config } from '@netlify/functions';
import { authorizeApiRequest, jsonResponse } from './_lib/auth';
import { serializeWorkMarkdown, type WorkData } from './_lib/frontmatter';
import { commitAtomicChanges } from './_lib/github';
import {
  assertValidImagePath,
  assertValidWorkPath,
  fromRelativeAssetPath,
  slugifyWorkFilename,
} from './_lib/validate';

export const config: Config = {
  path: '/api/publish',
};

interface BlobInput {
  path: string;
  sha: string;
}

interface WorkWriteInput {
  path?: string;
  slug?: string;
  data: WorkData;
  body?: string;
}

interface PublishBody {
  commitMessage?: string;
  blobs?: BlobInput[];
  worksToWrite?: WorkWriteInput[];
  deleteWorkPaths?: string[];
  deleteImagePaths?: string[];
}

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method Not Allowed' }, { status: 405 });
  }
  const auth = authorizeApiRequest(req, { requireOriginForSession: true });
  if (!auth.ok) {
    return jsonResponse({ error: auth.error }, { status: auth.status });
  }

  let body: PublishBody;
  try {
    body = (await req.json()) as PublishBody;
  } catch {
    return jsonResponse({ error: '无效的 JSON 请求体' }, { status: 400 });
  }

  try {
    const blobs = (body.blobs ?? []).map((b) => {
      const validPath = assertValidImagePath(String(b.path ?? ''));
      const sha = String(b.sha ?? '').trim();
      if (!/^[a-f0-9]{40}$/i.test(sha)) {
        throw new Error(`无效的 Blob SHA：${sha}`);
      }
      return { path: validPath, sha };
    });

    const usedWorkPaths = new Set<string>();
    const textFiles = (body.worksToWrite ?? []).map((item, idx) => {
      if (!item || typeof item.data !== 'object' || !item.data) {
        throw new Error('作品数据结构无效');
      }
      const title = String(item.data.title ?? '').trim();
      if (!title) {
        throw new Error(`第 ${idx + 1} 项作品缺少标题`);
      }

      let targetPath = item.path
        ? assertValidWorkPath(String(item.path))
        : slugifyWorkFilename(title, String(item.slug ?? `work-${Date.now()}-${idx + 1}`));

      if (!item.path && usedWorkPaths.has(targetPath)) {
        targetPath = targetPath.replace(/\.md$/, `-${idx + 1}.md`);
      }
      assertValidWorkPath(targetPath);
      usedWorkPaths.add(targetPath);

      if (item.data.thumbnail) {
        const mapped = fromRelativeAssetPath(item.data.thumbnail);
        if (!mapped) {
          throw new Error(`非法的封面引用路径：${item.data.thumbnail}`);
        }
      }
      for (const g of item.data.gallery ?? []) {
        const mapped = fromRelativeAssetPath(g);
        if (!mapped) {
          throw new Error(`非法的组图引用路径：${g}`);
        }
      }

      const content = serializeWorkMarkdown({
        data: {
          ...item.data,
          title,
          description: String(item.data.description ?? ''),
          tech: Array.isArray(item.data.tech)
            ? item.data.tech.map((t) => String(t).trim()).filter(Boolean)
            : [],
          gallery: Array.isArray(item.data.gallery)
            ? item.data.gallery.map((g) => String(g).trim()).filter(Boolean)
            : [],
        },
        body: item.body,
      });

      return { path: targetPath, content };
    });

    const deleteWorkPaths = (body.deleteWorkPaths ?? []).map((p) => assertValidWorkPath(String(p)));
    const deleteImagePaths = (body.deleteImagePaths ?? []).map((p) =>
      assertValidImagePath(String(p)),
    );

    const deletePaths = [...new Set([...deleteWorkPaths, ...deleteImagePaths])];
    const message =
      String(body.commitMessage ?? '')
        .trim()
        .slice(0, 200) || `发布摄影作品更新 (${textFiles.length} 篇, ${blobs.length} 图)`;

    const result = await commitAtomicChanges({
      message,
      blobs,
      textFiles,
      deletePaths,
    });

    const works = textFiles.map((file) => ({
      path: file.path,
      slug: file.path
        .replace(/^src\/content\/works\//, '')
        .replace(/\.mdx?$/i, '')
        .toLowerCase(),
    }));

    return jsonResponse({ ok: true, ...result, works });
  } catch (err) {
    const message = err instanceof Error ? err.message : '提交至 GitHub 失败';
    return jsonResponse({ error: message }, { status: 400 });
  }
}
