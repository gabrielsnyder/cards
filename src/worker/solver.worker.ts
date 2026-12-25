/// <reference lib="webworker" />
import { randomSeed } from '../core/cards';
import { solveFreecell } from '../core/freecellSolver';
import type { DrawCount, KState, Move } from '../core/klondike';
import { RULES, SolitaireId } from '../core/rules';
import { solve } from '../core/solver';

export interface DealRequest { id: number; type: 'deal'; game: SolitaireId; drawCount: DrawCount }
export interface HintRequest { id: number; type: 'hint'; game: SolitaireId; state: KState }
export interface DealReply { id: number; seed: number; verified: boolean }
/** The whole winning line from the given position, or null if none was found. */
export interface HintReply { id: number; line: Move[] | null }

self.onmessage = (e: MessageEvent<DealRequest | HintRequest>) => {
  const req = e.data;
  self.postMessage(req.type === 'deal' ? findDeal(req) : findLine(req));
};

/** Draw seeds until one is proven winnable, giving up gracefully after about 2.5s. */
function findDeal({ id, game, drawCount }: DealRequest): DealReply {
  const started = performance.now();
  while (performance.now() - started < 2500) {
    const seed = randomSeed();
    if (winningLine(game, RULES[game].deal(seed, drawCount), 25000)) return { id, seed, verified: true };
  }
  return { id, seed: randomSeed(), verified: false };
}

const findLine = ({ id, game, state }: HintRequest): HintReply => ({ id, line: winningLine(game, state, 80000) });

function winningLine(game: SolitaireId, state: KState, effort: number): Move[] | null {
  // A FreeCell position costs several times more to expand.
  if (game === 'freecell') return solveFreecell(state, effort / 2);
  const r = solve(state, effort);
  return r.status === 'solved' ? r.moves : null;
}
