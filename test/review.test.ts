import { describe, expect, it } from 'vitest';
import { makeCard, mulberry32 } from '../src/core/cards';
import { KState, applyMove, bestMoveFor, deal, isStuck, isWon, legalMoves } from '../src/core/klondike';
import { Turn, encodeTurns, isValidState, replay } from '../src/core/record';
import { RULES } from '../src/core/rules';
import { solve } from '../src/core/solver';
import { columnOffsets, computeGeometry } from '../src/ui/layout';

const S = 0, H = 1, C = 3;

/** Play plausibly but not cleverly, until `stop` or the game runs out of road. */
function playout(seed: number, draw: 1 | 3, turns: number, visit: (s: KState) => boolean): Turn[] {
  const r = mulberry32(seed * 7);
  let s = deal(seed, draw);
  const out: Turn[] = [];
  for (let i = 0; i < turns && !isWon(s); i++) {
    if (visit(s)) break;
    const all = legalMoves(s);
    if (!all.length) break;
    const good = all.filter((m) => m.kind === 'move' && m.from[0] !== 'f');
    const pool = good.length && r() < 0.8 ? good : all;
    const m = pool[Math.floor(r() * pool.length)];
    out.push([m]);
    s = applyMove(s, m);
  }
  return out;
}

describe('stuck detection', () => {
  it('sees that emptying a column makes room for a buried king', () => {
    const s: KState = {
      ...deal(1, 1), stock: [], waste: [],
      tableau: [[makeCard(H, 7)], [makeCard(S, 8)], [makeCard(C, 2), makeCard(S, 13)], [makeCard(S, 10)], [makeCard(C, 10)], [makeCard(C, 12)], [makeCard(S, 12)]],
      down: [0, 0, 1, 0, 0, 0, 0],
    };
    expect(isStuck(s)).toBe(false);
  });

  it('a tap can move a run between equal spots to free a foundation card', () => {
    const s: KState = {
      ...deal(1, 1), stock: [], waste: [],
      foundations: [[makeCard(S, 1), makeCard(S, 2), makeCard(S, 3)], [], [], []],
      tableau: [[makeCard(S, 4), makeCard(H, 3)], [makeCard(C, 4)], [], [], [], [], []], down: [0, 0, 0, 0, 0, 0, 0],
    };
    expect(bestMoveFor(s, 't0', 1)).toMatchObject({ to: 't1' });
  });

  it('never calls a winnable position stuck', () => {
    let stuck = 0;
    for (const draw of [1, 3] as const) for (let seed = 1; seed <= 60; seed++) {
      playout(seed, draw, 220, (s) => {
        if (!isStuck(s)) return false;
        stuck++;
        expect(solve(s, 3000).status).not.toBe('solved');
        return true;
      });
    }
    expect(stuck).toBeGreaterThan(20);
  }, 60000);
});

describe('saved games', () => {
  it('replays to the same position with full undo history', () => {
    const turns = playout(11, 3, 150, () => false);
    const base = deal(11, 3);
    const got = replay(RULES.klondike, base, encodeTurns(turns))!;
    let s = base;
    turns.forEach((t, i) => {
      expect(got.history[i]).toEqual(s);
      for (const m of t) s = applyMove(s, m);
    });
    expect(got.state).toEqual(s);
    expect(encodeTurns(got.turns)).toBe(encodeTurns(turns));
  });

  it('rejects illegal records and malformed positions', () => {
    expect(replay(RULES.klondike, deal(1, 1), 'r')).toBeNull();
    expect(replay(RULES.klondike, deal(1, 1), 'nonsense')).toBeNull();
    expect(isValidState(RULES.klondike, deal(1, 1))).toBe(true);
    expect(isValidState(RULES.klondike, null)).toBe(false);
    expect(isValidState(RULES.klondike, { ...deal(1, 1), stock: [] })).toBe(false);
  });
});

describe('layout', () => {
  it('keeps the longest possible column on screen', () => {
    for (const [w, h] of [[390, 650], [375, 520], [844, 320], [667, 300], [1180, 700], [820, 1000], [1280, 700]]) {
      const g = computeGeometry(w, h, false);
      for (const [down, total] of [[0, 13], [6, 13], [6, 19]]) {
        const o = columnOffsets(g, down, total);
        const bottom = g.piles.t0.y + down * o.downDy + (total - down - 1) * o.upDy + g.ch;
        expect(bottom).toBeLessThanOrEqual(g.tableauBottom + 0.5);
        expect(o.upDy).toBeGreaterThan(8);
      }
    }
  });
});
