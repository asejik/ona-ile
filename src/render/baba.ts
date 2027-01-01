/** Baba in 3D (M5): the figure `npm run baba` sculpts (tools/sculpt/baba.ts). He waves as the scene begins. */
import babaUrl from './baba.bin?url';
import { loadPerson, type PersonView } from './person';

/** How his right arm turns, in radians: hanging, and raised to wave. He is sculpted half way between the two. */
const REST = { arm: 0.55, forearm: 0.62, twist: 0.5 };
const RAISED = { arm: -0.45, forearm: -1.05, twist: 0 };
/** He waves from and until these many seconds into the scene, this fast and this far. */
const WAVE = { from: 0.5, until: 3.6, speed: 9, reach: 0.26 };

const smooth = (t: number) => {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
};

export const loadBaba = (): Promise<PersonView> =>
  loadPerson(babaUrl, {
    name: 'baba',
    // He is sculpted smiling. He has no annoyed face yet: he is calm instead.
    faces: { calm: 'calm', annoyed: 'calm', sad: 'sad' },
    lids: { sad: 0.16 },
    own: (bone) => {
      const [arm, forearm] = [bone('arm'), bone('forearm')];
      return (time) => {
        const up = smooth((time - WAVE.from) / 0.6) * smooth((WAVE.until - time) / 0.8);
        const between = (key: keyof typeof REST) => REST[key] + (RAISED[key] - REST[key]) * up;
        arm.rotation.z = between('arm') + Math.sin(time * 1.6 - 0.4) * 0.012;
        forearm.rotation.z = between('forearm') + Math.sin(time * WAVE.speed) * WAVE.reach * up;
        forearm.rotation.y = between('twist');
      };
    },
  });
