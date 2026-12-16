/**
 * Cloudflare Pages Functions 适配层。
 *
 * 业务 handler 保持运行时无关的 `(req: Request) => Response` 形态；
 * 这里负责桥接 Pages 的 `onRequest(context)` 约定，并将 `context.env`
 * （Pages 环境变量与密钥）同步到 `process.env`，供共享 handler 读取配置。
 */
export interface PagesContext {
  request: Request;
  env?: Record<string, unknown>;
  params?: Record<string, string | string[]>;
  waitUntil?: (promise: Promise<unknown>) => void;
  next?: () => Promise<Response>;
}

export type PagesFunction = (context: PagesContext) => Response | Promise<Response>;
export type RequestHandler = (req: Request) => Response | Promise<Response>;

const ENV_KEYS = [
  'GITHUB_TOKEN',
  'SESSION_SECRET',
  'ADMIN_USERNAME',
  'ADMIN_PASSWORD',
  'GITHUB_OAUTH_CLIENT_ID',
  'GITHUB_OAUTH_CLIENT_SECRET',
  'ALLOWED_GITHUB_USERS',
  'SITE_API_KEY',
  'GITHUB_REPO',
  'GITHUB_BRANCH',
] as const;

function syncProcessEnv(env: PagesContext['env']): void {
  if (!env) return;
  for (const key of ENV_KEYS) {
    const value = env[key];
    if (typeof value !== 'string' || value.length === 0) continue;
    try {
      process.env[key] = value;
    } catch {
      // 某些运行时下 `process.env` 只读；开启 nodejs_compat 且兼容日期
      // 不早于 2025-04-01 时，Pages 会自动将绑定变量填充到 `process.env`。
    }
  }
}

export function toPagesFunction(handler: RequestHandler): PagesFunction {
  return async (context) => {
    syncProcessEnv(context.env);
    return handler(context.request);
  };
}
