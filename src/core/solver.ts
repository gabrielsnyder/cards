/**
 * Depth-first Klondike solver with transposition table and move pruning.
 *
 * Used for two things: proving a deal is winnable before it is shown, and finding
 * genuine hints (the first move of an actual winning line) from any position.
 * The pruning is aggressive, so "not found" never proves a position is lost;
 * only "solved" is a guarantee.
 */
import { Card, isRed, rankOf, suitOf } from './cards';
import {
  DrawCount,
  KState,
  Move,
  PileId,
  TABLEAU,
  applyMove,
  foundationTarget,
} from './klondike';

interface SState {
  t: Card[][];
  down: number[];
  f: number[]; // foundation level by suit
  stock: Card[];
  waste: Card[];
}

/** One solver step: optional talon cycling, then a move. 'F' means "its foundation". */
interface Step {
  pre: string; // sequence of 'd' (draw) and 'r' (recycle)
  from: 'waste' | number | 'F';
  fromSuit?: number; // when from === 'F'
  to: 'F' | number;
  count: number;
}

export type SolveStatus = 'solved' | 'exhausted' | 'limit';
export interface SolveResult {
  status: SolveStatus;
  moves: Move[]; // engine moves (draws/recycles expanded) when solved
  nodes: number;
}

const LIMIT = Symbol('limit');

function fromK(k: KState): SState {
  const f = [0, 0, 0, 0];
  for (const pile of k.foundations) if (pile.length) f[suitOf(pile[0])] = pile.length;
  return {
    t: k.tableau.map((c) => c.slice()),
    down: k.down.slice(),
    f,
    stock: k.stock.slice(),
    waste: k.waste.slice(),
  };
}

const clone = (s: SState): SState => ({
  t: s.t.map((c) => c.slice()),
  down: s.down.slice(),
  f: s.f.slice(),
  stock: s.stock.slice(),
  waste: s.waste.slice(),
});

const fits = (s: SState, c: Card): boolean => s.f[suitOf(c)] === rankOf(c) - 1;
const stacks = (card: Card, target: Card): boolean =>
  isRed(card) !== isRed(target) && rankOf(card) === rankOf(target) - 1;

function reveal(s: SState, col: number): void {
  if (s.down[col] > 0 && s.down[col] >= s.t[col].length) s.down[col] = s.t[col].length - 1;
}

interface TalonOption {
  card: Card;
  stock: Card[];
  waste: Card[];
  pre: string;
}

/** Every card reachable from the talon by cycling, with the talon state at that moment. */
function talonOptions(s: SState, n: DrawCount): TalonOption[] {
  const out: TalonOption[] = [];
  const seen = new Set<Card>();
  if (s.waste.length) {
    const c = s.waste[s.waste.length - 1];
    out.push({ card: c, stock: s.stock, waste: s.waste, pre: '' });
    seen.add(c);
  }
  const total = s.stock.length + s.waste.length;
  if (total === 0) return out;
  const st = s.stock.slice();
  const wa = s.waste.slice();
  let pre = '';
  const maxSteps = 3 * Math.ceil(total / n) + 6;
  for (let step = 0; step < maxSteps; step++) {
    if (st.length) {
      const k = Math.min(n, st.length);
      for (let i = 0; i < k; i++) wa.push(st.pop()!);
      pre += 'd';
    } else {
      if (!wa.length) break;
      while (wa.length) st.push(wa.pop()!);
      pre += 'r';
      continue;
    }
    if (st.length === s.stock.length && wa.length === s.waste.length) break; // full cycle
    const c = wa[wa.length - 1];
    if (!seen.has(c)) {
      seen.add(c);
      out.push({ card: c, stock: st.slice(), waste: wa.slice(), pre });
    }
  }
  return out;
}

function hash(s: SState, n: DrawCount): string {
  const cols = s.t.map((c, i) => String.fromCharCode(65 + s.down[i]) + String.fromCharCode(...c.map((x) => x + 48)));
  cols.sort();
  // Talon card order is invariant under cycling; with draw-1 every card is reachable,
  // so the pointer is irrelevant. With draw-3 the pointer changes what is reachable.
  const talon = String.fromCharCode(...s.waste.map((x) => x + 48)) + '/' + String.fromCharCode(...s.stock.map((x) => x + 48));
  const tkey = n === 1 ? String.fromCharCode(...[...s.waste, ...s.stock.slice().reverse()].map((x) => x + 48)) : talon;
  return s.f.join(',') + '|' + cols.join('.') + '|' + tkey;
}

/** Apply foundation moves that can never hurt; records them as steps. */
function applySafe(s: SState, steps: Step[]): void {
  let moved = true;
  while (moved) {
    moved = false;
    const safe = (c: Card): boolean => {
      const r = rankOf(c);
      if (!fits(s, c)) return false;
      if (r <= 2) return true;
      const opp = isRed(c) ? [s.f[0], s.f[3]] : [s.f[1], s.f[2]];
      return opp[0] >= r - 1 && opp[1] >= r - 1;
    };
    for (let i = 0; i < 7; i++) {
      const col = s.t[i];
      if (!col.length) continue;
      const c = col[col.length - 1];
      if (safe(c)) {
        col.pop();
        s.f[suitOf(c)]++;
        reveal(s, i);
        steps.push({ pre: '', from: i, to: 'F', count: 1 });
        moved = true;
      }
    }
    if (s.waste.length) {
      const c = s.waste[s.waste.length - 1];
      if (safe(c)) {
        s.waste.pop();
        s.f[suitOf(c)]++;
        steps.push({ pre: '', from: 'waste', to: 'F', count: 1 });
        moved = true;
      }
    }
  }
}

function applyStep(s0: SState, st: Step, talon?: TalonOption): SState {
  const s = clone(s0);
  if (talon) {
    s.stock = talon.stock.slice();
    s.waste = talon.waste.slice();
  }
  let moving: Card[];
  if (st.from === 'waste') moving = [s.waste.pop()!];
  else if (st.from === 'F') {
    const suit = st.fromSuit!;
    moving = [suit * 13 + s.f[suit] - 1];
    s.f[suit]--;
  } else {
    const col = s.t[st.from];
    moving = col.splice(col.length - st.count, st.count);
    reveal(s, st.from);
  }
  if (st.to === 'F') s.f[suitOf(moving[0])]++;
  else s.t[st.to].push(...moving);
  return s;
}

interface Candidate {
  step: Step;
  talon?: TalonOption;
  priority: number;
}

function generate(s: SState, n: DrawCount): Candidate[] {
  const out: Candidate[] = [];
  const firstEmpty = s.t.findIndex((c) => c.length === 0);

  // Tableau tops to foundation.
  for (let i = 0; i < 7; i++) {
    const col = s.t[i];
    if (!col.length) continue;
    const c = col[col.length - 1];
    if (fits(s, c)) {
      const reveals = col.length - 1 === s.down[i] && s.down[i] > 0;
      out.push({ step: { pre: '', from: i, to: 'F', count: 1 }, priority: reveals ? 100 : 80 });
    }
  }

  // Tableau to tableau.
  for (let i = 0; i < 7; i++) {
    const col = s.t[i];
    if (!col.length) continue;
    for (let idx = s.down[i]; idx < col.length; idx++) {
      const card = col[idx];
      const count = col.length - idx;
      const whole = idx === s.down[i];
      let useful = false;
      let priority = 0;
      if (whole) {
        if (s.down[i] > 0) {
          useful = true;
          priority = 70 + s.down[i];
        } else {
          // Whole column with nothing under it: only worth it when it lands on a card, emptying the column.
          useful = true;
          priority = 20;
        }
      } else if (fits(s, col[idx - 1])) {
        useful = true; // exposes a card that goes straight up
        priority = 60;
      }
      if (!useful) continue;
      for (let j = 0; j < 7; j++) {
        if (j === i) continue;
        const dst = s.t[j];
        if (dst.length === 0) {
          if (rankOf(card) !== 13 || j !== firstEmpty) continue;
          if (idx === 0) continue; // king already at the bottom of a column
          out.push({ step: { pre: '', from: i, to: j, count }, priority: priority - 5 });
        } else if (stacks(card, dst[dst.length - 1])) {
          out.push({ step: { pre: '', from: i, to: j, count }, priority });
        }
      }
    }
  }

  // Talon to foundation / tableau.
  for (const opt of talonOptions(s, n)) {
    const c = opt.card;
    const cost = opt.pre.length;
    if (fits(s, c)) out.push({ step: { pre: opt.pre, from: 'waste', to: 'F', count: 1 }, talon: opt, priority: 75 - cost * 0.1 });
    for (let j = 0; j < 7; j++) {
      const dst = s.t[j];
      if (dst.length === 0) {
        if (rankOf(c) !== 13 || j !== firstEmpty) continue;
        out.push({ step: { pre: opt.pre, from: 'waste', to: j, count: 1 }, talon: opt, priority: 40 - cost * 0.1 });
      } else if (stacks(c, dst[dst.length - 1])) {
        out.push({ step: { pre: opt.pre, from: 'waste', to: j, count: 1 }, talon: opt, priority: 50 - cost * 0.1 });
      }
    }
  }

  // Foundation back to tableau, only when it creates somewhere for another card to land.
  for (let suit = 0; suit < 4; suit++) {
    const lvl = s.f[suit];
    if (lvl < 3) continue;
    const c = suit * 13 + lvl - 1;
    for (let j = 0; j < 7; j++) {
      const dst = s.t[j];
      if (!dst.length || !stacks(c, dst[dst.length - 1])) continue;
      out.push({ step: { pre: '', from: 'F', fromSuit: suit, to: j, count: 1 }, priority: 5 });
      break;
    }
  }

  out.sort((a, b) => b.priority - a.priority);
  return out;
}

const trivial = (s: SState): boolean => s.stock.length === 0 && s.waste.length === 0 && s.down.every((d) => d === 0);

function finishSteps(s0: SState): Step[] {
  const s = clone(s0);
  const steps: Step[] = [];
  while (s.f.some((l) => l < 13)) {
    let found = false;
    for (let i = 0; i < 7; i++) {
      const col = s.t[i];
      if (col.length && fits(s, col[col.length - 1])) {
        s.f[suitOf(col.pop()!)]++;
        steps.push({ pre: '', from: i, to: 'F', count: 1 });
        found = true;
      }
    }
    if (!found) break;
  }
  return steps;
}

/** Convert solver steps into concrete engine moves by replaying them. */
function toEngineMoves(k: KState, steps: Step[]): Move[] {
  const moves: Move[] = [];
  let s = k;
  const push = (m: Move) => {
    moves.push(m);
    s = applyMove(s, m);
  };
  for (const st of steps) {
    for (const ch of st.pre) push(ch === 'd' ? { kind: 'draw' } : { kind: 'recycle' });
    let from: PileId;
    if (st.from === 'waste') from = 'waste';
    else if (st.from === 'F') {
      const suit = st.fromSuit!;
      const idx = s.foundations.findIndex((f) => f.length && suitOf(f[0]) === suit);
      from = `f${idx}` as PileId;
    } else from = TABLEAU[st.from];
    const src = from === 'waste' ? s.waste : from[0] === 'f' ? s.foundations[Number(from[1])] : s.tableau[Number(from[1])];
    const card = src[src.length - st.count];
    const to: PileId = st.to === 'F' ? foundationTarget(s, card)! : TABLEAU[st.to];
    push({ kind: 'move', from, to, count: st.count });
  }
  return moves;
}

export function solve(k: KState, maxNodes = 60000): SolveResult {
  const n = k.drawCount;
  const visited = new Set<string>();
  const path: Step[] = [];
  let nodes = 0;

  const dfs = (s0: SState): boolean => {
    if (++nodes > maxNodes) throw LIMIT;
    const s = clone(s0);
    const forced: Step[] = [];
    applySafe(s, forced);
    path.push(...forced);
    if (trivial(s)) {
      path.push(...finishSteps(s));
      return true;
    }
    const key = hash(s, n);
    if (!visited.has(key)) {
      visited.add(key);
      for (const cand of generate(s, n)) {
        const ns = applyStep(s, cand.step, cand.talon);
        path.push(cand.step);
        if (dfs(ns)) return true;
        path.pop();
      }
    }
    path.length -= forced.length;
    return false;
  };

  try {
    const ok = dfs(fromK(k));
    if (!ok) return { status: 'exhausted', moves: [], nodes };
    return { status: 'solved', moves: toEngineMoves(k, path), nodes };
  } catch (e) {
    // The search recurses once per step; a device with a small worker stack counts as running out of room.
    if (e === LIMIT || e instanceof RangeError) return { status: 'limit', moves: [], nodes };
    throw e;
  }
}
