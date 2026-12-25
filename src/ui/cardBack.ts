/**
 * Card backs, engraved by the deal. The seed that shuffles the deck also sets the gearing of
 * a guilloché rosette (the banknote-engraver's lathe pattern), so every deal has a back of
 * its own and the same deal always has the same one.
 */
import { mulberry32 } from '../core/cards';

export const INKS: Record<string, [string, string]> = {
  crimson: ['#a3202c', '#7a121d'],
  navy: ['#22407c', '#142a57'],
  forest: ['#2a5f45', '#173d2b'],
  plum: ['#653069', '#411a45'],
  graphite: ['#464a52', '#2a2d33'],
};

const TAU = Math.PI * 2;

/** A closed curve r(θ) = base + amp·cos(lobes·θ + phase), as an SVG path. */
function ring(cx: number, cy: number, base: number, amp: number, lobes: number, phase: number, twist: number): string {
  const n = Math.max(48, lobes * 10);
  let d = '';
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU;
    const r = base + amp * Math.cos(lobes * a + phase) + twist * Math.cos(2 * lobes * a - phase);
    d += `${i ? 'L' : 'M'}${(cx + r * Math.sin(a)).toFixed(1)} ${(cy - r * Math.cos(a)).toFixed(1)}`;
  }
  return d + 'z';
}

/** The rosette alone, centred on (cx, cy) with the given outer radius. */
export function rosette(seed: number, cx: number, cy: number, radius: number): string {
  const rand = mulberry32(seed ^ 0x5eed);
  const pick = <T>(xs: T[]): T => xs[Math.floor(rand() * xs.length)];
  // Even lobe counts keep the back identical when the card is turned end for end.
  const layers = [
    { at: 0.82, amp: 0.1 + rand() * 0.08, lobes: pick([10, 12, 14, 16, 18, 20]), strands: pick([4, 5, 6]) },
    { at: 0.53, amp: 0.1 + rand() * 0.12, lobes: pick([6, 8, 10, 12, 14]), strands: pick([4, 5, 6]) },
    { at: 0.25, amp: 0.08 + rand() * 0.09, lobes: pick([4, 6, 8, 10]), strands: pick([3, 4]) },
  ];
  let d = '';
  for (const l of layers) {
    const twist = radius * (rand() - 0.5) * 0.07;
    for (let s = 0; s < l.strands; s++) d += ring(cx, cy, radius * l.at, radius * l.amp, l.lobes, (s / l.strands) * TAU, twist);
  }
  return d;
}

/** A whole card back as SVG markup, 250×350. */
export function cardBackSVG(seed: number, ink: string): string {
  const [c1, c2] = INKS[ink] ?? INKS.crimson;
  const rand = mulberry32(seed ^ 0xb0de);
  // Woven border: two strands of a sine wave running round the panel.
  const wave = (phase: number): string => {
    const x0 = 27, y0 = 27, w = 196, h = 296;
    const nx = 10 + 2 * Math.floor(phaseSeed * 3), ny = Math.round((nx * h) / w);
    const seg = (len: number, n: number, pt: (t: number, o: number) => string) => {
      let s = '';
      for (let i = 0; i <= n * 8; i++) s += `L${pt((i / (n * 8)) * len, 4.6 * Math.sin((i / 8) * Math.PI + phase))}`;
      return s;
    };
    const f = (x: number, y: number) => `${x.toFixed(1)} ${y.toFixed(1)}`;
    return (
      'M' +
      (seg(w, nx, (t, o) => f(x0 + t, y0 - o)) + seg(h, ny, (t, o) => f(x0 + w + o, y0 + t)) + seg(w, nx, (t, o) => f(x0 + w - t, y0 + h + o)) + seg(h, ny, (t, o) => f(x0 - o, y0 + h - t))).slice(1) +
      'z'
    );
  };
  const phaseSeed = rand();
  const spread = 9 + Math.floor(rand() * 5);
  // Field: fine arcs radiating from the two ends, meeting behind the rosette.
  let field = '';
  for (let i = 1; i <= Math.ceil(330 / spread); i++) field += `<circle cx="125" cy="40" r="${i * spread}"/><circle cx="125" cy="310" r="${i * spread}"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 250 350"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient><clipPath id="p"><rect x="38" y="38" width="174" height="274" rx="6"/></clipPath></defs>
<rect width="250" height="350" fill="#fbf7ec"/><rect x="13" y="13" width="224" height="324" rx="11" fill="url(#g)"/>
<g fill="none" stroke="#fbf3e0"><path d="${wave(0)}${wave(Math.PI)}" stroke-width="1.5" opacity=".75"/>
<rect x="37" y="37" width="176" height="276" rx="7" stroke-width="1.6" opacity=".85"/>
<g clip-path="url(#p)" stroke-width="1" opacity=".2">${field}</g>
<circle cx="125" cy="175" r="84" fill="url(#g)" stroke-width="1.6" opacity="1"/>
<path d="${rosette(seed, 125, 175, 82)}" stroke-width="1.15" opacity=".85"/></g>
<circle cx="125" cy="175" r="5" fill="#fbf3e0"/></svg>`;
}

export const svgUrl = (svg: string): string => `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
