import { describe, expect, it } from 'vitest';
import { makeCard, rankOf, shuffledDeck } from '../src/core/cards';
import {
  KState, applyMove, autoCompleteStep, bestMoveFor, canAutoComplete, canDrop, deal, isLegal, isWon, legalMoves, safeAutoplay,
} from '../src/core/klondike';
import { solve } from '../src/core/solver';

const S = 0, H = 1, D = 2, C = 3;

describe('deck', () => {
  it('is a deterministic permutation of 52 cards', () => {
    const a = shuffledDeck(42);
    expect(new Set(a).size).toBe(52);
    expect(shuffledDeck(42)).toEqual(a);
    expect(shuffledDeck(43)).not.toEqual(a);
  });
});

describe('deal', () => {
  it('lays out 28 tableau cards and 24 in stock', () => {
    const s = deal(1, 1);
    expect(s.tableau.map((t) => t.length)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(s.down).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(s.stock.length).toBe(24);
    const all = [...s.stock, ...s.tableau.flat()];
    expect(new Set(all).size).toBe(52);
  });
});

describe('rules', () => {
  const blank = (): KState => ({ ...deal(1, 1), stock: [], waste: [], tableau: [[], [], [], [], [], [], []], down: [0, 0, 0, 0, 0, 0, 0] });

  it('foundation accepts ace then same-suit ascending', () => {
    const s = blank();
    expect(canDrop(s, [makeCard(H, 1)], 'f0')).toBe(true);
    expect(canDrop(s, [makeCard(H, 2)], 'f0')).toBe(false);
    s.foundations[0] = [makeCard(H, 1)];
    expect(canDrop(s, [makeCard(H, 2)], 'f0')).toBe(true);
    expect(canDrop(s, [makeCard(D, 2)], 'f0')).toBe(false);
  });

  it('tableau needs alternating colour, descending; kings on empty', () => {
    const s = blank();
    expect(canDrop(s, [makeCard(S, 13)], 't0')).toBe(true);
    expect(canDrop(s, [makeCard(S, 12)], 't0')).toBe(false);
    s.tableau[0] = [makeCard(S, 13)];
    expect(canDrop(s, [makeCard(H, 12)], 't0')).toBe(true);
    expect(canDrop(s, [makeCard(C, 12)], 't0')).toBe(false);
  });

  it('reveals the card underneath and scores it', () => {
    const s = blank();
    s.tableau[0] = [makeCard(C, 5), makeCard(H, 1)];
    s.down[0] = 1;
    const m = { kind: 'move' as const, from: 't0' as const, to: 'f0' as const, count: 1 };
    expect(isLegal(s, m)).toBe(true);
    const n = applyMove(s, m);
    expect(n.down[0]).toBe(0);
    expect(n.score).toBe(15);
  });

  it('draw 3 and recycle', () => {
    let s = deal(7, 3);
    s = applyMove(s, { kind: 'draw' });
    expect(s.waste.length).toBe(3);
    expect(s.wasteFan).toBe(3);
    for (let i = 0; i < 7; i++) s = applyMove(s, { kind: 'draw' });
    expect(s.stock.length).toBe(0);
    expect(isLegal(s, { kind: 'recycle' })).toBe(true);
    const before = s.waste.slice();
    s = applyMove(s, { kind: 'recycle' });
    expect(s.stock.slice().reverse()).toEqual(before);
  });

  it('tap prefers foundation, then building', () => {
    const s = blank();
    s.tableau[0] = [makeCard(H, 1)];
    expect(bestMoveFor(s, 't0', 0)).toMatchObject({ to: 'f0' });
  });

  it('safe autoplay plays aces but holds a 3 an opponent may need', () => {
    const s = blank();
    s.tableau[0] = [makeCard(H, 1)];
    expect(safeAutoplay(s)).toMatchObject({ from: 't0' });
    s.tableau[0] = [makeCard(H, 3)];
    s.foundations[0] = [makeCard(H, 1), makeCard(H, 2)];
    expect(safeAutoplay(s)).toBeNull();
  });
});

describe('solver', () => {
  const replay = (s: KState, moves: ReturnType<typeof solve>['moves']): KState => {
    for (const m of moves) {
      expect(isLegal(s, m)).toBe(true);
      s = applyMove(s, m);
    }
    return s;
  };

  for (const draw of [1, 3] as const) {
    it(`solutions replay to a win (draw ${draw})`, () => {
      let solved = 0;
      for (let seed = 1; seed <= 40; seed++) {
        const s = deal(seed, draw);
        const r = solve(s, 40000);
        if (r.status === 'solved') {
          solved++;
          expect(isWon(replay(s, r.moves))).toBe(true);
        }
      }
      // Roughly 80% of Klondike deals are winnable; the pruned solver should find most of them.
      expect(solved).toBeGreaterThan(draw === 1 ? 20 : 12);
      console.log(`draw ${draw}: solved ${solved}/40`);
    });
  }

  it('auto-complete finishes an open board', () => {
    let s = deal(3, 1);
    const r = solve(s);
    expect(r.status).toBe('solved');
    for (const m of r.moves) {
      s = applyMove(s, m);
      if (canAutoComplete(s)) break;
    }
    let guard = 0;
    while (!isWon(s) && guard++ < 60) {
      const m = autoCompleteStep(s);
      if (!m) break;
      s = applyMove(s, m);
    }
    expect(isWon(s)).toBe(true);
  });

  it('legal moves exist at the start', () => {
    expect(legalMoves(deal(5, 1)).length).toBeGreaterThan(0);
    expect(rankOf(makeCard(S, 13))).toBe(13);
  });
});
