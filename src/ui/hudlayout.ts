/**
 * Keeps the top of the HUD readable at every text size (ACC-2). Larger text makes Today's page taller,
 * and the warden chip and the street banner, placed for normal text, would land on it. Each element is
 * pushed down, if needed, until it clears every visible element listed before it.
 */
const GAP = 6;

const overlaps = (a: DOMRect, b: DOMRect) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom + GAP && b.top < a.bottom;

/** `order`: the elements from the top down; earlier ones stay put, later ones move clear of them. */
export function stackHud(order: HTMLElement[]): void {
  const placed: DOMRect[] = [];
  for (const el of order) {
    el.style.marginTop = '';
    if (el.hidden || el.offsetParent === null) continue;
    const r = el.getBoundingClientRect();
    // Moving below one element can land on another, so keep going until it clears them all.
    let top = r.top;
    for (let moved = true, guard = 0; moved && guard < placed.length + 1; guard++) {
      moved = false;
      const at = new DOMRect(r.left, top, r.width, r.height);
      for (const p of placed) {
        if (overlaps(at, p)) {
          top = p.bottom + GAP;
          moved = true;
          break;
        }
      }
    }
    if (top > r.top) el.style.marginTop = `${top - r.top}px`;
    placed.push(new DOMRect(r.left, top, r.width, r.height));
  }
}

/** Hides `el` while a visible element of `others` lies on it: the first-run hint makes way for the rest. */
export function giveWay(el: HTMLElement, others: HTMLElement[]): void {
  const r = el.getBoundingClientRect();
  const covered = others.some((o) => {
    const b = o.getBoundingClientRect();
    // Hidden elements and an empty message list have no height.
    return b.height > 0 && overlaps(r, b);
  });
  el.classList.toggle('waiting', covered);
}

/**
 * On phones the stylesheet limits the height of Today's page (DESIGN §4). Its lines marked
 * `data-fold` are left out one by one, lowest number first, until the rest fit. Without a limit nothing is.
 */
export function foldPage(page: HTMLElement): void {
  const lines = [...page.querySelectorAll<HTMLElement>('[data-fold]')].sort(
    (a, b) => Number(a.dataset.fold) - Number(b.dataset.fold),
  );
  for (const l of lines) l.classList.remove('folded');
  for (const l of lines) {
    if (page.scrollHeight <= page.clientHeight) return;
    l.classList.add('folded');
  }
}
