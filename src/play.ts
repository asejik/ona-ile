/**
 * The Prologue's ride loop, wiring the pure logic (sim/) to the screens (ui/) and markers (render/).
 * Ported from prototype v0.1's section 6, with CORE-4, CORE-5 and HUD-1 built in.
 */
import type { Markers } from './render/markers';
import {
  BROKEN,
  TOW_FEE,
  addDamage,
  handling,
  impactDamage,
  kerbDamage,
  repairCost,
  repairQuote,
  startsPulling,
} from './sim/damage';
import {
  REACH_M,
  addRespect,
  askPrice,
  bumpComfort,
  chooseDestination,
  farePrice,
  haggleChance,
  newGame,
  refillOffers,
  scoreTrip,
  startTrip,
  stepTrip,
  waitAt,
  type GameState,
  type Offer,
  type Trip,
} from './sim/rides';
import { bySigns, guided, startSignRide, stepSignRide, type SignRide } from './sim/signride';
import {
  FINE,
  FINE_RESPECT,
  HONK_RESPECT,
  PRAISE_RESPECT,
  honkAtWardens,
  type Warden,
  type WardenEvent,
} from './sim/wardens';
import type { SaveStore } from './platform/save';
import {
  clock,
  finishTime,
  medalFor,
  medalTimes,
  startRun,
  stepRun,
  type Medal,
  type Run,
} from './sim/challenges';
import type { PotholeHit } from './sim/potholes';
import type { Wear } from './sim/vehicle';
import {
  BISI,
  BREAKDOWN,
  CHALLENGES,
  CHALLENGE_LINES,
  FIRST_RIDE,
  INTRO,
  LATI,
  LINES,
  CAST,
  PAGES_FOUND,
  PASSENGERS,
  naira,
  passengerWho,
  type Line,
  pick,
  type Passenger,
  wardenWho,
  type Who,
} from './story/content';
import {
  PARCEL,
  PARCEL_PAY,
  SIGN_RIDES,
  SIGN_ROADS,
  SIGN_STAGE,
  STAGE1_LINES,
  STAGES,
  STAR_RESPECT,
  earned,
  pagesSoFar,
  stage1Done,
  stage1Stars,
  type NotebookPlace,
} from './story/stages';
import type { Sound } from './ui/audio';
import type { DialogButton, Dialogs } from './ui/dialog';
import type { TrackerState } from './ui/tracker';
import type { ChallengePlace } from './world/challenges';
import type { RoadNetwork } from './world/roads';
import { growingTree, routeFrom, type Route, type RouteTree } from './world/routing';
import { atSpot as atStop, type Spot } from './world/spots';
import type { Pose } from './world/start';
import { nearestWorkshop } from './world/workshop';
import type { Zone } from './world/zone';

/** Photos can be taken within this distance of a notebook place. */
export const PHOTO_M = 26;

export interface RideLoop {
  readonly state: GameState;
  readonly trip: Trip | null;
  readonly offers: Offer[];
  /** Index of the notebook place in photo range, or null. */
  readonly photoTarget: number | null;
  /** How the keke drives at its current damage (DMG-3). */
  readonly wear: Wear;
  /** True when the keke won't go: broken down (DMG-3), or held for a challenge countdown (TIME-1). */
  readonly held: boolean;
  /** The timed challenge being driven, or null. */
  readonly run: { id: string; t: number; countdown: number } | null;
  /**
   * R5: the way by road, from the keke, to the drop-off, the challenge finish, or (with no one aboard) the
   * nearest waiting passenger. Null when there is nowhere to go. Drawn on the minimap and the full map.
   */
  readonly route: Route | null;
  /** False while the passenger's road has to be found by the signs (Stage 1): no pin, arrow or line shows it. */
  readonly guided: boolean;
  /** The timed challenges open at this stage. */
  readonly challenges: ChallengePlace[];
  /** The next stage, or the choice of where to drive, for the pause menu. Null when there is neither. */
  readonly travel: 'stage' | 'place' | null;
  begin(fresh: boolean): void;
  /** Opens the card `travel` stands for. */
  openTravel(): void;
  update(dt: number, player: { x: number; y: number; h: number; v: number }, onRoad: boolean): void;
  /** A collision at `impact` m/s: the passenger's comfort and the keke's damage (DMG-1). */
  bump(impact: number): void;
  /** The keke left the road at `speed` m/s and knocked the kerb. */
  kerb(speed: number): void;
  /** The keke dropped into a pothole (REAL-5). */
  pothole(hit: PotholeHit): void;
  honk(player: { x: number; y: number }): void;
  wardenEvents(events: WardenEvent[]): void;
  takePhoto(): void;
  /** Starts the stage again, from its start. */
  restart(): void;
  /** Replaces the game with one from a save code. */
  load(next: GameState): void;
  tracker(player: { x: number; y: number }): TrackerState;
}

type Player = { x: number; y: number; h: number; v: number };

export interface RideDeps {
  zone: Zone;
  /** The keke. */
  player: Player;
  /** The places in Baba's notebook, in the order of the saved pages. */
  notebook: NotebookPlace[];
  /** Where the keke starts at the Post Office, and at Geri-Alimi (null on a map without it). */
  home: Pose;
  hub: Pose | null;
  /** Waits until the map around the keke has loaded, after it was moved, then calls `then`. */
  arrive: (then: () => void) => void;
  /** Sets the opening scene with Baba beside the keke (M5). */
  opening: () => { said(line: Line): void; end(): void };
  roads: RoadNetwork;
  spots: Spot[];
  saves: SaveStore;
  dialogs: Dialogs;
  markers: Markers;
  sound: Sound;
  wardens: Warden[];
  rand: () => number;
  /** Called when a payout or flash should play (e.g. the photo flash). */
  flash: () => void;
  /** Oga Lati's workshop stops (DMG-4). The nearest one tows the keke in. */
  workshops: Spot[];
  /** Timed challenges (TIME-1): their boards and finishes. */
  challenges: ChallengePlace[];
  /** R3b: 1 while the keke is up on a flyover's deck. */
  level?: () => number;
}

/** Map C3c: route trees kept for the pickup stops, at most. */
const STOP_TREES = 12;

export function createRideLoop(d: RideDeps): RideLoop {
  /** At a stop: stopped there, on the ground (R3b: not passing over it on a flyover's deck). */
  const atSpot = (s: Spot, x: number, y: number, speed: number) => !d.level?.() && atStop(s, x, y, speed);
  const pages = d.notebook.length;
  let state: GameState = d.saves.load() ?? newGame(pages);
  let trip: Trip | null = null;
  let offers: Offer[] = [];
  let route: Route | null = null;
  let routeTimer = 0;
  /**
   * R5: route trees to the pickup stops, built the first time a passenger waits there. Map C3c: each takes about
   * 3 MB in the city, so only the ones used last are kept.
   */
  const stopTrees = new Map<number, RouteTree>();
  const stopTree = (spot: number) => {
    const t = stopTrees.get(spot) ?? growingTree(d.roads, d.spots[spot]!.node);
    // A Map keeps the order entries were added in, so the first is the one used longest ago.
    stopTrees.delete(spot);
    stopTrees.set(spot, t);
    if (stopTrees.size > STOP_TREES) stopTrees.delete(stopTrees.keys().next().value!);
    return t;
  };
  let photoTarget: number | null = null;
  /** Stage 1: the ride under way has to be found by the road signs. */
  let signs: SignRide | null = null;
  /** The timed challenge being driven (TIME-1). */
  let run: (Run & { place: ChallengePlace }) | null = null;
  /** Boards whose card has shown, until the keke drives away from them. */
  const boardShown = new Set<string>();
  /** Set once the repair card has shown, cleared once the keke drives away from the workshop. */
  let workshopBlocked = false;
  const who = (p: Passenger) => passengerWho(p, PASSENGERS.indexOf(p));
  const save = () => d.saves.save(state);

  const syncWaiting = () =>
    d.markers.setWaiting(
      offers.map((o) => ({
        id: o.pax.id,
        spot: d.spots[o.spot]!,
        cloth: o.pax.cloth,
        ...(o.pax.cap ? { cap: o.pax.cap } : {}),
      })),
    );
  const syncNotebook = () =>
    d.markers.setNotebook(
      d.notebook
        .filter((p, i) => p.stage <= state.stage && !state.pages[i])
        .map((p) => ({ x: p.x, y: p.y, found: false })),
    );
  /** What the stage has open: its notebook places and challenge boards. */
  const openChallenges = () =>
    d.challenges.filter((c) => (CHALLENGES.find((x) => x.id === c.id)?.stage ?? 0) <= state.stage);
  const syncStage = () => {
    syncNotebook();
    d.markers.setChallenges(openChallenges().map((c) => c.start));
  };

  // ---- Stage 1: rides found by the road signs ----
  const hub = d.zone.hubs[0];
  const isHub = (spot: number) => hub !== undefined && d.spots[spot]!.hub === hub.name;
  const onSignRoad = (spot: number) => (SIGN_ROADS as readonly string[]).includes(d.spots[spot]!.name);
  /** Are the rides at Geri-Alimi the lesson's? Elsewhere, and once it is learnt, passengers are as usual. */
  const learning = (at: { x: number; y: number }) =>
    hub !== undefined &&
    state.stage === SIGN_STAGE &&
    state.signRides < SIGN_RIDES &&
    Math.hypot(at.x - hub.x, at.y - hub.y) < REACH_M;
  /** While they are, passengers wait only at Geri-Alimi: everyone else's stops are busy. */
  const elsewhere = d.spots.map((_, i) => i).filter((i) => !isHub(i) && !onSignRoad(i));
  /** Where a passenger of the lesson goes: from the roundabout, out on the next road; from a road, back there. */
  const lessonDestination = (from: number) => {
    let to: number[];
    if (isHub(from)) {
      const next = SIGN_ROADS[state.signRides]!;
      const own = d.spots[from]!.name.endsWith(next);
      to = [d.spots.findIndex((s) => s.name === (own ? SIGN_ROADS[SIGN_RIDES]! : next))];
    } else to = d.spots.map((_, i) => i).filter(isHub);
    return to
      .map((spot) => {
        const tree = stopTree(spot);
        tree.reach(d.spots[from]!.node);
        return { spot, tree, d: tree.dist[d.spots[from]!.node]! };
      })
      .sort((a, b) => a.d - b.d)[0]!;
  };

  const removeOffer = (o: Offer) => {
    offers = offers.filter((x) => x !== o);
    syncWaiting();
  };

  const respect = (delta: number) => addRespect(state, delta);

  const openPickup = (o: Offer) => {
    const from = d.spots[o.spot]!;
    const lesson = learning({ x: from.stopX, y: from.stopY }) && (isHub(o.spot) || onSignRoad(o.spot));
    const bySign = lesson && isHub(o.spot);
    const dest = lesson
      ? lessonDestination(o.spot)
      : chooseDestination(
          d.roads,
          d.spots,
          o.spot,
          offers.map((x) => x.spot),
          d.rand,
          stopTree,
        );
    if (!dest) {
      o.blocked = true;
      return;
    }
    const fare = farePrice(dest.d);
    const ask = askPrice(fare);
    const destName = d.spots[dest.spot]!.name;
    d.dialogs.show({
      who: who(o.pax),
      text: pick(bySign ? STAGE1_LINES.pickup : LINES.pickup, d.rand).replace('{d}', destName),
      rows: [
        { label: 'Destination', value: destName },
        { label: 'Distance by road', value: `${Math.round(dest.d)} m` },
        { label: 'Fare offered', value: naira(fare) },
      ],
      ...(bySign ? { note: 'No green line on this ride. Follow the road signs.' } : {}),
      buttons: [
        { label: `Accept ${naira(fare)}`, onClick: () => begin(o, dest, fare, bySign) },
        {
          label: `Ask for ${naira(ask)}`,
          kind: 'outline',
          onClick: () => {
            if (d.rand() < haggleChance(state.respect)) {
              d.dialogs.toast(pick(LINES.haggleYes, d.rand), 'good', 2600, who(o.pax));
              begin(o, dest, ask, bySign);
            } else {
              d.dialogs.toast(pick(LINES.haggleNo, d.rand), 'bad', 2600, who(o.pax));
              respect(-1);
              removeOffer(o);
              save();
            }
          },
        },
        { label: 'Not now', kind: 'outline', onClick: () => (o.blocked = true) },
      ],
    });
  };

  const begin = (
    o: Offer,
    dest: NonNullable<ReturnType<typeof chooseDestination>>,
    fare: number,
    bySign: boolean,
  ) => {
    removeOffer(o);
    const to = d.spots[dest.spot]!;
    signs = bySign ? startSignRide(hub!, { x: to.stopX, y: to.stopY }) : null;
    // In the lesson, the next passenger waits where this one gets down.
    if (learning({ x: to.stopX, y: to.stopY }) && (isHub(dest.spot) || onSignRoad(dest.spot))) {
      waitAt(offers, dest.spot, state, d.rand);
      syncWaiting();
    }
    trip = startTrip(o.pax, o.spot, dest, fare, d.rand);
    route = null;
    routeTimer = 0;
    d.markers.setRider({ cloth: o.pax.cloth, ...(o.pax.cap ? { cap: o.pax.cap } : {}) });
    d.markers.setDestination(to, !signs);
    d.sound.coin();
  };

  const endTrip = () => {
    const t = trip!;
    const r = scoreTrip(t, d.rand);
    let note = '';
    if (signs) {
      if (bySigns(signs)) {
        state.signRides++;
        note = `${STAGE1_LINES.counted}: ${state.signRides} of ${SIGN_RIDES}`;
      } else note = STAGE1_LINES.notCounted;
      signs = null;
    }
    state.money += r.total;
    state.rides++;
    respect(r.respect);
    trip = null;
    route = null;
    d.markers.setRider(null);
    d.markers.setDestination(null);
    d.markers.setArrowTarget(null);
    d.sound.coin();
    save();
    const line =
      r.mood === 'late'
        ? pick(LINES.lateEnd, d.rand)
        : r.mood === 'good'
          ? pick(LINES.goodEnd, d.rand)
          : r.mood === 'bad'
            ? pick(LINES.badEnd, d.rand)
            : LINES.okEnd[0]!;
    d.dialogs.show({
      who: who(t.pax),
      mood: r.mood === 'good' ? 'happy' : r.mood === 'ok' ? 'calm' : 'annoyed',
      text: line,
      stars: r.stars,
      ...(note ? { note } : {}),
      rows: [
        { label: r.onTime ? 'Fare' : 'Fare (late, 20% off)', value: naira(r.base) },
        { label: 'On-time bonus', value: naira(r.bonus) },
        { label: 'Tip', value: naira(r.tip) },
        { label: 'Respect', value: `${r.respect > 0 ? '+' : ''}${r.respect}` },
        { label: 'You earned', value: naira(r.total), total: true },
      ],
      buttons: [{ label: 'Find the next passenger', onClick: () => afterRide(t.pax) }],
    });
  };

  /** What is said once a ride is paid: Mama Bisi's story the first time she rides, and Mama's call after ride one. */
  const afterRide = (pax: Passenger) => {
    const call = () => (state.rides === 1 ? d.dialogs.chain(FIRST_RIDE, checkStage) : checkStage());
    if (pax.special !== 'bisi' || state.bisiDone) return call();
    state.bisiDone = true;
    respect(3);
    save();
    d.dialogs.chain(BISI, call);
  };

  /** Ends the stage once all it asks for is done; later, a page or Respect can still add a star. */
  const checkStage = () => {
    if (state.stage === 0) {
      if (state.stageDone || state.money < STAGES[0]!.goal) return;
      state.stageDone = true;
      save();
      stageCard();
      return;
    }
    if (!state.stars && !stage1Done(state)) return;
    const first = !state.stars;
    const stars = Math.max(state.stars, stage1Stars(state, d.notebook));
    if (stars === state.stars) return;
    state.stars = stars;
    save();
    if (first) stageCard();
    else d.dialogs.toast(`Stage 1 now has ${stars} of 3 stars.`, 'good', 3600);
  };
  const stageCard = () => {
    const stage = STAGES[state.stage]!;
    const last = state.stage === SIGN_STAGE;
    const page = d.notebook.findIndex((p) => p.stage === state.stage);
    const said = [...stage.done, ...(state.pages[page] ? (stage.doneWithPage ?? []) : [])];
    d.dialogs.chain(said, () =>
      d.dialogs.show({
        who: {
          name: `${stage.name} complete`,
          role: stage.area,
          colour: '#1F6B45',
          symbol: '★',
        },
        text: stage.complete,
        ...(last
          ? {
              stars: state.stars,
              outOf: 3,
              rows: [
                { label: 'Stage finished', value: 'Star' },
                { label: "Baba's page", value: state.pages[page] ? 'Star' : 'Not found yet' },
                {
                  label: `Respect ${STAR_RESPECT}`,
                  value: state.respect >= STAR_RESPECT ? 'Star' : `${state.respect} so far`,
                },
              ],
            }
          : {}),
        buttons: [
          ...(loop.travel === 'stage' ? [{ label: 'Go to Stage 1', onClick: () => startStage() }] : []),
          { label: 'Keep driving', ...(loop.travel === 'stage' ? { kind: 'outline' as const } : {}) },
          {
            label: `Restart ${stage.name.toLowerCase()}`,
            kind: 'outline',
            onClick: () => loop.restart(),
          },
        ],
      }),
    );
  };

  /** Drops any ride in progress and starts from the given game. */
  const replace = (next: GameState) => {
    offers = [];
    trip = null;
    signs = null;
    run = null;
    route = null;
    syncWaiting();
    d.markers.setRider(null);
    d.markers.setDestination(null);
    d.markers.setArrowTarget(null);
    state = next;
    save();
    syncStage();
  };

  /** Puts the keke at the start of a place, with nobody aboard. At Geri-Alimi the first passenger is just ahead. */
  const goTo = (pose: Pose, then: () => void = () => undefined) => {
    replace(state);
    Object.assign(d.player, pose, { v: 0 });
    if (learning(pose)) {
      waitAt(
        offers,
        d.spots.findIndex((_, i) => isHub(i)),
        state,
        d.rand,
      );
      syncWaiting();
    }
    d.arrive(then);
  };
  /** The next morning: Stage 1 begins at Geri-Alimi. */
  const startStage = () => {
    state = { ...state, stage: SIGN_STAGE, stageFrom: state.money, signRides: 0, stars: 0 };
    goTo(d.hub!, () =>
      d.dialogs.chain(STAGE1_LINES.opening, () => d.dialogs.toast(STAGE1_LINES.start, '', 6000)),
    );
  };
  const travelCard = (stay: boolean) => {
    const next = loop.travel === 'stage';
    d.dialogs.show({
      who: {
        name: next ? 'The next morning' : 'Where to?',
        role: next ? 'Stage 1 · Geri-Alimi' : STAGES[state.stage]!.name,
        colour: '#1F6B45',
        symbol: next ? '★' : '?',
      },
      text: next
        ? "Mama's medicine is paid for. Now it is time to learn the city, at Geri-Alimi."
        : 'Where will you drive from?',
      buttons: next
        ? [
            { label: 'Go to Stage 1', onClick: startStage },
            { label: 'Stay here for now', kind: 'outline' },
          ]
        : [
            { label: 'Geri-Alimi', onClick: () => goTo(d.hub!) },
            { label: 'Post Office', kind: 'outline', onClick: () => goTo(d.home) },
            ...(stay ? [{ label: 'Stay here', kind: 'outline' as const }] : []),
          ],
    });
  };

  const damage = (amount: number) => {
    if (amount <= 0) return;
    const before = state.damage;
    state.damage = addDamage(state.damage, amount);
    if (Math.floor(before / 10) !== Math.floor(state.damage / 10)) save();
    // DMG-3: the pull is felt, not seen, so say when it starts (a breakdown has its own message).
    if (startsPulling(before, state.damage) && state.damage < BROKEN)
      d.dialogs.toast(LATI.pulling, 'bad', 4200);
  };

  /** Oga Lati's card: his diagnosis, the price, and what the player's money can buy (DMG-4). */
  const openRepair = () => {
    // Shown once per visit: it opens again only after the keke has driven away.
    workshopBlocked = true;
    const dmg = state.damage;
    const broken = dmg >= BROKEN;
    const q = repairQuote(dmg, state.money);
    const band = dmg < 25 ? LATI.light : dmg < 60 ? LATI.medium : LATI.heavy;
    const apply = (line: string) => {
      state.money -= q.cost;
      state.damage = q.after;
      save();
      if (q.cost > 0) d.sound.coin();
      d.dialogs.toast(line, 'good', 3600, CAST.lati);
    };
    const buttons: DialogButton[] = [];
    let text = pick(band, d.rand);
    if (q.full)
      buttons.push({ label: `Repair ${naira(q.cost)}`, onClick: () => apply(pick(LATI.done, d.rand)) });
    else if (q.cost > 0)
      buttons.push({ label: `Fix ${naira(q.cost)} worth`, onClick: () => apply(LATI.partial) });
    else if (broken) buttons.push({ label: 'Patch it up', onClick: () => apply(LATI.patch) });
    else text = LATI.broke;
    if (!broken) buttons.push({ label: 'Not now', kind: 'outline' });
    d.dialogs.show({
      who: CAST.lati,
      mood: band === LATI.heavy ? 'sad' : band === LATI.medium ? 'annoyed' : 'calm',
      text,
      rows: [
        { label: 'Damage', value: `${Math.round(dmg)}%` },
        { label: 'Full repair', value: naira(repairCost(dmg)) },
        { label: 'You have', value: naira(state.money) },
      ],
      buttons,
    });
  };

  /** DMG-3: the keke has died. Any passenger leaves, and Oga Lati's boys tow it to his workshop. */
  const breakDown = (player: { x: number; y: number; h: number; v: number }) => {
    player.v = 0;
    if (run) {
      endRun();
      d.dialogs.toast(CHALLENGE_LINES.broken, 'bad', 3600);
    }
    if (trip) {
      const t = trip;
      trip = null;
      signs = null;
      route = null;
      d.markers.setRider(null);
      d.markers.setDestination(null);
      d.markers.setArrowTarget(null);
      respect(-2);
      d.dialogs.toast(pick(BREAKDOWN.pax, d.rand), 'bad', 3600, who(t.pax));
    }
    const fee = Math.min(TOW_FEE, state.money);
    save();
    d.dialogs.show({
      who: CAST.lati,
      text: LATI.tow,
      rows: [{ label: 'Tow fee', value: naira(fee) }],
      buttons: [
        {
          label: d.workshops.length ? "Tow it to Oga Lati's" : 'Call Oga Lati',
          onClick: () => {
            state.money -= fee;
            const w = nearestWorkshop(d.workshops, player.x, player.y);
            if (w) Object.assign(player, { x: w.stopX, y: w.stopY, h: w.heading, v: 0 });
            openRepair();
          },
        },
      ],
    });
  };

  // ---- Timed challenges (TIME-1) ----
  const challengeWho = (p: ChallengePlace): Who =>
    p.id === PARCEL
      ? STAGE1_LINES.risi.who
      : {
          name: 'Timed challenge',
          role: `${p.from} to ${p.to}`,
          colour: '#8A6508',
          symbol: '⏱',
        };
  const medalRows = (p: ChallengePlace) => {
    const m = medalTimes(p.d);
    const best = state.best[p.id];
    return [
      { label: 'Gold', value: clock(m.gold) },
      { label: 'Silver', value: clock(m.silver) },
      { label: 'Bronze (time limit)', value: clock(m.bronze) },
      { label: 'Your best', value: best === undefined ? 'No run yet' : clock(best, true) },
    ];
  };
  function endRun() {
    run = null;
    route = null;
    d.markers.setDestination(null);
    d.markers.setArrowTarget(null);
  }
  const beginRun = (p: ChallengePlace, player: Player) => {
    Object.assign(player, { x: p.start.stopX, y: p.start.stopY, h: p.start.heading, v: 0 });
    boardShown.add(p.id);
    run = { ...startRun(p.id, medalTimes(p.d)), place: p };
    route = null;
    routeTimer = 0;
    d.markers.setDestination(p.finish);
    d.dialogs.toast(String(Math.ceil(run.countdown)), '', 900);
  };
  const openChallenge = (p: ChallengePlace, player: Player) => {
    boardShown.add(p.id);
    player.v = 0;
    d.dialogs.show({
      who: challengeWho(p),
      text:
        p.id === PARCEL
          ? STAGE1_LINES.risi.offer
          : `Drive to ${p.to} as fast as you can and stop in the green ring. Get there inside the bronze time to finish.`,
      rows: [
        { label: 'Distance by road', value: `${Math.round(p.d)} m` },
        ...medalRows(p),
        ...(p.id === PARCEL && state.best[PARCEL] === undefined
          ? [{ label: 'She pays', value: naira(PARCEL_PAY) }]
          : []),
      ],
      buttons: [
        { label: p.id === PARCEL ? 'Take the parcel' : 'Start', onClick: () => beginRun(p, player) },
        { label: 'Not now', kind: 'outline' },
      ],
    });
  };
  const afterRun = (p: ChallengePlace, player: Player) => [
    { label: 'Keep driving', onClick: checkStage },
    { label: 'Try again', kind: 'outline' as const, onClick: () => beginRun(p, player) },
  ];
  const finishRun = (player: Player) => {
    const r = run!;
    const p = r.place;
    player.v = 0;
    endRun();
    const t = finishTime(r.t);
    const medal: Medal | null = medalFor(t, r.medals);
    const prev = state.best[p.id];
    const record = prev === undefined || t < prev;
    // Stage 1's parcel is paid for once.
    const pay = p.id === PARCEL && prev === undefined ? PARCEL_PAY : 0;
    if (record) {
      state.best[p.id] = t;
      state.money += pay;
      save();
    }
    d.sound.coin();
    d.dialogs.show({
      who: challengeWho(p),
      mood: 'happy',
      text:
        p.id === PARCEL
          ? STAGE1_LINES.risi.delivered
          : medal
            ? CHALLENGE_LINES[medal]
            : CHALLENGE_LINES.timeup,
      ...(record && prev !== undefined
        ? { note: `New best time. Your old best was ${clock(prev, true)}.` }
        : {}),
      rows: [
        { label: 'Your time', value: clock(t, true), total: true },
        { label: 'Medal', value: medal ? medal[0]!.toUpperCase() + medal.slice(1) : 'None' },
        ...(pay ? [{ label: 'Iya Risi paid you', value: naira(pay) }] : []),
        ...medalRows(p),
      ],
      buttons: afterRun(p, player),
    });
  };
  const timeUp = (player: Player) => {
    const p = run!.place;
    endRun();
    d.dialogs.show({
      who: challengeWho(p),
      mood: 'sad',
      text: p.id === PARCEL ? STAGE1_LINES.risi.late : CHALLENGE_LINES.timeup,
      rows: medalRows(p),
      buttons: afterRun(p, player),
    });
  };
  /** Runs the challenge clock and guidance. Returns true while a challenge is being driven. */
  const stepChallenge = (dt: number, player: Player): boolean => {
    if (!run) return false;
    const before = Math.ceil(run.countdown);
    const e = stepRun(run, dt);
    if (run.countdown > 0 && Math.ceil(run.countdown) !== before)
      d.dialogs.toast(String(Math.ceil(run.countdown)), '', 900);
    if (e === 'go') d.dialogs.toast(CHALLENGE_LINES.go, 'good', 1200);
    if (e === 'timeup') {
      timeUp(player);
      return true;
    }
    routeTimer -= dt;
    if (routeTimer <= 0 || !route) {
      route = routeFrom(run.place.tree, d.roads, d.zone.nodes, player.x, player.y, d.level?.());
      routeTimer = 0.25;
    }
    d.markers.setArrowTarget(pointAlong(route, 18));
    if (run.countdown === 0 && atSpot(run.place.finish, player.x, player.y, Math.abs(player.v)))
      finishRun(player);
    return true;
  };
  /** Opens a board's card when the keke stops at it with no passenger aboard. True when a card opened. */
  const checkBoards = (player: Player): boolean => {
    for (const p of openChallenges()) {
      const s = p.start;
      if (boardShown.has(p.id) && Math.hypot(player.x - s.stopX, player.y - s.stopY) > 11)
        boardShown.delete(p.id);
      if (boardShown.has(p.id) || !atSpot(s, player.x, player.y, Math.abs(player.v))) continue;
      if (trip) {
        boardShown.add(p.id);
        d.dialogs.toast(CHALLENGE_LINES.busy, '', 3000);
        return false;
      }
      openChallenge(p, player);
      return true;
    }
    return false;
  };

  /** The stage's own lines on Today's page. */
  const stageLines = (): Pick<TrackerState, 'signs' | 'goal' | 'pages'> => {
    const stage = STAGES[state.stage]!;
    const made = state.stage === 0 ? state.money : earned(state);
    const met = made >= stage.goal || state.stars > 0;
    const goal = {
      text: met
        ? `${stage.goalMet} (${naira(stage.goal)})`
        : `${stage.goalLine}: ${naira(made)} of ${naira(stage.goal)}`,
      done: met,
    };
    if (state.stage === 0) {
      const { found, total } = pagesSoFar(state, d.notebook);
      const pages = { text: `Baba's notebook: ${found} of ${total} places`, done: found >= total };
      return { signs: null, goal, pages };
    }
    const page = d.notebook.some((p, i) => p.stage === state.stage && state.pages[i]);
    const delivered = state.best[PARCEL] !== undefined;
    return {
      // One line for the two jobs: the signs first, then the parcel.
      signs:
        state.signRides < SIGN_RIDES
          ? { text: `Road signs: ${state.signRides} of ${SIGN_RIDES}`, done: false }
          : { text: delivered ? 'Parcel delivered' : "Deliver Iya Risi's parcel", done: delivered },
      goal,
      pages: { text: page ? "Baba's page found" : "Find Baba's page", done: page },
    };
  };

  const loop: RideLoop = {
    get state() {
      return state;
    },
    get trip() {
      return trip;
    },
    get offers() {
      return offers;
    },
    get photoTarget() {
      return photoTarget;
    },
    get wear() {
      return handling(state.damage);
    },
    get held() {
      return state.damage >= BROKEN || (run !== null && run.countdown > 0);
    },
    get run() {
      return run && { id: run.id, t: run.t, countdown: run.countdown };
    },
    get route() {
      return route;
    },
    get guided() {
      return !signs || guided(signs);
    },
    get challenges() {
      return openChallenges();
    },
    get travel() {
      if (!d.hub || trip || run) return null;
      if (state.stage >= SIGN_STAGE) return 'place';
      return state.stageDone ? 'stage' : null;
    },
    openTravel() {
      if (loop.travel) travelCard(true);
    },
    begin(fresh) {
      if (fresh) {
        state = newGame(pages);
        save();
      }
      syncStage();
      if (!state.introDone) {
        const scene = d.opening();
        d.dialogs.chain(
          INTRO,
          () => {
            scene.end();
            state.introDone = true;
            save();
            d.dialogs.toast(
              'Passengers wait at the roadside under a ₦ sign. Stop beside them to pick them up.',
              '',
              4200,
            );
          },
          scene.said,
        );
      } else if (loop.travel) travelCard(false);
      else
        d.dialogs.toast(
          handling(state.damage).pull > 0
            ? `Welcome back. ${LATI.pulling}`
            : 'Welcome back. Mama is still waiting for that medicine money.',
        );
    },
    update(dt, player, onRoad) {
      if (state.damage >= BROKEN) {
        if (!d.dialogs.open) breakDown(player);
        return;
      }
      const speed = Math.abs(player.v);
      const w = nearestWorkshop(d.workshops, player.x, player.y);
      if (w) {
        if (workshopBlocked && Math.hypot(player.x - w.stopX, player.y - w.stopY) > 11)
          workshopBlocked = false;
        if (!trip && !run && !workshopBlocked && state.damage >= 1 && atSpot(w, player.x, player.y, speed)) {
          player.v = 0;
          openRepair();
          return;
        }
      }
      if (stepChallenge(dt, player) || checkBoards(player)) {
        // A challenge is on, or its card just opened: no pickups until it is over.
      } else if (trip) {
        if (stepTrip(trip, dt, onRoad, speed, d.rand))
          d.dialogs.toast(pick(LINES.chatter, d.rand), '', 3600, who(trip.pax));
        if (signs) {
          const e = stepSignRide(signs, player.x, player.y);
          if (e)
            d.dialogs.toast(
              STAGE1_LINES[e],
              e === 'found' ? 'good' : e === 'hint' ? 'bad' : '',
              4200,
              who(trip.pax),
            );
          if (e && guided(signs)) d.markers.setDestination(d.spots[trip.toSpot]!);
        }
        if (loop.guided) {
          routeTimer -= dt;
          if (routeTimer <= 0 || !route) {
            route = routeFrom(trip.tree, d.roads, d.zone.nodes, player.x, player.y, d.level?.());
            routeTimer = 0.25;
          }
          d.markers.setArrowTarget(pointAlong(route, 18));
        }
        if (atSpot(d.spots[trip.toSpot]!, player.x, player.y, speed)) {
          player.v = 0;
          endTrip();
        }
      } else {
        // CORE-4: keep passengers waiting, one of them close by. A new one appears straight after a drop-off.
        if (refillOffers(offers, d.spots, player, state, learning(player) ? elsewhere : [], d.rand).length)
          syncWaiting();
        // R5: the maps show the way to the nearest waiting passenger by road (no arrow on the road for this).
        routeTimer -= dt;
        if (routeTimer <= 0) {
          route = null;
          for (const o of offers) {
            const r = routeFrom(stopTree(o.spot), d.roads, d.zone.nodes, player.x, player.y, d.level?.());
            if (Number.isFinite(r.len) && (!route || r.len < route.len)) route = r;
          }
          routeTimer = 0.25;
        }
        for (const o of offers) {
          const s = d.spots[o.spot]!;
          const dist = Math.hypot(player.x - s.stopX, player.y - s.stopY);
          if (o.blocked && dist > 11) o.blocked = false;
          if (!o.blocked && atSpot(s, player.x, player.y, speed)) {
            player.v = 0;
            openPickup(o);
            break;
          }
        }
      }
      photoTarget = null;
      d.notebook.forEach((p, i) => {
        if (p.stage > state.stage || state.pages[i]) return;
        if (photoTarget === null && Math.hypot(player.x - p.x, player.y - p.y) < PHOTO_M) photoTarget = i;
      });
    },
    bump(impact) {
      damage(impactDamage(impact));
      if (trip && bumpComfort(trip, impact))
        d.dialogs.toast(pick(LINES.bump, d.rand), 'bad', 2200, who(trip.pax));
    },
    kerb(speed) {
      damage(kerbDamage(speed));
    },
    pothole(hit) {
      damage(hit.wear);
      if (trip && bumpComfort(trip, hit.jolt))
        d.dialogs.toast(pick(hit.bump ? LINES.speedBump : LINES.pothole, d.rand), 'bad', 2200, who(trip.pax));
    },
    honk(player) {
      d.sound.horn();
      loop.wardenEvents(honkAtWardens(d.wardens, player));
    },
    wardenEvents(events) {
      for (const e of events) {
        const w = e.warden;
        if (e.kind === 'fine') {
          const fine = Math.min(FINE, state.money);
          state.money -= fine;
          respect(FINE_RESPECT);
          d.sound.whistle(0.08);
          d.dialogs.toast(
            `${w.lines.fine} Fine ${naira(fine)} · Respect ${FINE_RESPECT}`,
            'bad',
            3600,
            wardenWho(w.name),
          );
        } else if (e.kind === 'praise') {
          respect(PRAISE_RESPECT);
          d.dialogs.toast(`${w.lines.nod} Respect +${PRAISE_RESPECT}`, 'good', 3000, wardenWho(w.name));
        } else {
          respect(HONK_RESPECT);
          d.dialogs.toast(`${w.lines.honk} Respect ${HONK_RESPECT}`, 'bad', 2600, wardenWho(w.name));
        }
      }
      if (events.length) save();
    },
    takePhoto() {
      if (photoTarget === null || d.dialogs.open) return;
      const i = photoTarget;
      const place = d.notebook[i]!;
      state.pages[i] = true;
      save();
      syncNotebook();
      d.flash();
      const same = state.pages.filter((_, k) => d.notebook[k]!.stage === place.stage);
      const last = place.stage === SIGN_STAGE;
      // Stage 1's page brings over the person Baba helped there; the Prologue's third brings a memory back.
      const scene = last
        ? () => d.dialogs.chain(STAGE1_LINES.sidi, checkStage)
        : same.every(Boolean)
          ? () => d.dialogs.chain(PAGES_FOUND)
          : null;
      d.dialogs.show({
        who: CAST.baba,
        text: place.note,
        note: `Notebook page restored: ${place.name}${last ? '' : ` · ${same.filter(Boolean).length} of ${same.length}`}`,
        buttons: [scene ? { label: 'Next', onClick: scene } : { label: 'Keep driving' }],
      });
    },
    restart() {
      const restarted = () => d.dialogs.toast(STAGES[state.stage]!.restarted);
      if (state.stage === 0) {
        state = { ...newGame(pages), introDone: true };
        goTo(d.home, restarted);
      } else {
        const best = { ...state.best };
        delete best[PARCEL];
        state = {
          ...state,
          money: state.stageFrom,
          damage: 0,
          best,
          pages: state.pages.map((p, i) => p && d.notebook[i]!.stage !== state.stage),
          signRides: 0,
          stars: 0,
        };
        goTo(d.hub!, restarted);
      }
    },
    load(next) {
      replace(next);
      d.dialogs.toast('Save code loaded. Welcome back.', 'good');
    },
    tracker(player) {
      let ride: TrackerState['ride'];
      if (run) {
        ride = {
          kind: 'challenge',
          title: run.id === PARCEL ? 'Parcel' : 'Challenge',
          dest: run.place.to,
          metres: route?.len ?? run.place.d,
          secondsLeft: run.medals.bronze - run.t,
          countdown: run.countdown,
        };
      } else if (trip) {
        ride = {
          kind: 'ride',
          pax: trip.pax.name,
          dest: d.spots[trip.toSpot]!.name,
          // Found by the signs: Today's page doesn't say how far it is.
          metres: loop.guided ? (route?.len ?? 0) : null,
          secondsLeft: trip.limit - trip.t,
          comfort: trip.comfort,
        };
      } else {
        let nearest: number | null = null;
        for (const o of offers) {
          const s = d.spots[o.spot]!;
          const dist = Math.hypot(player.x - s.stopX, player.y - s.stopY);
          if (nearest === null || dist < nearest) nearest = dist;
        }
        ride = { kind: 'find', nearestM: nearest };
      }
      return {
        ride,
        ...stageLines(),
        respect: state.respect,
      };
    },
  };
  return loop;
}

/** The point `dist` metres along a route (for the guidance arrow). */
function pointAlong(route: Route, dist: number): { x: number; y: number } {
  const pts = route.pts;
  let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1]!;
    const [bx, by] = pts[i]!;
    const seg = Math.hypot(bx - ax, by - ay);
    if (acc + seg >= dist) {
      const k = (dist - acc) / seg;
      return { x: ax + (bx - ax) * k, y: ay + (by - ay) * k };
    }
    acc += seg;
  }
  const last = pts[pts.length - 1]!;
  return { x: last[0], y: last[1] };
}
