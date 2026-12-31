/**
 * The story's stages: what each asks for, what it pays and what is said. The Prologue is stage 0. Stage 1 (GERI-1
 * step 3, "Learn the city") is at Geri-Alimi: three rides found by the road signs, a parcel, Bola's school fees and
 * a page of Baba's notebook.
 */
import type { GameState } from '../sim/rides';
import type { Zone } from '../world/zone';
import { CAST, STAGE_DONE, type Line, type Who } from './content';
import { LOOKS } from './looks';

export interface Stage {
  name: string;
  area: string;
  /** Mama's money goal for the stage, in naira. */
  goal: number;
  /** The goal on Today's page, before and after it is met. */
  goalLine: string;
  goalMet: string;
  /** Shown on the title card once the stage has begun. */
  about: string;
  /** Said when every goal is met, and what is added to it if the stage's own page of the notebook was found. */
  done: Line[];
  doneWithPage?: Line[];
  /** On the card that ends the stage. */
  complete: string;
  restarted: string;
}

export const STAGES: readonly Stage[] = [
  {
    name: 'Prologue',
    area: 'Post Office and Unity Road',
    goal: 5000,
    goalLine: "Mama's medicine",
    goalMet: "Mama's medicine paid",
    about:
      "Drive Baba's old keke around the real streets of Ilorin. Pick up passengers, respect the traffic wardens, find the places in Baba's notebook, and earn ₦5,000 for Mama's pharmacy bill.",
    done: STAGE_DONE,
    complete:
      "Mama's medicine is paid for. Stage 1 is at Geri-Alimi. You can also keep driving here and find the rest of Baba's places first.",
    restarted: 'Prologue restarted. Look for passengers with the ₦ sign.',
  },
  {
    name: 'Stage 1',
    area: 'Geri-Alimi',
    goal: 6000,
    goalLine: "Bola's fees",
    goalMet: "Bola's fees paid",
    about:
      "Learn the city at Geri-Alimi. Find your way by the road signs, deliver Iya Risi's parcel, find a page of Baba's notebook, and earn ₦6,000 for your cousin Bola's school fees.",
    done: [
      {
        who: CAST.mama,
        mood: 'happy',
        text: 'Paid, with a receipt. Even the bursar nearly smiled.',
        reply: 'Nearly?',
      },
      {
        who: CAST.baba,
        mood: 'happy',
        text: 'You read the road and it answered you. Now you are learning Ilorin.',
        reply: 'Thank you, Baba',
      },
    ],
    // Alhaja Sidi has spoken of the friend by then.
    doneWithPage: [
      {
        who: CAST.baba,
        mood: 'sad',
        text: 'Two wraps, every morning. So Sidi remembers.',
        reply: 'Who was he, Baba?',
      },
      {
        who: CAST.baba,
        text: 'A long road, my child. Not tonight. Come and eat.',
        reply: 'Okay, Baba',
      },
    ],
    complete: "Bola's fees are paid and you can find your way by the signs. You can keep driving anywhere.",
    restarted: 'Stage 1 restarted. Pick up the passenger ahead and read the signs.',
  },
];

/** The stage at Geri-Alimi. */
export const SIGN_STAGE = 1;
/** Rides found by the signs alone that Stage 1 asks for. */
export const SIGN_RIDES = 3;
/** Where they go, in order. A passenger waiting on one of these roads already goes to the last one instead. */
export const SIGN_ROADS = [
  'Asa Dam Road',
  'Airport Road',
  'Abdul Aziz Attah Road',
  'Olohunsogo Road',
] as const;
/** The timed challenge that is Stage 1's parcel, and what Iya Risi pays the first time. */
export const PARCEL = 'ga-parcel';
export const PARCEL_PAY = 1000;
/** Respect a stage's third star asks for. */
export const STAR_RESPECT = 50;

const RISI: Who = {
  name: 'Iya Risi',
  role: 'Provisions shop, Olohunsogo Road',
  colour: '#8A6508',
  look: LOOKS.risi,
};
const SIDI: Who = {
  name: 'Alhaja Sidi',
  role: 'Akara seller, Geri-Alimi',
  colour: '#2A7F7A',
  look: LOOKS.sidi,
};

export const STAGE1_LINES = {
  opening: [
    {
      who: CAST.mama,
      mood: 'annoyed',
      text: "Your cousin Bola's school fees are due. ₦6,000. The bursar has no sense of humour.",
      reply: '₦6,000. Okay',
    },
    {
      who: CAST.baba,
      text: 'Today you go to Geri-Alimi. I will not tell you the way.',
      reply: 'Not even small?',
    },
    {
      who: CAST.baba,
      mood: 'happy',
      text: 'The road has a mouth. Read what it is saying.',
      reply: 'I will read it',
    },
  ] satisfies Line[],
  /** Once the keke stands at Geri-Alimi. */
  start: 'Pick up the passenger ahead. These rides have no green line: read the road signs.',
  /** `{d}` is the road the passenger is going to. */
  pickup: [
    '{d}, please. Look at the signs, my dear. They are there for a reason.',
    'I am going to {d}. The big green board will tell you which way.',
    '{d}. No, I will not point. My hand is full. Read the sign.',
  ],
  found: 'Ehen! This is the road. You can read.',
  hint: 'Ah-ah. The sign said the other way.',
  line: 'No wahala. Follow the green line this time.',
  counted: 'You found it by the signs',
  notCounted: "This ride needed the green line, so it doesn't count. Read the signs on the next one.",
  risi: {
    who: RISI,
    offer: 'This parcel must reach Asa Dam Road before my sister closes. She does not wait for anybody.',
    delivered: 'She has it, and she was still open! You are a serious person.',
    late: 'My sister has closed her shop. Nothing is spoiled. Come, let us try again.',
  },
  /** The page, and the person Baba helped, who comes over when the picture is taken. */
  page: 'Before this bridge, four roads used to quarrel here. One rainy evening I stood in the middle and settled the matter myself.',
  sidi: [
    {
      who: SIDI,
      mood: 'happy',
      text: 'Every dawn your Baba carried my pots here and refused my money.',
      reply: 'That is Baba',
    },
    {
      who: SIDI,
      text: 'He always bought two wraps. One for him, one for his friend. I never saw the friend.',
      reply: 'What friend?',
    },
  ] satisfies Line[],
};

/** A place in Baba's notebook, and the stage it belongs to: it can't be found before that stage begins. */
export interface NotebookPlace {
  name: string;
  x: number;
  y: number;
  note: string;
  stage: number;
}

/** The notebook, in the order saves keep the pages: new places only ever go on the end. */
export function notebookPlaces(zone: Pick<Zone, 'notebook' | 'hubs'>): NotebookPlace[] {
  return [
    ...zone.notebook.map((p) => ({ ...p, stage: 0 })),
    ...zone.hubs
      .slice(0, 1)
      .map((h) => ({ name: h.name, x: h.x, y: h.y, note: STAGE1_LINES.page, stage: SIGN_STAGE })),
  ];
}

/** How many pages were found, of those belonging to the stages reached so far. */
export function pagesSoFar(
  state: Pick<GameState, 'pages' | 'stage'>,
  places: readonly Pick<NotebookPlace, 'stage'>[],
): { found: number; total: number } {
  const open = state.pages.filter((_, i) => places[i]!.stage <= state.stage);
  return { found: open.filter(Boolean).length, total: open.length };
}

/** What the stage has earned towards its goal. Repairs and fines come off it. */
export const earned = (s: Pick<GameState, 'money' | 'stageFrom'>): number =>
  Math.max(0, s.money - s.stageFrom);

/** Has the player done everything Stage 1 asks for? */
export const stage1Done = (s: GameState): boolean =>
  s.signRides >= SIGN_RIDES && s.best[PARCEL] !== undefined && earned(s) >= STAGES[SIGN_STAGE]!.goal;

/** Stage 1's stars once it is done: one for finishing, one for its page and one for Respect. */
export const stage1Stars = (s: GameState, places: readonly Pick<NotebookPlace, 'stage'>[]): number =>
  1 +
  (places.some((p, i) => p.stage === SIGN_STAGE && s.pages[i]) ? 1 : 0) +
  (s.respect >= STAR_RESPECT ? 1 : 0);
