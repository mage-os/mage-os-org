# AGENTS.md

The Mage-OS marketing website (https://mage-os.org) is a static Astro 7 site on the AstroWind theme with Tailwind CSS 3 and TypeScript. Client code is plain TypeScript in `<script>` tags.

Cloudflare Pages deploys every push to `main`, gives each pull request a preview URL and rebuilds daily. Editors also commit content to `main` through Sveltia CMS (`/admin`, configured in `public/admin/config.yml`).

## Commands

Use the Node.js version in `.node-version` and npm.

- `npm ci`: install. If `sharp` fails to install, rerun with `SHARP_IGNORE_GLOBAL_LIBVIPS=1`.
- `npm run dev`: dev server at http://localhost:4321.
- `npm run build`: production build into `dist/`.
- `npm run check`: `astro check`, ESLint, Prettier and the unit tests. Run it before every commit; CI runs the same.
- `npm run fix`: apply ESLint and Prettier fixes.
- `npm test`: unit tests in `tests/` (Node test runner).
- `npm run test:a11y`: build, then pa11y.

## Layout

- `src/pages/`: file-based routes; `[...blog]/` renders posts and listings.
- `src/components/`: `ui/` (building blocks), `widgets/` (page sections), `blog/`, `common/` (head tags, analytics, consent).
- `src/data/`: `post/`, `events/`, `authors/`, plus generated and settings files. Schemas are in `src/content.config.ts`.
- `src/navigation.ts`: header and footer menus. `src/config.yaml`: site URL, SEO defaults, blog settings.
- `src/integrations/`: build steps that run on the finished HTML.
- `public/`: served as-is (`_headers`, `_redirects`, `robots.txt`, `admin/`).

## Code

Components, page skeleton and styling patterns: `docs/DEVELOPMENT-GUIDE.md`. Read it before building a page or component.

- Reuse components from `src/components/ui` and `widgets` before writing new ones.
- Every color utility needs a `dark:` variant.
- Use `Callout` instead of `<blockquote>` and `CodeBlock` for code.
- Import from `src` with `~/`. Icons: `<Icon name="tabler:..." />` from `astro-icon/components`.
- Images live in `src/assets/images/` and render through `~/components/common/Image.astro`. Meaningful images need alt text; decorative ones get `alt=""`.
- Build internal links with `getPermalink()` from `~/utils/permalinks`.
- Pass `{ title, description }` as `metadata` to the layout. The title template appends ` | Mage-OS`.
- Pages use View Transitions: scripts that touch the DOM must run on `astro:page-load`, not only on first load.
- Keep heading levels in order, label controls, and keep keyboard navigation and contrast intact. CI runs pa11y and Lighthouse.
- Don't add a dependency for something a few lines of code can do.
- Add new pages to `src/navigation.ts` if they belong in the menus.

## Content

Full guide, including the checklist for a new Mage-OS release: `docs/CONTENT-MANAGEMENT.md`. Audiences and messaging: `docs/PERSONAS.md`, `docs/WEBSITE-STRATEGY.md`.

- Posts: `src/data/post/YYYY-MM-DD-slug.md` (`.mdx` to use components). The URL is `/<category slug>/<file name>`.
- Events: `src/data/events/YYYY-MM-DD-slug.md`.
- Moving or removing a page needs a 301 in `public/_redirects` (exact paths).
- Don't edit `src/data/lab-modules.json` by hand; `npm run refresh:labs` generates it.
- System requirements and the latest Mage-OS version are fetched from mage-os/github-actions at build time. `src/data/system-specs-config.yaml` overrides minimum and recommended versions.
- A schema change in `src/content.config.ts` needs the same change in `public/admin/config.yml`.
- Write US English, plainly, for an international audience.

## Pull requests

- Branch from `main`: `fix/...`, `feature/...` or `content/...`.
- Commit messages and PR titles are imperative, sentence case, without prefixes: "Add Meet Magento Florida 2027 event".
- Run `npm run check` and `npm run build` first.
- For visual changes, check light and dark mode on mobile and desktop, and attach screenshots.
- Never commit secrets. Settings such as `DONATION_CAMPAIGN_ENABLED` are Cloudflare Pages build variables.
