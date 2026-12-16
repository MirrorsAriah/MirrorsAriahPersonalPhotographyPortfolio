# 梦地秘境 · MirrorsAriah 个人摄影作品集

基于 Astro 构建的个人摄影与快门札记站点，记录无人之境、城市风光、海岛黄昏与胶片光影。

## 站点结构

- **主页（`/`）**：个人摄影宣言、杂志感作品拼接网格（支持灯箱预览与跳转详情）、最新快门札记与联络方式。
- **关于（`/about/`）**：创作理念、拍摄方式与个人简介。
- **作品（`/works/`）**：完整摄影作品集与单张作品详情页。
- **博客（`/blog/`）**：快门前后的摄影手记、标签归档、RSS 订阅（`/rss.xml`）与 Giscus 评论。
- **搜索（`/search/`）**：基于 Pagefind 的构建期全站离线检索。

## 本地开发与校验

需要 Node.js `>= 22.12.0`：

```bash
npm install
npm run dev          # 启动本地开发服务器
npm run format       # 使用 Prettier 统一代码格式
npm run check        # 运行 astro check 类型检查
npm run build        # 构建静态站点并生成 Pagefind 搜索索引
npm run preview      # 本地预览构建产物（含站内搜索）
```

## 内容发布说明

- **摄影作品（推荐 `/admin/` 摄影工作台）**：支持拖入批量上传、浏览器端自动压缩并剥离 GPS 隐私、自动读取 EXIF 参数、单张独立发布或合并为一组作品，并将本批修改合并为单次 Git Commit 推送上线；也可在 `src/content/works/` 下手动维护 Markdown（图片放于 `src/assets/uploads/`）。
- **快门札记**：在 `src/content/blog/` 下本地新建或编辑 Markdown / MDX 文件并推送到 GitHub，支持标签、草稿开关（`draft: true`）与中文阅读时长统计。
- **站点配置**：标题、简介、联系邮箱、社交链接、导航与 Giscus 评论配置均集中在 `src/consts.ts`。

## 新版摄影工作台配置（`/admin/`）

工作台由 Cloudflare Pages Functions（`functions/`）驱动，需在 Cloudflare 后台 **Pages 项目 → Settings → Variables and Secrets** 配置以下环境变量（敏感项选择 Secret 类型）后重新部署即可启用：

| 变量名                       | 必填 | 说明                                                                                  |
| :--------------------------- | :--: | :------------------------------------------------------------------------------------ |
| `GITHUB_TOKEN`               |  是  | GitHub Fine-grained PAT，仅需授予当前仓库 `Contents: Read and write` 权限             |
| `SESSION_SECRET`             |  是  | 随机高强度密钥（建议 32 位以上），用于 HMAC-SHA256 签名登录会话 Cookie                |
| `ADMIN_USERNAME`             |  否  | 账密登录用户名，默认 `MirrorsAriah`                                                   |
| `ADMIN_PASSWORD`             | 选一 | 账密登录密码（设置后即开启账号密码登录）                                              |
| `GITHUB_OAUTH_CLIENT_ID`     | 选一 | GitHub OAuth App 的 Client ID（设置后即开启 GitHub 登录）                             |
| `GITHUB_OAUTH_CLIENT_SECRET` | 选一 | GitHub OAuth App 的 Client Secret                                                     |
| `ALLOWED_GITHUB_USERS`       |  否  | 允许通过 GitHub OAuth 登录的用户名白名单（逗号分隔），默认 `MirrorsAriah`             |
| `SITE_API_KEY`               |  否  | 外部客户端直传密钥（如与「底片档案馆」联动时使用，通过 `Authorization: Bearer` 鉴权） |
| `GITHUB_REPO`                |  否  | 目标仓库 `owner/repo`，默认 `MirrorsAriah/MirrorsAriahPersonalPhotographyPortfolio`   |
| `GITHUB_BRANCH`              |  否  | 目标分支，默认 `main`                                                                 |

若启用 GitHub 账号登录，请在 GitHub **Developer settings → OAuth Apps** 中新建应用，将 **Authorization callback URL** 设为：

```text
https://dreamland-photography.pages.dev/api/oauth/github/callback
```

## 部署说明

站点托管于 Cloudflare Pages（<https://dreamland-photography.pages.dev/>）。推送到 GitHub `main` 分支后：

- **Cloudflare Pages** 会自动拉取仓库并执行构建（Node 版本由 `.nvmrc` 指定为 `22`），构建命令为 `npm run build`、输出目录为 `dist`，同时自动部署 `functions/` 下的 Pages Functions（`functions/api/**` 映射为 `/api/**` 接口）；
- 在 Pages 项目 **Settings → Runtime（Functions）→ Compatibility flags** 中为 Production 与 Preview 添加 `nodejs_compat`，以启用 `node:crypto`、`Buffer` 与 `process.env` 支持；
- `public/_routes.json` 将 Functions 的作用范围限定在 `/api/*`，其余静态资源请求不占用 Functions 调用额度；`public/_headers` 为 `/admin/*` 设置 `X-Robots-Tag: noindex` 等安全响应头；
- **GitHub Actions CI**（`.github/workflows/ci.yml`）会同步运行格式校验、类型检查与静态构建；
- **本地验证 Functions**：先执行 `npm run build`，再运行 `npx wrangler pages dev dist --compatibility-flags=nodejs_compat`；本地环境变量可写入项目根目录的 `.dev.vars`（格式同 `.env`，已被 `.gitignore` 忽略）；
- **自定义域名**：绑定自定义域名后，在 Pages 项目环境变量中设置 `SITE_URL`（如 `https://photos.example.com`，优先级高于 `astro.config.mjs` 中的默认地址）并同步更新 GitHub OAuth 回调地址，保持 `base: '/'` 即可。
