import { CELLS, COLUMNS } from '../core/freecell';
import { FOUNDATIONS, KState, PileId, TABLEAU, pileIndex } from '../core/klondike';
import type { SolitaireId } from '../core/rules';

export interface Rect { x: number; y: number; w: number; h: number }
export interface CardPos { x: number; y: number; z: number; faceUp: boolean }

export interface Geometry {
  cw: number;
  ch: number;
  radius: number;
  piles: Partial<Record<PileId, Rect>> & { t0: Rect }; // base slot of each pile
  /** Where the deck is gathered before a deal. */
  gather: Rect;
  tableauBottom: number;
  wasteFanDx: number;
  wasteFanDy: number;
  leftHanded: boolean;
  /** Offset between face-up cards in a column, as a fraction of card height. */
  fan: number;
  /** 'top': stock and foundations above the tableau. 'side': in columns beside it (short landscape screens). */
  mode: 'top' | 'side';
}

/**
 * On wide, short screens the side arrangement wins even at similar card size, because the
 * tableau gets the full height to fan into. Elsewhere (desktop, tablets) keep the classic
 * layout unless the side one would give clearly bigger cards.
 */
export function computeGeometry(W: number, H: number, leftHanded: boolean, game: SolitaireId = 'klondike'): Geometry {
  if (game === 'freecell') return freecellGeometry(W, H, leftHanded);
  const top = topGeometry(W, H, leftHanded);
  const side = sideGeometry(W, H, leftHanded);
  const wideAndShort = W / H >= 1.6 && H < 600;
  return side.cw >= top.cw * (wideAndShort ? 0.8 : 1.1) ? side : top;
}

function topGeometry(W: number, H: number, leftHanded: boolean): Geometry {
  const portrait = H > W;
  const roomy = W >= 600;
  const padX = portrait ? (roomy ? 22 : 4) : Math.max(6, Math.min(24, W * 0.02));
  const gapRatio = portrait ? (roomy ? 0.1 : 0.055) : 0.16;
  let cw = (W - 2 * padX) / (7 + 6 * gapRatio);
  // Leave enough height for the top row plus a reasonably fanned tableau.
  cw = Math.min(cw, H / (portrait ? 4.4 : 3.9) / 1.4, 132);
  const ch = cw * 1.4;
  const gap = cw * gapRatio;
  const totalW = 7 * cw + 6 * gap;
  const x0 = (W - totalW) / 2;
  const top = Math.max(8, Math.min(20, H * 0.02));
  const colX = (i: number) => x0 + i * (cw + gap);
  const tableauY = top + ch + Math.max(cw * 0.28, 12);

  const order: PileId[] = leftHanded
    ? ['f0', 'f1', 'f2', 'f3', 'none' as PileId, 'waste', 'stock']
    : ['stock', 'waste', 'none' as PileId, 'f0', 'f1', 'f2', 'f3'];
  const piles = {} as Record<PileId, Rect>;
  order.forEach((p, i) => {
    if ((p as string) !== 'none') piles[p] = { x: colX(i), y: top, w: cw, h: ch };
  });
  TABLEAU.forEach((p, i) => (piles[p] = { x: colX(i), y: tableauY, w: cw, h: ch }));

  return {
    cw,
    ch,
    radius: cw * 0.08,
    piles,
    gather: piles.stock,
    tableauBottom: H - top,
    wasteFanDx: (leftHanded ? -1 : 1) * Math.min(cw * 0.36, (cw + gap) / 2.4),
    wasteFanDy: 0,
    leftHanded,
    // A tall phone has height to spare: open the columns up so more of each card shows.
    fan: portrait ? 0.31 : 0.27,
    mode: 'top',
  };
}

/**
 * Landscape phones: stock over waste in a column on one side, foundations in a 2×2 block
 * on the other, and the tableau between them with the full height to fan into.
 */
function sideGeometry(W: number, H: number, leftHanded: boolean): Geometry {
  const padX = Math.max(6, Math.min(20, W * 0.015));
  // iOS reserves the top edge in landscape for its swipe-down gestures even though it reports
  // no safe-area inset there, so keep cards well clear of it.
  const top = 28;
  const bottom = 8; // the score bar below already gives breathing room
  const gapR = 0.12;
  const groupR = 0.3;
  // 10 card columns: 1 talon + 7 tableau + 2 foundation.
  let cw = (W - 2 * padX) / (10 + 7 * gapR + 2 * groupR);
  // Talon column must hold the stock plus a three-card waste fan beneath it.
  cw = Math.min(cw, (H - top - bottom) / (2.1 + 0.4) / 1.4, 132);
  const ch = cw * 1.4;
  const gap = cw * gapR;
  const group = cw * groupR;
  const totalW = 10 * cw + 7 * gap + 2 * group;
  const x0 = (W - totalW) / 2;
  const vGap = Math.max(gap, ch * 0.1);

  // Columns left→right; mirrored for left-handed play.
  const xs: number[] = [];
  let x = x0;
  for (let i = 0; i < 10; i++) {
    xs.push(x);
    x += cw + (i === 0 || i === 7 ? group : gap);
  }
  const col = (i: number) => (leftHanded ? xs[9 - i] : xs[i]);
  const piles = {} as Record<PileId, Rect>;
  const at = (cx: number, y: number): Rect => ({ x: cx, y, w: cw, h: ch });
  piles.stock = at(col(0), top);
  piles.waste = at(col(0), top + ch + vGap);
  TABLEAU.forEach((p, i) => (piles[p] = at(col(1 + i), top)));
  // Foundations 2×2, ordered so f0/f1 are on the top row.
  const fl = leftHanded ? [col(9), col(8)] : [col(8), col(9)];
  piles.f0 = at(fl[0], top);
  piles.f1 = at(fl[1], top);
  piles.f2 = at(fl[0], top + ch + vGap);
  piles.f3 = at(fl[1], top + ch + vGap);

  return {
    cw,
    ch,
    radius: cw * 0.08,
    piles,
    gather: piles.stock,
    tableauBottom: H - bottom,
    wasteFanDx: 0,
    wasteFanDy: ch * 0.2,
    leftHanded,
    fan: 0.27,
    mode: 'side',
  };
}

/** Eight columns, with four free cells and four foundations above them or, on a phone held sideways, on either side. */
function freecellGeometry(W: number, H: number, leftHanded: boolean): Geometry {
  const piles = {} as Record<PileId, Rect>;
  const place = (ids: PileId[], xs: number[], y: number, cw: number) => ids.forEach((p, i) => (piles[p] = { x: xs[i], y, w: cw, h: cw * 1.4 }));
  const [left, right] = leftHanded ? [FOUNDATIONS, CELLS] : [CELLS, FOUNDATIONS];
  const side = W / H >= 1.6 && H < 600;
  let cw: number;
  let bottom: number;
  if (side) {
    const gapR = 0.1, groupR = 0.32, top = 28;
    cw = Math.min((W - 24) / (12 + 9 * gapR + 2 * groupR), (H - top - 8) / 2.4 / 1.4, 132);
    const xs: number[] = [];
    let x = (W - cw * (12 + 9 * gapR + 2 * groupR)) / 2;
    for (let i = 0; i < 12; i++) {
      xs.push(x);
      x += cw * (1 + (i === 1 || i === 9 ? groupR : gapR));
    }
    const lower = top + cw * 1.4 * 1.1;
    place(left.slice(0, 2), xs, top, cw);
    place(left.slice(2), xs, lower, cw);
    place(COLUMNS, xs.slice(2), top, cw);
    place(right.slice(0, 2), xs.slice(10), top, cw);
    place(right.slice(2), xs.slice(10), lower, cw);
    bottom = H - 8;
  } else {
    const portrait = H > W;
    const roomy = W >= 600;
    const padX = portrait ? (roomy ? 22 : 3) : Math.max(8, W * 0.02);
    const gapR = portrait ? (roomy ? 0.1 : 0.045) : 0.16;
    cw = Math.min((W - 2 * padX) / (8 + 7 * gapR), H / (portrait ? 4.4 : 3.9) / 1.4, 132);
    const x0 = (W - cw * (8 + 7 * gapR)) / 2;
    const xs = COLUMNS.map((_, i) => x0 + i * cw * (1 + gapR));
    const top = Math.max(8, Math.min(20, H * 0.02));
    place([...left, ...right], xs, top, cw);
    place(COLUMNS, xs, top + cw * 1.4 + Math.max(cw * 0.3, 14), cw);
    bottom = H - top;
  }
  const ch = cw * 1.4;
  return {
    cw, ch, radius: cw * 0.08, piles, gather: { x: (W - cw) / 2, y: H * 0.5, w: cw, h: ch },
    tableauBottom: bottom, wasteFanDx: 0, wasteFanDy: 0, leftHanded, fan: side ? 0.27 : 0.31, mode: side ? 'side' : 'top',
  };
}

/**
 * Vertical offsets for a tableau column. Roomy when there's space, tightened evenly when the
 * column would run past the bottom, and never allowed to overflow.
 */
export function columnOffsets(g: Geometry, down: number, total: number): { downDy: number; upDy: number } {
  const downDy = g.ch * 0.1;
  const upDy = g.ch * g.fan;
  const gapsUp = Math.max(0, total - down - 1);
  const avail = g.tableauBottom - g.piles.t0.y - g.ch;
  if (down * downDy + gapsUp * upDy <= avail) return { downDy, upDy };
  // Face-down cards carry no information, so they give up their space first.
  const tightDown = g.ch * 0.045;
  const room = (avail - down * tightDown) / Math.max(1, gapsUp);
  return { downDy: tightDown, upDy: Math.max(0, Math.min(upDy, room)) };
}

/** Where every card should be for a given state. */
export function layoutState(s: KState, g: Geometry): Map<number, CardPos> {
  const out = new Map<number, CardPos>();
  const { piles } = g;

  const flat = (cards: number[], r: Rect | undefined, z: number, faceUp: boolean) => r && cards.forEach((c, i) => out.set(c, { x: r.x, y: r.y, z: z + i, faceUp }));
  flat(s.stock, piles.stock, 100, false);
  s.cells?.forEach((c, i) => flat(c, piles[CELLS[i]], 250 + i, true));

  const fan = Math.min(s.wasteFan || 1, 3, s.waste.length);
  const firstFanned = s.waste.length - (s.drawCount === 3 ? fan : 1);
  s.waste.forEach((c, i) => {
    const k = Math.max(0, i - firstFanned);
    const fanned = s.drawCount === 3 ? k : 0;
    out.set(c, { x: piles.waste!.x + fanned * g.wasteFanDx, y: piles.waste!.y + fanned * g.wasteFanDy, z: 200 + i, faceUp: true });
  });

  FOUNDATIONS.forEach((f) => flat(s.foundations[pileIndex(f)], piles[f], 300, true));

  s.tableau.forEach((cards, col) => {
    const base = piles[COLUMNS[col]]!;
    const down = s.down[col];
    const { downDy, upDy } = columnOffsets(g, down, cards.length);
    let y = base.y;
    cards.forEach((c, i) => {
      out.set(c, { x: base.x, y, z: 400 + i, faceUp: i >= down });
      y += i < down ? downDy : upDy;
    });
  });
  return out;
}

/** The drop zone of a pile: the slot plus, for tableau, the column below its top card. */
export function dropZone(s: KState, g: Geometry, p: PileId, layout: Map<number, CardPos>): Rect {
  const base = g.piles[p]!;
  if (p[0] !== 't') return base;
  const cards = s.tableau[pileIndex(p)];
  const topY = cards.length ? layout.get(cards[cards.length - 1])!.y : base.y;
  return { x: base.x, y: base.y, w: base.w, h: topY - base.y + g.ch };
}
