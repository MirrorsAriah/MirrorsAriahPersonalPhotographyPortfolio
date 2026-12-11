export const MAX_IMAGE_BYTES = Math.floor(4.5 * 1024 * 1024); // 4.5 MB

const ALLOWED_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'webp', 'avif']);
const IMAGE_PATH_RE = /^src\/assets\/uploads\/[a-zA-Z0-9._-]+$/;
const WORK_PATH_RE = /^src\/content\/works\/[^/\\]+\.md$/;

export type DetectedImageFormat = 'jpeg' | 'png' | 'webp' | 'avif';

export function sanitizeUploadFilename(filename: string): string {
  const trimmed = filename.trim();
  const lastDot = trimmed.lastIndexOf('.');
  const rawBase = lastDot > 0 ? trimmed.slice(0, lastDot) : trimmed;
  const rawExt = lastDot > 0 ? trimmed.slice(lastDot + 1).toLowerCase() : 'jpg';
  const ext = ALLOWED_EXTENSIONS.has(rawExt) ? rawExt : 'jpg';

  const safeBase = rawBase
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);

  const finalBase = safeBase || `photo-${Date.now()}`;
  return `src/assets/uploads/${finalBase}.${ext}`;
}

export function assertValidImagePath(path: string): string {
  if (!IMAGE_PATH_RE.test(path) || path.includes('..')) {
    throw new Error(`非法的图片路径：${path}`);
  }
  return path;
}

export function assertValidWorkPath(path: string): string {
  if (
    !WORK_PATH_RE.test(path) ||
    path.includes('..') ||
    /[\x00-\x1f<>:"|?*]/.test(path) ||
    path !== path.trim()
  ) {
    throw new Error(`非法的作品文件路径：${path}`);
  }
  return path;
}

export function detectImageFormat(buf: Buffer): DetectedImageFormat | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'jpeg';
  }
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return 'png';
  }
  if (
    buf.length >= 12 &&
    buf.toString('ascii', 0, 4) === 'RIFF' &&
    buf.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return 'webp';
  }
  if (buf.length >= 12 && buf.toString('ascii', 4, 8) === 'ftyp') {
    const brand = buf.toString('ascii', 8, 12);
    if (brand === 'avif' || brand === 'avis' || brand === 'mif1') {
      return 'avif';
    }
  }
  return null;
}

export function decodeAndValidateImageBase64(contentBase64: string): {
  buffer: Buffer;
  format: DetectedImageFormat;
} {
  const clean = contentBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '').trim();
  if (!clean) {
    throw new Error('图片内容为空');
  }
  const buffer = Buffer.from(clean, 'base64');
  if (buffer.length === 0) {
    throw new Error('图片解码失败');
  }
  if (buffer.length > MAX_IMAGE_BYTES) {
    throw new Error('单张图片超过 4.5 MB 限制，请开启压缩或降低画质后重试');
  }
  const format = detectImageFormat(buffer);
  if (!format) {
    throw new Error('仅支持 JPEG、PNG、WebP 或 AVIF 图片格式');
  }
  return { buffer, format };
}

export function toRelativeAssetPath(repoImagePath: string): string {
  const valid = assertValidImagePath(repoImagePath);
  return `../../assets/uploads/${valid.slice('src/assets/uploads/'.length)}`;
}

export function fromRelativeAssetPath(relativePath: string): string | null {
  const normalized = relativePath.trim().replace(/\\/g, '/');
  if (!normalized.startsWith('../../assets/uploads/')) return null;
  const candidate = `src/assets/uploads/${normalized.slice('../../assets/uploads/'.length)}`;
  try {
    return assertValidImagePath(candidate);
  } catch {
    return null;
  }
}

export function slugifyWorkFilename(title: string, fallbackSlug: string): string {
  const base = title
    .trim()
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);

  const safeSlug = base || fallbackSlug.replace(/[^a-zA-Z0-9_-]/g, '') || `work-${Date.now()}`;
  return `src/content/works/${safeSlug}.md`;
}
