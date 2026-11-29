import { KState, PileId, TABLEAU, FOUNDATIONS, pileIndex } from '../core/klondike';

export interface Rect { x: number; y: number; w: number; h: number }
export interface CardPos { x: number; y: number; z: number; faceUp: boolean }

export interface Geometry {
  cw: number;
  ch: number;
  radius: number;
  piles: Record<PileId, Rect>; // base slot of each pile
  tableauBottom: number;
  wasteFanDx: number;
  leftHanded: boolean;
}

export function computeGeometry(W: number, H: number, leftHanded: boolean): Geometry {
  const portrait = H > W;
  const padX = Math.max(6, Math.min(24, W * 0.02));
  const gapRatio = portrait ? 0.09 : 0.16;
  let cw = (W - 2 * padX) / (7 + 6 * gapRatio);
  // Leave enough height for the top row plus a reasonably fanned tableau.
  cw = Math.min(cw, H / (portrait ? 4.4 : 3.6) / 1.4, 132);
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
    tableauBottom: H - top,
    wasteFanDx: (leftHanded ? -1 : 1) * Math.min(cw * 0.36, (cw + gap) / 2.4),
    leftHanded,
  };
}

/** Vertical offsets for a tableau column, compressed when the column would overflow. */
export function columnOffsets(g: Geometry, down: number, total: number, extraUp = 0): { downDy: number; upDy: number } {
  let downDy = g.ch * 0.1;
  let upDy = g.ch * 0.27;
  const up = total - down + extraUp;
  const avail = g.tableauBottom - g.piles.t0.y - g.ch;
  const need = down * downDy + Math.max(0, up - 1) * upDy;
  if (need > avail && need > 0) {
    const k = avail / need;
    downDy *= Math.max(k, 0.45);
    upDy = Math.max(g.ch * 0.15, (avail - down * downDy) / Math.max(1, up - 1));
    upDy = Math.min(upDy, g.ch * 0.27);
  }
  return { downDy, upDy };
}

/** Where every card should be for a given state. */
export function layoutState(s: KState, g: Geometry): Map<number, CardPos> {
  const out = new Map<number, CardPos>();
  const { piles } = g;

  s.stock.forEach((c, i) => {
    const d = Math.min(i, 24) * 0; // flat stack; depth conveyed by shadow
    out.set(c, { x: piles.stock.x - d, y: piles.stock.y - d, z: 100 + i, faceUp: false });
  });

  const fan = Math.min(s.wasteFan || 1, 3, s.waste.length);
  const firstFanned = s.waste.length - (s.drawCount === 3 ? fan : 1);
  s.waste.forEach((c, i) => {
    const k = Math.max(0, i - firstFanned);
    out.set(c, { x: piles.waste.x + (s.drawCount === 3 ? k * g.wasteFanDx : 0), y: piles.waste.y, z: 200 + i, faceUp: true });
  });

  FOUNDATIONS.forEach((f) => {
    s.foundations[pileIndex(f)].forEach((c, i) => out.set(c, { x: piles[f].x, y: piles[f].y, z: 300 + i, faceUp: true }));
  });

  TABLEAU.forEach((t, col) => {
    const cards = s.tableau[col];
    const down = s.down[col];
    const { downDy, upDy } = columnOffsets(g, down, cards.length);
    let y = piles[t].y;
    cards.forEach((c, i) => {
      out.set(c, { x: piles[t].x, y, z: 400 + i, faceUp: i >= down });
      y += i < down ? downDy : upDy;
    });
  });
  return out;
}

/** The drop zone of a pile: the slot plus, for tableau, the column below its top card. */
export function dropZone(s: KState, g: Geometry, p: PileId, layout: Map<number, CardPos>): Rect {
  const base = g.piles[p];
  if (p[0] !== 't') return base;
  const cards = s.tableau[pileIndex(p)];
  const topY = cards.length ? layout.get(cards[cards.length - 1])!.y : base.y;
  return { x: base.x, y: base.y, w: base.w, h: topY - base.y + g.ch };
}
