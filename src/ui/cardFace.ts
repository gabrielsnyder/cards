/**
 * Procedural card faces. Suits are vector paths (never font glyphs, which iOS may
 * render as emoji). Indices are oversized because on a phone only the top strip of
 * a fanned card is visible.
 */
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
  ).join('')}</defs></svg>`;
}

export const suitIcon = (suit: number, cls = ''): string =>
  `<svg class="${cls}" viewBox="0 0 100 100" aria-hidden="true"><use href="#suit${suit}"/></svg>`;

const W = 250;
const H = 350;

const pip = (suit: number, cx: number, cy: number, size: number, flip = false): string =>
  `<use href="#suit${suit}" x="${cx - size / 2}" y="${cy - size / 2}" width="${size}" height="${size}"${
    flip ? ` transform="rotate(180 ${cx} ${cy})"` : ''
  }/>`;

// Pip grid: three columns, rows as fractions of the pip field height.
const L = 82, M = 125, R = 168;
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

const FIELD_TOP = 112;
const FIELD_BOTTOM = 300;

function pips(suit: number, rank: number): string {
  const size = rank >= 9 ? 40 : 44;
  return LAYOUTS[rank]
    .map(([x, f]) => pip(suit, x, FIELD_TOP + f * (FIELD_BOTTOM - FIELD_TOP), size, f > 0.5))
    .join('');
}

function court(suit: number, rank: number): string {
  const letter = RANK_LABELS[rank];
  const x0 = 58, y0 = 96, w = 134, h = 222;
  const crown =
    rank === 13
      ? `<path d="M100 150l9-26 16 18 16-18 9 26z" class="ink" opacity=".9"/>`
      : rank === 12
        ? `<path d="M105 148q20-30 40 0" fill="none" class="stroke" stroke-width="5"/><circle cx="125" cy="128" r="5" class="ink"/>`
        : `<path d="M110 146h30" class="stroke" stroke-width="5"/><path d="M125 130v16" class="stroke" stroke-width="5"/>`;
  return `
    <rect x="${x0}" y="${y0}" width="${w}" height="${h}" rx="10" class="court-bg"/>
    <rect x="${x0 + 6}" y="${y0 + 6}" width="${w - 12}" height="${h - 12}" rx="6" fill="none" class="stroke" stroke-width="2" opacity=".55"/>
    ${crown}
    <text x="125" y="236" text-anchor="middle" class="court-letter">${letter}</text>
    ${pip(suit, 125, 276, 30)}
    ${pip(suit, x0 + 22, y0 + 22, 18)}${pip(suit, x0 + w - 22, y0 + h - 22, 18, true)}`;
}

function ace(suit: number): string {
  return pip(suit, 125, 210, suit === 0 ? 120 : 104);
}

const cache = new Map<Card, string>();

export function cardFaceSVG(c: Card): string {
  const hit = cache.get(c);
  if (hit) return hit;
  const suit = suitOf(c);
  const rank = rankOf(c);
  const label = RANK_LABELS[rank];
  const tone = `${isRed(c) ? 'red' : 'black'} s${suit}`;
  const body = rank === 1 ? ace(suit) : rank > 10 ? court(suit, rank) : pips(suit, rank);
  const idxSize = label.length > 1 ? 66 : 76;
  const svg = `<svg class="face-svg classic ${tone}" viewBox="0 0 ${W} ${H}" aria-hidden="true">
    <rect x="1.5" y="1.5" width="${W - 3}" height="${H - 3}" rx="18" class="paper"/>
    <text x="${label.length > 1 ? 10 : 16}" y="72" class="idx" font-size="${idxSize}"${label.length > 1 ? ' letter-spacing="-6"' : ''}>${label}</text>
    ${pip(suit, 207, 40, 50)}
    <g transform="rotate(180 125 175)"><g transform="scale(.62)">
      <text x="${label.length > 1 ? 10 : 16}" y="72" class="idx" font-size="${idxSize}"${label.length > 1 ? ' letter-spacing="-6"' : ''}>${label}</text>
    </g></g>
    <g class="ink">${body}</g>
  </svg>`;
  cache.set(c, svg);
  return svg;
}

const compactCache = new Map<Card, string>();

/**
 * Large-print face for small cards (phones). On a fanned column only the top ~27% of each
 * card shows, so that strip carries a big rank and a big suit and nothing else; the body
 * is one large suit symbol, readable on the top card of every column.
 */
export function cardFaceCompactSVG(c: Card): string {
  const hit = compactCache.get(c);
  if (hit) return hit;
  const suit = suitOf(c);
  const rank = rankOf(c);
  const label = RANK_LABELS[rank];
  const tone = `${isRed(c) ? 'red' : 'black'} s${suit}`;
  const wide = label.length > 1;
  const svg = `<svg class="face-svg compact ${tone}" viewBox="0 0 ${W} ${H}" aria-hidden="true">
    <rect x="1.5" y="1.5" width="${W - 3}" height="${H - 3}" rx="18" class="paper"/>
    <text x="${wide ? 6 : 14}" y="90" class="idx" font-size="${wide ? 100 : 108}"${wide ? ' letter-spacing="-9"' : ''}>${label}</text>
    ${pip(suit, 194, 50, 80)}
    <g class="ink">${
      rank > 10
        ? `${pip(suit, 125, 182, 92)}<text x="125" y="328" text-anchor="middle" class="court-letter" font-size="96">${label}</text>`
        : pip(suit, 125, 228, 150)
    }</g>
  </svg>`;
  compactCache.set(c, svg);
  return svg;
}
