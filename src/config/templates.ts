import appearanceJson from './site-appearance.json';

export type TemplatePreferredTheme = 'auto' | 'light' | 'dark';

export interface SiteTemplateMeta {
  /** Stable identifier written to `<html data-style="...">` and `site-appearance.json`. */
  id: string;
  /** Chinese display name shown in the switcher and admin panel. */
  name: string;
  /** Short English label shown alongside the Chinese name. */
  englishName: string;
  /** Brief description of the template's layout and visual mood. */
  description: string;
  /** Compact badge highlighting layout / typographic characteristics. */
  layoutBadge: string;
  /** Optional color-mode preference when the visitor has not explicitly chosen light/dark. */
  preferredTheme: TemplatePreferredTheme;
  /** Three preview swatch colors: [background, surface, accent]. */
  swatches: readonly [string, string, string];
  /** Template version string. */
  version: string;
}

export interface SiteAppearanceConfig {
  defaultTemplate: SiteTemplateId;
  allowVisitorSwitch: boolean;
}

/**
 * Site frontend template registry.
 *
 * How to add a new template in 2 steps:
 * 1. Add `src/styles/templates/<id>.css` scoped under `:root[data-style='<id>']`
 *    and import it in `src/layouts/BaseLayout.astro` right after `templates/index.css`.
 * 2. Append its metadata object to `SITE_TEMPLATES` below.
 *
 * The zero-flicker boot script, header hot-switcher, `?style=<id>` preview links,
 * `/admin/` appearance panel, and `/api/appearance` validation pick it up automatically.
 */
export const SITE_TEMPLATES = [
  {
    id: 'editorial',
    name: '杂志画册',
    englishName: 'Editorial',
    description:
      '暖白纸底、赤陶点缀与 Fraunces 衬线大字，搭配非对称杂志作品网格、跑马灯与自定义圆点光标。',
    layoutBadge: '非对称网格 · 衬线',
    preferredTheme: 'auto',
    swatches: ['#fcfbfa', '#f2efea', '#b65c36'],
    version: '1.0',
  },
  {
    id: 'skeuomorphic',
    name: '拟物暗箱',
    englishName: 'Camera Craft',
    description:
      '拉丝金属相机机顶板、35mm 齿孔胶片带、机械计数窗、复古测光表 EXIF 舱与手工装裱相纸展板，支持明暗双材质。',
    layoutBadge: '实体相纸 · 机械拟物',
    preferredTheme: 'auto',
    swatches: ['#e4ddd1', '#f6f2e9', '#b84b24'],
    version: '1.0',
  },
  {
    id: 'blue-hour',
    name: '蓝调放映',
    englishName: 'Blue Hour',
    description:
      '全屏展映精选照片，用缩略图或左右滑动切换。海蓝与月白衬托原片，作品页并排呈现照片与拍摄手记。',
    layoutBadge: '全屏展映 · 无衬线',
    preferredTheme: 'auto',
    swatches: ['#09141f', '#eef5fa', '#80e1ff'],
    version: '1.0',
  },
  {
    id: 'swiss-grid',
    name: '瑞士网格',
    englishName: 'Swiss Grid',
    description:
      '国际主义排版风格：墨线切分的模数网格、等宽编号索引与单一信号黄色块。零圆角、零阴影、零模糊，悬停整格反色。',
    layoutBadge: '模数网格 · 等宽编号',
    preferredTheme: 'auto',
    swatches: ['#f4f4f0', '#111111', '#ffd500'],
    version: '1.0',
  },
] as const satisfies readonly SiteTemplateMeta[];

export type SiteTemplateId = (typeof SITE_TEMPLATES)[number]['id'];

export const SITE_TEMPLATE_IDS: readonly SiteTemplateId[] = SITE_TEMPLATES.map((item) => item.id);

export const FALLBACK_TEMPLATE_ID: SiteTemplateId = SITE_TEMPLATES[0].id;

export function isValidTemplateId(value: unknown): value is SiteTemplateId {
  return typeof value === 'string' && SITE_TEMPLATE_IDS.includes(value.trim() as SiteTemplateId);
}

export function resolveTemplateId(
  candidate: unknown,
  fallback: SiteTemplateId = FALLBACK_TEMPLATE_ID,
): SiteTemplateId {
  if (typeof candidate === 'string') {
    const trimmed = candidate.trim();
    if (isValidTemplateId(trimmed)) {
      return trimmed;
    }
  }
  return fallback;
}

export function getTemplateMeta(id: unknown): SiteTemplateMeta {
  const resolved = resolveTemplateId(id);
  return SITE_TEMPLATES.find((item) => item.id === resolved) ?? SITE_TEMPLATES[0];
}

export function normalizeAppearanceConfig(raw: unknown): SiteAppearanceConfig {
  const input = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    defaultTemplate: resolveTemplateId(input.defaultTemplate, FALLBACK_TEMPLATE_ID),
    allowVisitorSwitch:
      typeof input.allowVisitorSwitch === 'boolean' ? input.allowVisitorSwitch : true,
  };
}

export function getDefaultSiteAppearance(): SiteAppearanceConfig {
  return normalizeAppearanceConfig(appearanceJson);
}
