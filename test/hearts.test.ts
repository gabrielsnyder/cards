import { describe, expect, it } from 'vitest';
import { makeCard, mulberry32, suitOf } from '../src/core/cards';
import {
  HEARTS, HeartsState, QUEEN, SEATS, TWO_OF_CLUBS, dealHand, isOver, isValidHearts, legalPlays, nextHand, pass, passTarget, play, playable, settle, winnerOf,
} from '../src/core/hearts';
import { beginnerCard, chooseCard, choosePass } from '../src/core/heartsAI';

const all = (s: HeartsState) => s.hands.map((h) => choosePass(h));

describe('hearts', () => {
  it('passes left, right, across, then holds', () => {
    expect([0, 1, 2, 3].map((h) => passTarget(0, h))).toEqual([1, 3, 2, 0]);
    const s = dealHand(4);
    const given = all(s);
    const t = pass(s, given);
    for (const seat of SEATS) for (const c of given[seat]) expect(t.hands[(seat + 1) % 4]).toContain(c);
    expect(t.hands[t.turn]).toContain(TWO_OF_CLUBS);
    expect(dealHand(4, 3).phase).toBe('play');
  });

  it('enforces the opening, following suit and breaking hearts', () => {
    const h = [makeCard(3, 9), makeCard(HEARTS, 5), QUEEN];
    const club = [{ seat: 1 as const, card: makeCard(3, 4) }];
    const dia = [{ seat: 1 as const, card: makeCard(2, 4) }];
    expect(legalPlays(h, club, false, true)).toEqual([makeCard(3, 9)]);
    expect(legalPlays(h, dia, false, true)).toEqual([makeCard(3, 9)]); // no points on the first trick
    expect(legalPlays(h, dia, false, false)).toEqual(h);
    expect(legalPlays(h, [], false, false)).not.toContain(makeCard(HEARTS, 5));
    expect(legalPlays([makeCard(HEARTS, 5)], [], false, false)).toEqual([makeCard(HEARTS, 5)]);
  });

  it('aces win, and only the led suit counts', () => {
    expect(winnerOf([
      { seat: 2, card: makeCard(2, 13) }, { seat: 3, card: makeCard(2, 1) }, { seat: 0, card: makeCard(HEARTS, 1) }, { seat: 1, card: makeCard(2, 2) },
    ])).toBe(3);
  });

  it('scores a moon, and plays on past 100 while the lead is tied', () => {
    expect(settle([0, 26, 0, 0])).toEqual([26, 0, 26, 26]);
    expect(isOver([101, 40, 50, 60])).toBe(true);
    expect(isOver([101, 40, 40, 60])).toBe(false);
    expect(isOver([99, 0, 0, 1])).toBe(false);
  });

  it('plays whole games legally, 26 points a hand', () => {
    for (let seed = 1; seed <= 15; seed++) {
      const r = mulberry32(seed);
      let s = dealHand(seed);
      while (s.phase !== 'gameOver') {
        if (s.phase === 'handOver') s = nextHand(s);
        if (s.phase === 'pass') s = pass(s, all(s));
        while (s.phase === 'play') {
          const c = beginnerCard(s, r);
          expect(playable(s)).toContain(c);
          s = play(s, c);
          expect(isValidHearts(JSON.parse(JSON.stringify(s)))).toBe(true);
        }
        expect([26, 78]).toContain(s.history[s.history.length - 1].reduce((a, b) => a + b));
      }
      expect(Math.max(...s.totals)).toBeGreaterThanOrEqual(100);
    }
  });

  it('opponents never look at hidden cards', () => {
    // Swapping what the others hold, within what is publicly known, must not change the choice.
    for (let seed = 1; seed <= 12; seed++) {
      let s = dealHand(seed, 3);
      for (let i = 0; i < 9; i++) s = play(s, beginnerCard(s, mulberry32(i + 1)));
      const me = s.turn;
      const others = SEATS.filter((x) => x !== me);
      const pool = others.flatMap((x) => s.hands[x]).sort((a, b) => a - b);
      const hands = s.hands.slice();
      for (const x of others) hands[x] = pool.splice(0, s.hands[x].length);
      expect(chooseCard({ ...s, hands }, 12, 99)).toBe(chooseCard(s, 12, 99));
    }
  });

  it('opponents beat simple play clearly, in good time', () => {
    let mine = 0, theirs = 0, moves = 0, spent = 0, worst = 0;
    for (let seed = 1; seed <= 48; seed++) {
      const r = mulberry32(seed);
      let s = dealHand(seed);
      s = pass(s, all(s));
      const strong = seed % 4;
      while (s.phase === 'play') {
        if (s.turn !== strong) s = play(s, beginnerCard(s, r));
        else {
          const t = performance.now();
          const c = chooseCard(s, 40, seed);
          const d = performance.now() - t;
          spent += d; worst = Math.max(worst, d); moves++;
          s = play(s, c);
        }
      }
      const h = s.history[0];
      mine += h[strong];
      theirs += (h[0] + h[1] + h[2] + h[3] - h[strong]) / 3;
    }
    console.log(`hearts: strong ${(mine / 48).toFixed(1)} vs simple ${(theirs / 48).toFixed(1)} a hand; avg ${(spent / moves).toFixed(1)}ms worst ${worst.toFixed(0)}ms`);
    expect(mine).toBeLessThan(theirs * 0.8);
    expect(suitOf(QUEEN)).toBe(0);
  }, 60000);
});
