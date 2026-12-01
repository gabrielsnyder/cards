import { Card, rankOf } from '../core/cards';
import {
  ALL_PILES, FOUNDATIONS, KState, Move, PileId, TABLEAU,
  applyMove, autoCompleteStep, bestMoveFor, canAutoComplete, canDrop, canPickUp, deal,
  isFoundation, isLegal, isStuck, isWon, legalMoves, pileCards, pileIndex, safeAutoplay,
} from '../core/klondike';
import { cardFaceCompactSVG, cardFaceSVG } from './cardFace';
import { CardPos, Geometry, Rect, computeGeometry, dropZone, layoutState } from './layout';
import { haptic, sfx, unlockAudio } from './sound';
import { SavedGame, Settings, loadGame, saveGame } from './storage';
import type { WorkerRequest, WorkerResponse } from '../worker/solver.worker';

export interface Hud { score: number; moves: number; time: number }
export interface WinSummary { time: number; moves: number; score: number; drawCount: 1 | 3; seed: number }

export interface GameEvents {
  hud(h: Hud): void;
  autoFinishAvailable(on: boolean): void;
  stuck(on: boolean): void;
  win(w: WinSummary): void;
  gameStarted(g: { seed: number; verified: boolean; drawCount: 1 | 3; resumed: boolean; abandoned: SavedGame | null }): void;
  toast(msg: string): void;
  thinking(on: boolean): void;
}

interface Press {
  pointerId: number;
  pile: PileId;
  index: number;
  cards: Card[];
  startX: number;
  startY: number;
  started: boolean;
  origins: CardPos[];
}

const MOVE_MS = 230;
const DROP_MS = 140;

export class Game {
  state!: KState;
  private history: KState[] = [];
  private els = new Map<Card, HTMLElement>();
  private slots = new Map<PileId, HTMLElement>();
  private geom!: Geometry;
  private layout = new Map<Card, CardPos>();
  private lastPile = new Map<Card, string>();
  private zTimers = new Map<Card, number>();
  private press: Press | null = null;
  private busy = false;
  private elapsed = 0;
  private timerStart: number | null = null;
  private tick: number | null = null;
  private verified = false;
  private counted = false;
  private won = false;
  private worker: Worker;
  private reqId = 0;
  private pending = new Map<number, (r: WorkerResponse) => void>();
  private prefetched: { drawCount: 1 | 3; seed: number } | null = null;
  private hintTimer: number | null = null;
  private dropHint: HTMLElement;
  private ghost: HTMLElement;
  private celebrating: number | null = null;
  private stuckShown = false;

  constructor(private board: HTMLElement, public settings: Settings, private ev: GameEvents) {
    this.worker = new Worker(new URL('../worker/solver.worker.ts', import.meta.url), { type: 'module' });
    this.worker.onmessage = (e: MessageEvent<WorkerResponse>) => {
      const cb = this.pending.get(e.data.id);
      this.pending.delete(e.data.id);
      cb?.(e.data);
    };
    this.dropHint = this.div('drop-hint');
    this.ghost = this.div('hint-ghost');
    for (const p of ALL_PILES) {
      const slot = this.div(`slot slot-${p[0]}`);
      slot.dataset.pile = p;
      if (p === 'stock') slot.innerHTML = `<svg viewBox="0 0 24 24" class="recycle"><path d="M12 5V2L8 6l4 4V7a5 5 0 1 1-5 5H5a7 7 0 1 0 7-7z"/></svg>`;
      else if (isFoundation(p)) slot.innerHTML = `<span>A</span>`;
      else if (p[0] === 't') slot.innerHTML = `<span>K</span>`;
      this.slots.set(p, slot);
    }
    for (let c = 0; c < 52; c++) {
      const el = this.div('card down');
      el.dataset.card = String(c);
      el.innerHTML = `<div class="card-inner"><div class="face front">${cardFaceSVG(c)}${cardFaceCompactSVG(c)}</div><div class="face back"></div></div>`;
      this.els.set(c, el);
    }
    board.addEventListener('pointerdown', this.onDown);
    board.addEventListener('pointermove', this.onMove);
    board.addEventListener('pointerup', this.onUp);
    board.addEventListener('pointercancel', this.onCancel);
    board.addEventListener('contextmenu', (e) => e.preventDefault());
    new ResizeObserver(() => this.resize()).observe(board);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this.pauseTimer();
        this.save();
      } else if (this.state && this.state.moves > 0 && !this.won) this.startTimer();
    });
    this.resize(false);
  }

  private div(cls: string): HTMLElement {
    const d = document.createElement('div');
    d.className = cls;
    this.board.appendChild(d);
    return d;
  }

  // ───────────────────────────── lifecycle ─────────────────────────────

  start(): void {
    const saved = loadGame();
    if (saved && !saved.won && saved.state && saved.state.moves > 0) {
      this.state = saved.state;
      this.history = saved.history ?? [];
      this.elapsed = saved.elapsed ?? 0;
      this.verified = saved.verified;
      this.counted = saved.counted;
      this.won = false;
      this.render(false);
      this.afterTurn(false);
      this.emitHud();
      this.ev.gameStarted({ seed: this.state.seed, verified: this.verified, drawCount: this.state.drawCount, resumed: true, abandoned: null });
      this.prefetch();
    } else {
      void this.newGame();
    }
  }

  /** Is there a game in progress that would be abandoned by starting another? */
  get inProgress(): boolean {
    return !!this.state && this.state.moves > 0 && !this.won;
  }

  async newGame(seed?: number, verified = false): Promise<void> {
    if (this.busy && !this.won) return;
    const abandoned = this.inProgress ? this.snapshot() : null;
    this.stopCelebration();
    this.busy = true;
    this.clearHint();
    this.ev.stuck(false);
    this.ev.autoFinishAvailable(false);
    const drawCount = this.settings.drawCount;
    if (seed === undefined) {
      const got = await this.nextSeed(drawCount);
      seed = got.seed;
      verified = got.verified;
    }
    this.state = deal(seed, drawCount);
    this.history = [];
    this.elapsed = 0;
    this.timerStart = null;
    this.stopTick();
    this.verified = verified;
    this.counted = false;
    this.won = false;
    this.stuckShown = false;
    this.emitHud();
    this.ev.gameStarted({ seed, verified, drawCount, resumed: false, abandoned });
    await this.dealAnimation();
    this.busy = false;
    this.save();
    this.prefetch();
  }

  restart(): void {
    if (!this.state) return;
    void this.newGame(this.state.seed, this.verified);
  }

  private snapshot(): SavedGame {
    return { state: this.state, history: this.history, elapsed: this.time(), verified: this.verified, won: this.won, counted: this.counted };
  }

  private save(): void {
    if (this.state) saveGame(this.snapshot());
  }

  markCounted(): void {
    this.counted = true;
    this.save();
  }

  // ─────────────────────────────── worker ───────────────────────────────

  private ask(req: DistributiveOmit<WorkerRequest, 'id'>): Promise<WorkerResponse> {
    const id = ++this.reqId;
    return new Promise((resolve) => {
      this.pending.set(id, resolve);
      this.worker.postMessage({ ...req, id } as WorkerRequest);
    });
  }

  private prefetch(): void {
    if (!this.settings.winnableOnly) return;
    const drawCount = this.settings.drawCount;
    if (this.prefetched?.drawCount === drawCount) return;
    void this.ask({ type: 'deal', drawCount }).then((r) => {
      if (r.type === 'deal' && r.verified && this.settings.drawCount === drawCount) this.prefetched = { drawCount, seed: r.seed };
    });
  }

  private async nextSeed(drawCount: 1 | 3): Promise<{ seed: number; verified: boolean }> {
    if (!this.settings.winnableOnly) return { seed: Math.floor(Math.random() * 0x7fffffff) + 1, verified: false };
    if (this.prefetched?.drawCount === drawCount) {
      const seed = this.prefetched.seed;
      this.prefetched = null;
      return { seed, verified: true };
    }
    const r = await this.ask({ type: 'deal', drawCount });
    return r.type === 'deal' ? { seed: r.seed, verified: r.verified } : { seed: 1, verified: false };
  }

  settingsChanged(): void {
    this.prefetched = null;
    this.prefetch();
    this.resize();
  }

  // ─────────────────────────────── layout ───────────────────────────────

  private resize(animate = false): void {
    const r = this.board.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return;
    this.clearHint();
    this.geom = computeGeometry(r.width, r.height, this.settings.leftHanded);
    this.board.style.setProperty('--cw', `${this.geom.cw}px`);
    this.board.style.setProperty('--ch', `${this.geom.ch}px`);
    this.board.style.setProperty('--radius', `${this.geom.radius}px`);
    document.documentElement.dataset.layout = this.geom.mode;
    // Small cards (phones) get the large-print faces.
    this.board.classList.toggle('compact-faces', this.geom.cw < 76);
    for (const [p, slot] of this.slots) {
      const rect = this.geom.piles[p];
      slot.style.display = rect ? '' : 'none';
      if (rect) slot.style.transform = `translate3d(${rect.x}px, ${rect.y}px, 0)`;
    }
    if (this.state && this.celebrating === null && !this.press?.started) this.render(animate);
  }

  private render(animate = true, opts: { delays?: Map<Card, number>; duration?: number } = {}): void {
    this.layout = layoutState(this.state, this.geom);
    const pileOf = this.pileMap();
    // Cards hidden under a flat stack drop their shadow, otherwise shadows pile up into a dark rim.
    const buried = new Set<Card>();
    const bury = (cards: Card[], keep: number) => cards.slice(0, Math.max(0, cards.length - keep)).forEach((c) => buried.add(c));
    bury(this.state.stock, 2);
    bury(this.state.waste, 4);
    this.state.foundations.forEach((f) => bury(f, 2));
    for (const [c, pos] of this.layout) {
      const el = this.els.get(c)!;
      const delay = opts.delays?.get(c) ?? 0;
      const dur = opts.duration ?? MOVE_MS;
      el.style.transitionDuration = animate ? `${dur}ms` : '0ms';
      el.style.transitionDelay = animate && delay ? `${delay}ms` : '0ms';
      el.style.transform = `translate3d(${pos.x}px, ${pos.y}px, 0)`;
      el.classList.toggle('down', !pos.faceUp);
      el.classList.toggle('buried', buried.has(c));
      const pile = pileOf.get(c)!;
      const changedPile = this.lastPile.get(c) !== pile;
      this.lastPile.set(c, pile);
      const t = this.zTimers.get(c);
      if (t) clearTimeout(t);
      if (animate && changedPile) {
        // Fly above everything, then settle into the pile's stacking order.
        el.style.zIndex = String(2000 + pos.z);
        this.zTimers.set(c, window.setTimeout(() => (el.style.zIndex = String(pos.z)), dur + delay + 20));
      } else {
        el.style.zIndex = String(pos.z);
      }
    }
    this.slots.get('stock')!.classList.toggle('can-recycle', this.state.stock.length === 0 && this.state.waste.length > 0);
  }

  private pileMap(): Map<Card, string> {
    const m = new Map<Card, string>();
    for (const p of ALL_PILES) for (const c of pileCards(this.state, p)) m.set(c, p);
    return m;
  }

  private locate(c: Card): { pile: PileId; index: number } | null {
    for (const p of ALL_PILES) {
      const i = pileCards(this.state, p).indexOf(c);
      if (i >= 0) return { pile: p, index: i };
    }
    return null;
  }

  private async dealAnimation(): Promise<void> {
    const stock = this.geom.piles.stock;
    // Gather every card face down onto the stock.
    for (const [c, el] of this.els) {
      el.style.transitionDuration = '260ms';
      el.style.transitionDelay = `${Math.random() * 80}ms`;
      el.style.transform = `translate3d(${stock.x}px, ${stock.y}px, 0)`;
      el.style.zIndex = String(100 + c);
      el.classList.add('down');
      this.lastPile.set(c, 'stock');
    }
    await wait(380);
    // Deal row by row, like a person would.
    const delays = new Map<Card, number>();
    let k = 0;
    const spacing = 38;
    for (let row = 0; row < 7; row++) {
      for (let col = row; col < 7; col++) delays.set(this.state.tableau[col][row], k++ * spacing);
    }
    sfx.deal(k, spacing / 1000);
    this.render(true, { delays, duration: 300 });
    await wait(k * spacing + 320);
  }

  // ─────────────────────────────── moves ───────────────────────────────

  /** Apply a player move (one undo step), then any automatic follow-ups. */
  private commit(m: Move, opts: { duration?: number } = {}): void {
    if (!isLegal(this.state, m)) return;
    this.clearHint();
    this.history.push(this.state);
    if (this.history.length > 500) this.history.shift();
    this.apply(m, opts.duration);
    this.startTimer();
    this.afterTurn(true);
  }

  private apply(m: Move, duration?: number): void {
    const before = this.state;
    this.state = applyMove(this.state, m);
    if (m.kind === 'draw') sfx.draw();
    else if (m.kind === 'recycle') sfx.recycle();
    else if (isFoundation(m.to)) {
      const pile = pileCards(this.state, m.to);
      sfx.foundation(rankOf(pile[pile.length - 1]));
    } else sfx.place();
    if (m.kind === 'move' && m.from[0] === 't' && this.state.down[pileIndex(m.from)] < before.down[pileIndex(m.from)]) sfx.flip(0.12);
    haptic();
    this.render(true, { duration });
    this.emitHud();
  }

  private afterTurn(userAction: boolean): void {
    if (isWon(this.state)) {
      void this.onWin();
      return;
    }
    if (userAction && this.settings.autoPlay) {
      const auto = safeAutoplay(this.state);
      if (auto) {
        this.busy = true;
        window.setTimeout(() => {
          this.busy = false;
          this.apply(auto);
          this.afterTurn(true);
        }, 140);
        return;
      }
    }
    this.ev.autoFinishAvailable(canAutoComplete(this.state));
    const stuck = isStuck(this.state);
    if (stuck && !this.stuckShown) {
      this.stuckShown = true;
      this.ev.stuck(true);
    } else if (!stuck) {
      this.stuckShown = false;
      this.ev.stuck(false);
    }
    this.save();
  }

  undo(): void {
    if (this.busy || !this.history.length || this.won) return;
    this.clearHint();
    this.state = this.history.pop()!;
    sfx.undo();
    this.render(true);
    this.emitHud();
    this.afterTurn(false);
  }

  get canUndo(): boolean {
    return this.history.length > 0 && !this.won;
  }

  drawOrRecycle(): void {
    if (this.busy) return;
    if (this.state.stock.length) this.commit({ kind: 'draw' });
    else if (this.state.waste.length) this.commit({ kind: 'recycle' });
  }

  async autoFinish(): Promise<void> {
    if (this.busy || !canAutoComplete(this.state)) return;
    this.busy = true;
    this.ev.autoFinishAvailable(false);
    this.history.push(this.state);
    this.startTimer();
    let m: Move | null;
    let step = 0;
    while ((m = autoCompleteStep(this.state))) {
      this.apply(m, 200);
      await wait(Math.max(45, 110 - step++ * 4));
    }
    this.busy = false;
    this.afterTurn(false);
  }

  // ─────────────────────────────── hints ───────────────────────────────

  async hint(): Promise<void> {
    if (this.busy || this.won) return;
    this.clearHint();
    const thinking = window.setTimeout(() => this.ev.thinking(true), 150);
    const snapshot = this.state;
    const r = await this.ask({ type: 'hint', state: snapshot });
    clearTimeout(thinking);
    this.ev.thinking(false);
    if (this.state !== snapshot || r.type !== 'hint') return;
    let move: Move | undefined = r.moves[0];
    if (r.status !== 'solved') {
      if (isStuck(this.state)) {
        this.ev.stuck(true);
        return;
      }
      this.ev.toast('No winning line from here. Undo may help.');
      const moves = legalMoves(this.state);
      move = moves.find((x) => x.kind === 'move' && isFoundation(x.to)) ?? moves.find((x) => x.kind === 'move' && x.from[0] !== 'f') ?? moves[0];
    }
    if (move) this.showHint(move);
  }

  private showHint(m: Move): void {
    const els: HTMLElement[] = [];
    let target: Rect;
    if (m.kind !== 'move') {
      const top = this.state.stock[this.state.stock.length - 1];
      if (top !== undefined) els.push(this.els.get(top)!);
      else this.slots.get('stock')!.classList.add('hint-src');
      target = this.geom.piles.waste;
    } else {
      const src = pileCards(this.state, m.from);
      for (const c of src.slice(src.length - m.count)) els.push(this.els.get(c)!);
      const dst = pileCards(this.state, m.to);
      const top = dst[dst.length - 1];
      const base = this.geom.piles[m.to];
      target = { ...base };
      if (top !== undefined && m.to[0] === 't') {
        const p = this.layout.get(top)!;
        target = { x: p.x, y: p.y + this.geom.ch * 0.27, w: base.w, h: base.h };
      }
    }
    els.forEach((e) => e.classList.add('hint-src'));
    Object.assign(this.ghost.style, { transform: `translate3d(${target.x}px, ${target.y}px, 0)`, display: 'block' });
    this.hintTimer = window.setTimeout(() => this.clearHint(), 1800);
  }

  private clearHint(): void {
    if (this.hintTimer) clearTimeout(this.hintTimer);
    this.hintTimer = null;
    this.board.querySelectorAll('.hint-src').forEach((e) => e.classList.remove('hint-src'));
    this.ghost.style.display = 'none';
  }

  // ─────────────────────────────── input ───────────────────────────────

  private onDown = (e: PointerEvent): void => {
    unlockAudio();
    if (e.button > 0 || this.press) return;
    if (this.celebrating !== null) return;
    if (this.busy) return;
    const target = e.target as Element;
    const cardEl = target.closest<HTMLElement>('.card');
    const slotEl = target.closest<HTMLElement>('.slot');
    if (cardEl) {
      const c = Number(cardEl.dataset.card);
      const loc = this.locate(c);
      if (!loc) return;
      if (loc.pile === 'stock') {
        this.drawOrRecycle();
        return;
      }
      if (!canPickUp(this.state, loc.pile, loc.index)) {
        return;
      }
      const cards = pileCards(this.state, loc.pile).slice(loc.index);
      this.press = {
        pointerId: e.pointerId, pile: loc.pile, index: loc.index, cards,
        startX: e.clientX, startY: e.clientY, started: false,
        origins: cards.map((x) => this.layout.get(x)!),
      };
      this.board.setPointerCapture(e.pointerId);
    } else if (slotEl?.dataset.pile === 'stock') {
      this.drawOrRecycle();
    }
  };

  private onMove = (e: PointerEvent): void => {
    const p = this.press;
    if (!p || e.pointerId !== p.pointerId) return;
    const dx = e.clientX - p.startX;
    const dy = e.clientY - p.startY;
    if (!p.started) {
      if (Math.hypot(dx, dy) < (e.pointerType === 'mouse' ? 4 : 8)) return;
      p.started = true;
      this.clearHint();
      p.cards.forEach((c, i) => {
        const el = this.els.get(c)!;
        el.classList.add('lifted');
        el.style.zIndex = String(5000 + i);
      });
    }
    p.cards.forEach((c, i) => {
      const o = p.origins[i];
      this.els.get(c)!.style.transform = `translate3d(${o.x + dx}px, ${o.y + dy}px, 0)`;
    });
    const target = this.findDrop(p, dx, dy);
    if (target) {
      const z = dropZone(this.state, this.geom, target, this.layout);
      Object.assign(this.dropHint.style, { display: 'block', transform: `translate3d(${z.x}px, ${z.y}px, 0)`, height: `${z.h}px` });
    } else this.dropHint.style.display = 'none';
  };

  private onUp = (e: PointerEvent): void => {
    const p = this.press;
    if (!p || e.pointerId !== p.pointerId) return;
    this.press = null;
    this.dropHint.style.display = 'none';
    if (!p.started) {
      this.tap(p.pile, p.index);
      return;
    }
    p.cards.forEach((c) => this.els.get(c)!.classList.remove('lifted'));
    const dx = e.clientX - p.startX;
    const dy = e.clientY - p.startY;
    const to = this.findDrop(p, dx, dy);
    if (to) this.commit({ kind: 'move', from: p.pile, to, count: p.cards.length }, { duration: DROP_MS });
    else {
      // Dropped nowhere useful. If it barely moved, treat it as a tap.
      if (Math.hypot(dx, dy) < this.geom.cw * 0.3) this.tap(p.pile, p.index);
      else this.render(true, { duration: 200 });
    }
  };

  private onCancel = (): void => {
    const p = this.press;
    if (!p) return;
    this.press = null;
    this.dropHint.style.display = 'none';
    p.cards.forEach((c) => this.els.get(c)!.classList.remove('lifted'));
    this.render(true);
  };

  private findDrop(p: Press, dx: number, dy: number): PileId | null {
    const o = p.origins[0];
    const r: Rect = { x: o.x + dx, y: o.y + dy, w: this.geom.cw, h: this.geom.ch };
    let best: PileId | null = null;
    let bestArea = 0;
    for (const to of [...FOUNDATIONS, ...TABLEAU]) {
      if (to === p.pile || !canDrop(this.state, p.cards, to)) continue;
      const z = dropZone(this.state, this.geom, to, this.layout);
      const area = overlap(r, z);
      if (area > bestArea) {
        bestArea = area;
        best = to;
      }
    }
    return bestArea > 0 ? best : null;
  }

  private tap(pile: PileId, index: number): void {
    const m = bestMoveFor(this.state, pile, index);
    if (m) this.commit(m);
    else {
      const cards = pileCards(this.state, pile).slice(index);
      this.shake(cards.map((c) => this.els.get(c)!));
    }
  }

  private shake(els: HTMLElement[]): void {
    sfx.invalid();
    for (const el of els) {
      const inner = el.firstElementChild as HTMLElement;
      inner.classList.remove('shake');
      void inner.offsetWidth;
      inner.classList.add('shake');
    }
  }

  // ─────────────────────────────── timer ───────────────────────────────

  time(): number {
    return this.elapsed + (this.timerStart !== null ? (performance.now() - this.timerStart) / 1000 : 0);
  }

  private startTimer(): void {
    if (this.timerStart !== null || this.won) return;
    this.timerStart = performance.now();
    this.stopTick();
    this.tick = window.setInterval(() => this.emitHud(), 1000);
  }

  private pauseTimer(): void {
    if (this.timerStart !== null) this.elapsed = this.time();
    this.timerStart = null;
    this.stopTick();
  }

  private stopTick(): void {
    if (this.tick) clearInterval(this.tick);
    this.tick = null;
  }

  private emitHud(): void {
    if (!this.state) return;
    this.ev.hud({ score: this.state.score, moves: this.state.moves, time: Math.floor(this.time()) });
  }

  // ─────────────────────────────── win ───────────────────────────────

  private async onWin(): Promise<void> {
    this.pauseTimer();
    this.won = true;
    this.busy = true;
    this.ev.autoFinishAvailable(false);
    const summary: WinSummary = {
      time: Math.round(this.elapsed), moves: this.state.moves, score: this.state.score,
      drawCount: this.state.drawCount, seed: this.state.seed,
    };
    this.save();
    await wait(350);
    sfx.win();
    this.celebrate();
    await wait(1600);
    this.ev.win(summary);
  }

  /** Cards leap off the foundations and tumble across the table. */
  private celebrate(): void {
    const W = this.board.clientWidth;
    const H = this.board.clientHeight;
    const g = this.geom;
    const order: Card[] = [];
    for (let r = 12; r >= 0; r--) for (let f = 0; f < 4; f++) order.push(this.state.foundations[f][r]);
    interface P { el: HTMLElement; x: number; y: number; vx: number; vy: number; rot: number; vr: number; t0: number }
    const parts: P[] = order.map((c, i) => {
      const pos = this.layout.get(c)!;
      const el = this.els.get(c)!;
      el.style.transitionDuration = '0ms';
      el.style.transitionDelay = '0ms';
      return {
        el, x: pos.x, y: pos.y,
        vx: (Math.random() < 0.5 ? -1 : 1) * (0.25 + Math.random() * 0.55) * W,
        vy: -(0.3 + Math.random() * 0.7) * H,
        rot: 0, vr: (Math.random() - 0.5) * 720, t0: i * 70,
      };
    });
    const gravity = 2.4 * H;
    const start = performance.now();
    let last = start;
    let z = 6000;
    const frame = (now: number) => {
      const dt = Math.min(0.033, (now - last) / 1000);
      last = now;
      const t = now - start;
      let alive = 0;
      for (const p of parts) {
        if (t < p.t0) {
          alive++;
          continue;
        }
        if (p.x < -g.cw * 2 || p.x > W + g.cw) continue;
        if (!p.el.dataset.flying) {
          p.el.dataset.flying = '1';
          p.el.style.zIndex = String(z++);
        }
        alive++;
        p.vy += gravity * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.rot += p.vr * dt;
        if (p.y + g.ch > H) {
          p.y = H - g.ch;
          p.vy *= -0.62;
          p.vr *= 0.7;
        }
        p.el.style.transform = `translate3d(${p.x}px, ${p.y}px, 0) rotate(${p.rot}deg)`;
      }
      if (alive > 0 && t < 9000) this.celebrating = requestAnimationFrame(frame);
      else this.celebrating = null;
    };
    this.celebrating = requestAnimationFrame(frame);
  }

  private stopCelebration(): void {
    if (this.celebrating !== null) cancelAnimationFrame(this.celebrating);
    this.celebrating = null;
    for (const el of this.els.values()) delete el.dataset.flying;
  }
}

type DistributiveOmit<T, K extends keyof T> = T extends unknown ? Omit<T, K> : never;

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function overlap(a: Rect, b: Rect): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}
