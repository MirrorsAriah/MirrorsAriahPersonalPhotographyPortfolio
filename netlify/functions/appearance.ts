import type { Config } from '@netlify/functions';
import {
  SITE_TEMPLATES,
  getDefaultSiteAppearance,
  getTemplateMeta,
  isValidTemplateId,
  normalizeAppearanceConfig,
  type SiteAppearanceConfig,
} from '../../src/config/templates';
import { authorizeApiRequest, jsonResponse } from './_lib/auth';
import { commitAtomicChanges, fetchRepoTextFile } from './_lib/github';

const APPEARANCE_FILE_PATH = 'src/config/site-appearance.json';

export const config: Config = {
  path: '/api/appearance',
};

export default async function handler(req: Request): Promise<Response> {
  if (req.method === 'GET') {
    const auth = authorizeApiRequest(req);
    if (!auth.ok) {
      return jsonResponse({ error: auth.error }, { status: auth.status });
    }

    try {
      const raw = await fetchRepoTextFile(APPEARANCE_FILE_PATH);
      let appearance: SiteAppearanceConfig = getDefaultSiteAppearance();
      if (raw) {
        try {
          appearance = normalizeAppearanceConfig(JSON.parse(raw));
        } catch {
          appearance = getDefaultSiteAppearance();
        }
      }
      return jsonResponse({ appearance, templates: SITE_TEMPLATES });
    } catch (err) {
      const message = err instanceof Error ? err.message : '读取外观配置失败';
      return jsonResponse({ error: message }, { status: 500 });
    }
  }

  if (req.method === 'POST') {
    const auth = authorizeApiRequest(req, { requireOriginForSession: true });
    if (!auth.ok) {
      return jsonResponse({ error: auth.error }, { status: auth.status });
    }

    let body: { defaultTemplate?: unknown; allowVisitorSwitch?: unknown };
    try {
      body = (await req.json()) as { defaultTemplate?: unknown; allowVisitorSwitch?: unknown };
    } catch {
      return jsonResponse({ error: '无效的 JSON 请求体' }, { status: 400 });
    }

    if (!isValidTemplateId(body.defaultTemplate)) {
      return jsonResponse({ error: '无效的模板标识，请选择已注册的前端风格模板' }, { status: 400 });
    }

    if (body.allowVisitorSwitch !== undefined && typeof body.allowVisitorSwitch !== 'boolean') {
      return jsonResponse({ error: 'allowVisitorSwitch 必须为布尔值' }, { status: 400 });
    }

    const appearance: SiteAppearanceConfig = {
      defaultTemplate: body.defaultTemplate,
      allowVisitorSwitch: body.allowVisitorSwitch ?? true,
    };

    try {
      const meta = getTemplateMeta(appearance.defaultTemplate);
      const result = await commitAtomicChanges({
        message: `外观设置：全站默认模板设为「${meta.name}」`,
        textFiles: [
          {
            path: APPEARANCE_FILE_PATH,
            content: `${JSON.stringify(appearance, null, 2)}\n`,
          },
        ],
      });

      return jsonResponse({ ok: true, appearance, ...result });
    } catch (err) {
      const message = err instanceof Error ? err.message : '保存外观配置失败';
      return jsonResponse({ error: message }, { status: 400 });
    }
  }

  return jsonResponse({ error: 'Method Not Allowed' }, { status: 405 });
}
