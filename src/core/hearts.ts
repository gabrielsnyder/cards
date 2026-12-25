/**
 * Hearts for four. Seat 0 is the player; play runs clockwise: 1 is on the left, 2 across, 3 on
 * the right. Pure functions, except `play` and `pass`, which return a new state.
 */
import { Card, rankOf, shuffledDeck, suitOf } from './cards';

export type Seat = 0 | 1 | 2 | 3;
export interface Played { seat: Seat; card: Card }

export interface HeartsState {
  seed: number;
  /** Which hand of the game this is, from 0. It sets the direction of the pass. */
  hand: number;
  phase: 'pass' | 'play' | 'handOver' | 'gameOver';
  hands: Card[][];
  /** The cards each seat passed on, so a player can remember who has them. */
  passed: Card[][];
  trick: Played[];
  turn: Seat;
  /** Finished tricks this hand, in order. */
  tricks: Played[][];
  broken: boolean;
  /** Points taken in this hand, before any moon is settled. */
  points: number[];
  /** Totals at the start of this hand; settled when the hand ends. */
  totals: number[];
  /** What each finished hand added to the totals. */
  history: number[][];
}

export const SPADES = 0, HEARTS = 1, CLUBS = 3;
export const QUEEN: Card = 11;
export const TWO_OF_CLUBS: Card = 39;
export const GAME_LIMIT = 100;
export const SEATS: Seat[] = [0, 1, 2, 3];

/** Aces are high. */
export const strength = (c: Card): number => (rankOf(c) === 1 ? 14 : rankOf(c));
export const pointsOf = (c: Card): number => (c === QUEEN ? 13 : suitOf(c) === HEARTS ? 1 : 0);
export const sumPoints = (t: Played[]): number => t.reduce((n, p) => n + pointsOf(p.card), 0);
export const nextSeat = (s: Seat): Seat => ((s + 1) % 4) as Seat;

/** How far round the pass goes: left, right, across, then a hand with no pass. */
export const passOffset = (hand: number): number => [1, 3, 2, 0][hand % 4];
export const passTarget = (s: Seat, hand: number): Seat => ((s + passOffset(hand)) % 4) as Seat;

/** Clubs, diamonds, spades, hearts, low to high: colours alternate, trouble is on the right. */
const SUIT_ORDER = [2, 3, 1, 0];
export const sortHand = (h: Card[]): Card[] =>
  h.slice().sort((a, b) => SUIT_ORDER[suitOf(a)] - SUIT_ORDER[suitOf(b)] || strength(a) - strength(b));

export function winnerOf(trick: Played[]): Seat {
  let best = trick[0];
  for (const p of trick) if (suitOf(p.card) === suitOf(best.card) && strength(p.card) > strength(best.card)) best = p;
  return best.seat;
}

export function dealHand(seed: number, hand = 0, totals = [0, 0, 0, 0], history: number[][] = []): HeartsState {
  // Each hand of a game has its own shuffle, fixed by the game's number.
  const deck = shuffledDeck((seed + hand * 7919) >>> 0);
  const hands = SEATS.map((s) => sortHand(deck.slice(s * 13, s * 13 + 13)));
  const s: HeartsState = {
    seed, hand, phase: 'pass', hands, passed: [[], [], [], []], trick: [], turn: 0, tricks: [], broken: false,
    points: [0, 0, 0, 0], totals: totals.slice(), history: history.slice(),
  };
  return passOffset(hand) ? s : beginPlay(s);
}

function beginPlay(s: HeartsState): HeartsState {
  return { ...s, phase: 'play', turn: s.hands.findIndex((h) => h.includes(TWO_OF_CLUBS)) as Seat };
}

/** Everyone passes three cards at once. */
export function pass(s: HeartsState, given: Card[][]): HeartsState {
  const hands = s.hands.map((h, i) => h.filter((c) => !given[i].includes(c)));
  for (const from of SEATS) hands[passTarget(from, s.hand)].push(...given[from]);
  return beginPlay({ ...s, hands: hands.map(sortHand), passed: given.map((g) => g.slice()) });
}

export function legalPlays(hand: Card[], trick: Played[], broken: boolean, first: boolean): Card[] {
  if (!trick.length) {
    if (first) return [TWO_OF_CLUBS];
    if (broken) return hand;
    const plain = hand.filter((c) => suitOf(c) !== HEARTS);
    return plain.length ? plain : hand;
  }
  const led = suitOf(trick[0].card);
  const follow = hand.filter((c) => suitOf(c) === led);
  if (follow.length) return follow;
  if (first) {
    // No points on the first trick, unless there is nothing else to play.
    const clean = hand.filter((c) => !pointsOf(c));
    if (clean.length) return clean;
  }
  return hand;
}

export const playable = (s: HeartsState): Card[] =>
  s.phase === 'play' ? legalPlays(s.hands[s.turn], s.trick, s.broken, !s.tricks.length) : [];

/** Points as they count: taking all 26 gives them to everyone else. */
export function settle(points: number[]): number[] {
  const moon = points.indexOf(26);
  return moon < 0 ? points.slice() : points.map((_, i) => (i === moon ? 0 : 26));
}

export function play(s0: HeartsState, card: Card): HeartsState {
  const s: HeartsState = { ...s0, hands: s0.hands.slice(), trick: [...s0.trick, { seat: s0.turn, card }] };
  s.hands[s.turn] = s.hands[s.turn].filter((c) => c !== card);
  if (suitOf(card) === HEARTS) s.broken = true;
  if (s.trick.length < 4) return { ...s, turn: nextSeat(s.turn) };
  const w = winnerOf(s.trick);
  s.points = s.points.slice();
  s.points[w] += sumPoints(s.trick);
  s.tricks = [...s.tricks, s.trick];
  s.trick = [];
  s.turn = w;
  if (s.tricks.length < 13) return s;
  const won = settle(s.points);
  s.history = [...s.history, won];
  s.totals = s.totals.map((t, i) => t + won[i]);
  s.phase = isOver(s.totals) ? 'gameOver' : 'handOver';
  return s;
}

/** The game ends once someone reaches the limit, unless the lead is tied. */
export function isOver(totals: number[]): boolean {
  const low = Math.min(...totals);
  return Math.max(...totals) >= GAME_LIMIT && totals.filter((t) => t === low).length === 1;
}

export const nextHand = (s: HeartsState): HeartsState => dealHand(s.seed, s.hand + 1, s.totals, s.history);

/** Is this a saved game that can be trusted? */
export function isValidHearts(x: unknown): x is HeartsState {
  try {
    const s = x as HeartsState;
    if (!['pass', 'play', 'handOver', 'gameOver'].includes(s.phase) || !SEATS.includes(s.turn)) return false;
    if (s.totals.length !== 4 || s.points.length !== 4 || s.passed.length !== 4 || s.hands.length !== 4 || !Array.isArray(s.history)) return false;
    if (![s.seed, s.hand, ...s.totals, ...s.points].every(Number.isFinite) || s.trick.length > 3) return false;
    const cards = [...s.hands.flat(), ...s.trick.map((p) => p.card), ...s.tricks.flat().map((p) => p.card)];
    return cards.length === 52 && new Set(cards).size === 52 && cards.every((c) => Number.isInteger(c) && c >= 0 && c < 52);
  } catch {
    return false;
  }
}
