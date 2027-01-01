import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { SkinnedMesh } from 'three';
import { BONES, buildMama } from '../../tools/sculpt/mama';

// Mama in 3D (M5): src/render/mama.bin, sculpted by tools/sculpt/mama.ts (`npm run mama`).
const packed = readFileSync('src/render/mama.bin');
const file = gunzipSync(packed);
const bytes = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
const parse = async () => (await new GLTFLoader().parseAsync(bytes, '')).scene;
const body = async () => (await parse()).getObjectByName('mama') as SkinnedMesh;
/** The height of each point, from the packed numbers back to metres. */
const heightsOf = (mesh: SkinnedMesh) => {
  const m = mesh.skeleton.boneInverses[0]!.elements;
  const at = mesh.geometry.attributes.position!;
  return Array.from({ length: at.count }, (_, i) => at.getY(i) * m[5]! + m[13]!);
};

describe('Mama in 3D', () => {
  it('is the file the tool makes', () => {
    expect(Buffer.compare(Buffer.from(buildMama()), file)).toBe(0);
  }, 90_000);

  it('stays within her budget: 25,000 triangles, 300 kB to download, one mesh', async () => {
    const mesh = await body();
    expect(mesh.geometry.index!.count / 3).toBeLessThanOrEqual(25_000);
    expect(packed.length).toBeLessThanOrEqual(300_000);
    let meshes = 0;
    (await parse()).traverse((o) => (meshes += 'isMesh' in o ? 1 : 0));
    expect(meshes).toBe(1);
  });

  it('stands on the ground, a little shorter than Baba, on the bones the game moves', async () => {
    const mesh = await body();
    const heights = heightsOf(mesh);
    expect(Math.min(...heights)).toBeCloseTo(0, 1);
    expect(Math.max(...heights)).toBeGreaterThan(1.5);
    expect(Math.max(...heights)).toBeLessThan(1.7);
    expect(mesh.skeleton.bones.map((b) => b.name)).toEqual(BONES.map((b) => b.name));
  });

  it('can look sad and annoyed, which move her face and nothing below her neck', async () => {
    const mesh = await body();
    expect(Object.keys(mesh.morphTargetDictionary!)).toEqual(['sad', 'annoyed']);
    const scale = mesh.skeleton.boneInverses[0]!.elements[0]!;
    const heights = heightsOf(mesh);
    for (const moves of mesh.geometry.morphAttributes.position!) {
      let most = 0;
      heights.forEach((high, i) => {
        const far = Math.hypot(moves.getX(i), moves.getY(i), moves.getZ(i)) * scale;
        if (high < 1.1) expect(far).toBe(0);
        most = Math.max(most, far);
      });
      expect(most).toBeGreaterThan(0.01);
      expect(most).toBeLessThan(0.08);
    }
  });
});
