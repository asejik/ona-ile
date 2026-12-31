/** Prologue content, ported from prototype v0.1. */

import { LOOKS, type Look, type LookId, type Mood } from './looks';

/** Who a card is from: a person with a portrait, or a notice (a finished stage, a challenge) with a symbol. */
export type Who = {
  name: string;
  role: string;
  /** Behind the portrait or symbol. */
  colour: string;
} & ({ look: Look } | { symbol: string });

/** Something said on a card. The speaker is calm unless `mood` says otherwise. */
export interface Line {
  who: Who;
  text: string;
  mood?: Mood;
  /** The part of `text` that is in Yoruba, word for word, and what it means: the subtitle under the line. */
  yoruba?: { says: string; means: string };
  /** What Ayo answers, on the button. Ayo may be a man or a woman, so no answer or line says which. */
  reply?: string;
}

export const CAST = {
  baba: {
    name: 'Baba Ọ̀nà',
    role: 'Your grandfather · "Father of the Road"',
    colour: '#C98A3C',
    look: LOOKS.baba,
  },
  mama: { name: 'Mama', role: 'Your grandmother', colour: '#9B2F4F', look: LOOKS.mama },
  lati: {
    name: 'Oga Lati',
    role: "Mechanic · Baba's friend for 30 years",
    colour: '#2F4F6B',
    look: LOOKS.lati,
  },
} satisfies Record<string, Who>;

export interface Passenger {
  id: LookId;
  name: string;
  role: string;
  cloth: string;
  cap?: string;
  /** Mama Bisi rides once and has a story line about Baba. */
  special?: 'bisi';
}

export const PASSENGERS: Passenger[] = [
  { id: 'kudirat', name: 'Alhaja Kudirat', role: 'Trader', cloth: '#B0306A' },
  { id: 'sani', name: 'Mallam Sani', role: 'Tailor', cloth: '#2F5D8A', cap: '#F0ECE0' },
  { id: 'tolani', name: 'Tolani', role: 'Unilorin student', cloth: '#3F8A5A' },
  { id: 'chidi', name: 'Corper Chidi', role: 'NYSC corps member', cloth: '#B9A46E', cap: '#2F6B3F' },
  { id: 'joke', name: 'Nurse Joke', role: 'Nurse', cloth: '#E9EEF2' },
  { id: 'olaitan', name: 'Mr. Olaitan', role: 'Civil servant', cloth: '#6B6F78' },
  { id: 'ndagi', name: 'Ndagi', role: 'Electrician', cloth: '#D07B2A' },
  { id: 'sade', name: 'Sade', role: 'Hairdresser', cloth: '#7B3FA0' },
  { id: 'kareem', name: 'Baba Kareem', role: 'Retired teacher', cloth: '#F2EFE6', cap: '#7A2A2A' },
  { id: 'bisi', name: 'Mama Bisi', role: 'Knew Baba years ago', cloth: '#2A7F7A', special: 'bisi' },
];

const PASSENGER_COLOURS = [
  '#2F7FC1',
  '#B0306A',
  '#3F8A5A',
  '#B9A46E',
  '#6B6F78',
  '#D07B2A',
  '#7B3FA0',
  '#9B2F4F',
];
export function passengerWho(p: Passenger, i = 0): Who {
  return {
    name: p.name,
    role: p.role,
    colour: PASSENGER_COLOURS[i % PASSENGER_COLOURS.length]!,
    look: LOOKS[p.id],
  };
}

/** A traffic warden, by the name in `WARDEN_CAST`. */
const WARDEN_LOOKS: Record<string, Look> = {
  'Officer Biodun': LOOKS.biodun,
  'Officer Kemi': LOOKS.kemi,
  'Officer Musa': LOOKS.musa,
};
export const wardenWho = (name: string): Who => ({
  name,
  role: 'Traffic warden',
  colour: '#2F7FC1',
  look: WARDEN_LOOKS[name]!,
});

export const LINES = {
  pickup: [
    "Abeg, {d}. And don't drive like Lagos people o.",
    'Keke! {d}! Quick quick, my oga is waiting.',
    "Good afternoon. {d}, please. Are you Baba Ọ̀nà's grandchild? You have his nose.",
    'Take me to {d}. I have exactly this money. Not one naira more.',
    '{d}, please. And gently. I am carrying eggs.',
    'How far! {d}. You know the place abi? Follow the road, it will show you.',
  ],
  chatter: [
    'This sun ehn. Even the harmattan is sweating.',
    'My dear, there is a pothole. And another one. And their mother.',
    "In Lagos you would still be in traffic. Ilorin is sweet, I'm telling you.",
    'Is this keke older than you?',
    'Drop me at the next junction. No, not this one. The next one.',
    'My phone is on 3 percent. Please drive with purpose.',
  ],
  goodEnd: [
    'Correct driver! Take something small for yourself.',
    'Ehen! Smooth like amala. God bless you.',
    'You drive like your Baba. Greet him for me.',
  ],
  badEnd: [
    'My back! I will pray for you, but not today.',
    'Is it a keke or a washing machine?',
    'I would have reached faster if I trekked.',
  ],
  lateEnd: ['Ah, I am late! Next time I will trek.', 'My meeting has started without me. Thank you, sha.'],
  okEnd: ['Thank you. We have reached.'],
  haggleYes: ['Okay o. But drive well.', "Ehen. You are your Baba's child. Let's go."],
  haggleNo: [
    'Ah! Is it gold I am sitting on? Let me find another keke.',
    'For that money I will buy the keke itself. Bye bye.',
  ],
  pothole: [
    'Ah! Did you not see that gutter in the road?',
    'My spine has shifted. Drive round them, abeg.',
    'That pothole has been there since 2015. Everybody knows it except you.',
  ],
  speedBump: [
    'Ah-ah! You did not see that speed bump?',
    'Slow down for bumps, abeg. My head touched the roof.',
    'They put that bump there because of drivers like you.',
  ],
  bump: ['Ehn! Gently!', 'Do you want to kill me before my wedding?', 'Haba! This is not Lagos!'],
};

export const INTRO: Line[] = [
  {
    who: CAST.baba,
    mood: 'happy',
    text: 'Káàbọ̀, ọmọ mi! You finally came home.',
    yoruba: { says: 'Káàbọ̀, ọmọ mi!', means: 'Welcome, my child!' },
    reply: 'I am home, Baba',
  },
  {
    who: CAST.baba,
    text: 'The keke is outside. She is old, but she knows Ilorin better than you.',
    reply: 'She looks tired',
  },
  {
    who: CAST.mama,
    mood: 'sad',
    text: "Your Baba's medicine has finished, and the pharmacy will not give us credit again. We need ₦5,000.",
    reply: 'I will drive',
  },
  {
    who: CAST.mama,
    mood: 'annoyed',
    text: 'You want to drive keke in Ilorin with your Lagos brain? You will learn. Respect the wardens and greet people well.',
    reply: 'Yes, Mama',
  },
  {
    who: CAST.baba,
    text: 'Take my notebook too. When you pass the places inside it, take a picture for me.',
    reply: 'I will find them',
  },
  {
    who: CAST.baba,
    mood: 'sad',
    text: 'My memory is like an old radio now. It needs help to find the station.',
    reply: 'I will help, Baba',
  },
];

/** Mama rings after the very first ride. */
export const FIRST_RIDE: Line[] = [
  {
    who: { ...CAST.mama, role: 'Your grandmother · on the phone' },
    text: 'Your first passenger! Did you greet them well? Good. Now find another one.',
    reply: 'Yes, Mama',
  },
];

/** Mama Bisi, the person Baba helped in the Prologue, as she gets down. */
export const BISI: Line[] = [
  {
    who: passengerWho(
      PASSENGERS.find((p) => p.special === 'bisi')!,
      PASSENGERS.findIndex((p) => p.special === 'bisi'),
    ),
    mood: 'happy',
    text: 'Your Baba carried me to my wedding in 1989 and refused my money. Tell him Bisi greets him.',
    reply: 'I will tell him',
  },
];

/** When the last of the Prologue's three pages is found. */
export const PAGES_FOUND: Line[] = [
  {
    who: CAST.baba,
    mood: 'happy',
    text: 'The Post Office. The radio. The market. I can see them again, clear like morning.',
    reply: 'Tell me more',
  },
  {
    who: CAST.baba,
    mood: 'sad',
    text: 'There was one letter I did not deliver. It was my own.',
    reply: 'Who was it for?',
  },
  {
    who: CAST.baba,
    text: 'Jẹ́jẹ́ layé gbà. Drive, my child. The road will bring it back.',
    yoruba: { says: 'Jẹ́jẹ́ layé gbà.', means: 'Life asks for gentleness.' },
    reply: 'Okay, Baba',
  },
];

/** Oga Lati's diagnosis lines (DMG-4), by how bad the damage is. */
export const LATI = {
  light: [
    'Ehen, small scratch. I will touch it and it will be new. Your Baba never brought me small work like this.',
    'This one is nothing. Just a few knocks. Sit down, drink water, I will finish before you finish it.',
  ],
  medium: [
    'The steering is pulling like a goat on a rope. What did you hit? No, do not tell me. Let me work.',
    'Ah, this bumper has seen things. Give me small time and it will forget them.',
  ],
  heavy: [
    'My friend, this keke is crying. Even the horn is coughing. I will do my best for it.',
    'You see this bend here? Your Baba drove for thirty years and did not bend it like this. Ehn. I will fix it.',
  ],
  done: ['It is done. Drive it like it is your own mother.', 'Finished. Go and make money, and go gently.'],
  partial: 'I have done what the money can do. Bring the rest when you have it and I will finish the job.',
  patch:
    'Keep your money. I have tied it with wire and prayer. It will move, but come back and let me do it properly.',
  broke: 'No money? Go and carry two passengers, then come back. The keke is not going anywhere without you.',
  /** DMG-3: told when damage first makes the steering pull, and on return while it still does. */
  pulling: 'The steering is pulling right. Oga Lati can fix it: the spanner on the map.',
  tow: "I heard you broke down. Don't worry, my boys are coming with the rope. We will pull it to my workshop.",
};

export const BREAKDOWN = {
  /** What the passenger says when the keke dies under them. */
  pax: [
    'Ah! The keke has died? Let me find another one. No wahala.',
    'Hmm. I will trek from here. Fix your keke, my dear.',
  ],
};

/** Timed challenges (TIME-1). `from` and `to` are spot names in the zone, or stops in the city. Save codes keep the
 * times in this order: add new ones at the end, and never remove or move one. */
export const CHALLENGES: readonly { id: string; from: string; to: string; stage?: number }[] = [
  { id: 'po-sadiku', from: 'Post Office Terminus', to: 'Sadiku Hospital' },
  { id: 'unity-court', from: 'Unity Road Bus Park', to: 'High Court' },
  { id: 'obo-gpo', from: 'Obo Market', to: 'General Post Office' },
  // Stage 1's parcel, between two stops at Geri-Alimi.
  { id: 'ga-parcel', from: 'Olohunsogo Road', to: 'Asa Dam Road', stage: 1 },
];

export const CHALLENGE_LINES = {
  go: 'Go!',
  timeup: "Time up. The road will still be here tomorrow. Try again when you're ready.",
  gold: 'Gold! Even Baba never did it that fast. Do not tell him I said so.',
  silver: 'Silver. Fast and clean. A little more and the gold is yours.',
  bronze: 'Bronze. You made it inside the time. The road is learning you.',
  busy: 'Finish this ride first. The challenge will wait for you.',
  broken: 'The keke broke down, so the run is over.',
};

export const STAGE_DONE: Line[] = [
  {
    who: CAST.mama,
    mood: 'happy',
    text: '₦5,000! Ehen. Maybe the Lagos brain is learning. O ṣé, ọmọ mi.',
    yoruba: { says: 'O ṣé, ọmọ mi.', means: 'Thank you, my child.' },
    reply: 'Thank you, Mama',
  },
  {
    who: CAST.baba,
    mood: 'happy',
    text: 'Well done, my child. My old 504 is still sleeping under her cloth. One day I will wake her. Tomorrow, you learn the city.',
    reply: 'I am ready',
  },
];

export function pick<T>(list: readonly T[], rand: () => number = Math.random): T {
  return list[Math.floor(rand() * list.length)]!;
}

export function naira(n: number): string {
  return `₦${Math.round(n).toLocaleString('en-NG')}`;
}
