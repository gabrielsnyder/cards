import type { DrawCount, KState } from '../core/klondike';
import { Turn, encodeTurns, isValidState, replay } from '../core/record';

export interface Settings {
  drawCount: DrawCount;
  winnableOnly: boolean;
  autoPlay: boolean;
  sound: boolean;
  leftHanded: boolean;
  felt: string;
  back: string;
  showStatus: boolean;
  /** Light the table by the time of day. */
  daylight: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  drawCount: 1,
  winnableOnly: true,
  autoPlay: false,
  sound: true,
  leftHanded: false,
  felt: 'green',
  back: 'crimson',
  showStatus: true,
  daylight: true,
};

export interface ModeStats {
  played: number;
  won: number;
  streak: number;
  bestStreak: number;
  bestTime: number | null; // seconds
  bestMoves: number | null;
  bestScore: number | null;
  totalTime: number;
}

export type Stats = Record<'draw1' | 'draw3', ModeStats>;

const emptyMode = (): ModeStats => ({ played: 0, won: 0, streak: 0, bestStreak: 0, bestTime: null, bestMoves: null, bestScore: null, totalTime: 0 });

export interface SavedGame {
  /** Where the record of play starts: the deal, or a mid-game position carried over from an older save. */
  base: KState;
  turns: Turn[];
  state: KState;
  history: KState[];
  elapsed: number;
  verified: boolean;
}

/** One finished deal, kept for the cabinet. */
export interface WinRecord {
  seed: number;
  drawCount: DrawCount;
  time: number;
  moves: number;
  score: number;
  back: string;
  at: number;
}

const KEY = { settings: 'sol.settings.v1', stats: 'sol.stats.v1', game: 'sol.game.v2', oldGame: 'sol.game.v1', wins: 'sol.wins.v1' };

function read<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function write(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage full or blocked: the game still works, it just won't resume */
  }
}

function remove(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    /* blocked storage: nothing was saved anyway */
  }
}

export const loadSettings = (): Settings => ({ ...DEFAULT_SETTINGS, ...(read<Partial<Settings>>(KEY.settings) ?? {}) });
export const saveSettings = (s: Settings) => write(KEY.settings, s);

export function loadStats(): Stats {
  const s = read<Partial<Stats>>(KEY.stats) ?? {};
  return { draw1: { ...emptyMode(), ...s.draw1 }, draw3: { ...emptyMode(), ...s.draw3 } };
}
export const saveStats = (s: Stats) => write(KEY.stats, s);
export const resetStats = () => write(KEY.stats, { draw1: emptyMode(), draw3: emptyMode() });

interface GameFile { base: KState; turns: string; elapsed: number; verified: boolean }

export function saveGame(g: SavedGame): void {
  write(KEY.game, { base: g.base, turns: encodeTurns(g.turns), elapsed: g.elapsed, verified: g.verified } satisfies GameFile);
  remove(KEY.oldGame);
}

export function clearGame(): void {
  remove(KEY.game);
  remove(KEY.oldGame);
}

export function loadGame(): SavedGame | null {
  const f = read<GameFile>(KEY.game);
  if (f && isValidState(f.base) && typeof f.turns === 'string') {
    const r = replay(f.base, f.turns);
    if (r) return { base: f.base, ...r, elapsed: Number(f.elapsed) || 0, verified: !!f.verified };
  }
  // Saves from before the record format held every past position in full.
  const old = read<{ state: KState; history?: KState[]; elapsed?: number; verified?: boolean; won?: boolean }>(KEY.oldGame);
  if (old && !old.won && isValidState(old.state)) {
    const history = (old.history ?? []).filter(isValidState);
    return { base: old.state, turns: [], state: old.state, history, elapsed: Number(old.elapsed) || 0, verified: !!old.verified };
  }
  return null;
}

const MAX_WINS = 400;
export const loadWins = (): WinRecord[] => {
  const w = read<WinRecord[]>(KEY.wins);
  return Array.isArray(w) ? w : [];
};
export const addWin = (w: WinRecord): void => write(KEY.wins, [...loadWins(), w].slice(-MAX_WINS));
