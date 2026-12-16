import { getRssString } from '@astrojs/rss';

import { SITE, I18N } from 'astrowind:config';
import { getPermalink } from '~/utils/permalinks';
import {
  CHANGE_TYPES,
  changeType,
  changelogReleases,
  escapeHtml,
  releaseAnchor,
  upstreamNotesHtml,
  type ChangeType,
} from '~/utils/changelog';

// One item per release: its summary, notices and changes grouped by type, without the unreleased changes.
export const GET = async () => {
  // The channel links to the page; item links are absolute.
  const changelogUrl = new URL(getPermalink('/product/changelog'), import.meta.env.SITE).href;
  const items = changelogReleases()
    .filter((release) => release.version !== 'upcoming' && release.date)
    .map((release) => {
      const groups = (Object.keys(CHANGE_TYPES) as ChangeType[])
        .map((type) => {
          const changes = release.items.filter((item) => changeType(item) === type);
          if (changes.length === 0) return '';
          const list = changes
            .map((item) => {
              const module = item.module ? ` (${escapeHtml(item.module)})` : '';
              return `<li><a href="${escapeHtml(item.url)}">${escapeHtml(item.title)}</a>${module}</li>`;
            })
            .join('');
          return `<h3>${escapeHtml(CHANGE_TYPES[type].label)}</h3><ul>${list}</ul>`;
        })
        .join('');
      const notices = release.notices.map((notice) => `<p><strong>${escapeHtml(notice)}</strong></p>`).join('');
      const summary = release.tldr ? `<p>${escapeHtml(release.tldr)}</p>` : '';
      const upstream = release.upstreamNotes ? `<p>${upstreamNotesHtml(release)}</p>` : '';

      return {
        title: `Mage-OS ${release.title} – ${release.kind}`,
        // A release without a post links to its section of the changelog.
        link: release.notesUrl ?? `${changelogUrl}#${releaseAnchor(release.version)}`,
        pubDate: new Date(`${release.date}T12:00:00Z`),
        description: release.tldr ?? `${release.items.length} changes`,
        content: `${summary}${upstream}${notices}${groups}`,
      };
    });

  const rss = await getRssString({
    title: `${SITE.name} Changelog`,
    description: 'Every change in Mage-OS, one line each, newest release first.',
    site: changelogUrl,
    items,
    trailingSlash: SITE.trailingSlash,
    customData: `<language>${I18N?.language || 'en'}</language>`,
  });

  return new Response(rss, {
    headers: {
      'Content-Type': 'application/xml',
    },
  });
};
