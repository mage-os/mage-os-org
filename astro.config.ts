import path from 'path';
import { fileURLToPath } from 'url';

import { defineConfig } from 'astro/config';

import { unified } from '@astrojs/markdown-remark';
import sitemap from '@astrojs/sitemap';
import tailwindcss from 'tailwindcss';
import autoprefixer from 'autoprefixer';
import mdx from '@astrojs/mdx';
import partytown from '@astrojs/partytown';
import icon from 'astro-icon';
import compress from 'astro-compress';
import type { AstroIntegration } from 'astro';

import astrowind from './vendor/integration';
import search from './src/integrations/search';
import llms from './src/integrations/llms';
import agentSkills from './src/integrations/agentSkills';

import {
  readingTimeRemarkPlugin,
  responsiveTablesRehypePlugin,
  lazyImagesRehypePlugin,
  trailingSlashLinksRehypePlugin,
} from './src/utils/frontmatter';

// Alpine.js removed - not used in this project

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const hasExternalScripts = false;
const whenExternalScripts = (items: (() => AstroIntegration) | (() => AstroIntegration)[] = []) =>
  hasExternalScripts ? (Array.isArray(items) ? items.map((item) => item()) : [items()]) : [];

export default defineConfig({
  output: 'static',
  // Keep spaces between inline elements that span multiple lines.
  compressHTML: true,

  integrations: [
    sitemap({
      // Noindex pages stay out of the sitemap: blog list pages after the first (src/pages/[...blog]/[...page].astro)
      // and tag pages (`apps.blog.tag.robots` in src/config.yaml). Change this filter with their robots settings.
      filter: (page) => !/^\/(blog\/\d+|tag)\//.test(new URL(page).pathname),
    }),
    mdx(),
    icon({
      include: {
        tabler: ['*'],
        'flat-color-icons': [
          'template',
          'gallery',
          'approval',
          'document',
          'advertising',
          'currency-exchange',
          'voice-presentation',
          'business-contact',
          'database',
        ],
      },
    }),
    ...whenExternalScripts(() =>
      partytown({
        config: { forward: ['dataLayer.push'] },
      })
    ),
    compress({
      CSS: true,
      HTML: {
        'html-minifier-terser': {
          removeAttributeQuotes: false,
        },
      },
      Image: true,
      JavaScript: true,
      SVG: false,
      Logger: 1,
    }),
    astrowind({
      config: './src/config.yaml',
    }),
    // Indexes the final HTML, so it runs after astro-compress.
    search(),
    // After astro-compress and astrowind, so it reads the final HTML.
    llms(),
    agentSkills(),
  ],

  image: {
    domains: [
      'images.unsplash.com',
      'opencollective-production.s3.us-west-1.amazonaws.com', // Open Collective partner logos
      'images.opencollective.com', // Open Collective CDN
    ],
  },

  markdown: {
    processor: unified({
      remarkPlugins: [readingTimeRemarkPlugin],
      rehypePlugins: [responsiveTablesRehypePlugin, lazyImagesRehypePlugin, trailingSlashLinksRehypePlugin],
    }),
    shikiConfig: {
      themes: {
        light: 'one-light',
        dark: 'dracula',
      },
    },
  },

  vite: {
    css: {
      postcss: {
        plugins: [tailwindcss(), autoprefixer()],
      },
    },
    resolve: {
      alias: {
        '~': path.resolve(__dirname, './src'),
      },
    },
  },
});
