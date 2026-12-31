/** How the people who speak look in their portraits (M5): what `src/ui/portrait.ts` draws them from. */

export type Mood = 'calm' | 'happy' | 'annoyed' | 'sad';

export interface Look {
  skin: string;
  /** Hair and beard; brows too, unless `brow` says otherwise. */
  hair: string;
  brow?: string;
  /** Hair that shows. Left out, it is all under what they wear on their head. */
  style?: 'short' | 'sides' | 'braids' | 'puff' | 'bun';
  beard?: 'full' | 'short' | 'goatee';
  moustache?: boolean;
  /** Head wear and its colours: the cloth, then its band or trim. */
  head?: {
    kind: 'fila' | 'kufi' | 'cap' | 'beret' | 'gele' | 'scarf' | 'hijab';
    cloth: string;
    trim: string;
  };
  top: { kind: 'round' | 'shirt' | 'overalls' | 'uniform' | 'vneck'; cloth: string; trim: string };
  /** Lines round the eyes and mouth, 0 to 1. */
  age?: number;
  /** Wider or narrower across the cheeks, and at the jaw. */
  wide?: number;
  jaw?: number;
  nose?: number;
  lashes?: boolean;
  lips?: string;
  earrings?: string;
  glasses?: string;
  tie?: string;
  /** A streak of engine grease. */
  grease?: boolean;
}

const BLACK = '#1E1512';
const GREY = '#8D8780';
const WHITE = '#E9E4DA';

export const LOOKS = {
  // ---- Family and friends ----
  baba: {
    skin: '#7A4A2C',
    hair: WHITE,
    style: 'sides',
    beard: 'full',
    moustache: true,
    head: { kind: 'fila', cloth: '#6B4A2B', trim: '#E0B84A' },
    top: { kind: 'round', cloth: '#6B4A2B', trim: '#E0B84A' },
    age: 1,
  },
  mama: {
    skin: '#8A5534',
    hair: BLACK,
    head: { kind: 'gele', cloth: '#9B2F4F', trim: '#F2C230' },
    top: { kind: 'round', cloth: '#9B2F4F', trim: '#F2C230' },
    age: 0.55,
    wide: 2.5,
    jaw: 7,
    lashes: true,
    lips: '#8E3B36',
    earrings: '#F2C230',
  },
  lati: {
    skin: '#5F3721',
    hair: GREY,
    style: 'sides',
    beard: 'short',
    moustache: true,
    head: { kind: 'cap', cloth: '#2F4F6B', trim: '#22394E' },
    top: { kind: 'overalls', cloth: '#2F4F6B', trim: '#C9B79A' },
    age: 0.8,
    wide: 3,
    jaw: 6,
    nose: 1.15,
    grease: true,
  },
  risi: {
    skin: '#93603B',
    hair: BLACK,
    head: { kind: 'scarf', cloth: '#C98A1B', trim: '#7A3E12' },
    top: { kind: 'round', cloth: '#C98A1B', trim: '#7A3E12' },
    age: 0.3,
    wide: 1,
    jaw: 3,
    lashes: true,
    lips: '#94423A',
    earrings: '#E9E4DA',
  },
  sidi: {
    skin: '#6E4227',
    hair: BLACK,
    head: { kind: 'hijab', cloth: '#2A7F7A', trim: '#BFE0D6' },
    top: { kind: 'round', cloth: '#2A7F7A', trim: '#BFE0D6' },
    age: 0.75,
    wide: 1,
    jaw: 5,
    lashes: true,
    lips: '#7E362F',
  },
  // ---- Passengers: the clothes they wear at the roadside ----
  kudirat: {
    skin: '#87522F',
    hair: BLACK,
    head: { kind: 'hijab', cloth: '#B0306A', trim: '#F2D98A' },
    top: { kind: 'round', cloth: '#B0306A', trim: '#F2D98A' },
    age: 0.45,
    wide: 2,
    jaw: 7,
    lashes: true,
    lips: '#A23A4C',
    glasses: '#C9971A',
  },
  sani: {
    skin: '#6B4128',
    hair: BLACK,
    beard: 'short',
    moustache: true,
    head: { kind: 'kufi', cloth: '#F0ECE0', trim: '#2F5D8A' },
    top: { kind: 'round', cloth: '#2F5D8A', trim: '#F0ECE0' },
    age: 0.2,
    wide: -1.5,
    nose: 0.9,
  },
  tolani: {
    skin: '#9A6540',
    hair: BLACK,
    style: 'braids',
    top: { kind: 'round', cloth: '#3F8A5A', trim: '#F2C230' },
    wide: -0.5,
    lashes: true,
    lips: '#A34A46',
    earrings: '#F2C230',
    nose: 0.92,
  },
  chidi: {
    skin: '#7D4B2E',
    hair: BLACK,
    style: 'short',
    head: { kind: 'cap', cloth: '#2F6B3F', trim: '#1F4A2B' },
    top: { kind: 'shirt', cloth: '#B9A46E', trim: '#9C8852' },
    jaw: 1,
  },
  joke: {
    skin: '#5F3822',
    hair: BLACK,
    style: 'bun',
    top: { kind: 'vneck', cloth: '#E9EEF2', trim: '#7FA9C4' },
    wide: 0.5,
    lashes: true,
    lips: '#8A3B38',
    earrings: '#E9EEF2',
  },
  olaitan: {
    skin: '#744629',
    hair: '#3A332E',
    style: 'sides',
    moustache: true,
    top: { kind: 'shirt', cloth: '#6B6F78', trim: '#4C5058' },
    age: 0.5,
    wide: 1.5,
    jaw: 5,
    glasses: '#2B2B33',
    tie: '#8E2F2F',
  },
  ndagi: {
    skin: '#8B5836',
    hair: BLACK,
    style: 'short',
    beard: 'goatee',
    top: { kind: 'overalls', cloth: '#D07B2A', trim: '#3B4048' },
    jaw: 2,
    nose: 1.08,
  },
  halimat: {
    skin: '#7B4A2E',
    hair: '#2A1714',
    style: 'puff',
    head: { kind: 'scarf', cloth: '#7B3FA0', trim: '#F2C230' },
    top: { kind: 'round', cloth: '#7B3FA0', trim: '#F2C230' },
    wide: 0.5,
    jaw: 2,
    lashes: true,
    lips: '#B0355C',
    earrings: '#F2C230',
  },
  kareem: {
    skin: '#68402A',
    hair: WHITE,
    style: 'sides',
    beard: 'short',
    moustache: true,
    head: { kind: 'kufi', cloth: '#7A2A2A', trim: '#E0B84A' },
    top: { kind: 'round', cloth: '#F2EFE6', trim: '#7A2A2A' },
    age: 1,
    wide: -2,
    glasses: '#6B4A2B',
  },
  bisi: {
    skin: '#A06A44',
    hair: GREY,
    brow: '#4A3A32',
    head: { kind: 'gele', cloth: '#2A7F7A', trim: '#F0D9A0' },
    top: { kind: 'round', cloth: '#2A7F7A', trim: '#F0D9A0' },
    age: 0.75,
    wide: 1,
    jaw: 4,
    lashes: true,
    lips: '#9A4238',
    earrings: '#F0D9A0',
  },
  // ---- Traffic wardens ----
  biodun: {
    skin: '#6A3F26',
    hair: BLACK,
    style: 'short',
    moustache: true,
    head: { kind: 'beret', cloth: '#151515', trim: '#3A3A3A' },
    top: { kind: 'uniform', cloth: '#F4F4F0', trim: '#1F2A44' },
    age: 0.4,
    wide: 3,
    jaw: 8,
    nose: 1.12,
  },
  kemi: {
    skin: '#8C5937',
    hair: BLACK,
    style: 'short',
    head: { kind: 'beret', cloth: '#151515', trim: '#3A3A3A' },
    top: { kind: 'uniform', cloth: '#F4F4F0', trim: '#1F2A44' },
    lashes: true,
    lips: '#8E3B36',
    earrings: '#E9EEF2',
    nose: 0.92,
  },
  musa: {
    skin: '#54301E',
    hair: BLACK,
    style: 'short',
    beard: 'short',
    head: { kind: 'beret', cloth: '#151515', trim: '#3A3A3A' },
    top: { kind: 'uniform', cloth: '#F4F4F0', trim: '#1F2A44' },
    age: 0.15,
    wide: -2,
    nose: 0.95,
  },
} satisfies Record<string, Look>;

export type LookId = keyof typeof LOOKS;
