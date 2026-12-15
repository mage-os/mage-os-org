import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { visit } from 'unist-util-visit';

const src = fileURLToPath(new URL('../src/', import.meta.url));
const data = join(src, 'data');

test('Markdown images have alt text and reference usable local assets', () => {
  const issues = [];
  for (const file of readdirSync(data, { recursive: true })) {
    if (!/\.mdx?$/.test(file)) continue;
    // Parse the body so image syntax in code examples doesn't count.
    const source = readFileSync(join(data, file), 'utf8');
    const body = source.replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, '');
    visit(fromMarkdown(body), 'image', ({ alt, url }) => {
      if (!alt?.trim()) issues.push(`${file}: missing alt text for ${url}`);
      if (!url.startsWith('~/assets/')) return;
      // Astro leaves a placeholder without src or alt for an unrecognized image extension.
      const path = join(src, decodeURIComponent(url.slice(2)));
      if (!/\.(avif|gif|jpe?g|png|svg|tiff|webp)$/i.test(path) || !existsSync(path)) {
        issues.push(`${file}: missing or unsupported image ${url}`);
      }
    });
  }
  assert.deepEqual(issues, []);
});
