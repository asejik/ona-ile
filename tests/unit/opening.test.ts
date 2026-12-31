import { describe, expect, it } from 'vitest';
import { BEYOND_M, VIEW_M, frameBeside, openingPlace } from '../../src/story/opening';

// Where the opening scene with Baba in 3D plays (M5): a road 12 m wide running east, its right side to the south.
const start = { x: 100, y: 50, h: 0 };
const HALF = 6;
const open = () => true;

describe('the opening place', () => {
  it('parks the keke on the road, at the kerb, with Baba beside her on the pavement', () => {
    const p = openingPlace(start, HALF, open, open)!;
    expect(p.keke.h).toBe(start.h);
    expect(p.keke.y).toBeGreaterThan(start.y - HALF);
    expect(p.keke.y).toBeLessThan(start.y - HALF + 2);
    expect(p.baba.y).toBeLessThan(start.y - HALF);
    expect(Math.hypot(p.keke.x - p.baba.x, p.keke.y - p.baba.y)).toBeLessThan(3);
  });

  it('puts Ayo on the pavement, looking along the road at Baba with the keke to the left', () => {
    const { keke, baba } = openingPlace(start, HALF, open, open)!;
    const ayo = { x: baba.x + Math.cos(baba.h) * 4, y: baba.y + Math.sin(baba.h) * 4 };
    expect(ayo.y).toBeLessThan(start.y - HALF);
    expect(ayo.x).toBeLessThan(baba.x);
    // Left of the line from Ayo to Baba, and further away than Baba is.
    const [vx, vy] = [baba.x - ayo.x, baba.y - ayo.y];
    expect(vx * (keke.y - ayo.y) - vy * (keke.x - ayo.x)).toBeGreaterThan(0);
    expect(Math.hypot(keke.x - ayo.x, keke.y - ayo.y)).toBeGreaterThan(4);
  });

  it('moves along the road when something or somebody is in the way, and gives up when all of it is taken', () => {
    const first = openingPlace(start, HALF, open, open)!.baba;
    const blocks = [
      first,
      {
        x: first.x + Math.cos(first.h) * (VIEW_M.upright - 1),
        y: first.y + Math.sin(first.h) * (VIEW_M.upright - 1),
      },
    ];
    for (const b of blocks) {
      const p = openingPlace(start, HALF, (x, y, r) => Math.hypot(x - b.x, y - b.y) > r, open)!;
      expect(p.baba.x).not.toBe(first.x);
      expect(Math.abs(p.baba.x - start.x)).toBeLessThanOrEqual(20);
    }
    expect(openingPlace(start, HALF, () => false, open)).toBeNull();
  });

  it('keeps buildings from standing close behind Baba, and still plays where they always do', () => {
    // A house from 4 m past the start on: the scene moves back along the road, away from it.
    const house = (x: number, y: number, r: number) => x + r < start.x + 4 || y - r > start.y - HALF - 1;
    const p = openingPlace(start, HALF, open, house)!;
    expect(p.baba.x).toBeLessThanOrEqual(start.x + 4 - BEYOND_M + 2);
    expect(openingPlace(start, HALF, open, () => false)).not.toBeNull();
  });

  it('needs less room in front of Baba on a wide screen, where the camera stands closer', () => {
    const first = openingPlace(start, HALF, open, open)!.baba;
    const far = VIEW_M.upright - 1;
    const pole = { x: first.x + Math.cos(first.h) * far, y: first.y + Math.sin(first.h) * far };
    const clear = (x: number, y: number, r: number) => Math.hypot(x - pole.x, y - pole.y) > r;
    expect(openingPlace(start, HALF, clear, open, VIEW_M.wide)!.baba.x).toBe(first.x);
    expect(openingPlace(start, HALF, clear, open, VIEW_M.upright)!.baba.x).not.toBe(first.x);
  });

  it('puts Baba above the card on an upright phone, and to its left on a wide screen', () => {
    const phone = frameBeside({ left: 16, top: 320 }, 360, 640);
    expect(phone).toMatchObject({ x: 180, y: 160 });
    const wide = frameBeside({ left: 700, top: 430 }, 1280, 720);
    expect(wide).toMatchObject({ x: 350, y: 360 });
    expect(wide.scale).toBeGreaterThan(phone.scale);
    expect(frameBeside(null, 360, 640)).toMatchObject({ x: 180, y: 320 });
  });
});
