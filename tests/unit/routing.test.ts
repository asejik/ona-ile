import { describe, expect, it } from 'vitest';
import { CHALLENGES } from '../../src/story/content';
import { placeChallenges } from '../../src/world/challenges';
import { RoadNetwork } from '../../src/world/roads';
import { WRONG_WAY, growingTree, routeFrom, routeTree } from '../../src/world/routing';
import { buildSpots } from '../../src/world/spots';
import { realZone } from './fixtures';

// R5: routes (the arrow on the road, the line on the maps, fares and challenge times) keep to one-way roads.
const zone = realZone();
const roads = new RoadNetwork(zone);
const spots = buildSpots(zone, roads);
/** True when a keke may drive from node a straight to node b. */
const drivable = (a: number, b: number) => roads.adjacency[a]!.some((e) => e.to === b && e.ok);

describe('routes keep to one-way roads (R5)', () => {
  it('has one-way roads to keep to', () => {
    const oneWay = roads.segments.filter((s) => !drivable(s.b, s.a)).length;
    expect(oneWay).toBeGreaterThan(500);
  });

  it('never takes a road against its one-way direction where a legal way exists', () => {
    for (const s of spots) {
      const tree = routeTree(roads, s.node);
      tree.next.forEach((n, i) => {
        if (n >= 0 && tree.cost[i]! < WRONG_WAY)
          expect(drivable(i, n), `node ${i} to ${n}, towards ${s.name}`).toBe(true);
      });
    }
  });

  it('goes the wrong way only to the few stops on one-way roads the zone edge cuts off', () => {
    // Those stops can only be reached by a wrong-way stretch; every route out of any stop is legal.
    const cutOff = new Set<number>();
    for (const s of spots) {
      const tree = routeTree(roads, s.node);
      const wrongWay = spots.filter((f) => f !== s && tree.cost[f.node]! >= WRONG_WAY);
      if (wrongWay.length) cutOff.add(s.node);
      // A wrong-way route still has its real length, for fares and the tracker.
      for (const f of wrongWay) expect(tree.dist[f.node]!).toBeLessThan(WRONG_WAY);
    }
    expect(cutOff.size).toBeLessThanOrEqual(3);
    for (const s of spots) {
      if (cutOff.has(s.node)) continue;
      const tree = routeTree(roads, s.node);
      for (const f of spots) expect(tree.cost[f.node]!, `${f.name} to ${s.name}`).toBeLessThan(WRONG_WAY);
    }
  });

  it('gives the same routes from a tree grown only as far as needed (C3b)', () => {
    for (const s of spots) {
      const whole = routeTree(roads, s.node);
      const tree = growingTree(roads, s.node);
      for (const from of spots) {
        tree.reach(from.node);
        for (let n = from.node; n >= 0; n = tree.next[n]!) {
          expect(tree.dist[n]).toBe(whole.dist[n]);
          expect(tree.cost[n]).toBe(whole.cost[n]);
          expect(tree.next[n]).toBe(whole.next[n]);
        }
      }
    }
    // One short trip leaves most of the zone alone.
    const near = growingTree(roads, spots[0]!.node);
    near.reach(roads.adjacency[spots[0]!.node]![0]!.to);
    expect(near.dist.filter((d) => Number.isFinite(d)).length).toBeLessThan(roads.mainNodes.length / 2);
  });

  it('finds the nearest node of the main network, near or far from any road (C3b)', () => {
    const [x0, y0, x1, y1] = zone.bounds;
    for (let i = 0; i < 200; i++) {
      // A spread of points over the zone and 200 m past its edge.
      const x = x0 - 200 + ((i * 0.618) % 1) * (x1 - x0 + 400);
      const y = y0 - 200 + ((i * 0.414) % 1) * (y1 - y0 + 400);
      let best = Infinity;
      let node = -1;
      for (const n of roads.mainNodes) {
        const d = Math.hypot(zone.nodes[n]![0] - x, zone.nodes[n]![1] - y);
        if (d < best) {
          best = d;
          node = n;
        }
      }
      expect(roads.nearestMain(x, y), `${x}, ${y}`).toBe(node);
    }
  });

  it('starts from the end of a one-way road that lies ahead', () => {
    const tree = routeTree(roads, spots[0]!.node);
    let checked = 0;
    for (const s of roads.segments) {
      if (drivable(s.b, s.a) || tree.cost[s.b]! >= WRONG_WAY || s.lift) continue;
      const len = Math.hypot(s.bx - s.ax, s.by - s.ay);
      if (len < 4) continue;
      const x = (s.ax + s.bx) / 2;
      const y = (s.ay + s.by) / 2;
      // Only where this segment is the nearest road, so the route starts on it.
      if (roads.segments[roads.nearest(x, y).seg] !== s) continue;
      const r = routeFrom(tree, roads, zone.nodes, x, y);
      expect(r.pts[1]).toEqual(zone.nodes[s.b]);
      checked++;
    }
    expect(checked).toBeGreaterThan(300);
  });

  it('can still reach every pickup stop from every other', () => {
    for (const s of spots) {
      const tree = routeTree(roads, s.node);
      for (const from of spots)
        expect(tree.dist[from.node], `${from.name} to ${s.name}`).toBeLessThan(Infinity);
    }
  });

  it('puts challenge boards beside the half that heads for the finish, not one that needs a U-turn', () => {
    for (const p of placeChallenges(zone, roads, CHALLENGES, spots)) {
      const free = routeTree(roads, p.finish.node, false);
      expect(p.d - free.dist[p.start.node]!, p.id).toBeLessThan(50);
    }
  });
});
