import './styles.css';

declare const __BUILD__: string;
import { suitDefs } from './ui/cardFace';
import { Game, WinSummary } from './ui/game';
import { setSoundEnabled } from './ui/sound';
import { ModeStats, Settings, loadSettings, loadStats, resetStats, saveSettings, saveStats } from './ui/storage';

document.body.insertAdjacentHTML('afterbegin', suitDefs());

const $ = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel)!;
const board = $('#board');
const sheetWrap = $('#sheet');
const sheet = sheetWrap.querySelector<HTMLElement>('.sheet')!;
const banner = $('#banner');
const finishBtn = $<HTMLButtonElement>('#finish');
const toastEl = $('#toast');
const undoBtn = $<HTMLButtonElement>('#undoBtn');
const hintBtn = $<HTMLButtonElement>('#hintBtn');

let settings: Settings = loadSettings();
let current = { seed: 0, verified: false, drawCount: 1 as 1 | 3 };

function applyTheme(): void {
  const root = document.documentElement;
  root.dataset.felt = settings.felt;
  root.dataset.back = settings.back;
  root.dataset.suits = settings.suitColors;
  setSoundEnabled(settings.sound);
  $('.hud').classList.toggle('hidden', !settings.showStatus);
  const felt = getComputedStyle(root).getPropertyValue('--felt-2').trim();
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', felt || '#0d4a2f');
}
applyTheme();

const fmtTime = (s: number | null): string => {
  if (s === null) return '—';
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`;
};

let toastTimer = 0;
function toast(msg: string): void {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toastEl.classList.remove('show'), 2600);
}

const modeKey = (d: 1 | 3): 'draw1' | 'draw3' => (d === 1 ? 'draw1' : 'draw3');

function recordLoss(drawCount: 1 | 3, time: number): void {
  const stats = loadStats();
  const m = stats[modeKey(drawCount)];
  m.played++;
  m.streak = 0;
  m.totalTime += time;
  saveStats(stats);
}

function recordWin(w: WinSummary): { time: boolean; moves: boolean; score: boolean; m: ModeStats } {
  const stats = loadStats();
  const m = stats[modeKey(w.drawCount)];
  const best = {
    time: m.bestTime === null || w.time < m.bestTime,
    moves: m.bestMoves === null || w.moves < m.bestMoves,
    score: m.bestScore === null || w.score > m.bestScore,
  };
  m.played++;
  m.won++;
  m.streak++;
  m.bestStreak = Math.max(m.bestStreak, m.streak);
  m.totalTime += w.time;
  if (best.time) m.bestTime = w.time;
  if (best.moves) m.bestMoves = w.moves;
  if (best.score) m.bestScore = w.score;
  saveStats(stats);
  // First win in a mode isn't a "record"; only flag genuine improvements.
  if (m.won === 1) return { time: false, moves: false, score: false, m };
  return { ...best, m };
}

const game = new Game(board, settings, {
  hud(h) {
    $('#score').textContent = String(h.score);
    $('#moves').textContent = String(h.moves);
    $('#time').textContent = fmtTime(h.time);
    undoBtn.disabled = !game?.canUndo;
  },
  autoFinishAvailable(on) {
    finishBtn.hidden = !on;
  },
  stuck(on) {
    banner.hidden = !on;
  },
  win(w) {
    banner.hidden = true;
    undoBtn.disabled = true;
    const r = recordWin(w);
    game.markCounted();
    openSheet(`
      <div class="win-head">
        <p class="big">You won</p>
        <p class="muted">Deal <span class="deal-id">#${w.seed}</span> · Draw ${w.drawCount}</p>
      </div>
      <div class="stats-grid">
        <div class="tile"><span>Time</span><b>${fmtTime(w.time)}${r.time ? '<span class="badge">BEST</span>' : ''}</b></div>
        <div class="tile"><span>Moves</span><b>${w.moves}${r.moves ? '<span class="badge">BEST</span>' : ''}</b></div>
        <div class="tile"><span>Score</span><b>${w.score}${r.score ? '<span class="badge">BEST</span>' : ''}</b></div>
        <div class="tile"><span>Win streak</span><b>${r.m.streak}</b></div>
      </div>
      <div class="actions">
        <button class="btn" data-action="stats">Statistics</button>
        <button class="btn primary" data-action="new">New game</button>
      </div>`, { dismissable: false });
  },
  gameStarted(g) {
    current = { seed: g.seed, verified: g.verified, drawCount: g.drawCount };
    if (g.abandoned && !g.abandoned.counted) recordLoss(g.abandoned.state.drawCount, g.abandoned.elapsed);
    undoBtn.disabled = true;
  },
  toast,
  thinking(on) {
    hintBtn.classList.toggle('thinking', on);
  },
});
game.start();

// ───────────────────────────── sheets ─────────────────────────────

let sheetDismissable = true;
function openSheet(html: string, opts: { dismissable?: boolean } = {}): void {
  sheet.innerHTML = html;
  sheetDismissable = opts.dismissable ?? true;
  sheetWrap.hidden = false;
}
function closeSheet(): void {
  sheetWrap.hidden = true;
}

function menuSheet(): void {
  openSheet(`
    <h2>Solitaire</h2>
    <div class="menu-list">
      <button data-action="new">New game <small>Draw ${settings.drawCount}</small></button>
      <button data-action="restart">Restart this deal</button>
      <button data-action="stats">Statistics</button>
      <button data-action="settings">Settings</button>
      <button data-action="help">How to play</button>
    </div>
    <p class="muted">Deal <span class="deal-id">#${current.seed}</span> · Draw ${current.drawCount}${current.verified ? ' · Verified winnable' : ''}</p>
    <p class="muted">Build ${__BUILD__}</p>`);
}

const FELTS: [string, string][] = [['green', '#1b7a4b'], ['blue', '#1f5f8f'], ['burgundy', '#7f2236'], ['slate', '#3b4250'], ['sand', '#b48a55']];
const BACKS: [string, string][] = [['crimson', '#b3202f'], ['navy', '#1f3f86'], ['forest', '#2f6b3e'], ['plum', '#6a2f86'], ['graphite', '#4a4f59']];

function settingsSheet(): void {
  const sw = (key: keyof Settings, label: string, sub = '') => `
    <div class="row"><label>${label}${sub ? `<span class="sub">${sub}</span>` : ''}</label>
    <button class="switch" role="switch" aria-checked="${settings[key]}" data-toggle="${key}" aria-label="${label}"></button></div>`;
  openSheet(`
    <h2>Settings</h2>
    <h3>Game</h3>
    <div class="row"><label>Draw<span class="sub">Cards turned from the stock at a time</span></label>
      <div class="seg">
        <button data-draw="1" aria-pressed="${settings.drawCount === 1}">1</button>
        <button data-draw="3" aria-pressed="${settings.drawCount === 3}">3</button>
      </div></div>
    ${sw('winnableOnly', 'Winnable deals only', 'Every deal is checked by a solver first')}
    ${sw('autoPlay', 'Auto-play to foundations', 'Moves cards up when nothing could still need them')}
    ${sw('leftHanded', 'Left-handed layout', 'Stock on the right')}
    <h3>Table</h3>
    <div class="row"><label>Suit colours<span class="sub">Four-colour: clubs blue, diamonds orange</span></label>
      <div class="seg">
        <button data-suits="four" aria-pressed="${settings.suitColors === 'four'}">Four</button>
        <button data-suits="classic" aria-pressed="${settings.suitColors === 'classic'}">Classic</button>
      </div></div>
    <div class="row"><label>Felt</label><div class="swatches">${FELTS.map(([k, c]) => `<button class="swatch" style="background:${c}" data-felt="${k}" aria-pressed="${settings.felt === k}" aria-label="${k}"></button>`).join('')}</div></div>
    <div class="row"><label>Card back</label><div class="swatches">${BACKS.map(([k, c]) => `<button class="swatch cardback" style="background:${c}" data-back="${k}" aria-pressed="${settings.back === k}" aria-label="${k}"></button>`).join('')}</div></div>
    ${sw('sound', 'Sound')}
    ${sw('showStatus', 'Show score and timer')}
    <div class="actions"><button class="btn" data-action="close">Done</button></div>`);
}

function statsSheet(mode: 1 | 3 = settings.drawCount): void {
  const m = loadStats()[modeKey(mode)];
  const pct = m.played ? Math.round((m.won / m.played) * 100) : 0;
  openSheet(`
    <h2>Statistics</h2>
    <div class="seg">
      <button data-statmode="1" aria-pressed="${mode === 1}">Draw 1</button>
      <button data-statmode="3" aria-pressed="${mode === 3}">Draw 3</button>
    </div>
    <div class="stats-grid">
      <div class="tile"><span>Played</span><b>${m.played}</b></div>
      <div class="tile"><span>Won</span><b>${m.won} <small class="muted">${pct}%</small></b></div>
      <div class="tile"><span>Streak</span><b>${m.streak}</b></div>
      <div class="tile"><span>Best streak</span><b>${m.bestStreak}</b></div>
      <div class="tile"><span>Best time</span><b>${fmtTime(m.bestTime)}</b></div>
      <div class="tile"><span>Fewest moves</span><b>${m.bestMoves ?? '—'}</b></div>
      <div class="tile"><span>High score</span><b>${m.bestScore ?? '—'}</b></div>
      <div class="tile"><span>Time played</span><b>${fmtTime(Math.round(m.totalTime))}</b></div>
    </div>
    <div class="actions">
      <button class="btn danger" data-action="reset-stats">Reset</button>
      <button class="btn primary" data-action="close">Done</button>
    </div>`);
}

function helpSheet(): void {
  openSheet(`
    <h2>How to play</h2>
    <p>Build each suit up from Ace to King on the four foundations at the top.</p>
    <p>In the seven columns, stack cards downward in alternating colours: a red 6 on a black 7. Move a run of stacked cards together. Only a King can fill an empty column.</p>
    <p>Tap the stock to turn cards over. When it runs out, tap the empty spot to turn the pile back over.</p>
    <h3>Tips</h3>
    <p><b>Tap</b> a card to send it to the best spot, or <b>drag</b> it where you want it. <b>Hint</b> shows a move from a real winning line, and tells you when there's no way to win from where you are.</p>
    <p class="muted">Keyboard: <kbd>Space</kbd> draw · <kbd>Z</kbd> undo · <kbd>H</kbd> hint · <kbd>N</kbd> new game</p>
    <h3>Scoring</h3>
    <p class="muted">+10 to a foundation · +5 waste to column · +5 turning a card face up · −15 foundation back to column · −100 recycling the stock (−20 in Draw 3)</p>
    <div class="actions"><button class="btn primary" data-action="close">Got it</button></div>`);
}

function persist(): void {
  saveSettings(settings);
  game.settings = settings;
  applyTheme();
}

function confirmNew(): void {
  if (!game.inProgress) {
    closeSheet();
    void game.newGame();
    return;
  }
  openSheet(`
    <h2>Start a new game?</h2>
    <p class="muted">The current game will count as a loss in your statistics.</p>
    <div class="actions">
      <button class="btn" data-action="close">Keep playing</button>
      <button class="btn primary" data-action="new-confirmed">New game</button>
    </div>`);
}

// ───────────────────────────── input ─────────────────────────────

document.addEventListener('click', (e) => {
  const t = (e.target as Element).closest<HTMLElement>('button, .scrim');
  if (!t) return;
  const a = t.dataset.action;
  if (a === 'close') {
    if (t.classList.contains('scrim') && !sheetDismissable) return;
    closeSheet();
  } else if (a === 'menu') menuSheet();
  else if (a === 'new') {
    if (!sheetWrap.hidden && !sheetDismissable) {
      closeSheet();
      void game.newGame();
    } else confirmNew();
  } else if (a === 'new-confirmed') {
    closeSheet();
    void game.newGame();
  } else if (a === 'restart') {
    closeSheet();
    game.restart();
  } else if (a === 'undo') game.undo();
  else if (a === 'hint') void game.hint();
  else if (a === 'stats') statsSheet();
  else if (a === 'settings') settingsSheet();
  else if (a === 'help') helpSheet();
  else if (a === 'reset-stats') {
    if (confirm('Reset all statistics?')) {
      resetStats();
      statsSheet();
    }
  } else if (t.dataset.toggle) {
    const key = t.dataset.toggle as keyof Settings;
    (settings as unknown as Record<string, unknown>)[key] = !settings[key];
    t.setAttribute('aria-checked', String(settings[key]));
    persist();
    if (key === 'leftHanded' || key === 'winnableOnly') game.settingsChanged();
  } else if (t.dataset.draw) {
    const d = Number(t.dataset.draw) as 1 | 3;
    if (d === settings.drawCount) return;
    settings = { ...settings, drawCount: d };
    persist();
    game.settingsChanged();
    t.parentElement!.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b === t)));
    if (!game.inProgress) void game.newGame();
    else toast(`Draw ${d} starts with your next game`);
  } else if (t.dataset.suits) {
    settings = { ...settings, suitColors: t.dataset.suits as Settings['suitColors'] };
    persist();
    t.parentElement!.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b === t)));
  } else if (t.dataset.felt) {
    settings = { ...settings, felt: t.dataset.felt };
    persist();
    t.parentElement!.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b === t)));
  } else if (t.dataset.back) {
    settings = { ...settings, back: t.dataset.back };
    persist();
    t.parentElement!.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b === t)));
  } else if (t.dataset.statmode) statsSheet(Number(t.dataset.statmode) as 1 | 3);
});

finishBtn.addEventListener('click', () => void game.autoFinish());

document.addEventListener('keydown', (e) => {
  if (!sheetWrap.hidden) {
    if (e.key === 'Escape' && sheetDismissable) closeSheet();
    return;
  }
  if (e.metaKey || e.ctrlKey) {
    if (e.key.toLowerCase() === 'z') {
      e.preventDefault();
      game.undo();
    }
    return;
  }
  const k = e.key.toLowerCase();
  if (k === 'z' || k === 'u' || k === 'backspace') game.undo();
  else if (k === 'h') void game.hint();
  else if (k === 'n') confirmNew();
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
    if (!game.inProgress || performance.now() - resumedAt < 4000) reload();
    else pendingReload = true;
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    resumedAt = performance.now();
    if (pendingReload) reload();
    else void navigator.serviceWorker.getRegistration().then((r) => r?.update());
  });
}

if (import.meta.env.DEV) (window as unknown as { __game: Game }).__game = game;
