/**
 * FreeCell solver: best-first search, always expanding the most promising position. Finds a
 * win, not the shortest one. As with Klondike, "not found" is not proof that a deal is lost.
 */
import { Card, rankOf, suitOf } from './cards';
import { applyMove, isStuck, legalMoves, safeAutoplay } from './freecell';
import { KState, Move, isFoundation, isWon } from './klondike';

interface Node { s: KState; parent: Node | null; moves: Move[]; depth: number; h: number }

function score(s: KState): number {
  const level = [0, 0, 0, 0];
  let home = 0;
  for (const f of s.foundations) if (f.length) {
    level[suitOf(f[0])] = f.length;
    home += f.length;
  }
  let tangled = 0;
  let digging = 0;
  let empty = 0;
  for (const t of s.tableau) {
    if (!t.length) empty++;
    let low = 99;
    for (let i = 0; i < t.length; i++) {
      const r = rankOf(t[i]);
      if (r > low) tangled++; // sits on top of something that has to go up first
      else low = r;
      if (r === level[suitOf(t[i])] + 1) digging += t.length - 1 - i;
    }
  }
  const used = s.cells!.filter((c) => c.length).length;
  return (52 - home) * 4 + tangled * 5 + digging * 2 + used * 4 - empty * 6;
}

const pack = (cards: Card[]): string => String.fromCharCode(...cards.map((c) => c + 48));
const key = (s: KState): string => s.tableau.map(pack).sort().join('/') + '|' + s.cells!.map(pack).sort().join('');

class Heap {
  private a: Node[] = [];
  get size(): number { return this.a.length; }
  push(n: Node): void {
    const a = this.a;
    let i = a.push(n) - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (a[p].h <= n.h) break;
      a[i] = a[p];
      i = p;
    }
    a[i] = n;
  }
  pop(): Node {
    const a = this.a;
    const top = a[0];
    const n = a.pop()!;
    if (!a.length) return top;
    let i = 0;
    for (;;) {
      let c = 2 * i + 1;
      if (c >= a.length) break;
      if (c + 1 < a.length && a[c + 1].h < a[c].h) c++;
      if (a[c].h >= n.h) break;
      a[i] = a[c];
      i = c;
    }
    a[i] = n;
    return top;
  }
}

export function solveFreecell(start: KState, maxNodes = 20000): Move[] | null {
  const seen = new Set([key(start)]);
  const open = new Heap();
  open.push({ s: start, parent: null, moves: [], depth: 0, h: 0 });
  for (let nodes = 0; open.size && nodes < maxNodes; nodes++) {
    const n = open.pop();
    for (const m of legalMoves(n.s)) {
      let s = applyMove(n.s, m);
      const moves = [m];
      for (let a = safeAutoplay(s); a; a = safeAutoplay(s)) {
        s = applyMove(s, a);
        moves.push(a);
      }
      const k = key(s);
      if (seen.has(k)) continue;
      seen.add(k);
      const depth = n.depth + 1;
      const next: Node = { s, parent: n, moves, depth, h: score(s) + depth * 0.4 };
      if (isWon(s)) {
        const path: Move[][] = [];
        for (let p: Node | null = next; p; p = p.parent) path.push(p.moves);
        return path.reverse().flat();
      }
      if (moves.length === 1 && !isFoundation((m as Move & { kind: 'move' }).to) && isStuck(s)) continue;
      open.push(next);
    }
  }
  return null;
}
