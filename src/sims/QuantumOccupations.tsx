/**
 * Quantum occupations, chemical potential, and microstate counting (lesson 17.1, figure 17.1a).
 *
 * Mode 'occupations':
 *   Left panel:  mean occupation n(ε)/(n λ³) on a log y-axis (or n(ε) on a linear y-axis)
 *                versus ε/(k_B T) for Bose–Einstein, Maxwell–Boltzmann, and Fermi–Dirac gases
 *                at the same degeneracy parameter n λ³ (g_s = 1).
 *   Right panel: reduced chemical potential μ/(k_B T) versus n λ³ (log x-axis) with a dotted
 *                BEC-onset guide at ζ(3/2) ≈ 2.612 and live markers at the chosen n λ³.
 *
 * Mode 'counting':
 *   Left panel:  exact many-particle state counts for N particles in M levels (classical,
 *                bosons, fermions) together with same-state bunching probabilities.
 *   Right panel: single-state relative occupation variance Var(n)/n versus x = (ε − μ)/(k_B T),
 *                contrasting boson bunching (> 1), classical Poisson (= 1), and fermion
 *                antibunching (< 1).
 */

import { useEffect, useState } from 'preact/hooks';
import type { Lang } from '~/i18n';
import { subscribeSteps } from '~/ui/steps';
import {
  K_B,
  ZETA_3_2,
  countStates,
  occupation,
  occupationVariance,
  reducedQuantumGas,
  solveEta,
} from '../physics/quantum';
import { useFigureCanvas, type FrameInfo } from './core/canvas';
import { withAlpha } from './core/ink';
import { drawAxes, drawCurve, insetBox, makePlot, type Plot } from './core/plot';
import SimShell from './core/SimShell';
import { useNarrow } from './core/useNarrow';

export type OccupationsMode = 'occupations' | 'counting';

export interface QuantumOccupationsProps {
  id?: string;
  fig?: string;
  lang: Lang;
  mode?: OccupationsMode;
  degen?: number;
  logY?: boolean;
  nParticles?: number;
  nLevels?: number;
}

const lri = (s: string) => `\u2066${s}\u2069`;

const DEGEN_MIN = 0.01;
const DEGEN_MAX = 10;
const DEGEN_PRESETS = [
  { id: 'dilute', value: 0.05 },
  { id: 'onset', value: 1.0 },
  { id: 'near-bec', value: 2.5 },
  { id: 'degen', value: 8.0 },
] as const;

type PresetId = (typeof DEGEN_PRESETS)[number]['id'];

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

const fmtDegen = (v: number) => (v < 0.1 ? v.toFixed(3) : v.toFixed(2));
const fmtSigned = (v: number, digits = 3) => (Math.abs(v) < 0.5 * 10 ** -digits ? (0).toFixed(digits) : v.toFixed(digits));

/** Precomputed 60-point smooth μ/(k_B T) vs n λ³ curves (plus the exact BEC kink at ζ(3/2)). */
interface MuCurves {
  readonly ds: readonly number[];
  readonly be: readonly number[];
  readonly mb: readonly number[];
  readonly fd: readonly number[];
}

const MU_CURVES: MuCurves = (() => {
  const nPts = 60;
  const raw: number[] = [];
  for (let i = 0; i < nPts; i++) {
    raw.push(DEGEN_MIN * (DEGEN_MAX / DEGEN_MIN) ** (i / (nPts - 1)));
  }
  raw.push(ZETA_3_2);
  raw.sort((a, b) => a - b);
  const ds: number[] = [];
  for (const d of raw) {
    if (ds.length === 0 || Math.abs(d - ds[ds.length - 1]) > 1e-6) ds.push(d);
  }
  const be = ds.map((d) => solveEta(d, 'be', 256));
  const mb = ds.map((d) => Math.log(d));
  const fd = ds.map((d) => solveEta(d, 'fd', 256));
  return { ds, be, mb, fd };
})();

/** Dense non-uniform ε/(k_B T) sample grid so the Bose pole near ε = 0 rises smoothly to the frame top. */
const EPS_GRID: readonly number[] = (() => {
  const xs: number[] = [];
  const near = [0.0005, 0.001, 0.002, 0.004, 0.007, 0.012, 0.02, 0.032, 0.05, 0.075];
  for (const u of near) xs.push(u);
  const steps = 180;
  for (let i = 0; i <= steps; i++) {
    const u = 0.1 + (7.9 * i) / steps;
    xs.push(u);
  }
  return xs;
})();

const TEXT = {
  en: {
    label:
      'Live figure: Bose–Einstein, Maxwell–Boltzmann, and Fermi–Dirac occupations, chemical potential, and microstate counting.',
    keys: 'Keys: Left and Right arrows adjust n λ³ or particle count N, L toggles log scale, M switches mode.',
    modeLabel: 'View mode',
    modeOccupations: 'Occupations & μ',
    modeCounting: 'State counting',
    degenSlider: 'Degeneracy n λ³',
    presetsLabel: 'Regime presets',
    presets: {
      dilute: 'Dilute (0.05)',
      onset: 'Onset (1.0)',
      'near-bec': 'Near BEC (2.5)',
      degen: 'Degenerate (8.0)',
    } satisfies Record<PresetId, string>,
    logY: 'Log y-axis',
    nParticlesSlider: 'Particles N',
    nLevelsSlider: 'Levels M',
    xEps: 'ε / (k_B T)',
    yOccLog: 'n(ε) / (n λ³)',
    yOccLin: 'n(ε)',
    xDegen: 'n λ³',
    yMu: 'μ / (k_B T)',
    becOnset: 'ζ(3/2) = 2.612',
    beShort: 'BE',
    mbShort: 'MB',
    fdShort: 'FD',
    pauliCeiling: 'Pauli limit: 1',
    countTitle: (n: number, m: number) => `Microstates: N = ${n}, M = ${m}`,
    yCount: 'distinct states Ω',
    barLabels: ['Classical', 'Bosons', 'Fermions'] as const,
    xVar: 'x = (ε − μ) / (k_B T)',
    yVar: 'Var(n) / n',
    varBe: 'Bosons (bunching)',
    varMb: 'Classical: 1',
    varFd: 'Fermions (antibunching)',
    rDegen: 'n λ³',
    rEtaBe: 'μ_BE / k_B T',
    rEtaMb: 'μ_MB / k_B T',
    rEtaFd: 'μ_FD / k_B T',
    rPBe: 'P_BE / P_cl',
    rPFd: 'P_FD / P_cl',
    rCountMb: 'Ω_MB',
    rCountBe: 'Ω_BE',
    rCountFd: 'Ω_FD',
    rBunch: 'P_same^BE / P_same^MB',
    describeOcc: (d: number, etaBe: number, etaFd: number, logY: boolean) =>
      `Occupations mode at degeneracy n λ³ = ${fmtDegen(d)} (${logY ? 'logarithmic' : 'linear'} vertical axis): Bose–Einstein μ/(k_B T) = ${fmtSigned(etaBe)}, Fermi–Dirac μ/(k_B T) = ${fmtSigned(etaFd)}.`,
    describeCount: (n: number, m: number, cMb: number, cBe: number, cFd: number, ratio: number) =>
      `State counting mode for ${n} particles in ${m} levels: classical ${cMb}, bosons ${cBe}, fermions ${cFd}; boson same-state bunching factor ${ratio.toFixed(2)}.`,
  },
  he: {
    label:
      'איור חי: אכלוסי בוז–איינשטיין, מקסוול–בולצמן ופרמי–דיראק, פוטנציאל כימי וספירת מצבים מיקרוסקופיים.',
    keys: `במקלדת: חיצי שמאל וימין משנים את ${lri('n λ³')} או את ${lri('N')}, ${lri('L')} מפעיל או מכבה ציר לוגריתמי, ${lri('M')} מחליף מצב.`,
    modeLabel: 'מצב תצוגה',
    modeOccupations: `אכלוסים ו-${lri('μ')}`,
    modeCounting: 'ספירת מצבים',
    degenSlider: `פרמטר הניוון ${lri('n λ³')}`,
    presetsLabel: 'נקודות עבודה',
    presets: {
      dilute: `דליל (${lri('0.05')})`,
      onset: `סף קוונטי (${lri('1.0')})`,
      'near-bec': `קרוב לעיבוי (${lri('2.5')})`,
      degen: `מנוון (${lri('8.0')})`,
    } satisfies Record<PresetId, string>,
    logY: `ציר ${lri('y')} לוגריתמי`,
    nParticlesSlider: `מספר חלקיקים ${lri('N')}`,
    nLevelsSlider: `מספר רמות ${lri('M')}`,
    xEps: `אנרגיה ${lri('ε / (k_B T)')}`,
    yOccLog: lri('n(ε) / (n λ³)'),
    yOccLin: `אכלוס ${lri('n(ε)')}`,
    xDegen: `ניוון ${lri('n λ³')}`,
    yMu: lri('μ / (k_B T)'),
    becOnset: lri('ζ(3/2) = 2.612'),
    beShort: 'BE',
    mbShort: 'MB',
    fdShort: 'FD',
    pauliCeiling: 'גבול פאולי: 1',
    countTitle: (n: number, m: number) => `ספירת מצבים: ${lri(`N = ${n}, M = ${m}`)}`,
    yCount: `מספר מצבים ${lri('Ω')}`,
    barLabels: ['קלאסי', 'בוזונים', 'פרמיונים'] as const,
    xVar: lri('x = (ε − μ) / (k_B T)'),
    yVar: lri('Var(n) / n'),
    varBe: 'בוזונים (התקבצות)',
    varMb: 'קלאסי: 1',
    varFd: 'פרמיונים (אנטי-התקבצות)',
    rDegen: lri('n λ³'),
    rEtaBe: lri('μ_BE / k_B T'),
    rEtaMb: lri('μ_MB / k_B T'),
    rEtaFd: lri('μ_FD / k_B T'),
    rPBe: lri('P_BE / P_cl'),
    rPFd: lri('P_FD / P_cl'),
    rCountMb: lri('Ω_MB'),
    rCountBe: lri('Ω_BE'),
    rCountFd: lri('Ω_FD'),
    rBunch: lri('P_same^BE / P_same^MB'),
    describeOcc: (d: number, etaBe: number, etaFd: number, logY: boolean) =>
      `מצב אכלוסים בפרמטר ניוון ${lri(`n λ³ = ${fmtDegen(d)}`)} (ציר אנכי ${logY ? 'לוגריתמי' : 'ליניארי'}): בוז–איינשטיין ${lri(`μ/(k_B T) = ${fmtSigned(etaBe)}`)}, פרמי–דיראק ${lri(`μ/(k_B T) = ${fmtSigned(etaFd)}`)}.`,
    describeCount: (n: number, m: number, cMb: number, cBe: number, cFd: number, ratio: number) =>
      `מצב ספירת מצבים עבור ${lri(String(n))} חלקיקים ב-${lri(String(m))} רמות: קלאסי ${lri(String(cMb))}, בוזונים ${lri(String(cBe))}, פרמיונים ${lri(String(cFd))}; יחס התקבצות בוזונים ${lri(ratio.toFixed(2))}.`,
  },
} satisfies Record<Lang, unknown>;

function drawClippedSeries(
  ctx: CanvasRenderingContext2D,
  plot: Plot,
  xs: readonly number[],
  ys: readonly number[],
  color: string,
  width = 2.2,
  dash: number[] = [],
) {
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
  let started = false;
  for (let i = 0; i < xs.length; i++) {
    const xv = xs[i];
    const yv = ys[i];
    if (!Number.isFinite(yv) || (plot.y.scale === 'log' && yv <= 0)) {
      started = false;
      continue;
    }
    const sx = plot.px(xv);
    const sy = plot.py(yv);
    if (started) ctx.lineTo(sx, sy);
    else ctx.moveTo(sx, sy);
    started = true;
  }
  ctx.stroke();
  ctx.restore();
}

export default function QuantumOccupations(props: QuantumOccupationsProps) {
  const figId = props.id ?? props.fig ?? 'fig-17-1a';
  const L = TEXT[props.lang];
  const dir = props.lang === 'he' ? 'rtl' : 'ltr';
  const narrow = useNarrow();

  const initMode: OccupationsMode = props.mode === 'counting' ? 'counting' : 'occupations';
  const initDegen = clamp(props.degen ?? 1.0, DEGEN_MIN, DEGEN_MAX);
  const initLogY = props.logY ?? true;
  const initN = Math.round(clamp(props.nParticles ?? 3, 2, 5));
  const initM = Math.round(clamp(props.nLevels ?? 4, 2, 6));

  const [mode, setMode] = useState<OccupationsMode>(initMode);
  const [degen, setDegen] = useState<number>(initDegen);
  const [logY, setLogY] = useState<boolean>(initLogY);
  const [nParticles, setNParticles] = useState<number>(initN);
  const [nLevels, setNLevels] = useState<number>(initM);
  const [live, setLive] = useState<string>('');

  const gasBe = reducedQuantumGas(degen, 'be');
  const gasMb = reducedQuantumGas(degen, 'mb');
  const gasFd = reducedQuantumGas(degen, 'fd');

  const countMb = countStates(nLevels, nParticles, 'mb');
  const countBe = countStates(nLevels, nParticles, 'be');
  const countFd = countStates(nLevels, nParticles, 'fd');
  const pSameMb = nLevels / countMb;
  const pSameBe = nLevels / countBe;
  const bunchRatio = pSameBe / pSameMb;

  useEffect(
    () =>
      subscribeSteps(figId, (st) => {
        if (st.mode === 'occupations' || st.mode === 'counting') setMode(st.mode);
        if (typeof st.degen === 'number' && Number.isFinite(st.degen)) {
          setDegen(clamp(st.degen, DEGEN_MIN, DEGEN_MAX));
        }
        if (typeof st.logY === 'boolean') setLogY(st.logY);
        if (typeof st.nParticles === 'number' && Number.isFinite(st.nParticles)) {
          setNParticles(Math.round(clamp(st.nParticles, 2, 5)));
        }
        if (typeof st.nLevels === 'number' && Number.isFinite(st.nLevels)) {
          setNLevels(Math.round(clamp(st.nLevels, 2, 6)));
        }
      }),
    [figId],
  );

  const draw = ({ ctx, view, palette: p }: FrameInfo) => {
    const gap = narrow ? 14 : 18;
    const leftOuter = narrow
      ? { x: 0, y: 0, w: view.w, h: (view.h - gap) / 2 }
      : { x: 0, y: 0, w: (view.w - gap) / 2, h: view.h };
    const rightOuter = narrow
      ? { x: 0, y: (view.h + gap) / 2, w: view.w, h: (view.h - gap) / 2 }
      : { x: (view.w + gap) / 2, y: 0, w: (view.w - gap) / 2, h: view.h };

    if (mode === 'occupations') {
      // ---- Left panel: n(ε)/(n λ³) (log) or n(ε) (linear) vs ε/(k_B T)
      const leftBox = insetBox(leftOuter, { l: 58, r: 14, t: 30, b: 44 });
      const leftPlot = makePlot(
        leftBox,
        { min: 0, max: 8, label: L.xEps, ticks: [0, 2, 4, 6, 8], format: (v) => String(v) },
        logY
          ? { min: 1e-4, max: 20, scale: 'log', label: L.yOccLog, ticks: [1e-4, 1e-3, 1e-2, 1e-1, 1, 10] }
          : { min: 0, max: 5, label: L.yOccLin, ticks: [0, 1, 2, 3, 4, 5], format: (v) => String(v) },
      );
      drawAxes(ctx, leftPlot, p, { dir });

      if (!logY) {
        // Dotted Pauli ceiling n = 1
        drawCurve(ctx, leftPlot, () => 1, { color: withAlpha(p.hot, 0.45), width: 1.2, dash: [3, 4], samples: 2 });
        ctx.save();
        ctx.font = `500 10.5px ${p.fontUi}`;
        ctx.fillStyle = withAlpha(p.hot, 0.85);
        ctx.direction = dir;
        ctx.textAlign = 'right';
        ctx.textBaseline = 'bottom';
        ctx.fillText(L.pauliCeiling, leftBox.x + leftBox.w - 6, leftPlot.py(1) - 3);
        ctx.restore();
      }

      const norm = logY ? degen : 1;
      const beYs = EPS_GRID.map((u) => {
        if (u - gasBe.eta <= 1e-6) return NaN;
        return occupation(u * K_B, gasBe.eta * K_B, 1, 'be') / norm;
      });
      const mbYs = EPS_GRID.map((u) => occupation(u * K_B, gasMb.eta * K_B, 1, 'mb') / norm);
      const fdYs = EPS_GRID.map((u) => occupation(u * K_B, gasFd.eta * K_B, 1, 'fd') / norm);

      // Include u = 0 cleanly for MB and FD
      const fullXs = [0, ...EPS_GRID];
      const fullMb = [occupation(0, gasMb.eta * K_B, 1, 'mb') / norm, ...mbYs];
      const fullFd = [occupation(0, gasFd.eta * K_B, 1, 'fd') / norm, ...fdYs];
      const fullBe = [
        gasBe.eta < -1e-6 ? occupation(0, gasBe.eta * K_B, 1, 'be') / norm : NaN,
        ...beYs,
      ];

      drawClippedSeries(ctx, leftPlot, fullXs, fullMb, p.ink, 1.8, [6, 4]);
      drawClippedSeries(ctx, leftPlot, fullXs, fullFd, p.hot, 2.3);
      drawClippedSeries(ctx, leftPlot, fullXs, fullBe, p.cold, 2.3);

      // Top legend for left panel
      ctx.save();
      ctx.font = `600 11.5px ${p.fontUi}`;
      ctx.direction = 'ltr';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      const ly = leftBox.y - 14;
      ctx.fillStyle = p.cold;
      ctx.fillText(`— ${L.beShort}`, leftBox.x + 2, ly);
      ctx.fillStyle = p.ink;
      ctx.fillText(`-- ${L.mbShort}`, leftBox.x + 54, ly);
      ctx.fillStyle = p.hot;
      ctx.fillText(`— ${L.fdShort}`, leftBox.x + 112, ly);
      ctx.restore();

      // ---- Right panel: μ/(k_B T) vs n λ³ (log x-axis)
      const rightBox = insetBox(rightOuter, { l: 54, r: 16, t: 30, b: 44 });
      const rightPlot = makePlot(
        rightBox,
        {
          min: DEGEN_MIN,
          max: DEGEN_MAX,
          scale: 'log',
          label: L.xDegen,
          ticks: [0.01, 0.1, 1, 10],
          format: (v) => (v === 0.01 ? '0.01' : v === 0.1 ? '0.1' : String(v)),
        },
        { min: -5, max: 6, label: L.yMu, ticks: [-4, -2, 0, 2, 4, 6], format: (v) => String(v) },
      );
      drawAxes(ctx, rightPlot, p, { dir });

      // Zero chemical potential baseline
      drawCurve(ctx, rightPlot, () => 0, { color: withAlpha(p.ink2, 0.35), width: 1.1, dash: [3, 4], samples: 2 });

      // Dotted vertical BEC onset line at ζ(3/2) = 2.612
      const xBec = rightPlot.px(ZETA_3_2);
      ctx.save();
      ctx.strokeStyle = withAlpha(p.cold, 0.7);
      ctx.lineWidth = 1.4;
      ctx.setLineDash([2, 4]);
      ctx.beginPath();
      ctx.moveTo(xBec, rightBox.y);
      ctx.lineTo(xBec, rightBox.y + rightBox.h);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.font = `600 10.5px ${p.fontUi}`;
      ctx.fillStyle = p.cold;
      ctx.direction = 'ltr';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText(L.becOnset, Math.min(xBec, rightBox.x + rightBox.w - 42), rightBox.y - 4);
      ctx.restore();

      // Smooth curves
      drawClippedSeries(ctx, rightPlot, MU_CURVES.ds, MU_CURVES.mb, p.ink, 1.7, [6, 4]);
      drawClippedSeries(ctx, rightPlot, MU_CURVES.ds, MU_CURVES.fd, p.hot, 2.3);
      drawClippedSeries(ctx, rightPlot, MU_CURVES.ds, MU_CURVES.be, p.cold, 2.3);

      // Live vertical marker + dots at current degen
      const xCur = rightPlot.px(degen);
      ctx.save();
      ctx.strokeStyle = withAlpha(p.energy, 0.85);
      ctx.lineWidth = 1.4;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(xCur, rightBox.y);
      ctx.lineTo(xCur, rightBox.y + rightBox.h);
      ctx.stroke();
      ctx.setLineDash([]);

      const dotAt = (eta: number, color: string) => {
        if (eta < -5 || eta > 6) return;
        const sy = rightPlot.py(eta);
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(xCur, sy, 4.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = p.paper;
        ctx.lineWidth = 1.5;
        ctx.stroke();
      };
      dotAt(gasMb.eta, p.ink);
      dotAt(gasFd.eta, p.hot);
      dotAt(gasBe.eta, p.cold);
      ctx.restore();
    } else {
      // ---- Mode 'counting'
      // Left panel: Bar chart of microstate counts + same-state bunching probabilities
      const leftBox = insetBox(leftOuter, { l: 56, r: 16, t: 34, b: 48 });
      const yMax = Math.max(4, countMb * 1.24);
      const leftPlot = makePlot(
        leftBox,
        { min: 0, max: 3, ticks: [], format: () => '' },
        { min: 0, max: yMax, label: L.yCount },
      );
      drawAxes(ctx, leftPlot, p, { dir });

      // Title
      ctx.save();
      ctx.font = `600 12px ${p.fontUi}`;
      ctx.fillStyle = p.ink;
      ctx.direction = dir;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText(L.countTitle(nParticles, nLevels), leftBox.x + leftBox.w / 2, leftBox.y - 10);
      ctx.restore();

      const bars = [
        { label: L.barLabels[0], count: countMb, pSame: pSameMb, color: p.ink, cx: 0.55 },
        { label: L.barLabels[1], count: countBe, pSame: pSameBe, color: p.cold, cx: 1.5 },
        { label: L.barLabels[2], count: countFd, pSame: 0, color: p.hot, cx: 2.45 },
      ];
      const barW = Math.min(58, leftBox.w * 0.22);

      ctx.save();
      for (const b of bars) {
        const sx = leftPlot.px(b.cx);
        const y0 = leftPlot.py(0);
        const y1 = leftPlot.py(b.count);
        const h = Math.max(0, y0 - y1);

        ctx.fillStyle = withAlpha(b.color, 0.28);
        ctx.strokeStyle = b.color;
        ctx.lineWidth = 2;
        if (h > 0.5) {
          ctx.fillRect(sx - barW / 2, y1, barW, h);
          ctx.strokeRect(sx - barW / 2, y1, barW, h);
        } else {
          ctx.beginPath();
          ctx.moveTo(sx - barW / 2, y0 - 1);
          ctx.lineTo(sx + barW / 2, y0 - 1);
          ctx.stroke();
        }

        // Exact count above bar
        ctx.direction = 'ltr';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.font = `700 12.5px ${p.fontUi}`;
        ctx.fillStyle = b.color;
        ctx.fillText(String(b.count), sx, y1 - 15);

        // Same-state bunching probability directly under the count
        ctx.font = `500 10.5px ${p.fontUi}`;
        ctx.fillStyle = p.ink2;
        const pct =
          b.count === 0
            ? '—'
            : b.pSame === 0
              ? '0%'
              : `${(b.pSame * 100).toFixed(b.pSame >= 0.1 ? 1 : 2)}%`;
        ctx.fillText(pct, sx, y1 - 3);

        // Category label under axis
        ctx.direction = dir;
        ctx.textBaseline = 'top';
        ctx.font = `600 11.5px ${p.fontUi}`;
        ctx.fillStyle = p.ink;
        ctx.fillText(b.label, sx, y0 + 8);
      }
      ctx.restore();

      // Subtle caption for % values in top-right corner of left panel
      ctx.save();
      ctx.font = `500 10.5px ${p.fontUi}`;
      ctx.fillStyle = p.ink2;
      ctx.direction = 'ltr';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'top';
      ctx.fillText(`% = P_same (${nLevels}/Ω for MB, BE)`, leftBox.x + leftBox.w - 4, leftBox.y + 4);
      ctx.restore();

      // ---- Right panel: Var(n)/n vs x = (ε − μ)/(k_B T) on [0.3, 5], y [0, 4]
      const rightBox = insetBox(rightOuter, { l: 54, r: 14, t: 34, b: 48 });
      const rightPlot = makePlot(
        rightBox,
        { min: 0.3, max: 5, label: L.xVar, ticks: [1, 2, 3, 4, 5], format: (v) => String(v) },
        { min: 0, max: 4, label: L.yVar, ticks: [0, 1, 2, 3, 4], format: (v) => String(v) },
      );
      drawAxes(ctx, rightPlot, p, { dir });

      const relVar = (stats: 'be' | 'mb' | 'fd') => (x: number) => {
        const n = occupation(x * K_B, 0, 1, stats);
        if (n <= 0) return 1;
        return occupationVariance(x * K_B, 0, 1, stats) / n;
      };

      drawCurve(ctx, rightPlot, relVar('mb'), { color: p.ink, width: 1.7, dash: [6, 4], samples: 2 });
      drawCurve(ctx, rightPlot, relVar('be'), { color: p.cold, width: 2.4, samples: 160 });
      drawCurve(ctx, rightPlot, relVar('fd'), { color: p.hot, width: 2.4, samples: 160 });

      // Direct labels on right panel (no mixed RTL `= 1` flips)
      ctx.save();
      ctx.font = `600 11px ${p.fontUi}`;
      ctx.direction = dir;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = p.cold;
      ctx.fillText(L.varBe, rightPlot.px(1.25), rightPlot.py(2.35));
      ctx.fillStyle = p.ink2;
      ctx.fillText(L.varMb, rightPlot.px(2.6), rightPlot.py(1.22));
      ctx.fillStyle = p.hot;
      ctx.fillText(L.varFd, rightPlot.px(1.25), rightPlot.py(0.38));
      ctx.restore();
    }
  };

  const { canvasRef, invalidate } = useFigureCanvas(draw, { worldWidth: 1, worldHeight: 1, animate: false });

  useEffect(() => {
    invalidate();
  }, [mode, degen, logY, nParticles, nLevels, narrow, props.lang, invalidate]);

  const announce = (nextMode: OccupationsMode, nextDegen: number, nextLogY: boolean, nextN: number, nextM: number) => {
    if (nextMode === 'occupations') {
      const be = reducedQuantumGas(nextDegen, 'be');
      const fd = reducedQuantumGas(nextDegen, 'fd');
      setLive(L.describeOcc(nextDegen, be.eta, fd.eta, nextLogY));
    } else {
      const mb = countStates(nextM, nextN, 'mb');
      const be = countStates(nextM, nextN, 'be');
      const fd = countStates(nextM, nextN, 'fd');
      setLive(L.describeCount(nextN, nextM, mb, be, fd, mb / be));
    }
  };

  const selectMode = (next: OccupationsMode) => {
    setMode(next);
    announce(next, degen, logY, nParticles, nLevels);
  };

  const updateDegen = (next: number) => {
    const clamped = clamp(next, DEGEN_MIN, DEGEN_MAX);
    setDegen(clamped);
    announce(mode, clamped, logY, nParticles, nLevels);
  };

  const toggleLogY = () => {
    const next = !logY;
    setLogY(next);
    announce(mode, degen, next, nParticles, nLevels);
  };

  const updateN = (next: number) => {
    const clamped = Math.round(clamp(next, 2, 5));
    setNParticles(clamped);
    announce(mode, degen, logY, clamped, nLevels);
  };

  const updateM = (next: number) => {
    const clamped = Math.round(clamp(next, 2, 6));
    setNLevels(clamped);
    announce(mode, degen, logY, nParticles, clamped);
  };

  const onReset = () => {
    setMode(initMode);
    setDegen(initDegen);
    setLogY(initLogY);
    setNParticles(initN);
    setNLevels(initM);
    announce(initMode, initDegen, initLogY, initN, initM);
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'ArrowRight') {
      if (mode === 'occupations') {
        const nextLog = clamp(Math.log10(degen) + 0.1, -2, 1);
        updateDegen(10 ** nextLog);
      } else {
        updateN(nParticles + 1);
      }
    } else if (e.key === 'ArrowLeft') {
      if (mode === 'occupations') {
        const nextLog = clamp(Math.log10(degen) - 0.1, -2, 1);
        updateDegen(10 ** nextLog);
      } else {
        updateN(nParticles - 1);
      }
    } else if (e.key === 'l' || e.key === 'L') {
      toggleLogY();
    } else if (e.key === 'm' || e.key === 'M') {
      selectMode(mode === 'occupations' ? 'counting' : 'occupations');
    } else {
      return;
    }
    e.preventDefault();
  };

  const logSliderVal = clamp(Math.round(Math.log10(degen) * 50) / 50, -2, 1);
  const currentSummary =
    mode === 'occupations'
      ? L.describeOcc(degen, gasBe.eta, gasFd.eta, logY)
      : L.describeCount(nParticles, nLevels, countMb, countBe, countFd, bunchRatio);

  return (
    <SimShell
      fig={figId}
      lang={props.lang}
      label={`${L.label} ${currentSummary} ${L.keys}`}
      canvasRef={canvasRef}
      aspect={narrow ? 0.78 : 2.05}
      live={live}
      onReset={onReset}
      onKeyDown={onKeyDown}
      readout={
        mode === 'occupations' ? (
          <span class="gas-readout">
            <span>
              {L.rDegen}:{' '}
              <b class="q" dir="ltr" data-readout="degen">
                {fmtDegen(degen)}
              </b>
            </span>
            <span>
              {L.rEtaBe}:{' '}
              <b class="q" dir="ltr" data-readout="eta-be">
                {fmtSigned(gasBe.eta, 3)}
              </b>
            </span>
            <span>
              {L.rEtaMb}:{' '}
              <b class="q" dir="ltr" data-readout="eta-mb">
                {fmtSigned(gasMb.eta, 3)}
              </b>
            </span>
            <span>
              {L.rEtaFd}:{' '}
              <b class="q" dir="ltr" data-readout="eta-fd">
                {fmtSigned(gasFd.eta, 3)}
              </b>
            </span>
            <span>
              {L.rPBe}:{' '}
              <b class="q" dir="ltr" data-readout="p-be">
                {gasBe.pressureRatio.toFixed(3)}
              </b>
            </span>
            <span>
              {L.rPFd}:{' '}
              <b class="q" dir="ltr" data-readout="p-fd">
                {gasFd.pressureRatio.toFixed(3)}
              </b>
            </span>
          </span>
        ) : (
          <span class="gas-readout">
            <span>
              {L.rCountMb}:{' '}
              <b class="q" dir="ltr" data-readout="count-mb">
                {countMb}
              </b>
            </span>
            <span>
              {L.rCountBe}:{' '}
              <b class="q" dir="ltr" data-readout="count-be">
                {countBe}
              </b>
            </span>
            <span>
              {L.rCountFd}:{' '}
              <b class="q" dir="ltr" data-readout="count-fd">
                {countFd}
              </b>
            </span>
            <span>
              {L.rBunch}:{' '}
              <b class="q" dir="ltr" data-readout="bunch-ratio">
                {bunchRatio.toFixed(2)}×
              </b>
            </span>
          </span>
        )
      }
      controls={
        <>
          <div class="group" role="group" aria-label={L.modeLabel}>
            <button
              type="button"
              class={`toggle ${mode === 'occupations' ? 'on' : ''}`}
              aria-pressed={mode === 'occupations'}
              data-mode="occupations"
              onClick={() => selectMode('occupations')}
            >
              {L.modeOccupations}
            </button>
            <button
              type="button"
              class={`toggle ${mode === 'counting' ? 'on' : ''}`}
              aria-pressed={mode === 'counting'}
              data-mode="counting"
              onClick={() => selectMode('counting')}
            >
              {L.modeCounting}
            </button>
          </div>

          {mode === 'occupations' ? (
            <>
              <label class="slider">
                <span class="slider-label">{L.degenSlider}</span>
                <input
                  type="range"
                  dir="ltr"
                  min={-2}
                  max={1}
                  step={0.02}
                  value={logSliderVal}
                  aria-valuetext={fmtDegen(degen)}
                  data-control="degen"
                  onInput={(e) => updateDegen(10 ** Number((e.target as HTMLInputElement).value))}
                />
                <output class="q" dir="ltr">
                  {fmtDegen(degen)}
                </output>
              </label>

              <div class="group" role="group" aria-label={L.presetsLabel}>
                {DEGEN_PRESETS.map((pr) => {
                  const active = Math.abs(degen - pr.value) / pr.value < 0.03;
                  return (
                    <button
                      key={pr.id}
                      type="button"
                      class={`toggle ${active ? 'on' : ''}`}
                      aria-pressed={active}
                      data-preset={pr.id}
                      onClick={() => updateDegen(pr.value)}
                    >
                      {L.presets[pr.id]}
                    </button>
                  );
                })}
                <button
                  type="button"
                  class={`toggle ${logY ? 'on' : ''}`}
                  aria-pressed={logY}
                  data-control="log-y"
                  onClick={toggleLogY}
                >
                  {L.logY}
                </button>
              </div>
            </>
          ) : (
            <>
              <label class="slider">
                <span class="slider-label">{L.nParticlesSlider}</span>
                <input
                  type="range"
                  dir="ltr"
                  min={2}
                  max={5}
                  step={1}
                  value={nParticles}
                  aria-valuetext={String(nParticles)}
                  data-control="n-particles"
                  onInput={(e) => updateN(Number((e.target as HTMLInputElement).value))}
                />
                <output class="q" dir="ltr">
                  {nParticles}
                </output>
              </label>

              <label class="slider">
                <span class="slider-label">{L.nLevelsSlider}</span>
                <input
                  type="range"
                  dir="ltr"
                  min={2}
                  max={6}
                  step={1}
                  value={nLevels}
                  aria-valuetext={String(nLevels)}
                  data-control="n-levels"
                  onInput={(e) => updateM(Number((e.target as HTMLInputElement).value))}
                />
                <output class="q" dir="ltr">
                  {nLevels}
                </output>
              </label>
            </>
          )}
        </>
      }
    />
  );
}
