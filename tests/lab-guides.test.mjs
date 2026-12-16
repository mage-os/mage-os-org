import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { bundledVersion, labGuides } from '../src/data/lab-guides.ts';

const catalogue = JSON.parse(readFileSync(new URL('../src/data/lab-modules.json', import.meta.url), 'utf8'));

test('each Lab guide points to a distinct DevDocs page or section for a current project', () => {
  const projects = new Set([...catalogue.modules, ...catalogue.graduatedModules].map(({ slug }) => slug));
  const targets = new Set();
  for (const [slug, { page }] of Object.entries(labGuides)) {
    assert.ok(projects.has(slug), `Missing Lab project: ${slug}`);
    assert.match(page, /^mage-os-(?:module|lab)-[a-z0-9-]+(?:#content-[a-z0-9-]+)?$/);
    assert.ok(!targets.has(page), `Check the section link for ${slug}`);
    targets.add(page);
  }
});

test('the 4.2.0 bundle excludes optional modules and graduated tools', () => {
  assert.equal(bundledVersion, '4.2.0');
  assert.equal(Object.values(labGuides).filter(({ bundled }) => bundled).length, 15);
  assert.equal(labGuides['module-rma'].bundled, true);
  assert.equal(labGuides['module-blog'].bundled, false);
  assert.equal(labGuides['module-catalog-data-ai'].bundled, false);
  assert.ok(!labGuides['mage-os-installer']?.bundled);
});
