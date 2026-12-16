import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));

const files = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? files(join(dir, entry.name)) : [join(dir, entry.name)]
  );

// Old paths that public/_redirects forwards. The rules stay for links from other sites.
const redirects = new Map(
  readFileSync(join(root, 'public/_redirects'), 'utf8')
    .split('\n')
    .map((line) => line.trim().split(/\s+/))
    .filter(([from, to]) => from?.startsWith('/') && to)
    .map(([from, to]) => [from.toLowerCase(), to])
);

// Links in Markdown and MDX content: [text](url), <a href="url"> and reference definitions.
const links = (source) =>
  [
    ...source.matchAll(/\]\(\s*<?([^)\s>]+)/g),
    ...source.matchAll(/href=["']([^"']+)["']/g),
    ...source.matchAll(/^\s*\[[^\]]+\]:\s*<?(\S+?)>?\s*$/gm),
  ].map(([, url]) => url);

test('content links to this site use the final URL, not one that redirects', () => {
  const found = [];
  for (const file of files(join(root, 'src/data')).filter((path) => /\.mdx?$/.test(path))) {
    for (const url of links(readFileSync(file, 'utf8'))) {
      const site = url.match(/^(https?):\/\/(www\.)?mage-os\.org(?=[/?#]|$)(.*)$/i);
      if (!site && !url.startsWith('/')) continue;
      if (site && (site[1].toLowerCase() === 'http' || site[2])) {
        found.push(`${relative(root, file)}: ${url} (use https://mage-os.org)`);
        continue;
      }
      const path = (site ? site[3] : url).split(/[?#]/)[0] || '/';
      const target = redirects.get(path.toLowerCase()) ?? redirects.get(`${path.replace(/\/$/, '')}/`.toLowerCase());
      if (target) found.push(`${relative(root, file)}: ${url} → ${target}`);
    }
  }
  assert.deepEqual(found, [], 'Link to the URL the redirect points at');
});
