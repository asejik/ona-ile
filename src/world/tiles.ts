/**
 * Map C1: the per-area data (buildings, walls, trees, landmarks) comes in square tiles, and only the tiles
 * near the keke are kept. Pure logic: fetching and building go through the hooks the game passes in.
 *
 * A tile goes through three states:
 * - data: its file has arrived (and its solid things are in the collision grid);
 * - furnished: it and its 8 neighbours have data, so its kiosks, posts and trees could be placed (they look
 *   at buildings next door) and its meshes built;
 * - dropped: far from the keke again. Furnishing first, then data, are let go.
 */
import type { ZoneArea, ZoneTiles } from './zone';

export type TileKey = string;
export const tileKey = (col: number, row: number): TileKey => `${col},${row}`;

/** Distance from (x, y) to the nearest point of tile (col, row); 0 inside it. */
export function tileDistance(x: number, y: number, col: number, row: number, size: number): number {
  const dx = Math.max(col * size - x, 0, x - (col + 1) * size);
  const dy = Math.max(row * size - y, 0, y - (row + 1) * size);
  return Math.hypot(dx, dy);
}

/** Every tile (existing or not) that comes within `radius` of (x, y). */
export function tilesNear(x: number, y: number, radius: number, size: number): [number, number][] {
  const out: [number, number][] = [];
  for (let c = Math.floor((x - radius) / size); c <= Math.floor((x + radius) / size); c++) {
    for (let r = Math.floor((y - radius) / size); r <= Math.floor((y + radius) / size); r++) {
      if (tileDistance(x, y, c, r, size) <= radius) out.push([c, r]);
    }
  }
  return out;
}

export interface StreamRadii {
  /** Tiles this close to the keke are furnished: collision, props and meshes. */
  furnish: number;
  /** Furnished tiles further than this are let go (a little past `furnish`, so the edge doesn't flicker). */
  drop: number;
  /** Tiles this close have their data fetched (furnish plus a ring, for the neighbours). */
  data: number;
  /** Data further than this, on a tile that isn't furnished, may be let go once there's more than MAX_DATA. */
  keep: number;
}

export interface StreamHooks<F> {
  fetch(col: number, row: number): Promise<ZoneArea>;
  /** A tile's data arrived. */
  loaded?(key: TileKey, area: ZoneArea, col: number, row: number): void;
  /** A tile's data is let go. */
  unloaded?(key: TileKey, area: ZoneArea): void;
  /** The tile and its neighbours have data: place its props. Called once until it's dropped. */
  furnish(key: TileKey, area: ZoneArea, col: number, row: number): F;
  unfurnish(key: TileKey, furnished: F): void;
  /** A fetch failed; it is tried again on a later update. */
  failed?(key: TileKey, error: unknown): void;
  /**
   * At most this many tiles are furnished by one update, nearest first (all that are ready when left out). The
   * keke's tile and the 8 around it don't count: after a teleport the world waits for them, so they come at once.
   */
  furnishPerUpdate?: number;
}

/** At most this many tile files in flight at once. */
const IN_FLIGHT = 6;
/** Tiles of data kept before the farthest are let go (a dense city tile is a few hundred KB once parsed). */
export const MAX_DATA = 200;
/** A failed tile waits this many updates before it is asked for again. */
const RETRY_UPDATES = 120;

export class TileStreamer<F> {
  readonly size: number;
  private readonly exists: Set<TileKey>;
  private readonly data = new Map<TileKey, ZoneArea>();
  private readonly furnished = new Map<TileKey, F>();
  private readonly pending = new Map<TileKey, Promise<void>>();
  private readonly failedAt = new Map<TileKey, number>();
  private updates = 0;

  constructor(
    tiles: ZoneTiles,
    private readonly radii: StreamRadii,
    private readonly hooks: StreamHooks<F>,
  ) {
    this.size = tiles.size;
    this.exists = new Set(tiles.keys.map(([c, r]) => tileKey(c, r)));
  }

  /** Called every frame with the keke's position: asks for tiles, furnishes what it can, lets far tiles go. */
  update(x: number, y: number): void {
    this.updates++;
    const { size, radii } = this;
    for (const [c, r] of tilesNear(x, y, radii.data, size)) this.request(c, r);
    let left = this.hooks.furnishPerUpdate ?? Infinity;
    for (const [c, r] of tilesNear(x, y, radii.furnish, size)
      .filter(([c, r]) => !this.furnished.has(tileKey(c, r)))
      .sort((a, b) => tileDistance(x, y, ...a, size) - tileDistance(x, y, ...b, size))) {
      const around = Math.abs(c - Math.floor(x / size)) <= 1 && Math.abs(r - Math.floor(y / size)) <= 1;
      if (!around && left <= 0) continue;
      if (this.tryFurnish(c, r) && !around) left--;
    }
    for (const [k, f] of this.furnished) {
      const [c, r] = parseKey(k);
      if (tileDistance(x, y, c, r, size) > radii.drop) {
        this.furnished.delete(k);
        this.hooks.unfurnish(k, f);
      }
    }
    // Data is let go only when there's a lot of it, farthest first, so the full map can look elsewhere.
    if (this.data.size > MAX_DATA) {
      const far: [number, TileKey][] = [];
      for (const k of this.data.keys()) {
        const [c, r] = parseKey(k);
        const d = tileDistance(x, y, c, r, size);
        if (!this.furnished.has(k) && d > radii.keep) far.push([d, k]);
      }
      far.sort((a, b) => b[0] - a[0]);
      for (const [, k] of far.slice(0, this.data.size - MAX_DATA)) {
        const area = this.data.get(k)!;
        this.data.delete(k);
        this.hooks.unloaded?.(k, area);
      }
    }
  }

  /** Fetches and furnishes the tiles within `radius` of each point, whatever the keke's position. */
  async ensure(points: readonly { x: number; y: number }[], radius: number): Promise<void> {
    const want = new Map<TileKey, [number, number]>();
    for (const p of points)
      for (const [c, r] of tilesNear(p.x, p.y, radius, this.size)) want.set(tileKey(c, r), [c, r]);
    const need = new Map(want);
    for (const [c, r] of want.values())
      for (const [nc, nr] of neighbours(c, r)) need.set(tileKey(nc, nr), [nc, nr]);
    await Promise.all([...need.values()].map(([c, r]) => this.request(c, r, true)));
    for (const [c, r] of want.values()) this.tryFurnish(c, r);
  }

  /** Is the tile under (x, y) furnished (or empty), so its buildings are solid? */
  ready(x: number, y: number): boolean {
    const c = Math.floor(x / this.size);
    const r = Math.floor(y / this.size);
    const k = tileKey(c, r);
    return !this.exists.has(k) || this.furnished.has(k);
  }

  /** A tile's data, when it has arrived. */
  area(col: number, row: number): ZoneArea | undefined {
    return this.data.get(tileKey(col, row));
  }

  /** The data of every tile that has it, with its key. */
  loadedAreas(): IterableIterator<[TileKey, ZoneArea]> {
    return this.data.entries();
  }

  /** Asks for a tile's data without furnishing it (the full map, looking somewhere else). */
  request(col: number, row: number, force = false): Promise<void> {
    const k = tileKey(col, row);
    if (!this.exists.has(k) || this.data.has(k)) return Promise.resolve();
    const inFlight = this.pending.get(k);
    if (inFlight) return inFlight;
    const failed = this.failedAt.get(k);
    if (!force && failed !== undefined && this.updates - failed < RETRY_UPDATES) return Promise.resolve();
    if (!force && this.pending.size >= IN_FLIGHT) return Promise.resolve();
    const p = this.hooks
      .fetch(col, row)
      .then((area) => {
        this.data.set(k, area);
        this.failedAt.delete(k);
        this.hooks.loaded?.(k, area, col, row);
      })
      .catch((e: unknown) => {
        this.failedAt.set(k, this.updates);
        this.hooks.failed?.(k, e);
      })
      .finally(() => this.pending.delete(k));
    this.pending.set(k, p);
    return p;
  }

  /** Furnishes the tile if it isn't yet and its data is here. True when it did. */
  private tryFurnish(c: number, r: number): boolean {
    const k = tileKey(c, r);
    if (this.furnished.has(k)) return false;
    const area = this.data.get(k);
    if (!area) return false;
    for (const [nc, nr] of neighbours(c, r)) {
      const nk = tileKey(nc, nr);
      if (this.exists.has(nk) && !this.data.has(nk)) return false;
    }
    this.furnished.set(k, this.hooks.furnish(k, area, c, r));
    return true;
  }

  get furnishedCount(): number {
    return this.furnished.size;
  }

  get loadedCount(): number {
    return this.data.size;
  }
}

function parseKey(k: TileKey): [number, number] {
  const i = k.indexOf(',');
  return [Number(k.slice(0, i)), Number(k.slice(i + 1))];
}

function neighbours(c: number, r: number): [number, number][] {
  const out: [number, number][] = [];
  for (let dc = -1; dc <= 1; dc++) for (let dr = -1; dr <= 1; dr++) if (dc || dr) out.push([c + dc, r + dr]);
  return out;
}
