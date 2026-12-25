/**
 * The court cards: original figures drawn from flat shapes, one bust per rank, dressed by suit.
 * Each bust sits in a 140×157 box with its waist on the bottom edge, so it can be used once
 * (large, on small cards) or twice, turned about the waist (the traditional double-ended court).
 *
 * Colours come from CSS: --suit is the card's own colour, --foil the other one, --gold the metal.
 */

const suitUse = (suit: number, cx: number, cy: number, size: number, cls: string): string =>
  `<use href="#suit${suit}" x="${cx - size / 2}" y="${cy - size / 2}" width="${size}" height="${size}" class="${cls}"/>`;

const mirror = (s: string): string => `${s}<g transform="translate(140 0) scale(-1 1)">${s}</g>`;

/** Embroidery on the robe: each suit has its own cloth. Drawn for one side and mirrored. */
const CLOTH = [
  // spades: chevrons
  mirror('<path class="g-line" d="M13 151l12-9 12 9M17 138l12-9 12 9M25 126l11-8 11 8"/>'),
  // hearts: scattered beads
  mirror('<g class="gold"><circle cx="18" cy="148" r="2.6"/><circle cx="31" cy="150" r="2.6"/><circle cx="44" cy="152" r="2.6"/><circle cx="24" cy="137" r="2.6"/><circle cx="37" cy="139" r="2.6"/><circle cx="32" cy="126" r="2.6"/><circle cx="45" cy="128" r="2.6"/><circle cx="42" cy="115" r="2.6"/></g>'),
  // diamonds: lozenge lattice
  mirror('<path class="g-line" d="M10 146l14-22M20 154l24-42M34 155l16-28M12 138l24 16M20 125l30 21M31 114l20 15"/>'),
  // clubs: long pleats
  mirror('<path class="g-line" d="M16 154c1-14 5-24 12-32M26 155c1-16 5-28 12-38M36 156c0-16 3-30 9-43"/>'),
];

const robe = (suit: number): string => `
  <path class="suit" d="M-10 157v-9c0-26 28-37 58-44h44c30 7 58 18 58 44v9z"/>
  ${CLOTH[suit]}
  <path class="paper-fill line" d="M47 102l23 55 23-55z"/>
  <path class="foil" d="M54 102l16 41 16-41z"/>
  <path class="g-line thick" d="M45.5 103l22.5 54M94.5 103l-22.5 54"/>`;

const face = (y: number, lips: string): string => `
  <path class="paper-fill line" d="M53 ${y - 8}c0-15 34-15 34 0v14c0 13-9 22-17 22s-17-9-17-22z"/>
  <path class="line" d="M58 ${y - 5}q4.5-3.5 9 0M73 ${y - 5}q4.5-3.5 9 0"/>
  <path class="line" d="M59 ${y + 1}q3.5 2.8 7 0M74 ${y + 1}q3.5 2.8 7 0"/>
  <path class="line" d="M69 ${y - 3}l-2 12q2.5 2 5 .4"/>
  ${lips}`;

const lips = (y: number): string => `<path class="lips" d="M64.5 ${y}q2.7-2.6 5.5-.6 2.8-2 5.5.6-5.5 5-11 0z"/>`;

function king(suit: number): string {
  // The king of hearts goes without a moustache, as he has for centuries.
  const tache = suit === 1 ? lips(83) : `<path class="hair line" d="M70 79c-5-3-11-1-14 5 6 2 11 1 14-2 3 3 8 4 14 2-3-6-9-8-14-5z"/>`;
  return `
  ${robe(suit)}
  <path class="hair line" d="M50 58c-15 3-17 18-12 27-5 5-2 15 7 15 4 7 46 7 50 0 9 0 12-10 7-15 5-9 3-24-12-27z"/>
  <path class="line" d="M45 66c-5 6-3 13 0 18M95 66c5 6 3 13 0 18"/>
  ${face(68, '')}
  <path class="hair line" d="M53 74c0 24 6 41 17 46 11-5 17-22 17-46-2 7-6 9-9 8-5-2-11-2-16 0-3 1-7-1-9-8z"/>
  <path class="line" d="M61 90c1 10 4 18 7 23M79 90c-1 10-4 18-7 23M70 92v22"/>
  ${tache}
  <path class="gold line" d="M43 56l-7-34 17 14 17-24 17 24 17-14-7 34z"/>
  <path class="suit line" d="M42 57c0-9 56-9 56 0v4c-18-6-38-6-56 0z"/>
  <g class="gold line"><circle cx="36" cy="20" r="4"/><circle cx="104" cy="20" r="4"/><circle cx="70" cy="9" r="5"/></g>
  ${suitUse(suit, 70, 38, 14, 'suit')}
  <g><path class="paper-fill line" d="M118 116V42l4.5-9 4.5 9v74z"/><path class="line" d="M122.5 44v66"/>
  <path class="gold line" d="M109 114h27v6h-27z"/><path class="foil line" d="M119.5 120h6v20h-6z"/><circle class="gold line" cx="122.5" cy="143" r="5"/></g>`;
}

function queen(suit: number): string {
  return `
  <path class="foil line" d="M70 26c-32 0-42 26-40 52 1 18-6 28-10 38h100c-4-10-11-20-10-38 2-26-8-52-40-52z"/>
  ${robe(suit)}
  <path class="hair line" d="M70 38c-24 0-30 18-28 36 1 14-6 22-2 34 7 4 14 1 16-6l28 0c2 7 9 10 16 6 4-12-3-20-2-34 2-18-4-36-28-36z"/>
  <path class="line" d="M48 62c-2 14 1 24-3 40M92 62c2 14-1 24 3 40"/>
  <path class="paper-fill line" d="M62 88h16v12c4 3 8 4 10 5-4 9-32 9-36 0 2-1 6-2 10-5z"/>
  ${face(68, lips(81))}
  <path class="hair line" d="M70 47c-9 0-16 5-18 16 9-1 15-5 18-10 3 5 9 9 18 10-2-11-9-16-18-16z"/>
  <path class="gold line" d="M44 47c-1-9-3-15-8-20 8 0 14 3 18 8 2-8 8-15 16-20 8 5 14 12 16 20 4-5 10-8 18-8-5 5-7 11-8 20-16-7-36-7-52 0z"/>
  ${suitUse(suit, 70, 31, 13, 'suit')}
  <g class="gold"><circle cx="58" cy="107" r="2.4"/><circle cx="64" cy="110" r="2.4"/><circle cx="70" cy="111.5" r="2.9"/><circle cx="76" cy="110" r="2.4"/><circle cx="82" cy="107" r="2.4"/></g>
  <path class="stem" d="M20 150c-1-18-1-32 1-48"/><path class="gold line" d="M20 134c-9-1-12-7-12-12 8 0 12 5 12 12zM20 126c8-1 11-6 11-11-7 0-11 4-11 11z"/>
  <circle class="paper-fill line" cx="21" cy="90" r="14.5"/>${suitUse(suit, 21, 90, 17, 'suit')}`;
}

function jack(suit: number): string {
  return `
  ${robe(suit)}
  <path class="hair line" d="M52 48c-12 6-14 22-12 36 0 8-5 10-7 9 1 8 12 11 20 5h34c8 6 19 3 20-5-2 1-7-1-7-9 2-14 0-30-12-36z"/>
  <path class="line" d="M47 62c-2 10-1 18-1 30M93 62c2 10 1 18 1 30"/>
  <path class="paper-fill line" d="M62 88h16v14H62z"/>
  ${face(68, lips(82))}
  <path class="paper-fill line" d="M43 103q4-7 9-3 4-6 9-1 4-5 9 0 5-5 9 0 5-5 9 1 5-4 9 3-4 8-9 4-4 7-9 2-4 6-9 1-5 5-9-1-5 5-9-2-5 4-9-4z"/>
  <path class="hair line" d="M53 62c4-3 6-7 7-12h20c1 5 3 9 7 12V48H53z"/>
  <path class="foil line" d="M92 30c8-16 22-22 36-20-3 5-3 7 0 10-6-1-8 1-9 5-4-2-7 0-8 4-5-1-9 1-13 7z"/><path class="line" d="M96 32c8-9 16-14 26-17"/>
  <path class="suit line" d="M40 46c-6-14 8-28 32-28 20 0 34 10 30 26z"/>
  <path class="gold line" d="M38 46c20-7 45-8 65-2v8c-20-6-45-5-64 2z"/>
  <circle class="gold line" cx="92" cy="37" r="6"/>
  <path class="stem wood" d="M21 157V52"/>
  <path class="paper-fill line" d="M21 22l6 24h-12z"/><path class="gold line" d="M22 48c12-8 15 2 14 14-4-5-9-6-14-4zM20 48c-7-1-11 2-14 8 5-1 9 0 14 2z"/>`;
}

/** One waist-up figure. Alternate suits face the other way so the four don't look stamped. */
export function courtBust(rank: number, suit: number): string {
  const art = (rank === 13 ? king : rank === 12 ? queen : jack)(suit);
  return suit === 1 || suit === 3 ? `<g transform="translate(140 0) scale(-1 1)">${art}</g>` : art;
}
