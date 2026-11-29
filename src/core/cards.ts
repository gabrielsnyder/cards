/**
 * Card primitives shared by every game.
 * A card is an integer 0..51: suit = floor(id / 13), rank = id % 13 + 1 (Ace = 1, King = 13).
 */
export type Card = number;

export const SUITS = ['spades', 'hearts', 'diamonds', 'clubs'] as const;
export const SUIT_GLYPHS = ['♠', '♥', '♦', '♣'] as const;
export const RANK_LABELS = ['', 'A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'] as const;

export const suitOf = (c: Card): number => Math.floor(c / 13);
export const rankOf = (c: Card): number => (c % 13) + 1;
export const isRed = (c: Card): boolean => {
  const s = suitOf(c);
  return s === 1 || s === 2;
};
export const makeCard = (suit: number, rank: number): Card => suit * 13 + (rank - 1);
export const cardName = (c: Card): string => `${RANK_LABELS[rankOf(c)]}${SUIT_GLYPHS[suitOf(c)]}`;

/** Mulberry32: small, fast, seedable PRNG so any deal can be replayed from its number. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Fisher–Yates shuffle of a fresh 52-card deck, deterministic for a given seed. */
export function shuffledDeck(seed: number): Card[] {
  const rand = mulberry32(seed);
  const deck = Array.from({ length: 52 }, (_, i) => i);
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

export const randomSeed = (): number => Math.floor(Math.random() * 0x7fffffff) + 1;
