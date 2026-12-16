export interface WorkExifData {
  camera?: string;
  lens?: string;
  filmStock?: string;
  format?: string;
  focalLength?: string;
  aperture?: string;
  shutter?: string;
  iso?: string | number;
}

export interface WorkPhotoMetaEntry {
  src?: string;
  caption?: string;
  roll?: string;
  location?: string;
  date?: string;
  exif?: WorkExifData;
}

export interface ExifPair {
  label: string;
  value: string;
}

export interface WorkRollGroup {
  key: string;
  label: string;
  filmStock?: string;
  camera?: string;
  format?: string;
  count: number;
  frameIndices: number[];
}

export interface WorkFrameItem<TImage = unknown> {
  index: number;
  isCover: boolean;
  image: TImage;
  caption?: string;
  roll?: string;
  rollKey: string;
  rollLabel: string;
  location?: string;
  date?: string;
  exif?: WorkExifData;
  exifItems: ExifPair[];
  compactSpecs: string[];
}

export interface WorkDetailModel<TImage = unknown> {
  frames: WorkFrameItem<TImage>[];
  rollGroups: WorkRollGroup[];
  isMultiRoll: boolean;
  hasDistinctMeta: boolean;
  seriesSummary: {
    rollCount: number;
    cameras: string[];
    filmStocks: string[];
    formats: string[];
  };
}

function cleanStr(val: unknown): string | undefined {
  if (val === undefined || val === null) return undefined;
  const s = String(val).trim();
  return s || undefined;
}

function normalizeExif(raw?: WorkExifData): WorkExifData | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const out: WorkExifData = {};
  const cam = cleanStr(raw.camera);
  const lens = cleanStr(raw.lens);
  const filmStock = cleanStr(raw.filmStock);
  const format = cleanStr(raw.format);
  const focalLength = cleanStr(raw.focalLength);
  const aperture = cleanStr(raw.aperture);
  const shutter = cleanStr(raw.shutter);
  const isoRaw =
    raw.iso !== undefined && raw.iso !== null && String(raw.iso).trim() !== ''
      ? String(raw.iso).trim()
      : undefined;

  if (cam) out.camera = cam;
  if (lens) out.lens = lens;
  if (filmStock) out.filmStock = filmStock;
  if (format) out.format = format;
  if (focalLength) out.focalLength = focalLength;
  if (aperture) out.aperture = aperture;
  if (shutter) out.shutter = shutter;
  if (isoRaw) out.iso = /^\d+$/.test(isoRaw) && typeof raw.iso === 'number' ? raw.iso : isoRaw;
  return Object.keys(out).length > 0 ? out : undefined;
}

export function hasExifValues(exif?: WorkExifData): boolean {
  return Boolean(normalizeExif(exif));
}

export function formatShortDate(raw?: string): string | undefined {
  const s = cleanStr(raw);
  if (!s) return undefined;
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  return s;
}

export function formatFrameExifItems(opts: {
  location?: string;
  date?: string;
  roll?: string;
  exif?: WorkExifData;
}): ExifPair[] {
  const ex = normalizeExif(opts.exif);
  const dateDisplay = formatShortDate(opts.date);
  return [
    opts.location ? { label: '地点', value: opts.location } : null,
    dateDisplay ? { label: '日期', value: dateDisplay } : null,
    opts.roll ? { label: '来源底片', value: opts.roll } : null,
    ex?.camera ? { label: '机身', value: ex.camera } : null,
    ex?.lens ? { label: '镜头', value: ex.lens } : null,
    ex?.filmStock ? { label: '胶卷', value: ex.filmStock } : null,
    ex?.format ? { label: '画幅', value: ex.format } : null,
    ex?.focalLength ? { label: '焦段', value: ex.focalLength } : null,
    ex?.aperture ? { label: '光圈', value: ex.aperture } : null,
    ex?.shutter ? { label: '快门', value: ex.shutter } : null,
    ex?.iso !== undefined && String(ex.iso).trim() !== ''
      ? { label: 'ISO', value: `ISO ${String(ex.iso).replace(/^ISO\s*/i, '')}` }
      : null,
  ].filter((item): item is ExifPair => item !== null);
}

function normalizeBasename(raw?: string): string {
  if (!raw) return '';
  const withoutQuery = raw.split('?')[0].split('#')[0].replace(/\\/g, '/');
  const base = withoutQuery.slice(withoutQuery.lastIndexOf('/') + 1).toLowerCase();
  // Strip Astro content-hashed filename segments like `20261211-9d5a-test1.abc12345.jpg`
  return base.replace(/\.[a-f0-9]{6,}\.(?=[a-z0-9]+$)/i, '.');
}

function deriveImageBasename(img: unknown): string {
  if (!img || typeof img !== 'object') {
    return typeof img === 'string' ? normalizeBasename(img) : '';
  }
  const obj = img as Record<string, unknown>;
  if (typeof obj.fsPath === 'string') return normalizeBasename(obj.fsPath);
  if (typeof obj.src === 'string') return normalizeBasename(obj.src);
  return '';
}

function buildRollIdentity(roll?: string, exif?: WorkExifData): { key: string; label: string } {
  if (roll) {
    return { key: `roll:${roll.toLowerCase()}`, label: roll };
  }
  const film = cleanStr(exif?.filmStock);
  const fmt = cleanStr(exif?.format);
  if (film) {
    const label = fmt ? `${film} · ${fmt}` : film;
    return { key: `film:${label.toLowerCase()}`, label };
  }
  const cam = cleanStr(exif?.camera);
  const lens = cleanStr(exif?.lens);
  if (cam) {
    const label = lens ? `${cam} · ${lens}` : cam;
    return { key: `cam:${label.toLowerCase()}`, label };
  }
  if (lens) {
    return { key: `lens:${lens.toLowerCase()}`, label: lens };
  }
  return { key: 'roll:default', label: '常规画幅' };
}

function buildCompactSpecs(opts: {
  exif?: WorkExifData;
  location?: string;
  date?: string;
}): string[] {
  const ex = normalizeExif(opts.exif);
  const chips: string[] = [];
  if (ex?.camera) chips.push(ex.camera);
  if (ex?.lens) chips.push(ex.lens);
  if (ex?.filmStock) {
    chips.push(ex.format ? `${ex.filmStock} (${ex.format})` : ex.filmStock);
  } else if (ex?.format) {
    chips.push(ex.format);
  }
  const exposure = [
    ex?.focalLength,
    ex?.aperture,
    ex?.shutter,
    ex?.iso !== undefined ? `ISO ${String(ex.iso).replace(/^ISO\s*/i, '')}` : undefined,
  ]
    .filter(Boolean)
    .join(' · ');
  if (exposure) chips.push(exposure);
  if (opts.location) chips.push(opts.location);
  const shortDate = formatShortDate(opts.date);
  if (shortDate) chips.push(shortDate);
  return chips;
}

export function buildWorkDetailModel<TImage = unknown>(input: {
  title: string;
  thumbnail?: TImage;
  gallery?: readonly TImage[];
  location?: string;
  publishDate?: Date | string;
  exif?: WorkExifData;
  photoMeta?: readonly WorkPhotoMetaEntry[];
}): WorkDetailModel<TImage> {
  const images: TImage[] = [];
  if (input.thumbnail !== undefined && input.thumbnail !== null) {
    images.push(input.thumbnail);
  }
  for (const g of input.gallery ?? []) {
    if (g !== undefined && g !== null) {
      images.push(g);
    }
  }

  const rawMetaList = Array.isArray(input.photoMeta) ? input.photoMeta : [];
  const usedMetaIndices = new Set<number>();

  const findMetaForImage = (img: TImage, idx: number): WorkPhotoMetaEntry | undefined => {
    const imgBase = deriveImageBasename(img);
    if (imgBase) {
      for (let mIdx = 0; mIdx < rawMetaList.length; mIdx++) {
        if (usedMetaIndices.has(mIdx)) continue;
        const mBase = normalizeBasename(rawMetaList[mIdx]?.src);
        if (mBase && mBase === imgBase) {
          usedMetaIndices.add(mIdx);
          return rawMetaList[mIdx];
        }
      }
    }
    if (idx < rawMetaList.length && !usedMetaIndices.has(idx) && !rawMetaList[idx]?.src) {
      usedMetaIndices.add(idx);
      return rawMetaList[idx];
    }
    if (idx < rawMetaList.length && !usedMetaIndices.has(idx)) {
      usedMetaIndices.add(idx);
      return rawMetaList[idx];
    }
    return undefined;
  };

  const workExif = normalizeExif(input.exif);
  const workLocation = cleanStr(input.location);

  const rollMap = new Map<string, WorkRollGroup>();
  const camerasSet = new Set<string>();
  const filmsSet = new Set<string>();
  const formatsSet = new Set<string>();
  const signatureSet = new Set<string>();

  const frames: WorkFrameItem<TImage>[] = images.map((image, idx) => {
    const meta = findMetaForImage(image, idx);
    const frameExifRaw = normalizeExif(meta?.exif);
    // Strict anti-contamination: when a frame has its own EXIF, never inherit cover/work EXIF fields.
    const effectiveExif = frameExifRaw ?? workExif;
    const caption = cleanStr(meta?.caption);
    const roll = cleanStr(meta?.roll);
    const location = cleanStr(meta?.location) ?? workLocation;
    const date = cleanStr(meta?.date);

    const { key: rollKey, label: rollLabel } = buildRollIdentity(roll, effectiveExif);
    const exifItems = formatFrameExifItems({
      location,
      date,
      roll,
      exif: effectiveExif,
    });
    const compactSpecs = buildCompactSpecs({
      exif: effectiveExif,
      location,
      date,
    });

    if (effectiveExif?.camera) camerasSet.add(effectiveExif.camera);
    if (effectiveExif?.filmStock) filmsSet.add(effectiveExif.filmStock);
    if (effectiveExif?.format) formatsSet.add(effectiveExif.format);

    let group = rollMap.get(rollKey);
    if (!group) {
      group = {
        key: rollKey,
        label: rollLabel,
        filmStock: effectiveExif?.filmStock,
        camera: effectiveExif?.camera,
        format: effectiveExif?.format,
        count: 0,
        frameIndices: [],
      };
      rollMap.set(rollKey, group);
    }
    group.count += 1;
    group.frameIndices.push(idx);

    signatureSet.add(
      JSON.stringify({
        roll: roll ?? '',
        rollKey,
        location: location ?? '',
        date: date ?? '',
        exif: effectiveExif ?? null,
      }),
    );

    return {
      index: idx,
      isCover: idx === 0 && Boolean(input.thumbnail),
      image,
      caption,
      roll,
      rollKey,
      rollLabel,
      location,
      date,
      exif: effectiveExif,
      exifItems,
      compactSpecs,
    };
  });

  const rollGroups = Array.from(rollMap.values());
  const nonDefaultRolls = rollGroups.filter((g) => g.key !== 'roll:default');
  const isMultiRoll = rollGroups.length > 1;
  const hasDistinctMeta = signatureSet.size > 1 || frames.some((f) => Boolean(f.caption || f.roll));

  return {
    frames,
    rollGroups,
    isMultiRoll,
    hasDistinctMeta,
    seriesSummary: {
      rollCount: Math.max(rollGroups.length, nonDefaultRolls.length),
      cameras: Array.from(camerasSet),
      filmStocks: Array.from(filmsSet),
      formats: Array.from(formatsSet),
    },
  };
}
