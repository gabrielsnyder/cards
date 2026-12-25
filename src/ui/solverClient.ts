/**
 * Talks to the solver workers. Deals and hints get a worker each, so asking for a hint never
 * waits behind the search for the next deal. Every call settles: if a worker fails, callers
 * get null and the worker is replaced on the next request.
 */
import { randomSeed } from '../core/cards';
import type { DrawCount, KState, Move } from '../core/klondike';
import type { SolitaireId } from '../core/rules';
import type { DealReply, DealRequest, HintReply, HintRequest } from '../worker/solver.worker';

type Unsent<T> = Omit<T, 'id'>;

class Channel<Req extends { id: number }, Reply extends { id: number }> {
  private worker: Worker | null = null;
  private nextId = 0;
  private waiting = new Map<number, (r: Reply | null) => void>();

  ask(req: Unsent<Req>): Promise<Reply | null> {
    return new Promise((resolve) => {
      const id = ++this.nextId;
      this.waiting.set(id, resolve);
      try {
        this.worker ??= this.spawn();
        this.worker.postMessage({ ...req, id });
      } catch {
        this.fail();
      }
    });
  }

  close(): void {
    this.fail();
  }

  private spawn(): Worker {
    const w = new Worker(new URL('../worker/solver.worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (e: MessageEvent<Reply>) => {
      this.waiting.get(e.data.id)?.(e.data);
      this.waiting.delete(e.data.id);
    };
    w.onerror = () => this.fail();
    return w;
  }

  private fail(): void {
    this.worker?.terminate();
    this.worker = null;
    const all = [...this.waiting.values()];
    this.waiting.clear();
    all.forEach((f) => f(null));
  }
}

export interface FoundDeal { seed: number; verified: boolean }

export class SolverClient {
  constructor(private game: SolitaireId) {}

  private deals = new Channel<DealRequest, DealReply>();
  private hints = new Channel<HintRequest, HintReply>();
  /** At most one deal per mode is waiting or being searched for. */
  private ready = new Map<DrawCount, Promise<FoundDeal>>();

  /** Start looking for the next winnable deal, unless one is already in hand. */
  prepare(drawCount: DrawCount): Promise<FoundDeal> {
    let p = this.ready.get(drawCount);
    if (!p) {
      p = this.deals.ask({ type: 'deal', game: this.game, drawCount }).then((r) => r ?? { seed: randomSeed(), verified: false });
      this.ready.set(drawCount, p);
    }
    return p;
  }

  async takeDeal(drawCount: DrawCount): Promise<FoundDeal> {
    const p = this.prepare(drawCount);
    this.ready.delete(drawCount);
    return p;
  }

  close(): void {
    this.deals.close();
    this.hints.close();
  }

  async winningLine(state: KState): Promise<Move[] | null> {
    return (await this.hints.ask({ type: 'hint', game: this.game, state }))?.line ?? null;
  }
}
