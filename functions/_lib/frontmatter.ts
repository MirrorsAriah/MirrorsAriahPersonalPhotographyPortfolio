export interface WorkExif {
  camera?: string;
  lens?: string;
  filmStock?: string;
  format?: string;
  focalLength?: string;
  aperture?: string;
  shutter?: string;
  iso?: string | number;
}

export interface WorkPhotoMeta {
  src?: string;
  caption?: string;
  roll?: string;
  location?: string;
  date?: string;
  exif?: WorkExif;
}

export interface WorkData {
  title: string;
  description: string;
  thumbnail?: string;
  gallery: string[];
  tech: string[];
  location?: string;
  exif?: WorkExif;
  photoMeta?: WorkPhotoMeta[];
  order?: number;
  publishDate: string;
  link?: string;
  repo?: string;
}

export interface ParsedWorkFile {
  data: WorkData;
  body: string;
}

function unquoteScalar(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length >= 2 && trimmed.startsWith("'") && trimmed.endsWith("'")) {
    return trimmed.slice(1, -1).replace(/''/g, "'");
  }
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return trimmed.slice(1, -1).replace(/\\"/g, '"').replace(/\\n/g, '\n').replace(/\\\\/g, '\\');
  }
  return trimmed;
}

function yamlQuote(value: string): string {
  const clean = value.replace(/\r?\n/g, ' ').trim();
  return `'${clean.replace(/'/g, "''")}'`;
}

export function parseWorkMarkdown(raw: string): ParsedWorkFile {
  const normalized = raw.replace(/\r\n/g, '\n');
  const match = normalized.match(/^---\n([\s\S]*?)\n---(?:\n([\s\S]*))?$/);
  if (!match) {
    return {
      data: {
        title: '',
        description: '',
        gallery: [],
        tech: [],
        publishDate: new Date().toISOString(),
      },
      body: normalized.trim(),
    };
  }

  const fmText = match[1];
  const body = (match[2] ?? '').trim();

  const data: WorkData = {
    title: '',
    description: '',
    gallery: [],
    tech: [],
    publishDate: new Date().toISOString(),
  };
  const exif: WorkExif = {};
  let hasExif = false;
  const photoMeta: WorkPhotoMeta[] = [];
  let currentMeta: WorkPhotoMeta | null = null;
  let metaExifIndent = -1;
  let currentKey: string | null = null;

  const allowedExifKeys = new Set([
    'camera',
    'lens',
    'filmStock',
    'format',
    'focalLength',
    'aperture',
    'shutter',
    'iso',
  ]);

  const applyExifField = (targetExif: WorkExif, subKeyRaw: string, subVal: string): boolean => {
    if (!subVal || !allowedExifKeys.has(subKeyRaw)) return false;
    const subKey = subKeyRaw as keyof WorkExif;
    if (subKey === 'iso') {
      const num = Number(subVal);
      targetExif.iso = Number.isFinite(num) && /^\d+$/.test(subVal) ? num : subVal;
    } else {
      targetExif[subKey] = subVal;
    }
    return true;
  };

  for (const line of fmText.split('\n')) {
    if (!line.trim() || line.trim().startsWith('#')) continue;

    // 列表项：  - value 或 photoMeta 中的   - src: '...'
    const listMatch = line.match(/^(\s+)-\s+(.*)$/);
    if (listMatch) {
      if (currentKey === 'tech' || currentKey === 'gallery') {
        const item = unquoteScalar(listMatch[2]);
        if (item) {
          data[currentKey].push(item);
        }
        continue;
      }
      if (currentKey === 'photoMeta') {
        metaExifIndent = -1;
        currentMeta = {};
        photoMeta.push(currentMeta);
        const inlineKv = listMatch[2].match(/^([a-zA-Z0-9_]+):\s*(.*)$/);
        if (inlineKv) {
          const ik = inlineKv[1];
          const iv = inlineKv[2].trim();
          if (ik === 'exif') {
            metaExifIndent = listMatch[1].length + 2;
            currentMeta.exif = {};
          } else if (iv) {
            const val = unquoteScalar(iv);
            if (
              ik === 'src' ||
              ik === 'caption' ||
              ik === 'roll' ||
              ik === 'location' ||
              ik === 'date'
            ) {
              currentMeta[ik] = val;
            }
          }
        }
        continue;
      }
    }

    // photoMeta 子字段 / 嵌套 exif
    const nestedMatch = line.match(/^(\s{2,})([a-zA-Z0-9_]+):\s*(.*)$/);
    if (nestedMatch && currentKey === 'photoMeta' && currentMeta) {
      const indent = nestedMatch[1].length;
      const subKeyRaw = nestedMatch[2];
      const rawSubVal = nestedMatch[3].trim();
      if (metaExifIndent >= 0 && indent > metaExifIndent && currentMeta.exif) {
        if (rawSubVal) {
          applyExifField(currentMeta.exif, subKeyRaw, unquoteScalar(rawSubVal));
        }
        continue;
      }
      metaExifIndent = -1;
      if (subKeyRaw === 'exif') {
        metaExifIndent = indent;
        currentMeta.exif ??= {};
      } else if (
        rawSubVal &&
        (subKeyRaw === 'src' ||
          subKeyRaw === 'caption' ||
          subKeyRaw === 'roll' ||
          subKeyRaw === 'location' ||
          subKeyRaw === 'date')
      ) {
        currentMeta[subKeyRaw] = unquoteScalar(rawSubVal);
      }
      continue;
    }

    // exif 子字段：  camera: '...'
    if (nestedMatch && currentKey === 'exif') {
      const subKeyRaw = nestedMatch[2];
      const subVal = unquoteScalar(nestedMatch[3]);
      if (applyExifField(exif, subKeyRaw, subVal)) {
        hasExif = true;
      }
      continue;
    }

    const kvMatch = line.match(/^([a-zA-Z0-9_]+):\s*(.*)$/);
    if (!kvMatch) continue;
    const key = kvMatch[1];
    const rawVal = kvMatch[2].trim();
    currentKey = key;
    currentMeta = null;
    metaExifIndent = -1;

    if ((key === 'tech' || key === 'gallery') && rawVal === '[]') {
      data[key] = [];
      continue;
    }
    if (key === 'photoMeta' && rawVal === '[]') {
      continue;
    }
    if (!rawVal) continue;

    const val = unquoteScalar(rawVal);
    switch (key) {
      case 'title':
        data.title = val;
        break;
      case 'description':
        data.description = val;
        break;
      case 'thumbnail':
        data.thumbnail = val;
        break;
      case 'location':
        data.location = val;
        break;
      case 'publishDate':
        data.publishDate = val;
        break;
      case 'link':
        data.link = val;
        break;
      case 'repo':
        data.repo = val;
        break;
      case 'order': {
        const parsed = Number(val);
        if (Number.isFinite(parsed)) data.order = parsed;
        break;
      }
      default:
        break;
    }
  }

  if (hasExif) {
    data.exif = exif;
  }

  const cleanedMeta = photoMeta
    .map((m) => {
      const out: WorkPhotoMeta = {};
      if (m.src?.trim()) out.src = m.src.trim();
      if (m.caption?.trim()) out.caption = m.caption.trim();
      if (m.roll?.trim()) out.roll = m.roll.trim();
      if (m.location?.trim()) out.location = m.location.trim();
      if (m.date?.trim()) out.date = m.date.trim();
      if (m.exif && Object.keys(m.exif).length > 0) out.exif = m.exif;
      return out;
    })
    .filter((m) => Object.keys(m).length > 0);
  if (cleanedMeta.length > 0) {
    data.photoMeta = cleanedMeta;
  }

  return { data, body };
}

export function serializeWorkMarkdown(input: { data: WorkData; body?: string }): string {
  const { data } = input;
  const lines: string[] = ['---'];

  lines.push(`title: ${yamlQuote(data.title || '未命名作品')}`);
  lines.push(`description: ${yamlQuote(data.description || '')}`);

  if (data.thumbnail?.trim()) {
    lines.push(`thumbnail: ${data.thumbnail.trim()}`);
  }

  const gallery = (data.gallery ?? []).map((item) => item.trim()).filter(Boolean);
  if (gallery.length > 0) {
    lines.push('gallery:');
    for (const item of gallery) {
      lines.push(`  - ${item}`);
    }
  }

  const tech = (data.tech ?? []).map((item) => item.trim()).filter(Boolean);
  if (tech.length > 0) {
    lines.push('tech:');
    for (const item of tech) {
      lines.push(`  - ${yamlQuote(item)}`);
    }
  } else {
    lines.push('tech: []');
  }

  if (data.location?.trim()) {
    lines.push(`location: ${yamlQuote(data.location)}`);
  }

  if (data.exif) {
    const exifEntries: [keyof WorkExif, string | number | undefined][] = [
      ['camera', data.exif.camera],
      ['lens', data.exif.lens],
      ['filmStock', data.exif.filmStock],
      ['format', data.exif.format],
      ['focalLength', data.exif.focalLength],
      ['aperture', data.exif.aperture],
      ['shutter', data.exif.shutter],
      ['iso', data.exif.iso],
    ];
    const nonEmpty = exifEntries.filter(([, v]) => v !== undefined && String(v).trim() !== '');
    if (nonEmpty.length > 0) {
      lines.push('exif:');
      for (const [k, v] of nonEmpty) {
        if (k === 'iso' && typeof v === 'number' && Number.isFinite(v)) {
          lines.push(`  iso: ${Math.round(v)}`);
        } else {
          lines.push(`  ${k}: ${yamlQuote(String(v))}`);
        }
      }
    }
  }

  if (Array.isArray(data.photoMeta) && data.photoMeta.length > 0) {
    const validMeta = data.photoMeta.filter(
      (m) =>
        m &&
        (m.src?.trim() ||
          m.caption?.trim() ||
          m.roll?.trim() ||
          m.location?.trim() ||
          m.date?.trim() ||
          (m.exif &&
            Object.values(m.exif).some((v) => v !== undefined && String(v).trim() !== ''))),
    );
    if (validMeta.length > 0) {
      lines.push('photoMeta:');
      for (const m of validMeta) {
        let opened = false;
        const pushMetaScalar = (k: string, v: string | undefined, unquoted = false) => {
          const s = v?.trim();
          if (!s) return;
          const prefix = opened ? '    ' : '  - ';
          opened = true;
          lines.push(`${prefix}${k}: ${unquoted ? s : yamlQuote(s)}`);
        };
        pushMetaScalar('src', m.src, true);
        pushMetaScalar('caption', m.caption);
        pushMetaScalar('roll', m.roll);
        pushMetaScalar('location', m.location);
        pushMetaScalar('date', m.date);
        if (m.exif) {
          const exEntries: [keyof WorkExif, string | number | undefined][] = [
            ['camera', m.exif.camera],
            ['lens', m.exif.lens],
            ['filmStock', m.exif.filmStock],
            ['format', m.exif.format],
            ['focalLength', m.exif.focalLength],
            ['aperture', m.exif.aperture],
            ['shutter', m.exif.shutter],
            ['iso', m.exif.iso],
          ];
          const nonEmptyEx = exEntries.filter(
            ([, v]) => v !== undefined && String(v).trim() !== '',
          );
          if (nonEmptyEx.length > 0) {
            lines.push(`${opened ? '    ' : '  - '}exif:`);
            opened = true;
            for (const [k, v] of nonEmptyEx) {
              if (k === 'iso' && typeof v === 'number' && Number.isFinite(v)) {
                lines.push(`      iso: ${Math.round(v)}`);
              } else {
                lines.push(`      ${k}: ${yamlQuote(String(v))}`);
              }
            }
          }
        }
      }
    }
  }

  if (data.link?.trim()) {
    lines.push(`link: ${yamlQuote(data.link)}`);
  }
  if (data.repo?.trim()) {
    lines.push(`repo: ${yamlQuote(data.repo)}`);
  }

  if (typeof data.order === 'number' && Number.isFinite(data.order)) {
    lines.push(`order: ${Math.round(data.order)}`);
  }

  const dateStr = data.publishDate?.trim() || new Date().toISOString();
  const parsedDate = new Date(dateStr);
  const validDate = Number.isNaN(parsedDate.getTime()) ? new Date().toISOString() : dateStr;
  lines.push(`publishDate: ${validDate}`);

  lines.push('---');

  const body = input.body?.trim();
  if (body) {
    return `${lines.join('\n')}\n\n${body}\n`;
  }
  return `${lines.join('\n')}\n`;
}
