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

export interface WorkData {
  title: string;
  description: string;
  thumbnail?: string;
  gallery: string[];
  tech: string[];
  location?: string;
  exif?: WorkExif;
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
  let currentKey: string | null = null;

  for (const line of fmText.split('\n')) {
    if (!line.trim() || line.trim().startsWith('#')) continue;

    // 列表项：  - value
    const listMatch = line.match(/^\s+-\s+(.*)$/);
    if (listMatch && (currentKey === 'tech' || currentKey === 'gallery')) {
      const item = unquoteScalar(listMatch[1]);
      if (item) {
        data[currentKey].push(item);
      }
      continue;
    }

    // exif 子字段：  camera: '...'
    const nestedMatch = line.match(/^\s{2,}([a-zA-Z0-9_]+):\s*(.*)$/);
    if (nestedMatch && currentKey === 'exif') {
      const subKeyRaw = nestedMatch[1];
      const subVal = unquoteScalar(nestedMatch[2]);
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
      if (subVal && allowedExifKeys.has(subKeyRaw)) {
        const subKey = subKeyRaw as keyof WorkExif;
        hasExif = true;
        if (subKey === 'iso') {
          const num = Number(subVal);
          exif.iso = Number.isFinite(num) && /^\d+$/.test(subVal) ? num : subVal;
        } else {
          exif[subKey] = subVal;
        }
      }
      continue;
    }

    const kvMatch = line.match(/^([a-zA-Z0-9_]+):\s*(.*)$/);
    if (!kvMatch) continue;
    const key = kvMatch[1];
    const rawVal = kvMatch[2].trim();
    currentKey = key;

    if ((key === 'tech' || key === 'gallery') && rawVal === '[]') {
      data[key] = [];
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
