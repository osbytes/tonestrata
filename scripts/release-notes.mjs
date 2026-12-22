/** Prints one version's part of the changelog, for the release page: node scripts/release-notes.mjs 0.2.0 */
import { readFileSync } from 'node:fs';

const version = process.argv[2] ?? '';
const changelog = readFileSync(new URL('../apps/server/CHANGELOG.md', import.meta.url), 'utf8');
const section = changelog.split(/^## /m).find((part) => part.split(/\r?\n/, 1)[0] === version);
if (!section) {
  console.error(`apps/server/CHANGELOG.md says nothing about ${version || 'an unnamed version'}.`);
  process.exit(1);
}
console.log(section.slice(version.length).trim());
