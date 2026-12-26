/**
 * People who stay by one place (REAL-2, M5c): sellers, those waiting at the pickup stops, and hawkers who walk the
 * kerb beside the vehicles a warden has stopped. Pure logic; each is a Person with a post to stand at.
 */
import type { Spot } from '../world/spots';
import type { Stand } from '../world/roadside';
import type { Vec2 } from '../world/zone';
import type { PeopleWorld, Person } from './people';
import type { Warden } from './wardens';

export function standAt({ x, y, h, look }: Stand, load = false): Person {
  return {
    look,
    pace: 1.3,
    drift: 0,
    a: 0,
    b: 0,
    side: 1,
    off: 0,
    x,
    y,
    h,
    v: 0,
    walked: 0,
    path: [],
    from: [x, y],
    // Already there when their street comes into view.
    age: 2,
    cross: null,
    post: { x, y, h },
    load,
  };
}

/** Metres along the kerb from where the paying passenger stands, on either side of them, to try in turn. */
const WAIT_ALONG = [2.4, -2.6, 3.7, -3.9];
const WAIT_MOST = 3;

/** One to three people waiting at each stop, a little back from the kerb. */
export function createWaiting(spots: readonly Spot[], w: PeopleWorld, rand: () => number): Person[] {
  const out: Person[] = [];
  for (const s of spots) {
    const l = Math.hypot(s.stopX - s.kerbX, s.stopY - s.kerbY) || 1;
    const [nx, ny] = [(s.stopX - s.kerbX) / l, (s.stopY - s.kerbY) / l];
    let left = 1 + Math.floor(rand() * WAIT_MOST);
    for (const along of WAIT_ALONG) {
      const look = rand();
      // A little back from the kerb, or level with the passenger where a wall leaves no more room.
      for (const back of [0.4 + rand() * 0.5, 0]) {
        const x = s.kerbX + Math.cos(s.heading) * along - nx * back;
        const y = s.kerbY + Math.sin(s.heading) * along - ny * back;
        if (!left || w.blocked(x, y) || w.roads.nearest(x, y).dist < 0.5) continue;
        left--;
        out.push(standAt({ x, y, h: Math.atan2(ny, nx), look }));
        break;
      }
    }
  }
  return out;
}

export interface Hawker {
  person: Person;
  warden: Warden;
  /** Points along an approach's kerb, from the roundabout out, and the same ones back on the verge. */
  kerb: Vec2[];
  verge: Vec2[];
  /** Which point they are making for. */
  at: number;
}

/** How far out from the roundabout the vehicles wait, and so the hawkers walk. */
const QUEUE_M = 34;
const KERB_OFF = 0.6;
const VERGE_OFF = 1.5;
const MIN_POINTS = 5;

/** The kerbs of the roads into a warden's roundabout, on the side the waiting vehicles keep to. */
function approaches(w: PeopleWorld, warden: Warden): { kerb: Vec2[]; verge: Vec2[] }[] {
  const dist = (i: number) => Math.hypot(w.nodes[i]![0] - warden.x, w.nodes[i]![1] - warden.y);
  const out: { kerb: Vec2[]; verge: Vec2[] }[] = [];
  for (let i = 0; i < w.nodes.length; i++) {
    if (dist(i) > warden.r + 9) continue;
    for (const first of w.roads.adjacency[i]!) {
      if (first.lift || !first.okBack || dist(first.to) < dist(i) + first.len * 0.6) continue;
      const kerb: Vec2[] = [];
      const verge: Vec2[] = [];
      let from = i;
      let e = first;
      for (let gone = 0; gone < QUEUE_M;) {
        const [ax, ay] = w.nodes[from]!;
        const [bx, by] = w.nodes[e.to]!;
        const [ux, uy] = [(bx - ax) / e.len, (by - ay) / e.len];
        for (let d = 1; d < e.len && gone + d < QUEUE_M; d += 2) {
          // Traffic keeps right, so coming in it is on the left of the way out.
          const point = (off: number): Vec2 => [
            ax + ux * d - uy * (e.w / 2 + off),
            ay + uy * d + ux * (e.w / 2 + off),
          ];
          const [k, v] = [point(KERB_OFF), point(VERGE_OFF)];
          const clear = [k, v].every(([x, y]) => !w.blocked(x, y) && w.roads.nearest(x, y).dist > 0.2);
          if (clear) {
            kerb.push(k);
            verge.push(v);
          } else if (kerb.length) {
            gone = QUEUE_M;
          }
        }
        gone += e.len;
        const next = w.roads.adjacency[e.to]!.filter((n) => n.to !== from && n.okBack && !n.lift);
        if (next.length !== 1) break;
        from = e.to;
        e = next[0]!;
      }
      if (kerb.length >= MIN_POINTS) out.push({ kerb, verge });
    }
  }
  return out;
}

export function createHawkers(
  wardens: readonly Warden[],
  w: PeopleWorld,
  each: number,
  rand: () => number,
): Hawker[] {
  const out: Hawker[] = [];
  for (const warden of wardens) {
    const ways = approaches(w, warden);
    for (let i = 0; i < each && ways.length; i++) {
      const way = ways[i % ways.length]!;
      const at = Math.floor(rand() * way.verge.length);
      const [x, y] = way.verge[at]!;
      const person = standAt({ x, y, h: rand() * Math.PI * 2, look: rand() }, true);
      out.push({ person, warden, ...way, at });
    }
  }
  return out;
}

/** While the warden holds the traffic they walk up and down beside it; when it goes they step back. */
export function stepHawkers(hawkers: readonly Hawker[], rand: () => number): void {
  for (const k of hawkers) {
    const { person: p, warden } = k;
    const selling = warden.phase === 'stop';
    const [x, y] = (selling ? k.kerb : k.verge)[k.at]!;
    // Facing the vehicles: from the verge to the kerb.
    const h = Math.atan2(k.kerb[k.at]![1] - k.verge[k.at]![1], k.kerb[k.at]![0] - k.verge[k.at]![0]);
    p.post = { x, y, h };
    if (selling && Math.hypot(p.x - x, p.y - y) < 0.3) {
      const step = rand() < 0.5 ? 1 : -1;
      k.at = Math.max(0, Math.min(k.kerb.length - 1, k.at + step));
    }
  }
}
