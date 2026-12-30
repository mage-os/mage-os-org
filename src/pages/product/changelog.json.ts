import { changelogData } from '~/utils/changelog';

// The data behind /product/changelog, for tools and scripts.
export const GET = () =>
  new Response(JSON.stringify(changelogData), {
    headers: {
      'Content-Type': 'application/json',
    },
  });
