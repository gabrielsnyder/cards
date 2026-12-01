import { DrawCount, KState } from '../core/klondike';

export interface Settings {
  drawCount: DrawCount;
  winnableOnly: boolean;
  autoPlay: boolean;
  sound: boolean;
  leftHanded: boolean;
  felt: string;
  back: string;
  showStatus: boolean;
  suitColors: 'four' | 'classic';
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
  suitColors: 'four',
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
  state: KState;
  history: KState[];
  elapsed: number;
  verified: boolean;
  won: boolean;
  counted: boolean; // already counted as "played" in stats
}

const KEY = { settings: 'sol.settings.v1', stats: 'sol.stats.v1', game: 'sol.game.v1' };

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

export const loadSettings = (): Settings => ({ ...DEFAULT_SETTINGS, ...(read<Partial<Settings>>(KEY.settings) ?? {}) });
export const saveSettings = (s: Settings) => write(KEY.settings, s);

export function loadStats(): Stats {
  const s = read<Partial<Stats>>(KEY.stats) ?? {};
  return { draw1: { ...emptyMode(), ...s.draw1 }, draw3: { ...emptyMode(), ...s.draw3 } };
}
export const saveStats = (s: Stats) => write(KEY.stats, s);
export const resetStats = () => write(KEY.stats, { draw1: emptyMode(), draw3: emptyMode() });

export const loadGame = (): SavedGame | null => read<SavedGame>(KEY.game);
export const saveGame = (g: SavedGame) => write(KEY.game, { ...g, history: g.history.slice(-200) });
