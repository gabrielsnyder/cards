import { Card, SUITS, randomSeed, rankOf, suitOf } from '../core/cards';
import {
  HEARTS, HeartsState, Played, QUEEN, SEATS, Seat, dealHand, nextHand, pass, passTarget, play, playable, sortHand, sumPoints, winnerOf,
} from '../core/hearts';
import { chooseCard, choosePass } from '../core/heartsAI';
import { cardFaceCompactSVG, cardFaceSVG } from './cardFace';
import { FINALE_SETTLE_MS, playFinale } from './finale';
import type { GameEvents } from './game';
import type { Rect } from './layout';
import { haptic, sfx } from './sound';
import { Settings, clearHearts, loadHearts, saveHearts } from './storage';
import type { Table } from './table';

/** The table, by seat: the player, then clockwise from the left. */
export const PLAYERS = ['You', 'Pearl', 'Hoyle', 'Dot'];

export interface HeartsEvents extends Pick<GameEvents, 'gameStarted' | 'finaleArea' | 'finaleDone' | 'toast' | 'thinking'> {
  heartsHud(h: { total: number; hand: number; points: number }): void;
  heartsAbandoned(): void;
  /** Fired the instant a hand is scored, before anything is shown. */
  heartsScored(s: HeartsState): void;
  heartsScores(s: HeartsState): void;
}

interface Spot { x: number; y: number; z: number; up: boolean; scale: number; gone?: boolean }
interface Geometry { cw: number; ch: number; reach: number; perRow: number; step: number; handY: number; rowStep: number; centre: { x: number; y: number }; seats: { x: number; y: number }[] }

const SAMPLES = 110;
const BACK_SCALE = 0.42;
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export class HeartsTable implements Table {
  state!: HeartsState;
  won = false;
  /** The trick as shown: a finished one stays on the table for a moment. */
  private shown: Played[] = [];
  private picked = new Set<Card>();
  private arrived = new Set<Card>();
  private takenBy = new Map<Card, Seat>();
  /** Goes up whenever the table is reset; anything asynchronous checks it before going on. */
  private epoch = 0;
  private busy = true;
  private paused = false;
  private resume: (() => void)[] = [];
  private els = new Map<Card, HTMLElement>();
  private plates: HTMLElement[] = [];
  private button: HTMLButtonElement;
  private geom!: Geometry;
  private compact: boolean | null = null;
  private life = new AbortController();
  private observer: ResizeObserver;
  private stopFinale: (() => void) | null = null;
  private hintTimer = 0;

  constructor(private board: HTMLElement, _settings: Settings, private ev: HeartsEvents) {
    board.dataset.game = 'hearts';
    for (const s of SEATS.slice(1)) {
      const plate = document.createElement('div');
      plate.className = 'plate';
      plate.innerHTML = `<span class="plate-name">${PLAYERS[s]}</span><span class="plate-score"><b>0</b><i></i></span>`;
      board.appendChild(plate);
      this.plates[s] = plate;
    }
    this.button = document.createElement('button');
    this.button.className = 'finish pass-btn';
    this.button.hidden = true;
    board.appendChild(this.button);
    for (let c = 0; c < 52; c++) {
      const el = document.createElement('div');
      el.className = 'card down';
      el.dataset.card = String(c);
      el.innerHTML = '<div class="card-inner"><div class="face front"></div><div class="face back"></div></div>';
      board.appendChild(el);
      this.els.set(c, el);
    }
    const { signal } = this.life;
    board.addEventListener('click', this.onClick, { signal });
    board.addEventListener('contextmenu', (e) => e.preventDefault(), { signal });
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(board);
    this.resize();
  }

  // ───────────────────────────── lifecycle ─────────────────────────────

  start(): void {
    const saved = loadHearts();
    if (!saved || saved.phase === 'gameOver') {
      void this.newGame();
      return;
    }
    this.epoch++;
    this.state = saved;
    this.begin();
    saved.tricks.forEach((t) => t.forEach((p) => this.takenBy.set(p.card, winnerOf(t))));
    this.shown = saved.trick;
    this.render(0);
    this.hud();
    void this.carryOn();
  }

  dispose(): void {
    this.epoch++;
    this.setPaused(false);
    clearTimeout(this.hintTimer);
    this.life.abort();
    this.observer.disconnect();
    this.stopFinale?.();
    this.board.classList.remove('won');
    this.board.parentElement!.classList.remove('finale');
    this.board.replaceChildren();
  }

  get inProgress(): boolean {
    const s = this.state;
    return !!s && s.phase !== 'gameOver' && (s.hand > 0 || s.trick.length + s.tricks.length > 0);
  }

  async newGame(want?: { seed: number }): Promise<void> {
    if (this.inProgress) this.ev.heartsAbandoned();
    await this.deal(dealHand(want?.seed ?? randomSeed()));
  }

  restart(): void {
    void this.newGame({ seed: this.state.seed });
  }

  /** On to the next hand of the same game. */
  async nextHand(): Promise<void> {
    if (this.state.phase === 'handOver') await this.deal(nextHand(this.state));
  }

  private begin(): void {
    this.won = false;
    this.stopFinale?.();
    this.stopFinale = null;
    this.board.classList.remove('won');
    this.board.parentElement!.classList.remove('finale');
    this.shown = [];
    this.picked.clear();
    this.arrived.clear();
    this.takenBy.clear();
    this.button.hidden = true;
    this.ev.gameStarted({ seed: this.state.seed, verified: false, drawCount: 1 });
  }

  private async deal(s: HeartsState): Promise<void> {
    const epoch = ++this.epoch;
    this.busy = true;
    this.state = s;
    this.begin();
    this.save();
    this.hud();
    // Gather the deck in the middle, then send it round the table one card at a time.
    const { cw, ch, centre } = this.geom;
    for (const [c, el] of this.els) this.put(el, { x: centre.x - cw / 2, y: centre.y - ch / 2, z: c, up: false, scale: 0.8 }, 0, 0);
    void this.board.offsetWidth;
    if (!reducedMotion.matches) {
      sfx.deal(52, 14);
      await wait(320);
      if (epoch !== this.epoch) return;
    }
    const delay = new Map<Card, number>();
    for (let i = 0; i < 13; i++) SEATS.forEach((seat) => delay.set(s.hands[seat][i], (i * 4 + seat) * 14));
    this.render(260, delay);
    await wait(reducedMotion.matches ? 50 : 1050);
    if (epoch === this.epoch) void this.carryOn();
  }

  // ───────────────────────────── play ─────────────────────────────

  /** Play for everyone else until it is the player's turn. */
  private async carryOn(): Promise<void> {
    const epoch = this.epoch;
    const stale = () => epoch !== this.epoch;
    this.busy = true;
    if (this.state.phase === 'pass') {
      this.busy = false;
      this.passButton();
      return;
    }
    while (this.state.phase === 'play') {
      await this.unpaused();
      if (stale()) return;
      const s = this.state;
      this.markTurn();
      if (s.turn === 0 && s.hands[0].length > 1) {
        this.busy = false;
        this.markPlayable();
        return;
      }
      const t = performance.now();
      const card = s.turn === 0 ? s.hands[0][0] : chooseCard(s, SAMPLES);
      await wait(Math.max(0, (s.trick.length ? 380 : 520) - (performance.now() - t)));
      if (stale()) return;
      await this.unpaused();
      if (stale()) return;
      await this.lay(card);
      if (stale()) return;
    }
    this.markTurn();
    this.finishHand();
  }

  /** Put a card on the table, and clear the trick if that completes it. */
  private async lay(card: Card): Promise<void> {
    const epoch = this.epoch;
    const before = this.state;
    const trick = [...before.trick, { seat: before.turn, card }];
    const firstHeart = !before.broken && suitOf(card) === HEARTS;
    this.state = play(before, card);
    if (this.state.phase === 'handOver' || this.state.phase === 'gameOver') this.ev.heartsScored(this.state);
    this.save();
    this.arrived.clear();
    this.shown = trick;
    this.unmark();
    this.render(280);
    sfx.place();
    if (card === QUEEN) haptic(24);
    if (firstHeart) this.ev.toast('Hearts are broken');
    if (trick.length < 4) return;
    await wait(820);
    if (epoch !== this.epoch) return;
    const w = winnerOf(trick);
    trick.forEach((p) => this.takenBy.set(p.card, w));
    this.shown = [];
    this.render(300);
    this.hud();
    if (sumPoints(trick)) this.pulse(w);
    sfx.flip();
    await wait(240);
  }

  private finishHand(): void {
    const s = this.state;
    this.busy = true;
    if (s.phase !== 'gameOver' || s.totals[0] !== Math.min(...s.totals)) {
      this.ev.heartsScores(s);
      return;
    }
    void this.celebrate();
  }

  private async celebrate(): Promise<void> {
    const epoch = this.epoch;
    this.won = true;
    sfx.win();
    this.board.classList.add('won');
    this.board.parentElement!.classList.add('finale');
    const { cw, ch, centre } = this.geom;
    const from: Rect = { x: centre.x - cw / 2, y: centre.y - ch / 2, w: cw, h: ch };
    const cards = [...this.els].map(([c, el]) => {
      this.put(el, { ...from, z: c, up: true, scale: 1 }, 0, 0);
      return { el, from, ring: suitOf(c), spoke: rankOf(c) - 1 };
    });
    this.stopFinale = playFinale(cards, () => {
      const a = this.ev.finaleArea();
      const b = this.board.getBoundingClientRect();
      return { cx: a.x + a.w / 2 - b.x, cy: a.y + a.h / 2 - b.y, radius: Math.min(a.w, a.h) / 2, cw: this.geom.cw, ch: this.geom.ch };
    });
    await wait(FINALE_SETTLE_MS);
    if (epoch === this.epoch) this.ev.heartsScores(this.state);
  }

  private onClick = (e: MouseEvent): void => {
    const target = e.target as Element;
    if (target.closest('.pass-btn')) {
      void this.passCards();
      return;
    }
    const el = target.closest<HTMLElement>('.card');
    if (!el || this.busy) return;
    const card = Number(el.dataset.card);
    if (!this.state.hands[0].includes(card)) return;
    this.clearHint();
    if (this.state.phase === 'pass') {
      if (this.picked.has(card)) this.picked.delete(card);
      else if (this.picked.size < 3) this.picked.add(card);
      else return this.refuse(el, 'Three cards only. Tap one to put it back.');
      sfx.flip();
      haptic();
      this.render(160);
      this.passButton();
      return;
    }
    if (!playable(this.state).includes(card)) return this.refuse(el, this.why(card));
    haptic();
    this.busy = true;
    const epoch = this.epoch;
    void this.lay(card).then(() => {
      if (epoch === this.epoch) void this.carryOn();
    });
  };

  /** Why a card can't be played now. */
  private why(card: Card): string {
    const { trick, hands, tricks } = this.state;
    if (trick.length && hands[0].some((c) => suitOf(c) === suitOf(trick[0].card))) {
      return `You have to follow with a ${SUITS[suitOf(trick[0].card)].slice(0, -1)}`;
    }
    if (!tricks.length) return trick.length ? 'No points on the first trick' : 'The two of clubs leads';
    return suitOf(card) === HEARTS ? 'Hearts can’t be led until they are broken' : '';
  }

  private refuse(el: HTMLElement, msg: string): void {
    const inner = el.firstElementChild as HTMLElement;
    inner.classList.remove('shake');
    void inner.offsetWidth;
    inner.classList.add('shake');
    if (msg) this.ev.toast(msg);
  }

  private passButton(): void {
    const left = 3 - this.picked.size;
    const to = PLAYERS[passTarget(0, this.state.hand)];
    this.button.hidden = false;
    this.button.disabled = left > 0;
    this.button.textContent = left === 3 ? `Choose three to pass to ${to}` : left ? `${left} more for ${to}` : `Pass to ${to}`;
  }

  private async passCards(): Promise<void> {
    if (this.busy || this.state.phase !== 'pass' || this.picked.size !== 3) return;
    const epoch = this.epoch;
    this.busy = true;
    this.button.hidden = true;
    const s = this.state;
    const before = new Set(s.hands[0]);
    this.state = pass(s, s.hands.map((h, i) => (i ? choosePass(h) : [...this.picked])));
    this.save();
    this.picked.clear();
    // What arrives stands up out of the hand for a moment, so it can be seen.
    this.state.hands[0].filter((c) => !before.has(c)).forEach((c) => this.arrived.add(c));
    this.render(420);
    sfx.place();
    await wait(1700);
    if (epoch !== this.epoch) return;
    this.arrived.clear();
    this.render(220);
    await wait(220);
    if (epoch === this.epoch) void this.carryOn();
  }

  async hint(): Promise<void> {
    if (this.busy) return;
    const cards = this.state.phase === 'pass' ? choosePass(this.state.hands[0]) : [chooseCard(this.state, SAMPLES * 2)];
    this.clearHint();
    cards.forEach((c) => this.els.get(c)!.classList.add('hint-src'));
    this.hintTimer = window.setTimeout(() => this.clearHint(), 2100);
  }

  private clearHint(): void {
    clearTimeout(this.hintTimer);
    this.board.querySelectorAll('.hint-src').forEach((e) => e.classList.remove('hint-src'));
  }

  // A played card is played, and there is no stock.
  undo(): void {}
  drawOrRecycle(): void {}
  async autoFinish(): Promise<void> {}
  settingsChanged(): void {}

  setPaused(on: boolean): void {
    this.paused = on;
    if (!on) this.resume.splice(0).forEach((f) => f());
  }

  private unpaused(): Promise<void> {
    return this.paused ? new Promise((r) => this.resume.push(r)) : Promise.resolve();
  }

  private save(): void {
    if (this.state.phase === 'gameOver') clearHearts();
    else saveHearts(this.state);
  }

  // ───────────────────────────── drawing ─────────────────────────────

  private hud(): void {
    const { totals, points, hand, phase } = this.state;
    const done = phase === 'handOver' || phase === 'gameOver';
    this.ev.heartsHud({ total: totals[0], hand: hand + 1, points: points[0] });
    for (const s of SEATS.slice(1)) {
      const [b, i] = this.plates[s].querySelectorAll('b, i');
      b.textContent = String(totals[s]);
      i.textContent = points[s] && !done ? `+${points[s]}` : '';
    }
  }

  private markTurn(): void {
    for (const s of SEATS.slice(1)) this.plates[s].classList.toggle('turn', this.state.phase === 'play' && this.state.turn === s);
  }

  private markPlayable(): void {
    const ok = new Set(playable(this.state));
    for (const c of this.state.hands[0]) this.els.get(c)!.classList.toggle('dim', !ok.has(c));
  }

  private unmark(): void {
    this.clearHint();
    this.board.querySelectorAll('.dim').forEach((e) => e.classList.remove('dim'));
  }

  private pulse(seat: Seat): void {
    if (!seat) return;
    const p = this.plates[seat];
    p.classList.remove('took');
    void p.offsetWidth;
    p.classList.add('took');
  }

  private resize(): void {
    const W = this.board.clientWidth;
    const H = this.board.clientHeight;
    if (!W || !H) return;
    // Two rows of seven when the screen is tall, so the cards stay as big as in the other games.
    const rows = W < H ? 2 : 1;
    const perRow = rows === 2 ? 7 : 13;
    const pad = W < 600 ? 3 : 20;
    const gap = rows === 2 ? 0.045 : 0.05;
    const cw = Math.min((W - pad * 2) / (perRow + (perRow - 1) * gap), H / (rows === 2 ? 5.6 : 4) / 1.4, 124);
    const ch = cw * 1.4;
    const rowStep = rows === 2 ? ch * 0.62 : 0;
    const handY = H - ch - rowStep - (H < 400 ? 4 : 14);
    const top = H < 400 ? 6 : 14;
    const northBottom = top + 44 + ch * BACK_SCALE;
    // A raised card needs room above the hand.
    const handTop = handY - ch * 0.2;
    const centre = { x: W / 2, y: (northBottom + handTop) / 2 };
    const reach = Math.max(0.1, Math.min(0.42, ((handTop - northBottom - 6) / ch - 1) / 2));
    const side = Math.max(44, Math.min(W * 0.13, W / 2 - cw * 2.4));
    this.geom = {
      cw, ch, reach, perRow, step: cw * (1 + gap), handY, rowStep, centre,
      seats: [{ x: W / 2, y: H }, { x: side, y: centre.y }, { x: W / 2, y: top + ch * BACK_SCALE + 22 }, { x: W - side, y: centre.y }],
    };
    this.board.style.setProperty('--cw', `${cw}px`);
    this.board.style.setProperty('--ch', `${ch}px`);
    this.board.style.setProperty('--radius', `${cw * 0.08}px`);
    this.board.style.setProperty('--middle', `${centre.y}px`);
    const compact = cw < 76;
    if (compact !== this.compact) {
      this.compact = compact;
      for (const [c, el] of this.els) el.querySelector('.front')!.innerHTML = compact ? cardFaceCompactSVG(c) : cardFaceSVG(c);
    }
    for (const s of SEATS.slice(1)) {
      const at = this.geom.seats[s];
      this.plates[s].style.transform = `translate(${at.x}px, ${at.y}px) translate(-50%, -50%)`;
    }
    if (this.state && !this.won) this.render(0);
  }

  private spots(): Map<Card, Spot> {
    const g = this.geom;
    const out = new Map<Card, Spot>();
    const mine = sortHand(this.state.hands[0]);
    // Once it fits in one row, it does.
    const rows = mine.length > g.perRow ? 2 : 1;
    const upper = rows === 2 ? Math.ceil(mine.length / 2) : 0;
    mine.forEach((c, i) => {
      const inUpper = i < upper;
      const n = rows === 1 ? mine.length : inUpper ? upper : mine.length - upper;
      const k = inUpper || rows === 1 ? i : i - upper;
      const raised = this.picked.has(c) || this.arrived.has(c);
      out.set(c, {
        x: this.board.clientWidth / 2 + (k - (n - 1) / 2) * g.step - g.cw / 2,
        y: g.handY + (inUpper ? 0 : g.rowStep) - (raised ? g.ch * 0.2 : 0),
        z: 300 + i, up: true, scale: 1,
      });
    });
    for (const s of SEATS.slice(1)) {
      const at = g.seats[s];
      const hand = this.state.hands[s];
      const spread = g.cw * 0.075;
      hand.forEach((c, i) => out.set(c, {
        x: at.x - g.cw / 2 + (i - (hand.length - 1) / 2) * spread,
        y: at.y - g.ch / 2 - 22 - g.ch * BACK_SCALE * 0.5,
        z: 100 + i, up: false, scale: BACK_SCALE,
      }));
    }
    // Each card lies toward whoever played it.
    const reach = [[0, g.reach], [-1.02, 0], [0, -g.reach], [1.02, 0]];
    this.shown.forEach((p, i) => out.set(p.card, {
      x: g.centre.x - g.cw / 2 + reach[p.seat][0] * g.cw, y: g.centre.y - g.ch / 2 + reach[p.seat][1] * g.ch, z: 600 + i, up: true, scale: 1,
    }));
    for (const [c, seat] of this.takenBy) {
      const at = g.seats[seat];
      out.set(c, { x: at.x - g.cw / 2, y: at.y - g.ch / 2, z: 50, up: true, scale: 0.3, gone: true });
    }
    return out;
  }

  private render(ms: number, delay?: Map<Card, number>): void {
    if (reducedMotion.matches) ms = 0;
    for (const [c, spot] of this.spots()) this.put(this.els.get(c)!, spot, ms, ms ? delay?.get(c) ?? 0 : 0);
  }

  private put(el: HTMLElement, s: Spot, ms: number, delay: number): void {
    el.style.transitionDuration = `${ms}ms`;
    el.style.transitionDelay = `${delay}ms`;
    el.style.zIndex = String(s.z);
    el.style.transform = `translate3d(${s.x.toFixed(1)}px, ${s.y.toFixed(1)}px, 0) scale(${s.scale})`;
    el.classList.toggle('down', !s.up);
    el.classList.toggle('gone', !!s.gone);
  }
}
