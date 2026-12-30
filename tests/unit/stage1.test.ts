import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createSaveStore, repairState, SAVE_KEY } from '../../src/platform/save';
import { newGame, refillOffers, waitAt, type GameState, type Offer } from '../../src/sim/rides';
import {
  FOUND_M,
  LOST_M,
  WRONG_M,
  bySigns,
  guided,
  startSignRide,
  stepSignRide,
  type SignRide,
} from '../../src/sim/signride';
import { medalTimes } from '../../src/sim/challenges';
import { CHALLENGES } from '../../src/story/content';
import {
  PARCEL,
  SIGN_RIDES,
  SIGN_ROADS,
  STAGES,
  earned,
  notebookPlaces,
  pagesSoFar,
  stage1Done,
  stage1Stars,
} from '../../src/story/stages';
import { PHOTO_M } from '../../src/play';
import { boardAhead } from '../../src/world/approach';
import { Obstacles, areaPolygons } from '../../src/world/collision';
import { Flyovers } from '../../src/world/flyovers';
import { furnishTile } from '../../src/world/furnish';
import { planPoles } from '../../src/world/poles';
import { roundaboutIslands } from '../../src/world/props';
import { RoadNetwork } from '../../src/world/roads';
import { routeFrom, routeTree } from '../../src/world/routing';
import { hubStart } from '../../src/world/start';
import { parseArea, parseZone } from '../../src/world/zone';

// Stage 1, "Learn the city" (GERI-1 step 3), on the city's own map.
const city = parseZone(JSON.parse(readFileSync('public/zones/ilorin.json', 'utf8')));
const roads = new RoadNetwork(city);
const hub = city.hubs[0]!;
const spots = city.places!.spots;
const atHub = spots.filter((s) => s.hub === hub.name);
const stopOn = (name: string) => spots.find((s) => s.name === name)!;

/** The points of a legal ride between two stops, about 2 m apart. */
function drive(from: { stopX: number; stopY: number }, to: string): [number, number][] {
  const { pts } = routeFrom(routeTree(roads, stopOn(to).node), roads, city.nodes, from.stopX, from.stopY, 0);
  return pts.slice(1).flatMap(([bx, by], i) => {
    const [ax, ay] = pts[i]!;
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 2));
    return Array.from({ length: n }, (_, k): [number, number] => [
      ax + ((bx - ax) * (k + 1)) / n,
      ay + ((by - ay) * (k + 1)) / n,
    ]);
  });
}
const ride = (to: string): SignRide => startSignRide(hub, { x: stopOn(to).stopX, y: stopOn(to).stopY });
const go = (r: SignRide, pts: [number, number][]) =>
  pts.map(([x, y]) => stepSignRide(r, x, y)).filter(Boolean);

describe('a ride found by the road signs', () => {
  it('ends with no hint on any legal ride from the roundabout, and shows the way for the last stretch only', () => {
    for (const from of atHub)
      for (const to of SIGN_ROADS) {
        if (from.name.endsWith(to)) continue;
        const r = ride(to);
        const pts = drive(from, to);
        const at = pts.findIndex(([x, y]) => stepSignRide(r, x, y) === 'found');
        expect(at, `${from.name} to ${to}`).toBeGreaterThan(0);
        expect(r.hints, `${from.name} to ${to}`).toBe(0);
        const [x, y] = pts[at]!;
        expect(Math.hypot(x - hub.x, y - hub.y)).toBeLessThan(FOUND_M + 5);
        expect(guided(r) && bySigns(r)).toBe(true);
      }
  });

  it('gives a hint on the wrong road, and still counts when the right one is found after it', () => {
    const [from] = atHub;
    const r = ride('Asa Dam Road');
    const wrong = drive(from!, 'Airport Road');
    expect(go(r, wrong)).toEqual(['hint']);
    expect(guided(r)).toBe(false);
    // Back to the roundabout and out on the right road.
    expect(go(r, [...wrong.reverse(), ...drive(from!, 'Asa Dam Road')])).toEqual(['found']);
    expect(bySigns(r)).toBe(true);
  });

  it('shows the green line the second time, and then does not count', () => {
    const r = ride('Asa Dam Road');
    const out = (d: number): [number, number] => [hub.x - d * 0.66, hub.y - d * 0.75];
    const along = (a: number, b: number) =>
      Array.from({ length: Math.abs(b - a) + 1 }, (_, i) => out(a + Math.sign(b - a) * i));
    expect(go(r, along(24, 24 + WRONG_M))).toEqual([]);
    expect(go(r, along(24 + WRONG_M, 30 + WRONG_M))).toEqual(['hint']);
    // Nothing more on the way to the next gap to turn in, nor on the way back; then a wrong road again.
    expect(go(r, along(30 + WRONG_M, 800))).toEqual([]);
    expect(go(r, along(800, 30 + WRONG_M))).toEqual([]);
    expect(go(r, along(30 + WRONG_M, 24))).toEqual([]);
    expect(go(r, along(24, 30 + WRONG_M))).toEqual(['line']);
    expect(guided(r)).toBe(true);
    expect(bySigns(r)).toBe(false);
    expect(go(r, drive(atHub[0]!, 'Asa Dam Road'))).toEqual([]);
  });

  it('shows the green line to someone who drives on and on after the hint', () => {
    const r = ride('Asa Dam Road');
    const pts = Array.from({ length: 1300 }, (_, i): [number, number] => [
      hub.x - i * 0.66,
      hub.y - i * 0.75,
    ]);
    expect(go(r, pts)).toEqual(['hint', 'line']);
    expect(Math.hypot(pts.at(-1)![0] - hub.x, pts.at(-1)![1] - hub.y)).toBeGreaterThan(LOST_M);
  });

  it('goes to a different road each time, whichever stop it starts from', () => {
    for (const from of atHub) {
      const to = SIGN_ROADS.slice(0, SIGN_RIDES).map((n) =>
        from.name.endsWith(n) ? SIGN_ROADS[SIGN_RIDES]! : n,
      );
      expect(new Set(to).size).toBe(SIGN_RIDES);
      for (const n of to) expect(from.name.endsWith(n)).toBe(false);
    }
  });
});

describe('the passengers of the lesson', () => {
  it('wait where the last ride ended, once', () => {
    const offers: Offer[] = [];
    const s = newGame(4);
    waitAt(offers, 5, s, () => 0);
    waitAt(offers, 5, s, () => 0);
    expect(offers.map((o) => o.spot)).toEqual([5]);
    for (const i of [6, 7, 8]) waitAt(offers, i, s, () => 0);
    expect(offers.map((o) => o.spot)).toEqual([8, 7, 6]);
    expect(new Set(offers.map((o) => o.pax.id)).size).toBe(3);
  });

  it('are only at Geri-Alimi while the other stops are kept free of them', () => {
    const here = spots
      .map((_, i) => i)
      .filter((i) => spots[i]!.hub || SIGN_ROADS.includes(spots[i]!.name as never));
    expect(here).toHaveLength(6);
    const offers: Offer[] = [];
    const rest = spots.map((_, i) => i).filter((i) => !here.includes(i));
    refillOffers(offers, spots, hubStart(city, spots)!, newGame(4), rest, Math.random);
    expect(offers).toHaveLength(3);
    for (const o of offers) expect(here).toContain(o.spot);
  });
});

describe('the big direction boards', () => {
  const { boards } = city.places!;

  it('stand one on each road in, before the roundabout, with an arrow for each of the other three', () => {
    expect(boards).toHaveLength(4);
    boards.forEach((b, i) => {
      const own = hub.roadStops[i]![0];
      expect(b.rows.map(([n]) => n)).toEqual(hub.roadStops.map(([n]) => n).filter((n) => n !== own));
      const x = b.x - Math.sin(b.h) * b.over;
      const y = b.y + Math.cos(b.h) * b.over;
      const road = roads.segments[roads.nearest(x, y, 0).seg]!;
      expect(city.roads[road.road]!.n).toBe(own);
      // Facing the traffic that drives in, on the ground and off the road.
      expect((hub.x - x) * Math.cos(b.h) + (hub.y - y) * Math.sin(b.h)).toBeGreaterThan(50);
      expect(roads.nearest(b.x, b.y).dist).toBeGreaterThan(0.9);
      for (const [name, turn] of b.rows) {
        const s = stopOn(name);
        const out = Math.atan2(s.stopY - hub.y, s.stopX - hub.x);
        expect(Math.cos(b.h + (turn * Math.PI) / 180 - out), `${own}: ${name}`).toBeGreaterThan(0.99);
      }
      // One road goes straight on, one left and one right.
      expect(b.rows.map(([, t]) => Math.round(t / 90)).sort()).toEqual([-1, 0, 1]);
    });
  });

  it('are shown to a driver coming up to them, and to nobody else', () => {
    for (const b of boards) {
      const at = (m: number, h = b.h) =>
        boardAhead(
          boards,
          b.x - Math.sin(b.h) * 4 + Math.cos(b.h) * m,
          b.y + Math.cos(b.h) * 4 + Math.sin(b.h) * m,
          h,
        );
      expect(at(-60)).toBe(b);
      expect(at(5)).toBe(b);
      expect(at(-90)).toBeNull();
      expect(at(30)).toBeNull();
      expect(at(-60, b.h + Math.PI)).toBeNull();
    }
    // The first can be read from the stop where the lesson's first ride begins.
    const s = atHub[0]!;
    expect(boardAhead(boards, s.stopX, s.stopY, s.heading)).toBe(boards[2]);
  });

  it('keep clear of everything else on the kerb, and of the stops', () => {
    const size = city.tiles!.size;
    const fly = new Flyovers(city);
    const solid = new Obstacles(city, fly.ground);
    const read = (c: number, r: number) =>
      parseArea(JSON.parse(readFileSync(`public/zones/ilorin/t${c}_${r}.json`, 'utf8')));
    const areas = new Map<string, ReturnType<typeof read>>();
    const area = (c: number, r: number) => {
      const k = `${c},${r}`;
      if (!areas.has(k)) {
        areas.set(k, read(c, r));
        solid.addGroup(k, areaPolygons(areas.get(k)!));
      }
      return areas.get(k)!;
    };
    const plan = planPoles(city, roads, size);
    const islands = roundaboutIslands(city);
    for (const b of boards) {
      const [c, r] = [Math.floor(b.x / size), Math.floor(b.y / size)];
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) area(c + i, r + j);
      const poles = (cc: number, rr: number) => plan.get(`${cc},${rr}`) ?? [];
      const f = furnishTile({ zone: city, roads, islands, fly, solid, size, poles, area }, area(c, r), c, r);
      expect(f.boards).toContain(b);
      const near = (list: { x: number; y: number }[], m: number) =>
        list.filter((p) => Math.hypot(p.x - b.x, p.y - b.y) < m);
      expect(near(f.poles, 1.5)).toEqual([]);
      expect(near(f.stalls, 2)).toEqual([]);
      expect(near(f.posts, 1.5)).toEqual([]);
      expect(solid.collide(b.x, b.y, 0.5).hit).toBe(false);
      expect(
        new Obstacles(
          { roundabouts: [] },
          f.kiosks.map((k) => k.poly),
        ).collide(b.x, b.y, 0.5).hit,
      ).toBe(false);
      for (const s of spots) expect(Math.hypot(s.kerbX - b.x, s.kerbY - b.y)).toBeGreaterThan(8);
    }
  });
});

describe('Stage 1 on the map', () => {
  it('starts on the road to the first stop, facing the roundabout', () => {
    const p = hubStart(city, spots)!;
    expect(roads.nearest(p.x, p.y, 0).dist).toBeLessThan(-1);
    const s = atHub[0]!;
    const ahead = (s.stopX - p.x) * Math.cos(p.h) + (s.stopY - p.y) * Math.sin(p.h);
    expect(ahead).toBeGreaterThan(100);
    expect((hub.x - p.x) * Math.cos(p.h) + (hub.y - p.y) * Math.sin(p.h)).toBeGreaterThan(ahead);
    expect(hubStart({ hubs: [] }, spots)).toBeNull();
  });

  it('has its parcel run over the roundabout, by legal roads, with time to do it', () => {
    const c = city.places!.challenges.find((x) => x.id === PARCEL)!;
    expect(CHALLENGES.at(-1)).toMatchObject({ id: PARCEL, stage: 1 });
    expect(c.d).toBeGreaterThan(900);
    expect(c.d).toBeLessThan(1300);
    const tree = routeTree(roads, c.finish.node);
    expect(tree.cost[c.start.node]!).toBeCloseTo(c.d, 3);
    expect(medalTimes(c.d).bronze).toBeGreaterThan(c.d / 8);
    for (const s of spots) {
      expect(Math.hypot(s.stopX - c.start.stopX, s.stopY - c.start.stopY)).toBeGreaterThan(35);
      expect(Math.hypot(s.stopX - c.finish.stopX, s.stopY - c.finish.stopY)).toBeGreaterThan(19);
    }
  });

  it("has Baba's page within a photo's reach of the roundabout's road", () => {
    const places = notebookPlaces(city);
    expect(places.map((p) => p.stage)).toEqual([0, 0, 0, 1]);
    const page = places[3]!;
    const ring = city.roads.filter((r) => r.rb).flatMap((r) => r.p.map((i) => city.nodes[i]!));
    const reach = ring.filter(([x, y]) => Math.hypot(x - page.x, y - page.y) < PHOTO_M);
    expect(reach.length).toBeGreaterThan(5);
  });
});

describe('what Stage 1 asks for', () => {
  const places = notebookPlaces(city);
  const done: GameState = {
    ...newGame(4),
    stage: 1,
    stageFrom: 5200,
    money: 11_200,
    signRides: SIGN_RIDES,
    best: { [PARCEL]: 120 },
    respect: 40,
  };

  it('is the sign rides, the parcel and money earned since it began', () => {
    expect(earned(done)).toBe(STAGES[1]!.goal);
    expect(stage1Done(done)).toBe(true);
    expect(stage1Done({ ...done, signRides: 2 })).toBe(false);
    expect(stage1Done({ ...done, best: {} })).toBe(false);
    expect(stage1Done({ ...done, money: 11_150 })).toBe(false);
    expect(earned({ money: 100, stageFrom: 5200 })).toBe(0);
  });

  it('gives a star for finishing, one for the page and one for Respect', () => {
    expect(stage1Stars(done, places)).toBe(1);
    expect(stage1Stars({ ...done, respect: 50 }, places)).toBe(2);
    expect(stage1Stars({ ...done, pages: [true, true, true, false] }, places)).toBe(1);
    expect(stage1Stars({ ...done, respect: 50, pages: [false, false, false, true] }, places)).toBe(3);
  });

  it("doesn't count its page before it begins", () => {
    expect(pagesSoFar({ pages: [true, false, false, false], stage: 0 }, places)).toEqual({
      found: 1,
      total: 3,
    });
    expect(pagesSoFar({ pages: [true, false, false, true], stage: 1 }, places)).toEqual({
      found: 2,
      total: 4,
    });
  });

  it('is kept in saves, and older saves load in the Prologue with nothing lost', () => {
    const data = new Map<string, string>();
    const store = {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
      removeItem: (k: string) => void data.delete(k),
    };
    const saves = createSaveStore(store, 4);
    const game = { ...done, stageDone: true, introDone: true };
    saves.save(game);
    expect(saves.load()).toEqual(game);
    const old = {
      money: 5200,
      respect: 61,
      pages: [true, true, false],
      rides: 12,
      damage: 4,
      best: {},
      stageDone: true,
    };
    data.set(SAVE_KEY, JSON.stringify({ schemaVersion: 4, updatedAt: '2026-12-29T00:00:00Z', state: old }));
    expect(saves.load()).toMatchObject({ ...old, pages: [true, true, false, false], stage: 0, stars: 0 });
    // A stage that doesn't exist, and numbers out of range.
    expect(repairState({ stage: 7, signRides: 9, stars: 12, stageFrom: -4 }, 4)).toMatchObject({
      stage: 1,
      stageDone: true,
      signRides: 3,
      stars: 3,
      stageFrom: 0,
    });
  });
});
