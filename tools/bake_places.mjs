/**
 * Map C3b: adds the story's fixed places (pickup stops, workshop, challenge boards) to a zone file made by
 * tools/build_zone.py, so the game doesn't search the whole city for them at every start.
 *
 *   node tools/bake_places.mjs public/zones/ilorin.json
 *
 * It runs the game's own code (src/world/places.ts) through Vite's module loader, so there is one version of the
 * rules; tests/unit/city.test.ts checks that the file still matches it.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const file = process.argv[2];
if (!file) {
  console.error('Usage: node tools/bake_places.mjs <zone.json>');
  process.exit(1);
}
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const vite = await createServer({
  root,
  configFile: false,
  appType: 'custom',
  logLevel: 'error',
  optimizeDeps: { noDiscovery: true },
  server: { middlewareMode: true, watch: null, hmr: false, ws: false },
});
try {
  const load = (path) => vite.ssrLoadModule(path);
  const { parseArea, parseZone } = await load('/src/world/zone.ts');
  const { bakePlaces } = await load('/src/world/places.ts');
  const { KEKE } = await load('/src/sim/vehicle.ts');
  const { CHALLENGES } = await load('/src/story/content.ts');

  // The rest of the file stays exactly as build_zone.py wrote it; the places go on the end.
  const text = readFileSync(file, 'utf8');
  const old = text.lastIndexOf(',"places":');
  const body = old >= 0 ? text.slice(0, old) : text.trimEnd().replace(/\}$/, '');
  const zone = parseZone(JSON.parse(`${body}}`));
  const folder = file.replace(/\.json$/, '');
  const places = await bakePlaces(zone, CHALLENGES, KEKE.radius, (c, r) =>
    parseArea(JSON.parse(readFileSync(`${folder}/t${c}_${r}.json`, 'utf8'))),
  );
  writeFileSync(file, `${body},"places":${JSON.stringify(places)}}`);
  console.log(
    `places: ${places.spots.length} stops, workshop ${places.workshop ? 'yes' : 'no'}, ${places.challenges.length} challenges`,
  );
} finally {
  await vite.close();
}
