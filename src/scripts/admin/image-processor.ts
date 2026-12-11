import { parse as parseExif } from 'exifr';

export type CompressionPreset = '2400' | '3200' | 'original';

export interface ExtractedExif {
  camera?: string;
  lens?: string;
  filmStock?: string;
  format?: string;
  focalLength?: string;
  aperture?: string;
  shutter?: string;
  iso?: string;
  shootDate?: string;
}

export interface ProcessedImage {
  contentBase64: string;
  filename: string;
  mimeType: string;
  width: number;
  height: number;
  originalBytes: number;
  processedBytes: number;
  previewUrl: string;
  exif: ExtractedExif;
  autoCompressedFallback?: boolean;
}

const MAX_DIRECT_BYTES = Math.floor(4.5 * 1024 * 1024);

export function toLocalDateTimeInput(date: Date): string {
  if (Number.isNaN(date.getTime())) return toLocalDateTimeInput(new Date());
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function localDateTimeToIso(localValue: string): string {
  const date = localValue ? new Date(localValue) : new Date();
  if (Number.isNaN(date.getTime())) return new Date().toISOString();
  const offsetMin = -date.getTimezoneOffset();
  const sign = offsetMin >= 0 ? '+' : '-';
  const abs = Math.abs(offsetMin);
  const pad = (n: number) => String(n).padStart(2, '0');
  const tz = `${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.000${tz}`;
}

export function isoToLocalDateTimeInput(isoValue: string): string {
  const parsed = new Date(isoValue);
  if (Number.isNaN(parsed.getTime())) return toLocalDateTimeInput(new Date());
  return toLocalDateTimeInput(parsed);
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function buildUploadFilename(originalName: string, ext: string): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const datePart = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`;
  const randPart = Math.random().toString(36).slice(2, 6);
  const dot = originalName.lastIndexOf('.');
  const rawStem = dot > 0 ? originalName.slice(0, dot) : originalName;
  const asciiStem = rawStem
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase()
    .slice(0, 32);
  const stem = asciiStem || 'photo';
  return `${datePart}-${randPart}-${stem}.${ext}`;
}

export function titleFromFilename(filename: string): string {
  const dot = filename.lastIndexOf('.');
  const stem = dot > 0 ? filename.slice(0, dot) : filename;
  const clean = stem.replace(/[_-]+/g, ' ').trim();
  if (/^(IMG|DSC|DSCF|PXL|_DSC|P\d+|MVIMG)/i.test(clean)) {
    return '';
  }
  return clean;
}

function formatShutter(val: unknown): string | undefined {
  const num = Number(val);
  if (!Number.isFinite(num) || num <= 0) return undefined;
  if (num >= 1) {
    return `${Number(num.toFixed(1))}s`;
  }
  const denom = Math.round(1 / num);
  return `1/${denom}s`;
}

function formatCamera(make?: unknown, model?: unknown): string | undefined {
  const makeStr = typeof make === 'string' ? make.trim() : '';
  const modelStr = typeof model === 'string' ? model.trim() : '';
  if (!makeStr && !modelStr) return undefined;
  if (!makeStr) return modelStr;
  if (!modelStr) return makeStr;
  if (modelStr.toLowerCase().startsWith(makeStr.toLowerCase())) return modelStr;
  return `${makeStr} ${modelStr}`;
}

export async function parseExifMetadata(file: File): Promise<ExtractedExif> {
  try {
    const raw = (await parseExif(file, {
      pick: [
        'DateTimeOriginal',
        'CreateDate',
        'Make',
        'Model',
        'LensModel',
        'FocalLength',
        'FNumber',
        'ExposureTime',
        'ISO',
      ],
    })) as Record<string, unknown> | undefined;

    if (!raw) return {};

    const camera = formatCamera(raw.Make, raw.Model);
    const lens =
      typeof raw.LensModel === 'string' && raw.LensModel.trim() ? raw.LensModel.trim() : undefined;

    const focalNum = Number(raw.FocalLength);
    const focalLength =
      Number.isFinite(focalNum) && focalNum > 0 ? `${Number(focalNum.toFixed(1))}mm` : undefined;

    const fNum = Number(raw.FNumber);
    const aperture = Number.isFinite(fNum) && fNum > 0 ? `f/${Number(fNum.toFixed(1))}` : undefined;

    const shutter = formatShutter(raw.ExposureTime);

    const isoNum = Number(raw.ISO);
    const iso = Number.isFinite(isoNum) && isoNum > 0 ? String(Math.round(isoNum)) : undefined;

    const rawDate = raw.DateTimeOriginal ?? raw.CreateDate;
    let shootDate: string | undefined;
    if (rawDate instanceof Date && !Number.isNaN(rawDate.getTime())) {
      shootDate = toLocalDateTimeInput(rawDate);
    } else if (typeof rawDate === 'string' && rawDate.trim()) {
      const parsed = new Date(rawDate);
      if (!Number.isNaN(parsed.getTime())) {
        shootDate = toLocalDateTimeInput(parsed);
      }
    }

    return { camera, lens, focalLength, aperture, shutter, iso, shootDate };
  } catch {
    return {};
  }
}

async function decodeImageDimensions(file: File): Promise<{
  width: number;
  height: number;
  drawToCanvas: (canvas: HTMLCanvasElement, targetW: number, targetH: number) => void;
  dispose: () => void;
}> {
  if ('createImageBitmap' in window) {
    const bitmap = await createImageBitmap(file);
    return {
      width: bitmap.width,
      height: bitmap.height,
      drawToCanvas: (canvas, targetW, targetH) => {
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('无法创建 Canvas 2D 上下文');
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(bitmap, 0, 0, targetW, targetH);
      },
      dispose: () => bitmap.close(),
    };
  }

  const url = URL.createObjectURL(file);
  const img = new Image();
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('无法解码图片文件'));
    img.src = url;
  });

  return {
    width: img.naturalWidth,
    height: img.naturalHeight,
    drawToCanvas: (canvas, targetW, targetH) => {
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('无法创建 Canvas 2D 上下文');
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, targetW, targetH);
    },
    dispose: () => URL.revokeObjectURL(url),
  };
}

function arrayBufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function extFromMime(mime: string, originalName: string): string {
  if (mime === 'image/png') return 'png';
  if (mime === 'image/webp') return 'webp';
  if (mime === 'image/avif') return 'avif';
  if (mime === 'image/jpeg') return 'jpg';
  const dot = originalName.lastIndexOf('.');
  return dot > 0 ? originalName.slice(dot + 1).toLowerCase() : 'jpg';
}

export async function processPhotoFile(
  file: File,
  preset: CompressionPreset = '2400',
): Promise<ProcessedImage> {
  const exif = await parseExifMetadata(file);
  const decoded = await decodeImageDimensions(file);

  try {
    const supportedDirectTypes = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/avif']);

    if (
      preset === 'original' &&
      file.size <= MAX_DIRECT_BYTES &&
      supportedDirectTypes.has(file.type)
    ) {
      const buf = await file.arrayBuffer();
      const ext = extFromMime(file.type, file.name);
      return {
        contentBase64: arrayBufferToBase64(buf),
        filename: buildUploadFilename(file.name, ext),
        mimeType: file.type,
        width: decoded.width,
        height: decoded.height,
        originalBytes: file.size,
        processedBytes: file.size,
        previewUrl: URL.createObjectURL(file),
        exif,
      };
    }

    const autoFallback = preset === 'original' && file.size > MAX_DIRECT_BYTES;
    const maxEdge = preset === '3200' || autoFallback ? 3200 : 2400;
    const scale = Math.min(1, maxEdge / Math.max(decoded.width, decoded.height));
    const targetW = Math.max(1, Math.round(decoded.width * scale));
    const targetH = Math.max(1, Math.round(decoded.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    decoded.drawToCanvas(canvas, targetW, targetH);

    const encodeJpeg = (quality: number) =>
      new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (blob) => (blob ? resolve(blob) : reject(new Error('图片压缩导出失败'))),
          'image/jpeg',
          quality,
        );
      });

    let blob = await encodeJpeg(0.88);
    if (blob.size > MAX_DIRECT_BYTES) {
      blob = await encodeJpeg(0.78);
    }

    const buf = await blob.arrayBuffer();
    return {
      contentBase64: arrayBufferToBase64(buf),
      filename: buildUploadFilename(file.name, 'jpg'),
      mimeType: 'image/jpeg',
      width: targetW,
      height: targetH,
      originalBytes: file.size,
      processedBytes: blob.size,
      previewUrl: URL.createObjectURL(blob),
      exif,
      autoCompressedFallback: autoFallback,
    };
  } finally {
    decoded.dispose();
  }
}
