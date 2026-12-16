import data from '~/data/changelog.json';

/** One change, as written by scripts/refresh-changelog.mjs. */
export interface ChangelogItem {
  type: string;
  title: string;
  url: string;
  ref: string | null;
  module: string | null;
  author: string | null;
  authorUrl: string | null;
  date: string | null;
  refs: string[];
  detail: string;
  impact: string;
  source: string;
}

export interface ChangelogRelease {
  version: string;
  title: string;
  date: string | null;
  kind: string;
  upstream: string | null;
  /** Set when the release moves to a new Magento version, whose own changes are not listed. */
  upstreamNotes: { title: string; url: string | null } | null;
  notesUrl: string | null;
  githubUrl: string | null;
  tldr: string | null;
  notices: string[];
  items: ChangelogItem[];
}

const changelog = data as { repository: string; releases: ChangelogRelease[] };

/** Change types in display order, with their filter label and row tag. The page styles each tag's colour. */
export const CHANGE_TYPES = {
  breaking: { label: 'Breaking', tag: 'breaking' },
  security: { label: 'Security', tag: 'security' },
  action: { label: 'Action needed', tag: 'action' },
  feature: { label: 'Features', tag: 'feature' },
  change: { label: 'Changes', tag: 'change' },
  perf: { label: 'Performance', tag: 'perf' },
  deps: { label: 'Dependencies', tag: 'deps' },
  fix: { label: 'Fixes', tag: 'fix' },
  internal: { label: 'Tests & CI', tag: 'tests/ci' },
} as const;

export type ChangeType = keyof typeof CHANGE_TYPES;

export const CHANGELOG_REPOSITORY = changelog.repository;

/** Releases with at least one change, newest first, after the changes that are not released yet. */
export const changelogReleases = (): ChangelogRelease[] =>
  changelog.releases.filter((release) => release.items.length > 0);

export const changeType = (item: ChangelogItem): ChangeType =>
  item.type in CHANGE_TYPES ? (item.type as ChangeType) : 'fix';

export const formatChangelogDate = (isoDate: string) =>
  new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(`${isoDate}T00:00:00Z`)
  );

/** Turns links to mage-os.org into site-relative links, so they also work on preview deployments. */
export const sitePath = (url: string) => url.replace(/^https:\/\/mage-os\.org(?=[/#]|$)/, '') || '/';

/** Links "#123", "fixes #12" or "backport of magento/magento2#123" to GitHub. Other references stay text. */
export function referenceLink(reference: string): string | null {
  const match = reference.match(/(?:([\w.-]+\/[\w.-]+))?#(\d+)$/);
  return match ? `https://github.com/${match[1] ?? CHANGELOG_REPOSITORY}/issues/${match[2]}` : null;
}

/** The link of a row's own reference: the pull request the row links to, otherwise the issue or pull request. */
export const primaryReferenceLink = (item: ChangelogItem): string | null =>
  item.ref && item.url.endsWith(`/pull/${item.ref.slice(1)}`) ? item.url : item.ref ? referenceLink(item.ref) : null;

/** The released versions, newest first, without "Upcoming". */
export const releasedVersions = (): ChangelogRelease[] =>
  changelogReleases().filter((release) => release.version !== 'upcoming');

/** The changes not released yet, or null when there are none. */
export const upcomingChanges = (): ChangelogRelease | null =>
  changelogReleases().find((release) => release.version === 'upcoming') ?? null;

/** The release a release post is about, from the post's slug ("2026-12-14-mage-os-4-2-0-release"). */
export function releaseForPost(slug: string): ChangelogRelease | null {
  const version = slug
    .match(/mage-os-(\d+)-(\d+)-(\d+)-release$/)
    ?.slice(1)
    .join('.');
  return version ? (releasedVersions().find((release) => release.version === version) ?? null) : null;
}

/** How many changes of each type a release has, in display order, leaving out tests and CI. */
export const typeCounts = (release: ChangelogRelease) =>
  (Object.keys(CHANGE_TYPES) as ChangeType[])
    .filter((type) => type !== 'internal')
    .map((type) => ({ type, count: release.items.filter((item) => changeType(item) === type).length }))
    .filter(({ count }) => count > 0);

/** "1 security fix", "3 features", for the summaries outside the changelog page. */
export function countLabel(type: ChangeType, count: number): string {
  const [one, many] = {
    breaking: ['breaking change', 'breaking changes'],
    security: ['security fix', 'security fixes'],
    action: ['action needed', 'actions needed'],
    feature: ['feature', 'features'],
    change: ['change', 'changes'],
    perf: ['performance change', 'performance changes'],
    deps: ['dependency update', 'dependency updates'],
    fix: ['fix', 'fixes'],
    internal: ['test or CI change', 'test or CI changes'],
  }[type];
  return `${count} ${count === 1 ? one : many}`;
}

/** The id of a release's section on the changelog page: "release-4-2-0" or "release-upcoming". */
export const releaseAnchor = (version: string) => `release-${version.replaceAll('.', '-')}`;

export const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);

/**
 * "Plus every change in Magento Open Source 2.4.9: Adobe's release notes." as HTML, for a release on a
 * new Magento version, whose own changes are not listed. Built as one string, so no line break of the
 * template puts a space before the colon or the full stop.
 */
export function upstreamNotesHtml(release: ChangelogRelease, lead = 'Plus every change in'): string | null {
  const notes = release.upstreamNotes;
  if (!notes) return null;
  const link = notes.url ? `: <a href="${escapeHtml(notes.url)}">Adobe's release notes</a>` : '';
  return `${escapeHtml(lead)} ${escapeHtml(notes.title)}${link}.`;
}

/** The whole changelog, for the JSON feed. */
export const changelogData = changelog;
