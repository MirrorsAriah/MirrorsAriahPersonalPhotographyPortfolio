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

- **摄影作品**：在 `src/content/works/` 下新增或编辑 Markdown 文件，作品原图存放于 `src/assets/uploads/` 并使用相对路径（如 `../../assets/uploads/example.jpg`）引用，构建时会自动压缩并生成多尺寸响应式图片。
- **快门札记**：在 `src/content/blog/` 下新增或编辑 Markdown / MDX 文件，支持标签、草稿开关（`draft: true`）与中文阅读时长统计。
- **站点配置**：标题、简介、联系邮箱、社交链接、导航与 Giscus 评论配置均集中在 `src/consts.ts`。

## 部署说明

站点托管于 Netlify（<https://mirrorsariah.netlify.app/>）。推送到 GitHub `main` 分支后：

- **Netlify** 会自动拉取仓库并执行构建（Node 版本由 `.nvmrc` 指定为 `22`），构建产物自动上线；
- **GitHub Actions CI**（`.github/workflows/ci.yml`）会同步运行格式校验、类型检查与静态构建；
- **在线内容管理**：访问 `/admin/` 可通过 Netlify Identity 与 `git-gateway` 登录 Decap CMS 编辑文章与作品。
- **自定义域名**：若后续绑定自定义域名，可在构建环境变量中设置 `SITE_URL`（优先级高于 Netlify 自动注入的 `URL`），或直接修改 `astro.config.mjs` 中的 `site`，保持 `base: '/'` 即可。
