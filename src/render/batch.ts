/**
 * Map C2a: one BatchedMesh holding a piece of geometry per tile, so a layer drawn across many tiles (a road
 * layer, say) is still one draw call. Tiles come and go; the buffers are packed again or grown when full.
 */
import * as THREE from 'three';

export class TileBatch {
  readonly mesh: THREE.BatchedMesh;
  private readonly ids = new Map<string, { geometry: number; instance: number; vertices: number }>();
  private used = 0;
  private capacity: number;

  constructor(material: THREE.Material, vertices = 1 << 15, name = '') {
    this.capacity = vertices;
    this.mesh = new THREE.BatchedMesh(16, vertices, 0, material);
    this.mesh.name = name;
    this.mesh.receiveShadow = true;
    // three.js works out a BatchedMesh's bounding sphere once and keeps it, so the whole layer would be culled
    // as soon as the camera stopped seeing the tiles it first held. Each piece is still culled on its own.
    this.mesh.frustumCulled = false;
  }

  /** Puts `geometry` in as tile `key`'s piece (replacing any it had); an empty geometry just removes it. */
  set(key: string, geometry: THREE.BufferGeometry): void {
    this.remove(key);
    const n = geometry.getAttribute('position')?.count ?? 0;
    if (n === 0) return;
    const m = this.mesh;
    if (this.used + n > this.capacity) {
      // Pack the pieces left by removed tiles first; grow if that isn't enough.
      m.optimize();
      let size = this.capacity;
      while (this.liveVertices() + n > size) size *= 2;
      if (size > this.capacity) {
        m.setGeometrySize(size, 0);
        this.capacity = size;
      }
      this.used = this.liveVertices();
    }
    if (this.ids.size >= m.maxInstanceCount) m.setInstanceCount(m.maxInstanceCount * 2);
    const g = m.addGeometry(geometry);
    const instance = m.addInstance(g);
    this.ids.set(key, { geometry: g, instance, vertices: n });
    this.used += n;
    geometry.dispose();
  }

  remove(key: string): void {
    const id = this.ids.get(key);
    if (!id) return;
    this.mesh.deleteGeometry(id.geometry);
    this.ids.delete(key);
  }

  private liveVertices(): number {
    let n = 0;
    for (const id of this.ids.values()) n += id.vertices;
    return n;
  }
}
