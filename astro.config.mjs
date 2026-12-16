// @ts-check
import { defineConfig } from 'astro/config';
import mdx from '@astrojs/mdx';
import sitemap from '@astrojs/sitemap';
import { unified } from '@astrojs/markdown-remark';
import { remarkReadingTime } from './remark-reading-time.mjs';

import tailwindcss from '@tailwindcss/vite';

// https://astro.build/config
export default defineConfig({
  // 站点线上地址。用于 sitemap、canonical 与 RSS 链接。
  // 默认值为 Cloudflare Pages 项目地址；绑定自定义域名时，在 Pages 项目环境变量中
  // 设置 SITE_URL 即可覆盖（优先级最高），保持 `base: '/'` 即可。
  site: process.env.SITE_URL || 'https://dreamland-photography.pages.dev',

  base: '/',
  integrations: [mdx(), sitemap({ filter: (page) => !page.includes('/admin/') })],

  markdown: {
    processor: unified({
      remarkPlugins: [remarkReadingTime],
    }),
    // Dual Shiki themes; `defaultColor: false` emits CSS variables
    // (--shiki-light / --shiki-dark) so global.css can switch with the theme.
    shikiConfig: {
      themes: {
        light: 'github-light',
        dark: 'github-dark',
      },
      defaultColor: false,
      wrap: true,
    },
  },

  vite: {
    plugins: [tailwindcss()],
  },
});
