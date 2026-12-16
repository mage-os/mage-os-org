import fs from 'node:fs/promises';
import path from 'node:path';

import type { APIRoute, GetStaticPaths } from 'astro';

import { renderSkill } from '~/integrations/agentSkills';
import { getLatestSpecs } from '~/utils/systemSpecs';

const SKILLS_DIR = path.join(process.cwd(), 'src/skills');

export const getStaticPaths: GetStaticPaths = async () => {
  const entries = await fs.readdir(SKILLS_DIR, { withFileTypes: true });
  return entries.filter((entry) => entry.isDirectory()).map((entry) => ({ params: { skill: entry.name } }));
};

/** Publishes a skill template with the current Mage-OS version and system requirements filled in. */
export const GET: APIRoute = async ({ params }) => {
  const template = await fs.readFile(path.join(SKILLS_DIR, String(params.skill), 'SKILL.md'), 'utf8');
  return new Response(renderSkill(template, await getLatestSpecs()), {
    headers: { 'Content-Type': 'text/markdown; charset=utf-8' },
  });
};
