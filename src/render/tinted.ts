/**
 * Many copies of one model in a single draw call (REAL-2), each in its own colours. Parts marked TINT take the
 * copy's first colour and parts marked TINT2 its second; the rest keep their own. Parts that swing (a walker's
 * legs and arms) turn about their pivot with the copy's stride, in the vertex shader.
 */
import * as THREE from 'three';
import { TINT, TINT2, mergeParts, type Part, type Swing } from './models';

function tintedMaterial(): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true });
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
attribute vec2 own;
attribute vec2 swing;
attribute vec3 second;
attribute float stride;`,
      )
      .replace(
        '#include <color_vertex>',
        `vColor = vec4( color, 1.0 );
vColor.rgb *= mix( vec3( 1.0 ), instanceColor.rgb, own.x ) * mix( vec3( 1.0 ), second, own.y );`,
      )
      .replace(
        '#include <beginnormal_vertex>',
        `#include <beginnormal_vertex>
float swung = swing.y * stride;
mat2 turned = mat2( cos( swung ), sin( swung ), -sin( swung ), cos( swung ) );
objectNormal.xy = turned * objectNormal.xy;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
transformed.y -= swing.x;
transformed.xy = turned * transformed.xy;
transformed.y += swing.x;`,
      );
  };
  return m;
}

/** One material for every group, so they share one shader. */
let material: THREE.MeshLambertMaterial | null = null;

export class TintedGroup {
  readonly mesh: THREE.InstancedMesh;
  private readonly first = new THREE.Color();
  private readonly second: THREE.InstancedBufferAttribute;
  private readonly stride: THREE.InstancedBufferAttribute;
  private count = 0;

  /** Room for `size` copies; any more in one frame aren't drawn. */
  constructor(
    parts: Part[],
    private readonly size: number,
    swings: (Swing | undefined)[] = [],
  ) {
    const geometry = mergeParts(parts);
    const own: number[] = [];
    const swing: number[] = [];
    parts.forEach(([g, colour], i) => {
      const s = swings[i];
      const n = g.index ? g.index.count : g.getAttribute('position').count;
      for (let k = 0; k < n; k++) {
        own.push(colour === TINT ? 1 : 0, colour === TINT2 ? 1 : 0);
        swing.push(s?.pivot ?? 0, s?.turn ?? 0);
      }
    });
    geometry.setAttribute('own', new THREE.Float32BufferAttribute(own, 2));
    geometry.setAttribute('swing', new THREE.Float32BufferAttribute(swing, 2));
    this.second = new THREE.InstancedBufferAttribute(new Float32Array(size * 3).fill(1), 3);
    this.stride = new THREE.InstancedBufferAttribute(new Float32Array(size), 1);
    geometry.setAttribute('second', this.second);
    geometry.setAttribute('stride', this.stride);
    this.mesh = new THREE.InstancedMesh(geometry, (material ??= tintedMaterial()), size);
    this.mesh.castShadow = true;
    // The copies move every frame, so the group has no bounds to cull it by.
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < size; i++) this.mesh.setColorAt(i, this.first);
  }

  add(matrix: THREE.Matrix4, colour: string, second?: string, stride = 0): void {
    if (this.count === this.size) return;
    const i = this.count++;
    this.mesh.setMatrixAt(i, matrix);
    this.mesh.setColorAt(i, this.first.set(colour));
    if (second) this.first.set(second).toArray(this.second.array, i * 3);
    this.stride.array[i] = stride;
  }

  /** Sends what was added since the last call to be drawn. */
  flush(): void {
    this.mesh.count = this.count;
    this.mesh.visible = this.count > 0;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor!.needsUpdate = true;
    this.second.needsUpdate = true;
    this.stride.needsUpdate = true;
    this.count = 0;
  }
}
