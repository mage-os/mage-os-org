import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { withTrailingSlash } from '../src/utils/trailingSlash.ts';

const root = fileURLToPath(new URL('..', import.meta.url));

const files = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? files(join(dir, entry.name)) : [join(dir, entry.name)]
  );

// Pages, components and MDX pages. Markdown links get their slash at build time.
const sources = () => files(join(root, 'src')).filter((path) => /\.(astro|ts|mdx)$/.test(path));

test('links to pages get a trailing slash; files, anchors and other sites keep theirs', () => {
  const cases = {
    '/about': '/about/',
    '/about/': '/about/',
    '/': '/',
    '/labs?category=Payment#browse-labs': '/labs/?category=Payment#browse-labs',
    '/community#get-involved': '/community/#get-involved',
    '/releases/mage-os-1.0.3': '/releases/mage-os-1.0.3/',
    'https://mage-os.org/faq': 'https://mage-os.org/faq/',
    'https://mage-os.org': 'https://mage-os.org',
    '/rss.xml': '/rss.xml',
    '/og/page/home.png': '/og/page/home.png',
    '#faq': '#faq',
    '//example.com/page': '//example.com/page',
    'https://github.com/mage-os': 'https://github.com/mage-os',
    'mailto:info@mage-os.org': 'mailto:info@mage-os.org',
  };
  for (const [href, expected] of Object.entries(cases)) {
    assert.equal(withTrailingSlash(href), expected, href);
  }
});

test('page links written into the source end in a slash', () => {
  const missing = [];
  for (const file of sources()) {
    for (const [, , href] of readFileSync(file, 'utf8').matchAll(
      /\b(?:href|linkUrl|url)\s*(?:=|:)\s*(['"`])(\/(?!\/)[^'"`$\s]*)\1/g
    )) {
      if (withTrailingSlash(href) !== href) missing.push(`${relative(root, file)}: ${href}`);
    }
  }
  assert.deepEqual(missing, [], 'End these links in a slash, or build them with getPermalink()');
});

test('getPermalink() gets no query or anchor, which would end up before its slash', () => {
  const misuse = [];
  for (const file of sources()) {
    for (const [call] of readFileSync(file, 'utf8').matchAll(/getPermalink\(\s*(['"`])[^'"`]*[?#][^'"`]*\1/g)) {
      misuse.push(`${relative(root, file)}: ${call}`);
    }
  }
  assert.deepEqual(misuse, [], 'Append the query or anchor to the result: `${getPermalink("/page")}#anchor`');
});
