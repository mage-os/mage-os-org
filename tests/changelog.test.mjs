import assert from 'node:assert/strict';
import test from 'node:test';

import { parseMarkdown, rowFromPullRequest, templateSection } from '../scripts/refresh-changelog.mjs';

const post = (body) => parseMarkdown(body, { mode: 'post', source: 'post', url: '/releases/example/' });

test('PR fields distinguish placeholders from bullet lists and sentences', () => {
  for (const name of ['Release note', 'Upgrade impact']) {
    const field = (value) => templateSection(`### ${name}\n\n${value}\n\n### Next section\n`, name);
    for (const placeholder of ['-', 'None', 'None. Documentation only.', 'N/A', 'Not applicable', 'No.']) {
      assert.equal(field(placeholder), '');
    }
    assert.equal(field('- Recompile DI.\n- Flush the cache.'), '- Recompile DI. - Flush the cache.');
    assert.equal(field('None of the carts loaded.'), 'None of the carts loaded.');
    assert.equal(field('None for PHP. Check custom themes.'), 'None for PHP. Check custom themes.');
  }
});

test('documentation and ignore rules do not count as a feature or security fix', () => {
  const row = (title, files) =>
    rowFromPullRequest({
      number: 123,
      title,
      body: '### Release note\nNone. Documentation only.',
      url: 'https://github.com/mage-os/mageos-magento2/pull/123',
      files: { nodes: files.map((path) => ({ path })) },
      labels: { nodes: [] },
    });
  assert.equal(row('Add shared instructions', ['AGENTS.md', '.gitignore']).type, 'internal');
  const policy = row('Update SECURITY.md', ['SECURITY.md']);
  assert.equal(policy.type, 'internal');
  assert.equal(policy.title, 'Update SECURITY.md');
  assert.equal(row('Add a new importer', ['README.md', 'Importer.php']).type, 'feature');
});

test('New can introduce several changes or start the name of a single feature', () => {
  const { rows } = post(`## New

- **Currency rates.** First change.
- **Configurable SMTP greeting.** Second change.

## New discount options

Customers can apply a coupon.`);
  assert.deepEqual(
    rows.map((row) => row.title),
    ['Currency rates', 'Configurable SMTP greeting', 'New discount options']
  );
  assert.ok(rows.every((row) => row.type === 'feature'));
});

test('a single upgrade warning keeps the PR credited after its example', () => {
  const { rows } = post(`## Check session settings before upgrading

<Callout type="warning" title="Session settings">
Check the host before upgrading.
</Callout>

\`\`\`bash
example
\`\`\`

([#123](https://github.com/mage-os/mageos-magento2/pull/123)) by [@example](https://github.com/example)`);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].type, 'action');
  assert.equal(rows[0].ref, '#123');
  assert.equal(rows[0].url, '/releases/example/#check-session-settings-before-upgrading');
});

test('release posts contribute end-of-life notices without repeating the announcement', () => {
  const { notices } = post(`**Mage-OS Distribution 4.2.0** is now available.

## Our foundation

Mage-OS 4.1.0 reaches end of life with this release.`);
  assert.deepEqual(notices, ['Mage-OS 4.1.0 reaches end of life with this release.']);
});

test('a shared credit is not assigned to an arbitrary warning', () => {
  const { rows } = post(`## Before upgrading

> **Warning:** Check your settings.

> **Note:** Review your overrides.

Changes (#123)`);
  assert.deepEqual(
    rows.map((row) => row.ref),
    [null, null]
  );
});
