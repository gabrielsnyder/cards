import './styles.css';
import type { DrawCount } from './core/klondike';
import { HeartsState } from './core/hearts';
import { INKS, cardBackSVG, rosette, svgUrl } from './ui/cardBack';
import { cardFaceCompactSVG, suitDefs } from './ui/cardFace';
import { setDaylight } from './ui/daylight';
import './ui/viewport';
import { Game, GameEvents, WinSummary } from './ui/game';
import { HeartsEvents, HeartsTable, PLAYERS } from './ui/heartsTable';
import type { Table } from './ui/table';
import { setSoundEnabled, tuneTo } from './ui/sound';
import {
  GameId, Mode, ModeStats, Settings, WinRecord, addWin, loadSettings, loadStats, loadWins, modeOf, resetStats, saveSettings, saveStats,
} from './ui/storage';

declare const __BUILD__: string;

document.body.insertAdjacentHTML('afterbegin', suitDefs());

const $ = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel)!;
const app = $('#app');
const sheetWrap = $('#sheet');
const sheet = sheetWrap.querySelector<HTMLElement>('.sheet')!;
const banner = $('#banner');
const finishBtn = $<HTMLButtonElement>('#finish');
const toastEl = $('#toast');
const undoBtn = $<HTMLButtonElement>('#undoBtn');
const hintBtn = $<HTMLButtonElement>('#hintBtn');

/** The shelf: each game, and the card that stands for it. */
const GAMES: { id: GameId; name: string; card: number }[] = [
  { id: 'klondike', name: 'Klondike', card: 12 },
  { id: 'freecell', name: 'FreeCell', card: 36 },
  { id: 'hearts', name: 'Hearts', card: 24 },
];
const nameOf = (id: GameId): string => GAMES.find((g) => g.id === id)!.name;

let settings: Settings = loadSettings();
if (!GAMES.some((g) => g.id === settings.game)) settings.game = 'klondike';
let current = { seed: 0, verified: false, drawCount: 1 as DrawCount };

function applyTheme(): void {
  const root = document.documentElement;
  root.dataset.felt = settings.felt;
  setSoundEnabled(settings.sound);
  setDaylight(settings.daylight);
  $('.hud').classList.toggle('hidden', !settings.showStatus);
  const felt = getComputedStyle(root).getPropertyValue('--felt-2').trim();
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', felt);
}

/** Engrave the backs for the deal on the table. */
function applyBack(): void {
  document.documentElement.style.setProperty('--back', svgUrl(cardBackSVG(current.seed, settings.back)));
}
applyTheme();

// ───────────────────────────── formatting ─────────────────────────────

const fmtTime = (s: number | null): string => {
  if (s === null) return '–';
  const m = Math.floor(s / 60);
  const pad = (n: number) => String(n).padStart(2, '0');
  const sec = pad(Math.floor(s % 60));
  return m >= 60 ? `${Math.floor(m / 60)}:${pad(m % 60)}:${sec}` : `${m}:${sec}`;
};
const fmtNum = (n: number | null): string => (n === null ? '–' : n.toLocaleString('en-US'));
const fmtDeal = (seed: number): string => `<span class="deal-id">No. ${fmtNum(seed)}</span>`;

let toastTimer = 0;
function toast(msg: string): void {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toastEl.classList.remove('show'), 2800);
}

// ───────────────────────────── results ─────────────────────────────

/** What was played, in words: only Klondike comes in two kinds. */
const variant = (game: GameId, draw: DrawCount): string => (game === 'klondike' ? `draw ${draw}` : nameOf(game));

function recordLoss(game: GameId, drawCount: DrawCount, time: number): void {
  const stats = loadStats();
  const m = stats[modeOf(game, drawCount)];
  m.played++;
  m.streak = 0;
  m.totalTime += time;
  saveStats(stats);
}

interface WinResult { win: WinSummary; best: { time: boolean; moves: boolean; score: boolean }; mode: ModeStats }

function recordWin(w: WinSummary): WinResult {
  const stats = loadStats();
  const m = stats[modeOf(w.game, w.drawCount)];
  const beats = {
    time: m.bestTime === null || w.time < m.bestTime,
    moves: m.bestMoves === null || w.moves < m.bestMoves,
    score: m.bestScore === null || w.score > m.bestScore,
  };
  m.played++;
  m.won++;
  m.streak++;
  m.bestStreak = Math.max(m.bestStreak, m.streak);
  m.totalTime += w.time;
  if (beats.time) m.bestTime = w.time;
  if (beats.moves) m.bestMoves = w.moves;
  if (beats.score) m.bestScore = w.score;
  saveStats(stats);
  addWin({ ...w, back: settings.back, at: Date.now() });
  // The first win in a mode isn't a record; only flag genuine improvements.
  return { win: w, best: m.won > 1 ? beats : { time: false, moves: false, score: false }, mode: m };
}

let lastWin: WinResult | null = null;

/** Room for the finale: between the status bar and the result sheet, or beside the sheet in landscape. */
function finaleArea(): { x: number; y: number; w: number; h: number } {
  const margin = 8;
  const top = parseFloat(getComputedStyle($('.hud')).paddingTop) || margin;
  const showing = !sheetWrap.hidden && sheetWrap.dataset.kind === 'win';
  if (innerWidth > innerHeight) {
    const w = innerWidth * (innerHeight < 500 ? 0.52 : 0.56);
    return { x: margin, y: margin, w: w - margin * 2, h: innerHeight - margin * 2 };
  }
  // offsetTop ignores the sheet's opening animation, so this is where it will come to rest.
  const medallion = 40;
  const bottom = showing ? sheet.offsetTop - medallion : innerHeight * 0.55;
  return { x: margin, y: top, w: innerWidth - margin * 2, h: bottom - margin - top };
}

const events: GameEvents & HeartsEvents = {
  hud(h) {
    $('#score').textContent = fmtNum(settings.game === 'klondike' ? h.score : h.left);
    $('#moves').textContent = fmtNum(h.moves);
    // The display face has digits of different widths; fixed cells keep the clock from jittering.
    $('#time').innerHTML = fmtTime(h.time).replace(/\d/g, '<i>$&</i>');
    undoBtn.disabled = !h.canUndo;
  },
  autoFinishAvailable(on) {
    finishBtn.hidden = !on;
  },
  stuck(on) {
    banner.hidden = !on;
  },
  abandoned(g) {
    recordLoss(g.game, g.drawCount, g.time);
  },
  gameStarted(g) {
    current = g;
    lastWin = null;
    applyBack();
    tuneTo(g.seed);
  },
  won(w) {
    lastWin = recordWin(w);
  },
  finaleDone() {
    if (sheetWrap.hidden) winSheet();
  },
  heartsHud(h) {
    $('#score').textContent = fmtNum(h.total);
    $('#time').textContent = String(h.hand);
    $('#moves').textContent = String(h.points);
  },
  heartsAbandoned() {
    recordLoss('hearts', 1, 0);
  },
  heartsScored: recordHearts,
  heartsScores: heartsSheet,
  finaleArea,
  toast,
  thinking(on) {
    hintBtn.classList.toggle('thinking', on);
  },
};

let game!: Table;
/** Put a game on the table, picking it up where it was left. */
function openGame(): void {
  const labels = { klondike: ['Score', 'Time', 'Moves'], freecell: ['To go', 'Time', 'Moves'], hearts: ['Score', 'Hand', 'Taken'] }[settings.game];
  document.querySelectorAll('.stat .label').forEach((el, i) => (el.textContent = labels[i]));
  undoBtn.hidden = settings.game === 'hearts';
  finishBtn.hidden = true;
  banner.hidden = true;
  game = settings.game === 'hearts' ? new HeartsTable($('#board'), settings, events) : new Game($('#board'), settings.game, settings, events);
  game.start();
}
openGame();

function switchGame(id: GameId): void {
  closeSheet();
  if (id === settings.game) return;
  game.dispose();
  settings = { ...settings, game: id };
  saveSettings(settings);
  openGame();
}

// ───────────────────────────── sheets ─────────────────────────────

let dismissable = true;
let returnFocus: Element | null = null;

function openSheet(label: string, html: string, opts: { kind?: string; dismissable?: boolean } = {}): void {
  if (sheetWrap.hidden) returnFocus = document.activeElement;
  sheet.innerHTML = html;
  sheet.scrollTop = 0;
  sheet.setAttribute('aria-label', label);
  sheetWrap.dataset.kind = opts.kind ?? '';
  dismissable = opts.dismissable ?? true;
  sheetWrap.hidden = false;
  app.inert = true;
  game.setPaused(true);
  sheet.focus({ preventScroll: true });
}

function closeSheet(): void {
  sheetWrap.hidden = true;
  app.inert = false;
  game.setPaused(false);
  if (returnFocus instanceof HTMLElement) returnFocus.blur();
}

/** Leave the current sheet. After a win that leads back to the result, not to an empty table. */
function dismissSheet(): void {
  if (game.won && lastWin && sheetWrap.dataset.kind !== 'win') winSheet();
  else closeSheet();
}

const medallion = (seed: number, ink: string): string => {
  const [c1, c2] = INKS[ink] ?? INKS.crimson;
  return `<svg class="medallion" viewBox="0 0 200 200" aria-hidden="true"><defs><linearGradient id="seal" x1="0" y1="0" x2="1" y2="1"><stop stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient></defs>
    <circle cx="100" cy="100" r="99" fill="var(--gold)"/><circle cx="100" cy="100" r="95" fill="url(#seal)"/>
    <path d="${rosette(seed, 100, 100, 88)}" fill="none" stroke="#fbf3e0" stroke-width="1.1" opacity=".9"/><circle cx="100" cy="100" r="5" fill="#fbf3e0"/></svg>`;
};

const figure = (label: string, value: string, best = false): string =>
  `<div class="figure"><dt>${label}</dt><dd>${value}</dd>${best ? '<span class="best">New best</span>' : ''}</div>`;

function recordHearts(s: HeartsState): void {
  const stats = loadStats();
  const m = stats.hearts;
  if (s.points[0] === 26) m.moons = (m.moons ?? 0) + 1;
  if (s.phase === 'gameOver') {
    const won = s.totals[0] === Math.min(...s.totals);
    m.played++;
    m.streak = won ? m.streak + 1 : 0;
    m.bestStreak = Math.max(m.bestStreak, m.streak);
    if (won) {
      m.won++;
      m.bestScore = Math.min(m.bestScore ?? Infinity, s.totals[0]);
      addWin({ game: 'hearts', seed: s.seed, drawCount: 1, time: 0, moves: s.history.length, score: s.totals[0], back: settings.back, at: Date.now() });
    }
  }
  saveStats(stats);
}

function winSheet(): void {
  if (!lastWin) return;
  const { win: w, best, mode } = lastWin;
  openSheet('You won', `
    ${medallion(w.seed, settings.back)}
    <h2>It came out.</h2>
    <p class="muted">Deal ${fmtDeal(w.seed)}, ${variant(w.game, w.drawCount)}</p>
    <dl class="figures ${w.game === 'klondike' ? 'four' : 'three'}">
      ${figure('Time', fmtTime(w.time), best.time)}
      ${figure('Moves', fmtNum(w.moves), best.moves)}
      ${w.game === 'klondike' ? figure('Score', fmtNum(w.score), best.score) : ''}
      ${figure('Streak', fmtNum(mode.streak))}
    </dl>
    <div class="actions">
      <button class="btn" data-action="cabinet">Deals won</button>
      <button class="btn primary" data-action="deal">Deal again</button>
    </div>`, { kind: 'win', dismissable: false });
}

/** The score after each hand, and at the end of the game. */
function heartsSheet(s: HeartsState): void {
  const over = s.phase === 'gameOver';
  const low = Math.min(...s.totals);
  const winner = s.totals.indexOf(low);
  const last = s.history[s.history.length - 1];
  const moon = last.filter((p) => p === 26).length === 3 ? last.indexOf(0) : -1;
  const title = over ? (winner ? `${PLAYERS[winner]} wins` : 'You won')
    : moon >= 0 ? `${PLAYERS[moon]} shot the moon` : `Hand ${s.hand + 1}`;
  const note = over ? `After ${s.history.length} hands`
    : moon >= 0 ? 'Every point in one hand, so everyone else takes 26.' : 'Lowest score wins when someone reaches 100.';
  const order = PLAYERS.map((_, i) => i).sort((a, b) => s.totals[a] - s.totals[b]);
  openSheet(title, `
    ${over && !winner ? medallion(s.seed, settings.back) : ''}
    <h2>${title}</h2>
    <p class="muted">${note}</p>
    <dl class="ledger scores">${order.map((i) => `<div class="${i ? '' : 'you'}"><dt>${PLAYERS[i]}</dt><dd><small>+${last[i]}</small>${s.totals[i]}</dd></div>`).join('')}</dl>
    <div class="actions">${over
      ? '<button class="btn primary" data-action="deal">New game</button>'
      : '<button class="btn primary" data-action="next-hand">Next hand</button>'}</div>`, { kind: over && !winner ? 'win' : 'scores', dismissable: false });
}

function menuSheet(): void {
  const won = loadWins().length;
  openSheet('Menu', `
    <div class="shelf">${GAMES.map((g) => `<button data-game="${g.id}" aria-pressed="${g.id === settings.game}"><span class="shelf-card">${cardFaceCompactSVG(g.card)}</span>${g.name}</button>`).join('')}</div>
    <p class="muted">Deal ${fmtDeal(current.seed)}${settings.game === 'klondike' ? `, draw ${current.drawCount}` : ''}${current.verified ? ', winnable' : ''}</p>
    <div class="menu-list">
      <button data-action="new">${settings.game === 'hearts' ? 'New game' : 'New deal'} <small>${settings.game === 'klondike' ? `Draw ${settings.drawCount}` : ''}</small></button>
      <button data-action="restart">Restart this ${settings.game === 'hearts' ? 'game' : 'deal'}</button>
      <button data-action="cabinet">Deals won <small>${won || ''}</small></button>
      <button data-action="stats">Statistics</button>
      <button data-action="settings">Settings</button>
      <button data-action="help">How to play</button>
    </div>
    <p class="colophon">Build ${__BUILD__}</p>`);
}

const FELTS: [string, string][] = [['green', '#1d5a45'], ['blue', '#234f70'], ['burgundy', '#6a2433'], ['slate', '#3a414c'], ['sand', '#94714a']];
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

function settingsSheet(): void {
  const sw = (key: keyof Settings, label: string, sub = '') => `
    <div class="row"><span>${label}${sub ? `<span class="sub">${sub}</span>` : ''}</span>
    <button class="switch" role="switch" aria-checked="${settings[key]}" data-toggle="${key}" aria-label="${label}"></button></div>`;
  openSheet('Settings', `
    <h2>Settings</h2>
    <h3>Play</h3>
    <div class="row"><span>Klondike draw<span class="sub">Cards turned from the stock at a time</span></span>
      <div class="seg">
        <button data-draw="1" aria-pressed="${settings.drawCount === 1}">1</button>
        <button data-draw="3" aria-pressed="${settings.drawCount === 3}">3</button>
      </div></div>
    ${sw('winnableOnly', 'Winnable deals only', 'Each deal is solved before you see it')}
    ${sw('autoPlay', 'Play up automatically', 'Moves cards to the foundations once nothing could still need them')}
    ${sw('leftHanded', 'Left-handed', 'Puts the stock, or the free cells, on the right')}
    <h3>Table</h3>
    <div class="row"><span>Cloth</span><div class="swatches">${FELTS.map(([k, c]) => `<button class="swatch" style="background:${c}" data-felt="${k}" aria-pressed="${settings.felt === k}" aria-label="${cap(k)}"></button>`).join('')}</div></div>
    <div class="row"><span>Card backs<span class="sub">The engraving is different for every deal</span></span></div>
    <div class="backs">${Object.keys(INKS).map((k) => `<button class="mini-back" data-back="${k}" aria-pressed="${settings.back === k}" aria-label="${cap(k)}">${cardBackSVG(current.seed, k).replace(/id="g"/, `id="g-${k}"`).replace(/url\(#g\)/g, `url(#g-${k})`)}</button>`).join('')}</div>
    ${sw('daylight', 'Light follows the day', 'Morning sun, evening lamplight')}
    ${sw('sound', 'Sound')}
    ${sw('showStatus', 'Show score and time')}
    <div class="actions"><button class="btn primary" data-action="dismiss">Done</button></div>`);
}

const MODES: [Mode, string][] = [['draw1', 'Draw 1'], ['draw3', 'Draw 3'], ['freecell', 'FreeCell'], ['hearts', 'Hearts']];

function statsSheet(mode: Mode = modeOf(settings.game, settings.drawCount)): void {
  const m = loadStats()[mode];
  const pct = m.played ? Math.round((m.won / m.played) * 100) : 0;
  openSheet('Statistics', `
    <h2>Statistics</h2>
    <div class="seg">
      ${MODES.map(([k, label]) => `<button data-statmode="${k}" aria-pressed="${mode === k}">${label}</button>`).join('')}
    </div>
    <dl class="figures">
      ${figure('Won', `${pct}<small>%</small>`)}
      ${figure('Games', `${fmtNum(m.won)}<small> of ${fmtNum(m.played)}</small>`)}
      ${figure('Streak', fmtNum(m.streak))}
      ${figure('Best streak', fmtNum(m.bestStreak))}
      ${mode === 'hearts' ? `${figure('Lowest score', fmtNum(m.bestScore))}${figure('Moons shot', fmtNum(m.moons ?? 0))}` : `
      ${figure('Best time', fmtTime(m.bestTime))}
      ${figure('Fewest moves', fmtNum(m.bestMoves))}
      ${mode === 'freecell' ? '' : figure('High score', fmtNum(m.bestScore))}
      ${figure('Time played', fmtTime(Math.round(m.totalTime)))}`}
    </dl>
    <div class="actions">
      <button class="btn" data-action="reset-stats">Reset</button>
      <button class="btn primary" data-action="dismiss">Done</button>
    </div>`);
}

const backImage = (w: WinRecord): string => `<img alt="" loading="lazy" src="${svgUrl(cardBackSVG(w.seed, w.back)).slice(5, -2)}">`;

/** Every deal won, shown by its back. */
function cabinetSheet(all = false): void {
  const wins = loadWins();
  const shown = all ? wins.length : 24;
  const items = wins.map((w, i) => ({ w, i })).reverse().slice(0, shown);
  openSheet('Deals won', `
    <h2>Deals won</h2>
    <p class="muted">${wins.length ? 'Every deal has a back of its own, engraved from its number. Win one and it is kept here.' : 'Every deal has a back of its own, engraved from its number. Win one and it will be kept here.'}</p>
    ${wins.length ? `<div class="cabinet">${items.map(({ w, i }) => `<button data-win="${i}" aria-label="Deal ${w.seed}">${backImage(w)}</button>`).join('')}</div>` : `<div class="cabinet empty">${'<span></span>'.repeat(4)}</div>`}
    ${wins.length > shown ? `<div class="actions"><button class="btn" data-action="cabinet-all">Show all ${fmtNum(wins.length)}</button></div>` : ''}
    <div class="actions"><button class="btn primary" data-action="dismiss">Done</button></div>`);
}

function keepsakeSheet(i: number): void {
  const w = loadWins()[i];
  if (!w) return;
  const date = new Date(w.at).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
  openSheet(`Deal ${w.seed}`, `
    <div class="keepsake">${backImage(w)}</div>
    <h2>${fmtDeal(w.seed)}</h2>
    <p class="muted">Won ${date}, ${variant(w.game ?? 'klondike', w.drawCount)}</p>
    <dl class="figures ${w.game && w.game !== 'klondike' ? 'two' : 'three'}">${w.game === 'hearts' ? figure('Score', fmtNum(w.score)) + figure('Hands', fmtNum(w.moves)) : `${figure('Time', fmtTime(w.time))}${figure('Moves', fmtNum(w.moves))}${w.game === 'freecell' ? '' : figure('Score', fmtNum(w.score))}`}</dl>
    <div class="actions">
      <button class="btn" data-action="cabinet">Back</button>
      <button class="btn primary" data-replay="${i}">Play it again</button>
    </div>`, { kind: 'keepsake' });
}

function helpSheet(): void {
  if (settings.game === 'hearts') {
    openSheet('How to play', `
    <h2>How to play Hearts</h2>
    <p>Take as few points as you can. Every heart you take is one point, and the queen of spades is thirteen. When someone reaches 100, the lowest score wins.</p>
    <p>Each hand starts by passing three cards: left, then right, then across, then a hand with no pass.</p>
    <p>The two of clubs leads. Follow the suit that was led if you can; if you can’t, play anything. The highest card of the suit led takes the trick, aces high, and leads the next.</p>
    <p>Hearts can’t be led until one has been played on another suit, and no points can be played on the first trick.</p>
    <p><b>Shooting the moon:</b> take all 26 points in one hand and everyone else gets 26 instead.</p>
    <h3>Good to know</h3>
    <p><b>Tap</b> a card to play it. Cards you can’t play are dimmed. <b>Hint</b> suggests what an opponent would do in your seat.</p>
    <p>Pearl, Hoyle and Dot see only their own cards. They remember what has been played and work out the rest, as you do.</p>
    <div class="actions"><button class="btn primary" data-action="dismiss">Done</button></div>`);
    return;
  }
  if (settings.game === 'freecell') {
    openSheet('How to play', `
    <h2>How to play FreeCell</h2>
    <p>Every card is face up from the start, so nothing is left to luck. Build each suit from Ace to King on the four foundations.</p>
    <p>In the columns, build down in alternating colors. Any card or run can go into an empty column.</p>
    <p>The four free cells each hold one card. They are also what lets you move a run: the more cells and columns you have empty, the longer the run you can move at once.</p>
    <h3>Good to know</h3>
    <p><b>Tap</b> a card to send it to its best spot; it goes to a free cell only when nothing better is open. Or <b>drag</b> it yourself. <b>Hint</b> shows the next move of a line that wins, when it can find one.</p>
    <p>Keep cells empty as long as you can, and dig for the Aces and twos first.</p>
    <div class="actions"><button class="btn primary" data-action="dismiss">Done</button></div>`);
    return;
  }
  openSheet('How to play', `
    <h2>How to play Klondike</h2>
    <p>Build each suit from Ace to King on the four foundations.</p>
    <p>In the seven columns, build down in alternating colors: a red 6 on a black 7. A run of cards moves together, and only a King can fill an empty column.</p>
    <p>Tap the stock to turn cards. When it runs out, tap the empty place to turn the pile over and go through it again.</p>
    <h3>Good to know</h3>
    <p><b>Tap</b> a card to send it to its best spot, or <b>drag</b> it yourself. <b>Hint</b> shows the next move of a line that wins, when it can find one. <b>Undo</b> goes all the way back to the deal.</p>
    <h3>Scoring</h3>
    <dl class="ledger">
      <div><dt>To a foundation</dt><dd>+10</dd></div>
      <div><dt>Waste to a column</dt><dd>+5</dd></div>
      <div><dt>Turning a card face up</dt><dd>+5</dd></div>
      <div><dt>Foundation back to a column</dt><dd>−15</dd></div>
      <div><dt>Turning the stock over</dt><dd>−100</dd></div>
      <div><dt>The same, in Draw 3</dt><dd>−20</dd></div>
    </dl>
    <p class="muted keys">Keys: <kbd>Space</kbd> draw, <kbd>Z</kbd> undo, <kbd>H</kbd> hint, <kbd>N</kbd> new deal</p>
    <div class="actions"><button class="btn primary" data-action="dismiss">Done</button></div>`);
}

/** Do something that gives up the current game, asking first if there's a game to lose. */
let onConfirm: (() => void) | null = null;
function ask(title: string, detail: string, verb: string, then: () => void): void {
  onConfirm = then;
  openSheet(title, `
    <h2>${title}</h2>
    <p class="muted">${detail}</p>
    <div class="actions">
      <button class="btn" data-action="dismiss">Cancel</button>
      <button class="btn primary" data-action="confirm">${verb}</button>
    </div>`, { kind: 'ask' });
}

function startOver(title: string, verb: string, start: () => void): void {
  const go = () => {
    closeSheet();
    start();
  };
  if (game.inProgress) ask(title, 'The game on the table will count as a loss.', verb, go);
  else go();
}

const newDeal = () => startOver(settings.game === 'hearts' ? 'Start a new game?' : 'Start a new deal?', settings.game === 'hearts' ? 'New game' : 'New deal', () => void game.newGame());

// ───────────────────────────── input ─────────────────────────────

function change(patch: Partial<Settings>): void {
  settings = { ...settings, ...patch };
  saveSettings(settings);
  applyTheme();
  game.settingsChanged(settings);
}

const press = (t: HTMLElement) => t.parentElement!.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b === t)));

const ACTIONS: Record<string, () => void> = {
  menu: menuSheet,
  new: newDeal,
  /** From the result, or from a game with no moves left: there is nothing to confirm. */
  deal: () => {
    closeSheet();
    void game.newGame();
  },
  'next-hand': () => {
    closeSheet();
    if (game instanceof HeartsTable) void game.nextHand();
  },
  restart: () => startOver(settings.game === 'hearts' ? 'Restart this game?' : 'Restart this deal?', 'Restart', () => game.restart()),
  undo: () => game.undo(),
  hint: () => void game.hint(),
  stats: () => statsSheet(),
  cabinet: () => cabinetSheet(),
  'cabinet-all': () => cabinetSheet(true),
  settings: settingsSheet,
  help: helpSheet,
  confirm: () => onConfirm?.(),
  dismiss: dismissSheet,
  'reset-stats': () => ask('Reset statistics?', 'Clears wins, streaks and records for every game. The deals you have won stay in the cabinet.', 'Reset', () => {
    resetStats();
    statsSheet();
  }),
};

document.addEventListener('click', (e) => {
  const t = (e.target as Element).closest<HTMLElement>('button, .scrim');
  if (!t) return;
  const { action, toggle, draw, felt, back, statmode, win, replay, game: pick } = t.dataset;
  if (t.classList.contains('scrim') && !dismissable) return;
  if (action) ACTIONS[action]();
  else if (pick) switchGame(pick as GameId);
  else if (toggle) {
    const on = t.getAttribute('aria-checked') !== 'true';
    t.setAttribute('aria-checked', String(on));
    change({ [toggle]: on });
  } else if (draw) {
    const d = Number(draw) as DrawCount;
    if (d === settings.drawCount) return;
    change({ drawCount: d });
    press(t);
    if (settings.game !== 'klondike') return;
    if (game.inProgress) toast(`Draw ${d} starts with your next deal`);
    else if (!game.won) void game.newGame();
  } else if (felt) {
    change({ felt });
    press(t);
  } else if (back) {
    change({ back });
    applyBack();
    press(t);
  } else if (statmode) statsSheet(statmode as Mode);
  else if (win) keepsakeSheet(Number(win));
  else if (replay) {
    const w = loadWins()[Number(replay)];
    startOver('Play this deal again?', 'Deal it', () => {
      if ((w.game ?? 'klondike') !== settings.game) switchGame(w.game ?? 'klondike');
      void game.newGame({ seed: w.seed, drawCount: w.drawCount, verified: true });
    });
  }
});

finishBtn.addEventListener('click', () => void game.autoFinish());

document.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (!sheetWrap.hidden) {
    if (k === 'escape' && dismissable) dismissSheet();
    return;
  }
  if (e.metaKey || e.ctrlKey) {
    if (k === 'z') {
      e.preventDefault();
      game.undo();
    }
    return;
  }
  if (k === ' ' && document.activeElement instanceof HTMLButtonElement && document.activeElement.matches(':focus-visible')) return;
  if (k === 'z' || k === 'u' || k === 'backspace') game.undo();
  else if (k === 'h') void game.hint();
  else if (k === 'n') newDeal();
  else if (k === ' ' || k === 'd') {
    e.preventDefault();
    game.drawOrRecycle();
  } else if (k === 'escape') menuSheet();
});

/*
 * Updates. A home-screen app is rarely relaunched from scratch on iOS: it's resumed from the
 * background. So check for a new service worker on every resume, and when one takes over,
 * reload into the new build. Game state is saved continuously, so the reload is seamless;
 * it's deferred only if you're mid-game and didn't just come back to the app.
 */
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  const hadController = !!navigator.serviceWorker.controller;
  let resumedAt = performance.now();
  let pendingReload = false;
  let reloading = false;
  const reload = () => {
    if (reloading) return;
    reloading = true;
    location.reload();
  };
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`, { updateViaCache: 'none' });
  });
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController) return; // first install, already on the latest build
    if ((!game.inProgress && sheetWrap.hidden) || performance.now() - resumedAt < 15000) reload();
    else pendingReload = true;
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    resumedAt = performance.now();
    if (pendingReload) reload();
    else void navigator.serviceWorker.getRegistration().then((r) => r?.update());
  });
}

if (import.meta.env.DEV) Object.defineProperty(window, '__game', { get: () => game });
