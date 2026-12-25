/**
 * Klondike rules engine. Pure functions over an immutable-by-convention state.
 * Nothing here touches the DOM, so the solver, the worker and the tests share it.
 */
import { Card, isRed, rankOf, shuffledDeck, suitOf } from './cards';

export type DrawCount = 1 | 3;
export type PileId =
  | 'stock'
  | 'waste'
  | 'f0' | 'f1' | 'f2' | 'f3'
  | 'c0' | 'c1' | 'c2' | 'c3'
  | 't0' | 't1' | 't2' | 't3' | 't4' | 't5' | 't6' | 't7';

export const FOUNDATIONS: PileId[] = ['f0', 'f1', 'f2', 'f3'];
export const TABLEAU: PileId[] = ['t0', 't1', 't2', 't3', 't4', 't5', 't6'];
export const ALL_PILES: PileId[] = ['stock', 'waste', ...FOUNDATIONS, ...TABLEAU];

export interface KState {
  seed: number;
  drawCount: DrawCount;
  stock: Card[]; // top of pile = last element
  waste: Card[];
  /** How many cards on top of the waste are fanned out (draw-3 shows up to 3). */
  wasteFan: number;
  foundations: Card[][];
  tableau: Card[][];
  /** Number of face-down cards at the bottom of each tableau column. */
  down: number[];
  score: number;
  moves: number;
  recycles: number;
  /** Free cells, in the games that have them: each holds one card or none. */
  cells?: Card[][];
}

export type Move =
  | { kind: 'move'; from: PileId; to: PileId; count: number }
  | { kind: 'draw' }
  | { kind: 'recycle' };

export const SCORE = {
  wasteToTableau: 5,
  toFoundation: 10,
  reveal: 5,
  foundationToTableau: -15,
  recycleDraw1: -100,
  recycleDraw3: -20,
};

export function deal(seed: number, drawCount: DrawCount): KState {
  const deck = shuffledDeck(seed);
  const tableau: Card[][] = [];
  const down: number[] = [];
  let k = 0;
  for (let col = 0; col < 7; col++) {
    tableau.push(deck.slice(k, k + col + 1));
    k += col + 1;
    down.push(col);
  }
  return {
    seed,
    drawCount,
    stock: deck.slice(k),
    waste: [],
    wasteFan: 0,
    foundations: [[], [], [], []],
    tableau,
    down,
    score: 0,
    moves: 0,
    recycles: 0,
  };
}

export function cloneState(s: KState): KState {
  return {
    ...s,
    stock: s.stock.slice(),
    waste: s.waste.slice(),
    foundations: s.foundations.map((f) => f.slice()),
    tableau: s.tableau.map((t) => t.slice()),
    down: s.down.slice(),
    ...(s.cells ? { cells: s.cells.map((c) => c.slice()) } : {}),
  };
}

export const isFoundation = (p: PileId): boolean => p[0] === 'f';
export const isTableau = (p: PileId): boolean => p[0] === 't';
export const pileIndex = (p: PileId): number => Number(p.slice(1));

export function pileCards(s: KState, p: PileId): Card[] {
  if (p === 'stock') return s.stock;
  if (p === 'waste') return s.waste;
  if (isFoundation(p)) return s.foundations[pileIndex(p)];
  if (p[0] === 'c') return s.cells![pileIndex(p)];
  return s.tableau[pileIndex(p)];
}

/** Can the card at `index` of pile `from` (and everything above it) be picked up? */
export function canPickUp(s: KState, from: PileId, index: number): boolean {
  const cards = pileCards(s, from);
  if (index < 0 || index >= cards.length) return false;
  if (from === 'stock') return false;
  if (from === 'waste' || isFoundation(from)) return index === cards.length - 1;
  const col = pileIndex(from);
  if (index < s.down[col]) return false;
  // Face-up tableau runs are always valid sequences by construction, but verify anyway.
  for (let i = index; i < cards.length - 1; i++) {
    if (!stacksOnTableau(cards[i + 1], cards[i])) return false;
  }
  return true;
}

/** Does `card` go on top of `target` in the tableau (alternate colour, one lower)? */
export const stacksOnTableau = (card: Card, target: Card): boolean =>
  isRed(card) !== isRed(target) && rankOf(card) === rankOf(target) - 1;

export function canDrop(s: KState, moving: Card[], to: PileId): boolean {
  if (moving.length === 0) return false;
  const first = moving[0];
  if (isFoundation(to)) {
    if (moving.length !== 1) return false;
    const f = s.foundations[pileIndex(to)];
    if (f.length === 0) return rankOf(first) === 1;
    const top = f[f.length - 1];
    return suitOf(top) === suitOf(first) && rankOf(first) === rankOf(top) + 1;
  }
  if (isTableau(to)) {
    const t = s.tableau[pileIndex(to)];
    if (t.length === 0) return rankOf(first) === 13;
    return stacksOnTableau(first, t[t.length - 1]);
  }
  return false;
}

export function isLegal(s: KState, m: Move): boolean {
  if (m.kind === 'draw') return s.stock.length > 0;
  if (m.kind === 'recycle') return s.stock.length === 0 && s.waste.length > 0;
  if (m.from === m.to) return false;
  const src = pileCards(s, m.from);
  const index = src.length - m.count;
  if (!canPickUp(s, m.from, index)) return false;
  return canDrop(s, src.slice(index), m.to);
}

/** Apply a move, returning a new state. Assumes legality (call isLegal first for user input). */
export function applyMove(s0: KState, m: Move): KState {
  const s = cloneState(s0);
  s.moves++;
  if (m.kind === 'draw') {
    const n = Math.min(s.drawCount, s.stock.length);
    for (let i = 0; i < n; i++) s.waste.push(s.stock.pop()!);
    s.wasteFan = n;
    return s;
  }
  if (m.kind === 'recycle') {
    s.stock = s.waste.reverse();
    s.waste = [];
    s.wasteFan = 0;
    s.recycles++;
    s.score = Math.max(0, s.score + (s.drawCount === 1 ? SCORE.recycleDraw1 : SCORE.recycleDraw3));
    return s;
  }
  const src = pileCards(s, m.from);
  const moving = src.splice(src.length - m.count, m.count);
  pileCards(s, m.to).push(...moving);

  if (m.from === 'waste') {
    s.wasteFan = s.waste.length === 0 ? 0 : Math.max(1, s.wasteFan - 1);
    s.score += isFoundation(m.to) ? SCORE.toFoundation : SCORE.wasteToTableau;
  } else if (isTableau(m.from)) {
    if (isFoundation(m.to)) s.score += SCORE.toFoundation;
    const col = pileIndex(m.from);
    if (s.down[col] > 0 && s.down[col] >= s.tableau[col].length) {
      s.down[col] = s.tableau[col].length - 1;
      s.score += SCORE.reveal;
    }
  } else if (isFoundation(m.from)) {
    s.score = Math.max(0, s.score + SCORE.foundationToTableau);
  }
  return s;
}

export const isWon = (s: KState): boolean => s.foundations.every((f) => f.length === 13);

/** Everything is face up and the talon is empty: the rest is mechanical. */
export const canAutoComplete = (s: KState): boolean =>
  !isWon(s) && s.stock.length === 0 && s.waste.length === 0 && s.down.every((d) => d === 0);

/** Foundation slot a single card could go to, or null. Prefers the slot already holding its suit. */
export function foundationTarget(s: KState, card: Card): PileId | null {
  let emptySlot: PileId | null = null;
  for (const f of FOUNDATIONS) {
    const pile = s.foundations[pileIndex(f)];
    if (pile.length === 0) {
      if (emptySlot === null && rankOf(card) === 1) emptySlot = f;
      continue;
    }
    if (canDrop(s, [card], f)) return f;
  }
  return emptySlot;
}

/** Every legal move. Leaves out pointless shuffles unless asked for them. */
export function legalMoves(s: KState, includePointless = false): Move[] {
  const out: Move[] = [];
  const sources: PileId[] = ['waste', ...TABLEAU, ...FOUNDATIONS];
  for (const from of sources) {
    const cards = pileCards(s, from);
    if (cards.length === 0) continue;
    const minIndex = isTableau(from) ? s.down[pileIndex(from)] : cards.length - 1;
    for (let i = cards.length - 1; i >= minIndex; i--) {
      const count = cards.length - i;
      if (!canPickUp(s, from, i)) break;
      for (const to of [...FOUNDATIONS, ...TABLEAU]) {
        if (to === from) continue;
        if (isFoundation(from) && isFoundation(to)) continue;
        const m: Move = { kind: 'move', from, to, count };
        if (isLegal(s, m) && (includePointless || !isPointless(s, m))) out.push(m);
      }
    }
  }
  if (s.stock.length > 0) out.push({ kind: 'draw' });
  else if (s.waste.length > 0) out.push({ kind: 'recycle' });
  return out;
}

/** Moves that are legal but never help: a king (with no cards under it) hopping between empty columns. */
function isPointless(s: KState, m: Move & { kind: 'move' }): boolean {
  if (!isTableau(m.from) || !isTableau(m.to)) return false;
  const src = s.tableau[pileIndex(m.from)];
  const index = src.length - m.count;
  const dst = s.tableau[pileIndex(m.to)];
  if (dst.length === 0 && index === 0) return true;
  // Moving a run onto an identical-looking spot, unless that frees a card for the foundations.
  if (index > s.down[pileIndex(m.from)]) {
    const under = src[index - 1];
    if (foundationTarget(s, under)) return false;
    const top = dst[dst.length - 1];
    if (dst.length > 0 && rankOf(under) === rankOf(top) && isRed(under) === isRed(top)) return true;
  }
  return false;
}

/**
 * Best destination for a tap on a card: foundation first (single cards), then the tableau
 * spot that does the most good. Returns null when the card can't go anywhere.
 */
export function bestMoveFor(s: KState, from: PileId, index: number): Move | null {
  const cards = pileCards(s, from);
  if (!canPickUp(s, from, index)) return null;
  const count = cards.length - index;
  const moving = cards.slice(index);
  if (count === 1 && !isFoundation(from)) {
    const f = foundationTarget(s, moving[0]);
    if (f) return { kind: 'move', from, to: f, count: 1 };
  }
  let best: Move | null = null;
  let bestScore = -Infinity;
  for (const to of TABLEAU) {
    if (to === from || !canDrop(s, moving, to)) continue;
    const m: Move = { kind: 'move', from, to, count };
    if (isPointless(s, m)) continue;
    const dst = s.tableau[pileIndex(to)];
    let score = 0;
    if (dst.length > 0) score += 10; // prefer building over spending an empty column
    if (isTableau(from) && index > 0 && index === s.down[pileIndex(from)]) score += 20; // reveals a card
    if (isTableau(from) && index === 0) score += 5; // frees a column
    score -= pileIndex(to) * 0.01; // stable left-to-right tiebreak
    if (score > bestScore) {
      bestScore = score;
      best = m;
    }
  }
  return best;
}

/**
 * A foundation move that can never hurt: aces and twos always, otherwise only when both
 * opposite-colour foundations are high enough that nothing could still need this card.
 */
export function safeAutoplay(s: KState): Move | null {
  const level = [0, 0, 0, 0];
  for (const f of s.foundations) if (f.length) level[suitOf(f[0])] = f.length;
  const safe = (c: Card): boolean => {
    const r = rankOf(c);
    if (r <= 2) return true;
    const red = isRed(c);
    const opp = red ? [level[0], level[3]] : [level[1], level[2]];
    return opp[0] >= r - 1 && opp[1] >= r - 1;
  };
  const tryFrom = (from: PileId): Move | null => {
    const cards = pileCards(s, from);
    if (!cards.length) return null;
    const c = cards[cards.length - 1];
    if (!safe(c)) return null;
    const to = foundationTarget(s, c);
    return to ? { kind: 'move', from, to, count: 1 } : null;
  };
  for (const from of ['waste', ...TABLEAU] as PileId[]) {
    const m = tryFrom(from);
    if (m) return m;
  }
  return null;
}

/** Next move for auto-complete: lowest available card to its foundation. */
export function autoCompleteStep(s: KState): Move | null {
  let best: Move | null = null;
  let bestRank = 99;
  for (const from of TABLEAU) {
    const cards = pileCards(s, from);
    if (!cards.length) continue;
    const c = cards[cards.length - 1];
    const to = foundationTarget(s, c);
    if (to && rankOf(c) < bestRank) {
      bestRank = rankOf(c);
      best = { kind: 'move', from, to, count: 1 };
    }
  }
  return best;
}

/** Cards the player could ever bring to the top of the waste by cycling the talon. */
export function reachableTalon(s: KState): Card[] {
  if (s.drawCount === 1) return [...s.waste, ...s.stock];
  const out = new Set<Card>();
  if (s.waste.length) out.add(s.waste[s.waste.length - 1]);
  const st = s.stock.slice();
  const wa = s.waste.slice();
  const total = st.length + wa.length;
  for (let step = 0; step < 3 * Math.ceil(total / 3) + 6 && total > 0; step++) {
    if (st.length) {
      const k = Math.min(3, st.length);
      for (let i = 0; i < k; i++) wa.push(st.pop()!);
      out.add(wa[wa.length - 1]);
    } else {
      while (wa.length) st.push(wa.pop()!);
    }
  }
  return [...out];
}

/**
 * True when no sequence of moves can make progress. Progress means turning a card face up,
 * bringing a talon card into play, or getting more cards onto the foundations.
 *
 * Moves that merely rearrange (runs between columns, foundation cards coming back down) can
 * set up progress several steps later, so this searches through them rather than judging the
 * position by its immediate moves. If the search gets too big it says "not stuck": telling
 * someone a live game is dead is the worse mistake.
 */
export function isStuck(s0: KState, maxStates = 400): boolean {
  if (isWon(s0)) return false;
  const talon = reachableTalon(s0);
  const total = (s: KState) => s.foundations.reduce((n, f) => n + f.length, 0);
  const goal = total(s0);
  const key = (s: KState) => s.tableau.map((t) => t.join()).sort().join('|');
  const seen = new Set([key(s0)]);
  const queue = [s0];
  for (let q = 0; q < queue.length; q++) {
    const s = queue[q];
    if (talon.some((c) => foundationTarget(s, c) !== null || TABLEAU.some((t) => canDrop(s, [c], t)))) return false;
    for (const m of legalMoves(s, true)) {
      if (m.kind !== 'move' || m.from === 'waste') continue;
      if (isTableau(m.from)) {
        const col = pileIndex(m.from);
        if (s.down[col] > 0 && s.tableau[col].length - m.count === s.down[col]) return false;
      }
      const next = applyMove(s, m);
      if (total(next) > goal) return false;
      const k = key(next);
      if (seen.has(k)) continue;
      if (seen.size >= maxStates) return false;
      seen.add(k);
      queue.push(next);
    }
  }
  return true;
}
