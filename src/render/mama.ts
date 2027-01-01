/** Mama in 3D (M5): the figure `npm run mama` sculpts (tools/sculpt/mama.ts). Her hands stay folded. */
import mamaUrl from './mama.bin?url';
import { loadPerson, type PersonView } from './person';

export const loadMama = (): Promise<PersonView> =>
  loadPerson(mamaUrl, {
    name: 'mama',
    // She is sculpted with a small smile. She has no laughing face yet.
    faces: { sad: 'sad', annoyed: 'annoyed' },
    lids: { sad: 0.16, annoyed: 0.28 },
    ahead: 1.3,
  });
