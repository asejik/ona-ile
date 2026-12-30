/**
 * The big direction board on screen (Stage 1). On a phone, Today's page covers the board over the road just where
 * it could be read, so while the keke comes up to one, the same board stands in the street banner's place.
 */
import type { ApproachBoard } from '../world/approach';

const ARROW = 'M12 2l8 9h-5v11H9V11H4z';

/** To the nearest eighth of a turn, 0 straight on and left above 0, as the board over the road draws it. */
const word = (turn: number) => {
  const eighth = Math.round(turn / 45);
  return eighth === 0 ? 'straight on' : eighth > 0 ? 'left' : 'right';
};

/** Shows `board` in `root`, or hides it. Cheap to call often: nothing changes until the board does. */
export function createRoadBoard(root: HTMLElement): (board: ApproachBoard | null) => void {
  let shown: ApproachBoard | null = null;
  return (board) => {
    root.hidden = !board;
    if (!board || board === shown) return;
    shown = board;
    root.replaceChildren(
      ...board.rows.map(([name, turn]) => {
        const row = document.createElement('li');
        row.setAttribute('aria-label', `${name}, ${word(turn)}`);
        row.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ARROW}" /></svg><span></span>`;
        row.querySelector('svg')!.style.transform = `rotate(${-45 * Math.round(turn / 45)}deg)`;
        row.querySelector('span')!.textContent = name;
        return row;
      }),
    );
  };
}
