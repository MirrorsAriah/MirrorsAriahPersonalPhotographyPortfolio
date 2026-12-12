// 简体中文界面词典。所有主题自身渲染的界面文案都集中在此，
// 与 `en.ts` 的 `UIStrings` 保持键名与占位符结构一致。
import type { UIStrings } from './en';

export const zh: UIStrings = {
  // 页眉、页脚及其他界面外框元素
  'nav.home': '主页',
  'nav.about': '关于',
  'nav.works': '作品',
  'nav.blog': '博客',
  'nav.search': '搜索',
  'nav.label': '主导航',
  'nav.brandHome': '{site}主页',
  'theme.toggle': '切换颜色主题',
  'style.toggle': '切换前端风格模板',
  'footer.notes': '札记',
  'social.label': '社交链接',

  // 分页
  'pagination.label': '分页',
  'pagination.newer': '← 更新',
  'pagination.older': '更旧 →',
  'pagination.status': '第{current}页，共{total}页',

  // 首页 — 仅标签与链接；页面自身文案在 index.astro 中
  'home.primaryLinks': '主要链接',
  'home.viewWorks': '查看作品',
  'home.previousWork': '上一幅作品',
  'home.nextWork': '下一幅作品',
  'home.showWork': '切换到《{title}》',
  'home.readNotes': '阅读札记',
  'home.overviewLabel': '站点概览',
  'home.latestWorksEyebrow': '最新作品',
  'home.allWorks': '全部作品',
  'home.workTech': '{title}标签',
  'home.worksEmpty': '新的摄影作品正在整理中，很快会在这里与你见面。',
  'home.latestBlogEyebrow': '最新博客',
  'home.allPosts': '全部文章',
  'home.postsEmpty': '第一篇快门札记正在酝酿中，欢迎常回来看看。',

  // 博客索引
  'blog.title': '博客',
  'blog.titlePaged': '博客 · 第 {page} 页',
  'blog.eyebrow': '博客',
  'blog.listLabel': '博客文章',
  'blog.tagsEyebrow': '标签',
  'blog.tagsNavLabel': '博客标签',

  // 标签归档
  'tag.title': '「{tag}」标签下的文章',
  'tag.titlePaged': '「{tag}」标签下的文章 · 第 {page} 页',
  'tag.description': '{site} 上标记为 {tag} 的博客文章。',
  'tag.eyebrow': '标签',
  'tag.lead': '收录在「{tag}」标签下的笔记。',
  'tag.listLabel': '{tag} 文章',
  'tag.moreTagsEyebrow': '更多标签',
  'tag.otherTagsNavLabel': '其他博客标签',
  'tag.allPosts': '全部文章',

  // 博文
  'post.eyebrow': '博客',
  'post.readingTime': '{minutes} 分钟阅读',
  'post.tocLabel': '目录',
  'post.contentsEyebrow': '目录',
  'post.adjacentLabel': '相邻文章',
  'post.previous': '上一篇',
  'post.next': '下一篇',
  'post.relatedEyebrow': '相关文章',
  'post.breadcrumbHome': '首页',
  'post.breadcrumbBlog': '博客',

  // 评论（仅在 GISCUS.enabled 为真时显示）
  'comments.eyebrow': '评论',
  'comments.failed': '评论加载失败，请在 {link} 查看讨论串。',
  'comments.failedLink': 'GitHub 讨论 ↗',
  'comments.noscript': '评论需要 JavaScript。评论由 GitHub Discussions 托管。',

  // 作品
  'works.title': '作品',
  'works.eyebrow': '作品',
  'works.listLabel': '精选作品',
  'work.eyebrow': '作品',
  'work.visit': '查看原图',
  'work.repository': '相关链接',
  'work.stackEyebrow': '标签',

  // 关于
  'about.title': '关于',
  'about.eyebrow': '关于',
  'about.ledgerLabel': '经历概要',

  // 搜索
  'search.title': '搜索',
  'search.eyebrow': '搜索',
  'search.sectionLabel': '站内搜索',
  'search.workLinks': '作品直达',
  'search.fallback':
    '搜索索引在构建时生成。运行 <code>npm run build</code> 并预览站点即可试用——开发服务器上不可用。',

  // 404
  'notFound.title': '页面未找到',
  'notFound.description': '您访问的页面不存在。',
  'notFound.eyebrow': '404 — 未找到',
  'notFound.heading': '这一帧没有对上焦。',
  'notFound.lead': '这个地址或许已经离开画面，或从未被记录过。不妨回到首页，重新逛逛光影里的角落。',
  'notFound.linksLabel': '找回链接',
  'notFound.home': '返回首页',
  'notFound.blog': '阅读博客',
  'notFound.works': '浏览作品',
};
