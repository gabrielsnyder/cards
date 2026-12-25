/** What the app needs from whatever game is on the table. */
import type { DrawCount } from '../core/klondike';
import type { Settings } from './storage';

export interface Table {
  /** Would starting another game give this one up? */
  readonly inProgress: boolean;
  readonly won: boolean;
  start(): void;
  /** Put the game away, keeping its place. */
  dispose(): void;
  newGame(want?: { seed: number; drawCount: DrawCount; verified: boolean }): Promise<void>;
  restart(): void;
  undo(): void;
  hint(): Promise<void>;
  autoFinish(): Promise<void>;
  drawOrRecycle(): void;
  settingsChanged(s: Settings): void;
  setPaused(on: boolean): void;
}
