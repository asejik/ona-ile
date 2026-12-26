/**
 * What the camera can see now, in map metres (REAL-2). Copies in an instanced group aren't culled one by one, so
 * the vehicles, people and stalls behind the camera are left out before they are drawn.
 */
import * as THREE from 'three';

/** Everything this near is kept: its shadow may fall into the picture. */
const NEAR = 32;
/** Added to the edges of the picture, in radians: a bus is seen before its middle is. */
const MARGIN = 0.12;

export class Sight {
  private x = 0;
  private y = 0;
  private fx = 1;
  private fy = 0;
  private cos = -1;
  private readonly ahead = new THREE.Vector3();

  /** `far` metres from the camera and more, everything is lost in the haze. */
  constructor(private readonly far: number) {}

  /** Call once a frame, before asking `sees`. */
  from(camera: THREE.PerspectiveCamera): void {
    camera.getWorldDirection(this.ahead);
    const l = Math.hypot(this.ahead.x, this.ahead.z) || 1;
    [this.fx, this.fy] = [this.ahead.x / l, -this.ahead.z / l];
    [this.x, this.y] = [camera.position.x, -camera.position.z];
    const half = Math.atan(Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect);
    this.cos = Math.cos(Math.min(Math.PI, half + MARGIN));
  }

  sees(x: number, y: number): boolean {
    const dx = x - this.x;
    const dy = y - this.y;
    const d = Math.hypot(dx, dy);
    return d < NEAR || (d < this.far && dx * this.fx + dy * this.fy > d * this.cos);
  }
}
