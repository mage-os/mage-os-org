#!/usr/bin/env node
// Builds src/data/changelog.json for /product/changelog: one row per change in the latest Mage-OS
// releases, plus the pull requests merged into main since the latest release.
//
// Sources, read through the authenticated gh CLI or from this repository:
// - The version tags of mage-os/mageos-magento2: a tagged version is released, with or without a GitHub
//   release or a release post. A tag without a GitHub release lists the pull requests merged into main
//   since the tag before it. Upstream Magento changes are not listed; a release on a new Magento version
//   links to its release notes instead.
// - The GitHub releases of mage-os/mageos-magento2. Hand-written release notes contribute a row per
//   "**Lead.** Details" bullet or paragraph, per security advisory and per named subsection. A generated
//   "What's Changed" list contributes a row per pull request.
// - The pull requests. Labels set the type of a change. A "Release note" section in the description
//   replaces the title, and an "Upgrade impact" section adds what users have to do.
// - The release post in src/data/post, for releases whose GitHub notes are only a generated list: its
//   feature headings, upgrade notes and warnings, and its excerpt as the summary.
//
// A change is never guessed to be "breaking" or "security": those types come only from a label or from
// a release-notes heading. A run that finds no changes leaves the file untouched.
//
// Usage: npm run refresh:changelog [-- --dry-run]

import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPOSITORY = 'mage-os/mageos-magento2';
const REPOSITORY_URL = `https://github.com/${REPOSITORY}`;
const SITE_URL = 'https://mage-os.org';
const RELEASES_SHOWN = 8;
const GRAPHQL_BATCH_SIZE = 20;
const SEARCH_PAGE_SIZE = 100;
// The Magento Open Source version each Mage-OS release is built on, kept by the Mage-OS GitHub Actions.
const VERSIONS_PATH = 'repos/mage-os/github-actions/contents/supported-version/src/versions/mage-os/individual.json';
const ADOBE_NOTES_URL = 'https://experienceleague.adobe.com/en/docs/commerce-operations/release/notes';
const MAX_TITLE_LENGTH = 160;
const MAX_DETAIL_LENGTH = 420;
const MAX_SUMMARY_LENGTH = 320;
const PRINT_WIDTH = 120;
const REQUEST_TIMEOUT_MS = 60_000;
const REQUEST_ATTEMPTS = 3;
const RETRY_DELAY_MS = 5_000;

const rootDirectory = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outputPath = resolve(rootDirectory, 'src/data/changelog.json');
const postDirectory = resolve(rootDirectory, 'src/data/post');
const dryRun = process.argv.includes('--dry-run');

// Display order on the page, most important first.
const TYPES = ['breaking', 'security', 'action', 'feature', 'change', 'perf', 'deps', 'fix', 'internal'];

// Pull request labels, checked in TYPES order, so "breaking" wins over "bug" on the same pull request.
const LABEL_TYPES = {
  breaking: /^(breaking|backward[- ]incompatible|bc[- ]break)/i,
  security: /^security/i,
  action: /^upgrade[- ](action|impact)|^action[- ]required/i,
  feature: /^(feature|enhancement)/i,
  change: /^behaviou?r[- ]change/i,
  perf: /^perf(ormance)?$/i,
  deps: /^dependenc/i,
  fix: /^(bug|fix)/i,
  internal: /^(tests?|ci|internal|documentation|chore)$/i,
};
const SKIP_LABEL = /^(skip|no)[- ]changelog$/i;

// Headings in release notes and release posts. The first match wins, so "Dependency injection" is a fix.
const SECTION_TYPES = [
  [/breaking|backward[- ]incompatible/i, 'breaking'],
  [/security|vulnerab|defen[cs]e in depth|cve-\d|ghsa-|apsb\d/i, 'security'],
  [/upgrade notes|notes for integrators|before upgrading|^(installing|upgrading) with\b/i, 'action'],
  [/dependency injection/i, 'fix'],
  [/add-on|dependenc/i, 'deps'],
  [/performance/i, 'perf'],
  [/features?\b|what's new|^new$|highlights/i, 'feature'],
  [/fix|stability|compatib|cache|other|what's changed/i, 'fix'],
  [/\btests?\b|\bci\b|docs|documentation/i, 'internal'],
];
// Sections without changes in them. Their subsections are skipped too.
const SKIPPED_SECTION =
  /contributors|thanks|credit|how to upgrade|upgrading (from|mage-os)|^installation|new installations|migrating|recovering|mitigation|our foundation|mirror updates|participate/i;

// Release tags: "4.2.0", not "4.2.0-beta1" or "2.4-develop".
const VERSION_TAG = /^\d+\.\d+\.\d+$/;
const ADVISORY = /\b(CVE-\d{4}-\d+|GHSA(-[a-z0-9]{4}){3}|APSB\d{2}-\d+)\b/i;
const POINTER = /^(see|read|refer to)\b/i;
const UPGRADE_STEP = /^(upgrade|update) to (mage-os )?\d+\.\d+/i;
const END_OF_LIFE = /\breaches end of life\b/i;
const NOT_A_MODULE = /^(Pdo|Symfony|Laminas|Psr|PHPUnit|Composer|GuzzleHttp|Monolog)$/;

// Release-branch syncs, merges and rebases are not changes of their own.
const SKIPPED_TITLE = /^(sync(ing)?|merge|rebase|upstream merge conflict)\b|^release\/\d|\bmerge\b.+\binto\b/i;
// Pull request titles that say outright what kind of change they are.
const SECURITY_TITLE =
  /\bsecurity\b(?!\.md\b)|\bCVE-\d{4}-\d+|\b(RCE|XSS|CSRF|SSRF|IDOR)\b|\bSQL injection\b|\bvulnerab/i;
const INTERNAL_TITLE =
  /\b(unit|integration|functional|static)\s+tests?\b|\btests? (matrix|fixtures?|suite)\b|\bcomposer\.lock\b|\bcode (standards?|style)\b|\b(phpcs|phpstan|github actions?)\b/i;
// "Add missing …" or "Add website ID to the cache key" fix something rather than add a feature.
const FIX_WORDS =
  /\b(missing|fix(es|ed)?|bug|error|fail(s|ing|ure)?|broken|crash(es)?|wrong|incorrect|regression|deprecat\w*|null|cache key|return type|typo)\b/i;
// "feat: …", "Feature/…", "Fix: …", "Chore: …" and "Cherry-pick: …" in front of a title.
const TITLE_PREFIXES = [
  [/^feat(ure)?\s*[:/]\s*/i, 'feature'],
  [/^(bug|hot)?fix\s*[:/]\s*/i, 'fix'],
  [/^perf\s*[:/]\s*/i, 'perf'],
  [/^(chore|ci|tests?|docs|build|refactor)\s*[:/]\s*/i, 'internal'],
  [/^cherry-pick\s*:\s*/i, null],
];

// A line of the generated "What's Changed" list: "* Title by @author in https://github.com/<repo>/pull/123".
const GENERATED_ITEM = new RegExp(`^.+ by @[\\w-]+ in ${escapeRegExp(REPOSITORY_URL)}/pull/(\\d+)$`);
const PULL_REQUEST_URL = new RegExp(`${escapeRegExp(REPOSITORY_URL)}/pull/(\\d+)`, 'g');
// "[repo#7](https://github.com/<owner>/<repo>/pull/7) by [@login](…)" under a named change.
const LINK_LINE = /^\[[^\]]+\]\((https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+)\)\s+by\s+\[@([\w-]+)\]/;
// "All contributed by [@login](…):" above a list of changes.
const SECTION_AUTHOR = /^all contributed by \[@([\w-]+)\]/i;
const IMAGE_ONLY = /^!\[[^\]]*\]\([^)]*\)$/;

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
}

function sleepSync(milliseconds) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, milliseconds);
}

// A scheduled run should survive a dropped connection or a GitHub timeout. An HTTP 4xx answer and a
// GraphQL error are final.
function ghApi(arguments_) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      const response = execFileSync('gh', ['api', ...arguments_], {
        cwd: rootDirectory,
        encoding: 'utf8',
        maxBuffer: 50 * 1024 * 1024,
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout: REQUEST_TIMEOUT_MS,
      });
      if (!response.trim()) throw new Error(`GitHub returned an empty body for: gh api ${arguments_.join(' ')}`);
      return JSON.parse(response);
    } catch (error) {
      const stderr = String(error.stderr ?? '');
      if (attempt === REQUEST_ATTEMPTS || /HTTP 4\d\d|GraphQL: /.test(stderr)) throw error;
      console.warn(`Retrying a failed GitHub request: ${stderr.trim() || error.message}`);
      sleepSync(RETRY_DELAY_MS * attempt);
    }
  }
}

// --- Text helpers ---------------------------------------------------------------------------------

// Removes every match, again and again until nothing changes, so that no match is left over from the
// text around a removed one, as in "<!<!---->--".
function removeAll(text, pattern) {
  let previous;
  let result = text;
  do {
    previous = result;
    result = result.replace(pattern, '');
  } while (result !== previous);
  return result;
}

const withoutComments = (text) => removeAll(text, /<!--[\s\S]*?-->/g);

// Markdown to plain text. Inline code is set aside first, so "`<body>`" or "`<?php exit; ?>`" survive
// the removal of HTML tags. The page and the feeds escape the result, so this is no HTML sanitizer.
function plainText(markdown) {
  const code = [];
  const withoutCode = markdown.replace(/`([^`]+)`/g, (_, content) => `\uE000${code.push(content) - 1}\uE001`);
  return removeAll(withoutComments(withoutCode), /<\/?[A-Za-z][\w-]*(\s[^<>]*)?\/?>/g)
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\*\*/g, '')
    .replace(/(^|[\s(])\*(\S(?:[^*]*?\S)?)\*(?=[\s).,;:!?]|$)/g, '$1$2')
    .replace(/\uE000(\d+)\uE001/g, (_, index) => code[Number(index)])
    .replace(/\s+/g, ' ')
    .trim();
}

// Pull request numbers in "(#123)" or "(#123, #124)", and the text without them.
function withoutNumberGroups(text) {
  const numbers = [];
  for (const group of text.matchAll(/\((#\d+(?:,\s*#\d+)*)\)/g)) numbers.push(...group[1].match(/\d+/g).map(Number));
  return { numbers, text: text.replace(/\s*\((?:#\d+(?:,\s*)?)+\)/g, '').trim() };
}

function truncate(text, length) {
  if (text.length <= length) return text;
  const cut = text.slice(0, length - 1);
  const atWord = cut.slice(0, Math.max(cut.lastIndexOf(' '), Math.floor(length * 0.8)));
  return `${atWord.replace(/[\s,;:—–-]+$/, '')}…`;
}

// The first sentence, or the first clause before a semicolon, for a row title.
function titleSentence(text) {
  return text.match(/^(.+?)(?:[.!?](?=\s+[A-Z("'`]|\s*$)|;\s)/)?.[0] ?? text;
}

function sentences(text, count) {
  const all = text.match(/.+?(?:[.!?](?=\s+[A-Z("'`]|\s*$)|$)/g) ?? [text];
  return all.slice(0, count).join('').trim();
}

// Capitalizes a leading word, but not a leading package or identifier such as "module-seo".
const capitalize = (text) => (/^[a-z]+(?![\w/.@-])/.test(text) ? text.charAt(0).toUpperCase() + text.slice(1) : text);
const stripEndPunctuation = (text) => text.replace(/[\s.:;,]+$/, '');

function appendText(text, addition) {
  if (!addition || text.length >= MAX_DETAIL_LENGTH) return text;
  if (!text) return addition;
  return /[.!?:;]$/.test(text) ? `${text} ${addition}` : `${text}; ${addition}`;
}

// The id Astro gives a Markdown heading (github-slugger), for links to a release post section.
function slugOf(text) {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/\s/g, '-');
}

// The Magento module a release-notes entry is about, from the first class or module name in backticks.
function moduleFromText(markdown) {
  for (const [, code] of markdown.matchAll(/`([^`]+)`/g)) {
    const module =
      code.match(/^Magento\\([A-Z][A-Za-z0-9]+)(?:\\|$)/)?.[1] ??
      code.match(/^([A-Z][A-Za-z0-9]+)\\[A-Z]/)?.[1] ??
      code.match(/^Magento_([A-Za-z0-9]+)$/)?.[1];
    if (module && module !== 'Magento' && !NOT_A_MODULE.test(module)) return module;
  }
  return null;
}

function compareVersions(a, b) {
  const left = a.split('.').map(Number);
  const right = b.split('.').map(Number);
  for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
    const difference = (left[index] ?? 0) - (right[index] ?? 0);
    if (difference) return difference;
  }
  return 0;
}

// --- Markdown blocks ------------------------------------------------------------------------------

// Splits Markdown into headings, list items, paragraphs, quotes and <Callout> blocks. Wrapped lines are
// joined, and code, comments, rules and MDX imports are dropped.
function blocksOf(markdown) {
  const blocks = [];
  let current = null;
  let fence = null;
  let callout = null;
  const add = (block) => (callout ? callout.blocks : blocks).push(block);
  const flush = () => {
    if (current) add(current);
    current = null;
  };
  const closeCallout = () => {
    blocks.push({ ...callout, text: callout.blocks.map((block) => block.text).join(' ') });
    callout = null;
  };

  for (const line of withoutComments(markdown).split('\n')) {
    if (fence) {
      if (line.trim().startsWith(fence)) fence = null;
      continue;
    }
    const fenceStart = line.match(/^\s*(```|~~~)/);
    if (fenceStart) {
      flush();
      fence = fenceStart[1];
      continue;
    }
    if (/^import\s.+\sfrom\s/.test(line)) continue;
    const calloutStart = line.match(/^\s*<Callout\b([^>]*)>/);
    if (calloutStart) {
      flush();
      callout = {
        kind: 'callout',
        variant: calloutStart[1].match(/\btype="([^"]+)"/)?.[1] ?? 'info',
        title: calloutStart[1].match(/\btitle="([^"]+)"/)?.[1] ?? '',
        blocks: [],
      };
      continue;
    }
    if (callout && /^\s*<\/Callout>/.test(line)) {
      flush();
      closeCallout();
      continue;
    }
    if (!line.trim()) {
      flush();
      continue;
    }
    const heading = line.match(/^(#{1,6})\s+(.+?)\s*#*\s*$/);
    if (heading) {
      flush();
      add({ kind: 'heading', level: heading[1].length, text: heading[2] });
      continue;
    }
    if (/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(line)) {
      flush();
      continue;
    }
    const item = line.match(/^\s{0,3}(?:[-*+]|\d+[.)])\s+(.*)$/);
    if (item) {
      flush();
      current = { kind: 'item', text: item[1].trim() };
      continue;
    }
    const quote = line.match(/^\s*>\s?(.*)$/);
    if (quote) {
      if (current?.kind === 'quote') {
        current.text += ` ${quote[1].trim()}`;
      } else {
        flush();
        current = { kind: 'quote', text: quote[1].trim() };
      }
      continue;
    }
    if (current) current.text += ` ${line.trim()}`;
    else current = { kind: 'paragraph', text: line.trim() };
  }
  flush();
  if (callout) closeCallout();
  return blocks;
}

// --- Rows -----------------------------------------------------------------------------------------

// Takes plain text. A GitHub login is passed as "@login"; any other author is a list of names from the
// release notes.
function makeRow({
  type,
  title,
  url,
  ref = null,
  module = null,
  author = null,
  date = null,
  refs = [],
  detail = '',
  impact = '',
  source,
}) {
  const login = author?.match(/^@([\w-]+)$/)?.[1];
  return {
    type,
    title: truncate(stripEndPunctuation(title), MAX_TITLE_LENGTH),
    url,
    ref,
    module,
    author: login ?? (author || null),
    authorUrl: login ? `https://github.com/${login}` : null,
    date,
    refs,
    detail: capitalize(withoutNumberGroups(detail).text),
    impact,
    source,
  };
}

// "(#318 — Michiel Gerritsen)", "(#302, #312 — Pieter Hoste, Ryan Hoerr — upstream magento/magento2#40894)",
// "(Ryan Hoerr)" or "(#348 — Ajith, fixes #282)" at the end of a release-notes entry.
function attributionOf(text) {
  const match = text.match(/\s*\(([^()]+)\)\.?\s*$/);
  if (!match) return null;
  const parts = match[1]
    .split(/\s+[—–]\s+|,\s+/)
    .map((part) => part.trim())
    .filter(Boolean);
  const numbered = /^#\d+$/.test(parts[0]);
  const result = { numbers: [], names: [], refs: [], text: text.slice(0, match.index).trim() };
  for (const part of parts) {
    let ref;
    if (/^#\d+$/.test(part)) result.numbers.push(Number(part.slice(1)));
    else if ((ref = part.match(/^(?:fixes|closes|resolves)\s+(#\d+)$/i))) result.refs.push(`fixes ${ref[1]}`);
    else if ((ref = part.match(/^upstream\s+([\w.-]+\/[\w.-]+#\d+)$/i))) result.refs.push(`upstream ${ref[1]}`);
    else if (/^upstream\b/i.test(part)) continue;
    else if (numbered || /^@[\w-]+$/.test(part) || /^\p{Lu}[\p{L}'’.-]+(\s+[\p{L}'’.-]+)+$/u.test(part))
      result.names.push(part);
    else return null;
  }
  return result.numbers.length || result.names.length ? result : null;
}

// Splits "**Lead** rest" into a title and the details: the lead alone when it is a sentence, otherwise
// the lead joined with the first clause of the rest.
function splitLead(lead, rest, type) {
  if (!rest || type === 'deps' || /[.!?]$/.test(lead)) return { title: lead, detail: rest.replace(/^[\s—–:-]+/, '') };
  if (/^[,;]/.test(rest)) {
    const combined = `${lead}${rest}`;
    const title = titleSentence(combined);
    return { title, detail: combined.slice(title.length).trim() };
  }
  if (/^([—–-]\s|:)/.test(rest) || /:$/.test(lead)) {
    const body = rest.replace(/^[\s—–:-]+/, '');
    const clause = titleSentence(body);
    return { title: `${stripEndPunctuation(lead)}: ${clause}`, detail: body.slice(clause.length).trim() };
  }
  const combined = `${lead} ${rest}`;
  const title = titleSentence(combined);
  return { title, detail: combined.slice(title.length).trim() };
}

function leadRow(markdown, section, { source, url }) {
  const match = markdown.match(/^\*\*([^*]+)\*\*(.*)$/);
  if (!match) return null;
  const lead = plainText(match[1]);
  if (!lead || POINTER.test(lead) || UPGRADE_STEP.test(lead)) return null;
  // Pull request numbers in a list of add-on updates belong to the add-on's own repository.
  const linksToPullRequests = section.type !== 'deps';
  const numbers = linksToPullRequests ? [...markdown.matchAll(PULL_REQUEST_URL)].map((found) => Number(found[1])) : [];
  const attribution = attributionOf(plainText(match[2]));
  const grouped = withoutNumberGroups(attribution ? attribution.text : plainText(match[2]));
  const rest = grouped.text;
  if (linksToPullRequests) numbers.push(...grouped.numbers, ...(attribution?.numbers ?? []));
  const { title, detail } = splitLead(lead, rest, section.type);
  const unique = [...new Set(numbers)];
  return makeRow({
    type: /test infrastructure only|no runtime effect/i.test(rest) ? 'internal' : section.type,
    title,
    url: unique.length ? `${REPOSITORY_URL}/pull/${unique[0]}` : url,
    ref: unique.length ? `#${unique[0]}` : null,
    module: moduleFromText(markdown),
    author: attribution?.names.join(', ') || section.author,
    refs: [...unique.slice(1).map((number) => `#${number}`), ...(attribution?.refs ?? [])],
    detail,
    source,
  });
}

// Pull requests a section links to or names in "(#123)", for the row of a named section.
function sectionNumbers(markdown) {
  const linked = [...markdown.matchAll(PULL_REQUEST_URL)].map((found) => Number(found[1]));
  return [...new Set([...linked, ...withoutNumberGroups(plainText(markdown)).numbers])];
}

// Reads release notes ("notes" mode) or a release post ("post" mode) into rows, the notices of the
// introduction and the introduction itself.
//
// - Notes: every "**Lead.** Details" bullet or paragraph is a row. So is a heading that names an
//   advisory, and a subsection heading with nothing but prose under it ("Customer API search is
//   restricted"). A paragraph that is a single bold phrase is a subsection heading of its own.
// - Posts: each feature heading is one row, with its first paragraphs as the details, unless it lists
//   "**Lead.** Details" bullets, which are a row each. Upgrade notes,
//   add-on updates and warning callouts are read as in release notes.
export function parseMarkdown(markdown, { mode, url, source }) {
  const rows = [];
  const notices = [];
  const intro = [];
  const stack = [];
  let continued = null;

  const sectionUrl = (section) => (mode === 'post' && section?.anchor ? `${url}#${section.anchor}` : url);

  const addWarning = (section, block, title, detail) => {
    const row = makeRow({ type: 'action', title, url: sectionUrl(section), detail, source });
    section.warnings.push(row);
    if (mode === 'post' && section.type === 'action') section.raw += ` ${block.text}`;
    rows.push(row);
  };

  const close = (section) => {
    const leaf = section.children === 0 && section.generated === 0 && section.leads === 0;
    // A warning can be followed by a code example and a separate PR credit. Give the credit
    // to the warning only when it is the sole change in this upgrade section.
    if (mode === 'post' && leaf && section.type === 'action' && section.warnings.length === 1) {
      const [first, ...others] = sectionNumbers(section.raw);
      if (first) {
        const [warning] = section.warnings;
        warning.ref = `#${first}`;
        warning.refs = others.map((number) => `#${number}`);
      }
      return;
    }
    // In a post, an upgrade note in prose alone ("Installing with Composer 2.9 and later") is a row too.
    const proseAction =
      mode === 'post' && section.type === 'action' && section.warnings.length === 0 && Boolean(section.text);
    const named =
      leaf && (proseAction || (!section.own && (mode === 'post' ? section.type === 'feature' : section.level > 2)));
    if (!section.type || section.skipped || !(section.advisory || named)) return;
    const numbers = section.type === 'deps' ? [] : sectionNumbers(section.raw);
    rows[section.index] = makeRow({
      type: section.type,
      title: section.title,
      url: section.link ?? sectionUrl(section),
      ref: numbers.length ? `#${numbers[0]}` : null,
      refs: numbers.slice(1).map((number) => `#${number}`),
      module: moduleFromText(section.raw),
      author: section.linkAuthor ?? section.author,
      detail: section.text,
      source,
    });
  };

  const open = (level, text, pseudo = false) => {
    while (stack.length && stack.at(-1).level >= level) close(stack.pop());
    const parent = stack.at(-1);
    if (parent) parent.children += 1;
    const title = plainText(text);
    const skipped = Boolean(parent?.skipped) || SKIPPED_SECTION.test(title);
    const own = skipped ? null : (SECTION_TYPES.find(([pattern]) => pattern.test(title))?.[1] ?? null);
    const type = skipped ? null : (own ?? parent?.type ?? (mode === 'post' ? 'feature' : null));
    stack.push({
      level,
      pseudo,
      title,
      // A bold phrase is no heading on the rendered page, so links go to the heading above it.
      anchor: pseudo ? (parent?.anchor ?? null) : slugOf(title),
      own,
      type,
      skipped,
      advisory: type === 'security' && ADVISORY.test(title),
      children: 0,
      leads: 0,
      // Rows from callouts and notes under the section.
      warnings: [],
      generated: 0,
      text: '',
      raw: '',
      link: null,
      linkAuthor: null,
      author: parent?.author ?? null,
      // A placeholder, so the heading's own row keeps its place before the rows under it.
      index: rows.push(null) - 1,
    });
    continued = null;
  };

  for (const block of blocksOf(markdown)) {
    if (block.kind === 'heading') {
      open(block.level, block.text);
      continue;
    }
    if (block.kind === 'paragraph' && END_OF_LIFE.test(block.text)) notices.push(plainText(block.text));
    const section = stack.at(-1);
    if (!section) {
      intro.push(block);
      continue;
    }
    if (block.kind === 'item' && GENERATED_ITEM.test(block.text)) {
      for (const entry of stack) entry.generated += 1;
      continue;
    }
    if (section.skipped || !section.type) continue;

    const boldOnly = block.kind === 'paragraph' && block.text.match(/^\*\*([^*]+)\*\*$/);
    if (boldOnly && !/[.:!?]$/.test(plainText(boldOnly[1]))) {
      const headingLevel = [...stack].reverse().find((entry) => !entry.pseudo)?.level ?? 0;
      open(headingLevel + 0.5, boldOnly[1], true);
      continue;
    }
    const link = block.text.match(LINK_LINE);
    if (link) {
      section.link = link[1];
      section.linkAuthor = `@${link[2]}`;
      continue;
    }
    const author = block.text.match(SECTION_AUTHOR);
    if (author) {
      section.author = `@${author[1]}`;
      continue;
    }
    if (IMAGE_ONLY.test(block.text)) continue;

    // A feature heading in a post describes one feature, but a "New" or "Features" heading lists them as
    // "**Lead.**" bullets, a row each.
    const rowsAllowed = mode === 'notes' || section.type !== 'feature';
    const leadBlock = rowsAllowed
      ? block.kind === 'item' || block.kind === 'paragraph'
      : block.kind === 'item' && section.own === 'feature';
    if (leadBlock && /^\*\*[^*]+\*\*/.test(block.text)) {
      for (const entry of stack) entry.leads += 1;
      const row = leadRow(block.text, section, { source, url: sectionUrl(section) });
      if (row) rows.push(row);
      continued = row && /:$/.test(plainText(block.text)) ? row : null;
      continue;
    }
    const note = block.kind === 'quote' && block.text.match(/^\*\*(?:note|important|warning)\b[^*]*\*\*:?\s*(.+)$/i);
    if (rowsAllowed && note) {
      const text = capitalize(plainText(note[1]));
      const title = titleSentence(text);
      addWarning(section, block, title, text.slice(title.length).trim());
      continue;
    }
    if (block.kind === 'callout' && (section.type === 'action' || /warning|caution|danger/i.test(block.variant))) {
      addWarning(section, block, plainText(block.title), plainText(block.text));
      continue;
    }
    if (continued && block.kind === 'item') {
      continued.detail = appendText(continued.detail, plainText(block.text));
      continue;
    }
    continued = null;
    // Anything else describes the section itself.
    section.text = appendText(section.text, plainText(block.text));
    section.raw += ` ${block.text}`;
  }
  while (stack.length) close(stack.pop());

  // Bold paragraphs of the introduction, such as "**Every 3.x installation should upgrade.**", come first.
  const introNotices = (mode === 'notes' ? intro : [])
    .filter(
      (block) =>
        block.kind === 'paragraph' &&
        /^\*\*/.test(block.text) &&
        !/^\*\*(released|upstream|full changelog)\b/i.test(block.text)
    )
    .map((block) => plainText(block.text));
  return { rows: rows.filter(Boolean), notices: [...new Set([...introNotices, ...notices])], intro };
}

// An explicit "TL;DR:" line, otherwise the first prose paragraph of the introduction.
function summaryOf(body, intro) {
  const explicit = body.match(/^\s*(?:\*\*)?TL;?DR:?(?:\*\*)?:?\s*(.+)$/im);
  if (explicit) return truncate(plainText(explicit[1]), MAX_SUMMARY_LENGTH);
  for (const block of intro) {
    if (block.kind !== 'paragraph' || !/^[A-Z]/.test(block.text)) continue;
    if (/^(release notes|please see|we are pleased|full changelog)/i.test(block.text)) continue;
    return truncate(sentences(plainText(block.text), 2), MAX_SUMMARY_LENGTH);
  }
  return null;
}

// "Mage-OS 3.5.0 – Emergency Security Release" gives "Emergency security release".
function kindOf(version, postTitle, summary) {
  const fromPost = postTitle?.match(/[–—-]\s*([^–—-]*release)\s*$/i)?.[1];
  if (fromPost) return capitalize(fromPost.toLowerCase());
  if (/emergency security release/i.test(summary ?? '')) return 'Emergency security release';
  if (/security release/i.test(summary ?? '')) return 'Security release';
  if (/maintenance release/i.test(summary ?? '')) return 'Maintenance release';
  if (/^\d+\.0\.0$/.test(version)) return 'Major release';
  return 'Release';
}

function releasePost(version) {
  if (!existsSync(postDirectory)) return null;
  const suffix = `mage-os-${version.replaceAll('.', '-')}-release`;
  const file = readdirSync(postDirectory).find((name) => name.replace(/\.mdx?$/, '').endsWith(suffix));
  if (!file) return null;
  const source = readFileSync(resolve(postDirectory, file), 'utf8').replace(/\r\n?/g, '\n');
  const frontMatter = source.match(/^---\n([\s\S]*?)\n---\n/);
  const fields = {};
  for (const line of frontMatter?.[1].split('\n') ?? []) {
    const field = line.match(/^(\w+):\s*(.*)$/);
    if (field) fields[field[1]] = field[2].replace(/^(['"])(.*)\1$/, '$2');
  }
  const slug = file.replace(/\.mdx?$/, '');
  return {
    fields,
    body: frontMatter ? source.slice(frontMatter[0].length) : source,
    url: `${SITE_URL}/${(fields.category ?? 'releases').toLowerCase()}/${slug}/`,
  };
}

// --- Pull requests --------------------------------------------------------------------------------

const PULL_REQUEST_FIELDS =
  '... on PullRequest { number title url mergedAt body author { login } ' +
  'labels(first: 20) { nodes { name } } files(first: 100) { nodes { path } } }';

function fetchPullRequests(numbers) {
  const [owner, name] = REPOSITORY.split('/');
  const query = (batch) =>
    `query { repository(owner: "${owner}", name: "${name}") { ${batch
      .map((number) => `pr${number}: issueOrPullRequest(number: ${number}) { ${PULL_REQUEST_FIELDS} }`)
      .join('\n')} } }`;
  const pullRequests = new Map();
  const collect = (response) => {
    for (const pullRequest of Object.values(response.data.repository)) {
      if (pullRequest?.number) pullRequests.set(pullRequest.number, pullRequest);
    }
  };
  for (let start = 0; start < numbers.length; start += GRAPHQL_BATCH_SIZE) {
    const batch = numbers.slice(start, start + GRAPHQL_BATCH_SIZE);
    try {
      collect(ghApi(['graphql', '-f', `query=${query(batch)}`]));
    } catch {
      // A number that does not exist fails the whole batch, so ask for each one on its own.
      for (const number of batch) {
        try {
          collect(ghApi(['graphql', '-f', `query=${query([number])}`]));
        } catch (error) {
          console.warn(`Skipping #${number}: ${String(error.stderr ?? error.message).trim()}`);
        }
      }
    }
  }
  return pullRequests;
}

// Version tags, newest first, with the day each was tagged. A version counts as released once it is
// tagged, whether or not it has a GitHub release or a release post yet.
function versionTags() {
  const [owner, name] = REPOSITORY.split('/');
  const { data } = ghApi([
    'graphql',
    '-f',
    `query=query { repository(owner: "${owner}", name: "${name}") { refs(refPrefix: "refs/tags/", first: 100, ` +
      'orderBy: {field: TAG_COMMIT_DATE, direction: DESC}) { nodes { name target { ' +
      '... on Tag { tagger { date } } ... on Commit { committedDate } } } } } }',
  ]);
  return data.repository.refs.nodes
    .filter((ref) => VERSION_TAG.test(ref.name))
    .map((ref) => {
      const taggedAt = ref.target.tagger?.date ?? ref.target.committedDate;
      return { name: ref.name, taggedAt, date: taggedAt.slice(0, 10) };
    });
}

// The pull requests merged into main after `from` and up to `to` (ISO times; `to` may be null for "until
// now"). Each release tag is main at the time plus one release commit, so the time between two tags gives
// the changes of a release, the same pull requests as the commits between the tags. Unlike the commits, it
// only counts pull requests merged into Mage-OS: upstream Magento commits, thousands in a release that
// moves to a new Magento version, cost nothing.
function pullRequestsMergedBetween(from, to) {
  // Search ranges include both ends; a pull request merged in the second of the earlier tag belongs to it.
  const after = new Date(Date.parse(from) + 1000).toISOString().replace('.000Z', 'Z');
  const range = to ? `${after}..${to}` : `>=${after}`;
  const numbers = [];
  for (let page = 1; ; page += 1) {
    const { items } = ghApi([
      '-X',
      'GET',
      'search/issues',
      '-f',
      `q=repo:${REPOSITORY} is:pr is:merged base:main merged:${range}`,
      '-f',
      `per_page=${SEARCH_PAGE_SIZE}`,
      '-f',
      `page=${page}`,
    ]);
    numbers.push(...items.map((item) => item.number));
    if (items.length < SEARCH_PAGE_SIZE) return numbers.sort((a, b) => a - b);
  }
}

// "2.4.9" by Mage-OS version, or an empty map when the list cannot be read: it only adds a link.
function upstreamVersions() {
  try {
    const versions = ghApi(['-H', 'Accept: application/vnd.github.raw+json', VERSIONS_PATH]);
    return new Map(
      Object.values(versions)
        .filter((entry) => entry.upstream)
        .map((entry) => [entry.magento.split(':').pop(), entry.upstream])
    );
  } catch (error) {
    console.warn(`Not linking Magento release notes: ${String(error.stderr ?? error.message).trim()}`);
    return new Map();
  }
}

// Adobe's release notes of a Magento Open Source version: "2.4.9", or "2.4.8-p5" on the patches page.
function upstreamNotesUrl(version) {
  const patch = version.match(/^(\d+)\.(\d+)\.(\d+)-p\d+$/);
  if (patch) return `${ADOBE_NOTES_URL}/security-patches/${patch.slice(1).join('-')}-patches`;
  if (/^\d+\.\d+\.\d+$/.test(version)) return `${ADOBE_NOTES_URL}/magento-open-source/${version.replaceAll('.', '-')}`;
  return null;
}

const isTestOrTooling = (path) =>
  /(^|\/)Test\//.test(path) || path.startsWith('dev/tests/') || path.startsWith('.github/') || path === '.gitignore';

function moduleOf(paths) {
  const weights = new Map();
  for (const path of paths) {
    let name =
      path.match(/^app\/code\/Magento\/([^/]+)\//)?.[1] ??
      path.match(/^dev\/tests\/\w+\/testsuite\/Magento\/([^/]+)\//)?.[1] ??
      path.match(/^lib\/internal\/Magento\/(Framework)\//)?.[1] ??
      null;
    if (!name && path.startsWith('setup/')) name = 'Setup';
    if (!name && path.startsWith('.github/')) name = 'CI';
    if (!name && (!path.includes('/') || /^(pub|app\/etc)\//.test(path))) name = 'Project';
    if (name) weights.set(name, (weights.get(name) ?? 0) + (isTestOrTooling(path) ? 0.2 : 1));
  }
  return [...weights.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

// A label decides. Without one, "security" needs the title to say so, and "breaking" is never guessed.
function typeOf(pullRequest, paths, title, prefixType) {
  const labels = pullRequest.labels.nodes.map((label) => label.name);
  const labelled = TYPES.find((type) => labels.some((label) => LABEL_TYPES[type].test(label)));
  if (labelled) return labelled;
  if (SECURITY_TITLE.test(pullRequest.title)) return 'security';
  if (
    (paths.length && paths.every((path) => isTestOrTooling(path) || /\.md$/i.test(path))) ||
    INTERNAL_TITLE.test(title)
  )
    return 'internal';
  if (prefixType) return prefixType;
  if (/^(add|bundle|ship|introduce|support|allow)\b/i.test(title) && !FIX_WORDS.test(title)) return 'feature';
  if (/\b(speed up|faster|performance)\b/i.test(title)) return 'perf';
  if (/^(update|upgrade|bump)\s+\S+\s+to\b/i.test(title)) return 'deps';
  return 'fix';
}

// "### Release note" and "### Upgrade impact" in the pull request template.
export function templateSection(body, name) {
  const match = body.match(new RegExp(`^#{2,4}\\s*${name}\\b[^\\n]*\\n([\\s\\S]*?)(?=^#{1,4}\\s|(?![\\s\\S]))`, 'im'));
  const text = match ? plainText(match[1]) : '';
  // "None", "N/A" or "None. This only changes SECURITY.md." all mean there is no note.
  return /^(?:(?:none|n\/a|not applicable)(?:$|[.:]|\s+[-–—]\s+)|(?:no|-)\.?$)/i.test(text) ? '' : text;
}

function firstParagraph(body) {
  for (const paragraph of withoutComments(body).split(/\n\s*\n/)) {
    const text = paragraph.trim();
    if (!text || /^(#|\||```|- \[|\* \[|>)/.test(text) || text.length < 60 || text.endsWith(':')) continue;
    // Notes about the pull request itself rather than the change.
    if (
      /^((cherry-pick|backport|port) of|(this )?(continues|supersedes|replaces|follows up on)\b|follow-up (to|of)\b)/i.test(
        text
      )
    )
      continue;
    return truncate(plainText(text.replace(/^(\d+[.)]|[-*+])\s+/, '')), MAX_DETAIL_LENGTH);
  }
  return '';
}

// Moves references out of a pull request title ("Fix #12: …", "Backport magento/magento2#123: …",
// "(cherry-pick magento/magento2#123)", "AC-14999: …") and drops "[4.x]" and type prefixes.
function cleanTitle(title) {
  const refs = [];
  let prefixType = null;
  let text = title.trim().replace(/^\[\d+\.x\]\s*/, '');
  const take = (pattern, format) => {
    const match = text.match(pattern);
    if (!match) return;
    refs.push(format(match));
    text = text.replace(match[0], match.index === 0 ? '' : ' ').trim();
  };
  take(/^(ACP?2?E?-\d+):\s*/, (match) => match[1]);
  take(/^fix(?:es)?\s+(#\d+):\s*/i, (match) => `fixes ${match[1]}`);
  take(/^backport\s+(magento\/magento2#\d+):\s*/i, (match) => `backport of ${match[1]}`);
  for (const [pattern, type] of TITLE_PREFIXES) {
    const match = text.match(pattern);
    if (match) {
      prefixType = type;
      text = text.slice(match[0].length);
      break;
    }
  }
  take(/\s*\(cherry-pick(?: of)?\s+((?:magento\/magento2)?#\d+)\)/i, (match) => `backport of ${match[1]}`);
  take(/\s*\((?:fixes|closes)\s+(#\d+)\)/i, (match) => `fixes ${match[1]}`);
  text = text.replace(/\s*\((?:#\d+|\d+\.\d+\+)\)$/, '').trim();
  return { title: capitalize(text), refs, prefixType };
}

export function rowFromPullRequest(pullRequest) {
  const paths = pullRequest.files.nodes.map((file) => file.path);
  const body = (pullRequest.body ?? '').replace(/\r\n?/g, '\n');
  const note = templateSection(body, 'Release note');
  // GitHub shows titles as text apart from `code`, so only the backticks go.
  const { title, refs, prefixType } = cleanTitle(pullRequest.title.replaceAll('`', ''));
  const noteTitle = note ? titleSentence(note) : '';
  return makeRow({
    type: typeOf(pullRequest, paths, title, prefixType),
    title: noteTitle || title,
    url: pullRequest.url,
    ref: `#${pullRequest.number}`,
    module: moduleOf(paths),
    author: pullRequest.author?.login ? `@${pullRequest.author.login}` : null,
    date: pullRequest.mergedAt?.slice(0, 10) ?? null,
    refs,
    detail: (note && note.slice(noteTitle.length).trim()) || firstParagraph(body),
    impact: truncate(templateSection(body, 'Upgrade impact'), MAX_DETAIL_LENGTH),
    source: 'pr',
  });
}

const isListed = (pullRequest) =>
  !SKIPPED_TITLE.test(pullRequest.title) && !pullRequest.labels.nodes.some((label) => SKIP_LABEL.test(label.name));

// Drops reverts together with what they revert: "Revert PRs #215 and #237 (…)" or 'Revert "Title"'.
function withoutReverts(pullRequests) {
  const reverted = new Set();
  for (const pullRequest of pullRequests) {
    if (!/^revert\b/i.test(pullRequest.title)) continue;
    reverted.add(pullRequest.number);
    for (const [, number] of pullRequest.title.matchAll(/#(\d+)/g)) reverted.add(Number(number));
    const quoted = pullRequest.title.match(/^revert\s+"(.+)"$/i)?.[1];
    for (const candidate of pullRequests) if (candidate.title === quoted) reverted.add(candidate.number);
  }
  return pullRequests.filter((pullRequest) => !reverted.has(pullRequest.number));
}

// Keeps the first of several rows with the same title, such as one fix merged into two branches.
function withoutDuplicates(rows) {
  const seen = new Set();
  return rows.filter((row) => {
    const key = row.title.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

const referencedNumbers = (row) =>
  [row.ref, ...row.refs].filter((ref) => /^#\d+$/.test(ref ?? '')).map((ref) => Number(ref.slice(1)));

// Most important type first. Hand-written rows keep their order; pull requests go newest first.
function sortRows(rows) {
  return rows
    .map((row, position) => ({ row, position }))
    .sort(
      (a, b) =>
        TYPES.indexOf(a.row.type) - TYPES.indexOf(b.row.type) ||
        Number(a.row.source === 'pr') - Number(b.row.source === 'pr') ||
        (a.row.source === 'pr' ? (b.row.date ?? '').localeCompare(a.row.date ?? '') : 0) ||
        a.position - b.position
    )
    .map(({ row }) => ({ ...row, detail: truncate(row.detail, MAX_DETAIL_LENGTH) }));
}

// --- Main -----------------------------------------------------------------------------------------

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const tags = versionTags();
  if (tags.length === 0) throw new Error(`${REPOSITORY} has no version tags`);
  const publishedReleases = new Map(
    ghApi([`repos/${REPOSITORY}/releases?per_page=100`])
      .filter((release) => !release.draft && !release.prerelease)
      .map((release) => [release.tag_name, release])
  );

  const upstreams = upstreamVersions();

  const releases = tags
    .map((tag, index) => {
      const release = publishedReleases.get(tag.name) ?? null;
      const body = (release?.body ?? '').replace(/\r\n?/g, '\n');
      const post = releasePost(tag.name);
      const date =
        body.match(/\*\*Released:\*\*\s*(\d{4}-\d{2}-\d{2})/)?.[1] ??
        post?.fields.publishDate?.slice(0, 10) ??
        tag.date;
      return { version: tag.name, tag, previous: tags[index + 1] ?? null, release, body, post, date };
    })
    .sort((a, b) => b.date.localeCompare(a.date) || compareVersions(b.version, a.version))
    .slice(0, RELEASES_SHOWN)
    .map(({ version, tag, previous, release, body, post, date }) => {
      // A tag without a GitHub release links to its changes on GitHub instead.
      const githubUrl =
        release?.html_url ??
        (previous ? `${REPOSITORY_URL}/compare/${previous.name}...${version}` : `${REPOSITORY_URL}/tree/${version}`);
      const notesUrl = body.match(/https:\/\/mage-os\.org\/releases\/[\w-]+/)?.[0].concat('/') ?? post?.url ?? null;
      const notes = parseMarkdown(body, { mode: 'notes', url: githubUrl, source: 'release-notes' });
      // Hand-written notes replace the release post. Generated notes give no rows of their own, even when a
      // .github/release.yml sorts them under headings such as "Security".
      const postNotes =
        post && notes.rows.length === 0
          ? parseMarkdown(post.body, { mode: 'post', url: notesUrl ?? post.url, source: 'post' })
          : null;
      // The pull requests of a GitHub release are in its generated "What's Changed" list; those of a tag
      // alone were merged between the tag before it and this one.
      const listed = [];
      for (const line of body.split('\n')) {
        const number = Number(line.replace(/^\*\s+/, '').match(GENERATED_ITEM)?.[1]);
        if (number && !listed.includes(number)) listed.push(number);
      }
      if (!release && previous) listed.push(...pullRequestsMergedBetween(previous.taggedAt, tag.taggedAt));
      // A release on a new Magento version also has every change of that version, which is not listed.
      const upstream = upstreams.get(version) ?? null;
      const newUpstream = upstream && previous && upstreams.get(previous.name) !== upstream ? upstream : null;
      const tldr =
        summaryOf(body, notes.intro) ??
        (post?.fields.excerpt ? truncate(post.fields.excerpt, MAX_SUMMARY_LENGTH) : null);
      return {
        listed,
        rows: postNotes?.rows ?? notes.rows,
        entry: {
          version,
          title: version,
          date,
          kind: kindOf(version, post?.fields.title, tldr),
          upstream:
            body.match(/\*\*Upstream:\*\*\s*(.+)$/m)?.[1].trim() ??
            (upstream ? `Magento Open Source ${upstream}` : null),
          upstreamNotes: newUpstream
            ? { title: `Magento Open Source ${newUpstream}`, url: upstreamNotesUrl(newUpstream) }
            : null,
          notesUrl,
          githubUrl,
          tldr,
          notices: [...new Set([...notes.notices, ...(postNotes?.notices ?? [])])],
        },
      };
    });

  const referenced = new Set(
    releases.flatMap((release) => [...release.listed, ...release.rows.flatMap(referencedNumbers)])
  );
  const upcoming = pullRequestsMergedBetween(tags[0].taggedAt, null).filter((number) => !referenced.has(number));
  const pullRequests = fetchPullRequests([...new Set([...referenced, ...upcoming])].sort((a, b) => a - b));
  const pullRequestRows = (numbers, except = new Set()) =>
    withoutReverts(
      numbers
        .filter((number) => !except.has(number))
        .map((number) => pullRequests.get(number))
        .filter((pullRequest) => pullRequest && isListed(pullRequest))
    ).map(rowFromPullRequest);

  // Keep the issue references and upgrade impact when an upgrade note replaces a standalone PR.
  // Release notes sometimes name the issue first, so the first reference that is a pull request counts.
  function enrich(row) {
    const number = referencedNumbers(row).find((candidate) => pullRequests.has(candidate));
    if (!number) return row;
    const pullRequest = pullRequests.get(number);
    const paths = pullRequest.files.nodes.map((file) => file.path);
    const login = pullRequest.author?.login;
    const ref = `#${number}`;
    const refs = row.ref === ref ? row.refs : [row.ref, ...row.refs.filter((other) => other !== ref)];
    const pr = row.source === 'post' && row.type === 'action' ? rowFromPullRequest(pullRequest) : null;
    return {
      ...row,
      url: row.url === `${REPOSITORY_URL}/pull/${row.ref?.slice(1)}` ? pullRequest.url : row.url,
      ref,
      refs: pr ? [...new Set([...refs, ...pr.refs])] : refs,
      impact: row.impact || pr?.impact || '',
      module: moduleOf(paths) ?? row.module,
      date: pullRequest.mergedAt?.slice(0, 10) ?? row.date,
      author: row.author ?? login ?? null,
      authorUrl: row.author ? row.authorUrl : login ? `https://github.com/${login}` : null,
    };
  }

  const output = {
    repository: REPOSITORY,
    releases: [
      {
        version: 'upcoming',
        title: 'Upcoming',
        date: null,
        kind: 'Merged into main, not released yet',
        upstream: null,
        upstreamNotes: null,
        notesUrl: null,
        githubUrl: `${REPOSITORY_URL}/compare/${tags[0].name}...main`,
        tldr: null,
        notices: [],
        items: sortRows(withoutDuplicates(pullRequestRows(upcoming))),
      },
      ...releases.map(({ listed, rows, entry }) => {
        const handWritten = rows.map(enrich);
        const described = new Set(handWritten.flatMap(referencedNumbers));
        return {
          ...entry,
          items: sortRows(withoutDuplicates([...handWritten, ...pullRequestRows(listed, described)])),
        };
      }),
    ],
  };

  // JSON.stringify output laid out the way Prettier formats JSON at a print width of 120, so the generated
  // file passes `npm run check`: a list of strings stays on one line when it fits.
  const json = `${JSON.stringify(output, null, 2).replace(
    /^( *)("[^"\n]*": )?\[\n((?: *"(?:[^"\\\n]|\\.)*",?\n)+) *\](,?)$/gm,
    (list, indent, key = '', items, comma) => {
      const line = `${indent}${key}[${items
        .trim()
        .split(/,?\n\s*/)
        .join(', ')}]${comma}`;
      return line.length <= PRINT_WIDTH ? line : list;
    }
  )}\n`;
  // The file as it is now, or null on the first run. Read rather than checked, so nothing can replace it
  // between a check and the write.
  function currentOutput() {
    try {
      return readFileSync(outputPath, 'utf8');
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      throw error;
    }
  }

  const summary = output.releases.map((release) => `${release.title}: ${release.items.length}`).join(', ');
  if (dryRun) {
    console.log(`Dry run, not written. ${summary}`);
  } else if (currentOutput() === json) {
    console.log(`No changes. ${summary}`);
  } else {
    writeFileSync(outputPath, json);
    console.log(`Wrote ${outputPath}. ${summary}`);
  }
}
