/**
 * Sculpts Baba in 3D (tools/sculpt/baba.ts) and writes the file the game loads:
 *
 *   npm run baba
 *
 * It runs the TypeScript through Vite's module loader, like tools/bake_places.mjs.
 */
import { writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { createServer } from 'vite';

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
  const { buildBaba } = await vite.ssrLoadModule('/tools/sculpt/baba.ts');
  const file = buildBaba();
  writeFileSync(resolve(root, 'src/render/baba.glb'), file);
  console.log(`src/render/baba.glb: ${file.length} bytes, ${gzipSync(file).length} gzipped`);
} finally {
  await vite.close();
}
