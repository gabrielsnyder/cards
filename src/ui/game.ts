import { Card, randomSeed, rankOf, suitOf } from '../core/cards';
import { DrawCount, KState, Move, PileId, isFoundation, isWon, pileCards, pileIndex } from '../core/klondike';
import type { Turn } from '../core/record';
import { RULES, Rules, SolitaireId } from '../core/rules';
import { cardFaceCompactSVG, cardFaceSVG } from './cardFace';
import { FINALE_SETTLE_MS, FinaleStage, playFinale } from './finale';
import { CardPos, Geometry, Rect, computeGeometry, dropZone, layoutState } from './layout';
import { SolverClient } from './solverClient';
import { haptic, sfx } from './sound';
import type { Table } from './table';
import { Settings, clearGame, loadGame, saveGame } from './storage';

/** `left` is how many cards are still to go up. */
export interface Hud { score: number; left: number; moves: number; time: number; canUndo: boolean }
export interface WinSummary { game: SolitaireId; time: number; moves: number; score: number; drawCount: DrawCount; seed: number }

export interface GameEvents {
  hud(h: Hud): void;
  autoFinishAvailable(on: boolean): void;
  stuck(on: boolean): void;
  /** A game was given up on: it had moves in it and wasn't won. */
  abandoned(g: { game: SolitaireId; drawCount: DrawCount; time: number }): void;
  gameStarted(g: { seed: number; verified: boolean; drawCount: DrawCount }): void;
  /** Fired the instant the last card lands, so the result is safe whatever happens next. */
  won(w: WinSummary): void;
  /** Fired once the finale has played. */
  finaleDone(): void;
  /** The part of the window the finale may fill, in client coordinates. */
  finaleArea(): Rect;
  toast(msg: string): void;
  thinking(on: boolean): void;
}

/** dealing: cards are being laid out. busy: automatic moves are running. */
type Phase = 'dealing' | 'playing' | 'busy' | 'won';

interface Press {
  pointerId: number;
  pile: PileId;
  index: number;
  cards: Card[];
  startX: number;
  startY: number;
  touch: boolean;
  started: boolean;
  origins: CardPos[];
  /** Where the lead card is (dx, dy from its origin), and where each follower has got to. */
  dx: number;
  dy: number;
  trail: { x: number; y: number }[];
  lift: number;
  tilt: number;
  lastX: number;
  lastT: number;
  raf: number;
}

const MOVE_MS = 240;
const DROP_MS = 150;
/** A drop counts once this much of the card is over the target. */
const DROP_OVERLAP = 0.15;

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

export class Game implements Table {
  state!: KState;
  private base!: KState;
  private turns: Turn[] = [];
  private history: KState[] = [];
  private phase: Phase = 'dealing';
  /** Goes up with every new game. Anything asynchronous checks it before touching the board. */
  private epoch = 0;
  private abandonedCounted = false;
  private verified = false;

  private els = new Map<Card, HTMLElement>();
  private slots = new Map<PileId, HTMLElement>();
  private geom!: Geometry;
  private compact: boolean | null = null;
  private layout = new Map<Card, CardPos>();
  private lastPile = new Map<Card, PileId>();
  private zTimers = new Map<Card, number>();
  private press: Press | null = null;

  private elapsed = 0;
  private timerStart: number | null = null;
  private clockOn = false;
  private paused = false;
  private tick = 0;

  private rules: Rules;
  private solver: SolverClient;
  /** Everything attached outside the board, released together when the table is cleared. */
  private life = new AbortController();
  private observer: ResizeObserver;
  /** The rest of the winning line the last hint came from, while the player is still on it. */
  private line: { at: KState; moves: Move[] } | null = null;
  private hintTimer = 0;
  private dropHint: HTMLElement;
  private ghost: HTMLElement;
  private stopFinale: (() => void) | null = null;

  constructor(private board: HTMLElement, game: SolitaireId, private settings: Settings, private ev: GameEvents) {
    this.rules = RULES[game];
    this.solver = new SolverClient(game);
    board.dataset.game = game;
    this.dropHint = this.div('drop-hint');
    this.ghost = this.div('hint-ghost');
    for (const p of this.rules.piles) {
      const slot = this.div(`slot slot-${p[0]}`);
      slot.dataset.pile = p;
      if (p === 'stock') slot.innerHTML = `<svg viewBox="0 0 24 24" class="recycle"><path d="M18.5 8.5A7.5 7.5 0 1 0 19.5 12"/><path d="M19 4v5h-5"/></svg>`;
      else if (isFoundation(p)) slot.innerHTML = '<span>A</span>';
      else if (p[0] === 't' && game === 'klondike') slot.innerHTML = '<span>K</span>';
      this.slots.set(p, slot);
    }
    for (let c = 0; c < 52; c++) {
      const el = this.div('card down');
      el.dataset.card = String(c);
      el.innerHTML = '<div class="card-inner"><div class="face front"></div><div class="face back"></div></div>';
      this.els.set(c, el);
    }
    const { signal } = this.life;
    board.addEventListener('pointerdown', this.onDown, { signal });
    board.addEventListener('pointermove', this.onMove, { signal });
    board.addEventListener('pointerup', this.onUp, { signal });
    board.addEventListener('pointercancel', () => this.cancelPress(), { signal });
    board.addEventListener('contextmenu', (e) => e.preventDefault(), { signal });
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(board);
    document.addEventListener('visibilitychange', () => {
      this.syncClock();
      if (document.hidden) this.save();
    }, { signal });
    window.addEventListener('pagehide', () => this.save(), { signal });
    this.resize();
  }

  private div(cls: string): HTMLElement {
    const d = document.createElement('div');
    d.className = cls;
    this.board.appendChild(d);
    return d;
  }

  // ───────────────────────────── lifecycle ─────────────────────────────

  /** Put the game away. Its place is saved, so it can be picked up again later. */
  dispose(): void {
    this.epoch++;
    this.cancelPress();
    this.clearHint();
    this.save();
    this.pauseClock();
    this.phase = 'dealing';
    this.life.abort();
    this.observer.disconnect();
    this.solver.close();
    this.stopFinale?.();
    this.zTimers.forEach((t) => clearTimeout(t));
    this.board.classList.remove('won');
    this.board.parentElement!.classList.remove('finale');
    this.board.replaceChildren();
  }

  start(): void {
    const saved = loadGame(this.rules);
    if (!saved || isWon(saved.state)) {
      void this.newGame();
      return;
    }
    if (saved.state.moves === 0 && !saved.history.length) {
      // Dealt but never touched: keep the deal, and lay it out again.
      void this.newGame({ seed: saved.state.seed, drawCount: saved.state.drawCount, verified: saved.verified });
      return;
    }
    this.base = saved.base;
    this.turns = saved.turns;
    this.state = saved.state;
    this.history = saved.history;
    this.elapsed = saved.elapsed;
    this.verified = saved.verified;
    this.phase = 'playing';
    this.ev.gameStarted({ seed: this.state.seed, verified: this.verified, drawCount: this.state.drawCount });
    this.render(false);
    this.afterTurn(false);
    this.prepareNext();
  }

  /** Is there a game in progress that would be given up by starting another? */
  get inProgress(): boolean {
    return !!this.state && this.history.length > 0 && !this.won;
  }

  get won(): boolean {
    return this.phase === 'won';
  }

  /** Deal a new game, or a particular one. Safe to call at any moment, including mid-deal. */
  async newGame(want?: { seed: number; drawCount: DrawCount; verified: boolean }): Promise<void> {
    const epoch = ++this.epoch;
    this.cancelPress();
    this.clearHint();
    if (this.inProgress && !this.abandonedCounted) {
      this.abandonedCounted = true;
      this.ev.abandoned({ game: this.rules.id, drawCount: this.state.drawCount, time: this.time() });
    }
    this.phase = 'dealing';
    this.pauseClock();
    this.ev.stuck(false);
    this.ev.autoFinishAvailable(false);

    const drawCount = want?.drawCount ?? this.settings.drawCount;
    const found = want ?? (this.settings.winnableOnly ? await this.solver.takeDeal(drawCount) : { seed: randomSeed(), verified: false });
    if (epoch !== this.epoch) return;

    this.stopFinale?.();
    this.stopFinale = null;
    this.board.classList.remove('won');
    this.board.parentElement!.classList.remove('finale');
    this.state = this.base = this.rules.deal(found.seed, drawCount);
    this.turns = [];
    this.history = [];
    this.line = null;
    this.elapsed = 0;
    this.clockOn = false;
    this.verified = found.verified;
    this.abandonedCounted = false;
    this.save();
    this.emitHud();
    this.ev.gameStarted({ seed: found.seed, verified: found.verified, drawCount });
    await this.dealAnimation(epoch);
    if (epoch !== this.epoch) return;
    this.phase = 'playing';
    this.prepareNext();
  }

  restart(): void {
    void this.newGame({ seed: this.state.seed, drawCount: this.state.drawCount, verified: this.verified });
  }

  private save(): void {
    if (!this.state || this.won) return;
    saveGame(this.rules.id, { base: this.base, turns: this.turns, state: this.state, history: this.history, elapsed: this.time(), verified: this.verified });
  }

  private prepareNext(): void {
    if (this.settings.winnableOnly) void this.solver.prepare(this.settings.drawCount);
  }

  settingsChanged(s: Settings): void {
    const relayout = s.leftHanded !== this.settings.leftHanded;
    this.settings = s;
    this.prepareNext();
    if (relayout) this.resize(true);
  }

  // ─────────────────────────────── layout ───────────────────────────────

  private resize(animate = false): void {
    const r = this.board.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return;
    this.cancelPress();
    this.clearHint();
    this.geom = computeGeometry(r.width, r.height, this.settings.leftHanded, this.rules.id);
    this.board.style.setProperty('--cw', `${this.geom.cw}px`);
    this.board.style.setProperty('--ch', `${this.geom.ch}px`);
    this.board.style.setProperty('--radius', `${this.geom.radius}px`);
    document.documentElement.dataset.layout = this.geom.mode;
    this.drawFaces(this.geom.cw < 76);
    for (const [p, slot] of this.slots) {
      const rect = this.geom.piles[p]!;
      slot.style.transform = `translate3d(${rect.x}px, ${rect.y}px, 0)`;
    }
    if (this.state && !this.stopFinale) this.render(animate);
  }

  /** Small cards (phones) get the large-print faces. */
  private drawFaces(compact: boolean): void {
    if (compact === this.compact) return;
    this.compact = compact;
    for (const [c, el] of this.els) el.querySelector('.front')!.innerHTML = compact ? cardFaceCompactSVG(c) : cardFaceSVG(c);
  }

  private render(animate = true, opts: { delays?: Map<Card, number>; duration?: number } = {}): void {
    this.layout = layoutState(this.state, this.geom);
    // Cards hidden under a flat stack drop their shadow, otherwise shadows pile up into a dark rim.
    const buried = new Set<Card>();
    const bury = (cards: Card[], keep: number) => cards.slice(0, Math.max(0, cards.length - keep)).forEach((c) => buried.add(c));
    bury(this.state.stock, 2);
    bury(this.state.waste, 4);
    this.state.foundations.forEach((f) => bury(f, 2));
    for (const pile of this.rules.piles) {
      for (const c of pileCards(this.state, pile)) {
        const pos = this.layout.get(c)!;
        const el = this.els.get(c)!;
        const delay = opts.delays?.get(c) ?? 0;
        const dur = opts.duration ?? MOVE_MS;
        el.style.transitionDuration = animate ? `${dur}ms` : '0ms';
        el.style.transitionDelay = animate && delay ? `${delay}ms` : '0ms';
        el.style.transform = place(pos.x, pos.y);
        (el.firstElementChild as HTMLElement).style.transitionDelay = animate && delay ? `${delay + dur * 0.4}ms` : '';
        el.classList.toggle('down', !pos.faceUp);
        el.classList.toggle('buried', buried.has(c));
        const changedPile = this.lastPile.get(c) !== pile;
        this.lastPile.set(c, pile);
        clearTimeout(this.zTimers.get(c));
        if (animate && changedPile) {
          // Fly above everything, then settle into the pile's stacking order.
          el.style.zIndex = String(2000 + pos.z);
          this.zTimers.set(c, window.setTimeout(() => (el.style.zIndex = String(pos.z)), dur + delay + 20));
        } else {
          el.style.zIndex = String(pos.z);
        }
      }
    }
    this.slots.get('stock')?.classList.toggle('can-recycle', this.state.stock.length === 0 && this.state.waste.length > 0);
  }

  private locate(c: Card): { pile: PileId; index: number } | null {
    for (const p of this.rules.piles) {
      const i = pileCards(this.state, p).indexOf(c);
      if (i >= 0) return { pile: p, index: i };
    }
    return null;
  }

  private async dealAnimation(epoch: number): Promise<void> {
    if (reducedMotion.matches) {
      this.render(false);
      return;
    }
    const stock = this.geom.gather;
    // Gather every card face down onto the stock, or into the middle where there is none.
    for (const [c, el] of this.els) {
      clearTimeout(this.zTimers.get(c));
      el.style.transitionDuration = '300ms';
      el.style.transitionDelay = `${Math.random() * 90}ms`;
      (el.firstElementChild as HTMLElement).style.transitionDelay = '';
      el.style.transform = place(stock.x, stock.y);
      el.style.zIndex = String(100 + c);
      el.classList.add('down');
      this.lastPile.set(c, 'stock');
    }
    await wait(420);
    if (epoch !== this.epoch) return;
    // Deal row by row, like a person would.
    const delays = new Map<Card, number>();
    const columns = this.state.tableau;
    const spacing = columns.flat().length > 30 ? 22 : 36;
    let k = 0;
    for (let row = 0; columns.some((t) => row < t.length); row++) {
      for (const t of columns) if (row < t.length) delays.set(t[row], k++ * spacing);
    }
    sfx.deal(k, spacing / 1000);
    this.render(true, { delays, duration: 320 });
    await wait(k * spacing + 340);
  }

  // ─────────────────────────────── moves ───────────────────────────────

  /** Apply a player move (one undo step), then any automatic follow-ups. */
  private commit(m: Move, opts: { duration?: number } = {}): void {
    if (this.phase !== 'playing' || !this.rules.isLegal(this.state, m)) return;
    this.clearHint();
    this.beginTurn();
    this.apply(m, opts.duration);
    this.afterTurn(true);
  }

  private beginTurn(): void {
    this.history.push(this.state);
    this.turns.push([]);
    this.clockOn = true;
    this.syncClock();
  }

  private apply(m: Move, duration?: number): void {
    const before = this.state;
    this.state = this.rules.applyMove(before, m);
    this.turns[this.turns.length - 1].push(m);
    this.line = this.line?.at === before && sameMove(this.line.moves[0], m) ? { at: this.state, moves: this.line.moves.slice(1) } : null;
    if (m.kind === 'draw') sfx.draw();
    else if (m.kind === 'recycle') sfx.recycle();
    else if (isFoundation(m.to)) {
      const rank = pileCards(this.state, m.to).length;
      sfx.foundation(rank);
      this.gleam(m.to, rank === 13, duration ?? MOVE_MS);
    } else sfx.place();
    if (m.kind === 'move' && m.from[0] === 't' && this.state.down[pileIndex(m.from)] < before.down[pileIndex(m.from)]) sfx.flip(0.12);
    haptic();
    this.render(true, { duration });
    this.emitHud();
  }

  /** A ring of light off a foundation as a card lands: brighter when the suit is complete. */
  private gleam(p: PileId, complete: boolean, delay: number): void {
    if (reducedMotion.matches) return;
    const r = this.geom.piles[p]!;
    const el = this.div(complete ? 'gleam complete' : 'gleam');
    el.style.transform = place(r.x, r.y);
    el.style.setProperty('--delay', `${delay * 0.75}ms`);
    el.addEventListener('animationend', () => el.remove());
  }

  private afterTurn(userAction: boolean): void {
    if (isWon(this.state)) {
      void this.onWin();
      return;
    }
    const auto = userAction && this.settings.autoPlay ? this.rules.safeAutoplay(this.state) : null;
    if (auto) {
      this.phase = 'busy';
      const epoch = this.epoch;
      window.setTimeout(() => {
        if (epoch !== this.epoch) return;
        this.apply(auto);
        this.afterTurn(true);
      }, 150);
      return;
    }
    this.phase = 'playing';
    this.ev.autoFinishAvailable(this.rules.canAutoComplete(this.state));
    this.ev.stuck(this.rules.isStuck(this.state));
    this.emitHud();
    this.save();
  }

  undo(): void {
    if (this.phase !== 'playing' || !this.history.length) return;
    this.cancelPress();
    this.clearHint();
    this.state = this.history.pop()!;
    if (this.turns.length) this.turns.pop();
    else this.base = this.state; // stepped back past where an older save was picked up
    this.line = null;
    sfx.undo();
    this.render(true);
    this.afterTurn(false);
  }

  drawOrRecycle(): void {
    if (this.phase !== 'playing') return;
    this.cancelPress();
    if (this.state.stock.length) this.commit({ kind: 'draw' });
    else if (this.state.waste.length) this.commit({ kind: 'recycle' });
  }

  async autoFinish(): Promise<void> {
    if (this.phase !== 'playing' || !this.rules.canAutoComplete(this.state)) return;
    const epoch = this.epoch;
    this.cancelPress();
    this.clearHint();
    this.phase = 'busy';
    this.ev.autoFinishAvailable(false);
    this.beginTurn();
    let step = 0;
    for (let m = this.rules.autoCompleteStep(this.state); m; m = this.rules.autoCompleteStep(this.state)) {
      this.apply(m, 220);
      await wait(Math.max(48, 115 - step++ * 4));
      if (epoch !== this.epoch) return;
    }
    this.afterTurn(false);
  }

  // ─────────────────────────────── hints ───────────────────────────────

  async hint(): Promise<void> {
    if (this.phase !== 'playing') return;
    this.cancelPress();
    this.clearHint();
    const asked = this.state;
    // Keep following the line already found. A fresh search could pick a different route to
    // the same win, and a player taking each hint in turn would go round in circles.
    if (this.line?.at !== asked || !this.line.moves.length) {
      const thinking = window.setTimeout(() => this.ev.thinking(true), 150);
      const moves = await this.solver.winningLine(asked);
      clearTimeout(thinking);
      this.ev.thinking(false);
      if (this.state !== asked || this.phase !== 'playing') return;
      this.line = moves?.length ? { at: asked, moves } : null;
    }
    if (this.line) {
      this.showHint(this.line.moves[0]);
      return;
    }
    if (this.rules.isStuck(asked)) {
      this.ev.stuck(true);
      return;
    }
    this.ev.toast('No winning line found from here. Undo may open one up.');
    const moves = this.rules.legalMoves(asked);
    const move = moves.find((x) => x.kind === 'move' && isFoundation(x.to)) ?? moves.find((x) => x.kind === 'move' && x.from[0] !== 'f') ?? moves[0];
    if (move) this.showHint(move);
  }

  private showHint(m: Move): void {
    const lit: HTMLElement[] = [];
    let target: Rect;
    if (m.kind === 'draw') {
      lit.push(this.els.get(this.state.stock[this.state.stock.length - 1])!);
      target = this.geom.piles.waste!;
    } else if (m.kind === 'recycle') {
      lit.push(this.els.get(this.state.waste[this.state.waste.length - 1])!);
      target = this.geom.piles.stock!;
    } else {
      const src = pileCards(this.state, m.from);
      for (const c of src.slice(src.length - m.count)) lit.push(this.els.get(c)!);
      const dst = pileCards(this.state, m.to);
      const top = dst[dst.length - 1];
      target = this.geom.piles[m.to]!;
      if (top !== undefined && m.to[0] === 't') target = { ...target, y: this.layout.get(top)!.y + this.geom.ch * this.geom.fan };
    }
    lit.forEach((e) => e.classList.add('hint-src'));
    this.ghost.style.transform = place(target.x, target.y);
    this.ghost.style.display = 'block';
    this.hintTimer = window.setTimeout(() => this.clearHint(), 2000);
  }

  private clearHint(): void {
    clearTimeout(this.hintTimer);
    this.board.querySelectorAll('.hint-src').forEach((e) => e.classList.remove('hint-src'));
    this.ghost.style.display = 'none';
  }

  // ─────────────────────────────── input ───────────────────────────────

  private onDown = (e: PointerEvent): void => {
    if (e.button > 0 || this.press || this.phase !== 'playing') return;
    const target = e.target as Element;
    const cardEl = target.closest<HTMLElement>('.card');
    if (!cardEl) {
      if (target.closest<HTMLElement>('.slot')?.dataset.pile === 'stock') this.drawOrRecycle();
      return;
    }
    const loc = this.locate(Number(cardEl.dataset.card));
    if (!loc) return;
    if (loc.pile === 'stock') {
      this.drawOrRecycle();
      return;
    }
    if (!this.rules.canPickUp(this.state, loc.pile, loc.index)) return;
    const cards = pileCards(this.state, loc.pile).slice(loc.index);
    this.press = {
      pointerId: e.pointerId, ...loc, cards,
      startX: e.clientX, startY: e.clientY, touch: e.pointerType === 'touch', started: false,
      origins: cards.map((x) => this.layout.get(x)!),
      dx: 0, dy: 0, trail: cards.map(() => ({ x: 0, y: 0 })), lift: 0, tilt: 0, lastX: 0, lastT: 0, raf: 0,
    };
    this.board.setPointerCapture(e.pointerId);
  };

  private onMove = (e: PointerEvent): void => {
    const p = this.press;
    if (!p || e.pointerId !== p.pointerId) return;
    p.dx = e.clientX - p.startX;
    p.dy = e.clientY - p.startY;
    if (!p.started) {
      if (Math.hypot(p.dx, p.dy) < (p.touch ? 8 : 4)) return;
      p.started = true;
      p.lastX = p.dx;
      p.lastT = performance.now();
      this.clearHint();
      p.cards.forEach((c, i) => {
        const el = this.els.get(c)!;
        clearTimeout(this.zTimers.get(c));
        el.classList.add('lifted');
        el.style.zIndex = String(5000 + i);
      });
      p.raf = requestAnimationFrame(this.dragFrame);
    }
    const target = this.findDrop(p);
    this.dropHint.style.display = target ? 'block' : 'none';
    if (target) {
      const z = dropZone(this.state, this.geom, target, this.layout);
      this.dropHint.style.transform = place(z.x, z.y);
      this.dropHint.style.height = `${z.h}px`;
    }
  };

  /** The lead card stays under the finger; the rest trail it like a real run, and the lot leans into the motion. */
  private dragFrame = (now: number): void => {
    const p = this.press;
    if (!p?.started) return;
    const dt = Math.min(0.05, Math.max(0.001, (now - p.lastT) / 1000));
    p.lastT = now;
    const still = reducedMotion.matches;
    const vx = (p.dx - p.lastX) / dt;
    p.lastX = p.dx;
    const lean = still ? 0 : Math.max(-7, Math.min(7, vx * 0.008));
    p.tilt += (lean - p.tilt) * (1 - Math.exp(-dt * 12));
    p.lift += ((p.touch ? -this.geom.ch * 0.12 : 0) - p.lift) * (1 - Math.exp(-dt * 16));
    const follow = still ? 1 : 1 - Math.exp(-dt * 42);
    const rad = (p.tilt * Math.PI) / 180;
    let lead = { x: p.dx, y: p.dy };
    p.cards.forEach((c, i) => {
      const at = p.trail[i];
      at.x += (lead.x - at.x) * (i ? follow : 1);
      at.y += (lead.y - at.y) * (i ? follow : 1);
      lead = at;
      const o = p.origins[i];
      const below = o.y - p.origins[0].y;
      this.els.get(c)!.style.transform = `${place(o.x + at.x - Math.sin(rad) * below, o.y + at.y + p.lift)} rotate(${p.tilt.toFixed(2)}deg)`;
    });
    p.raf = requestAnimationFrame(this.dragFrame);
  };

  private onUp = (e: PointerEvent): void => {
    const p = this.press;
    if (!p || e.pointerId !== p.pointerId) return;
    p.dx = e.clientX - p.startX;
    p.dy = e.clientY - p.startY;
    const to = p.started ? this.findDrop(p) : null;
    this.releasePress();
    if (to) this.commit({ kind: 'move', from: p.pile, to, count: p.cards.length }, { duration: DROP_MS });
    // Let go almost where it was picked up: that was a tap with a wobble.
    else if (!p.started || Math.hypot(p.dx, p.dy) < this.geom.cw * 0.3) this.tap(p.pile, p.index);
    else this.render(true, { duration: 220 });
  };

  private releasePress(): void {
    const p = this.press;
    if (!p) return;
    this.press = null;
    cancelAnimationFrame(p.raf);
    this.dropHint.style.display = 'none';
    p.cards.forEach((c) => this.els.get(c)!.classList.remove('lifted'));
  }

  /** Put any held cards back. Everything that changes the board from elsewhere calls this first. */
  private cancelPress(): void {
    if (!this.press) return;
    const { started } = this.press;
    this.releasePress();
    if (started) this.render(true);
  }

  private findDrop(p: Press): PileId | null {
    const o = p.origins[0];
    const { cw, ch } = this.geom;
    const r: Rect = { x: o.x + p.dx, y: o.y + p.dy + p.lift, w: cw, h: ch };
    let best: PileId | null = null;
    let bestArea = cw * ch * DROP_OVERLAP;
    for (const to of this.rules.targets) {
      if (to === p.pile || !this.rules.canDrop(this.state, p.cards, to)) continue;
      const area = overlap(r, dropZone(this.state, this.geom, to, this.layout));
      if (area > bestArea) {
        bestArea = area;
        best = to;
      }
    }
    return best;
  }

  private tap(pile: PileId, index: number): void {
    const m = this.rules.bestMoveFor(this.state, pile, index);
    if (m) {
      this.commit(m);
      return;
    }
    this.render(true, { duration: 120 });
    sfx.invalid();
    for (const c of pileCards(this.state, pile).slice(index)) {
      const face = this.els.get(c)!.querySelector<HTMLElement>('.front')!;
      face.classList.remove('shake');
      void face.offsetWidth;
      face.classList.add('shake');
    }
  }

  // ─────────────────────────────── clock ───────────────────────────────

  private time(): number {
    return this.elapsed + (this.timerStart !== null ? (performance.now() - this.timerStart) / 1000 : 0);
  }

  /** Stop the clock while a menu is open. */
  setPaused(on: boolean): void {
    this.paused = on;
    this.syncClock();
  }

  private syncClock(): void {
    const run = this.clockOn && !this.paused && !document.hidden && (this.phase === 'playing' || this.phase === 'busy');
    if (!run) this.pauseClock();
    else if (this.timerStart === null) {
      this.timerStart = performance.now();
      this.tick = window.setInterval(() => this.emitHud(), 1000);
    }
  }

  private pauseClock(): void {
    this.elapsed = this.time();
    this.timerStart = null;
    clearInterval(this.tick);
  }

  private emitHud(): void {
    if (!this.state) return;
    this.ev.hud({ score: this.state.score, left: 52 - this.state.foundations.reduce((n, f) => n + f.length, 0), moves: this.state.moves, time: Math.floor(this.time()), canUndo: this.history.length > 0 && !this.won });
  }

  // ─────────────────────────────── win ───────────────────────────────

  private async onWin(): Promise<void> {
    const epoch = this.epoch;
    this.phase = 'won';
    this.pauseClock();
    clearGame(this.rules.id);
    this.emitHud();
    this.ev.autoFinishAvailable(false);
    this.ev.stuck(false);
    const { moves, score, drawCount, seed } = this.state;
    this.ev.won({ game: this.rules.id, time: Math.floor(this.elapsed), moves, score, drawCount, seed });
    await wait(420);
    if (epoch !== this.epoch) return;
    sfx.win();
    if (!reducedMotion.matches) {
      const cards = [...this.els].map(([c, el]) => ({ el, from: { ...this.layout.get(c)!, w: this.geom.cw, h: this.geom.ch }, ring: suitOf(c), spoke: rankOf(c) - 1 }));
      this.zTimers.forEach((t) => clearTimeout(t));
      this.board.classList.add('won');
      this.board.parentElement!.classList.add('finale');
      this.stopFinale = playFinale(cards, () => this.finaleStage());
      await wait(FINALE_SETTLE_MS);
    }
    if (epoch === this.epoch) this.ev.finaleDone();
  }

  private finaleStage(): FinaleStage {
    const a = this.ev.finaleArea();
    const b = this.board.getBoundingClientRect();
    return { cx: a.x + a.w / 2 - b.x, cy: a.y + a.h / 2 - b.y, radius: Math.min(a.w, a.h) / 2, cw: this.geom.cw, ch: this.geom.ch };
  }
}

const place = (x: number, y: number): string => `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0)`;
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

const sameMove = (a: Move | undefined, b: Move): boolean =>
  !!a && a.kind === b.kind && (a.kind !== 'move' || b.kind !== 'move' || (a.from === b.from && a.to === b.to && a.count === b.count));

function overlap(a: Rect, b: Rect): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}
