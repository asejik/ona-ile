import { describe, expect, it } from 'vitest';
import { WARDEN_CAST } from '../../src/sim/wardens';
import {
  CAST,
  INTRO,
  PASSENGERS,
  STAGE_DONE,
  passengerWho,
  wardenWho,
  type Who,
} from '../../src/story/content';
import { LOOKS, type Look, type Mood } from '../../src/story/looks';
import { STAGE1_LINES, STAGES } from '../../src/story/stages';
import { portraitSvg, shade } from '../../src/ui/portrait';

const MOODS: Mood[] = ['calm', 'happy', 'annoyed', 'sad'];
/** Everyone who says something in the Prologue and Stage 1. */
const SPEAKERS: Who[] = [
  ...Object.values(CAST),
  STAGE1_LINES.risi.who,
  STAGE1_LINES.sidi[0]!.who,
  ...PASSENGERS.map((p, i) => passengerWho(p, i)),
  ...WARDEN_CAST.map((w) => wardenWho(w.name)),
];
const lookOf = (w: Who): Look => {
  if (!('look' in w)) throw new Error(`${w.name} has no portrait`);
  return w.look;
};

describe('portraits', () => {
  it('gives every speaker a look of their own', () => {
    expect(SPEAKERS).toHaveLength(18);
    const looks = SPEAKERS.map(lookOf);
    for (const [i, l] of looks.entries()) expect(l, SPEAKERS[i]!.name).toBeDefined();
    expect(new Set(looks).size).toBe(SPEAKERS.length);
    // Nobody is drawn who never speaks.
    expect(new Set(Object.values(LOOKS))).toEqual(new Set(looks));
    // People, not notices, say the story's lines.
    for (const line of [...INTRO, ...STAGE_DONE, ...STAGE1_LINES.opening, ...STAGES.flatMap((s) => s.done)])
      expect(lookOf(line.who)).toBeDefined();
  });

  it('dresses passengers as they stand at the roadside', () => {
    for (const p of PASSENGERS) {
      const l: Look = LOOKS[p.id];
      expect(l.top.cloth, p.name).toBe(p.cloth);
      if (p.cap) expect(l.head?.cloth, p.name).toBe(p.cap);
    }
  });

  it('draws each mood differently, with whole numbers and colours', () => {
    for (const w of SPEAKERS) {
      const drawn = MOODS.map((m) => portraitSvg(lookOf(w), m, w.colour).replace(/pt\d+/g, 'pt'));
      expect(new Set(drawn).size, w.name).toBe(MOODS.length);
      for (const s of drawn) {
        expect(s, w.name).not.toMatch(/NaN|undefined|null|Infinity/);
        for (const colour of s.match(/#[^")]+/g)!)
          expect(colour, w.name).toMatch(/^#([0-9a-f]{3}|[0-9a-f]{6}|pt[a-z])$/i);
        // The site's content security policy blocks these, and nothing is fetched.
        expect(s, w.name).not.toMatch(/style=|<style|<script|<image|href/);
      }
    }
  });

  it('names its gradients and clips once each, even with several on the page', () => {
    const page = SPEAKERS.map((w) => portraitSvg(lookOf(w), 'happy', w.colour)).join('');
    const ids = [...page.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]!);
    expect(new Set(ids).size).toBe(ids.length);
    const used = [...page.matchAll(/url\(#([^)]+)\)/g)].map((m) => m[1]!);
    expect(new Set(used)).toEqual(new Set(ids));
  });

  it('lightens and darkens colours', () => {
    expect(shade('#804020', -0.5)).toBe('#402010');
    expect(shade('#804020', 0)).toBe('#804020');
    expect(shade('#804020', 1)).toBe('#ffffff');
  });
});
