/**
 * A game as a record of play: the position it started from and every turn since.
 * Replaying it rebuilds the board and the whole undo history, so a save stays tiny
 * however long the game runs.
 */
import type { KState, Move, PileId } from './klondike';
import type { Rules } from './rules';

/** One player turn: their move plus any automatic follow-ups. Undo steps back a whole turn. */
export type Turn = Move[];

const encodeMove = (m: Move): string => (m.kind === 'draw' ? 'd' : m.kind === 'recycle' ? 'r' : `${m.from}>${m.to}*${m.count}`);

function decodeMove(s: string, piles: PileId[]): Move | null {
  if (s === 'd') return { kind: 'draw' };
  if (s === 'r') return { kind: 'recycle' };
  const m = /^(\w+)>(\w+)\*(\d+)$/.exec(s);
  if (!m || !piles.includes(m[1] as PileId) || !piles.includes(m[2] as PileId)) return null;
  return { kind: 'move', from: m[1] as PileId, to: m[2] as PileId, count: Number(m[3]) };
}

export const encodeTurns = (turns: Turn[]): string => turns.map((t) => t.map(encodeMove).join('+')).join(' ');

/** Replay an encoded record. Returns null if any part of it isn't legal play. */
export function replay(rules: Rules, base: KState, encoded: string): { state: KState; history: KState[]; turns: Turn[] } | null {
  let state = base;
  const history: KState[] = [];
  const turns: Turn[] = [];
  for (const chunk of encoded.split(' ').filter(Boolean)) {
    history.push(state);
    const turn: Turn = [];
    for (const part of chunk.split('+')) {
      const m = decodeMove(part, rules.piles);
      if (!m || !rules.isLegal(state, m)) return null;
      state = rules.applyMove(state, m);
      turn.push(m);
    }
    turns.push(turn);
  }
  return { state, history, turns };
}

/** Is this a complete, well-formed position? Guards against corrupt or foreign saved data. */
export function isValidState(rules: Rules, s: unknown): s is KState {
  const k = s as KState;
  try {
    if (k.drawCount !== 1 && k.drawCount !== 3) return false;
    if (![k.seed, k.score, k.moves, k.wasteFan, k.recycles].every(Number.isFinite)) return false;
    if (k.tableau.length !== rules.columns || k.down.length !== rules.columns || k.foundations.length !== 4) return false;
    if (!k.down.every((d, i) => d >= 0 && (k.tableau[i].length === 0 ? d === 0 : d < k.tableau[i].length))) return false;
    if (rules.piles.includes('c0') && (k.cells?.length !== 4 || !k.cells.every((c) => c.length <= 1))) return false;
    const all = [...(k.cells ?? []).flat(), ...k.stock, ...k.waste, ...k.foundations.flat(), ...k.tableau.flat()];
    return all.length === 52 && new Set(all).size === 52 && all.every((c) => Number.isInteger(c) && c >= 0 && c < 52);
  } catch {
    return false;
  }
}
