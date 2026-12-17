import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { TileBatch } from '../../src/render/batch';

// Map C2a: a road layer is one BatchedMesh whose pieces come and go with the tiles.
const quad = (x: number, z: number) => {
  const g = new THREE.PlaneGeometry(10, 10).rotateX(-Math.PI / 2);
  g.translate(x, 0, z);
  return g.toNonIndexed();
};
const camera = (x: number, z: number) => {
  const c = new THREE.PerspectiveCamera(60, 1, 0.5, 400);
  c.position.set(x, 20, z + 30);
  c.lookAt(x, 0, z);
  c.updateMatrixWorld();
  return c;
};

describe('TileBatch', () => {
  it('stays drawn when the camera only sees a piece added after the first frame (the vanishing roads)', () => {
    const batch = new TileBatch(new THREE.MeshBasicMaterial(), 64);
    batch.set('0,0', quad(0, 0));
    const frustum = new THREE.Frustum();
    const seen = (c: THREE.Camera) => {
      frustum.setFromProjectionMatrix(
        new THREE.Matrix4().multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse),
      );
      return !batch.mesh.frustumCulled || frustum.intersectsObject(batch.mesh);
    };
    // The first frame works out the layer's bounds around the start tile.
    expect(seen(camera(0, 0))).toBe(true);
    // Far away, past the first tile's bounds: a new tile's road must still be drawn.
    batch.set('8,0', quad(2000, 0));
    expect(seen(camera(2000, 0))).toBe(true);
  });

  it('grows past its first size and drops removed pieces', () => {
    const batch = new TileBatch(new THREE.MeshBasicMaterial(), 8);
    for (let i = 0; i < 6; i++) batch.set(`${i},0`, quad(i * 20, 0));
    batch.remove('2,0');
    batch.set('9,0', quad(200, 0));
    let n = 0;
    for (let id = 0; id < 16; id++) {
      try {
        if (batch.mesh.getVisibleAt(id)) n++;
      } catch {
        // ids that were never used or were deleted
      }
    }
    expect(n).toBe(6);
  });
});
