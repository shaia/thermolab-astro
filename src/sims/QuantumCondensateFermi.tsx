/**
 * Bose–Einstein condensation and the degenerate Fermi gas (lesson 17.1, figure 17.1b).
 *
 * Mode 'bec':
 *   Left panel:  condensate fraction N_0/N versus reduced temperature T/T_c in the
 *                thermodynamic limit alongside exact level-by-level hard-walled finite-box
 *                curves for N = 10^3 and the selected box size N ∈ {10^3, 10^4, 10^5}.
 *   Right panel: excited-particle energy spectrum g(ε) n_BE(ε) versus ε/(k_B T_c), showing
 *                how excited states saturate at T_c and shrink as (T/T_c)^(3/2) below T_c,
 *                paired with an inset stacked bar of ground-state vs excited fraction.
 *
 * Mode 'fermi':
 *   Left panel:  density of states g(ε) ∝ √(ε/ε_F) and occupied states g(ε) n_FD(ε) versus
 *                ε/ε_F, with the thermal active shell [μ − k_B T, μ + k_B T] and live μ(T)/ε_F.
 *   Right panel: log–log electronic heat capacity C_V/(N k_B) versus T/T_F (exact Fermi curve,
 *                Sommerfeld linear law, and classical 3/2 limit), or—when showSilver is on—the
 *                NIST low-temperature silver C/T versus T^2 fit against the free-electron γ_free.
 */

import { useEffect, useState } from 'preact/hooks';
import type { Lang } from '~/i18n';
import { subscribeSteps } from '~/ui/steps';
import {
  K_B,
  N_A,
  SILVER_CP_DATA,
  SILVER_DENSITY,
  SILVER_MOLAR_MASS,
  ZETA_3_2,
  condensateFraction,
  electronicHeatCapacity,
  fermiGasAtReducedT,
  finiteBoxCondensateFraction,
  fitMetalHeatCapacity,
  freeElectronGamma,
  occupation,
  reducedQuantumGas,
  silverMolarCp,
} from '../physics/quantum';
import { useFigureCanvas, type FrameInfo } from './core/canvas';
import { withAlpha } from './core/ink';
import { drawAxes, drawCurve, insetBox, makePlot, type Plot } from './core/plot';
import SimShell from './core/SimShell';
import { useNarrow } from './core/useNarrow';

export type CondensateFermiMode = 'bec' | 'fermi';
export type BoxSize = 1000 | 10000 | 100000;

export interface QuantumCondensateFermiProps {
  id?: string;
  fig?: string;
  lang: Lang;
  mode?: CondensateFermiMode;
  tOverTc?: number;
  boxN?: number;
  tOverTf?: number;
  showSilver?: boolean;
}

const lri = (s: string) => `\u2066${s}\u2069`;

const BOX_SIZES: readonly BoxSize[] = [1000, 10000, 100000];
const FERMI_PRESETS = [
  { id: 'cold', value: 0.01 },
  { id: 'warm', value: 0.15 },
  { id: 'tf', value: 1.0 },
] as const;

type FermiPresetId = (typeof FERMI_PRESETS)[number]['id'];

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function normalizeBoxN(n: number | undefined): BoxSize {
  if (n === 1000 || n === 10000 || n === 100000) return n;
  if (typeof n === 'number' && Number.isFinite(n)) {
    if (n <= 3000) return 1000;
    if (n <= 30000) return 10000;
    return 100000;
  }
  return 10000;
}

const formatBoxLabel = (n: BoxSize) => (n === 1000 ? '10³' : n === 10000 ? '10⁴' : '10⁵');
const fmtSigned = (v: number, digits = 3) => (Math.abs(v) < 0.5 * 10 ** -digits ? (0).toFixed(digits) : v.toFixed(digits));

/** 33-point reduced-temperature grid 0, 0.05, ..., 1.60 for finite-box BEC curves. */
const BEC_T_GRID: readonly number[] = Array.from({ length: 33 }, (_, i) => Number((i * 0.05).toFixed(2)));
const finiteBoxCache = new Map<BoxSize, readonly number[]>();

function getFiniteBoxCurve(n: BoxSize): readonly number[] {
  let cached = finiteBoxCache.get(n);
  if (!cached) {
    cached = finiteBoxCondensateFraction(n, BEC_T_GRID, 20);
    finiteBoxCache.set(n, cached);
  }
  return cached;
}

function interpFiniteBox(n: BoxSize, t: number): number {
  const ys = getFiniteBoxCurve(n);
  const idx = clamp(t / 0.05, 0, BEC_T_GRID.length - 1);
  const i0 = Math.floor(idx);
  const i1 = Math.min(BEC_T_GRID.length - 1, i0 + 1);
  const frac = idx - i0;
  return ys[i0] * (1 - frac) + ys[i1] * frac;
}

/** Dense ε/(k_B T_c) grid on [0, 4] for the Bose excited-state energy spectrum. */
const BEC_EPS_GRID: readonly number[] = (() => {
  const xs: number[] = [];
  const near = [0.0001, 0.0003, 0.0007, 0.0015, 0.003, 0.006, 0.012, 0.02, 0.032, 0.05, 0.075];
  for (const u of near) xs.push(u);
  const steps = 160;
  for (let i = 0; i <= steps; i++) xs.push(0.1 + (3.9 * i) / steps);
  return xs;
})();

const BEC_NORM = 2 / (Math.sqrt(Math.PI) * ZETA_3_2);

/** Precomputed 40-point log-spaced exact Fermi heat capacity C_V/(N k_B) vs T/T_F on [0.01, 2.0]. */
const FERMI_CV_CURVE = (() => {
  const nPts = 40;
  const ts: number[] = [];
  const cvs: number[] = [];
  for (let i = 0; i < nPts; i++) {
    const t = 0.01 * (2.0 / 0.01) ** (i / (nPts - 1));
    ts.push(t);
    cvs.push(fermiGasAtReducedT(t, 256).cvOverNkB);
  }
  return { ts, cvs };
})();

/** Precomputed NIST low-temperature silver C/T vs T^2 fit (1–6 K) and free-electron γ_free. */
const SILVER_ANALYSIS = (() => {
  const pts = SILVER_CP_DATA.filter((pt) => pt.t <= 6.0);
  const ts = pts.map((pt) => pt.t);
  const cs = pts.map((pt) => silverMolarCp(pt.cpJKgK));
  const fit = fitMetalHeatCapacity(ts, cs, N_A);
  const nElectron = (SILVER_DENSITY / SILVER_MOLAR_MASS) * N_A;
  const gammaFreeMJ = freeElectronGamma(nElectron, 1) * 1000;
  const t2 = ts.map((t) => t * t);
  const cOverTmJ = ts.map((t, i) => (cs[i] / t) * 1000);
  return {
    t2,
    cOverTmJ,
    gammaFitMJ: fit.gamma * 1000,
    gammaSigmaMJ: fit.gammaSigma * 1000,
    betaMJ: fit.beta * 1000,
    thetaD: fit.debyeTemperature,
    gammaFreeMJ,
  };
})();

const TEXT = {
  en: {
    label:
      'Live figure: Bose–Einstein condensation in a box and the degenerate Fermi gas with low-temperature silver heat capacity.',
    keys: 'Keys: Left and Right arrows adjust T/T_c or T/T_F, S toggles NIST silver data, M switches mode.',
    modeLabel: 'Quantum gas regime',
    modeBec: 'Bose–Einstein condensate',
    modeFermi: 'Fermi gas',
    tTcSlider: 'Reduced temperature T / T_c',
    boxNLabel: 'Finite box particle count N',
    tTfSlider: 'Reduced temperature T / T_F',
    fermiPresetsLabel: 'Temperature presets',
    fermiPresets: {
      cold: 'Cold (0.01)',
      warm: 'Warm (0.15)',
      tf: 'T = T_F (1.0)',
    } satisfies Record<FermiPresetId, string>,
    showSilver: 'NIST silver C/T vs T²',
    xTTc: 'T / T_c',
    yN0: 'N₀ / N',
    xEpsTc: 'ε / (k_B T_c)',
    ySpec: 'g(ε) n_BE(ε)',
    satLabel: 'T = T_c',
    barN0: 'N₀',
    barNex: 'N_ex',
    xEpsEf: 'ε / ε_F',
    yDos: 'g(ε) / g(ε_F)',
    dosTotal: 'g(ε)',
    dosOcc: 'occupied',
    shellTag: 'μ ± k_B T',
    xTTf: 'T / T_F',
    yCv: 'C_V / (N k_B)',
    cvExact: 'Fermi exact',
    cvSomm: 'Sommerfeld',
    cvCl: 'Classical: 3/2',
    xSilver: 'T² (K²)',
    ySilver: 'C / T (mJ / mol·K²)',
    silverTitle: 'NIST Silver (1–6 K)',
    rTTc: 'T / T_c',
    rN0Ideal: 'N₀ / N (ideal)',
    rN0Finite: 'N₀ / N (box)',
    rPRatio: 'P / (n k_B T_c)',
    rCvBe: 'C_V / (N k_B)',
    rTTf: 'T / T_F',
    rMuEf: 'μ / ε_F',
    rCvFd: 'C_V / (N k_B)',
    rCvSomm: '(π²/2) T / T_F',
    rPFermi: 'P / P₀',
    describeBec: (t: number, n0Id: number, n0Fin: number, boxN: BoxSize, cv: number) =>
      `Bose–Einstein condensation mode at reduced temperature T/T_c = ${t.toFixed(2)}: ideal condensate fraction ${n0Id.toFixed(3)}, finite box N = ${boxN} fraction ${n0Fin.toFixed(3)}, heat capacity C_V/(N k_B) = ${cv.toFixed(3)}.`,
    describeFermi: (t: number, muEf: number, cv: number, showSilver: boolean) =>
      `Fermi gas mode at reduced temperature T/T_F = ${t.toFixed(2)}: μ/ε_F = ${fmtSigned(muEf)}, C_V/(N k_B) = ${cv.toFixed(3)}${showSilver ? '; showing NIST silver low-temperature C/T versus T².' : '.'}`,
  },
  he: {
    label:
      'איור חי: עיבוי בוז–איינשטיין בתיבה וגז פרמי–דיראק מנוון, כולל קיבול חום של כסף בטמפרטורות נמוכות.',
    keys: `במקלדת: חיצי שמאל וימין משנים את ${lri('T / T_c')} או ${lri('T / T_F')}, ${lri('S')} מציג או מסתיר נתוני כסף, ${lri('M')} מחליף מצב.`,
    modeLabel: 'משטר קוונטי',
    modeBec: 'עיבוי בוז–איינשטיין',
    modeFermi: 'גז פרמי–דיראק',
    tTcSlider: `טמפרטורה מצומצמת ${lri('T / T_c')}`,
    boxNLabel: `מספר חלקיקים בתיבה סופית ${lri('N')}`,
    tTfSlider: `טמפרטורה מצומצמת ${lri('T / T_F')}`,
    fermiPresetsLabel: 'נקודות טמפרטורה',
    fermiPresets: {
      cold: `קר (${lri('0.01')})`,
      warm: `חמים (${lri('0.15')})`,
      tf: `${lri('T = T_F')} (${lri('1.0')})`,
    } satisfies Record<FermiPresetId, string>,
    showSilver: `נתוני כסף ${lri('NIST')}`,
    xTTc: `טמפרטורה מצומצמת ${lri('T / T_c')}`,
    yN0: `שבר העיבוי ${lri('N₀ / N')}`,
    xEpsTc: `אנרגיה ${lri('ε / (k_B T_c)')}`,
    ySpec: lri('g(ε) n_BE(ε)'),
    satLabel: lri('T = T_c'),
    barN0: 'N₀',
    barNex: 'N_ex',
    xEpsEf: `אנרגיה ${lri('ε / ε_F')}`,
    yDos: lri('g(ε) / g(ε_F)'),
    dosTotal: lri('g(ε)'),
    dosOcc: 'מאוכלסים',
    shellTag: lri('μ ± k_B T'),
    xTTf: `טמפרטורה מצומצמת ${lri('T / T_F')}`,
    yCv: lri('C_V / (N k_B)'),
    cvExact: 'פרמי–דיראק מדויק',
    cvSomm: 'קירוב זומרפלד',
    cvCl: `קלאסי: ${lri('3/2')}`,
    xSilver: lri('T² (K²)'),
    ySilver: lri('C / T (mJ / mol·K²)'),
    silverTitle: `כסף ${lri('NIST (1–6 K)')}`,
    rTTc: lri('T / T_c'),
    rN0Ideal: `${lri('N₀ / N')} אידיאלי`,
    rN0Finite: `${lri('N₀ / N')} בתיבה`,
    rPRatio: lri('P / (n k_B T_c)'),
    rCvBe: lri('C_V / (N k_B)'),
    rTTf: lri('T / T_F'),
    rMuEf: lri('μ / ε_F'),
    rCvFd: lri('C_V / (N k_B)'),
    rCvSomm: lri('(π²/2) T / T_F'),
    rPFermi: lri('P / P₀'),
    describeBec: (t: number, n0Id: number, n0Fin: number, boxN: BoxSize, cv: number) =>
      `מצב עיבוי בוז–איינשטיין בטמפרטורה מצומצמת ${lri(`T/T_c = ${t.toFixed(2)}`)}: שבר עיבוי אידיאלי ${lri(n0Id.toFixed(3))}, בתיבה סופית ${lri(`N = ${boxN}`)} שבר ${lri(n0Fin.toFixed(3))}, קיבול חום ${lri(`C_V/(N k_B) = ${cv.toFixed(3)}`)}.`,
    describeFermi: (t: number, muEf: number, cv: number, showSilver: boolean) =>
      `מצב גז פרמי–דיראק בטמפרטורה מצומצמת ${lri(`T/T_F = ${t.toFixed(2)}`)}: ${lri(`μ/ε_F = ${fmtSigned(muEf)}`)}, ${lri(`C_V/(N k_B) = ${cv.toFixed(3)}`)}${showSilver ? `; מוצגים נתוני ${lri('NIST')} לכסף.` : '.'}`,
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

export default function QuantumCondensateFermi(props: QuantumCondensateFermiProps) {
  const figId = props.id ?? props.fig ?? 'fig-17-1b';
  const L = TEXT[props.lang];
  const dir = props.lang === 'he' ? 'rtl' : 'ltr';
  const narrow = useNarrow();

  const initMode: CondensateFermiMode = props.mode === 'fermi' ? 'fermi' : 'bec';
  const initTTc = clamp(props.tOverTc ?? 0.6, 0.05, 1.6);
  const initBoxN: BoxSize = normalizeBoxN(props.boxN);
  const initTTf = clamp(props.tOverTf ?? 0.15, 0.01, 1.5);
  const initSilver = props.showSilver ?? false;

  const [mode, setMode] = useState<CondensateFermiMode>(initMode);
  const [tOverTc, setTOverTc] = useState<number>(initTTc);
  const [boxN, setBoxN] = useState<BoxSize>(initBoxN);
  const [tOverTf, setTOverTf] = useState<number>(initTTf);
  const [showSilver, setShowSilver] = useState<boolean>(initSilver);
  const [live, setLive] = useState<string>('');

  // BEC observables
  const becDensity = ZETA_3_2 * tOverTc ** -1.5;
  const becGas = reducedQuantumGas(becDensity, 'be');
  const n0Ideal = condensateFraction(tOverTc, 1);
  const n0Finite = mode === 'bec' ? interpFiniteBox(boxN, tOverTc) : 0;
  const pOverNkTc = becGas.pressureRatio * tOverTc;
  const cvBe = becGas.cvOverNkB;

  // Fermi observables
  const fermi = fermiGasAtReducedT(tOverTf);
  const cvSomm = electronicHeatCapacity(tOverTf, 1, 1) / K_B;

  useEffect(
    () =>
      subscribeSteps(figId, (st) => {
        if (st.mode === 'bec' || st.mode === 'fermi') setMode(st.mode);
        if (typeof st.tOverTc === 'number' && Number.isFinite(st.tOverTc)) {
          setTOverTc(clamp(Math.round(st.tOverTc * 20) / 20, 0.05, 1.6));
        }
        if (typeof st.boxN === 'number' && Number.isFinite(st.boxN)) {
          setBoxN(normalizeBoxN(st.boxN));
        }
        if (typeof st.tOverTf === 'number' && Number.isFinite(st.tOverTf)) {
          setTOverTf(clamp(Math.round(st.tOverTf * 100) / 100, 0.01, 1.5));
        }
        if (typeof st.showSilver === 'boolean') setShowSilver(st.showSilver);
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

    if (mode === 'bec') {
      // ---- Left panel: N_0/N vs T/T_c (ideal + finite box curves)
      const leftBox = insetBox(leftOuter, { l: 54, r: 14, t: 30, b: 44 });
      const leftPlot = makePlot(
        leftBox,
        { min: 0, max: 1.6, label: L.xTTc, ticks: [0, 0.4, 0.8, 1.0, 1.2, 1.6], format: (v) => v.toFixed(1) },
        { min: 0, max: 1.08, label: L.yN0, ticks: [0, 0.2, 0.4, 0.6, 0.8, 1.0], format: (v) => v.toFixed(1) },
      );
      drawAxes(ctx, leftPlot, p, { dir });

      // Dotted T = T_c guide
      const xTc = leftPlot.px(1);
      ctx.save();
      ctx.strokeStyle = withAlpha(p.ink2, 0.45);
      ctx.lineWidth = 1.2;
      ctx.setLineDash([2, 4]);
      ctx.beginPath();
      ctx.moveTo(xTc, leftBox.y);
      ctx.lineTo(xTc, leftBox.y + leftBox.h);
      ctx.stroke();
      ctx.restore();

      // Finite-box curves: always draw N = 10^3 reference (dashed grey if another N is selected)
      const curve1k = getFiniteBoxCurve(1000);
      if (boxN !== 1000) {
        drawClippedSeries(ctx, leftPlot, BEC_T_GRID, curve1k, withAlpha(p.ink2, 0.75), 1.5, [5, 4]);
      }
      const curveSel = getFiniteBoxCurve(boxN);
      drawClippedSeries(ctx, leftPlot, BEC_T_GRID, curveSel, p.cold, 2.2);

      // Ideal thermodynamic-limit curve
      drawCurve(ctx, leftPlot, (t) => condensateFraction(t, 1), { color: p.ink, width: 2.3, samples: 160 });

      // Live vertical marker + dots at tOverTc
      const xCur = leftPlot.px(tOverTc);
      ctx.save();
      ctx.strokeStyle = withAlpha(p.energy, 0.85);
      ctx.lineWidth = 1.4;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(xCur, leftBox.y);
      ctx.lineTo(xCur, leftBox.y + leftBox.h);
      ctx.stroke();
      ctx.setLineDash([]);

      const dotAt = (yVal: number, color: string) => {
        const sy = leftPlot.py(yVal);
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(xCur, sy, 4.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = p.paper;
        ctx.lineWidth = 1.5;
        ctx.stroke();
      };
      dotAt(n0Ideal, p.ink);
      dotAt(n0Finite, p.cold);
      ctx.restore();

      // Top legend on left panel
      ctx.save();
      ctx.font = `600 11px ${p.fontUi}`;
      ctx.direction = 'ltr';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      const ly = leftBox.y - 14;
      ctx.fillStyle = p.ink;
      ctx.fillText('— N→∞', leftBox.x + 2, ly);
      ctx.fillStyle = p.cold;
      ctx.fillText(`— N=${formatBoxLabel(boxN)}`, leftBox.x + 62, ly);
      if (boxN !== 1000) {
        ctx.fillStyle = p.ink2;
        ctx.fillText('-- N=10³', leftBox.x + 132, ly);
      }
      ctx.restore();

      // ---- Right panel: Excited-particle spectrum g(ε) n_BE(ε) + inset stacked condensate bar
      const barReserve = 48;
      const rightBox = insetBox(rightOuter, { l: 54, r: barReserve + 14, t: 30, b: 44 });
      const rightPlot = makePlot(
        rightBox,
        { min: 0, max: 4, label: L.xEpsTc, ticks: [0, 1, 2, 3, 4], format: (v) => String(v) },
        { min: 0, max: 2.2, label: L.ySpec, ticks: [0, 0.5, 1.0, 1.5, 2.0], format: (v) => v.toFixed(1) },
      );
      drawAxes(ctx, rightPlot, p, { dir });

      // Saturation envelope at T = T_c (η = 0, t = 1)
      const satYs = BEC_EPS_GRID.map((u) => BEC_NORM * Math.sqrt(u) * occupation(u * K_B, 0, 1, 'be'));
      drawClippedSeries(ctx, rightPlot, BEC_EPS_GRID, satYs, withAlpha(p.ink2, 0.65), 1.4, [4, 4]);

      // Current excited spectrum at tOverTc
      const curYs = BEC_EPS_GRID.map((u) => {
        const x = u / tOverTc - becGas.eta;
        if (x <= 1e-6) return NaN;
        return BEC_NORM * Math.sqrt(u) * occupation(u * K_B, becGas.eta * tOverTc * K_B, tOverTc, 'be');
      });

      // Shaded area under excited spectrum
      ctx.save();
      ctx.beginPath();
      ctx.rect(rightBox.x, rightBox.y, rightBox.w, rightBox.h);
      ctx.clip();
      ctx.fillStyle = withAlpha(p.cold, 0.22);
      ctx.beginPath();
      let started = false;
      let firstSx = rightBox.x;
      let lastSx = rightBox.x;
      for (let i = 0; i < BEC_EPS_GRID.length; i++) {
        const yv = curYs[i];
        if (!Number.isFinite(yv)) continue;
        const sx = rightPlot.px(BEC_EPS_GRID[i]);
        const sy = rightPlot.py(Math.min(yv, 2.5));
        if (!started) {
          firstSx = sx;
          ctx.moveTo(sx, rightPlot.py(0));
          ctx.lineTo(sx, sy);
          started = true;
        } else {
          ctx.lineTo(sx, sy);
        }
        lastSx = sx;
      }
      if (started) {
        ctx.lineTo(lastSx, rightPlot.py(0));
        ctx.lineTo(firstSx, rightPlot.py(0));
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();

      drawClippedSeries(ctx, rightPlot, BEC_EPS_GRID, curYs, p.cold, 2.3);

      // Legend for saturation envelope
      ctx.save();
      ctx.font = `600 11px ${p.fontUi}`;
      ctx.direction = 'ltr';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = p.ink2;
      ctx.fillText(`-- ${L.satLabel}`, rightBox.x + 6, rightBox.y - 14);
      ctx.restore();

      // Inset stacked bar on the right edge: N_0/N (dark blue) vs N_ex/N (light blue)
      const barW = 24;
      const barX = rightBox.x + rightBox.w + 16;
      const barY = rightBox.y;
      const barH = rightBox.h;
      const hCond = clamp(n0Ideal, 0, 1) * barH;
      const hExc = barH - hCond;

      ctx.save();
      // Excited fraction (top, light blue)
      if (hExc > 0.5) {
        ctx.fillStyle = withAlpha(p.cold, 0.28);
        ctx.fillRect(barX, barY, barW, hExc);
      }
      // Condensate fraction (bottom, dark blue)
      if (hCond > 0.5) {
        ctx.fillStyle = p.cold;
        ctx.fillRect(barX, barY + hExc, barW, hCond);
      }
      ctx.strokeStyle = p.ink2;
      ctx.lineWidth = 1.2;
      ctx.strokeRect(barX, barY, barW, barH);

      // Labels on stacked bar
      ctx.font = `600 10px ${p.fontUi}`;
      ctx.direction = 'ltr';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillStyle = p.ink2;
      ctx.fillText(L.barNex, barX + barW / 2, barY - 4);
      ctx.textBaseline = 'top';
      ctx.fillStyle = p.cold;
      ctx.fillText(L.barN0, barX + barW / 2, barY + barH + 5);

      if (hCond >= 22) {
        ctx.textBaseline = 'middle';
        ctx.fillStyle = p.paper;
        ctx.fillText(`${Math.round(n0Ideal * 100)}%`, barX + barW / 2, barY + hExc + hCond / 2);
      }
      ctx.restore();
    } else {
      // ---- Mode 'fermi'
      // Left panel: g(ε)/g(ε_F) = √(ε/ε_F) and occupied states g(ε) n_FD(ε) vs ε/ε_F
      const leftBox = insetBox(leftOuter, { l: 54, r: 14, t: 30, b: 44 });
      const leftPlot = makePlot(
        leftBox,
        { min: 0, max: 2.2, label: L.xEpsEf, ticks: [0, 0.5, 1.0, 1.5, 2.0], format: (v) => v.toFixed(1) },
        { min: 0, max: 1.65, label: L.yDos, ticks: [0, 0.5, 1.0, 1.5], format: (v) => v.toFixed(1) },
      );
      drawAxes(ctx, leftPlot, p, { dir });

      // Amber thermal active shell [μ − k_B T, μ + k_B T]
      const shellLo = clamp(fermi.muOverEf - tOverTf, 0, 2.2);
      const shellHi = clamp(fermi.muOverEf + tOverTf, 0, 2.2);
      if (shellHi > shellLo) {
        const sx0 = leftPlot.px(shellLo);
        const sx1 = leftPlot.px(shellHi);
        ctx.save();
        ctx.fillStyle = withAlpha(p.energy, 0.17);
        ctx.fillRect(sx0, leftBox.y, sx1 - sx0, leftBox.h);
        ctx.strokeStyle = withAlpha(p.energy, 0.55);
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(sx0, leftBox.y);
        ctx.lineTo(sx0, leftBox.y + leftBox.h);
        ctx.moveTo(sx1, leftBox.y);
        ctx.lineTo(sx1, leftBox.y + leftBox.h);
        ctx.stroke();
        ctx.restore();
      }

      // Build dense sample grid around μ/ε_F for crisp sharp Fermi step at low T
      const uPts: number[] = [];
      for (let i = 0; i <= 220; i++) uPts.push((2.2 * i) / 220);
      for (let i = -24; i <= 24; i++) {
        const u = fermi.muOverEf + (i / 24) * Math.max(0.06, 4 * tOverTf);
        if (u > 0 && u < 2.2) uPts.push(u);
      }
      uPts.sort((a, b) => a - b);

      const occYs = uPts.map((u) => Math.sqrt(u) * occupation(u * K_B, fermi.muOverEf * K_B, tOverTf, 'fd'));

      // Filled occupied states
      ctx.save();
      ctx.beginPath();
      ctx.rect(leftBox.x, leftBox.y, leftBox.w, leftBox.h);
      ctx.clip();
      ctx.fillStyle = withAlpha(p.cold, 0.3);
      ctx.beginPath();
      ctx.moveTo(leftPlot.px(uPts[0]), leftPlot.py(0));
      for (let i = 0; i < uPts.length; i++) {
        ctx.lineTo(leftPlot.px(uPts[i]), leftPlot.py(occYs[i]));
      }
      ctx.lineTo(leftPlot.px(uPts[uPts.length - 1]), leftPlot.py(0));
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      // Total DOS g(ε) = √(ε/ε_F)
      drawCurve(ctx, leftPlot, (u) => Math.sqrt(Math.max(0, u)), { color: p.ink2, width: 1.7, samples: 140 });
      // Occupied curve outline
      drawClippedSeries(ctx, leftPlot, uPts, occYs, p.cold, 2.2);

      // Vertical dashed line at ε/ε_F = 1
      const xEf = leftPlot.px(1);
      ctx.save();
      ctx.strokeStyle = withAlpha(p.ink2, 0.75);
      ctx.lineWidth = 1.4;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(xEf, leftBox.y);
      ctx.lineTo(xEf, leftBox.y + leftBox.h);
      ctx.stroke();
      ctx.restore();

      // Amber triangle marker at μ(T)/ε_F
      ctx.save();
      ctx.fillStyle = p.energy;
      ctx.strokeStyle = p.ink;
      ctx.lineWidth = 1;
      const baseY = leftBox.y + leftBox.h;
      if (fermi.muOverEf >= 0 && fermi.muOverEf <= 2.2) {
        const mx = leftPlot.px(fermi.muOverEf);
        ctx.beginPath();
        ctx.moveTo(mx, baseY - 10);
        ctx.lineTo(mx - 6, baseY);
        ctx.lineTo(mx + 6, baseY);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.font = `700 11px ${p.fontUi}`;
        ctx.direction = 'ltr';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.fillStyle = p.energy;
        ctx.fillText('μ', mx, baseY - 12);
      } else {
        // μ < 0 at high T/T_F: left-pointing amber triangle at x = 0
        const mx = leftBox.x;
        ctx.beginPath();
        ctx.moveTo(mx + 2, baseY - 10);
        ctx.lineTo(mx + 12, baseY - 15);
        ctx.lineTo(mx + 12, baseY - 5);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.font = `700 10.5px ${p.fontUi}`;
        ctx.direction = 'ltr';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = p.energy;
        ctx.fillText('μ < 0', mx + 15, baseY - 10);
      }
      ctx.restore();

      // Legend on left panel (measured widths so EN and HE labels never collide)
      ctx.save();
      ctx.font = `600 11px ${p.fontUi}`;
      ctx.direction = dir;
      ctx.textAlign = dir === 'rtl' ? 'right' : 'left';
      ctx.textBaseline = 'middle';
      const ly = leftBox.y - 14;
      const items = [
        { text: `— ${L.dosTotal}`, color: p.ink2 },
        { text: `■ ${L.dosOcc}`, color: p.cold },
        { text: `▪ ${L.shellTag}`, color: p.energy },
      ];
      let cx = dir === 'rtl' ? leftBox.x + leftBox.w - 2 : leftBox.x + 2;
      for (const it of items) {
        ctx.fillStyle = it.color;
        ctx.fillText(it.text, cx, ly);
        const step = ctx.measureText(it.text).width + 12;
        cx += dir === 'rtl' ? -step : step;
      }
      ctx.restore();

      // ---- Right panel: either Fermi C_V log-log OR NIST Silver C/T vs T^2
      if (!showSilver) {
        const rightBox = insetBox(rightOuter, { l: 56, r: 14, t: 30, b: 44 });
        const rightPlot = makePlot(
          rightBox,
          {
            min: 0.01,
            max: 2.0,
            scale: 'log',
            label: L.xTTf,
            ticks: [0.01, 0.1, 1],
            format: (v) => (v === 0.01 ? '0.01' : v === 0.1 ? '0.1' : '1'),
          },
          {
            min: 0.03,
            max: 2.5,
            scale: 'log',
            label: L.yCv,
            ticks: [0.05, 0.1, 0.5, 1, 2],
            format: (v) => String(v),
          },
        );
        drawAxes(ctx, rightPlot, p, { dir });

        // Classical 3/2 line (dotted)
        drawCurve(ctx, rightPlot, () => 1.5, { color: p.ink2, width: 1.5, dash: [2, 4], samples: 2 });
        // Sommerfeld linear law (π²/2)(T/T_F) (dashed red)
        drawCurve(ctx, rightPlot, (t) => 0.5 * Math.PI * Math.PI * t, {
          color: p.hot,
          width: 1.7,
          dash: [6, 4],
          samples: 80,
        });
        // Exact Fermi C_V curve (solid blue)
        drawClippedSeries(ctx, rightPlot, FERMI_CV_CURVE.ts, FERMI_CV_CURVE.cvs, p.cold, 2.3);

        // Live amber dot at current (tOverTf, fermi.cvOverNkB)
        const sx = rightPlot.px(tOverTf);
        const sy = rightPlot.py(fermi.cvOverNkB);
        ctx.save();
        ctx.strokeStyle = withAlpha(p.energy, 0.7);
        ctx.lineWidth = 1.2;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(sx, rightBox.y + rightBox.h);
        ctx.lineTo(sx, sy);
        ctx.lineTo(rightBox.x, sy);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = p.energy;
        ctx.beginPath();
        ctx.arc(sx, sy, 5.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = p.ink;
        ctx.lineWidth = 1.3;
        ctx.stroke();
        ctx.restore();

        // Direct curve annotations
        ctx.save();
        ctx.font = `600 10.5px ${p.fontUi}`;
        ctx.direction = dir;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'bottom';
        ctx.fillStyle = p.ink2;
        ctx.fillText(L.cvCl, rightPlot.px(0.015), rightPlot.py(1.5) - 4);
        ctx.fillStyle = p.hot;
        ctx.fillText(L.cvSomm, rightPlot.px(0.025), rightPlot.py(0.32));
        ctx.fillStyle = p.cold;
        ctx.fillText(L.cvExact, rightPlot.px(0.28), rightPlot.py(0.68));
        ctx.restore();
      } else {
        // NIST Silver low-T C/T vs T^2
        const rightBox = insetBox(rightOuter, { l: 56, r: 16, t: 30, b: 44 });
        const rightPlot = makePlot(
          rightBox,
          { min: 0, max: 38, label: L.xSilver, ticks: [0, 10, 20, 30], format: (v) => String(v) },
          { min: 0, max: 7.5, label: L.ySilver, ticks: [0, 2, 4, 6], format: (v) => String(v) },
        );
        drawAxes(ctx, rightPlot, p, { dir });

        // Least-squares fit line
        drawCurve(
          ctx,
          rightPlot,
          (t2) => SILVER_ANALYSIS.gammaFitMJ + SILVER_ANALYSIS.betaMJ * t2,
          { color: p.cold, width: 2.1, samples: 2 },
        );

        // 6 NIST silver data points
        ctx.save();
        for (let i = 0; i < SILVER_ANALYSIS.t2.length; i++) {
          const sx = rightPlot.px(SILVER_ANALYSIS.t2[i]);
          const sy = rightPlot.py(SILVER_ANALYSIS.cOverTmJ[i]);
          ctx.fillStyle = p.ink;
          ctx.beginPath();
          ctx.arc(sx, sy, 4.2, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = p.paper;
          ctx.lineWidth = 1.4;
          ctx.stroke();
        }

        // Red diamond on y-axis at free-electron γ_free = 0.643 mJ/(mol·K²)
        const dx = rightPlot.px(0);
        const dy = rightPlot.py(SILVER_ANALYSIS.gammaFreeMJ);
        const r = 6;
        ctx.fillStyle = p.hot;
        ctx.strokeStyle = p.paper;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(dx, dy - r);
        ctx.lineTo(dx + r, dy);
        ctx.lineTo(dx, dy + r);
        ctx.lineTo(dx - r, dy);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Title and fit summary (LTR formulas, cleanly readable)
        ctx.font = `600 11.5px ${p.fontUi}`;
        ctx.direction = dir;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.fillStyle = p.ink;
        ctx.fillText(L.silverTitle, rightBox.x + rightBox.w / 2, rightBox.y - 8);

        ctx.font = `600 10.5px ${p.fontUi}`;
        ctx.direction = 'ltr';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillStyle = p.cold;
        ctx.fillText(
          `γ_fit = ${SILVER_ANALYSIS.gammaFitMJ.toFixed(3)} ± ${SILVER_ANALYSIS.gammaSigmaMJ.toFixed(3)} mJ/(mol·K²)`,
          rightBox.x + 10,
          rightBox.y + 8,
        );
        ctx.fillStyle = p.hot;
        ctx.fillText(
          `◆ γ_free = ${SILVER_ANALYSIS.gammaFreeMJ.toFixed(3)} mJ/(mol·K²)`,
          rightBox.x + 10,
          rightBox.y + 24,
        );
        ctx.fillStyle = p.ink2;
        ctx.fillText(`θ_D = ${SILVER_ANALYSIS.thetaD.toFixed(1)} K`, rightBox.x + 10, rightBox.y + 40);
        ctx.restore();
      }
    }
  };

  const { canvasRef, invalidate } = useFigureCanvas(draw, { worldWidth: 1, worldHeight: 1, animate: false });

  useEffect(() => {
    invalidate();
  }, [mode, tOverTc, boxN, tOverTf, showSilver, narrow, props.lang, invalidate]);

  const announce = (
    nextMode: CondensateFermiMode,
    nextTTc: number,
    nextBoxN: BoxSize,
    nextTTf: number,
    nextSilver: boolean,
  ) => {
    if (nextMode === 'bec') {
      const d = ZETA_3_2 * nextTTc ** -1.5;
      const g = reducedQuantumGas(d, 'be');
      setLive(L.describeBec(nextTTc, condensateFraction(nextTTc, 1), interpFiniteBox(nextBoxN, nextTTc), nextBoxN, g.cvOverNkB));
    } else {
      const f = fermiGasAtReducedT(nextTTf);
      setLive(L.describeFermi(nextTTf, f.muOverEf, f.cvOverNkB, nextSilver));
    }
  };

  const selectMode = (next: CondensateFermiMode) => {
    setMode(next);
    announce(next, tOverTc, boxN, tOverTf, showSilver);
  };

  const updateTTc = (next: number) => {
    const clamped = clamp(Math.round(next * 20) / 20, 0.05, 1.6);
    setTOverTc(clamped);
    announce(mode, clamped, boxN, tOverTf, showSilver);
  };

  const selectBoxN = (next: BoxSize) => {
    setBoxN(next);
    announce(mode, tOverTc, next, tOverTf, showSilver);
  };

  const updateTTf = (next: number) => {
    const clamped = clamp(Math.round(next * 100) / 100, 0.01, 1.5);
    setTOverTf(clamped);
    announce(mode, tOverTc, boxN, clamped, showSilver);
  };

  const toggleSilver = () => {
    const next = !showSilver;
    setShowSilver(next);
    announce(mode, tOverTc, boxN, tOverTf, next);
  };

  const onReset = () => {
    setMode(initMode);
    setTOverTc(initTTc);
    setBoxN(initBoxN);
    setTOverTf(initTTf);
    setShowSilver(initSilver);
    announce(initMode, initTTc, initBoxN, initTTf, initSilver);
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'ArrowRight') {
      if (mode === 'bec') updateTTc(tOverTc + 0.05);
      else updateTTf(tOverTf + (tOverTf < 0.1 ? 0.01 : 0.05));
    } else if (e.key === 'ArrowLeft') {
      if (mode === 'bec') updateTTc(tOverTc - 0.05);
      else updateTTf(tOverTf - (tOverTf <= 0.1 ? 0.01 : 0.05));
    } else if (e.key === 's' || e.key === 'S') {
      toggleSilver();
    } else if (e.key === 'm' || e.key === 'M') {
      selectMode(mode === 'bec' ? 'fermi' : 'bec');
    } else {
      return;
    }
    e.preventDefault();
  };

  const currentSummary =
    mode === 'bec'
      ? L.describeBec(tOverTc, n0Ideal, n0Finite, boxN, cvBe)
      : L.describeFermi(tOverTf, fermi.muOverEf, fermi.cvOverNkB, showSilver);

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
        mode === 'bec' ? (
          <span class="gas-readout">
            <span>
              {L.rTTc}:{' '}
              <b class="q" dir="ltr" data-readout="t-tc">
                {tOverTc.toFixed(2)}
              </b>
            </span>
            <span>
              {L.rN0Ideal}:{' '}
              <b class="q" dir="ltr" data-readout="n0-ideal">
                {n0Ideal.toFixed(3)}
              </b>
            </span>
            <span>
              {L.rN0Finite}:{' '}
              <b class="q" dir="ltr" data-readout="n0-finite">
                {n0Finite.toFixed(3)}
              </b>
            </span>
            <span>
              {L.rPRatio}:{' '}
              <b class="q" dir="ltr" data-readout="p-ratio">
                {pOverNkTc.toFixed(4)}
              </b>
            </span>
            <span>
              {L.rCvBe}:{' '}
              <b class="q" dir="ltr" data-readout="cv-be">
                {cvBe.toFixed(3)}
              </b>
            </span>
          </span>
        ) : (
          <span class="gas-readout">
            <span>
              {L.rTTf}:{' '}
              <b class="q" dir="ltr" data-readout="t-tf">
                {tOverTf.toFixed(2)}
              </b>
            </span>
            <span>
              {L.rMuEf}:{' '}
              <b class="q" dir="ltr" data-readout="mu-ef">
                {fmtSigned(fermi.muOverEf, 3)}
              </b>
            </span>
            <span>
              {L.rCvFd}:{' '}
              <b class="q" dir="ltr" data-readout="cv-fd">
                {fermi.cvOverNkB.toFixed(3)}
              </b>
            </span>
            <span>
              {L.rCvSomm}:{' '}
              <b class="q" dir="ltr" data-readout="cv-somm">
                {cvSomm.toFixed(3)}
              </b>
            </span>
            <span>
              {L.rPFermi}:{' '}
              <b class="q" dir="ltr" data-readout="p-fermi">
                {fermi.pressureOverP0.toFixed(3)}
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
              class={`toggle ${mode === 'bec' ? 'on' : ''}`}
              aria-pressed={mode === 'bec'}
              data-mode="bec"
              onClick={() => selectMode('bec')}
            >
              {L.modeBec}
            </button>
            <button
              type="button"
              class={`toggle ${mode === 'fermi' ? 'on' : ''}`}
              aria-pressed={mode === 'fermi'}
              data-mode="fermi"
              onClick={() => selectMode('fermi')}
            >
              {L.modeFermi}
            </button>
          </div>

          {mode === 'bec' ? (
            <>
              <label class="slider">
                <span class="slider-label">{L.tTcSlider}</span>
                <input
                  type="range"
                  dir="ltr"
                  min={0.05}
                  max={1.6}
                  step={0.05}
                  value={tOverTc}
                  aria-valuetext={tOverTc.toFixed(2)}
                  data-control="t-tc"
                  onInput={(e) => updateTTc(Number((e.target as HTMLInputElement).value))}
                />
                <output class="q" dir="ltr">
                  {tOverTc.toFixed(2)}
                </output>
              </label>

              <div class="group" role="group" aria-label={L.boxNLabel}>
                {BOX_SIZES.map((n) => (
                  <button
                    key={n}
                    type="button"
                    class={`toggle ${boxN === n ? 'on' : ''}`}
                    aria-pressed={boxN === n}
                    data-box-n={String(n)}
                    onClick={() => selectBoxN(n)}
                  >
                    <bdi dir="ltr">N = {formatBoxLabel(n)}</bdi>
                  </button>
                ))}
              </div>
            </>
          ) : (
            <>
              <label class="slider">
                <span class="slider-label">{L.tTfSlider}</span>
                <input
                  type="range"
                  dir="ltr"
                  min={0.01}
                  max={1.5}
                  step={0.01}
                  value={tOverTf}
                  aria-valuetext={tOverTf.toFixed(2)}
                  data-control="t-tf"
                  onInput={(e) => updateTTf(Number((e.target as HTMLInputElement).value))}
                />
                <output class="q" dir="ltr">
                  {tOverTf.toFixed(2)}
                </output>
              </label>

              <div class="group" role="group" aria-label={L.fermiPresetsLabel}>
                {FERMI_PRESETS.map((pr) => {
                  const active = Math.abs(tOverTf - pr.value) < 0.006;
                  return (
                    <button
                      key={pr.id}
                      type="button"
                      class={`toggle ${active ? 'on' : ''}`}
                      aria-pressed={active}
                      data-preset={pr.id}
                      onClick={() => updateTTf(pr.value)}
                    >
                      {L.fermiPresets[pr.id]}
                    </button>
                  );
                })}
                <button
                  type="button"
                  class={`toggle ${showSilver ? 'on' : ''}`}
                  aria-pressed={showSilver}
                  data-control="show-silver"
                  onClick={toggleSilver}
                >
                  {L.showSilver}
                </button>
              </div>
            </>
          )}
        </>
      }
    />
  );
}
