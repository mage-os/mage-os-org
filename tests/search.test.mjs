import assert from 'node:assert/strict';
import test from 'node:test';

import { searchUrl } from '../src/integrations/search.ts';
import { createSearchTracker } from '../src/utils/analytics.ts';

test('search results link to the canonical URL', () => {
  const html = (link) => `<!doctype html><html><head>${link}</head><body></body></html>`;

  assert.equal(
    searchUrl(html('<link href="https://mage-os.org/community" rel="canonical">'), 'community/index.html'),
    '/community'
  );
  assert.equal(searchUrl(html('<link rel="canonical" href="https://mage-os.org">'), 'index.html'), '/');
  assert.equal(
    searchUrl(html('<link href="https://mage-os.org/releases/mage-os-4-0-0" rel="canonical">'), 'releases/x.html'),
    '/releases/mage-os-4-0-0'
  );
});

test('pages without a canonical URL fall back to their file path', () => {
  assert.equal(searchUrl('<html></html>', 'index.html'), '/');
  assert.equal(searchUrl('<html></html>', 'about/index.html'), '/about');
  assert.equal(searchUrl('<html></html>', 'get-started/installation.html'), '/get-started/installation');
});

test('search reports trimmed terms of at least three characters and skips only consecutive repeats', () => {
  const calls = [];
  const track = createSearchTracker({
    getCkyConsent: () => ({ categories: { analytics: true } }),
    gtag: (...args) => calls.push(args),
  });

  for (const term of ['   ', '  OS ', '  PHP  ', 'PHP', 'OS', 'PHP', 'Mage-OS', 'PHP']) track(term);

  assert.deepEqual(calls, [
    ['event', 'view_search_results', { search_term: 'PHP', send_to: 'G-SHPYWZSV00' }],
    ['event', 'view_search_results', { search_term: 'Mage-OS', send_to: 'G-SHPYWZSV00' }],
    ['event', 'view_search_results', { search_term: 'PHP', send_to: 'G-SHPYWZSV00' }],
  ]);
});

test('search requires explicit consent at close and only remembers successful sends', () => {
  const terms = [];
  const site = { gtag: (_, __, params) => terms.push(params.search_term) };
  const track = createSearchTracker(site);

  track('install');
  for (const analytics of [undefined, false, 'true']) {
    site.getCkyConsent = () => ({ categories: { analytics } });
    track('install');
  }
  site.getCkyConsent = () => {
    throw new Error('Consent unavailable');
  };
  track('install');
  assert.deepEqual(terms, []);

  site.getCkyConsent = () => ({ categories: { analytics: true } });
  const send = site.gtag;
  delete site.gtag;
  track('install');
  site.gtag = () => {
    throw new Error('Tag blocked');
  };
  track('install');
  site.gtag = send;
  track('install');
  site.getCkyConsent = () => ({ categories: { analytics: false } });
  track('upgrade');
  assert.deepEqual(terms, ['install']);
});
