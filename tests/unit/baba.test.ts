import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it, vi } from 'vitest';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { SkinnedMesh } from 'three';
import { BONES, buildBaba } from '../../tools/sculpt/baba';

// Baba in 3D (M5): src/render/baba.bin, sculpted by tools/sculpt/baba.ts (`npm run baba`).
const packed = readFileSync('src/render/baba.bin');
const file = gunzipSync(packed);
// The game imports the file by its address; here it is read from the repo.
vi.mock('../../src/render/baba.bin?url', () => ({ default: 'baba.bin' }));
const bytes = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
const parse = async () => (await new GLTFLoader().parseAsync(bytes, '')).scene;
const body = async () => (await parse()).getObjectByName('baba') as SkinnedMesh;

describe('Baba in 3D', () => {
  it('is the file the tool makes', () => {
    expect(Buffer.compare(Buffer.from(buildBaba()), file)).toBe(0);
  }, 90_000);

  it('stays within his budget: 25,000 triangles, 300 kB to download, one mesh', async () => {
    const mesh = await body();
    expect(mesh.geometry.index!.count / 3).toBeLessThanOrEqual(25_000);
    expect(packed.length).toBeLessThanOrEqual(300_000);
    let meshes = 0;
    (await parse()).traverse((o) => (meshes += 'isMesh' in o ? 1 : 0));
    expect(meshes).toBe(1);
  });

  it('stands on the ground at a man’s height, on the bones the game moves', async () => {
    const mesh = await body();
    // From the packed numbers back to metres. (Its box would also count the room his other faces take.)
    const m = mesh.skeleton.boneInverses[0]!.elements;
    const at = mesh.geometry.attributes.position!;
    const heights = Array.from({ length: at.count }, (_, i) => at.getY(i) * m[5]! + m[13]!);
    const [low, high] = [Math.min(...heights), Math.max(...heights)];
    expect(low).toBeCloseTo(0, 1);
    expect(high).toBeGreaterThan(1.6);
    expect(high).toBeLessThan(1.8);
    expect(mesh.skeleton.bones.map((b) => b.name)).toEqual(BONES.map((b) => b.name));
  });

  it('waves with his right hand', async () => {
    const mesh = await body();
    // He faces +z, so his right is the side below zero.
    const arm = mesh.skeleton.bones.find((b) => b.name === 'arm')!;
    expect(arm.position.x).toBeLessThan(-0.1);
  });

  it('can look calm and sad, which move his face and nothing below his neck', async () => {
    const mesh = await body();
    expect(Object.keys(mesh.morphTargetDictionary!)).toEqual(['calm', 'sad']);
    const m = mesh.skeleton.boneInverses[0]!.elements;
    const at = mesh.geometry.attributes.position!;
    for (const moves of mesh.geometry.morphAttributes.position!) {
      let most = 0;
      for (let i = 0; i < at.count; i++) {
        const far = Math.hypot(moves.getX(i), moves.getY(i), moves.getZ(i)) * m[0]!;
        if (at.getY(i) * m[5]! + m[13]! < 1.1) expect(far).toBe(0);
        most = Math.max(most, far);
      }
      expect(most).toBeGreaterThan(0.01);
      expect(most).toBeLessThan(0.08);
    }
  });

  it('blinks now and then, and never for long', async () => {
    const { blinkAt } = await import('../../src/render/baba');
    let shut = 0;
    for (let t = 0; t < 60; t += 0.01) shut += blinkAt(t) > 0.5 ? 0.01 : 0;
    expect(shut).toBeGreaterThan(1);
    expect(shut).toBeLessThan(4);
    expect(blinkAt(0)).toBe(0);
  });
});
