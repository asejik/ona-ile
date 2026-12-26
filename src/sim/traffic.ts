/**
 * NPC traffic (kekes, cars, okadas and buses: REAL-2), ported from prototype v0.1. Pure logic: no Three.js.
 * Vehicles follow the road graph, keep to the right, respect one-way roads where they can,
 * slow for whatever is ahead, and stop at a warden's STOP signal.
 */
import type { RoadNetwork } from '../world/roads';
import type { Vec2 } from '../world/zone';
import { BUMP_TRAFFIC_V, type SpeedBumps } from './bumps';
import type { Warden } from './wardens';

export type NpcKind = 'keke' | 'car' | 'okada' | 'bus';

/**
 * Each kind's share of the traffic, speeds (m/s) and footprint: a capsule of radius `r` whose middle line reaches
 * `reach` metres ahead of and behind the vehicle's centre.
 */
export const KINDS: Record<NpcKind, { share: number; vmin: number; vmax: number; r: number; reach: number }> =
  {
    keke: { share: 0.4, vmin: 6.5, vmax: 8.5, r: 0.8, reach: 0.6 },
    car: { share: 0.32, vmin: 8, vmax: 11, r: 0.95, reach: 1.1 },
    okada: { share: 0.18, vmin: 8, vmax: 11.5, r: 0.45, reach: 0.6 },
    bus: { share: 0.1, vmin: 6.5, vmax: 8.5, r: 1.15, reach: 2.2 },
  };

/** The kind for a random number from 0 to 1, by the kinds' shares. */
export function pickKind(roll: number): NpcKind {
  let sum = 0;
  for (const kind of Object.keys(KINDS) as NpcKind[]) {
    sum += KINDS[kind].share;
    if (roll < sum) return kind;
  }
  return 'keke';
}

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
  /** Its footprint: a capsule, see KINDS. */
  r: number;
  reach: number;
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
  private readonly mains = new Map<number, number[]>();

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
      for (const cells of roads.nodeWidth[a]! >= MAIN_W ? [this.cells, this.mains] : [this.cells]) {
        const list = cells.get(k);
        if (list) list.push(a);
        else cells.set(k, [a]);
      }
    }
  }

  /**
   * A node `min` to `far` metres from (x, y), or -1 if none was found. Mostly on the main roads, where traffic is
   * seen (REAL-2: they are one node in fifteen), and with `h`, a heading, mostly on that side.
   */
  pick(x: number, y: number, rand: () => number, min = this.near, h?: number): number {
    const mains = rand() < ON_MAINS;
    const ahead = h !== undefined && rand() < AHEAD;
    for (let tries = 0; tries < 80; tries++) {
      // Nothing that way after half the tries: anywhere will do.
      const fussy = tries < 40;
      const a = fussy && ahead ? h + (rand() - 0.5) * 1.6 : rand() * Math.PI * 2;
      const d = min + rand() * (this.far - min);
      const list = (fussy && mains ? this.mains : this.cells).get(
        ringKey(x + Math.cos(a) * d, y + Math.sin(a) * d),
      );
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
/** Main roads: as wide as this, in metres. */
const MAIN_W = 8;
/** The share of traffic that comes in on a main road, and the share that comes in ahead of the keke. */
const ON_MAINS = 0.8;
const AHEAD = 0.75;
/** Behind the keke and further than this, a vehicle is out of sight for good and can come back ahead. */
const BEHIND = 160;
const ringKey = (x: number, y: number) =>
  (Math.floor(x / RING_CELL) + 32768) * 65536 + (Math.floor(y / RING_CELL) + 32768);

/** A vehicle standing on node `a`, setting off along its widest road; with `to`, mostly the way that leads there. */
function spawnAt(
  roads: RoadNetwork,
  nodes: Vec2[],
  rand: () => number,
  a: number,
  to?: { x: number; y: number },
): Npc {
  const ways = roads.adjacency[a]!.filter((x) => x.ok);
  const widest = Math.max(...ways.map((x) => x.w));
  const along = ways.filter((x) => x.w === widest);
  let e = along[Math.floor(rand() * along.length)] ?? roads.adjacency[a]![0]!;
  if (to && rand() < AHEAD) {
    const left = (x: { to: number }) => Math.hypot(nodes[x.to]![0] - to.x, nodes[x.to]![1] - to.y);
    for (const x of along) if (left(x) < left(e)) e = x;
  }
  const kind = pickKind(rand());
  const { vmin, vmax, r, reach } = KINDS[kind];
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
    vmax: vmin + rand() * (vmax - vmin),
    r,
    reach,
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

/**
 * Map C2b: vehicles further away than the ring's far edge come back on a road within the ring. With the keke's
 * heading `h`, so do those well behind it (REAL-2), so the traffic is where the driver is going.
 */
export function keepTrafficNear(
  npcs: Npc[],
  ring: TrafficRing,
  roads: RoadNetwork,
  nodes: Vec2[],
  player: { x: number; y: number; h?: number; v?: number },
  rand: () => number,
): void {
  // Standing still or backing up, the driver may turn round, so only what is out of reach moves.
  const h = (player.v ?? 0) > 3 ? player.h : undefined;
  for (const n of npcs) {
    const dx = n.x - player.x;
    const dy = n.y - player.y;
    const behind = h !== undefined && dx * Math.cos(h) + dy * Math.sin(h) < -BEHIND;
    if (!behind && Math.hypot(dx, dy) <= ring.far) continue;
    const a = ring.pick(player.x, player.y, rand, ring.near, h);
    // The renderer made its mesh by kind and colour, so those stay; it is moved in place.
    if (a >= 0)
      Object.assign(n, {
        ...spawnAt(roads, nodes, rand, a, player),
        kind: n.kind,
        colour: n.colour,
        vmax: n.vmax,
        r: n.r,
        reach: n.reach,
      });
  }
}

const angDiff = (from: number, to: number) => {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
};

/** How hard traffic brakes, in m/s². */
const BRAKE = 10;
/** How much likelier traffic is to take a main road than a side street at each junction. */
const STAY = 10;

export function stepTraffic(
  npcs: Npc[],
  roads: RoadNetwork,
  nodes: Vec2[],
  player: { x: number; y: number; level?: number },
  wardens: Warden[],
  dt: number,
  rand: () => number,
  /** People crossing the road (REAL-2), whom the traffic lets over. */
  crossing: readonly { x: number; y: number }[] = [],
  /** Speed bumps, which it slows down for. */
  bumps?: SpeedBumps,
): void {
  for (const n of npcs) {
    const fx = Math.cos(n.h);
    const fy = Math.sin(n.h);
    let target = n.vmax;
    if (n.ghost > 0) n.ghost -= dt;
    else if (blockedAhead(n, fx, fy, player, npcs, wardens, crossing)) target = 0;
    else if (bumps && n.level === 0 && bumps.ahead(n.x, n.y, n.h)) target = Math.min(target, BUMP_TRAFFIC_V);

    n.v = target < n.v ? Math.max(target, n.v - BRAKE * dt) : Math.min(target, n.v + 3.5 * dt);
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
      for (const e of opts) total += e.w >= MAIN_W ? STAY : 1;
      let pickR = rand() * total;
      let next = opts[0]!;
      for (const e of opts) {
        pickR -= e.w >= MAIN_W ? STAY : 1;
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
  crossing: readonly { x: number; y: number }[],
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
    // Room for both lengths, plus what it takes to slow to the speed of the one in front (REAL-2). The model
    // trails its place on the road by an eighth of a second (see stepTraffic), so that is covered too.
    const slow = Math.max(0, n.v * n.v - m.v * m.v) / (2 * BRAKE) + n.v / 8;
    const gap = Math.max(7.5, 1.5 + n.r + n.reach + m.r + m.reach + slow);
    if (a2 > 0 && a2 < gap && Math.abs(-ex * fy + ey * fx) < 2.2 && sameWay) return true;
  }
  // Someone on foot in the road ahead: stop short of them, wherever braking from this speed allows.
  if (n.level === 0) {
    const reach = 2.5 + n.reach + n.r + (n.v * n.v) / (2 * BRAKE) + n.v / 8;
    for (const p of crossing) {
      const ex = p.x - n.x;
      const ey = p.y - n.y;
      const ahead = ex * fx + ey * fy;
      // From its front bumper on: someone beside it waits for it to pass (see `beside` in people.ts).
      if (ahead > n.reach + n.r - 0.1 && ahead < reach && Math.abs(-ex * fy + ey * fx) < n.r + 1.4)
        return true;
    }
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
    // The nearest point on the vehicle's middle line, then out of the capsule around it.
    const fx = Math.cos(n.h);
    const fy = Math.sin(n.h);
    const along = Math.max(-n.reach, Math.min(n.reach, (pos.x - n.x) * fx + (pos.y - n.y) * fy));
    const cx = n.x + fx * along;
    const cy = n.y + fy * along;
    const dx = pos.x - cx;
    const dy = pos.y - cy;
    const d = Math.hypot(dx, dy);
    const min = r + n.r;
    if (d < min && d > 1e-4) {
      pos.x = cx + (dx / d) * min;
      pos.y = cy + (dy / d) * min;
      impact = Math.max(impact, speed + n.v * 0.5);
    }
  }
  return impact;
}
