/**
 * Pages are built as folders (about/index.html), which Cloudflare Pages serves at /about/ and
 * redirects /about to. With `site.trailingSlash: true` in src/config.yaml, getPermalink() and
 * getCanonical() end page URLs in a slash; this does the same for links written by hand.
 */
const SITE_ORIGIN = 'https://mage-os.org';

/** Adds the trailing slash to a link to one of the site's pages. Files, anchors and other sites stay as they are. */
export function withTrailingSlash(href: string): string {
  const origin = href.startsWith(`${SITE_ORIGIN}/`) ? SITE_ORIGIN : '';
  const link = href.slice(origin.length);
  if (!link.startsWith('/') || link.startsWith('//')) return href;

  const end = link.search(/[?#]/);
  const path = end === -1 ? link : link.slice(0, end);
  const rest = end === -1 ? '' : link.slice(end);
  const lastSegment = path.slice(path.lastIndexOf('/') + 1);
  if (path.endsWith('/') || /\.[a-z][a-z0-9]{1,4}$/i.test(lastSegment)) return href;

  return `${origin}${path}/${rest}`;
}
