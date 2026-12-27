/**
 * The rotating minimap (NAV-5), ported from prototype v0.1.
 * The map around the keke is drawn into an offscreen canvas, a tile at a time (Map C2b); each redraw just
 * rotates and crops it, then writes the names of nearby roads and the markers on top in screen space, so text stays upright.
 * Redraws are capped at 20 a second (DESIGN.md P-3).
 */
import type { Warden } from '../sim/wardens';
import type { Island } from '../world/props';
import { roadLevel } from '../world/underpass';
import type { Vec2, Zone, ZoneArea } from '../world/zone';
import { drawMark, drawRoadLabel, labelSpots, strokeRoute, type Box, type MapMark } from './mapdraw';

/** Metres shown from the centre to the edge. */
const RANGE = 200;
/** Pixels per metre in the offscreen map (a 250 m tile is 300 px). */
const PPM = 1.2;
const MIN_INTERVAL = 1 / 20;
/** At most this many road names at once, so the small map stays readable. */
const MAX_LABELS = 3;
/** Label size in CSS pixels. */
const LABEL_CSS_PX = 8.5;
/** R5: the route line's width in CSS pixels, inside its ink casing. */
const ROUTE_CSS_PX = 4;

/** The small map shortens suffixes so names fit: "Sulu Gambari Rd". */
export function shortName(name: string): string {
  return name
    .replace(/ Road$/, ' Rd')
    .replace(/ Street$/, ' St')
    .replace(/ Close$/, ' Cl');
}

export interface Minimap {
  /** Map C1: a tile's data (its buildings) arrived; its picture and its neighbours' are drawn again. */
  tileLoaded(col: number, row: number): void;
  /**
   * Marks: waiting passengers, the drop-off and notebook places; off-map ones stick to the rim. `route` (R5):
   * the way by road from the keke, drawn under the marks.
   */
  draw(
    player: { x: number; y: number; h: number },
    wardens: Warden[],
    dt: number,
    marks?: MapMark[],
    route?: readonly Vec2[],
  ): void;
}

/** Map C2b: what the minimap needs of the tiles, so it draws only the ones around the keke. */
export interface MinimapTiles {
  /** Tile size in metres. */
  size: number;
  /** The roads with a piece in tile `key` ("col,row"). */
  roads(key: string): readonly number[];
  /** A tile's data, if it has loaded. */
  area(col: number, row: number): ZoneArea | undefined;
}

export function createMinimap(
  canvas: HTMLCanvasElement,
  north: HTMLElement,
  zone: Zone,
  islands: Island[],
  tiles: MinimapTiles,
): Minimap {
  const ctx = canvas.getContext('2d')!;
  // Map C2b: one picture per tile (a whole-city picture would be 24,000 px across), drawn when first needed,
  // and the 3x3 around the keke's tile put together into `view`. The keke is always at least a tile from the
  // view's edge, further than the minimap's RANGE.
  const size = tiles.size;
  const px = Math.round(size * PPM);
  const pics = new Map<string, HTMLCanvasElement>();
  const view = document.createElement('canvas');
  view.width = view.height = px * 3;
  const vg = view.getContext('2d')!;
  /** The tile at the view's centre, and whether it must be put together again. */
  let vc = NaN;
  let vr = NaN;
  let stale = true;

  const drawTile = (c: number, r: number): HTMLCanvasElement => {
    const pic = document.createElement('canvas');
    pic.width = pic.height = px;
    const g = pic.getContext('2d')!;
    const x0 = c * size;
    const y1 = (r + 1) * size;
    const X = (x: number) => (x - x0) * PPM;
    const Y = (y: number) => (y1 - y) * PPM;
    g.fillStyle = '#C79466';
    g.fillRect(0, 0, px, px);
    // Buildings, then roads over them. Neighbouring tiles' buildings and roads reach over the edge too.
    g.fillStyle = '#E9D6B4';
    const ids = new Set<number>();
    for (let dc = -1; dc <= 1; dc++)
      for (let dr = -1; dr <= 1; dr++) {
        for (const i of tiles.roads(`${c + dc},${r + dr}`)) ids.add(i);
        for (const b of tiles.area(c + dc, r + dr)?.buildings ?? []) {
          g.beginPath();
          for (let i = 1; i < b.length; i += 2) {
            if (i === 1) g.moveTo(X(b[i]!), Y(b[i + 1]!));
            else g.lineTo(X(b[i]!), Y(b[i + 1]!));
          }
          g.closePath();
          g.fill();
        }
      }
    const list = [...ids].sort((a, b) => a - b).map((i) => zone.roads[i]!);
    g.lineCap = 'round';
    g.lineJoin = 'round';
    /** R3b: flyovers go over the roads and islands below them, and underpasses below them all (GERI-1). */
    const strokeRoads = (level: -1 | 0 | 1) => {
      for (const pass of [0, 1]) {
        for (const rd of list) {
          if (roadLevel(rd) !== level) continue;
          g.strokeStyle = pass ? (rd.w >= 10 ? '#3F3B37' : '#5D564F') : '#2A2622';
          g.lineWidth = (rd.w + (pass ? 0 : 2.4)) * PPM;
          g.beginPath();
          rd.p.forEach((i, k) => {
            const [x, y] = zone.nodes[i]!;
            if (k === 0) g.moveTo(X(x), Y(y));
            else g.lineTo(X(x), Y(y));
          });
          g.stroke();
        }
      }
    };
    strokeRoads(-1);
    strokeRoads(0);
    g.fillStyle = '#6F8F3A';
    for (const isl of islands) {
      if (Math.abs(isl.x - (x0 + size / 2)) > size || Math.abs(isl.y - (y1 - size / 2)) > size) continue;
      g.beginPath();
      for (const part of isl.parts) {
        for (let k = 0; k < part.length; k += 2)
          if (k) g.lineTo(X(part[k]!), Y(part[k + 1]!));
          else g.moveTo(X(part[k]!), Y(part[k + 1]!));
        g.closePath();
      }
      g.fill();
    }
    strokeRoads(1);
    return pic;
  };

  const compose = (c: number, r: number) => {
    // Tiles more than a ring beyond the view are dropped, so memory stays the same anywhere in the city.
    for (const k of pics.keys()) {
      const [kc, kr] = k.split(',').map(Number) as [number, number];
      if (Math.abs(kc - c) > 2 || Math.abs(kr - r) > 2) pics.delete(k);
    }
    for (let dc = -1; dc <= 1; dc++)
      for (let dr = -1; dr <= 1; dr++) {
        const k = `${c + dc},${r + dr}`;
        let pic = pics.get(k);
        if (!pic) {
          pic = drawTile(c + dc, r + dr);
          pics.set(k, pic);
        }
        vg.drawImage(pic, (dc + 1) * px, (1 - dr) * px);
      }
    vc = c;
    vr = r;
    stale = false;
  };

  const spots = labelSpots(zone, 90);
  let since = Infinity;
  return {
    tileLoaded(col, row) {
      for (let dc = -1; dc <= 1; dc++)
        for (let dr = -1; dr <= 1; dr++) {
          const k = `${col + dc},${row + dr}`;
          if (!pics.delete(k)) continue;
          if (Math.abs(col + dc - vc) <= 1 && Math.abs(row + dr - vr) <= 1) stale = true;
        }
    },
    draw(p, wardens, dt, marks = [], route = []) {
      since += dt;
      if (since < MIN_INTERVAL) return;
      since = 0;
      const W = canvas.width;
      const R = W / 2;
      const s = R / RANGE;
      ctx.save();
      ctx.clearRect(0, 0, W, W);
      ctx.beginPath();
      ctx.arc(R, R, R, 0, Math.PI * 2);
      ctx.clip();
      ctx.fillStyle = '#C79466';
      ctx.fillRect(0, 0, W, W);
      ctx.translate(R, R);
      ctx.scale(s, s);
      // Heading up: rotate the world so the keke always points to the top.
      ctx.rotate(p.h - Math.PI / 2);
      const ts = tiles.size;
      const c = Math.floor(p.x / ts);
      const r = Math.floor(p.y / ts);
      if (stale || c !== vc || r !== vr) compose(c, r);
      ctx.drawImage(view, -(p.x - (c - 1) * ts), -((r + 2) * ts - p.y), ts * 3, ts * 3);
      // R5: the route, its widths turned from CSS pixels into metres at this scale.
      const cssPx = W / (canvas.getBoundingClientRect().width || W) / s;
      strokeRoute(
        ctx,
        route.map(([x, y]) => [x - p.x, -(y - p.y)] as const),
        ROUTE_CSS_PX * cssPx,
        2 * cssPx,
      );
      for (const w of wardens) {
        const lx = w.x - p.x;
        const ly = -(w.y - p.y);
        ctx.beginPath();
        if (w.phase === 'stop') {
          // Octagon for STOP, so the signal never relies on colour alone (A-3).
          for (let i = 0; i < 8; i++) {
            const a = Math.PI / 8 + (i * Math.PI) / 4;
            ctx.lineTo(lx + Math.cos(a) * 8, ly + Math.sin(a) * 8);
          }
          ctx.closePath();
          ctx.fillStyle = '#B83220';
        } else {
          ctx.arc(lx, ly, 7, 0, Math.PI * 2);
          ctx.fillStyle = '#38A95B';
        }
        ctx.fill();
        ctx.lineWidth = 3;
        ctx.strokeStyle = '#FFFFFF';
        ctx.stroke();
      }
      ctx.restore();

      // Screen position of a world point: heading up, so the world turns by (h - 90°).
      const rot = p.h - Math.PI / 2;
      const cos = Math.cos(rot);
      const sin = Math.sin(rot);
      const toScreen = (x: number, y: number) => {
        const lx = x - p.x;
        const ly = -(y - p.y);
        return { sx: R + (lx * cos - ly * sin) * s, sy: R + (lx * sin + ly * cos) * s };
      };
      const cssW = canvas.getBoundingClientRect().width || W;
      const px = (LABEL_CSS_PX * W) / cssW;
      // Markers first claim their space; passengers and the drop-off stay on the rim when off the map.
      const size = (14 * W) / cssW;
      const placed: Box[] = [];
      const shown: { kind: MapMark['kind']; sx: number; sy: number }[] = [];
      for (const m of marks) {
        let { sx, sy } = toScreen(m.x, m.y);
        const dx = sx - R;
        const dy = sy - R;
        const d = Math.hypot(dx, dy);
        const edge = R - size * 0.8;
        if (d > edge) {
          if (m.kind !== 'pax' && m.kind !== 'drop' && !m.rim) continue;
          sx = R + (dx / d) * edge;
          sy = R + (dy / d) * edge;
        }
        shown.push({ kind: m.kind, sx, sy });
        placed.push({ x0: sx - size / 2, y0: sy - size / 2, x1: sx + size / 2, y1: sy + size / 2 });
      }
      // Names of the nearest roads, one label per road, along the road, inside the circle, never overlapping.
      const inside = (x0: number, y0: number, x1: number, y1: number) =>
        Math.hypot(x0 - R, y0 - R) < R - 4 && Math.hypot(x1 - R, y1 - R) < R - 4;
      const named = new Set<string>();
      const near = spots
        .map((l) => ({ l, d: Math.hypot(l.x - p.x, l.y - p.y) }))
        .filter((o) => o.d < RANGE * 0.75)
        .sort((a, b) => a.d - b.d);
      for (const { l } of near) {
        if (named.size >= MAX_LABELS) break;
        if (named.has(l.name)) continue;
        const { sx, sy } = toScreen(l.x, l.y);
        if (drawRoadLabel(ctx, shortName(l.name), sx, sy, rot - l.a, px, placed, inside)) named.add(l.name);
      }
      for (const m of shown) drawMark(ctx, m.kind, m.sx, m.sy, size);

      // The player: a keke-yellow arrow with an ink outline, always pointing up.
      ctx.save();
      ctx.translate(R, R);
      ctx.fillStyle = '#F2C230';
      ctx.strokeStyle = '#1C1812';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(0, -13);
      ctx.lineTo(9, 10);
      ctx.lineTo(0, 5);
      ctx.lineTo(-9, 10);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      // The floating N, placed on the rim where north is.
      const a = p.h - Math.PI;
      const half = canvas.getBoundingClientRect().width / 2;
      north.style.left = `${half + Math.cos(a) * (half - 11)}px`;
      north.style.top = `${half + Math.sin(a) * (half - 11)}px`;
    },
  };
}
