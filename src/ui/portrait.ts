/**
 * Portraits for dialogue (M5): a person drawn as SVG from their look, in one of four moods. There are no image
 * files, so they are sharp at every size and always there offline.
 */
import type { Look, Mood } from '../story/looks';

/** Lighter (above 0) or darker (below 0) by a share of the way to white or black. */
export function shade(hex: string, k: number): string {
  const channel = (i: number) => {
    const v = parseInt(hex.slice(i, i + 2), 16);
    return Math.round(k < 0 ? v * (1 + k) : v + (255 - v) * k)
      .toString(16)
      .padStart(2, '0');
  };
  return `#${channel(1)}${channel(3)}${channel(5)}`;
}

/** How a mood moves the face: the brows' inner and outer ends, how far the lids come down, and where they look. */
const MOODS: Record<Mood, { inner: number; outer: number; lid: number; look: number; down: number }> = {
  calm: { inner: -1.5, outer: 0.5, lid: 0.12, look: 0, down: 0 },
  happy: { inner: -2.5, outer: -2.5, lid: 0, look: 0, down: 0 },
  annoyed: { inner: 4.5, outer: -3, lid: 0.34, look: 2.2, down: 0 },
  sad: { inner: -4.5, outer: 3, lid: 0.3, look: -0.6, down: 1.5 },
};

const line = (d: string, colour: string, width: number, more = '') =>
  `<path d="${d}" stroke="${colour}" stroke-width="${width}" fill="none" stroke-linecap="round" stroke-linejoin="round" ${more}/>`;
const fill = (d: string, colour: string, more = '') => `<path d="${d}" fill="${colour}" ${more}/>`;

/** The two eyes: `x` of the middle, and which side of the nose. */
const EYES = [
  [48.5, -1],
  [79.5, 1],
] as const;

function eyes(l: Look, mood: Mood, id: string): string {
  const m = MOODS[mood];
  const ry = 8.2;
  const top = 62 - ry + 2.1 * ry * m.lid;
  const corner = Math.max(top + 1.5, 57);
  const dark = shade(l.skin, -0.28);
  let s = `<clipPath id="${id}e">${EYES.map(([x]) => `<ellipse cx="${x}" cy="62" rx="7.8" ry="${ry}"/>`).join('')}</clipPath><g clip-path="url(#${id}e)">`;
  for (const [x] of EYES) {
    const px = x + m.look;
    const py = 62.6 + m.down;
    s +=
      `<rect x="${x - 10}" y="50" width="20" height="24" fill="#FFFDF7"/>` +
      `<circle cx="${px}" cy="${py}" r="5.2" fill="#4A2A17"/><circle cx="${px}" cy="${py}" r="2.9" fill="#150C07"/>` +
      `<circle cx="${px + 1.9}" cy="${py - 2.2}" r="1.6" fill="#FFF"/>` +
      `<rect x="${x - 10}" y="48" width="20" height="${top - 48}" fill="${dark}"/>`;
    // A smile pushes the cheeks up over the eyes.
    if (mood === 'happy') s += fill(`M${x - 8} 69Q${x} 65.5 ${x + 8} 69V73H${x - 8}Z`, l.skin);
  }
  s += '</g>';
  for (const [x, side] of EYES) {
    s += line(`M${x - 8} ${corner}Q${x} ${top - 1.6} ${x + 8} ${corner}`, '#1C1008', l.lashes ? 2.4 : 1.7);
    if (l.lashes) s += line(`M${x + side * 7.8} ${corner}q${side * 2}-.4 ${side * 3}-2.4`, '#1C1008', 2);
    if (l.age)
      s += line(
        `M${x - 6} 73.5Q${x} 76.5 ${x + 6} 73.5M${x + side * 11.5} 60l${side * 3.6}-1.8M${x + side * 11} 63.5l${side * 4.4} .8`,
        dark,
        1.3,
        `opacity="${l.age}"`,
      );
    s += line(
      `M${x - side * 8} ${47.5 + m.inner}Q${x} ${43.5 + (m.inner + m.outer) / 2} ${x + side * 9} ${49 + m.outer}`,
      l.brow ?? l.hair,
      l.lashes ? 3 : 4.4,
    );
  }
  return s;
}

function mouth(l: Look, mood: Mood): string {
  const deep = shade(l.skin, -0.5);
  const lips = l.lips ?? shade(l.skin, -0.16);
  switch (mood) {
    case 'happy':
      return (
        (l.lips ? line('M50 85.5Q64 89 78 85.5Q75 100 64 100Q53 100 50 85.5Z', l.lips, 2.6) : '') +
        fill('M50 85.5Q64 89 78 85.5Q75 100 64 100Q53 100 50 85.5Z', '#5B1D1A') +
        fill('M52 86.5Q64 89.6 76 86.5L75 90.6Q64 93 53 90.6Z', '#FFFDF7') +
        fill('M57 97.4Q64 93.4 71 97.4Q64 101 57 97.4Z', '#C4605A')
      );
    case 'calm':
      return (
        fill('M53 88Q59 84.8 64 86.4Q69 84.8 75 88Q64 99.5 53 88Z', lips) +
        line('M52.5 87.8Q64 94.5 75.5 87.8', deep, 2.4)
      );
    case 'annoyed':
      return (
        fill('M54 91Q62 84.6 75 89.4Q65 96.6 54 91Z', lips) + line('M53.5 91.2Q62 87.6 75.5 89.4', deep, 2.6)
      );
    case 'sad':
      return (
        fill('M55 92.4Q60 85.6 64 87Q68 85.6 73 92.4Q64 97 55 92.4Z', lips) +
        line('M54.5 92.6Q64 87.4 73.5 92.6', deep, 2.4)
      );
  }
}

/** Hair that hangs or stands behind the head. */
function hairBehind(l: Look): string {
  const c = l.hair;
  const sheen = shade(c, 0.22);
  if (l.style === 'braids') {
    let s = fill('M64 14Q22 14 24 62L16 116Q30 124 42 114V60H86V114Q98 124 112 116L104 62Q106 14 64 14Z', c);
    for (const x of [21, 28, 35, 93, 100, 107])
      s += line(`M${x < 64 ? x + 6 : x - 6} 60L${x} 114`, sheen, 1.3);
    return s;
  }
  if (l.style === 'puff')
    return (
      `<circle cx="64" cy="26" r="25" fill="${c}"/><circle cx="43" cy="31" r="14" fill="${c}"/><circle cx="85" cy="31" r="14" fill="${c}"/>` +
      line('M50 12q5-5 11-5M72 8q6 1 9 5M44 24q-3-1-6 1', sheen, 1.6)
    );
  if (l.style === 'bun')
    return (
      `<ellipse cx="64" cy="15" rx="16" ry="12.5" fill="${c}"/>` +
      line('M54 11q9-7 19-1M53 17q11-6 22 0', sheen, 1.3)
    );
  return '';
}

/** Hair on the head, before anything worn over it. */
function hairOnHead(l: Look, w: number): string {
  const [a, b] = [32 - w, 96 + w];
  if (l.style === 'sides') {
    const side = (x: number, s: number) =>
      fill(
        `M${x} 66Q${x - s * 5} 46 ${x + s * 5} 37L${x + s * 9} 40Q${x + s * 3} 50 ${x + s * 3} 66Z`,
        l.hair,
      );
    return side(a, 1) + side(b, -1);
  }
  if (!l.style) return '';
  // A hairline across the forehead; swept back for a bun or a puff, parted for braids.
  const s = fill(
    `M${a} 62Q${a - 5} 21 64 21Q${b + 5} 21 ${b} 62L${b - 3} 61Q${b - 3} 47 ${b - 9} 42Q64 32 ${a + 9} 42Q${a + 3} 47 ${a + 3} 61L${a} 62Z`,
    l.hair,
  );
  return l.style === 'braids'
    ? s + line('M64 21V36M52 23L48 38M76 23L80 38M41 28L38 42M87 28L90 42', shade(l.hair, 0.3), 1.2)
    : s;
}

/** `left` is where the left cheek starts, and `jaw` the line from there under the chin, up to the height it is given. */
function beard(l: Look, left: number, jaw: string): string {
  let s = '';
  if (l.beard === 'full')
    s =
      fill('M34 76Q35 112 64 114Q93 112 94 76Q88 88 78 83Q64 76 50 83Q40 88 34 76Z', l.hair) +
      fill('M52 85.5Q64 78 76 85.5Q80 98 64 102.5Q48 98 52 85.5Z', l.skin);
  if (l.beard === 'short')
    s = fill(
      `M${left - 0.5} 72${jaw} 72Q90 88 80 90Q76 101 64 101.5Q52 101 48 90Q38 88 ${left - 0.5} 72Z`,
      l.hair,
      'opacity=".88"',
    );
  if (l.beard === 'goatee')
    s = fill('M55 101Q64 97.5 73 101Q72 111 64 112Q56 111 55 101Z', l.hair, 'opacity=".9"');
  return s;
}

const moustache = (l: Look) =>
  l.moustache
    ? fill('M64 82.5Q55 79 48.5 86.5Q56 86.5 64 85.4Q72 86.5 79.5 86.5Q73 79 64 82.5Z', shade(l.hair, 0.16))
    : '';

function top(l: Look): string {
  const { kind, cloth, trim } = l.top;
  const shadow = shade(l.skin, -0.42);
  const neck = fill('M46 94H82L84 104Q64 126 44 104Z', shadow);
  const body = fill('M6 134Q10 109 44 103H84Q118 109 122 134Z', cloth);
  const fold = shade(cloth, -0.18);
  switch (kind) {
    case 'round':
      return body + neck + fill('M44 103Q64 127 84 103L88.5 104Q64 135 39.5 104Z', trim);
    case 'vneck':
      return (
        body + fill('M46 94H82L84 104L64 126L44 104Z', shadow) + line('M43 103L64 126L85 103', trim, 3.4)
      );
    case 'overalls':
      return (
        fill('M6 134Q10 109 44 103H84Q118 109 122 134Z', trim) +
        neck +
        line('M44 104Q64 124 84 104', shade(trim, -0.25), 2.4) +
        fill('M28 107L40 104L46 134H30ZM100 107L88 104L82 134H98Z', cloth) +
        fill('M42 122H86V134H42Z', cloth) +
        `<circle cx="42" cy="123" r="2.6" fill="#D9D3C4"/><circle cx="86" cy="123" r="2.6" fill="#D9D3C4"/>`
      );
    case 'shirt':
    case 'uniform':
      return (
        body +
        neck +
        (l.tie ? fill('M60 116H68L70 121L74 134H54L58 121Z', l.tie) : line('M64 118V134', fold, 1.6)) +
        fill('M44 100L38 107L52 124L64 116ZM84 100L90 107L76 124L64 116Z', shade(cloth, 0.25)) +
        line('M44 101L38 107L52 124L64 116L76 124L90 107L84 101', fold, 1.4) +
        (kind === 'uniform' ? fill('M14 117L33 108L36 113L17 123ZM114 117L95 108L92 113L111 123Z', trim) : '')
      );
  }
}

/** What is worn on the head. A hijab goes round the face and over the shoulders. */
function headwear(l: Look): string {
  if (!l.head) return '';
  const { kind, cloth, trim } = l.head;
  const dark = shade(cloth, -0.24);
  const lit = shade(cloth, 0.14);
  switch (kind) {
    case 'fila':
      return (
        fill('M33 42Q31 17 56 11Q88 5 97 24Q101 33 95 44Q64 31 33 42Z', cloth) +
        fill('M72 9.5Q99 9 100 29Q99 38 95 44Q92 24 72 9.5Z', dark) +
        fill('M33 42Q64 31 95 44V38Q64 24.5 32.4 35.5Z', trim) +
        line('M42 31L46 16M53 28L57 12M64 27L69 11M76 28.5L79 14', trim, 1.6, 'opacity=".75"')
      );
    case 'kufi':
      return (
        fill('M32 43Q31 22 38 17Q64 9 90 17Q97 22 96 43Q64 31 32 43Z', cloth) +
        fill('M78 13.6Q88 15 91 18Q97 24 96 43Q91 40 86 38.4Q88 24 78 13.6Z', dark) +
        line('M32 41Q64 29 96 41M32 34Q64 22 96 34', trim, 1.8) +
        line('M38 34.6l4 3 4-5.6 5 3.6 5-4.6 5 3.6 4-3.8 5 4.4 4-3.2 5 5 4-2.4 5 4.6', trim, 1.5)
      );
    case 'cap':
      return (
        fill('M32 39Q29 8 64 7Q99 8 96 39Q64 26 32 39Z', cloth) +
        fill('M78 9Q99 13 96 39Q91 36 86 34.5Q88 18 78 9Z', dark) +
        line('M64 7V30', dark, 1.4) +
        `<circle cx="64" cy="7" r="2.4" fill="${dark}"/>` +
        // The peak, seen from the front: over the brow, its ends curving down.
        fill('M32 36Q64 23 96 36Q110 48 101 50Q64 29 27 50Q18 48 32 36Z', trim) +
        line('M34 37.5Q64 25.5 94 37.5', lit, 1.2, 'opacity=".7"')
      );
    case 'beret':
      return (
        fill('M31 40Q16 25 38 14Q70 1 101 15Q115 24 97 39Q64 27 31 40Z', cloth) +
        fill('M38 14Q70 1 101 15Q72 11 38 14Z', shade(cloth, 0.22)) +
        fill('M31 43Q64 29 97 43L97 37Q64 23 31 37Z', trim)
      );
    case 'gele':
      return (
        fill(
          'M30 47Q12 40 16 22Q20 6 38 9Q44-3 62 3Q82-6 94 7Q113 6 113 25Q113 41 98 47Q64 27 30 47Z',
          cloth,
        ) +
        fill('M38 9Q26 24 33 44Q22 38 21 27Q22 13 38 9ZM94 7Q104 24 95 44Q107 38 108 27Q107 12 94 7Z', lit) +
        fill('M33 44Q36 22 62 3Q54 22 60 31Q44 34 33 44ZM95 44Q90 20 62 3Q74 20 68 31Q84 34 95 44Z', dark) +
        line('M38 9Q26 24 33 44M94 7Q104 24 95 44M62 3Q54 22 60 31M62 3Q74 20 68 31', trim, 1.5) +
        fill('M30 47Q64 27 98 47L97 41Q64 21 31 41Z', trim)
      );
    case 'scarf':
      // Over a puff it is only a band.
      return l.style === 'puff'
        ? fill('M30 46Q64 25 98 46Q99 38 94 33Q64 17 34 33Q29 38 30 46Z', cloth) +
            line('M31 42Q64 22 97 42', trim, 1.6) +
            fill('M88 31Q96 18 106 22Q103 30 94 35Q104 37 105 46Q95 45 89 37Z', dark)
        : fill('M30 48Q23 13 64 11Q105 13 98 48Q64 27 30 48Z', cloth) +
            fill('M64 11Q105 13 98 48Q92 43.5 86 41Q90 22 64 11Z', dark) +
            line('M36 38Q50 22 78 14M44 37Q58 26 86 20', trim, 1.6, 'opacity=".8"') +
            fill('M88 22Q92 8 104 9Q105 18 97 25Q110 25 112 35Q100 39 91 29Z', cloth) +
            line('M90 25Q96 18 102 12M92 27Q101 29 109 33', dark, 1.4) +
            line('M30 47Q64 26 98 47', trim, 2.4);
    case 'hijab': {
      const outer = 'M64 5Q18 6 21 60Q22 92 6 134H122Q106 92 107 60Q110 6 64 5Z';
      const face = 'M64 31Q34 32 34 62Q34 90 64 108.5Q94 90 94 62Q94 32 64 31Z';
      return (
        fill(outer + face, cloth, 'fill-rule="evenodd"') +
        fill(
          'M64 5Q110 6 107 60Q106 92 122 134H100Q92 108 92 84Q101 66 96 46Q88 20 64 5Z',
          dark,
          'opacity=".55"',
        ) +
        line('M40 92Q52 112 84 134M90 90Q82 108 60 122M30 40Q36 22 54 14', dark, 1.8, 'opacity=".8"') +
        line(face, trim, 2.4)
      );
    }
  }
}

const glasses = (colour: string) =>
  EYES.map(
    ([x]) =>
      `<rect x="${x - 11}" y="52" width="22" height="20" rx="8" fill="#FFF" fill-opacity=".12" stroke="${colour}" stroke-width="2.4"/>`,
  ).join('') + line('M59.5 60Q64 57.5 68.5 60M37.5 60L32 58M90.5 60L96 58', colour, 2.4);

let made = 0;

/** The portrait as SVG text, 128 units square, in a circle on a light tint of `backdrop`. */
export function portraitSvg(l: Look, mood: Mood, backdrop: string): string {
  // Each drawing's gradients and clips need names of their own: several can be on the page at once.
  const id = `pt${made++}`;
  const { skin } = l;
  const [dark, deep, light] = [shade(skin, -0.28), shade(skin, -0.5), shade(skin, 0.16)];
  const w = l.wide ?? 0;
  const j = l.jaw ?? 0;
  const chin = 109 + j * 0.2;
  const veiled = l.head?.kind === 'hijab';
  const [x0, x1] = [33 - w, 95 + w];
  // The jaw, from the left cheek under the chin to the right one; the height it ends at is added by its user.
  const jaw = `Q${x0 - 2 - j * 0.3} ${84 + j * 0.4} ${44 - j} ${98 + j * 0.2}Q54 ${chin} 64 ${chin}Q74 ${chin} ${84 + j} ${98 + j * 0.2}Q${x1 + 2 + j * 0.3} ${84 + j * 0.4} ${x1}`;
  const head = `M${x0} 58${jaw} 58Q95 30 64 30Q33 30 ${x0} 58Z`;
  const pair = (draw: (x: number) => string) => draw(x0 - 1) + draw(x1 + 1);
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><defs>` +
    `<radialGradient id="${id}s" cx=".42" cy=".36" r=".75"><stop offset="0" stop-color="${light}"/><stop offset=".55" stop-color="${skin}"/><stop offset="1" stop-color="${dark}"/></radialGradient>` +
    `<linearGradient id="${id}b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${shade(backdrop, 0.76)}"/><stop offset="1" stop-color="${shade(backdrop, 0.5)}"/></linearGradient>` +
    `<clipPath id="${id}c"><circle cx="64" cy="64" r="64"/></clipPath></defs><g clip-path="url(#${id}c)">` +
    `<path d="M0 0H128V128H0Z" fill="url(#${id}b)"/>` +
    hairBehind(l) +
    top(l) +
    (veiled ? '' : pair((x) => `<ellipse cx="${x}" cy="66" rx="6.5" ry="9" fill="${dark}"/>`)) +
    (l.earrings && !veiled ? pair((x) => `<circle cx="${x}" cy="77" r="3.2" fill="${l.earrings}"/>`) : '') +
    fill(head, `url(#${id}s)`) +
    (veiled ? '' : hairOnHead(l, w)) +
    beard(l, x0, jaw) +
    (mood === 'happy' || l.lashes
      ? `<g fill="#C8553A" opacity=".24"><ellipse cx="43" cy="78" rx="6.5" ry="4"/><ellipse cx="85" cy="78" rx="6.5" ry="4"/></g>`
      : '') +
    eyes(l, mood, id) +
    `<g transform="translate(64) scale(${l.nose ?? 1} 1) translate(-64)">` +
    fill('M59 66Q56 77 54.5 79Q56.5 84 64 83.5Q71.5 84 73.5 79Q72 77 69 66', dark, 'opacity=".35"') +
    line('M55.5 77.5Q53.5 83 60 82.4Q64 85 68 82.4Q74.5 83 72.5 77.5', deep, 1.7, 'opacity=".75"') +
    `<ellipse cx="62.5" cy="75.5" rx="3.4" ry="2.4" fill="${light}" opacity=".8"/></g>` +
    (l.age ? line('M50 80Q46 84 46.5 89M78 80Q82 84 81.5 89', dark, 1.5, `opacity="${l.age}"`) : '') +
    (l.grease ? line('M83 74l7-3M82 78l9-3.5M85 81l5-2', '#2A211C', 2, 'opacity=".55"') : '') +
    moustache(l) +
    mouth(l, mood) +
    (l.glasses ? glasses(l.glasses) : '') +
    headwear(l) +
    '</g></svg>'
  );
}

/** The portrait as an element, hidden from screen readers: the speaker's name is always beside it. */
export function portrait(l: Look, mood: Mood, backdrop: string): SVGSVGElement {
  const doc = new DOMParser().parseFromString(portraitSvg(l, mood, backdrop), 'image/svg+xml');
  const svg = document.importNode(doc.documentElement, true) as unknown as SVGSVGElement;
  svg.setAttribute('aria-hidden', 'true');
  return svg;
}
