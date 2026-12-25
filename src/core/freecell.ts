/** FreeCell: every card in view, four cells to park cards in, and almost every deal winnable. */
import { Card, isRed, rankOf, shuffledDeck, suitOf } from './cards';
import {
  DrawCount, FOUNDATIONS, KState, Move, PileId, canDrop as klondikeDrop, cloneState, foundationTarget, isFoundation, isTableau, isWon,
  pileCards, stacksOnTableau,
} from './klondike';

export const CELLS: PileId[] = ['c0', 'c1', 'c2', 'c3'];
export const COLUMNS: PileId[] = ['t0', 't1', 't2', 't3', 't4', 't5', 't6', 't7'];
export const PILES: PileId[] = [...CELLS, ...FOUNDATIONS, ...COLUMNS];
const isCell = (p: PileId): boolean => p[0] === 'c';

export function deal(seed: number, _drawCount: DrawCount = 1): KState {
  const tableau: Card[][] = COLUMNS.map(() => []);
  shuffledDeck(seed).forEach((c, i) => tableau[i % 8].push(c));
  return {
    seed, drawCount: 1, stock: [], waste: [], wasteFan: 0, foundations: [[], [], [], []],
    tableau, down: COLUMNS.map(() => 0), score: 0, moves: 0, recycles: 0, cells: CELLS.map(() => []),
  };
}

/**
 * The longest run that can move at once. A run is really moved one card at a time through the
 * free cells and empty columns, so the room available sets the limit.
 */
export function runLimit(s: KState, toEmptyColumn: boolean): number {
  const cells = s.cells!.filter((c) => !c.length).length;
  const empty = s.tableau.filter((t) => !t.length).length - (toEmptyColumn ? 1 : 0);
  return (cells + 1) * 2 ** empty;
}

export function canPickUp(s: KState, from: PileId, index: number): boolean {
  const cards = pileCards(s, from);
  if (index < 0 || index >= cards.length) return false;
  if (!isTableau(from)) return index === cards.length - 1;
  for (let i = index; i < cards.length - 1; i++) if (!stacksOnTableau(cards[i + 1], cards[i])) return false;
  return true;
}

export function canDrop(s: KState, moving: Card[], to: PileId): boolean {
  if (!moving.length) return false;
  if (isFoundation(to)) return klondikeDrop(s, moving, to);
  const pile = pileCards(s, to);
  if (isCell(to)) return moving.length === 1 && !pile.length;
  if (moving.length > runLimit(s, !pile.length)) return false;
  return !pile.length || stacksOnTableau(moving[0], pile[pile.length - 1]);
}

export function isLegal(s: KState, m: Move): boolean {
  if (m.kind !== 'move' || m.from === m.to) return false;
  const src = pileCards(s, m.from);
  const index = src.length - m.count;
  return canPickUp(s, m.from, index) && canDrop(s, src.slice(index), m.to);
}

export function applyMove(s0: KState, m: Move): KState {
  const s = cloneState(s0);
  if (m.kind !== 'move') return s;
  s.moves++;
  const src = pileCards(s, m.from);
  pileCards(s, m.to).push(...src.splice(src.length - m.count, m.count));
  return s;
}

/** Every legal move worth considering: equal destinations (cells, empty columns) are offered once. */
export function legalMoves(s: KState): Move[] {
  const out: Move[] = [];
  const cell = CELLS.find((c) => !pileCards(s, c).length);
  const gap = COLUMNS.find((c) => !pileCards(s, c).length);
  for (const from of [...COLUMNS, ...CELLS]) {
    const cards = pileCards(s, from);
    for (let i = cards.length - 1; i >= 0 && canPickUp(s, from, i); i--) {
      const count = cards.length - i;
      if (count === 1) {
        const f = foundationTarget(s, cards[i]);
        if (f) out.push({ kind: 'move', from, to: f, count });
      }
      for (const to of COLUMNS) {
        if (to === from || !canDrop(s, cards.slice(i), to)) continue;
        if (!pileCards(s, to).length && (to !== gap || (i === 0 && isTableau(from)))) continue;
        out.push({ kind: 'move', from, to, count });
      }
      if (count === 1 && cell && isTableau(from)) out.push({ kind: 'move', from, to: cell, count });
    }
  }
  return out;
}

/** Best spot for a tapped card or run: up, then onto another card, then an empty column, then a cell. */
export function bestMoveFor(s: KState, from: PileId, index: number): Move | null {
  if (!canPickUp(s, from, index)) return null;
  const cards = pileCards(s, from).slice(index);
  const count = cards.length;
  if (count === 1 && !isFoundation(from)) {
    const f = foundationTarget(s, cards[0]);
    if (f) return { kind: 'move', from, to: f, count };
  }
  const fits = COLUMNS.filter((t) => t !== from && canDrop(s, cards, t));
  const onto = fits.find((t) => pileCards(s, t).length);
  if (onto) return { kind: 'move', from, to: onto, count };
  if (isFoundation(from)) return null;
  const gap = fits.find((t) => !pileCards(s, t).length);
  if (gap && !(isTableau(from) && index === 0)) return { kind: 'move', from, to: gap, count };
  const cell = CELLS.find((c) => canDrop(s, cards, c));
  return cell && isTableau(from) ? { kind: 'move', from, to: cell, count } : null;
}

const tops = (s: KState): { from: PileId; card: Card }[] =>
  [...CELLS, ...COLUMNS].flatMap((from) => {
    const p = pileCards(s, from);
    return p.length ? [{ from, card: p[p.length - 1] }] : [];
  });

/** A foundation move nothing in play could regret. */
export function safeAutoplay(s: KState): Move | null {
  const level = [0, 0, 0, 0];
  for (const f of s.foundations) if (f.length) level[suitOf(f[0])] = f.length;
  for (const { from, card } of tops(s)) {
    const r = rankOf(card);
    const [a, b] = isRed(card) ? [level[0], level[3]] : [level[1], level[2]];
    if (r > 2 && (a < r - 1 || b < r - 1)) continue;
    const to = foundationTarget(s, card);
    if (to) return { kind: 'move', from, to, count: 1 };
  }
  return null;
}

/** Nothing left to untangle: no card in any column lies on top of a lower one. */
export const canAutoComplete = (s: KState): boolean =>
  !isWon(s) && s.tableau.every((t) => t.every((c, i) => i === 0 || rankOf(c) <= rankOf(t[i - 1])));

export function autoCompleteStep(s: KState): Move | null {
  const up = tops(s).sort((a, b) => rankOf(a.card) - rankOf(b.card));
  for (const { from, card } of up) {
    const to = foundationTarget(s, card);
    if (to) return { kind: 'move', from, to, count: 1 };
  }
  return null;
}

export const isStuck = (s: KState): boolean => !isWon(s) && legalMoves(s).length === 0;
