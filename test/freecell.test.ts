import { describe, expect, it } from 'vitest';
import { makeCard, mulberry32 } from '../src/core/cards';
import { CELLS, applyMove, autoCompleteStep, bestMoveFor, canAutoComplete, canDrop, deal, isLegal, isStuck, legalMoves, runLimit } from '../src/core/freecell';
import { solveFreecell } from '../src/core/freecellSolver';
import { KState, isWon } from '../src/core/klondike';

const S = 0, H = 1, C = 3;
const blank = (): KState => ({ ...deal(1), tableau: Array.from({ length: 8 }, () => []) });
const total = (s: KState) => [...s.tableau.flat(), ...s.cells!.flat(), ...s.foundations.flat()];

describe('freecell', () => {
  it('deals the whole deck face up, 7-7-7-7-6-6-6-6', () => {
    const s = deal(5);
    expect(s.tableau.map((t) => t.length)).toEqual([7, 7, 7, 7, 6, 6, 6, 6]);
    expect(new Set(total(s)).size).toBe(52);
  });

  it('limits runs by free cells and empty columns', () => {
    const s = blank();
    s.tableau = s.tableau.map((_, i) => [makeCard(S, 13 - i)]);
    expect(runLimit(s, false)).toBe(5);
    s.tableau[7] = [];
    expect(runLimit(s, false)).toBe(10);
    expect(runLimit(s, true)).toBe(5);
    s.cells = [[1], [2], [3], [4]];
    expect(runLimit(s, true)).toBe(1);
  });

  it('cells take one card, and any card can start an empty column', () => {
    const s = blank();
    s.tableau[0] = [makeCard(S, 9), makeCard(H, 8)];
    expect(canDrop(s, [makeCard(H, 8)], 'c0')).toBe(true);
    expect(canDrop(s, [makeCard(S, 9), makeCard(H, 8)], 'c0')).toBe(false);
    expect(canDrop(s, [makeCard(C, 4)], 't3')).toBe(true);
    s.cells![0] = [makeCard(C, 4)];
    expect(canDrop(s, [makeCard(H, 8)], 'c0')).toBe(false);
  });

  it('a tap parks a card only when it has nowhere better to go', () => {
    const s = blank();
    s.tableau = s.tableau.map((_, i) => [makeCard(S, 13 - i)]);
    expect(bestMoveFor(s, 't0', 0)).toMatchObject({ to: 'c0' });
    s.tableau[0].push(makeCard(H, 11));
    expect(bestMoveFor(s, 't0', 1)).toMatchObject({ to: 't1' });
  });

  it('random play keeps all 52 cards and only offers legal moves', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const r = mulberry32(seed);
      let s = deal(seed);
      for (let i = 0; i < 120 && !isWon(s); i++) {
        const ms = legalMoves(s);
        expect(ms.length === 0).toBe(isStuck(s));
        if (!ms.length) break;
        const m = ms[Math.floor(r() * ms.length)];
        expect(isLegal(s, m)).toBe(true);
        s = applyMove(s, m);
        expect(new Set(total(s)).size).toBe(52);
        expect(CELLS.every((_, k) => s.cells![k].length <= 1)).toBe(true);
      }
    }
  });

  it('solves nearly every deal, legally, and the finish runs itself out', () => {
    let solved = 0;
    const t0 = performance.now();
    let worst = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const t = performance.now();
      const line = solveFreecell(deal(seed));
      worst = Math.max(worst, performance.now() - t);
      if (!line) continue;
      solved++;
      let s = deal(seed);
      for (const m of line) {
        expect(isLegal(s, m)).toBe(true);
        s = applyMove(s, m);
        if (canAutoComplete(s)) {
          let e = s;
          for (let a = autoCompleteStep(e); a; a = autoCompleteStep(e)) e = applyMove(e, a);
          expect(isWon(e)).toBe(true);
        }
      }
      expect(isWon(s)).toBe(true);
    }
    console.log(`freecell solved ${solved}/40, avg ${((performance.now() - t0) / 40).toFixed(0)}ms, worst ${worst.toFixed(0)}ms`);
    expect(solved).toBeGreaterThanOrEqual(38);
  }, 60000);
});
