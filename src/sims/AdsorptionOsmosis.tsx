/**
 * Surface adsorption (Langmuir isotherm) and osmosis (module 13, lesson 13.1, figure 13.1b).
 *
 * Two modes powered by `src/physics/chemical.ts`:
 * - `adsorption`: M_s = 200 binding sites at energy ε in contact with a reservoir of M_r = 20 000
 *   sites at energy 0. Plots the exact Fermi-Dirac-like occupation curve ⟨n⟩ vs (μ − ε)/(k_B T)
 *   with 8 deterministic Monte Carlo points and a live marker, alongside the Langmuir isotherm
 *   θ = P / (P + P_0) vs P / P_0 = exp((μ − ε)/(k_B T)).
 * - `osmosis`: Semipermeable membrane separating pure water and a sucrose solution at T = 298 K.
 *   Draws the two-chamber U-tube with solvent flow (reversing under external piston pressure
 *   P_ext > Π) and the osmotic pressure Π(c) comparing ideal lattice solution and van 't Hoff.
 */

import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Lang } from '~/i18n';
import { subscribeSteps } from '~/ui/steps';
import {
  K_B,
  N_A,
  STANDARD_GRAVITY,
  WATER_MOLECULAR_VOLUME,
  exactCountDistribution,
  langmuirCoverage,
  latticeGasMu,
  latticeOsmoticPressure,
  occupationEquilibrium,
  osmoticPressure,
  particleExchangeSim,
  siteOccupation,
  twoBoxes,
} from '../physics/chemical';
import { uniform } from '../physics/kinetics';
import { useFigureCanvas, type FrameInfo, type Palette } from './core/canvas';
import { sci } from './core/format';
import { arrow, withAlpha } from './core/ink';
import { drawAxes, drawCurve, drawMarker, insetBox, makePlot, type Box } from './core/plot';
import SimShell, { Slider, Toggle } from './core/SimShell';
import { useNarrow } from './core/useNarrow';

export type AdsorptionOsmosisMode = 'adsorption' | 'osmosis';

export interface AdsorptionOsmosisProps {
  id?: string;
  lang?: Lang;
  mode?: AdsorptionOsmosisMode;
  /** Surface binding energy ε / (k_B T) in [-5, -0.5], default -3 */
  bindingEps?: number;
  /** Total particles N in [20, 4000], default 1000 */
  reservoirN?: number;
  /** Sucrose molar concentration c in [0.05, 1.5] mol/L, default 0.1 */
  molarity?: number;
  /** Apply external pressure P_ext > Π to drive reverse osmosis */
  reverseOsmosis?: boolean;
}

const T_SIM = 300;
const KT = K_B * T_SIM;
const M_SURFACE = 200;
const M_RESERVOIR = 20_000;
const MC_REF_NS = [40, 100, 220, 450, 800, 1400, 2400, 3800] as const;

const T_OSM = 298;
const RHO_WATER = 997; // kg/m^3

const lri = (s: string) => '\u2066' + s + '\u2069';

interface Params {
  mode: AdsorptionOsmosisMode;
  bindingEps: number;
  reservoirN: number;
  molarity: number;
  reverseOsmosis: boolean;
}

interface McPoint {
  nTotal: number;
  xMuMinusEps: number;
  thetaMc: number;
  pRatio: number;
}

const TEXT = {
  en: {
    label: 'Live figure: surface adsorption with Langmuir isotherm, and osmotic pressure across a semipermeable membrane.',
    keys: 'Keys: left and right arrows adjust the active slider.',
    modeGroup: 'Phenomenon',
    modeAdsorption: 'Adsorption',
    modeOsmosis: 'Osmosis',
    epsLabel: 'Binding energy ε / k_B T',
    nLabel: 'Total particles N',
    cLabel: 'Sucrose concentration c (mol/L)',
    reverseLabel: 'Reverse osmosis (P_ext > Π)',
    xAxisFermi: '(μ − ε) / k_B T',
    yAxisOcc: 'coverage θ = ⟨n⟩',
    xAxisLangmuir: 'P / P₀',
    yAxisLangmuir: 'coverage θ',
    mcLegend: 'MC (8 runs)',
    exactLegend: 'exact ⟨n⟩',
    halfLabel: 'μ = ε, θ = 0.5',
    pureWater: 'Pure water',
    solution: 'Sucrose solution',
    membrane: 'Membrane',
    pExtLabel: 'P_ext > Π',
    xAxisOsm: 'concentration c (mol/L)',
    yAxisOsm: 'osmotic pressure Π (MPa)',
    latLegend: 'ideal lattice',
    vhLegend: "van 't Hoff",
    rMuRes: 'μ_res / k_B T',
    rExactTheta: 'exact θ',
    rGrandTheta: 'grand-canonical θ',
    rPRatio: 'P / P₀',
    rPiVh: "van 't Hoff Π",
    rPiLat: 'lattice Π',
    rHeight: 'column height h',
    rRelDiff: 'difference',
    rMuW: 'Δμ_w (sol − pure)',
    rFlow: 'water flow',
    flowForward: 'Pure → Solution (osmotic drive)',
    flowReverse: 'Solution → Pure (reverse osmosis)',
    describeAds: (eps: number, n: number, mu: number, theta: number) =>
      `Adsorption with ε = ${eps.toFixed(2)} k_B T and N = ${n}: μ = ${mu.toFixed(2)} k_B T, surface coverage θ = ${theta.toFixed(3)}.`,
    describeOsm: (c: number, piMpa: number, h: number, rev: boolean) =>
      `Osmosis at c = ${c.toFixed(2)} mol/L and 298 K: Π = ${piMpa.toFixed(3)} MPa, column height ${h.toFixed(1)} m, ${rev ? 'reverse osmosis active' : 'forward osmosis'}.`,
  },
  he: {
    label: `איור חי: ספיחה למשטח ואיזותרמת לנגמיור, ולחץ אוסמוטי על פני קרום חדיר-למחצה.`,
    keys: 'במקלדת: חיצי ימין ושמאל משנים את המחוון הפעיל.',
    modeGroup: 'תופעה',
    modeAdsorption: 'ספיחה',
    modeOsmosis: 'אוסמוזה',
    epsLabel: `אנרגיית קשירה ${lri('ε / k_B T')}`,
    nLabel: `מספר חלקיקים ${lri('N')}`,
    cLabel: `ריכוז סוכרוז ${lri('c (mol/L)')}`,
    reverseLabel: `אוסמוזה הפוכה (${lri('P_ext > Π')})`,
    xAxisFermi: lri('(μ − ε) / k_B T'),
    yAxisOcc: `כיסוי ${lri('θ = ⟨n⟩')}`,
    xAxisLangmuir: lri('P / P₀'),
    yAxisLangmuir: `כיסוי ${lri('θ')}`,
    mcLegend: `מונטה קרלו (${lri('8')} הרצות)`,
    exactLegend: `${lri('⟨n⟩')} מדויק`,
    halfLabel: lri('μ = ε, θ = 0.5'),
    pureWater: 'מים טהורים',
    solution: 'תמיסת סוכרוז',
    membrane: 'קרום',
    pExtLabel: lri('P_ext > Π'),
    xAxisOsm: `ריכוז ${lri('c (mol/L)')}`,
    yAxisOsm: `לחץ אוסמוטי ${lri('Π (MPa)')}`,
    latLegend: 'סריג אידיאלי',
    vhLegend: 'ואנט הוף',
    rMuRes: lri('μ_res / k_B T'),
    rExactTheta: `${lri('θ')} מדויק`,
    rGrandTheta: `${lri('θ')} גרנד-קנוני`,
    rPRatio: lri('P / P₀'),
    rPiVh: `${lri('Π')} ואנט הוף`,
    rPiLat: `${lri('Π')} סריג`,
    rHeight: `גובה עמוד ${lri('h')}`,
    rRelDiff: 'הפרש יחסי',
    rMuW: `${lri('Δμ_w')} (תמיסה − טהור)`,
    rFlow: 'זרימת מים',
    flowForward: 'מן המים הטהורים אל התמיסה (אוסמוזה)',
    flowReverse: 'מן התמיסה אל המים הטהורים (אוסמוזה הפוכה)',
    describeAds: (eps: number, n: number, mu: number, theta: number) =>
      `ספיחה עם ${lri(`ε = ${eps.toFixed(2)} k_B T`)} ו-${lri(`N = ${n}`)}: ${lri(`μ = ${mu.toFixed(2)} k_B T`)}, כיסוי משטח ${lri(`θ = ${theta.toFixed(3)}`)}.`,
    describeOsm: (c: number, piMpa: number, h: number, rev: boolean) =>
      `אוסמוזה בריכוז ${lri(`c = ${c.toFixed(2)} mol/L`)} וב-${lri('298 K')}: ${lri(`Π = ${piMpa.toFixed(3)} MPa`)}, גובה עמוד ${lri(`${h.toFixed(1)} m`)}, ${rev ? 'אוסמוזה הפוכה פעילה' : 'אוסמוזה ישירה'}.`,
  },
} satisfies Record<Lang, unknown>;

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function fromProps(p: AdsorptionOsmosisProps): Params {
  return {
    mode: p.mode ?? 'adsorption',
    bindingEps: clamp(p.bindingEps ?? -3, -5, -0.5),
    reservoirN: Math.round(clamp(p.reservoirN ?? 1000, 20, 4000) / 20) * 20,
    molarity: clamp(p.molarity ?? 0.1, 0.05, 1.5),
    reverseOsmosis: p.reverseOsmosis ?? false,
  };
}

/** Deterministic Monte Carlo sample at 8 reference particle counts for a given binding energy ε / k_B T. */
function computeMcReferencePoints(bindingEps: number): McPoint[] {
  const boxes = twoBoxes(M_SURFACE, M_RESERVOIR, bindingEps * KT, 0);
  const stepsPerPoint = 14_000;
  const recEvery = 140;
  return MC_REF_NS.map((nTotal, idx) => {
    const eq = occupationEquilibrium(boxes, nTotal, T_SIM);
    const nSurf0 = clamp(Math.round(eq.counts[0]), 0, Math.min(M_SURFACE, nTotal));
    const init = [nSurf0, nTotal - nSurf0];
    const seed = 13200 + Math.round((bindingEps + 6) * 100) * 17 + idx * 31;
    const trace = particleExchangeSim(boxes, init, T_SIM, stepsPerPoint, uniform(seed), recEvery);
    const tail = trace.tail(0.75);
    let meanSurf = 0;
    let meanRes = 0;
    for (const row of tail) {
      meanSurf += row[0];
      meanRes += row[1];
    }
    meanSurf /= tail.length;
    meanRes /= tail.length;
    const muRes = latticeGasMu(meanRes, M_RESERVOIR, 0, T_SIM) / KT;
    const x = muRes - bindingEps;
    return {
      nTotal,
      xMuMinusEps: x,
      thetaMc: meanSurf / M_SURFACE,
      pRatio: Math.exp(x),
    };
  });
}

function computeAdsorptionMetrics(bindingEps: number, reservoirN: number) {
  const boxes = twoBoxes(M_SURFACE, M_RESERVOIR, bindingEps * KT, 0);
  const eq = occupationEquilibrium(boxes, reservoirN, T_SIM);
  const exact = exactCountDistribution(boxes, reservoirN, T_SIM);
  const muRes = eq.mu / KT;
  const grandTheta = siteOccupation(eq.mu, T_SIM, bindingEps * KT);
  const exactTheta = exact.mean / M_SURFACE;
  const xVal = muRes - bindingEps;
  const pRatio = Math.exp(xVal);
  return { muRes, grandTheta, exactTheta, xVal, pRatio };
}

function computeOsmosisMetrics(molarity: number) {
  const soluteDensity = molarity * 1e3 * N_A;
  const soluteFraction = soluteDensity * WATER_MOLECULAR_VOLUME;
  const piVhPa = osmoticPressure(soluteDensity, T_OSM);
  const piLatPa = latticeOsmoticPressure(soluteFraction, WATER_MOLECULAR_VOLUME, T_OSM);
  const piVhMpa = piVhPa / 1e6;
  const piLatMpa = piLatPa / 1e6;
  const colHeight = piLatPa / (RHO_WATER * STANDARD_GRAVITY);
  const relDiffPct = piVhPa > 0 ? ((piLatPa - piVhPa) / piVhPa) * 100 : 0;
  // Molar solvent chemical-potential offset Δμ_w = μ_w(sol) − μ_w(pure) [J/mol]:
  // at equal pressure (osmotic drive) Δμ_w = −v N_A Π < 0; under reverse osmosis (P_ext = 1.5 Π) Δμ_w = +0.5 v N_A Π > 0.
  const deltaMuForwardJPerMol = -WATER_MOLECULAR_VOLUME * N_A * piLatPa;
  const deltaMuReverseJPerMol = 0.5 * WATER_MOLECULAR_VOLUME * N_A * piLatPa;
  return { soluteFraction, piVhMpa, piLatMpa, colHeight, relDiffPct, deltaMuForwardJPerMol, deltaMuReverseJPerMol };
}

/** Deterministic coordinates for solvent & solute molecules inside the osmosis chambers. */
const WATER_POOL = (() => {
  const r = uniform(13299);
  return Array.from({ length: 90 }, () => ({
    x: r(),
    y: r(),
    vx: (r() - 0.5) * 0.22,
    vy: (r() - 0.5) * 0.22,
    ph: r() * Math.PI * 2,
  }));
})();

const SUCROSE_POOL = (() => {
  const r = uniform(13377);
  return Array.from({ length: 42 }, () => ({
    x: r(),
    y: r(),
    ph: r() * Math.PI * 2,
    w: 1.0 + r() * 1.4,
  }));
})();

function drawAdsorptionCanvas(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  p: Palette,
  metrics: ReturnType<typeof computeAdsorptionMetrics>,
  mcPoints: readonly McPoint[],
  L: (typeof TEXT)[Lang],
  dir: 'ltr' | 'rtl',
  narrow: boolean,
) {
  const leftOuter: Box = narrow ? { x: 0, y: 0, w, h: h * 0.5 } : { x: 0, y: 0, w: w * 0.5, h };
  const rightOuter: Box = narrow ? { x: 0, y: h * 0.5, w, h: h * 0.5 } : { x: w * 0.5, y: 0, w: w * 0.5, h };

  // ---- Left plot: Fermi-Dirac-like ⟨n⟩ vs (μ − ε)/(k_B T)
  const box1 = insetBox(leftOuter, { l: 54, r: 14, t: 24, b: 42 });
  const xMin = Math.min(-5, Math.floor(metrics.xVal - 0.8));
  const xMax = Math.max(5, Math.ceil(metrics.xVal + 0.8));
  const plot1 = makePlot(
    box1,
    { min: xMin, max: xMax, label: L.xAxisFermi },
    { min: 0, max: 1, label: L.yAxisOcc, ticks: [0, 0.25, 0.5, 0.75, 1] },
  );
  drawAxes(ctx, plot1, p, { dir });

  // Dotted vertical line at μ = ε (x = 0) and horizontal line at θ = 0.5
  ctx.save();
  ctx.strokeStyle = p.ink3;
  ctx.lineWidth = 1.2;
  ctx.setLineDash([3, 4]);
  const x0 = plot1.px(0);
  const yHalf = plot1.py(0.5);
  ctx.beginPath();
  ctx.moveTo(x0, box1.y);
  ctx.lineTo(x0, box1.y + box1.h);
  ctx.moveTo(box1.x, yHalf);
  ctx.lineTo(box1.x + box1.w, yHalf);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.font = `10px ${p.fontUi}`;
  ctx.fillStyle = p.ink2;
  ctx.direction = 'ltr';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'bottom';
  ctx.fillText(L.halfLabel, x0 + 5, yHalf - 4);
  ctx.restore();

  // Exact Fermi-Dirac-like curve using siteOccupation
  drawCurve(ctx, plot1, (x) => siteOccupation(x * KT, T_SIM, 0), { color: p.cold, width: 2.3 });

  // 8 deterministic Monte Carlo simulated dots
  ctx.save();
  for (const pt of mcPoints) {
    if (pt.xMuMinusEps < xMin || pt.xMuMinusEps > xMax) continue;
    const sx = plot1.px(pt.xMuMinusEps);
    const sy = plot1.py(pt.thetaMc);
    ctx.fillStyle = p.paper;
    ctx.strokeStyle = p.hot;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(sx, sy, 3.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();

  // Highlighted live marker for current N
  drawMarker(ctx, plot1, metrics.xVal, metrics.grandTheta, p.accent, { guides: true, radius: 6 });
  ctx.save();
  ctx.strokeStyle = p.paper;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(plot1.px(metrics.xVal), plot1.py(metrics.grandTheta), 6, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // Legend above left plot
  ctx.save();
  ctx.font = `600 10.5px ${p.fontUi}`;
  ctx.direction = dir;
  ctx.textBaseline = 'bottom';
  ctx.textAlign = 'left';
  ctx.fillStyle = p.cold;
  ctx.fillText(`— ${L.exactLegend}`, box1.x + 2, box1.y - 6);
  ctx.textAlign = 'right';
  ctx.fillStyle = p.hot;
  ctx.fillText(`○ ${L.mcLegend}`, box1.x + box1.w, box1.y - 6);
  ctx.restore();

  // ---- Right plot: Langmuir isotherm θ = P / (P + P_0) vs P / P_0
  const box2 = insetBox(rightOuter, { l: 52, r: 16, t: 24, b: 42 });
  const pMax = Math.max(8, Math.min(40, Math.ceil(metrics.pRatio * 1.35)));
  const plot2 = makePlot(
    box2,
    { min: 0, max: pMax, label: L.xAxisLangmuir },
    { min: 0, max: 1, label: L.yAxisLangmuir, ticks: [0, 0.25, 0.5, 0.75, 1] },
  );
  drawAxes(ctx, plot2, p, { dir });

  // Reference dotted guide at P/P_0 = 1, θ = 0.5
  if (pMax >= 1) {
    ctx.save();
    ctx.strokeStyle = p.ink3;
    ctx.lineWidth = 1.2;
    ctx.setLineDash([3, 4]);
    const sx1 = plot2.px(1);
    const sy1 = plot2.py(0.5);
    ctx.beginPath();
    ctx.moveTo(sx1, box2.y + box2.h);
    ctx.lineTo(sx1, sy1);
    ctx.lineTo(box2.x, sy1);
    ctx.stroke();
    ctx.restore();
  }

  drawCurve(ctx, plot2, (pr) => langmuirCoverage(Math.max(0, pr), 1), { color: p.work, width: 2.3 });

  // MC dots projected onto Langmuir axis
  ctx.save();
  for (const pt of mcPoints) {
    if (pt.pRatio > pMax) continue;
    const sx = plot2.px(pt.pRatio);
    const sy = plot2.py(pt.thetaMc);
    ctx.fillStyle = p.paper;
    ctx.strokeStyle = p.hot;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(sx, sy, 3.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();

  const pDraw = Math.min(pMax, metrics.pRatio);
  const thDraw = langmuirCoverage(pDraw, 1);
  drawMarker(ctx, plot2, pDraw, thDraw, p.accent, { guides: true, radius: 6 });
  ctx.save();
  ctx.strokeStyle = p.paper;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(plot2.px(pDraw), plot2.py(thDraw), 6, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // Formula tag above right plot
  ctx.save();
  ctx.font = `600 10.5px ${p.fontUi}`;
  ctx.direction = 'ltr';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  ctx.fillStyle = p.work;
  ctx.fillText('θ = P / (P + P₀)', box2.x + box2.w / 2, box2.y - 6);
  ctx.restore();
}

function drawOsmosisCanvas(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  p: Palette,
  params: Params,
  metrics: ReturnType<typeof computeOsmosisMetrics>,
  L: (typeof TEXT)[Lang],
  dir: 'ltr' | 'rtl',
  narrow: boolean,
  t: number,
) {
  const leftOuter: Box = narrow ? { x: 0, y: 0, w, h: h * 0.48 } : { x: 0, y: 0, w: w * 0.48, h };
  const rightOuter: Box = narrow ? { x: 0, y: h * 0.48, w, h: h * 0.52 } : { x: w * 0.48, y: 0, w: w * 0.52, h };

  // ---- Left diagram: U-tube / two-chamber semipermeable membrane
  const pad = 14;
  const chamberTop = leftOuter.y + 28;
  const chamberBot = leftOuter.y + leftOuter.h - 26;
  const chamberH = Math.max(90, chamberBot - chamberTop);
  const totalW = Math.max(120, leftOuter.w - 2 * pad);
  const midX = leftOuter.x + leftOuter.w / 2;
  const halfW = totalW * 0.46;
  const lx = midX - halfW;
  const rx = midX;

  // Fluid heights: left is pure water baseline; right rises proportionally to c in forward osmosis,
  // or is compressed by piston when reverse osmosis is active.
  const baseLevelFrac = 0.46;
  const riseFrac = params.reverseOsmosis ? 0.08 : 0.08 + (params.molarity / 1.5) * 0.36;
  const leftFluidH = chamberH * (params.reverseOsmosis ? baseLevelFrac + 0.14 : baseLevelFrac);
  const rightFluidH = chamberH * (baseLevelFrac + riseFrac);
  const leftSurfaceY = chamberBot - leftFluidH;
  const rightSurfaceY = chamberBot - rightFluidH;

  ctx.save();
  // Pure water fluid (left)
  ctx.fillStyle = withAlpha(p.cold, 0.18);
  ctx.fillRect(lx, leftSurfaceY, halfW, leftFluidH);

  // Sucrose solution fluid (right)
  ctx.fillStyle = withAlpha(p.energy, 0.22);
  ctx.fillRect(rx, rightSurfaceY, halfW, rightFluidH);

  // Water molecules (both sides)
  ctx.fillStyle = p.cold;
  const nWaterLeft = 28;
  const nWaterRight = 26;
  for (let i = 0; i < nWaterLeft; i++) {
    const m = WATER_POOL[i];
    const mx = lx + 6 + (((m.x + t * m.vx) % 1 + 1) % 1) * (halfW - 12);
    const my = leftSurfaceY + 6 + (((m.y + t * m.vy) % 1 + 1) % 1) * (leftFluidH - 12);
    ctx.beginPath();
    ctx.arc(mx, my, 2.3, 0, Math.PI * 2);
    ctx.fill();
  }
  for (let i = 0; i < nWaterRight; i++) {
    const m = WATER_POOL[40 + i];
    const mx = rx + 6 + (((m.x + t * m.vx) % 1 + 1) % 1) * (halfW - 12);
    const my = rightSurfaceY + 6 + (((m.y + t * m.vy) % 1 + 1) % 1) * (rightFluidH - 12);
    ctx.beginPath();
    ctx.arc(mx, my, 2.3, 0, Math.PI * 2);
    ctx.fill();
  }

  // Larger sucrose molecules in right chamber only (blocked by membrane!)
  const nSucrose = Math.max(4, Math.round((params.molarity / 1.5) * 34));
  for (let i = 0; i < nSucrose; i++) {
    const s = SUCROSE_POOL[i];
    const sx = rx + 9 + clamp(s.x + Math.sin(t * s.w + s.ph) * 0.03, 0.04, 0.96) * (halfW - 18);
    const sy = rightSurfaceY + 9 + clamp(s.y + Math.cos(t * s.w + s.ph) * 0.03, 0.04, 0.96) * (rightFluidH - 18);
    ctx.fillStyle = withAlpha(p.hot, 0.85);
    ctx.beginPath();
    ctx.arc(sx, sy, 4.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = p.paper;
    ctx.lineWidth = 0.9;
    ctx.stroke();
  }

  // Container U-shape outer walls
  ctx.strokeStyle = p.ink;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(lx, chamberTop);
  ctx.lineTo(lx, chamberBot);
  ctx.lineTo(rx + halfW, chamberBot);
  ctx.lineTo(rx + halfW, chamberTop);
  ctx.stroke();

  // Semipermeable membrane (dashed vertical divider with pores)
  ctx.strokeStyle = p.ink2;
  ctx.lineWidth = 2.4;
  ctx.setLineDash([5, 5]);
  ctx.beginPath();
  ctx.moveTo(midX, chamberTop + 4);
  ctx.lineTo(midX, chamberBot);
  ctx.stroke();
  ctx.setLineDash([]);

  // Animated water flux arrows crossing the membrane
  const flowSign = params.reverseOsmosis ? -1 : 1;
  const phase = (t * 0.9) % 1;
  for (let k = 0; k < 3; k++) {
    const ay = chamberBot - 22 - k * ((Math.min(leftFluidH, rightFluidH) - 34) / 2.2);
    const shift = (phase - 0.5) * 8 * flowSign;
    const x1 = midX - 16 * flowSign + shift;
    const x2 = midX + 16 * flowSign + shift;
    arrow(ctx, x1, ay, x2, ay, {
      color: params.reverseOsmosis ? p.hot : p.cold,
      width: 2.2,
      head: 7,
    });
  }

  // Column height bracket (forward osmosis) or piston (reverse osmosis)
  if (!params.reverseOsmosis) {
    const brX = rx + halfW - 10;
    ctx.strokeStyle = p.accent;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(brX - 4, leftSurfaceY);
    ctx.lineTo(brX, leftSurfaceY);
    ctx.lineTo(brX, rightSurfaceY);
    ctx.lineTo(brX - 4, rightSurfaceY);
    ctx.stroke();

    const hLabel = `h = ${metrics.colHeight.toFixed(1)} m`;
    ctx.font = `600 10.5px ${p.fontUi}`;
    ctx.direction = 'ltr';
    const tw = ctx.measureText(hLabel).width;
    const midH = (leftSurfaceY + rightSurfaceY) / 2;
    ctx.fillStyle = withAlpha(p.paper, 0.82);
    ctx.fillRect(brX - 9 - tw, midH - 8, tw + 6, 16);
    ctx.fillStyle = p.accent;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(hLabel, brX - 6, midH);
  } else {
    // Piston pressing on right chamber
    const pistonH = 10;
    const pistonY = rightSurfaceY - pistonH;
    ctx.fillStyle = p.ink2;
    ctx.fillRect(rx + 2, pistonY, halfW - 4, pistonH);
    const rodX = rx + halfW / 2;
    ctx.strokeStyle = p.ink2;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(rodX, chamberTop - 2);
    ctx.lineTo(rodX, pistonY);
    ctx.stroke();
    arrow(ctx, rodX, chamberTop + 2, rodX, pistonY - 4, { color: p.hot, width: 2.4, head: 8 });
    ctx.font = `600 10.5px ${p.fontUi}`;
    ctx.fillStyle = p.hot;
    ctx.direction = 'ltr';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillText('P_ext > Π', rodX, chamberTop - 4);
  }

  // Chamber titles above and below
  ctx.font = `600 11px ${p.fontUi}`;
  ctx.direction = dir;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  ctx.fillStyle = p.cold;
  ctx.fillText(L.pureWater, lx + halfW / 2, chamberTop - 4);
  if (!params.reverseOsmosis) {
    ctx.fillStyle = p.hot;
    ctx.fillText(L.solution, rx + halfW / 2, chamberTop - 4);
  }

  ctx.font = `10.5px ${p.fontUi}`;
  ctx.fillStyle = p.ink2;
  ctx.textBaseline = 'top';
  ctx.fillText(L.membrane, midX, chamberBot + 6);
  if (params.reverseOsmosis) {
    ctx.font = `600 10.5px ${p.fontUi}`;
    ctx.fillStyle = p.hot;
    ctx.textAlign = 'center';
    ctx.fillText(L.solution, rx + halfW * 0.62, chamberBot + 6);
  }
  ctx.restore();

  // ---- Right plot: Osmotic pressure Π (MPa) vs concentration c (mol/L)
  const plotBox = insetBox(rightOuter, { l: 54, r: 16, t: 26, b: 42 });
  const cMax = 1.6;
  const piMax = 4.2;
  const plot = makePlot(
    plotBox,
    { min: 0, max: cMax, label: L.xAxisOsm },
    { min: 0, max: piMax, label: L.yAxisOsm },
  );
  drawAxes(ctx, plot, p, { dir });

  // van 't Hoff dashed line: Π = n_s k_B T
  drawCurve(ctx, plot, (c) => osmoticPressure(c * 1e3 * N_A, T_OSM) / 1e6, {
    color: p.ink2,
    width: 1.8,
    dash: [6, 4],
  });

  // Ideal lattice solution solid curve: Π = -(k_B T / v) ln(1 - x)
  drawCurve(
    ctx,
    plot,
    (c) => {
      const x = c * 1e3 * N_A * WATER_MOLECULAR_VOLUME;
      return latticeOsmoticPressure(x, WATER_MOLECULAR_VOLUME, T_OSM) / 1e6;
    },
    { color: p.cold, width: 2.4 },
  );

  // If reverse osmosis active, draw external pressure marker P_ext > Π
  if (params.reverseOsmosis) {
    const pExt = Math.min(piMax * 0.96, metrics.piLatMpa * 1.28 + 0.25);
    const sx = plot.px(params.molarity);
    const syPi = plot.py(metrics.piLatMpa);
    const syExt = plot.py(pExt);
    arrow(ctx, sx, syPi - 4, sx, syExt + 4, { color: p.hot, width: 2, head: 7 });
    drawMarker(ctx, plot, params.molarity, pExt, p.hot, { radius: 4.5 });
  }

  // Highlighted current concentration marker
  drawMarker(ctx, plot, params.molarity, metrics.piLatMpa, p.accent, { guides: true, radius: 6 });
  ctx.save();
  ctx.strokeStyle = p.paper;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(plot.px(params.molarity), plot.py(metrics.piLatMpa), 6, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // Legend above right plot
  ctx.save();
  ctx.font = `600 10.5px ${p.fontUi}`;
  ctx.direction = dir;
  ctx.textBaseline = 'bottom';
  ctx.textAlign = 'left';
  ctx.fillStyle = p.cold;
  ctx.fillText(`— ${L.latLegend}`, plotBox.x + 2, plotBox.y - 6);
  ctx.textAlign = 'right';
  ctx.fillStyle = p.ink2;
  ctx.fillText(`--- ${L.vhLegend}`, plotBox.x + plotBox.w, plotBox.y - 6);
  ctx.restore();
}

export default function AdsorptionOsmosis(props: AdsorptionOsmosisProps) {
  const figId = props.id ?? 'fig-13-1b';
  const lang: Lang = props.lang ?? 'en';
  const L = TEXT[lang];
  const dir = lang === 'he' ? 'rtl' : 'ltr';
  const narrow = useNarrow();

  const [params, setParams] = useState<Params>(() => fromProps(props));
  const P = useRef<Params>(params);
  P.current = params;
  const [live, setLive] = useState<string>('');
  const invalidateRef = useRef<() => void>(() => {});

  const mcPoints = useMemo(() => computeMcReferencePoints(params.bindingEps), [params.bindingEps]);
  const adsMetrics = useMemo(
    () => computeAdsorptionMetrics(params.bindingEps, params.reservoirN),
    [params.bindingEps, params.reservoirN],
  );
  const osmMetrics = useMemo(() => computeOsmosisMetrics(params.molarity), [params.molarity]);

  const updateParams = (patch: Partial<Params>) => {
    const next: Params = { ...P.current, ...patch };
    P.current = next;
    setParams(next);
    if (next.mode === 'adsorption') {
      const m = computeAdsorptionMetrics(next.bindingEps, next.reservoirN);
      setLive(L.describeAds(next.bindingEps, next.reservoirN, m.muRes, m.exactTheta));
    } else {
      const m = computeOsmosisMetrics(next.molarity);
      setLive(L.describeOsm(next.molarity, m.piLatMpa, m.colHeight, next.reverseOsmosis));
    }
    invalidateRef.current();
  };

  useEffect(
    () =>
      subscribeSteps(figId, (st) => {
        const cur = P.current;
        const mode: AdsorptionOsmosisMode =
          st.mode === 'adsorption' || st.mode === 'osmosis' ? st.mode : cur.mode;
        const bindingEps =
          typeof st.bindingEps === 'number' && Number.isFinite(st.bindingEps)
            ? clamp(st.bindingEps, -5, -0.5)
            : cur.bindingEps;
        const reservoirN =
          typeof st.reservoirN === 'number' && Number.isFinite(st.reservoirN)
            ? Math.round(clamp(st.reservoirN, 20, 4000) / 20) * 20
            : cur.reservoirN;
        const molarity =
          typeof st.molarity === 'number' && Number.isFinite(st.molarity)
            ? clamp(st.molarity, 0.05, 1.5)
            : cur.molarity;
        const reverseOsmosis =
          typeof st.reverseOsmosis === 'boolean' ? st.reverseOsmosis : cur.reverseOsmosis;
        updateParams({ mode, bindingEps, reservoirN, molarity, reverseOsmosis });
      }),
    [figId],
  );

  const draw = ({ ctx, view, palette, t }: FrameInfo) => {
    if (params.mode === 'adsorption') {
      drawAdsorptionCanvas(ctx, view.w, view.h, palette, adsMetrics, mcPoints, L, dir, narrow);
    } else {
      drawOsmosisCanvas(ctx, view.w, view.h, palette, params, osmMetrics, L, dir, narrow, t);
    }
  };

  const aspect = narrow ? 0.72 : 1.92;
  const { canvasRef, invalidate } = useFigureCanvas(draw, {
    worldWidth: aspect,
    worldHeight: 1,
    animate: params.mode === 'osmosis',
  });
  invalidateRef.current = invalidate;

  useEffect(() => {
    invalidate();
  }, [params, narrow, invalidate]);

  const onKeyDown = (e: KeyboardEvent) => {
    const cur = P.current;
    if (cur.mode === 'adsorption') {
      if (e.key === 'ArrowRight') updateParams({ reservoirN: clamp(cur.reservoirN + 40, 20, 4000) });
      else if (e.key === 'ArrowLeft') updateParams({ reservoirN: clamp(cur.reservoirN - 40, 20, 4000) });
      else if (e.key === 'ArrowUp') updateParams({ bindingEps: clamp(Math.round((cur.bindingEps + 0.25) * 100) / 100, -5, -0.5) });
      else if (e.key === 'ArrowDown') updateParams({ bindingEps: clamp(Math.round((cur.bindingEps - 0.25) * 100) / 100, -5, -0.5) });
      else return;
    } else {
      if (e.key === 'ArrowRight' || e.key === 'ArrowUp')
        updateParams({ molarity: clamp(Math.round((cur.molarity + 0.05) * 100) / 100, 0.05, 1.5) });
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown')
        updateParams({ molarity: clamp(Math.round((cur.molarity - 0.05) * 100) / 100, 0.05, 1.5) });
      else return;
    }
    e.preventDefault();
  };

  const description =
    params.mode === 'adsorption'
      ? L.describeAds(params.bindingEps, params.reservoirN, adsMetrics.muRes, adsMetrics.exactTheta)
      : L.describeOsm(params.molarity, osmMetrics.piLatMpa, osmMetrics.colHeight, params.reverseOsmosis);

  return (
    <SimShell
      fig={figId}
      lang={lang}
      label={`${L.label} ${description} ${L.keys}`}
      canvasRef={canvasRef}
      aspect={aspect}
      live={live}
      onReset={() => updateParams(fromProps(props))}
      onKeyDown={onKeyDown}
      readout={
        params.mode === 'adsorption' ? (
          <span class="gas-readout">
            <span>
              {L.rMuRes}:{' '}
              <b class="q" dir="ltr" data-readout="mu-res">
                {adsMetrics.muRes.toFixed(2)}
              </b>
            </span>
            <span>
              {L.rExactTheta}:{' '}
              <b class="q" dir="ltr" data-readout="exact-theta">
                {adsMetrics.exactTheta.toFixed(3)}
              </b>
            </span>
            <span>
              {L.rGrandTheta}:{' '}
              <b class="q" dir="ltr" data-readout="grand-theta">
                {adsMetrics.grandTheta.toFixed(3)}
              </b>
            </span>
            <span>
              {L.rPRatio}:{' '}
              <b class="q" dir="ltr" data-readout="p-ratio">
                {sci(adsMetrics.pRatio, 3)}
              </b>
            </span>
          </span>
        ) : (
          <span class="gas-readout">
            <span>
              {L.rPiVh}:{' '}
              <b class="q" dir="ltr" data-readout="pi-vh">
                {osmMetrics.piVhMpa.toFixed(3)} MPa
              </b>
            </span>
            <span>
              {L.rPiLat}:{' '}
              <b class="q" dir="ltr" data-readout="pi-lat">
                {osmMetrics.piLatMpa.toFixed(3)} MPa
              </b>
            </span>
            <span>
              {L.rHeight}:{' '}
              <b class="q" dir="ltr" data-readout="col-height">
                {osmMetrics.colHeight.toFixed(1)} m
              </b>
            </span>
            <span>
              {L.rRelDiff}:{' '}
              <b class="q" dir="ltr" data-readout="rel-diff">
                +{osmMetrics.relDiffPct.toFixed(2)}%
              </b>
            </span>
            <span>
              {L.rMuW}:{' '}
              <b class="q" dir="ltr" data-readout="mu-w-diff">
                {params.reverseOsmosis
                  ? `+${osmMetrics.deltaMuReverseJPerMol.toFixed(1)} J/mol`
                  : `−${Math.abs(osmMetrics.deltaMuForwardJPerMol).toFixed(1)} J/mol`}
              </b>
            </span>
            <span>
              {L.rFlow}:{' '}
              <b dir={dir} data-readout="flow-dir">
                {params.reverseOsmosis ? L.flowReverse : L.flowForward}
              </b>
            </span>
          </span>
        )
      }
      controls={
        <>
          <div class="group" role="group" aria-label={L.modeGroup}>
            <Toggle
              label={L.modeAdsorption}
              on={params.mode === 'adsorption'}
              onChange={() => updateParams({ mode: 'adsorption' })}
            />
            <Toggle
              label={L.modeOsmosis}
              on={params.mode === 'osmosis'}
              onChange={() => updateParams({ mode: 'osmosis' })}
            />
          </div>

          {params.mode === 'adsorption' ? (
            <>
              <Slider
                label={L.epsLabel}
                min={-5}
                max={-0.5}
                step={0.25}
                value={params.bindingEps}
                format={(v) => v.toFixed(2)}
                onChange={(v) => updateParams({ bindingEps: Math.round(v * 100) / 100 })}
              />
              <Slider
                label={L.nLabel}
                min={20}
                max={4000}
                step={20}
                value={params.reservoirN}
                format={(v) => String(Math.round(v))}
                onChange={(v) => updateParams({ reservoirN: Math.round(v / 20) * 20 })}
              />
            </>
          ) : (
            <>
              <Slider
                label={L.cLabel}
                min={0.05}
                max={1.5}
                step={0.05}
                value={params.molarity}
                format={(v) => lri(`${v.toFixed(2)} M`)}
                onChange={(v) => updateParams({ molarity: Math.round(v * 100) / 100 })}
              />
              <div class="group">
                <Toggle
                  label={L.reverseLabel}
                  on={params.reverseOsmosis}
                  onChange={(on) => updateParams({ reverseOsmosis: on })}
                />
              </div>
            </>
          )}
        </>
      }
    />
  );
}
