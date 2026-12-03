import catalogue from '~/data/lab-modules.json';

interface LabProject {
  repository: string;
  url: string;
  install: string;
  requiredMagentoVersion?: string;
}

/**
 * The migration script, as the weekly Lab catalogue refresh (scripts/refresh-lab-modules.mjs) last read it from
 * https://github.com/mage-os/migrate-m2-to-mageos. The Migration Guide, the FAQ and the releases page show it.
 */
const projects: LabProject[] = [...catalogue.modules, ...catalogue.graduatedModules];
const migrationTool = projects.find((project) => project.repository === 'migrate-m2-to-mageos');
const requiredMagentoVersion = migrationTool?.requiredMagentoVersion;

if (!migrationTool || !requiredMagentoVersion) {
  throw new Error(
    'src/data/lab-modules.json has no requiredMagentoVersion for migrate-m2-to-mageos. Run the Lab catalogue refresh.'
  );
}

/** The Magento Open Source version the migration script accepts, patch releases included (REQUIRED_MAGENTO_VERSION). */
export const migrationScriptMagentoVersion: string = requiredMagentoVersion;

/** The command that downloads and runs the migration script. */
export const migrationScriptCommand: string = migrationTool.install;

/** The migration script's repository. */
export const migrationScriptRepositoryUrl: string = migrationTool.url;
