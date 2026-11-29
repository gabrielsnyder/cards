/// <reference lib="webworker" />
import { randomSeed } from '../core/cards';
import { DrawCount, KState, Move, deal } from '../core/klondike';
import { solve } from '../core/solver';

export type WorkerRequest =
  | { id: number; type: 'deal'; drawCount: DrawCount }
  | { id: number; type: 'hint'; state: KState };

export type WorkerResponse =
  | { id: number; type: 'deal'; seed: number; verified: boolean }
  | { id: number; type: 'hint'; status: 'solved' | 'unknown'; moves: Move[] };

self.onmessage = (e: MessageEvent<WorkerRequest>) => {
  const req = e.data;
  if (req.type === 'deal') {
    const started = performance.now();
    // Keep drawing seeds until one is proven winnable; give up gracefully after ~2.5s.
    while (performance.now() - started < 2500) {
      const seed = randomSeed();
      const r = solve(deal(seed, req.drawCount), 25000);
      if (r.status === 'solved') {
        post({ id: req.id, type: 'deal', seed, verified: true });
        return;
      }
    }
    post({ id: req.id, type: 'deal', seed: randomSeed(), verified: false });
  } else if (req.type === 'hint') {
    const r = solve(req.state, 80000);
    post({ id: req.id, type: 'hint', status: r.status === 'solved' ? 'solved' : 'unknown', moves: r.moves.slice(0, 40) });
  }
};

function post(msg: WorkerResponse): void {
  (self as unknown as DedicatedWorkerGlobalScope).postMessage(msg);
}
