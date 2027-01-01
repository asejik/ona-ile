/**
 * Sculpts a person in 3D (tools/sculpt/<who>.ts) and writes the file the game loads, src/render/<who>.bin:
 *
 *   npm run baba
 *   npm run mama
 *
 * The file is a .glb packed with gzip, which the game unpacks itself: Cloudflare sends .glb files unpacked, three
 * times the size. It is called .bin because Android's build tools unpack .gz files and rename them.
 *
 * It runs the TypeScript through Vite's module loader, like tools/bake_places.mjs.
 */
import { writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { argv } from 'node:process';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { createServer } from 'vite';

const BUILD = { baba: 'buildBaba', mama: 'buildMama' };
const who = argv[2];
if (!(who in BUILD)) throw new Error(`Who? One of: ${Object.keys(BUILD).join(', ')}`);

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
  const sculptor = await vite.ssrLoadModule(`/tools/sculpt/${who}.ts`);
  const file = sculptor[BUILD[who]]();
  const packed = gzipSync(file, { level: 9 });
  writeFileSync(resolve(root, `src/render/${who}.bin`), packed);
  console.log(`src/render/${who}.bin: ${packed.length} bytes, ${file.length} unpacked`);
} finally {
  await vite.close();
}
