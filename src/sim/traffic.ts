/**
 * NPC traffic (cars and kekes), ported from prototype v0.1. Pure logic: no Three.js.
 * Vehicles follow the road graph, keep to the right, respect one-way roads where they can,
 * slow for whatever is ahead, and stop at a warden's STOP signal.
 */
import type { RoadNetwork } from '../world/roads';
import type { Vec2 } from '../world/zone';
import type { Warden } from './wardens';

export type NpcKind = 'car' | 'keke';

export interface Npc {
  kind: NpcKind;
  /** Colour index chosen at spawn (renderer decides the palette). */
  colour: number;
  /** Edge from node a to node b; t metres travelled along it. */
  a: number;
  b: number;
  len: number;
  w: number;
  t: number;
  v: number;
  vmax: number;
  /** Collision radius in metres. */
  r: number;
  x: number;
  y: number;
  h: number;
  /** Seconds spent stopped; after 7 s the vehicle "ghosts" through for 2.5 s to clear jams. */
  stuck: number;
  ghost: number;
  /** R3b: 1 on a flyover's deck, 0 on the ground; vehicles on different levels pass each other. */
  level: 0 | 1;
}

/**
 * Map C2b: in a zone as big as the city, traffic is kept around the keke. The nodes traffic may start from (on
 * the connected network, on roads 6 m wide or more) sit in a grid of cells, so one between `near` and `far`
 * metres away is found quickly.
 */
export class TrafficRing {
  private readonly cells = new Map<number, number[]>();

  constructor(
    private readonly nodes: Vec2[],
    roads: RoadNetwork,
    /** Vehicles come back no closer than this: beyond the fog, so none appears in sight. */
    readonly near: number,
    /** Vehicles further than this come back. */
    readonly far: number,
  ) {
    for (const a of roads.mainNodes) {
      if (!roads.adjacency[a]!.some((e) => e.ok) || roads.nodeWidth[a]! < 6) continue;
      const [x, y] = nodes[a]!;
      const k = ringKey(x, y);
      const list = this.cells.get(k);
      if (list) list.push(a);
      else this.cells.set(k, [a]);
    }
  }

  /** A node `min` to `far` metres from (x, y), or -1 if none was found. */
  pick(x: number, y: number, rand: () => number, min = this.near): number {
    for (let tries = 0; tries < 40; tries++) {
      const a = rand() * Math.PI * 2;
      const d = min + rand() * (this.far - min);
      const list = this.cells.get(ringKey(x + Math.cos(a) * d, y + Math.sin(a) * d));
      if (!list) continue;
      const n = list[Math.floor(rand() * list.length)]!;
      const [nx, ny] = this.nodes[n]!;
      const dist = Math.hypot(nx - x, ny - y);
      if (dist >= min && dist <= this.far) return n;
    }
    return -1;
  }
}

const RING_CELL = 100;
const ringKey = (x: number, y: number) =>
  (Math.floor(x / RING_CELL) + 32768) * 65536 + (Math.floor(y / RING_CELL) + 32768);

/** A vehicle standing on node `a`, setting off along one of its roads. */
function spawnAt(roads: RoadNetwork, nodes: Vec2[], rand: () => number, a: number): Npc {
  const e = roads.adjacency[a]!.find((x) => x.ok) ?? roads.adjacency[a]![0]!;
  const kind: NpcKind = rand() < 0.5 ? 'keke' : 'car';
  const [x, y] = nodes[a]!;
  return {
    kind,
    colour: Math.floor(rand() * 7),
    a,
    b: e.to,
    len: e.len,
    w: e.w,
    t: rand() * e.len,
    v: 0,
    vmax: kind === 'keke' ? 6.5 + rand() * 2 : 8 + rand() * 3,
    r: kind === 'keke' ? 1.25 : 2.0,
    x,
    y,
    h: 0,
    stuck: 0,
    ghost: 0,
    level: e.lift,
  };
}

/**
 * `count` vehicles on the connected network: anywhere in the zone, or with `ring` (Map C2b) around (x, y),
 * out to the ring's far edge.
 */
export function createTraffic(
  roads: RoadNetwork,
  nodes: Vec2[],
  rand: () => number,
  count: number,
  ring?: { ring: TrafficRing; x: number; y: number },
): Npc[] {
  const out: Npc[] = [];
  const main = roads.mainNodes;
  if (main.length === 0) return out;
  for (let i = 0; i < count; i++) {
    let a = main[0]!;
    const near = ring ? ring.ring.pick(ring.x, ring.y, rand, 40) : -1;
    if (near >= 0) a = near;
    else
      for (let tries = 0; tries < 200; tries++) {
        a = main[Math.floor(rand() * main.length)]!;
        if (roads.adjacency[a]!.some((e) => e.ok) && roads.nodeWidth[a]! >= 6) break;
      }
    out.push(spawnAt(roads, nodes, rand, a));
  }
  return out;
}

/** Map C2b: vehicles further away than the ring's far edge come back on a road within the ring. */
export function keepTrafficNear(
  npcs: Npc[],
  ring: TrafficRing,
  roads: RoadNetwork,
  nodes: Vec2[],
  player: { x: number; y: number },
  rand: () => number,
): void {
  for (const n of npcs) {
    if (Math.hypot(n.x - player.x, n.y - player.y) <= ring.far) continue;
    const a = ring.pick(player.x, player.y, rand);
    // The renderer made its mesh by kind and colour, so those stay; it is moved in place.
    if (a >= 0)
      Object.assign(n, {
        ...spawnAt(roads, nodes, rand, a),
        kind: n.kind,
        colour: n.colour,
        vmax: n.vmax,
        r: n.r,
      });
  }
}

const angDiff = (from: number, to: number) => {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
};

export function stepTraffic(
  npcs: Npc[],
  roads: RoadNetwork,
  nodes: Vec2[],
  player: { x: number; y: number; level?: number },
  wardens: Warden[],
  dt: number,
  rand: () => number,
): void {
  for (const n of npcs) {
    const fx = Math.cos(n.h);
    const fy = Math.sin(n.h);
    let target = n.vmax;
    if (n.ghost > 0) n.ghost -= dt;
    else if (blockedAhead(n, fx, fy, player, npcs, wardens)) target = 0;

    n.v = target < n.v ? Math.max(target, n.v - 10 * dt) : Math.min(target, n.v + 3.5 * dt);
    if (n.v < 0.2) {
      n.stuck += dt;
      if (n.stuck > 7) {
        n.ghost = 2.5;
        n.stuck = 0;
      }
    } else n.stuck = 0;

    n.t += n.v * dt;
    for (let guard = 0; n.t >= n.len && guard < 5; guard++) {
      n.t -= n.len;
      const prev = n.a;
      n.a = n.b;
      const edges = roads.adjacency[n.a]!;
      let opts = edges.filter((e) => e.ok && e.to !== prev);
      if (!opts.length) opts = edges.filter((e) => e.to !== prev);
      if (!opts.length) opts = edges;
      // Prefer bigger roads, like real traffic.
      let total = 0;
      for (const e of opts) total += e.w >= 8 ? 3 : 1;
      let pickR = rand() * total;
      let next = opts[0]!;
      for (const e of opts) {
        pickR -= e.w >= 8 ? 3 : 1;
        if (pickR <= 0) {
          next = e;
          break;
        }
      }
      n.b = next.to;
      n.len = next.len;
      n.w = next.w;
      n.level = next.lift;
    }

    const [ax, ay] = nodes[n.a]!;
    const [bx, by] = nodes[n.b]!;
    const k = n.t / n.len;
    const dx = bx - ax;
    const dy = by - ay;
    const l = Math.hypot(dx, dy) || 1;
    const lane = Math.max(1.4, n.w / 4);
    // Keep right: offset to the right of the direction of travel.
    const tx = ax + dx * k + (dy / l) * lane;
    const ty = ay + dy * k - (dx / l) * lane;
    const kf = 1 - Math.exp(-8 * dt);
    n.x += (tx - n.x) * kf;
    n.y += (ty - n.y) * kf;
    n.h += angDiff(n.h, Math.atan2(dy, dx)) * (1 - Math.exp(-6 * dt));
  }
}

function blockedAhead(
  n: Npc,
  fx: number,
  fy: number,
  player: { x: number; y: number; level?: number },
  npcs: Npc[],
  wardens: Warden[],
): boolean {
  const px = player.x - n.x;
  const py = player.y - n.y;
  const along = px * fx + py * fy;
  if ((player.level ?? 0) === n.level && along > 0 && along < 9 && Math.abs(-px * fy + py * fx) < 2.8)
    return true;
  for (const m of npcs) {
    if (m === n || m.level !== n.level) continue;
    const ex = m.x - n.x;
    const ey = m.y - n.y;
    const a2 = ex * fx + ey * fy;
    const sameWay = Math.cos(m.h) * fx + Math.sin(m.h) * fy > 0.2;
    if (a2 > 0 && a2 < 7.5 && Math.abs(-ex * fy + ey * fx) < 2.2 && sameWay) return true;
  }
  // Wardens stand on the ground: traffic on a flyover's deck goes over them.
  for (const w of n.level ? [] : wardens) {
    if (w.phase !== 'stop') continue;
    const tx = w.x - n.x;
    const ty = w.y - n.y;
    const d = Math.hypot(tx, ty);
    if (d > w.r + 3 && d < w.r + 15 && (tx * fx + ty * fy) / d > 0.45) return true;
  }
  return false;
}

/**
 * Pushes a circle (the player's keke) out of any NPC it overlaps on its `level`. Returns the impact speed
 * used for bumps (player speed plus half the other vehicle's), or 0 when nothing was hit.
 */
export function pushOutOfTraffic(
  pos: { x: number; y: number },
  r: number,
  speed: number,
  npcs: Npc[],
  level = 0,
): number {
  let impact = 0;
  for (const n of npcs) {
    if (n.level !== level) continue;
    const dx = pos.x - n.x;
    const dy = pos.y - n.y;
    const d = Math.hypot(dx, dy);
    const min = r + n.r;
    if (d < min && d > 1e-4) {
      pos.x = n.x + (dx / d) * min;
      pos.y = n.y + (dy / d) * min;
      impact = Math.max(impact, speed + n.v * 0.5);
    }
  }
  return impact;
}
