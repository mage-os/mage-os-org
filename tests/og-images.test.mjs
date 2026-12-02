import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { staticPagesMeta } from '../src/utils/og-image.ts';

const root = fileURLToPath(new URL('..', import.meta.url));

const files = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? files(join(dir, entry.name)) : [join(dir, entry.name)]
  );

test('every /og/page/ image that a page or the config uses gets generated', () => {
  const missing = [];
  for (const file of files(join(root, 'src')).filter((path) => /\.(astro|mdx?|ts|ya?ml)$/.test(path))) {
    for (const [, name] of readFileSync(file, 'utf8').matchAll(/\/og\/page\/([\w-]+)\.png/g)) {
      if (!Object.hasOwn(staticPagesMeta, name)) {
        missing.push(`${relative(root, file)}: /og/page/${name}.png`);
      }
    }
  }
  assert.deepEqual(missing, [], 'Add these names to staticPagesMeta in src/utils/og-image.ts');
});
