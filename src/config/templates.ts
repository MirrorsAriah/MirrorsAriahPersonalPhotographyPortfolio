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
  {
    id: 'wabi-paper',
    name: '宣纸枯山',
    englishName: 'Wabi Gallery',
    description:
      '东方侘寂与当代美术馆策展风：生宣纤维底纹、松烟墨字、朱砂方印与竖排题跋，配宽幅卡纸装裱与大面积留白。',
    layoutBadge: '侘寂留白 · 竖排题跋',
    preferredTheme: 'auto',
    swatches: ['#f3eee5', '#faf7f1', '#a83c2a'],
    version: '1.0',
  },
  {
    id: 'darkroom-amber',
    name: '暗房红光',
    englishName: 'Safelight Lab',
    description:
      '胶片暗房安全灯实验台：深焙暗室与红琥珀微光、显影计时器读数、三栏黑边接触印相表与红蜡笔裁切角标。',
    layoutBadge: '暗房接触表 · 等宽技术',
    preferredTheme: 'dark',
    swatches: ['#0c0706', '#1e1310', '#f0532c'],
    version: '1.0',
  },
  {
    id: 'optical-glass',
    name: '光韵玻璃',
    englishName: 'Optical Glass',
    description:
      '空间光学磨砂玻璃与棱镜极光：悬浮胶囊导航、高透毛玻璃卡片、微光折边高光与流畅圆角 Bento 画廊，支持昼夜双境。',
    layoutBadge: '磨砂玻璃 · 悬浮胶囊',
    preferredTheme: 'auto',
    swatches: ['#eef2fa', '#ffffff', '#4f46e5'],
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
