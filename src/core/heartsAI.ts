/**
 * The opponents. Each decides from what a person in its seat could know: its own hand, every
 * card played so far, who has shown out of a suit, and the cards it passed on. It imagines many
 * ways the hidden cards could lie, plays each one out, and picks the card that does best.
 */
import { Card, mulberry32, suitOf } from './cards';
import {
  HEARTS, HeartsState, Played, QUEEN, SEATS, SPADES, Seat, legalPlays, passTarget, playable, pointsOf, settle, strength, winnerOf,
} from './hearts';

/** Three cards to pass: spades that catch the queen, then high cards, short suits first. */
export function choosePass(hand: Card[]): Card[] {
  const count = [0, 0, 0, 0];
  for (const c of hand) count[suitOf(c)]++;
  const guards = hand.filter((c) => suitOf(c) === SPADES && c !== QUEEN).length;
  const danger = (c: Card): number => {
    const suit = suitOf(c);
    const v = strength(c);
    if (c === QUEEN) return guards >= 4 ? 0 : 60;
    if (suit === SPADES) return v > 12 && guards < 5 ? 45 + v : 0;
    if (suit === HEARTS) return v * 2.1;
    return v * 1.7 + (6 - count[suit]) * 2.2;
  };
  return hand.slice().sort((a, b) => danger(b) - danger(a)).slice(0, 3);
}

const lowest = (cs: Card[]): Card => cs.reduce((a, b) => (strength(b) < strength(a) ? b : a));
const highest = (cs: Card[]): Card => cs.reduce((a, b) => (strength(b) > strength(a) ? b : a));

/** Quick, sensible play, used inside the imagined games. */
function instinct(options: Card[], hand: Card[], trick: Played[], queenOut: boolean, rand: () => number): Card {
  if (options.length === 1) return options[0];
  if (!trick.length) {
    const safe = queenOut ? options : options.filter((c) => suitOf(c) !== SPADES || strength(c) < 12);
    const from = safe.length ? safe : options;
    const suit = suitOf(from[Math.floor(rand() * from.length)]);
    return lowest(from.filter((c) => suitOf(c) === suit));
  }
  const led = suitOf(trick[0].card);
  if (suitOf(options[0]) !== led) {
    if (options.includes(QUEEN)) return QUEEN;
    if (!queenOut) {
      const catchers = options.filter((c) => suitOf(c) === SPADES && strength(c) > 12);
      if (catchers.length) return catchers[0];
    }
    const hearts = options.filter((c) => suitOf(c) === HEARTS);
    return highest(hearts.length ? hearts : options);
  }
  let top = 0;
  let points = 0;
  for (const p of trick) {
    points += pointsOf(p.card);
    if (suitOf(p.card) === led) top = Math.max(top, strength(p.card));
  }
  const under = options.filter((c) => strength(c) < top);
  const last = trick.length === 3;
  if (led === SPADES && options.includes(QUEEN) && top > 12) return QUEEN;
  if (last && !points) {
    const rest = options.filter((c) => c !== QUEEN);
    return highest(rest.length ? rest : options);
  }
  if (under.length) return highest(under);
  const rest = options.filter((c) => c !== QUEEN);
  const from = rest.length ? rest : options;
  return last || !hand.length ? highest(from) : lowest(from);
}

interface Knowledge { unseen: Card[]; need: number[]; canHold: (seat: number, c: Card) => boolean; fixed: [Seat, Card][] }

function know(s: HeartsState, me: Seat): Knowledge {
  const seen = new Set<Card>(s.hands[me]);
  const out = SEATS.map(() => new Set<number>());
  for (const t of [...s.tricks, s.trick]) {
    for (const p of t) {
      seen.add(p.card);
      if (suitOf(p.card) !== suitOf(t[0].card)) out[p.seat].add(suitOf(t[0].card));
    }
  }
  const target = passTarget(me, s.hand);
  const fixed = s.passed[me].filter((c) => !seen.has(c)).map((c): [Seat, Card] => [target, c]);
  const held = new Set(fixed.map(([, c]) => c));
  const unseen: Card[] = [];
  for (let c = 0; c < 52; c++) if (!seen.has(c) && !held.has(c)) unseen.push(c);
  // How many cards a player holds is there for all to see.
  const need = s.hands.map((h, i) => (i === me ? 0 : h.length - (i === target ? fixed.length : 0)));
  return { unseen, need, fixed, canHold: (seat, c) => !out[seat].has(suitOf(c)) };
}

/** One way the hidden cards could lie. */
function imagine(k: Knowledge, mine: Card[], me: Seat, rand: () => number): Card[][] {
  for (let attempt = 0; ; attempt++) {
    const hands: Card[][] = SEATS.map((s) => (s === me ? mine.slice() : []));
    for (const [seat, c] of k.fixed) hands[seat].push(c);
    const need = k.need.slice();
    const strict = attempt < 12;
    // The cards fewest players could hold are placed first.
    const order = k.unseen
      .map((c) => ({ c, w: (strict ? SEATS.filter((s) => need[s] && k.canHold(s, c)).length : 0) + rand() }))
      .sort((a, b) => a.w - b.w);
    let ok = true;
    for (const { c } of order) {
      let room = 0;
      for (const s of SEATS) if (need[s] && (!strict || k.canHold(s, c))) room += need[s];
      if (!room) {
        ok = false;
        break;
      }
      let r = rand() * room;
      for (const s of SEATS) {
        if (!need[s] || (strict && !k.canHold(s, c))) continue;
        r -= need[s];
        if (r < 0) {
          hands[s].push(c);
          need[s]--;
          break;
        }
      }
    }
    if (ok) return hands;
  }
}

/** Play an imagined hand to the end; returns the points as they would count. */
function playOut(s: HeartsState, hands: Card[][], first: Card, rand: () => number): number[] {
  const points = s.points.slice();
  let trick = s.trick.slice();
  let turn = s.turn;
  let broken = s.broken;
  let opening = !s.tricks.length;
  let queenOut = s.tricks.some((t) => t.some((p) => p.card === QUEEN)) || trick.some((p) => p.card === QUEEN);
  let card: Card | null = first;
  while (hands[turn].length || trick.length) {
    const hand = hands[turn];
    const c: Card = card ?? instinct(legalPlays(hand, trick, broken, opening), hand, trick, queenOut, rand);
    card = null;
    hand.splice(hand.indexOf(c), 1);
    trick.push({ seat: turn, card: c });
    if (c === QUEEN) queenOut = true;
    if (suitOf(c) === HEARTS) broken = true;
    if (trick.length < 4) {
      turn = ((turn + 1) % 4) as Seat;
      continue;
    }
    turn = winnerOf(trick);
    for (const p of trick) points[turn] += pointsOf(p.card);
    trick = [];
    opening = false;
  }
  return settle(points);
}

/** The best card for whoever's turn it is. */
export function chooseCard(s: HeartsState, samples = 40, seed = (Math.random() * 2 ** 31) | 0): Card {
  const options = playable(s);
  if (options.length === 1) return options[0];
  const me = s.turn;
  const rand = mulberry32(seed);
  const k = know(s, me);
  const total = options.map(() => 0);
  for (let n = 0; n < samples; n++) {
    const hands = imagine(k, s.hands[me], me, rand);
    options.forEach((c, i) => {
      const p = playOut(s, hands.map((h) => h.slice()), c, rand);
      // Points taken are bad; points others take are a little good.
      total[i] += p[me] - 0.3 * ((p[0] + p[1] + p[2] + p[3] - p[me]) / 3);
    });
  }
  let best = 0;
  for (let i = 1; i < options.length; i++) if (total[i] < total[best]) best = i;
  return options[best];
}

/** What a beginner would do: the instinct alone. Used to measure the opponents against. */
export function beginnerCard(s: HeartsState, rand: () => number): Card {
  const queenOut = s.tricks.some((t) => t.some((p) => p.card === QUEEN)) || s.trick.some((p) => p.card === QUEEN);
  return instinct(playable(s), s.hands[s.turn], s.trick, queenOut, rand);
}
