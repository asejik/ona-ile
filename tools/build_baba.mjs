/**
 * Sculpts Baba in 3D (tools/sculpt/baba.ts) and writes the file the game loads:
 *
 *   npm run baba
 *
 * The file is a .glb packed with gzip, which the game unpacks itself: Cloudflare sends .glb files unpacked, three
 * times the size. It is called .bin because Android's build tools unpack .gz files and rename them.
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
  const packed = gzipSync(file, { level: 9 });
  writeFileSync(resolve(root, 'src/render/baba.bin'), packed);
  console.log(`src/render/baba.bin: ${packed.length} bytes, ${file.length} unpacked`);
} finally {
  await vite.close();
}
