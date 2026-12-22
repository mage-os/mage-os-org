// The existing site container initializes this Mage-OS web stream.
const GA4_DESTINATION = 'G-SHPYWZSV00';

type AnalyticsWindow = Window & {
  getCkyConsent?: () => { categories?: { analytics?: boolean } } | undefined;
  gtag?: (command: 'event', name: string, parameters: Record<string, string | boolean>) => void;
};

export function emitAnalyticsEvent(site: AnalyticsWindow, event: string, parameters: Record<string, string | boolean>) {
  try {
    const { getCkyConsent, gtag } = site;
    if (!gtag || getCkyConsent?.()?.categories?.analytics !== true) return false;

    gtag('event', event, { ...parameters, send_to: GA4_DESTINATION });
    return true;
  } catch {
    // Blocked or unavailable analytics must never interrupt the visitor.
    return false;
  }
}

export function createSearchTracker(site: AnalyticsWindow) {
  let lastSentTerm: string | undefined;

  return (value: string) => {
    const term = value.trim();
    if (term.length < 3 || term === lastSentTerm) return;

    if (emitAnalyticsEvent(site, 'view_search_results', { search_term: term })) lastSentTerm = term;
  };
}
