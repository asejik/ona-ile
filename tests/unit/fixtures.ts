import zoneJson from '../fixtures/zones/zone1-post-office.json?raw';
import type { Zone } from '../../src/world/zone';
import { mergeAreas, parseArea, parseZone, wholeGrids } from '../../src/world/zone';

/**
 * Zone 1 (Post Office and Unity Road), as the build wrote it. Map C3c: the game now loads the whole city; this
 * small zone of real streets stays as the tests' data (npm run zone:post-office).
 */
const tileFiles = import.meta.glob<string>('../fixtures/zones/zone1-post-office/t*.json', {
  query: '?raw',
  import: 'default',
  eager: true,
});

/**
 * A tiny hand-made zone: an east-west road (one-way) meeting a north-south road at (0, 0),
 * one 10 x 10 building north-east of the junction, and a roundabout island to the west.
 */
export function tinyZone(): Zone {
  return parseZone({
    id: 'tiny',
    title: 'Tiny',
    scale: 1,
    floorH: 3,
    bounds: [-100, -100, 100, 100],
    attribution: 'test',
    nodes: [
      [-50, 0],
      [0, 0],
      [50, 0],
      [0, -50],
      [0, 50],
      [200, 200],
      [210, 200],
    ],
    roads: [
      { n: 'Unity Road', w: 10, p: [0, 1, 2], ow: 1 },
      { n: 'Ahmadu Bello Way', w: 8, p: [3, 1, 4] },
      { n: '', w: 6, p: [5, 6] },
    ],
    roundabouts: [{ x: -80, y: -80, r: 12, name: 'Test Roundabout', roads: [] }],
    buildings: [[2, 10, 10, 20, 10, 20, 20, 10, 20]],
    spots: [{ name: 'Start', x: -30, y: 2 }],
    notebook: [],
  });
}

let real: Zone | undefined;
/** The real Post Office and Unity Road zone, built by tools/build_zone.py, with all its tiles merged in. */
export function realZone(): Zone {
  if (!real) {
    const index = parseZone(JSON.parse(zoneJson));
    const areas = Object.values(tileFiles).map((t) => parseArea(JSON.parse(t)));
    // Map C2a: the heights and land cover come back whole from the tiles' patches.
    real = { ...index, ...mergeAreas(areas), ...wholeGrids(index, areas) };
  }
  return real;
}

/** Each tile file's data by its key "col,row". */
export function realTiles(): Map<string, ReturnType<typeof parseArea>> {
  const out = new Map<string, ReturnType<typeof parseArea>>();
  for (const [path, text] of Object.entries(tileFiles)) {
    const m = /t(-?\d+)_(-?\d+)\.json$/.exec(path)!;
    out.set(`${m[1]},${m[2]}`, parseArea(JSON.parse(text)));
  }
  return out;
}
