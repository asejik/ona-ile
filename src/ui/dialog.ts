/**
 * The notebook-page dialogue card (DESIGN.md §6) and toasts.
 * Opening a card moves focus to its first button and keeps it inside; closing returns it (A-10).
 */
import type { Line, Who } from '../story/content';
import type { Mood } from '../story/looks';
import { portrait } from './portrait';

export interface DialogButton {
  label: string;
  /** 'primary' (keke yellow), 'cta' (green, one per screen) or 'outline'. */
  kind?: 'primary' | 'cta' | 'outline';
  onClick?: () => void;
}

export interface DialogContent {
  who: Who;
  /** How the speaker's portrait looks: calm unless said otherwise. */
  mood?: Mood;
  text: string;
  /** Rows for the detail table: [label, value]. A row marked total is bold. */
  rows?: { label: string; value: string; total?: boolean }[];
  /** Star rating, shown as icons with the count in words, out of 5 unless `outOf` says otherwise. */
  stars?: number;
  outOf?: number;
  note?: string;
  buttons: DialogButton[];
}

export interface Dialogs {
  readonly open: boolean;
  show(content: DialogContent): void;
  /** Shows cards one after another, then calls done. */
  chain(lines: Line[], done?: () => void): void;
  /** A short message while driving. One from a person shows their face: happy if it is good, annoyed if it is bad. */
  toast(text: string, kind?: 'good' | 'bad' | '', ms?: number, who?: Who): void;
}

const TOAST_MOODS: Record<'good' | 'bad' | '', Mood> = { good: 'happy', bad: 'annoyed', '': 'calm' };

const STAR_PATH = 'M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.3 1.3-6.6-4.9-4.6 6.6-.8z';

export function createDialogs(overlay: HTMLElement, toasts: HTMLElement): Dialogs {
  let isOpen = false;
  let restoreFocus: Element | null = null;

  const el = (tag: string, cls?: string, text?: string) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  };

  /** The speaker's portrait, or a notice's symbol. The name beside it is what screen readers get. */
  const face = (who: Who, mood: Mood = 'calm') => {
    if ('look' in who) {
      const drawn = portrait(who.look, mood, who.colour);
      drawn.setAttribute('class', 'portrait');
      return drawn;
    }
    const symbol = el('div', 'face', who.symbol);
    symbol.style.background = who.colour;
    symbol.setAttribute('aria-hidden', 'true');
    return symbol;
  };

  const close = () => {
    isOpen = false;
    overlay.hidden = true;
    overlay.replaceChildren();
    if (restoreFocus instanceof HTMLElement) restoreFocus.focus({ preventScroll: true });
  };

  const api: Dialogs = {
    get open() {
      return isOpen;
    },
    show(c) {
      restoreFocus = document.activeElement;
      isOpen = true;
      const card = el('div', 'card dialog-card');
      card.setAttribute('role', 'dialog');
      card.setAttribute('aria-modal', 'true');
      card.setAttribute('aria-labelledby', 'dlgName');
      const who = el('div', 'who');
      const names = el('div');
      const nm = el('div', 'nm', c.who.name);
      nm.id = 'dlgName';
      names.append(nm, el('div', 'rl', c.who.role));
      who.append(face(c.who, c.mood), names);
      card.append(who, el('p', 'say', c.text));
      if (c.stars) {
        const outOf = c.outOf ?? 5;
        const stars = el('div', 'stars');
        stars.setAttribute('aria-label', `${c.stars} of ${outOf} stars`);
        for (let i = 0; i < outOf; i++) {
          const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
          svg.setAttribute('viewBox', '0 0 24 24');
          svg.setAttribute('aria-hidden', 'true');
          const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
          path.setAttribute('d', STAR_PATH);
          if (i >= c.stars) svg.classList.add('off');
          svg.append(path);
          stars.append(svg);
        }
        stars.append(el('span', 'stars-text', `${c.stars} of ${outOf} stars`));
        card.append(stars);
      }
      if (c.rows?.length) {
        const table = el('table', 'rows');
        for (const r of c.rows) {
          const tr = el('tr', r.total ? 'total' : '');
          tr.append(el('td', '', r.label), el('td', '', r.value));
          table.append(tr);
        }
        card.append(table);
      }
      if (c.note) card.append(el('p', 'note', c.note));
      const btns = el('div', 'btns');
      const buttons = c.buttons.map((b) => {
        const button = el('button', `btn${b.kind && b.kind !== 'primary' ? ` ${b.kind}` : ''}`, b.label);
        button.addEventListener('click', () => {
          close();
          b.onClick?.();
        });
        return button;
      });
      btns.append(...buttons);
      card.append(btns);
      // Keep keyboard focus inside the card.
      card.addEventListener('keydown', (e) => {
        if (e.key !== 'Tab' || buttons.length < 2) return;
        const first = buttons[0]!;
        const last = buttons[buttons.length - 1]!;
        if (e.shiftKey && document.activeElement === first) {
          last.focus();
          e.preventDefault();
        } else if (!e.shiftKey && document.activeElement === last) {
          first.focus();
          e.preventDefault();
        }
      });
      overlay.replaceChildren(card);
      overlay.hidden = false;
      // Keyboard players land on the first button (A-10); on touch screens the ring would only be noise.
      if (!window.matchMedia('(pointer: coarse)').matches) buttons[0]?.focus({ preventScroll: true });
    },
    chain(lines, done) {
      const next = (i: number) => {
        const line = lines[i];
        if (!line) return done?.();
        api.show({
          who: line.who,
          text: line.text,
          ...(line.mood ? { mood: line.mood } : {}),
          buttons: [{ label: i < lines.length - 1 ? 'Next' : 'OK', onClick: () => next(i + 1) }],
        });
      };
      next(0);
    },
    toast(text, kind = '', ms = 2600, who) {
      while (toasts.children.length >= 2) toasts.firstChild?.remove();
      const t = el('div', `toast ${kind}`);
      const words = el('div');
      if (who) {
        t.append(face(who, TOAST_MOODS[kind]));
        words.append(el('b', '', `${who.name}: `));
      }
      words.append(document.createTextNode(text));
      t.append(words);
      toasts.append(t);
      setTimeout(() => t.remove(), ms);
    },
  };
  return api;
}
