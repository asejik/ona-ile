/**
 * The big direction boards on the roads into Geri-Alimi (Stage 1; world/approach.ts places them): `--sign-green`
 * with a white border like the other signs (DESIGN §6), held over the road by an arm from a pole on the kerb. Each
 * row is an arrow, turned the way the driver turns, and a road's name.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { ApproachBoard } from '../world/approach';
import type { Terrain } from '../world/terrain';
import { POLE_GREY, SIGN_GREEN, SIGN_WHITE } from './signs';

const W = 7.6;
const ROW = 0.95;
/** Under the board: clear of every bus and lorry. */
const LOW = 4.6;
const PX = 128;
const FONT = 78;

function draw(rows: ApproachBoard['rows']): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = Math.round((W / ROW) * PX);
  c.height = rows.length * PX;
  const g = c.getContext('2d')!;
  g.fillStyle = SIGN_WHITE;
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = SIGN_GREEN;
  g.fillRect(10, 10, c.width - 20, c.height - 20);
  g.fillStyle = g.strokeStyle = SIGN_WHITE;
  g.textBaseline = 'middle';
  const left = 140;
  const room = c.width - left - 34;
  rows.forEach(([name, turn], i) => {
    const y = (i + 0.5) * PX + (rows.length - 1 - 2 * i) * 6;
    g.save();
    g.translate(78, y);
    // To the nearest eighth of a turn: 0 is straight on, left is above 0.
    g.rotate((-Math.round(turn / 45) * Math.PI) / 4);
    g.lineWidth = 15;
    g.beginPath();
    g.moveTo(0, 42);
    g.lineTo(0, -12);
    g.stroke();
    g.beginPath();
    g.moveTo(0, -46);
    g.lineTo(32, -4);
    g.lineTo(-32, -4);
    g.fill();
    g.restore();
    g.font = `800 ${FONT}px "Baloo 2", sans-serif`;
    const wide = g.measureText(name).width;
    if (wide > room) g.font = `800 ${Math.floor((FONT * room) / wide)}px "Baloo 2", sans-serif`;
    g.fillText(name, left, y + 5);
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** World (x, y) maps to Three.js (x, -z). */
export function buildApproachBoards(boards: readonly ApproachBoard[], terrain: Terrain): THREE.Object3D[] {
  if (!boards.length) return [];
  const steel: THREE.BufferGeometry[] = [];
  const faces = boards.map((b) => {
    const h = b.rows.length * ROW;
    const base = terrain.heightAt(b.x, b.y);
    const at = new THREE.Matrix4().makeRotationY(b.h - Math.PI / 2).setPosition(b.x, base, -b.y);
    const part = (g: THREE.BufferGeometry, x: number, y: number, z: number) =>
      steel.push(g.translate(x, y, z).applyMatrix4(at));
    // Seen by the driver: x to the right, z towards them; the pole stands at 0 and the board hangs to its left.
    part(new THREE.CylinderGeometry(0.13, 0.16, LOW + h + 0.5, 8), 0, (LOW + h - 0.1) / 2, 0);
    for (const y of [LOW + h * 0.25, LOW + h * 0.75])
      part(new THREE.BoxGeometry(b.over + W / 2 - 0.4, 0.14, 0.14), -(b.over + W / 2 - 0.4) / 2, y, -0.12);
    part(new THREE.BoxGeometry(W, h, 0.06), -b.over, LOW + h / 2, 0);
    const face = new THREE.Mesh(
      new THREE.PlaneGeometry(W, h).translate(-b.over, LOW + h / 2, 0.04).applyMatrix4(at),
      new THREE.MeshLambertMaterial({ map: draw(b.rows) }),
    );
    face.name = 'approach-board';
    return face;
  });
  const frame = new THREE.Mesh(mergeGeometries(steel), new THREE.MeshLambertMaterial({ color: POLE_GREY }));
  frame.name = 'approach-frame';
  return [...faces, frame];
}
