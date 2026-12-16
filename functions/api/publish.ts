import type { Config } from '@netlify/functions';
import { authorizeApiRequest, jsonResponse } from './_lib/auth';
import {
  serializeWorkMarkdown,
  type WorkData,
  type WorkExif,
  type WorkPhotoMeta,
} from './_lib/frontmatter';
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

interface WorkPhotoInput {
  src?: string;
  caption?: string;
  roll?: string;
  location?: string;
  date?: string;
  exif?: WorkExif;
}

interface WorkWriteInput {
  path?: string;
  slug?: string;
  data: WorkData & { photos?: WorkPhotoInput[] };
  body?: string;
}

function cleanExifInput(raw?: WorkExif): WorkExif | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const out: WorkExif = {};
  for (const key of [
    'camera',
    'lens',
    'filmStock',
    'format',
    'focalLength',
    'aperture',
    'shutter',
  ] as const) {
    const val = raw[key];
    if (val !== undefined && String(val).trim()) {
      out[key] = String(val).trim();
    }
  }
  if (raw.iso !== undefined && String(raw.iso).trim()) {
    const s = String(raw.iso).trim();
    const num = Number(s);
    out.iso = /^\d+$/.test(s) && Number.isFinite(num) ? num : s;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function sanitizePhotoMetaItem(raw: WorkPhotoMeta, label = '组图元数据'): WorkPhotoMeta | null {
  if (!raw || typeof raw !== 'object') return null;
  const out: WorkPhotoMeta = {};
  if (typeof raw.src === 'string' && raw.src.trim()) {
    const mapped = fromRelativeAssetPath(raw.src);
    if (!mapped) {
      throw new Error(`非法的${label}引用路径：${raw.src}`);
    }
    out.src = raw.src.trim();
  }
  if (typeof raw.caption === 'string' && raw.caption.trim()) out.caption = raw.caption.trim();
  if (typeof raw.roll === 'string' && raw.roll.trim()) out.roll = raw.roll.trim();
  if (typeof raw.location === 'string' && raw.location.trim()) out.location = raw.location.trim();
  if (typeof raw.date === 'string' && raw.date.trim()) out.date = raw.date.trim();
  const cleanExif = cleanExifInput(raw.exif);
  if (cleanExif) out.exif = cleanExif;
  return Object.keys(out).length > 0 ? out : null;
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

      let thumbnail = item.data.thumbnail ? String(item.data.thumbnail).trim() : undefined;
      let gallery = Array.isArray(item.data.gallery)
        ? item.data.gallery.map((g) => String(g).trim()).filter(Boolean)
        : [];
      let rawPhotoMeta: WorkPhotoMeta[] = Array.isArray(item.data.photoMeta)
        ? item.data.photoMeta
        : [];

      // Ergonomic album shorthand: allow callers (e.g. Film Archive) to pass `data.photos`
      // directly with per-photo metadata when `thumbnail`/`gallery` are not specified.
      if (Array.isArray(item.data.photos) && item.data.photos.length > 0) {
        const validPhotos = item.data.photos.filter(
          (p) => p && typeof p.src === 'string' && p.src.trim(),
        );
        if (validPhotos.length > 0) {
          if (!thumbnail) {
            thumbnail = String(validPhotos[0].src).trim();
          }
          if (gallery.length === 0 && validPhotos.length > 1) {
            gallery = validPhotos.slice(1).map((p) => String(p.src).trim());
          }
          if (rawPhotoMeta.length === 0) {
            rawPhotoMeta = validPhotos.map((p) => ({
              src: p.src,
              caption: p.caption,
              roll: p.roll,
              location: p.location,
              date: p.date,
              exif: p.exif,
            }));
          }
        }
      }

      if (thumbnail) {
        const mapped = fromRelativeAssetPath(thumbnail);
        if (!mapped) {
          throw new Error(`非法的封面引用路径：${thumbnail}`);
        }
      }
      for (const g of gallery) {
        const mapped = fromRelativeAssetPath(g);
        if (!mapped) {
          throw new Error(`非法的组图引用路径：${g}`);
        }
      }

      const photoMeta = rawPhotoMeta
        .map((m) => sanitizePhotoMetaItem(m))
        .filter((m): m is WorkPhotoMeta => m !== null);

      const content = serializeWorkMarkdown({
        data: {
          ...item.data,
          title,
          description: String(item.data.description ?? ''),
          thumbnail,
          tech: Array.isArray(item.data.tech)
            ? item.data.tech.map((t) => String(t).trim()).filter(Boolean)
            : [],
          gallery,
          exif: cleanExifInput(item.data.exif),
          photoMeta: photoMeta.length > 0 ? photoMeta : undefined,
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
