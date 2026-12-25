/**
 * The win: the four suits lift off the foundations and settle into a turning rose window,
 * one ring per suit, echoing the rosette engraved on the backs.
 */
import type { Rect } from './layout';

export interface FinaleCard { el: HTMLElement; from: Rect; ring: number; spoke: number }
/** The circle to fill, and the size of a card, in board coordinates. */
export interface FinaleStage { cx: number; cy: number; radius: number; cw: number; ch: number }

const RINGS = [
  { r: 1, scale: 1, speed: 0.05 },
  { r: 0.74, scale: 0.84, speed: -0.07 },
  { r: 0.5, scale: 0.68, speed: 0.1 },
  { r: 0.29, scale: 0.5, speed: -0.14 },
];
const FLIGHT = 1.1;
const STAGGER = 0.024;

/** Runs until stopped. `stage` is read each frame, and the wheel eases to follow it
 * when the result sheet opens or the device turns. */
export function playFinale(cards: FinaleCard[], stage: () => FinaleStage): () => void {
  let raf = 0;
  let last = performance.now();
  let t = 0;
  let at: { x: number; y: number; r: number } | null = null;
  // Kings leave first and take the outer spokes round in order.
  const order = [...cards].sort((a, b) => b.spoke - a.spoke || a.ring - b.ring);
  order.forEach((c, i) => {
    c.el.style.transitionDuration = '0ms';
    c.el.style.transitionDelay = '0ms';
    c.el.classList.remove('buried');
    // Outer rings lie underneath, so each inner ring overlaps the one around it.
    c.el.style.zIndex = String(5000 + c.ring * 13 + (i % 13));
  });
  const frame = (now: number) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    t += dt;
    last = now;
    const s = stage();
    const settle = at ? 1 - Math.exp(-dt * 5) : 1;
    at ??= { x: s.cx, y: s.cy, r: s.radius };
    at.x += (s.cx - at.x) * settle;
    at.y += (s.cy - at.y) * settle;
    at.r += (s.radius - at.r) * settle;
    const { x: cx, y: cy, r: fit } = at;
    const size = Math.min(1, (fit * 0.36) / s.ch);
    const reach = fit - (s.ch * size) / 2;
    order.forEach((c, i) => {
      const k = Math.min(1, Math.max(0, (t - i * STAGGER) / FLIGHT));
      const e = 1 - Math.pow(1 - k, 3);
      const ring = RINGS[c.ring];
      const angle = (c.spoke / 13) * Math.PI * 2 + ring.speed * t + (1 - e) * (c.ring % 2 ? 2.2 : -2.2);
      const x1 = cx + Math.sin(angle) * reach * ring.r - s.cw / 2;
      const y1 = cy - Math.cos(angle) * reach * ring.r - s.ch / 2;
      const x = c.from.x + (x1 - c.from.x) * e;
      const y = c.from.y + (y1 - c.from.y) * e;
      const scale = 1 + (ring.scale * size - 1) * e;
      c.el.style.transform = `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0) rotate(${(angle * e).toFixed(4)}rad) scale(${scale.toFixed(4)})`;
    });
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);
  return () => cancelAnimationFrame(raf);
}

export const FINALE_SETTLE_MS = (52 * STAGGER + FLIGHT) * 1000;
