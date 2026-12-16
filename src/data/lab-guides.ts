// Graduation tracks repository ownership. Check bundle membership against a specific distribution release.
export const bundledVersion = '4.2.0';

export const labGuides: Record<string, { page: string; bundled: boolean }> = {
  directory: {
    page: 'mage-os-module-inventory-reservations-grid-and-extension-directory#content-mageosextensiondirectory',
    bundled: true,
  },
  'module-admin-activity-log': { page: 'mage-os-module-admin-activity-log', bundled: true },
  'module-aeo': { page: 'mage-os-module-aeo', bundled: true },
  'module-ai-base': { page: 'mage-os-module-ai-base-and-automatic-translation#content-mageosaibase', bundled: true },
  'module-automatic-translation': {
    page: 'mage-os-module-ai-base-and-automatic-translation#content-mageosautomatictranslation',
    bundled: true,
  },
  'module-faq': { page: 'mage-os-module-faq', bundled: true },
  'module-inventory-reservations-grid': {
    page: 'mage-os-module-inventory-reservations-grid-and-extension-directory#content-mageosinventoryreservationsgrid',
    bundled: true,
  },
  'module-page-builder-widget': {
    page: 'mage-os-module-page-builder-widget-and-template-import-export#content-mageospagebuilderwidget',
    bundled: true,
  },
  'module-pagebuilder-template-import-export': {
    page: 'mage-os-module-page-builder-widget-and-template-import-export#content-mageospagebuildertemplateimportexport',
    bundled: true,
  },
  'module-passkey-auth': { page: 'mage-os-module-passkey-auth', bundled: true },
  'module-rma': { page: 'mage-os-module-rma', bundled: true },
  'module-seo': { page: 'mage-os-module-seo', bundled: true },
  'module-shopping-feed': { page: 'mage-os-module-shopping-feed', bundled: true },
  'module-theme-adminhtml-switcher': { page: 'mage-os-module-theme-adminhtml-switcher', bundled: true },
  'module-theme-optimization': { page: 'mage-os-module-theme-optimization', bundled: true },
  'module-blog': { page: 'mage-os-lab-blog', bundled: false },
  'module-catalog-data-ai': { page: 'mage-os-lab-catalog-data-ai', bundled: false },
};
