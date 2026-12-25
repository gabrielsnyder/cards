/// <reference lib="webworker" />
import { randomSeed } from '../core/cards';
import { DrawCount, KState, Move, deal } from '../core/klondike';
import { solve } from '../core/solver';

export interface DealRequest { id: number; type: 'deal'; drawCount: DrawCount }
export interface HintRequest { id: number; type: 'hint'; state: KState }
export interface DealReply { id: number; seed: number; verified: boolean }
/** The whole winning line from the given position, or null if none was found. */
export interface HintReply { id: number; line: Move[] | null }

self.onmessage = (e: MessageEvent<DealRequest | HintRequest>) => {
  const req = e.data;
  self.postMessage(req.type === 'deal' ? findDeal(req) : findLine(req));
};

/** Draw seeds until one is proven winnable, giving up gracefully after about 2.5s. */
function findDeal({ id, drawCount }: DealRequest): DealReply {
  const started = performance.now();
  while (performance.now() - started < 2500) {
    const seed = randomSeed();
    if (solve(deal(seed, drawCount), 25000).status === 'solved') return { id, seed, verified: true };
  }
  return { id, seed: randomSeed(), verified: false };
}

function findLine({ id, state }: HintRequest): HintReply {
  const r = solve(state, 80000);
  return { id, line: r.status === 'solved' ? r.moves : null };
}
