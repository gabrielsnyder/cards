/**
 * Procedural card faces. Suits are vector paths (never font glyphs, which iOS may
 * render as emoji). Indices are oversized because on a phone only the top strip of
 * a fanned card is visible.
 */
import { courtBust } from './courts';
import { Card, RANK_LABELS, isRed, rankOf, suitOf } from '../core/cards';

// Suit shapes in a 100×100 box, as SVG markup (the club is several shapes, so it can't be one path).
const SUIT_SHAPES = [
  // spade: one pointed body, flared stem
  '<path d="M50 2C59 19 96 39 96 63c0 15-11 24-23 24-9 0-16-4-19-11 1 10 5 17 13 22H33c8-5 12-12 13-22-3 7-10 11-19 11C15 87 4 78 4 63 4 39 41 19 50 2z"/>',
  // heart
  '<path d="M50 92C22 70 3 52 3 30 3 14 15 4 29 4c10 0 17 6 21 14 4-8 11-14 21-14 14 0 26 10 26 26 0 22-19 40-47 62z"/>',
  // diamond
  '<path d="M50 2C62 20 76 36 92 50 76 64 62 80 50 98 38 80 24 64 8 50 24 36 38 20 50 2z"/>',
  // club: three separate round lobes, so it never reads as a spade at small sizes
  '<circle cx="50" cy="26" r="22"/><circle cx="25" cy="60" r="22"/><circle cx="75" cy="60" r="22"/><circle cx="50" cy="54" r="12"/><path d="M45 58c0 17-5 30-15 40h40C60 88 55 75 55 58z"/>',
];

/** One hidden <svg> holding the suit symbols; every card face <use>s them. */
export function suitDefs(): string {
  return `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>${SUIT_SHAPES.map(
    (d, i) => `<symbol id="suit${i}" viewBox="0 0 100 100">${d}</symbol>`,
  ).join('')}<clipPath id="court-frame"><rect x="54" y="16" width="142" height="318" rx="5"/></clipPath></defs></svg>`;
}

const W = 250;
const H = 350;

const pip = (suit: number, cx: number, cy: number, size: number, flip = false): string =>
  `<use href="#suit${suit}" x="${cx - size / 2}" y="${cy - size / 2}" width="${size}" height="${size}"${
    flip ? ` transform="rotate(180 ${cx} ${cy})"` : ''
  }/>`;

// Pip grid: three columns, rows as fractions of the pip field height.
const L = 86, M = 125, R = 164;
const LAYOUTS: Record<number, [number, number][]> = {
  2: [[M, 0], [M, 1]],
  3: [[M, 0], [M, 0.5], [M, 1]],
  4: [[L, 0], [R, 0], [L, 1], [R, 1]],
  5: [[L, 0], [R, 0], [M, 0.5], [L, 1], [R, 1]],
  6: [[L, 0], [R, 0], [L, 0.5], [R, 0.5], [L, 1], [R, 1]],
  7: [[L, 0], [R, 0], [M, 0.25], [L, 0.5], [R, 0.5], [L, 1], [R, 1]],
  8: [[L, 0], [R, 0], [M, 0.25], [L, 0.5], [R, 0.5], [M, 0.75], [L, 1], [R, 1]],
  9: [[L, 0], [R, 0], [L, 1 / 3], [R, 1 / 3], [M, 0.5], [L, 2 / 3], [R, 2 / 3], [L, 1], [R, 1]],
  10: [[L, 0], [R, 0], [M, 1 / 6], [L, 1 / 3], [R, 1 / 3], [L, 2 / 3], [R, 2 / 3], [M, 5 / 6], [L, 1], [R, 1]],
};
const FIELD_TOP = 58;
const FIELD_BOTTOM = H - FIELD_TOP;

const pips = (suit: number, rank: number): string =>
  LAYOUTS[rank].map(([x, f]) => pip(suit, x, FIELD_TOP + f * (FIELD_BOTTOM - FIELD_TOP), 46, f > 0.5)).join('');

/** Double-ended court: the same figure twice, turned about the waist, in a ruled frame. */
function court(suit: number, rank: number): string {
  const half = `<g transform="translate(55 18)">${courtBust(rank, suit)}</g>`;
  return `<g class="court"><g clip-path="url(#court-frame)">${half}<g transform="rotate(180 125 175)">${half}</g></g>
    <rect x="54" y="172.5" width="142" height="5" class="gold line"/>
    <rect x="54" y="16" width="142" height="318" rx="5" class="frame"/></g>`;
}

/** Aces carry the engraver's work: fine concentric rules cut into the pip, and a ring around the spade. */
function ace(suit: number, cx: number, cy: number, size: number): string {
  const inner = [0.8, 0.62, 0.44].map((k) => pip(suit, cx, cy + (suit === 0 ? size * 0.02 : 0), size * k)).join('');
  return `${pip(suit, cx, cy, size)}<g class="cut" stroke-width="${(130 / size).toFixed(2)}">${inner}</g>`;
}

/** Rank set slightly condensed, the way card indices are, so the wide letters keep clear of the edge. */
const rankText = (label: string, x: number, y: number, size: number): string => {
  const squeeze = label === '10' ? 0.8 : 'AKQ'.includes(label) ? 0.84 : 0.95;
  return `<text transform="translate(${x} ${y}) scale(${squeeze} 1)" class="idx" font-size="${size}" text-anchor="middle"${label === '10' ? ' letter-spacing="-5"' : ''}>${label}</text>`;
};

const face = (kind: string, c: Card, body: string): string =>
  `<svg class="face-svg ${kind} ${isRed(c) ? 'red' : 'black'}" viewBox="0 0 ${W} ${H}" aria-hidden="true">${body}</svg>`;

/** Full face for tablets and desktops: rank and suit in opposite top corners so both survive a tight fan, laid-out pips, double-ended courts. */
export function cardFaceSVG(c: Card): string {
  const suit = suitOf(c);
  const rank = rankOf(c);
  const label = RANK_LABELS[rank];
  const wide = label === '10';
  const index = rankText(label, wide ? 31 : 30, 58, 64) + pip(suit, 221, 34, 40);
  const body = rank === 1 ? ace(suit, 125, 175, 128) : rank > 10 ? court(suit, rank) : pips(suit, rank);
  return face('classic', c, `${body}${index}<g transform="rotate(180 125 175)">${index}</g>`);
}

/**
 * Large-print face for small cards (phones). On a fanned column only the top of each card
 * shows, so that strip carries a big rank and a big suit and nothing else; the body is one
 * large suit symbol, or the court figure.
 */
export function cardFaceCompactSVG(c: Card): string {
  const suit = suitOf(c);
  const rank = rankOf(c);
  const label = RANK_LABELS[rank];
  const wide = label === '10';
  const strip = rankText(label, wide ? 64 : 58, 90, 106) + pip(suit, 194, 51, 80);
  const body =
    rank > 10
      ? `<g class="court" transform="translate(16.5 106.6) scale(1.55)">${courtBust(rank, suit)}</g>`
      : rank === 1
        ? ace(suit, 125, 226, 158)
        : pip(suit, 125, 228, 150);
  return face('compact', c, body + strip);
}
