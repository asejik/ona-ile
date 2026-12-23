/**
 * Shortest routes over the road graph, ported from prototype v0.1.
 * A tree is built once from the destination, so re-routing from anywhere is just following next-hops.
 */
import type { RoadNetwork } from './roads';
import type { Vec2 } from './zone';

export interface RouteTree {
  dest: number;
  /** Road distance from each node to the destination along the route (Infinity if unreachable). */
  dist: Float64Array;
  /** What the route from each node costs: its distance, plus WRONG_WAY for each wrong-way stretch (R5). */
  cost: Float64Array;
  /** Next node towards the destination, or -1. */
  next: Int32Array;
  /**
   * C3b: works the tree out as far as `node`, so the values above are final for it and for every node on its
   * route. The city has 130,000 nodes and most trips are about a kilometre, so the rest is left until asked for.
   */
  reach(node: number): void;
}

/**
 * R5: routes keep to one-way roads. The zone's edge cuts some one-way roads off, though, leaving places no
 * legal route reaches or leaves; there a route may take a road the wrong way, at this many metres' cost per
 * stretch, so it does that only where no legal way exists.
 */
export const WRONG_WAY = 5000;

/** The whole tree. With `oneWay` false it ignores one-way rules (R5: to see how far they add to a route). */
export function routeTree(roads: RoadNetwork, dest: number, oneWay = true): RouteTree {
  const tree = growingTree(roads, dest, oneWay);
  tree.reach(-1);
  return tree;
}

/** C3b: a tree that is worked out only as far as it is asked to `reach`; the values are the whole tree's. */
export function growingTree(roads: RoadNetwork, dest: number, oneWay = true): RouteTree {
  const n = roads.adjacency.length;
  const dist = new Float64Array(n).fill(Infinity);
  const cost = new Float64Array(n).fill(Infinity);
  const next = new Int32Array(n).fill(-1);
  /** 1 once a node's values are final. */
  const done = new Uint8Array(n);
  dist[dest] = 0;
  cost[dest] = 0;
  // Binary heap of nodes by cost.
  let heapNode = new Int32Array(1024);
  let heapCost = new Float64Array(1024);
  let size = 1;
  heapNode[0] = dest;
  const push = (node: number, c: number) => {
    if (size === heapNode.length) {
      const [oldNode, oldCost] = [heapNode, heapCost];
      heapNode = new Int32Array(size * 2);
      heapCost = new Float64Array(size * 2);
      heapNode.set(oldNode);
      heapCost.set(oldCost);
    }
    let i = size++;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heapCost[p]! <= c) break;
      heapNode[i] = heapNode[p]!;
      heapCost[i] = heapCost[p]!;
      i = p;
    }
    heapNode[i] = node;
    heapCost[i] = c;
  };
  /** Takes the first entry off the heap (the caller has read it). */
  const drop = () => {
    const node = heapNode[--size]!;
    const c = heapCost[size]!;
    let i = 0;
    for (;;) {
      let m = 2 * i + 1;
      if (m >= size) break;
      if (m + 1 < size && heapCost[m + 1]! < heapCost[m]!) m++;
      if (heapCost[m]! >= c) break;
      heapNode[i] = heapNode[m]!;
      heapCost[i] = heapCost[m]!;
      i = m;
    }
    heapNode[i] = node;
    heapCost[i] = c;
  };
  const reach = (until: number) => {
    while (size && !done[until]) {
      const node = heapNode[0]!;
      const c = heapCost[0]!;
      drop();
      if (c > cost[node]!) continue;
      done[node] = 1;
      for (const e of roads.adjacency[node]!) {
        // R5: the tree grows back from the destination, so it takes each edge the way a keke drives it, from
        // e.to to this node; against a one-way rule that costs WRONG_WAY more.
        const nc = c + e.len + (oneWay && !e.okBack ? WRONG_WAY : 0);
        if (nc < cost[e.to]!) {
          cost[e.to] = nc;
          dist[e.to] = dist[node]! + e.len;
          next[e.to] = node;
          push(e.to, nc);
        }
      }
    }
  };
  return { dest, dist, cost, next, reach };
}

export interface Route {
  /** Points from the player to the destination. */
  pts: Vec2[];
  /** Total length in metres. */
  len: number;
}

/**
 * Route from (x, y) to the tree's destination, starting from the better end of the nearest road segment (on
 * `level`, when given: R3b).
 */
export function routeFrom(
  tree: RouteTree,
  roads: RoadNetwork,
  nodes: Vec2[],
  x: number,
  y: number,
  level?: number,
): Route {
  let start = -1;
  const hit = roads.nearest(x, y, level);
  if (hit.seg >= 0 && hit.dist < 6) {
    const s = roads.segments[hit.seg]!;
    // Both ends join the network at the same place, so where one end isn't in the main one, neither is.
    if (roads.isMain(s.a) || !roads.isMain(tree.dest)) {
      tree.reach(s.a);
      tree.reach(s.b);
    }
    // R5: on a one-way road, heading for the end behind costs a wrong-way stretch.
    const fwd = roads.adjacency[s.a]!.some((e) => e.to === s.b && e.ok);
    const back = roads.adjacency[s.b]!.some((e) => e.to === s.a && e.ok);
    const ca = Math.hypot(x - s.ax, y - s.ay) + tree.cost[s.a]! + (back ? 0 : WRONG_WAY);
    const cb = Math.hypot(x - s.bx, y - s.by) + tree.cost[s.b]! + (fwd ? 0 : WRONG_WAY);
    start = ca < cb ? s.a : s.b;
  }
  if (start < 0 || !Number.isFinite(tree.dist[start]!)) {
    start = roads.nearestMain(x, y);
    if (start >= 0) tree.reach(start);
    if (start >= 0 && !Number.isFinite(tree.dist[start]!)) start = -1;
  }
  const pts: Vec2[] = [[x, y]];
  if (start < 0) return { pts, len: Infinity };
  const [sx, sy] = nodes[start]!;
  let n = start;
  for (let guard = 0; n >= 0 && guard < 4000; guard++) {
    pts.push(nodes[n]!);
    if (n === tree.dest) break;
    n = tree.next[n]!;
  }
  return { pts, len: Math.hypot(sx - x, sy - y) + tree.dist[start]! };
}
