/**
 * What a solitaire has to define to be played at the shared table. The table (dragging, undo,
 * hints, saving, the finale) works from this alone and knows nothing about any one game.
 */
import type { Card } from './cards';
import * as freecell from './freecell';
import * as klondike from './klondike';
import type { DrawCount, KState, Move, PileId } from './klondike';

export type SolitaireId = 'klondike' | 'freecell';

export interface Rules {
  id: SolitaireId;
  piles: PileId[];
  /** Piles a card can be dropped on, in order of preference. */
  targets: PileId[];
  columns: number;
  deal(seed: number, drawCount: DrawCount): KState;
  canPickUp(s: KState, from: PileId, index: number): boolean;
  canDrop(s: KState, moving: Card[], to: PileId): boolean;
  isLegal(s: KState, m: Move): boolean;
  applyMove(s: KState, m: Move): KState;
  legalMoves(s: KState): Move[];
  bestMoveFor(s: KState, from: PileId, index: number): Move | null;
  safeAutoplay(s: KState): Move | null;
  canAutoComplete(s: KState): boolean;
  autoCompleteStep(s: KState): Move | null;
  isStuck(s: KState): boolean;
}

export const RULES: Record<SolitaireId, Rules> = {
  klondike: { ...klondike, id: 'klondike', piles: klondike.ALL_PILES, targets: [...klondike.FOUNDATIONS, ...klondike.TABLEAU], columns: 7 },
  freecell: { ...freecell, id: 'freecell', piles: freecell.PILES, targets: [...klondike.FOUNDATIONS, ...freecell.COLUMNS, ...freecell.CELLS], columns: 8 },
};
