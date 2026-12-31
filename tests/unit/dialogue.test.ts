import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createSaveStore } from '../../src/platform/save';
import { PHOTO_M, createRideLoop } from '../../src/play';
import { newGame, type GameState } from '../../src/sim/rides';
import {
  BISI,
  FIRST_RIDE,
  INTRO,
  LINES,
  PAGES_FOUND,
  PASSENGERS,
  STAGE_DONE,
  type Line,
} from '../../src/story/content';
import { PARCEL, SIGN_RIDES, STAGES, STAGE1_LINES, notebookPlaces } from '../../src/story/stages';
import type { DialogContent, Dialogs } from '../../src/ui/dialog';
import { seededRandom } from '../../src/world/props';
import { RoadNetwork } from '../../src/world/roads';
import { hubStart } from '../../src/world/start';
import { parseZone } from '../../src/world/zone';

const SCENES: Record<string, readonly Line[]> = {
  opening: INTRO,
  'first ride': FIRST_RIDE,
  'Mama Bisi': BISI,
  'pages found': PAGES_FOUND,
  'Prologue end': STAGE_DONE,
  'Stage 1 opening': STAGE1_LINES.opening,
  'Alhaja Sidi': STAGE1_LINES.sidi,
  'Stage 1 end': STAGES[1]!.done,
  'Stage 1 end, page found': STAGES[1]!.doneWithPage!,
};
const all = Object.entries(SCENES).flatMap(([scene, lines]) => lines.map((l) => ({ scene, ...l })));

describe('the lines', () => {
  it('are short enough for a phone, and Ayo answers every one in a few words', () => {
    for (const l of all) {
      expect(l.text.length, l.text).toBeLessThanOrEqual(150);
      expect(l.reply, l.text).toBeTruthy();
      expect(l.reply!.length, l.reply).toBeLessThanOrEqual(20);
    }
  });

  it('have a subtitle for every bit of Yoruba', () => {
    // Letters only Yoruba has here, or a tone mark. Baba's name is on his card.
    const yoruba = /[ẹọṣẸỌṢàáèéìíòóùú]|\u0300|\u0301/;
    for (const l of all) {
      if (l.yoruba) {
        expect(l.text).toContain(l.yoruba.says);
        expect(l.yoruba.means, l.text).toBeTruthy();
        expect(l.yoruba.means).not.toMatch(yoruba);
      }
      expect(l.text.replace(l.yoruba?.says ?? '', ''), l.text).not.toMatch(yoruba);
      expect(l.reply).not.toMatch(yoruba);
    }
    expect(all.filter((l) => l.yoruba)).toHaveLength(3);
  });

  it('never call Ayo a man or a woman', () => {
    const said = [...all.flatMap((l) => [l.text, l.reply!]), ...Object.values(LINES).flat()];
    for (const s of said) expect(s).not.toMatch(/\bmy (brother|sister|son|daughter)\b|\b(sir|madam)\b/i);
  });

  it('give nobody a name someone else has', () => {
    const names = [
      ...PASSENGERS.map((p) => p.name),
      'Officer Biodun',
      'Officer Kemi',
      'Officer Musa',
      'Bola',
    ];
    const last = names.map((n) => n.split(' ').at(-1)!);
    expect(new Set(last).size).toBe(last.length);
  });
});

const zone = parseZone(JSON.parse(readFileSync('public/zones/ilorin.json', 'utf8')));
const roads = new RoadNetwork(zone);
const spots = zone.places!.spots;
const notebook = notebookPlaces(zone);

/** The ride loop with a screen that only writes down what it is asked to show. */
function play(from: Partial<GameState>, data = new Map<string, string>()) {
  const saves = createSaveStore(
    {
      getItem: (k) => data.get(k) ?? null,
      setItem: (k, v) => void data.set(k, v),
      removeItem: (k) => void data.delete(k),
    },
    notebook.length,
  );
  if (!data.size) saves.save({ ...newGame(notebook.length), introDone: true, ...from });
  let card: DialogContent | null = null;
  const scenes: (readonly Line[])[] = [];
  const dialogs: Dialogs = {
    get open() {
      return card !== null;
    },
    show: (c) => void (card = c),
    // Read to the end at once: Skip and the last reply both do just this (src/ui/dialog.ts).
    chain(lines, done) {
      scenes.push(lines);
      done?.();
    },
    toast: () => undefined,
  };
  const nothing = () => undefined;
  const start = spots[0]!;
  const player = { x: start.stopX, y: start.stopY, h: 0, v: 0 };
  const loop = createRideLoop({
    zone,
    player,
    notebook,
    home: { x: start.stopX, y: start.stopY, h: 0 },
    hub: hubStart(zone, spots),
    arrive: (then) => then(),
    opening: () => ({ said: () => {}, end: () => {} }),
    roads,
    spots,
    saves,
    dialogs,
    markers: {
      setWaiting: nothing,
      setRider: nothing,
      setDestination: nothing,
      setArrowTarget: nothing,
      setNotebook: nothing,
      setWorkshops: nothing,
      setChallenges: nothing,
      heights: () => [],
      update: nothing,
    },
    sound: {
      unlock: nothing,
      engine: nothing,
      horn: nothing,
      whistle: nothing,
      thud: nothing,
      coin: nothing,
      shutter: nothing,
      muted: true,
    },
    wardens: [],
    rand: seededRandom(7),
    flash: nothing,
    workshops: [],
    challenges: [],
  });
  loop.begin(false);
  card = null;
  const press = (label: RegExp) => {
    const b = card!.buttons.find((x) => label.test(x.label))!;
    card = null;
    b.onClick?.();
  };
  return {
    loop,
    scenes,
    data,
    saved: () => saves.load()!,
    press,
    /** Picks someone up (`pax`, or whoever waits) and takes them where they are going. */
    ride(pax?: string) {
      loop.update(0.02, player, true);
      const o = loop.offers[0]!;
      if (pax) o.pax = PASSENGERS.find((p) => p.id === pax)!;
      Object.assign(player, { x: spots[o.spot]!.stopX, y: spots[o.spot]!.stopY });
      loop.update(0.02, player, true);
      press(/^Accept/);
      const to = spots[loop.trip!.toSpot]!;
      Object.assign(player, { x: to.stopX, y: to.stopY });
      loop.update(0.02, player, true);
      expect(card!.rows!.at(-1)!.label).toBe('You earned');
    },
    photo(i: number) {
      Object.assign(player, { x: notebook[i]!.x + PHOTO_M / 2, y: notebook[i]!.y });
      loop.update(0.02, player, true);
      expect(loop.photoTarget).toBe(i);
      loop.takePhoto();
    },
  };
}

describe('the scenes', () => {
  it('Mama rings after the first ride, and only then', () => {
    const g = play({});
    g.ride('sani');
    expect(g.scenes).toEqual([]);
    g.press(/Find the next/);
    expect(g.scenes).toEqual([FIRST_RIDE]);
    g.ride('sani');
    g.press(/Find the next/);
    expect(g.scenes).toHaveLength(1);
    // Nor after coming back another day.
    const later = play({}, g.data);
    later.ride('sani');
    later.press(/Find the next/);
    expect(later.scenes).toEqual([]);
  });

  it('Mama Bisi tells her story as she gets down, once, and it is saved', () => {
    const g = play({ rides: 4, respect: 30 });
    g.ride('bisi');
    // Closing the game here loses nothing: she rides again.
    expect(g.saved().bisiDone).toBe(false);
    const before = g.saved().respect;
    g.press(/Find the next/);
    expect(g.scenes).toEqual([BISI]);
    expect(g.saved()).toMatchObject({ bisiDone: true, respect: before + 3 });
    g.ride('bisi');
    g.press(/Find the next/);
    expect(g.scenes).toHaveLength(1);
  });

  it('Mama Bisi first, then the call, when she is the very first passenger', () => {
    const g = play({});
    g.ride('bisi');
    g.press(/Find the next/);
    expect(g.scenes).toEqual([BISI, FIRST_RIDE]);
  });

  it('Baba remembers when the last of the three pages is found, in any order', () => {
    const g = play({ rides: 2 });
    g.photo(2);
    g.press(/Keep driving/);
    g.photo(0);
    g.press(/Keep driving/);
    expect(g.scenes).toEqual([]);
    g.photo(1);
    g.press(/Next/);
    expect(g.scenes).toEqual([PAGES_FOUND]);
  });

  it("Stage 1 ends with Baba's friend only if its page was found", () => {
    const done = {
      stage: 1,
      stageDone: true,
      rides: 9,
      stageFrom: 5000,
      money: 11_000,
      signRides: SIGN_RIDES,
      best: { [PARCEL]: 120 },
    };
    const { done: end, doneWithPage } = STAGES[1]!;
    const without = play(done);
    without.ride('sani');
    without.press(/Find the next/);
    expect(without.scenes).toEqual([end]);
    const withPage = play({ ...done, pages: [false, false, false, true] });
    withPage.ride('sani');
    withPage.press(/Find the next/);
    expect(withPage.scenes).toEqual([[...end, ...doneWithPage!]]);
  });
});
