/**
 * Diffusion and Green–Kubo (lesson 18.1, figure fig-18-1a):
 *
 * - `mode: 'walkers'`: 1,600 persistent ±1 random walkers (persistence q ∈ [0, 0.95], 400 steps).
 *   Left panel: lattice-aware histogram of walker positions at step t on a fixed span for the chosen q,
 *   overlaid with the un-fitted diffusion Green's function (4 π D_exact t)^(-1/2) exp(-x²/(4 D_exact t)).
 *   Right panel (`rightView: 'msd'`): log-log mean squared displacement ⟨x²(t)⟩ showing the ballistic t²
 *   to diffusive 2 D_exact t crossover with a live marker at step t.
 *   Right panel (`rightView: 'gk'`): running Green–Kubo integral D(K)/D_exact against cut-off lag K,
 *   contrasting the converged integral (1.0) with the naive independent-step formula ℓ²/(2 τ D_exact).
 *
 * - `mode: 'fronts'`: diffusive step-profile dye front (1/2) erfc(x / (2 √(D t))) (D = 1) vs steady
 *   ballistic propagation. Left: concentration profile at t with quarter-strength diffusive front
 *   x_diff = 0.95387 √t and steady front x_steady = 0.95387 t. Right: front positions vs t ∈ [0, 9]
 *   with guides at t = 1, 4, 9.
 *
 * Steps may set { mode, persistence, stepT, rightView, frontT }.
 */

import { useEffect, useMemo, useState } from 'preact/hooks';
import type { Lang } from '~/i18n';
import { uniform } from '../physics/kinetics';
import { walkerHistogram } from '../physics/sampling';
import {
  dFromMsd,
  dFromVacf,
  diffusionGreensFunction,
  greenKuboRunning,
  msd,
  persistentWalkD,
  persistentWalkMsd,
  stepProfile,
  velocityAutocorrelation,
  walkerTrajectories,
  walkerVelocities,
  type Estimate,
} from '../physics/transport';
import { subscribeSteps } from '~/ui/steps';
import { useFigureCanvas, type FrameInfo, type Palette } from './core/canvas';
import { withAlpha } from './core/ink';
import { drawAxes, drawCurve, drawMarker, insetBox, makePlot, niceTicks, type Box } from './core/plot';
import SimShell, { Slider, Toggle } from './core/SimShell';
import { useNarrow } from './core/useNarrow';

export type DiffusionMode = 'walkers' | 'fronts';
export type RightView = 'msd' | 'gk';

export interface DiffusionGreenKuboProps {
  id: string;
  lang: Lang;
  mode?: DiffusionMode;
  persistence?: number;
  stepT?: number;
  rightView?: RightView;
  frontT?: number;
}

const N_WALKERS = 1600;
const N_STEPS = 400;
const STEP_LENGTH = 1;
const DT = 1;
const MAX_LAG = 80;
const SEED = 1801;
const FRONT_C = 0.95387;
const Q_PRESETS = [0, 0.5, 0.9, 0.95] as const;
const FRONT_PRESETS = [1, 4, 9] as const;

const MINUS = '−';
const lri = (s: string) => `\u2066${s}\u2069`;
const signed = (s: string) => s.replace('-', MINUS);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

const cleanMode = (v: unknown, fallback: DiffusionMode): DiffusionMode => (v === 'walkers' || v === 'fronts' ? v : fallback);
const cleanRightView = (v: unknown, fallback: RightView): RightView => (v === 'msd' || v === 'gk' ? v : fallback);
const cleanQ = (v: unknown, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.round(clamp(v, 0, 0.95) * 20) / 20 : fallback;
const cleanStepT = (v: unknown, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.round(clamp(v, 10, 400) / 10) * 10 : fallback;
const cleanFrontT = (v: unknown, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.round(clamp(v, 0.25, 9) * 4) / 4 : fallback;

function formatEstimate(est: Estimate): string {
  const { value, error } = est;
  if (!(error > 0) || !Number.isFinite(error)) return signed(value.toFixed(2));
  const dec = Math.min(4, Math.max(0, 1 - Math.floor(Math.log10(error))));
  return `${signed(value.toFixed(dec))} ± ${error.toFixed(dec)}`;
}

const fmtNum = (v: number, d = 2) => signed(Number(v.toFixed(d)).toString());

interface WalkRun {
  persistence: number;
  trajectories: Float64Array;
  msdCurve: Float64Array;
  vacf: Float64Array;
  gkRunning: Float64Array;
  dMsd: Estimate;
  dGk: Estimate;
  dExact: number;
  maxSpan: number;
}

const walkCache = new Map<number, WalkRun>();

function getWalkRun(persistence: number): WalkRun {
  const q = cleanQ(persistence, 0);
  const hit = walkCache.get(q);
  if (hit) return hit;

  const trajectories = walkerTrajectories(N_WALKERS, N_STEPS, STEP_LENGTH, uniform(SEED), q);
  const velocities = walkerVelocities(trajectories, N_WALKERS, DT);
  const msdCurve = msd(trajectories, N_WALKERS);
  const vacf = velocityAutocorrelation(velocities, N_WALKERS, MAX_LAG);
  const gkRunning = greenKuboRunning(vacf, DT);
  const dMsd = dFromMsd(trajectories, N_WALKERS, DT, 0.25);
  const dGk = dFromVacf(velocities, N_WALKERS, DT, MAX_LAG);
  const dExact = persistentWalkD(STEP_LENGTH, DT, q);
  const sigmaEnd = Math.sqrt(persistentWalkMsd(N_STEPS, STEP_LENGTH, q));
  const maxSpan = Math.max(40, Math.ceil((3.2 * sigmaEnd) / 10) * 10);

  const run: WalkRun = { persistence: q, trajectories, msdCurve, vacf, gkRunning, dMsd, dGk, dExact, maxSpan };
  walkCache.set(q, run);
  return run;
}

function extractPositions(trajectories: Float64Array, stepT: number): Float64Array {
  const cols = N_STEPS + 1;
  const out = new Float64Array(N_WALKERS);
  for (let w = 0; w < N_WALKERS; w++) out[w] = trajectories[w * cols + stepT];
  return out;
}

const TEXT = {
  en: {
    label: 'Live figure: persistent random walk spreading, ballistic-to-diffusive MSD crossover, Green–Kubo velocity autocorrelation integral, and diffusive versus steady front advance.',
    keys: 'Keys: left and right arrows adjust time, up and down arrows adjust persistence, g toggles MSD or Green–Kubo, f toggles walkers or fronts.',
    modeGroup: 'view mode',
    modeWalkers: 'Walkers & Green–Kubo',
    modeFronts: 'Diffusive vs steady front',
    rightGroup: 'right panel',
    viewMsd: 'MSD crossover',
    viewGk: 'Green–Kubo integral',
    qPresets: 'persistence presets',
    frontPresets: 'time presets',
    qSlider: 'persistence q',
    stepSlider: 'step t',
    frontSlider: 'time t',
    // Readout labels
    rQ: 'persistence q',
    rDExact: 'exact D',
    rDMsd: 'D (MSD)',
    rDGk: 'D (Green–Kubo)',
    rMsd: '⟨x²(t)⟩',
    rFrontT: 'time t',
    rXDiff: 'diffusive front',
    rXSteady: 'steady front',
    rRatio: 'steady / diffusive',
    // Axes
    xPos: 'position x',
    yDens: 'density P(x, t)',
    xStep: 'step t',
    yMsd: 'mean squared displacement ⟨x²⟩',
    xLag: 'cut-off lag K',
    yGk: 'running integral D(K) / D_exact',
    xFront: 'distance x',
    yConc: 'concentration c / c₀',
    xTime: 'time t',
    yFrontPos: 'front position x',
    // Legends
    legHist: 'walkers',
    legGreen: 'Green’s function',
    legMsd: 'simulated ⟨x²⟩',
    legBallistic: 'ballistic t²',
    legDiffusive: 'diffusive 2Dt',
    legGk: 'Green–Kubo D(K)',
    legExact: 'exact = 1',
    legNaive: 'naive ℓ²/(2τ)',
    legConc: 'dye c(x, t)',
    legDiffFront: 'diffusive √t',
    legSteadyFront: 'steady t',
    describeWalkers: (q: number, t: number, dExact: number, msdVal: number) =>
      `Walkers mode: persistence q = ${q}, step t = ${t}, exact D = ${dExact.toFixed(2)}, MSD = ${msdVal.toFixed(1)}.`,
    describeFronts: (t: number, xDiff: number, xSteady: number) =>
      `Fronts mode: time t = ${t}, diffusive front at ${xDiff.toFixed(2)}, steady front at ${xSteady.toFixed(2)}.`,
  },
  he: {
    label: 'איור חי: התפשטות של הלכים אקראיים מתמידים, מעבר מבליסטי לדיפוזיבי בהעתק הריבועי הממוצע, אינטגרל גרין–קובו של המתאם העצמי של המהירות, והתקדמות חזית דיפוזיבית לעומת חזית במהירות קבועה.',
    keys: `במקלדת: חיצי ימין ושמאל משנים את הזמן, חיצי מעלה ומטה משנים את ההתמדה, ${lri('g')} מחליף בין העתק ריבועי ממוצע לגרין–קובו, ${lri('f')} מחליף בין הלכים לחזיתות.`,
    modeGroup: 'מצב תצוגה',
    modeWalkers: 'הלכים וגרין–קובו',
    modeFronts: 'התקדמות החזית',
    rightGroup: 'לוח ימני',
    viewMsd: 'העתק ריבועי ממוצע',
    viewGk: 'אינטגרל גרין–קובו',
    qPresets: 'ערכי התמדה מהירים',
    frontPresets: 'ערכי זמן מהירים',
    qSlider: `התמדה ${lri('q')}`,
    stepSlider: `צעד ${lri('t')}`,
    frontSlider: `זמן ${lri('t')}`,
    // Readout labels
    rQ: `התמדה ${lri('q')}`,
    rDExact: `${lri('D')} מדויק`,
    rDMsd: `${lri('D')} (העתק ריבועי)`,
    rDGk: `${lri('D')} (גרין–קובו)`,
    rMsd: `העתק ריבועי ${lri('⟨x²(t)⟩')}`,
    rFrontT: `זמן ${lri('t')}`,
    rXDiff: 'חזית דיפוזיבית',
    rXSteady: 'חזית במהירות קבועה',
    rRatio: 'יחס מהירות קבועה / דיפוזיבית',
    // Axes
    xPos: `מיקום ${lri('x')}`,
    yDens: `צפיפות ${lri('P(x, t)')}`,
    xStep: `צעד ${lri('t')}`,
    yMsd: `העתק ריבועי ממוצע ${lri('⟨x²⟩')}`,
    xLag: `השהיה מרבית ${lri('K')}`,
    yGk: `אינטגרל גרין–קובו ${lri('D(K)/D')}`,
    xFront: `מרחק ${lri('x')}`,
    yConc: `ריכוז יחסי ${lri('c / c₀')}`,
    xTime: `זמן ${lri('t')}`,
    yFrontPos: `מיקום החזית ${lri('x')}`,
    // Legends
    legHist: 'הלכים',
    legGreen: 'פונקציית גרין',
    legMsd: `מדידה ${lri('⟨x²⟩')}`,
    legBallistic: `בליסטי ${lri('t²')}`,
    legDiffusive: `דיפוזיבי ${lri('2Dt')}`,
    legGk: `גרין–קובו ${lri('D(K)')}`,
    legExact: `מדויק: ${lri('1')}`,
    legNaive: `נאיבי ${lri('ℓ²/(2τ)')}`,
    legConc: `צבע ${lri('c(x, t)')}`,
    legDiffFront: `דיפוזיבית ${lri('√t')}`,
    legSteadyFront: `מהירות קבועה ${lri('t')}`,
    describeWalkers: (q: number, t: number, dExact: number, msdVal: number) =>
      `מצב הלכים: התמדה ${lri(`q = ${q}`)}, צעד ${lri(`t = ${t}`)}, מקדם דיפוזיה מדויק ${lri(dExact.toFixed(2))}, העתק ריבועי ממוצע ${lri(msdVal.toFixed(1))}.`,
    describeFronts: (t: number, xDiff: number, xSteady: number) =>
      `מצב חזית: זמן ${lri(`t = ${t}`)}, חזית דיפוזיבית ב-${lri(xDiff.toFixed(2))}, חזית במהירות קבועה ב-${lri(xSteady.toFixed(2))}.`,
  },
} satisfies Record<Lang, unknown>;

interface LegendItem {
  label: string;
  color: string;
  kind: 'line' | 'dashed' | 'dotted' | 'box';
}

function drawLegendRow(
  ctx: CanvasRenderingContext2D,
  box: Box,
  y: number,
  items: LegendItem[],
  p: Palette,
  dir: 'ltr' | 'rtl',
  rightReserve = 0,
) {
  ctx.save();
  const avail = Math.max(80, box.w - rightReserve);
  const swatchW = 14;
  const gap = 5;
  const pad = 10;

  let fontSize = 11;
  ctx.font = `600 ${fontSize}px ${p.fontUi}`;
  const measureAll = () =>
    items.reduce((acc, it, idx) => acc + swatchW + gap + ctx.measureText(it.label).width + (idx > 0 ? pad : 0), 0);
  if (measureAll() > avail) {
    fontSize = 10;
    ctx.font = `600 ${fontSize}px ${p.fontUi}`;
  }

  ctx.textBaseline = 'middle';
  ctx.direction = dir;

  const drawSwatch = (sx: number, sy: number, it: LegendItem) => {
    ctx.save();
    if (it.kind === 'box') {
      ctx.fillStyle = withAlpha(it.color, 0.35);
      ctx.strokeStyle = withAlpha(it.color, 0.8);
      ctx.lineWidth = 1;
      ctx.fillRect(sx, sy - 4.5, swatchW - 2, 9);
      ctx.strokeRect(sx, sy - 4.5, swatchW - 2, 9);
    } else {
      ctx.strokeStyle = it.color;
      ctx.lineWidth = 2.1;
      if (it.kind === 'dashed') ctx.setLineDash([4, 3]);
      else if (it.kind === 'dotted') ctx.setLineDash([2, 3]);
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx + swatchW, sy);
      ctx.stroke();
    }
    ctx.restore();
  };

  if (dir === 'ltr') {
    let lx = box.x;
    let ly = y;
    for (const it of items) {
      const tw = ctx.measureText(it.label).width;
      const w = swatchW + gap + tw;
      if (lx > box.x && lx + w > box.x + avail) {
        lx = box.x;
        ly += 14;
      }
      drawSwatch(lx, ly, it);
      ctx.fillStyle = p.ink;
      ctx.textAlign = 'left';
      ctx.fillText(it.label, lx + swatchW + gap, ly);
      lx += w + pad;
    }
  } else {
    const startX = box.x + box.w - rightReserve;
    let rx = startX;
    let ly = y;
    for (const it of items) {
      const tw = ctx.measureText(it.label).width;
      const w = swatchW + gap + tw;
      if (rx < startX && rx - w < box.x) {
        rx = startX;
        ly += 14;
      }
      drawSwatch(rx - swatchW, ly, it);
      ctx.fillStyle = p.ink;
      ctx.textAlign = 'right';
      ctx.fillText(it.label, rx - swatchW - gap, ly);
      rx -= w + pad;
    }
  }
  ctx.restore();
}

export default function DiffusionGreenKubo(props: DiffusionGreenKuboProps) {
  const L = TEXT[props.lang];
  const dir: 'ltr' | 'rtl' = props.lang === 'he' ? 'rtl' : 'ltr';
  const narrow = useNarrow();

  const initMode = cleanMode(props.mode, 'walkers');
  const initQ = cleanQ(props.persistence, 0);
  const initStepT = cleanStepT(props.stepT, 250);
  const initRightView = cleanRightView(props.rightView, 'msd');
  const initFrontT = cleanFrontT(props.frontT, 4);

  const [mode, setMode] = useState<DiffusionMode>(initMode);
  const [persistence, setPersistence] = useState<number>(initQ);
  const [stepT, setStepT] = useState<number>(initStepT);
  const [rightView, setRightView] = useState<RightView>(initRightView);
  const [frontT, setFrontT] = useState<number>(initFrontT);
  const [live, setLive] = useState('');

  useEffect(
    () =>
      subscribeSteps(props.id, (st) => {
        if (st.mode === 'walkers' || st.mode === 'fronts') setMode(st.mode);
        if (typeof st.persistence === 'number') setPersistence((prev) => cleanQ(st.persistence, prev));
        if (typeof st.stepT === 'number') setStepT((prev) => cleanStepT(st.stepT, prev));
        if (st.rightView === 'msd' || st.rightView === 'gk') setRightView(st.rightView);
        if (typeof st.frontT === 'number') setFrontT((prev) => cleanFrontT(st.frontT, prev));
      }),
    [props.id],
  );

  const run = useMemo(() => getWalkRun(persistence), [persistence]);
  const positions = useMemo(() => extractPositions(run.trajectories, stepT), [run, stepT]);
  const hist = useMemo(() => walkerHistogram(positions, 48, [-run.maxSpan, run.maxSpan], 2), [positions, run.maxSpan]);

  const msdVal = run.msdCurve[stepT];
  const xDiff = FRONT_C * Math.sqrt(frontT);
  const xSteady = FRONT_C * frontT;
  const frontRatio = xSteady / xDiff;

  useEffect(() => {
    setLive(
      mode === 'walkers'
        ? L.describeWalkers(persistence, stepT, run.dExact, msdVal)
        : L.describeFronts(frontT, xDiff, xSteady),
    );
  }, [mode, persistence, stepT, frontT, run.dExact, msdVal, xDiff, xSteady, props.lang]);

  const draw = ({ ctx, view: vw, palette: p }: FrameInfo) => {
    const panels: [Box, Box] = narrow
      ? [
          { x: 0, y: 0, w: vw.w, h: vw.h * 0.5 },
          { x: 0, y: vw.h * 0.5, w: vw.w, h: vw.h * 0.5 },
        ]
      : [
          { x: 0, y: 0, w: vw.w * 0.5, h: vw.h },
          { x: vw.w * 0.5, y: 0, w: vw.w * 0.5, h: vw.h },
        ];

    const mLeft = { l: 58, r: 16, t: 40, b: 44 };
    const mRight = { l: 58, r: 16, t: 40, b: 44 };
    const reserveLeft = narrow ? 84 : 0;
    const reserveRight = narrow ? 0 : 84;

    if (mode === 'walkers') {
      // ---- Left panel: histogram + Green's function
      const lb = insetBox(panels[0], mLeft);
      const peakCurve = diffusionGreensFunction(0, stepT, run.dExact);
      let maxDens = peakCurve;
      for (let i = 0; i < hist.density.length; i++) {
        if (hist.density[i] > maxDens) maxDens = hist.density[i];
      }
      const yTop = Math.max(0.005, maxDens * 1.18);
      const xTicks = niceTicks(-run.maxSpan, run.maxSpan, 5);
      const lPlot = makePlot(
        lb,
        { min: -run.maxSpan, max: run.maxSpan, label: L.xPos, ticks: xTicks, format: (v) => signed(String(v)) },
        { min: 0, max: yTop, label: L.yDens, ticks: niceTicks(0, yTop, 4) },
      );
      drawAxes(ctx, lPlot, p, { dir });

      // Histogram bars
      ctx.save();
      ctx.beginPath();
      ctx.rect(lb.x, lb.y, lb.w, lb.h);
      ctx.clip();
      ctx.fillStyle = withAlpha(p.ink3, 0.34);
      ctx.strokeStyle = withAlpha(p.ink2, 0.45);
      ctx.lineWidth = 0.8;
      for (let b = 0; b < hist.centres.length; b++) {
        const d = hist.density[b];
        if (!(d > 0)) continue;
        const x0 = lPlot.px(hist.centres[b] - hist.width / 2);
        const x1 = lPlot.px(hist.centres[b] + hist.width / 2);
        const y0 = lPlot.py(d);
        const y1 = lPlot.py(0);
        const bw = Math.max(1, x1 - x0 - 0.6);
        ctx.fillRect(x0 + 0.3, y0, bw, y1 - y0);
        ctx.strokeRect(x0 + 0.3, y0, bw, y1 - y0);
      }
      ctx.restore();

      // Un-fitted Green's function overlay in p.cold
      drawCurve(ctx, lPlot, (x) => diffusionGreensFunction(x, stepT, run.dExact), {
        color: p.cold,
        width: 2.5,
        samples: 220,
      });

      drawLegendRow(
        ctx,
        lb,
        panels[0].y + 16,
        [
          { label: L.legHist, color: p.ink2, kind: 'box' },
          { label: L.legGreen, color: p.cold, kind: 'line' },
        ],
        p,
        dir,
        reserveLeft,
      );

      // ---- Right panel: MSD log-log OR Green–Kubo running integral
      const rb = insetBox(panels[1], mRight);
      if (rightView === 'msd') {
        const topVal = Math.max(run.msdCurve[N_STEPS], 2 * run.dExact * N_STEPS, 100);
        const yMax = 10 ** Math.ceil(Math.log10(topVal * 1.5));
        const rPlot = makePlot(
          rb,
          {
            min: 1,
            max: N_STEPS,
            scale: 'log',
            label: L.xStep,
            ticks: [1, 10, 100],
            format: (v) => String(v),
          },
          { min: 0.8, max: yMax, scale: 'log', label: L.yMsd },
        );
        drawAxes(ctx, rPlot, p, { dir });

        // Ballistic t² guide (red dashed)
        drawCurve(ctx, rPlot, (t) => t * t, { color: p.hot, width: 1.7, dash: [6, 4], samples: 140 });
        // Diffusive 2 D_exact t guide (blue dashed)
        drawCurve(ctx, rPlot, (t) => 2 * run.dExact * t, { color: p.cold, width: 1.8, dash: [6, 4], samples: 140 });

        // Simulated MSD curve
        ctx.save();
        ctx.beginPath();
        ctx.rect(rb.x, rb.y, rb.w, rb.h);
        ctx.clip();
        ctx.strokeStyle = p.ink;
        ctx.lineWidth = 2.3;
        ctx.lineJoin = 'round';
        ctx.beginPath();
        for (let t = 1; t <= N_STEPS; t++) {
          const sx = rPlot.px(t);
          const sy = rPlot.py(Math.max(0.5, run.msdCurve[t]));
          if (t === 1) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        }
        ctx.stroke();
        ctx.restore();

        // Live amber marker at stepT
        drawMarker(ctx, rPlot, stepT, Math.max(0.8, msdVal), p.energy, { guides: true, radius: 5.5 });
        ctx.save();
        ctx.strokeStyle = p.ink;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(rPlot.px(stepT), rPlot.py(Math.max(0.8, msdVal)), 5.5, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();

        drawLegendRow(
          ctx,
          rb,
          panels[1].y + 16,
          [
            { label: L.legMsd, color: p.ink, kind: 'line' },
            { label: L.legBallistic, color: p.hot, kind: 'dashed' },
            { label: L.legDiffusive, color: p.cold, kind: 'dashed' },
          ],
          p,
          dir,
          reserveRight,
        );
      } else {
        // Running Green–Kubo integral D(K) / D_exact
        let peakRatio = 1.1;
        for (let k = 0; k <= MAX_LAG; k++) {
          const r = run.gkRunning[k] / run.dExact;
          if (r > peakRatio) peakRatio = r;
        }
        const yMax = Math.max(1.25, Math.ceil(peakRatio * 10) / 10 + 0.1);
        const rPlot = makePlot(
          rb,
          { min: 0, max: MAX_LAG, label: L.xLag, ticks: [0, 20, 40, 60, 80], format: (v) => String(v) },
          { min: 0, max: yMax, label: L.yGk, ticks: niceTicks(0, yMax, 4) },
        );
        drawAxes(ctx, rPlot, p, { dir });

        // Exact = 1.0 dashed line
        drawCurve(ctx, rPlot, () => 1, { color: p.cold, width: 1.8, dash: [6, 4], samples: 2 });
        // Naive independent-step value 0.5 / D_exact dotted line
        const naiveRatio = 0.5 / run.dExact;
        drawCurve(ctx, rPlot, () => naiveRatio, { color: p.hot, width: 1.9, dash: [2, 4], samples: 2 });

        // Running Green–Kubo curve
        ctx.save();
        ctx.beginPath();
        ctx.rect(rb.x, rb.y, rb.w, rb.h);
        ctx.clip();
        ctx.strokeStyle = p.ink;
        ctx.lineWidth = 2.3;
        ctx.lineJoin = 'round';
        ctx.beginPath();
        for (let k = 0; k <= MAX_LAG; k++) {
          const sx = rPlot.px(k);
          const sy = rPlot.py(run.gkRunning[k] / run.dExact);
          if (k === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        }
        ctx.stroke();
        ctx.restore();

        const endRatio = run.gkRunning[MAX_LAG] / run.dExact;
        drawMarker(ctx, rPlot, MAX_LAG, endRatio, p.energy, { radius: 5 });

        drawLegendRow(
          ctx,
          rb,
          panels[1].y + 16,
          [
            { label: L.legGk, color: p.ink, kind: 'line' },
            { label: L.legExact, color: p.cold, kind: 'dashed' },
            { label: L.legNaive, color: p.hot, kind: 'dotted' },
          ],
          p,
          dir,
          reserveRight,
        );
      }
    } else {
      // ---- Fronts mode
      const lb = insetBox(panels[0], mLeft);
      const lPlot = makePlot(
        lb,
        { min: 0, max: 10, label: L.xFront, ticks: [0, 2, 4, 6, 8, 10], format: (v) => String(v) },
        { min: 0, max: 0.55, label: L.yConc, ticks: [0, 0.1, 0.2, 0.3, 0.4, 0.5] },
      );
      drawAxes(ctx, lPlot, p, { dir });

      // Shaded area under dye concentration curve
      ctx.save();
      ctx.beginPath();
      ctx.rect(lb.x, lb.y, lb.w, lb.h);
      ctx.clip();
      ctx.fillStyle = withAlpha(p.cold, 0.22);
      ctx.beginPath();
      ctx.moveTo(lPlot.px(0), lPlot.py(0));
      const samples = 160;
      for (let i = 0; i <= samples; i++) {
        const xv = (10 * i) / samples;
        ctx.lineTo(lPlot.px(xv), lPlot.py(stepProfile(xv, frontT, 1)));
      }
      ctx.lineTo(lPlot.px(10), lPlot.py(0));
      ctx.closePath();
      ctx.fill();

      // Quarter-strength horizontal reference guide
      ctx.strokeStyle = withAlpha(p.ink3, 0.7);
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 3]);
      ctx.beginPath();
      ctx.moveTo(lb.x, lPlot.py(0.25));
      ctx.lineTo(lb.x + lb.w, lPlot.py(0.25));
      ctx.stroke();

      // Vertical blue dashed line at diffusive quarter-strength contour x_diff
      ctx.strokeStyle = p.cold;
      ctx.lineWidth = 1.9;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(lPlot.px(xDiff), lb.y);
      ctx.lineTo(lPlot.px(xDiff), lb.y + lb.h);
      ctx.stroke();

      // Vertical red solid line at steady-speed front x_steady
      if (xSteady <= 10) {
        ctx.strokeStyle = p.hot;
        ctx.lineWidth = 2.1;
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.moveTo(lPlot.px(xSteady), lb.y);
        ctx.lineTo(lPlot.px(xSteady), lb.y + lb.h);
        ctx.stroke();
      }
      ctx.restore();

      drawCurve(ctx, lPlot, (x) => stepProfile(x, frontT, 1), { color: p.cold, width: 2.4, samples: 160 });
      drawMarker(ctx, lPlot, xDiff, 0.25, p.cold, { radius: 4.5 });

      drawLegendRow(
        ctx,
        lb,
        panels[0].y + 16,
        [
          { label: L.legConc, color: p.cold, kind: 'box' },
          { label: L.legDiffFront, color: p.cold, kind: 'dashed' },
          { label: L.legSteadyFront, color: p.hot, kind: 'line' },
        ],
        p,
        dir,
        reserveLeft,
      );

      // ---- Right panel: front positions vs time t ∈ [0, 9]
      const rb = insetBox(panels[1], mRight);
      const rPlot = makePlot(
        rb,
        { min: 0, max: 9, label: L.xTime, ticks: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], format: (v) => String(v) },
        { min: 0, max: 9.5, label: L.yFrontPos, ticks: [0, 2, 4, 6, 8], format: (v) => String(v) },
      );
      drawAxes(ctx, rPlot, p, { dir });

      // Dotted vertical guides at t = 1, 4, 9
      ctx.save();
      ctx.strokeStyle = withAlpha(p.ink3, 0.75);
      ctx.lineWidth = 1.1;
      ctx.setLineDash([2, 3]);
      for (const tg of FRONT_PRESETS) {
        const sx = rPlot.px(tg);
        ctx.beginPath();
        ctx.moveTo(sx, rb.y);
        ctx.lineTo(sx, rb.y + rb.h);
        ctx.stroke();
      }
      // Subtle current-time vertical guide
      ctx.strokeStyle = withAlpha(p.energy, 0.6);
      ctx.lineWidth = 1.2;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(rPlot.px(frontT), rb.y);
      ctx.lineTo(rPlot.px(frontT), rb.y + rb.h);
      ctx.stroke();
      ctx.restore();

      drawCurve(ctx, rPlot, (t) => FRONT_C * Math.sqrt(Math.max(0, t)), { color: p.cold, width: 2.4, samples: 160 });
      drawCurve(ctx, rPlot, (t) => FRONT_C * t, { color: p.hot, width: 2.2, samples: 2 });

      drawMarker(ctx, rPlot, frontT, xDiff, p.cold, { radius: 5.5 });
      drawMarker(ctx, rPlot, frontT, xSteady, p.hot, { radius: 5.5 });

      drawLegendRow(
        ctx,
        rb,
        panels[1].y + 16,
        [
          { label: L.legDiffFront, color: p.cold, kind: 'line' },
          { label: L.legSteadyFront, color: p.hot, kind: 'line' },
        ],
        p,
        dir,
        reserveRight,
      );
    }
  };

  const { canvasRef, invalidate } = useFigureCanvas(draw, { worldWidth: 1, worldHeight: 1, animate: false });
  useEffect(invalidate, [mode, persistence, stepT, rightView, frontT, narrow, props.lang]);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'f' || e.key === 'F') {
      setMode((m) => (m === 'walkers' ? 'fronts' : 'walkers'));
    } else if (mode === 'walkers') {
      if (e.key === 'ArrowRight') setStepT((t) => cleanStepT(t + 10, t));
      else if (e.key === 'ArrowLeft') setStepT((t) => cleanStepT(t - 10, t));
      else if (e.key === 'ArrowUp') setPersistence((q) => cleanQ(q + 0.05, q));
      else if (e.key === 'ArrowDown') setPersistence((q) => cleanQ(q - 0.05, q));
      else if (e.key === 'g' || e.key === 'G') setRightView((v) => (v === 'msd' ? 'gk' : 'msd'));
      else return;
    } else {
      if (e.key === 'ArrowRight' || e.key === 'ArrowUp') setFrontT((t) => cleanFrontT(t + 0.25, t));
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') setFrontT((t) => cleanFrontT(t - 0.25, t));
      else return;
    }
    e.preventDefault();
  };

  const onReset = () => {
    setMode(initMode);
    setPersistence(initQ);
    setStepT(initStepT);
    setRightView(initRightView);
    setFrontT(initFrontT);
  };

  const msdDisplay = msdVal >= 100 ? msdVal.toFixed(0) : msdVal.toFixed(1);

  return (
    <SimShell
      fig={props.id}
      lang={props.lang}
      label={`${L.label} ${live} ${L.keys}`}
      canvasRef={canvasRef}
      aspect={narrow ? 0.88 : 2.05}
      live={live}
      onReset={onReset}
      onKeyDown={onKeyDown}
      readout={
        mode === 'walkers' ? (
          <span class="gas-readout">
            <span>
              {L.rQ}:{' '}
              <b class="q" dir="ltr" data-readout="q">
                {fmtNum(persistence, 2)}
              </b>
            </span>
            <span>
              {L.rDExact}:{' '}
              <b class="q" dir="ltr" data-readout="d-exact">
                {run.dExact.toFixed(2)}
              </b>
            </span>
            <span>
              {L.rDMsd}:{' '}
              <b class="q" dir="ltr" data-readout="d-msd">
                {formatEstimate(run.dMsd)}
              </b>
            </span>
            <span>
              {L.rDGk}:{' '}
              <b class="q" dir="ltr" data-readout="d-gk">
                {formatEstimate(run.dGk)}
              </b>
            </span>
            <span>
              {L.rMsd}:{' '}
              <b class="q" dir="ltr" data-readout="msd-val">
                {msdDisplay}
              </b>
            </span>
          </span>
        ) : (
          <span class="gas-readout">
            <span>
              {L.rFrontT}:{' '}
              <b class="q" dir="ltr" data-readout="front-t">
                {fmtNum(frontT, 2)}
              </b>
            </span>
            <span>
              {L.rXDiff}:{' '}
              <b class="q" dir="ltr" data-readout="x-diff">
                {xDiff.toFixed(2)}
              </b>
            </span>
            <span>
              {L.rXSteady}:{' '}
              <b class="q" dir="ltr" data-readout="x-steady">
                {xSteady.toFixed(2)}
              </b>
            </span>
            <span>
              {L.rRatio}:{' '}
              <b class="q" dir="ltr" data-readout="front-ratio">
                {frontRatio.toFixed(2)}
              </b>
            </span>
          </span>
        )
      }
      controls={
        <>
          <div class="group" role="group" aria-label={L.modeGroup}>
            <Toggle label={L.modeWalkers} on={mode === 'walkers'} onChange={() => setMode('walkers')} />
            <Toggle label={L.modeFronts} on={mode === 'fronts'} onChange={() => setMode('fronts')} />
          </div>
          {mode === 'walkers' ? (
            <>
              <div class="group" role="group" aria-label={L.rightGroup}>
                <Toggle label={L.viewMsd} on={rightView === 'msd'} onChange={() => setRightView('msd')} />
                <Toggle label={L.viewGk} on={rightView === 'gk'} onChange={() => setRightView('gk')} />
              </div>
              <div class="group" role="group" aria-label={L.qPresets}>
                {Q_PRESETS.map((qv) => (
                  <Toggle
                    key={qv}
                    label={<bdi dir="ltr">q = {qv}</bdi>}
                    on={persistence === qv}
                    onChange={() => setPersistence(qv)}
                  />
                ))}
              </div>
              <Slider
                label={L.qSlider}
                min={0}
                max={0.95}
                step={0.05}
                value={persistence}
                format={(v) => fmtNum(v, 2)}
                onChange={(v) => setPersistence(cleanQ(v, persistence))}
              />
              <Slider
                label={L.stepSlider}
                min={10}
                max={400}
                step={10}
                value={stepT}
                format={(v) => String(Math.round(v))}
                onChange={(v) => setStepT(cleanStepT(v, stepT))}
              />
            </>
          ) : (
            <>
              <div class="group" role="group" aria-label={L.frontPresets}>
                {FRONT_PRESETS.map((tv) => (
                  <Toggle
                    key={tv}
                    label={<bdi dir="ltr">t = {tv}</bdi>}
                    on={frontT === tv}
                    onChange={() => setFrontT(tv)}
                  />
                ))}
              </div>
              <Slider
                label={L.frontSlider}
                min={0.25}
                max={9}
                step={0.25}
                value={frontT}
                format={(v) => fmtNum(v, 2)}
                onChange={(v) => setFrontT(cleanFrontT(v, frontT))}
              />
            </>
          )}
        </>
      }
    />
  );
}
