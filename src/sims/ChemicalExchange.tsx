/**
 * Chemical exchange and the barometric column (module 13, lesson 13.1, figure 13.1a).
 *
 * Two modes powered by `src/physics/chemical.ts`:
 * - `two-box`: N particles hopping between lattice-gas Box A (M_A sites, energy 0) and
 *   Box B (M_B sites, energy Δu) via Metropolis particle exchange. Shows both boxes,
 *   side-by-side μ / k_B T gauges equalizing, N_A(t / τ) vs exact equilibrium, and
 *   (μ_A − μ_B) / k_B T relaxing to zero with equilibrium jitter σ_Δμ ~ N^(-1/2).
 * - `barometric`: 12-layer isothermal column (M = 50 000 sites per layer, energy k · m g Δz)
 *   showing particles climbing from the bottom layer, layer counts matching the exponential
 *   barometric law, and every layer's chemical potential μ_k collapsing onto one vertical line.
 */

import { useEffect, useRef, useState } from 'preact/hooks';
import type { Lang } from '~/i18n';
import { subscribeSteps } from '~/ui/steps';
import {
  K_B,
  column,
  equilibriumSplit,
  exactCountDistribution,
  latticeGasMu,
  occupationEquilibrium,
  particleExchangeSim,
  relaxationSteps,
  twoBoxes,
  type Boxes,
  type CountDistribution,
} from '../physics/chemical';
import { uniform } from '../physics/kinetics';
import { useFigureCanvas, type FrameInfo, type Palette } from './core/canvas';
import { arrow, withAlpha } from './core/ink';
import { drawAxes, insetBox, makePlot, type Box, type Plot } from './core/plot';
import SimShell, { Slider, Toggle } from './core/SimShell';
import { useNarrow } from './core/useNarrow';

export type ChemicalExchangeMode = 'two-box' | 'barometric';
export type TwoBoxPreset = 'puzzle' | 'against-density' | 'against-energy';
export const N_OPTIONS = [200, 1000, 2000, 8000] as const;

export interface ChemicalExchangeProps {
  id?: string;
  lang?: Lang;
  mode?: ChemicalExchangeMode;
  preset?: TwoBoxPreset;
  /** Energy step Δu / (k_B T) in [0, 3], default 2 */
  deltaU?: number;
  /** Total particles N ∈ {200, 1000, 2000, 8000}, default 2000 */
  nTotal?: number;
  /** When true, jump straight to an equilibrated trace/state */
  settled?: boolean;
  /** Barometric step m g Δz / (k_B T) in [0.1, 0.8], default 0.4 */
  layerDu?: number;
}

const T_SIM = 300;
const KT = K_B * T_SIM;
const COL_LAYERS = 12;
const COL_SITES = 50_000;
const MAX_TRACE = 420;

const lri = (s: string) => '\u2066' + s + '\u2069';

interface Params {
  mode: ChemicalExchangeMode;
  preset: TwoBoxPreset;
  deltaU: number;
  nTotal: number;
  layerDu: number;
}

interface PresetSpec {
  sitesA: number;
  sitesB: number;
  defaultDeltaU: number;
  initial: (n: number) => [number, number];
}

const PRESETS: Record<TwoBoxPreset, PresetSpec> = {
  puzzle: {
    sitesA: 100_000,
    sitesB: 100_000,
    defaultDeltaU: 2,
    initial: (n) => [0, n],
  },
  'against-density': {
    sitesA: 100_000,
    sitesB: 100_000,
    defaultDeltaU: 2,
    initial: (n) => [Math.floor(n / 2), n - Math.floor(n / 2)],
  },
  'against-energy': {
    sitesA: 10_000,
    sitesB: 100_000,
    defaultDeltaU: 0,
    initial: (n) => [Math.floor(n / 2), n - Math.floor(n / 2)],
  },
};

const TEXT = {
  en: {
    label: 'Live figure: chemical potential equilibration in two boxes and in an isothermal barometric column.',
    keys: 'Keys: space runs or pauses, Enter resets, E jumps to equilibrium.',
    modeGroup: 'Mode',
    modeTwoBox: 'Two boxes',
    modeBarometric: 'Barometric column',
    presetGroup: 'Initial state',
    presetPuzzle: 'All in B',
    presetAgainstDensity: 'Against density',
    presetAgainstEnergy: 'Against energy',
    deltaU: 'Energy step Δu / k_B T',
    layerDu: 'Gravity step m g Δz / k_B T',
    nGroup: 'Particles N',
    play: 'Play',
    pause: 'Pause',
    reset: 'Reset',
    jumpEq: 'Jump to equilibrium',
    boxA: 'Box A',
    boxB: 'Box B',
    gaugeTitle: 'μ / k_B T',
    eqLabel: 'eq',
    xAxisTwoBox: 'steps / τ',
    yAxisNA: 'N_A',
    yAxisMuDiff: '(μ_A − μ_B) / k_B T',
    colTitle: '12-layer column',
    barX: 'count N_k',
    barY: 'layer k',
    muColX: 'μ_k / k_B T',
    expCurve: 'e^(−mgz/k_BT)',
    rNA: 'N_A',
    rNB: 'N_B',
    rRatio: 'n_A / n_B',
    rMuA: 'μ_A / k_B T',
    rMuB: 'μ_B / k_B T',
    rMuDiff: '(μ_A − μ_B) / k_B T',
    rMuStd: 'σ_Δμ / k_B T',
    rSlope: 'fitted slope / layer',
    rSpread: 'μ_k spread (k_B T)',
    describeTwoBox: (na: number, nb: number, du: number, dmu: number) =>
      `Two-box exchange with Δu = ${du.toFixed(2)} k_B T: N_A = ${na}, N_B = ${nb}, (μ_A − μ_B) / k_B T = ${dmu.toFixed(3)}.`,
    describeBaro: (layerDu: number, slope: number | null, spread: number | null) =>
      `12-layer barometric column with m g Δz = ${layerDu.toFixed(2)} k_B T: fitted slope ${slope === null ? '—' : slope.toFixed(3)} per layer, μ_k spread ${spread === null ? '—' : spread.toFixed(2)} k_B T.`,
  },
  he: {
    label: `איור חי: השתוות הפוטנציאל הכימי ${lri('μ')} בשתי קופסאות ובעמוד ברומטרי איזותרמי.`,
    keys: `במקלדת: רווח מריץ או עוצר, אנטר מאפס, ${lri('E')} קופץ לשיווי משקל.`,
    modeGroup: 'מצב תצוגה',
    modeTwoBox: 'שתי קופסאות',
    modeBarometric: 'עמוד ברומטרי',
    presetGroup: 'מצב התחלתי',
    presetPuzzle: `כולם ב-${lri('B')}`,
    presetAgainstDensity: 'נגד הצפיפות',
    presetAgainstEnergy: 'נגד האנרגיה',
    deltaU: `מדרגת אנרגיה ${lri('Δu / k_B T')}`,
    layerDu: `מדרגת כבידה ${lri('m g Δz / k_B T')}`,
    nGroup: `מספר חלקיקים ${lri('N')}`,
    play: 'הרצה',
    pause: 'עצירה',
    reset: 'איפוס',
    jumpEq: 'קפיצה לשיווי משקל',
    boxA: `קופסה ${lri('A')}`,
    boxB: `קופסה ${lri('B')}`,
    gaugeTitle: lri('μ / k_B T'),
    eqLabel: 'ש״מ',
    xAxisTwoBox: `צעדים / ${lri('τ')}`,
    yAxisNA: lri('N_A'),
    yAxisMuDiff: lri('(μ_A − μ_B) / k_B T'),
    colTitle: `עמוד בן ${lri('12')} שכבות`,
    barX: `מספר חלקיקים ${lri('N_k')}`,
    barY: `שכבה ${lri('k')}`,
    muColX: lri('μ_k / k_B T'),
    expCurve: lri('e^(−mgz/k_BT)'),
    rNA: lri('N_A'),
    rNB: lri('N_B'),
    rRatio: lri('n_A / n_B'),
    rMuA: lri('μ_A / k_B T'),
    rMuB: lri('μ_B / k_B T'),
    rMuDiff: lri('(μ_A − μ_B) / k_B T'),
    rMuStd: lri('σ_Δμ / k_B T'),
    rSlope: 'שיפוע מותאם לשכבה',
    rSpread: `פיזור ${lri('μ_k')} (${lri('k_B T')})`,
    describeTwoBox: (na: number, nb: number, du: number, dmu: number) =>
      `חילופי חלקיקים בין שתי קופסאות עם ${lri(`Δu = ${du.toFixed(2)} k_B T`)}: ${lri(`N_A = ${na}`)}, ${lri(`N_B = ${nb}`)}, ${lri(`(μ_A − μ_B) / k_B T = ${dmu.toFixed(3)}`)}.`,
    describeBaro: (layerDu: number, slope: number | null, spread: number | null) =>
      `עמוד ברומטרי בן ${lri('12')} שכבות עם ${lri(`m g Δz = ${layerDu.toFixed(2)} k_B T`)}: שיפוע מותאם ${lri(slope === null ? '—' : slope.toFixed(3))} לשכבה, פיזור ${lri(`μ_k`)} הוא ${lri(`${spread === null ? '—' : spread.toFixed(2)} k_B T`)}.`,
  },
} satisfies Record<Lang, unknown>;

interface TwoBoxSim {
  kind: 'two-box';
  boxes: Boxes;
  tau: number;
  exactDist: CountDistribution;
  exactMuDiffStd: number;
  eqMu: number;
  eqNA: number;
  counts: [number, number];
  steps: number;
  rand: () => number;
  seed: number;
  ts: number[];
  nas: number[];
  dmus: number[];
  stride: number;
  lastT: number | null;
}

interface BaroSim {
  kind: 'barometric';
  boxes: Boxes;
  eqCounts: number[];
  eqMu: number;
  counts: number[];
  steps: number;
  rand: () => number;
  seed: number;
  lastT: number | null;
}

type SimState = TwoBoxSim | BaroSim;

interface ReadoutData {
  na: number;
  nb: number;
  densityRatio: number;
  muA: number;
  muB: number;
  muDiff: number;
  muStd: number;
  baroSlope: number | null;
  baroSpread: number | null;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function snapN(n: number): number {
  let best: number = N_OPTIONS[0];
  let bestD = Math.abs(n - best);
  for (const opt of N_OPTIONS) {
    const d = Math.abs(n - opt);
    if (d < bestD) {
      best = opt;
      bestD = d;
    }
  }
  return best;
}

function fromProps(p: ChemicalExchangeProps): Params {
  const preset: TwoBoxPreset = p.preset ?? 'puzzle';
  const defaultDu = PRESETS[preset].defaultDeltaU;
  return {
    mode: p.mode ?? 'two-box',
    preset,
    deltaU: clamp(p.deltaU ?? defaultDu, 0, 3),
    nTotal: snapN(p.nTotal ?? 2000),
    layerDu: clamp(p.layerDu ?? 0.4, 0.1, 0.8),
  };
}

function makeTwoBoxSim(p: Params, seed: number, settled: boolean): TwoBoxSim {
  const spec = PRESETS[p.preset];
  const boxes = twoBoxes(spec.sitesA, spec.sitesB, 0, p.deltaU * KT);
  const tau = relaxationSteps(boxes, p.nTotal, T_SIM);
  const exactDist = exactCountDistribution(boxes, p.nTotal, T_SIM);
  const exactMuDiffStd = exactDist.muDifferenceStd() / KT;
  const eq = occupationEquilibrium(boxes, p.nTotal, T_SIM);
  const init = spec.initial(p.nTotal);
  const rand = uniform(seed);

  const muA0 = latticeGasMu(init[0], boxes.sites[0], boxes.energies[0], T_SIM) / KT;
  const muB0 = latticeGasMu(init[1], boxes.sites[1], boxes.energies[1], T_SIM) / KT;

  const sim: TwoBoxSim = {
    kind: 'two-box',
    boxes,
    tau,
    exactDist,
    exactMuDiffStd,
    eqMu: eq.mu / KT,
    eqNA: exactDist.mean,
    counts: [init[0], init[1]],
    steps: 0,
    rand,
    seed,
    ts: [0],
    nas: [init[0]],
    dmus: [muA0 - muB0],
    stride: 1,
    lastT: null,
  };

  if (settled) {
    settleTwoBox(sim);
  }
  return sim;
}

function settleTwoBox(sim: TwoBoxSim): void {
  const totalSteps = Math.max(400, Math.round(12 * sim.tau));
  const targetPts = 240;
  const recEvery = Math.max(1, Math.floor(totalSteps / targetPts));
  const trace = particleExchangeSim(sim.boxes, sim.counts, T_SIM, totalSteps, sim.rand, recEvery);
  const mA = sim.boxes.sites[0];
  const mB = sim.boxes.sites[1];
  const uA = sim.boxes.energies[0];
  const uB = sim.boxes.energies[1];
  for (let i = 0; i < trace.steps.length; i++) {
    const [na, nb] = trace.counts[i];
    const muA = latticeGasMu(na, mA, uA, T_SIM) / KT;
    const muB = latticeGasMu(nb, mB, uB, T_SIM) / KT;
    sim.ts.push((sim.steps + trace.steps[i]) / sim.tau);
    sim.nas.push(na);
    sim.dmus.push(muA - muB);
  }
  const last = trace.counts[trace.counts.length - 1];
  sim.counts = [last[0], last[1]];
  sim.steps += totalSteps;
  thinTrace(sim);
}

function thinTrace(sim: TwoBoxSim): void {
  while (sim.ts.length > MAX_TRACE) {
    sim.ts = sim.ts.filter((_, i) => i === 0 || i === sim.ts.length - 1 || i % 2 === 0);
    sim.nas = sim.nas.filter((_, i) => i === 0 || i === sim.nas.length - 1 || i % 2 === 0);
    sim.dmus = sim.dmus.filter((_, i) => i === 0 || i === sim.dmus.length - 1 || i % 2 === 0);
    sim.stride *= 2;
  }
}

function advanceTwoBox(sim: TwoBoxSim, dtSec: number): void {
  // ~4 tau per real second -> relaxation completes in ~1.2 s, equilibrium jitter stays lively
  const targetTau = clamp(dtSec * 3.8, 0.03, 0.35);
  const chunk = Math.max(8, Math.round(sim.tau * targetTau));
  const trace = particleExchangeSim(sim.boxes, sim.counts, T_SIM, chunk, sim.rand, chunk);
  const [na, nb] = trace.counts[trace.counts.length - 1];
  sim.counts = [na, nb];
  sim.steps += chunk;
  const muA = latticeGasMu(na, sim.boxes.sites[0], sim.boxes.energies[0], T_SIM) / KT;
  const muB = latticeGasMu(nb, sim.boxes.sites[1], sim.boxes.energies[1], T_SIM) / KT;
  sim.ts.push(sim.steps / sim.tau);
  sim.nas.push(na);
  sim.dmus.push(muA - muB);
  thinTrace(sim);
}

function makeBaroSim(p: Params, seed: number, settled: boolean): BaroSim {
  const boxes = column(COL_LAYERS, COL_SITES, p.layerDu * KT);
  const eqCounts = equilibriumSplit(boxes, p.nTotal, T_SIM);
  const eq = occupationEquilibrium(boxes, p.nTotal, T_SIM);
  const counts = Array.from({ length: COL_LAYERS }, (_, k) => (k === 0 ? p.nTotal : 0));
  const sim: BaroSim = {
    kind: 'barometric',
    boxes,
    eqCounts,
    eqMu: eq.mu / KT,
    counts,
    steps: 0,
    rand: uniform(seed),
    seed,
    lastT: null,
  };
  if (settled) {
    settleBaro(sim);
  }
  return sim;
}

function settleBaro(sim: BaroSim): void {
  const nTotal = sim.counts.reduce((a, b) => a + b, 0);
  const nSteps = Math.max(20_000, Math.round(60 * nTotal));
  const trace = particleExchangeSim(sim.boxes, sim.counts, T_SIM, nSteps, sim.rand, nSteps);
  sim.counts = [...trace.counts[trace.counts.length - 1]];
  sim.steps += nSteps;
}

function advanceBaro(sim: BaroSim, dtSec: number): void {
  const nTotal = sim.counts.reduce((a, b) => a + b, 0);
  const chunk = Math.max(80, Math.round(nTotal * clamp(dtSec * 36, 0.3, 3.0)));
  const trace = particleExchangeSim(sim.boxes, sim.counts, T_SIM, chunk, sim.rand, chunk);
  sim.counts = [...trace.counts[trace.counts.length - 1]];
  sim.steps += chunk;
}

function buildSim(p: Params, seed: number, settled: boolean): SimState {
  return p.mode === 'two-box' ? makeTwoBoxSim(p, seed, settled) : makeBaroSim(p, seed, settled);
}

/** Fit exponential decay slope -d(ln N_k)/dk and compute max-min spread of μ_k / k_B T across populated layers. */
function analyzeBaro(sim: BaroSim): { slope: number | null; spread: number | null; mus: (number | null)[] } {
  const mus: (number | null)[] = new Array(COL_LAYERS).fill(null);
  const xs: number[] = [];
  const ys: number[] = [];
  const popMus: number[] = [];
  const fallbackMus: number[] = [];

  for (let k = 0; k < COL_LAYERS; k++) {
    const c = sim.counts[k];
    const mu = latticeGasMu(c, sim.boxes.sites[k], sim.boxes.energies[k], T_SIM) / KT;
    if (c >= 5) {
      mus[k] = mu;
      xs.push(k);
      ys.push(Math.log(c));
      fallbackMus.push(mu);
      if (c >= 10) popMus.push(mu);
    } else if (c >= 1) {
      mus[k] = mu;
    }
  }

  let slope: number | null = null;
  if (xs.length >= 2) {
    const n = xs.length;
    let sx = 0;
    let sy = 0;
    for (let i = 0; i < n; i++) {
      sx += xs[i];
      sy += ys[i];
    }
    const mx = sx / n;
    const my = sy / n;
    let num = 0;
    let den = 0;
    for (let i = 0; i < n; i++) {
      const dx = xs[i] - mx;
      num += dx * (ys[i] - my);
      den += dx * dx;
    }
    slope = den > 0 ? -num / den : null;
  }

  const arr = popMus.length >= 2 ? popMus : fallbackMus;
  const spread = arr.length >= 2 ? Math.max(...arr) - Math.min(...arr) : null;
  return { slope, spread, mus };
}

function computeReadout(sim: SimState): ReadoutData {
  if (sim.kind === 'two-box') {
    const [na, nb] = sim.counts;
    const mA = sim.boxes.sites[0];
    const mB = sim.boxes.sites[1];
    const nA = na / mA;
    const nB = nb / mB;
    const densityRatio = nB > 0 ? nA / nB : Infinity;
    const muA = latticeGasMu(na, mA, sim.boxes.energies[0], T_SIM) / KT;
    const muB = latticeGasMu(nb, mB, sim.boxes.energies[1], T_SIM) / KT;
    const muDiff = muA - muB;

    // Report exact stationary σ_Δμ (matching the ±σ_Δμ canvas band) rather than a short correlated tail.
    const muStd = sim.exactMuDiffStd;

    return {
      na,
      nb,
      densityRatio,
      muA,
      muB,
      muDiff,
      muStd,
      baroSlope: null,
      baroSpread: null,
    };
  }
  const { slope, spread } = analyzeBaro(sim);
  return {
    na: 0,
    nb: 0,
    densityRatio: 0,
    muA: 0,
    muB: 0,
    muDiff: 0,
    muStd: 0,
    baroSlope: slope,
    baroSpread: spread,
  };
}

function drawPolyline(ctx: CanvasRenderingContext2D, plot: Plot, xs: readonly number[], ys: readonly number[], color: string, width = 1.9, dash: number[] = []) {
  if (xs.length < 2) return;
  const { box } = plot;
  ctx.save();
  ctx.beginPath();
  ctx.rect(box.x, box.y - 2, box.w, box.h + 4);
  ctx.clip();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineJoin = 'round';
  ctx.setLineDash(dash);
  ctx.beginPath();
  for (let i = 0; i < xs.length; i++) {
    const sx = plot.px(xs[i]);
    const sy = plot.py(ys[i]);
    if (i === 0) ctx.moveTo(sx, sy);
    else ctx.lineTo(sx, sy);
  }
  ctx.stroke();
  ctx.restore();
}

/** Deterministic unit-square dot coordinates for representative particles so dots jitter smoothly instead of flickering. */
const DOT_POOL = (() => {
  const r = uniform(13101);
  return Array.from({ length: 320 }, () => ({
    x: r(),
    y: r(),
    px: r() * Math.PI * 2,
    py: r() * Math.PI * 2,
    wx: 1.8 + r() * 2.4,
    wy: 1.8 + r() * 2.4,
  }));
})();

function drawDots(
  ctx: CanvasRenderingContext2D,
  box: Box,
  count: number,
  color: string,
  t: number,
  offset: number,
  radius = 2.6,
) {
  if (count <= 0) return;
  const pad = radius + 3;
  const uw = Math.max(2, box.w - 2 * pad);
  const uh = Math.max(2, box.h - 2 * pad);
  ctx.save();
  ctx.fillStyle = color;
  for (let i = 0; i < count; i++) {
    const d = DOT_POOL[(i + offset) % DOT_POOL.length];
    const jx = Math.sin(t * d.wx + d.px) * 0.018;
    const jy = Math.cos(t * d.wy + d.py) * 0.018;
    const fx = clamp(d.x + jx, 0.02, 0.98);
    const fy = clamp(d.y + jy, 0.02, 0.98);
    ctx.beginPath();
    ctx.arc(box.x + pad + fx * uw, box.y + pad + fy * uh, radius, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawTwoBoxCanvas(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  p: Palette,
  sim: TwoBoxSim,
  params: Params,
  L: (typeof TEXT)[Lang],
  dir: 'ltr' | 'rtl',
  narrow: boolean,
  t: number,
) {
  const pad = 10;
  const topH = narrow ? h * 0.36 : h * 0.44;
  const botY = topH + 6;
  const botH = h - botY;

  // ---- Top panel: Box A + Box B on left, μ/k_BT gauges on right
  const gaugeW = narrow ? Math.min(112, w * 0.33) : Math.min(155, w * 0.28);
  const chamberW = w - gaugeW - pad * 3;
  const gap = narrow ? 16 : 24;
  const mA = sim.boxes.sites[0];
  const mB = sim.boxes.sites[1];
  // Reflect smaller site capacity visually when M_A < M_B
  const widthFracA = mA < mB ? 0.36 : 0.5;
  const boxAW = Math.max(54, (chamberW - gap) * widthFracA);
  const boxBW = Math.max(54, chamberW - gap - boxAW);
  const baseFloorY = topH - 22;
  const boxTopY = pad + 18;
  const maxBoxH = Math.max(46, baseFloorY - boxTopY);
  const liftFrac = (params.deltaU / 3) * 0.38;
  const liftPx = maxBoxH * liftFrac;

  const boxA: Box = { x: pad, y: boxTopY, w: boxAW, h: maxBoxH };
  const boxB: Box = { x: pad + boxAW + gap, y: boxTopY, w: boxBW, h: Math.max(36, maxBoxH - liftPx) };

  ctx.save();
  // Box A
  ctx.fillStyle = withAlpha(p.cold, 0.08);
  ctx.fillRect(boxA.x, boxA.y, boxA.w, boxA.h);
  ctx.strokeStyle = p.ink2;
  ctx.lineWidth = 1.6;
  ctx.strokeRect(boxA.x, boxA.y, boxA.w, boxA.h);

  // Pedestal under Box B representing Δu
  if (liftPx > 1) {
    const pedY = boxB.y + boxB.h;
    ctx.fillStyle = withAlpha(p.energy, 0.24);
    ctx.fillRect(boxB.x, pedY, boxB.w, liftPx);
    ctx.strokeStyle = withAlpha(p.energy, 0.7);
    ctx.lineWidth = 1;
    ctx.strokeRect(boxB.x, pedY, boxB.w, liftPx);
    if (liftPx >= 14) {
      ctx.font = `600 10px ${p.fontUi}`;
      ctx.fillStyle = p.ink;
      ctx.direction = 'ltr';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`+Δu = ${params.deltaU.toFixed(2)} k_BT`, boxB.x + boxB.w / 2, pedY + liftPx / 2);
    }
  }

  // Box B
  ctx.fillStyle = withAlpha(p.hot, 0.08);
  ctx.fillRect(boxB.x, boxB.y, boxB.w, boxB.h);
  ctx.strokeStyle = p.ink2;
  ctx.lineWidth = 1.6;
  ctx.strokeRect(boxB.x, boxB.y, boxB.w, boxB.h);

  // Exchange doorway channel
  const chY = boxB.y + boxB.h * 0.5;
  ctx.strokeStyle = p.paper;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(boxA.x + boxA.w, chY - 9);
  ctx.lineTo(boxA.x + boxA.w, chY + 9);
  ctx.moveTo(boxB.x, chY - 9);
  ctx.lineTo(boxB.x, chY + 9);
  ctx.stroke();

  ctx.strokeStyle = p.ink3;
  ctx.lineWidth = 1.2;
  ctx.setLineDash([3, 3]);
  ctx.beginPath();
  ctx.moveTo(boxA.x + boxA.w, chY - 9);
  ctx.lineTo(boxB.x, chY - 9);
  ctx.moveTo(boxA.x + boxA.w, chY + 9);
  ctx.lineTo(boxB.x, chY + 9);
  ctx.stroke();
  ctx.setLineDash([]);

  // Representative particles
  const maxDots = narrow ? 130 : 200;
  const totalN = sim.counts[0] + sim.counts[1];
  const dotsA = Math.round((sim.counts[0] / totalN) * maxDots);
  const dotsB = Math.round((sim.counts[1] / totalN) * maxDots);
  drawDots(ctx, boxA, dotsA, p.cold, t, 0, narrow ? 2.1 : 2.5);
  drawDots(ctx, boxB, dotsB, p.hot, t, 160, narrow ? 2.1 : 2.5);

  // Net flow arrow based on μ_A - μ_B
  const muA = latticeGasMu(sim.counts[0], mA, sim.boxes.energies[0], T_SIM) / KT;
  const muB = latticeGasMu(sim.counts[1], mB, sim.boxes.energies[1], T_SIM) / KT;
  const dMu = muA - muB;
  if (Math.abs(dMu) > 0.12) {
    const x1 = dMu > 0 ? boxA.x + boxA.w + 2 : boxB.x - 2;
    const x2 = dMu > 0 ? boxB.x - 2 : boxA.x + boxA.w + 2;
    arrow(ctx, x1, chY, x2, chY, { color: p.accent, width: 2.2, head: 7 });
  }

  // Labels above & below boxes
  ctx.font = `600 11px ${p.fontUi}`;
  ctx.direction = dir;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  ctx.fillStyle = p.cold;
  ctx.fillText(L.boxA, boxA.x + boxA.w / 2, boxA.y - 3);
  ctx.fillStyle = p.hot;
  ctx.fillText(L.boxB, boxB.x + boxB.w / 2, boxB.y - 3);

  ctx.font = `10px ${p.fontUi}`;
  ctx.direction = 'ltr';
  ctx.textBaseline = 'top';
  ctx.fillStyle = p.ink2;
  const mLabel = (m: number) => (m === 100_000 ? '10⁵' : m === 10_000 ? '10⁴' : String(m));
  ctx.fillText(`N_A=${sim.counts[0]} · M_A=${mLabel(mA)}`, boxA.x + boxA.w / 2, baseFloorY + 4);
  ctx.fillText(`N_B=${sim.counts[1]} · M_B=${mLabel(mB)}`, boxB.x + boxB.w / 2, baseFloorY + 4);

  // ---- μ / k_B T vertical gauges
  const gx = w - gaugeW - pad;
  const gy = boxTopY;
  const gh = maxBoxH;
  const muMin = Math.min(-10, Math.floor(sim.eqMu - 4));
  const muMax = Math.max(1, Math.ceil(sim.eqMu + 3));
  const mapY = (v: number) => gy + ((muMax - clamp(v, muMin, muMax)) / (muMax - muMin)) * gh;

  ctx.fillStyle = withAlpha(p.paper2, 0.7);
  ctx.fillRect(gx, gy, gaugeW, gh);
  ctx.strokeStyle = p.rule;
  ctx.lineWidth = 1;
  ctx.strokeRect(gx, gy, gaugeW, gh);

  ctx.font = `600 11px ${p.fontUi}`;
  ctx.direction = 'ltr';
  ctx.fillStyle = p.ink;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  ctx.fillText('μ / k_B T', gx + gaugeW / 2, gy - 3);

  // Axis ticks on left of gauge
  ctx.font = `10px ${p.fontUi}`;
  ctx.fillStyle = p.ink2;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  const gaugeTicks = [muMin, Math.round((muMin + muMax) / 2), muMax];
  for (const tv of gaugeTicks) {
    const ty = mapY(tv);
    ctx.strokeStyle = p.rule;
    ctx.beginPath();
    ctx.moveTo(gx, ty);
    ctx.lineTo(gx + gaugeW, ty);
    ctx.stroke();
    ctx.fillText(String(tv), gx - 3, ty);
  }

  // Two bars rising from muMin to muA and muB
  const barW = Math.max(14, (gaugeW - 34) / 2);
  const bxA = gx + 12;
  const bxB = gx + gaugeW - 12 - barW;
  const yA = mapY(muA);
  const yB = mapY(muB);

  ctx.fillStyle = withAlpha(p.cold, 0.78);
  ctx.fillRect(bxA, yA, barW, gy + gh - yA);
  ctx.fillStyle = withAlpha(p.hot, 0.78);
  ctx.fillRect(bxB, yB, barW, gy + gh - yB);

  // Equilibrium dashed reference line
  const yEq = mapY(sim.eqMu);
  ctx.strokeStyle = p.ink;
  ctx.lineWidth = 1.4;
  ctx.setLineDash([4, 3]);
  ctx.beginPath();
  ctx.moveTo(gx, yEq);
  ctx.lineTo(gx + gaugeW, yEq);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.font = `600 10px ${p.fontUi}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillStyle = p.cold;
  ctx.fillText('μ_A', bxA + barW / 2, gy + gh + 4);
  ctx.fillStyle = p.hot;
  ctx.fillText('μ_B', bxB + barW / 2, gy + gh + 4);
  ctx.restore();

  // ---- Bottom dual plots: N_A vs steps/τ and (μ_A − μ_B)/k_BT vs steps/τ
  const xMax = Math.max(12, Math.ceil(sim.ts[sim.ts.length - 1] * 1.05));
  const halfH = botH / 2;
  const boxLeft = narrow
    ? insetBox({ x: 0, y: botY, w, h: halfH }, { l: 50, r: 12, t: 10, b: 36 })
    : insetBox({ x: 0, y: botY, w: w * 0.5, h: botH }, { l: 54, r: 10, t: 14, b: 40 });
  const boxRight = narrow
    ? insetBox({ x: 0, y: botY + halfH, w, h: halfH }, { l: 50, r: 12, t: 10, b: 38 })
    : insetBox({ x: w * 0.5, y: botY, w: w * 0.5, h: botH }, { l: 54, r: 14, t: 14, b: 40 });

  const plotNA = makePlot(
    boxLeft,
    { min: 0, max: xMax, label: L.xAxisTwoBox },
    { min: 0, max: params.nTotal, label: L.yAxisNA },
  );
  drawAxes(ctx, plotNA, p, { dir });
  drawPolyline(ctx, plotNA, [0, xMax], [sim.eqNA, sim.eqNA], p.ink2, 1.3, [5, 4]);
  drawPolyline(ctx, plotNA, sim.ts, sim.nas, p.cold, 2.0);

  // Symmetric y range for Δμ plot that fits initial transient nicely while keeping zero centered
  const maxAbsDmu = Math.max(1.2, Math.min(8, Math.max(...sim.dmus.map((v) => Math.abs(v))) * 1.1));
  const yLim = Math.ceil(maxAbsDmu);
  const plotMu = makePlot(
    boxRight,
    { min: 0, max: xMax, label: L.xAxisTwoBox },
    { min: -yLim, max: yLim, label: L.yAxisMuDiff },
  );
  drawAxes(ctx, plotMu, p, { dir });

  // Shaded ±σ_Δμ equilibrium band
  const bandTop = plotMu.py(sim.exactMuDiffStd);
  const bandBot = plotMu.py(-sim.exactMuDiffStd);
  ctx.save();
  ctx.fillStyle = withAlpha(p.entropy, 0.2);
  ctx.fillRect(boxRight.x, bandTop, boxRight.w, Math.max(2, bandBot - bandTop));
  ctx.restore();

  drawPolyline(ctx, plotMu, [0, xMax], [0, 0], p.ink2, 1.3, [5, 4]);
  drawPolyline(ctx, plotMu, sim.ts, sim.dmus, p.entropy, 2.0);
}

function drawBaroCanvas(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  p: Palette,
  sim: BaroSim,
  L: (typeof TEXT)[Lang],
  dir: 'ltr' | 'rtl',
  narrow: boolean,
  t: number,
) {
  const { mus } = analyzeBaro(sim);
  const pad = 10;

  // Layout: 3 panels side-by-side on desktop; on narrow, column + bars on top row, μ_k plot below
  const colOuter: Box = narrow
    ? { x: pad, y: pad, w: w * 0.34 - pad, h: h * 0.52 - pad }
    : { x: pad, y: pad, w: w * 0.23 - pad, h: h - 2 * pad };
  const barOuter: Box = narrow
    ? { x: w * 0.34, y: 0, w: w * 0.66, h: h * 0.54 }
    : { x: w * 0.23, y: 0, w: w * 0.39, h };
  const muOuter: Box = narrow
    ? { x: 0, y: h * 0.54, w, h: h * 0.46 }
    : { x: w * 0.62, y: 0, w: w * 0.38, h };

  // ---- Panel 1: Vertical 12-layer column
  const colInner: Box = {
    x: colOuter.x + 14,
    y: colOuter.y + 20,
    w: Math.max(36, colOuter.w - 22),
    h: Math.max(80, colOuter.h - 32),
  };
  ctx.save();
  ctx.fillStyle = withAlpha(p.paper2, 0.7);
  ctx.fillRect(colInner.x, colInner.y, colInner.w, colInner.h);
  ctx.strokeStyle = p.ink2;
  ctx.lineWidth = 1.6;
  ctx.strokeRect(colInner.x, colInner.y, colInner.w, colInner.h);

  const layerH = colInner.h / COL_LAYERS;
  const totalN = sim.counts.reduce((a, b) => a + b, 0);
  const maxColDots = narrow ? 130 : 210;

  for (let k = 0; k < COL_LAYERS; k++) {
    const ly = colInner.y + colInner.h - (k + 1) * layerH;
    if (k > 0) {
      ctx.strokeStyle = p.rule;
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(colInner.x, ly + layerH);
      ctx.lineTo(colInner.x + colInner.w, ly + layerH);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    const nDots = Math.min(48, Math.round((sim.counts[k] / totalN) * maxColDots));
    const layerBox: Box = { x: colInner.x, y: ly, w: colInner.w, h: layerH };
    drawDots(ctx, layerBox, nDots, k % 2 === 0 ? p.cold : p.velocity, t, k * 23, narrow ? 1.8 : 2.1);
  }

  // Gravity arrow on left margin of column
  arrow(ctx, colInner.x - 7, colInner.y + 12, colInner.x - 7, colInner.y + colInner.h - 12, {
    color: p.ink2,
    width: 1.5,
    head: 6,
  });
  ctx.font = `600 11px ${p.fontUi}`;
  ctx.fillStyle = p.ink;
  ctx.direction = dir;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  ctx.fillText(L.colTitle, colInner.x + colInner.w / 2, colInner.y - 4);
  ctx.restore();

  // ---- Panel 2: Horizontal bar chart of layer counts vs exponential curve
  const barBox = insetBox(barOuter, { l: 42, r: 12, t: 24, b: 40 });
  const maxBar = Math.max(
    10,
    Math.ceil(Math.max(sim.eqCounts[0] * 1.25, ...sim.counts) / 50) * 50,
  );
  const plotBar = makePlot(
    barBox,
    { min: 0, max: maxBar, label: L.barX },
    { min: -0.5, max: COL_LAYERS - 0.5, label: L.barY, ticks: [0, 3, 6, 9, 11], format: (v) => String(Math.round(v)) },
  );
  drawAxes(ctx, plotBar, p, { dir });

  ctx.save();
  const bh = (barBox.h / COL_LAYERS) * 0.68;
  for (let k = 0; k < COL_LAYERS; k++) {
    const cy = plotBar.py(k);
    const bw = Math.max(0, plotBar.px(sim.counts[k]) - barBox.x);
    ctx.fillStyle = withAlpha(p.cold, 0.72);
    ctx.fillRect(barBox.x, cy - bh / 2, bw, bh);
  }
  ctx.restore();

  // Exponential curve n(z) ∝ e^(-mgz/k_BT)
  const expKs = Array.from({ length: COL_LAYERS }, (_, k) => k);
  drawPolyline(ctx, plotBar, sim.eqCounts, expKs, p.hot, 2.1, [6, 4]);

  // Small legend above bar plot
  ctx.save();
  ctx.font = `600 10px ${p.fontUi}`;
  ctx.direction = 'ltr';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'bottom';
  ctx.fillStyle = p.hot;
  ctx.fillText(`--- ${L.expCurve}`, barBox.x + barBox.w, barBox.y - 5);
  ctx.restore();

  // ---- Panel 3: Layer μ_k / k_B T collapsing onto one vertical line
  const muBox = insetBox(muOuter, { l: 42, r: 14, t: 24, b: 40 });
  const muMin = Math.floor(sim.eqMu - 3);
  const muMax = Math.ceil(sim.eqMu + 3);
  const plotMu = makePlot(
    muBox,
    { min: muMin, max: muMax, label: L.muColX },
    { min: -0.5, max: COL_LAYERS - 0.5, label: L.barY, ticks: [0, 3, 6, 9, 11], format: (v) => String(Math.round(v)) },
  );
  drawAxes(ctx, plotMu, p, { dir });

  // Vertical equilibrium chemical potential line
  drawPolyline(ctx, plotMu, [sim.eqMu, sim.eqMu], [-0.5, COL_LAYERS - 0.5], p.ink2, 1.5, [5, 4]);

  // Layer μ_k dots (empty layers have μ = -∞, drawn as hollow markers pinned at the left edge)
  ctx.save();
  for (let k = 0; k < COL_LAYERS; k++) {
    const mv = mus[k];
    const sy = plotMu.py(k);
    if (mv === null) {
      const sx = plotMu.px(muMin) + 3.5;
      ctx.strokeStyle = withAlpha(p.entropy, 0.5);
      ctx.fillStyle = p.paper;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(sx, sy, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      continue;
    }
    const populated = sim.counts[k] >= 10;
    const sx = plotMu.px(clamp(mv, muMin, muMax));
    ctx.fillStyle = populated ? p.entropy : withAlpha(p.entropy, 0.35);
    ctx.beginPath();
    ctx.arc(sx, sy, populated ? 4.5 : 3, 0, Math.PI * 2);
    ctx.fill();
    if (populated) {
      ctx.strokeStyle = p.paper;
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
  }
  ctx.restore();
}

export default function ChemicalExchange(props: ChemicalExchangeProps) {
  const figId = props.id ?? 'fig-13-1a';
  const lang: Lang = props.lang ?? 'en';
  const L = TEXT[lang];
  const dir = lang === 'he' ? 'rtl' : 'ltr';
  const narrow = useNarrow();

  const [params, setParams] = useState<Params>(() => fromProps(props));
  const P = useRef<Params>(params);
  const [running, setRunning] = useState<boolean>(() => !(props.settled ?? false));
  const runRef = useRef<boolean>(running);
  const simRef = useRef<SimState>(buildSim(params, 1301, props.settled ?? false));
  const [readout, setReadout] = useState<ReadoutData>(() => computeReadout(simRef.current));
  const [live, setLive] = useState<string>('');
  const lastReadout = useRef<number>(0);
  const invalidateRef = useRef<() => void>(() => {});

  const describeCurrent = (par: Params, r: ReadoutData) =>
    par.mode === 'two-box'
      ? L.describeTwoBox(r.na, r.nb, par.deltaU, r.muDiff)
      : L.describeBaro(par.layerDu, r.baroSlope, r.baroSpread);

  const resetWith = (next: Params, settled = false) => {
    P.current = next;
    setParams(next);
    const nextSeed = simRef.current.seed + 1;
    simRef.current = buildSim(next, nextSeed, settled);
    const shouldRun = !settled;
    runRef.current = shouldRun;
    setRunning(shouldRun);
    const r = computeReadout(simRef.current);
    setReadout(r);
    setLive(describeCurrent(next, r));
    invalidateRef.current();
  };

  const jumpToEquilibrium = () => {
    const s = simRef.current;
    if (s.kind === 'two-box') settleTwoBox(s);
    else settleBaro(s);
    runRef.current = false;
    setRunning(false);
    const r = computeReadout(s);
    setReadout(r);
    setLive(describeCurrent(P.current, r));
    invalidateRef.current();
  };

  const toggleRun = () => {
    const next = !runRef.current;
    runRef.current = next;
    setRunning(next);
    simRef.current.lastT = null;
    if (!next) {
      const r = computeReadout(simRef.current);
      setReadout(r);
      setLive(describeCurrent(P.current, r));
    }
    invalidateRef.current();
  };

  useEffect(
    () =>
      subscribeSteps(figId, (st) => {
        const cur = P.current;
        const mode: ChemicalExchangeMode =
          st.mode === 'two-box' || st.mode === 'barometric' ? st.mode : cur.mode;
        const presetChanged =
          st.preset === 'puzzle' || st.preset === 'against-density' || st.preset === 'against-energy';
        const preset: TwoBoxPreset = presetChanged ? (st.preset as TwoBoxPreset) : cur.preset;
        const hasDeltaU = typeof st.deltaU === 'number' && Number.isFinite(st.deltaU);
        const deltaU = hasDeltaU
          ? clamp(st.deltaU as number, 0, 3)
          : presetChanged
            ? PRESETS[preset].defaultDeltaU
            : cur.deltaU;
        const nTotal =
          typeof st.nTotal === 'number' && Number.isFinite(st.nTotal)
            ? snapN(st.nTotal)
            : cur.nTotal;
        const layerDu =
          typeof st.layerDu === 'number' && Number.isFinite(st.layerDu)
            ? clamp(st.layerDu, 0.1, 0.8)
            : cur.layerDu;
        const settled = typeof st.settled === 'boolean' ? st.settled : false;
        resetWith({ mode, preset, deltaU, nTotal, layerDu }, settled);
      }),
    [figId],
  );

  const draw = ({ ctx, view, palette, t }: FrameInfo) => {
    const s = simRef.current;
    const par = P.current;
    if (runRef.current && s.lastT !== null && t > s.lastT) {
      const dt = t - s.lastT;
      if (s.kind === 'two-box') advanceTwoBox(s, dt);
      else advanceBaro(s, dt);
    }
    s.lastT = t;

    if (s.kind === 'two-box') {
      drawTwoBoxCanvas(ctx, view.w, view.h, palette, s, par, L, dir, narrow, t);
    } else {
      drawBaroCanvas(ctx, view.w, view.h, palette, s, L, dir, narrow, t);
    }

    if (runRef.current && t - lastReadout.current > 0.18) {
      lastReadout.current = t;
      setReadout(computeReadout(s));
    }
  };

  const aspect = params.mode === 'two-box' ? (narrow ? 0.68 : 1.48) : narrow ? 0.72 : 1.85;
  const { canvasRef, invalidate } = useFigureCanvas(draw, { worldWidth: aspect, worldHeight: 1, animate: running });
  invalidateRef.current = invalidate;

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === ' ') toggleRun();
    else if (e.key === 'Enter') resetWith(P.current, false);
    else if (e.key === 'e' || e.key === 'E') jumpToEquilibrium();
    else return;
    e.preventDefault();
  };

  const fmtSigned = (v: number, digits = 3) => (v >= 0 ? `+${v.toFixed(digits)}` : v.toFixed(digits));

  return (
    <SimShell
      fig={figId}
      lang={lang}
      label={`${L.label} ${describeCurrent(params, readout)} ${L.keys}`}
      canvasRef={canvasRef}
      aspect={aspect}
      live={live}
      onReset={() => resetWith(fromProps(props), props.settled ?? false)}
      onKeyDown={onKeyDown}
      readout={
        params.mode === 'two-box' ? (
          <span class="gas-readout">
            <span>
              {L.rNA}:{' '}
              <b class="q" dir="ltr" data-readout="na-count">
                {readout.na}
              </b>
            </span>
            <span>
              {L.rNB}:{' '}
              <b class="q" dir="ltr" data-readout="nb-count">
                {readout.nb}
              </b>
            </span>
            <span>
              {L.rRatio}:{' '}
              <b class="q" dir="ltr" data-readout="density-ratio">
                {Number.isFinite(readout.densityRatio) ? readout.densityRatio.toFixed(2) : '∞'}
              </b>
            </span>
            <span>
              {L.rMuA}:{' '}
              <b class="q" dir="ltr" data-readout="mu-a">
                {readout.muA.toFixed(2)}
              </b>
            </span>
            <span>
              {L.rMuB}:{' '}
              <b class="q" dir="ltr" data-readout="mu-b">
                {readout.muB.toFixed(2)}
              </b>
            </span>
            <span>
              {L.rMuDiff}:{' '}
              <b class="q" dir="ltr" data-readout="mu-diff">
                {fmtSigned(readout.muDiff, 3)}
              </b>
            </span>
            <span>
              {L.rMuStd}:{' '}
              <b class="q" dir="ltr" data-readout="mu-std">
                {readout.muStd.toFixed(3)}
              </b>
            </span>
          </span>
        ) : (
          <span class="gas-readout">
            <span>
              {L.rSlope}:{' '}
              <b class="q" dir="ltr" data-readout="barometric-slope">
                {readout.baroSlope === null ? '—' : readout.baroSlope.toFixed(3)}
              </b>
            </span>
            <span>
              {L.rSpread}:{' '}
              <b class="q" dir="ltr" data-readout="barometric-spread">
                {readout.baroSpread === null ? '—' : readout.baroSpread.toFixed(2)}
              </b>
            </span>
          </span>
        )
      }
      controls={
        <>
          <div class="group" role="group" aria-label={L.modeGroup}>
            <Toggle
              label={L.modeTwoBox}
              on={params.mode === 'two-box'}
              onChange={() => resetWith({ ...params, mode: 'two-box' }, false)}
            />
            <Toggle
              label={L.modeBarometric}
              on={params.mode === 'barometric'}
              onChange={() => resetWith({ ...params, mode: 'barometric' }, false)}
            />
          </div>

          {params.mode === 'two-box' ? (
            <>
              <div class="group" role="group" aria-label={L.presetGroup}>
                <Toggle
                  label={L.presetPuzzle}
                  on={params.preset === 'puzzle'}
                  onChange={() =>
                    resetWith({ ...params, preset: 'puzzle', deltaU: PRESETS.puzzle.defaultDeltaU }, false)
                  }
                />
                <Toggle
                  label={L.presetAgainstDensity}
                  on={params.preset === 'against-density'}
                  onChange={() =>
                    resetWith(
                      { ...params, preset: 'against-density', deltaU: PRESETS['against-density'].defaultDeltaU },
                      false,
                    )
                  }
                />
                <Toggle
                  label={L.presetAgainstEnergy}
                  on={params.preset === 'against-energy'}
                  onChange={() =>
                    resetWith(
                      { ...params, preset: 'against-energy', deltaU: PRESETS['against-energy'].defaultDeltaU },
                      false,
                    )
                  }
                />
              </div>

              <Slider
                label={L.deltaU}
                min={0}
                max={3}
                step={0.25}
                value={params.deltaU}
                format={(v) => v.toFixed(2)}
                onChange={(v) => resetWith({ ...params, deltaU: Math.round(v * 100) / 100 }, false)}
              />
            </>
          ) : (
            <Slider
              label={L.layerDu}
              min={0.1}
              max={0.8}
              step={0.05}
              value={params.layerDu}
              format={(v) => v.toFixed(2)}
              onChange={(v) => resetWith({ ...params, layerDu: Math.round(v * 100) / 100 }, false)}
            />
          )}

          <div class="group" role="group" aria-label={L.nGroup}>
            <span class="slider-label">{L.nGroup}</span>
            {N_OPTIONS.map((n) => (
              <Toggle
                key={n}
                label={<bdi dir="ltr">{n}</bdi>}
                on={params.nTotal === n}
                onChange={() => resetWith({ ...params, nTotal: n }, false)}
              />
            ))}
          </div>

          <div class="group">
            <button type="button" class="toggle" onClick={toggleRun} aria-pressed={running}>
              {running ? L.pause : L.play}
            </button>
            <button type="button" class="toggle" onClick={() => resetWith(params, false)}>
              {L.reset}
            </button>
            <button type="button" class="toggle" onClick={jumpToEquilibrium}>
              {L.jumpEq}
            </button>
          </div>
        </>
      }
    />
  );
}
