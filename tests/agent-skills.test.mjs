import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';

import { parseSkill, renderSkill, skillIndexEntry } from '../src/integrations/agentSkills.ts';

const skillsDir = new URL('../src/skills/', import.meta.url);
const component = { minimum: '1.0', recommended: '2.0' };
const specs = {
  mageosVersion: '9.8.7',
  magentoBase: '2.4.99',
  ...Object.fromEntries(
    [
      'php',
      'composer',
      'mysql',
      'mariadb',
      'opensearch',
      'redis',
      'valkey',
      'varnish',
      'nginx',
      'apache',
      'rabbitmq',
    ].map((name) => [name, component])
  ),
};
const skill = (frontMatter, body = '# Skill\n') => `---\n${frontMatter}\n---\n\n${body}`;

test('published skills follow the Agent Skills spec', () => {
  const directories = readdirSync(skillsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
  assert.ok(directories.includes('mage-os'));

  for (const directory of directories) {
    const template = readFileSync(new URL(`${directory}/SKILL.md`, skillsDir), 'utf8');
    const content = renderSkill(template, specs);
    assert.ok(!content.includes('{{'), `${directory}/SKILL.md has unresolved placeholders`);
    assert.equal(parseSkill(directory, content).name, directory);
    assert.ok(content.split('\n').length < 500, `${directory}/SKILL.md should stay under 500 lines`);
  }
});

test('the Mage-OS skill takes its version and requirements from the build', () => {
  const template = readFileSync(new URL('mage-os/SKILL.md', skillsDir), 'utf8');
  assert.doesNotMatch(template, /Mage-OS \d|edition[:=][\d^~]/, 'the template must not hardcode a Mage-OS version');

  const content = renderSkill(template, specs);
  assert.match(content, /mage-os-version: '9\.8\.7'/);
  assert.match(content, /built on Magento Open Source 2\.4\.99/);
  assert.match(content, /require-commerce mage-os\/product-community-edition=9\.8\.7 /);
  assert.match(content, /\| PHP \| 1\.0 \| 2\.0 \|/);
});

test('placeholders without a value fail the build', () => {
  assert.equal(renderSkill('{{ a.b }} and {{c}}', { a: { b: 'x' }, c: 3 }), 'x and 3');
  assert.throws(() => renderSkill('{{missing}}', {}), /\{\{missing\}\} has no value/);
  assert.throws(() => renderSkill('{{php.minimum}}', { php: { minimum: '' } }), /has no value/);
});

test('index entries carry the digest of the published file', () => {
  const file = Buffer.from(skill('name: demo\ndescription: Does a thing. Use when testing.'));
  assert.deepEqual(skillIndexEntry('demo', file), {
    name: 'demo',
    type: 'skill-md',
    description: 'Does a thing. Use when testing.',
    url: '/.well-known/agent-skills/demo/SKILL.md',
    digest: `sha256:${createHash('sha256').update(file).digest('hex')}`,
  });
});

test('invalid skills fail the build', () => {
  const cases = [
    ['# No front matter\n', /missing YAML front matter/],
    [skill('name: Demo\ndescription: x'), /name must be/],
    [skill('name: other\ndescription: x'), /must match the directory name/],
    [skill('name: demo'), /description must be/],
    [skill(`name: demo\ndescription: ${'x'.repeat(1025)}`), /description must be/],
    [skill('name: demo\ndescription: x\nuser-invocable: true'), /unsupported front matter keys: user-invocable/],
    [skill('name: demo\ndescription: x\nmetadata:\n  version: 4'), /metadata must map keys to string values/],
  ];
  for (const [content, error] of cases) {
    assert.throws(() => parseSkill('demo', content), error);
  }
});
