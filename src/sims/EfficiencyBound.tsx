/**
 * The Carnot efficiency bound, Gouy–Stodola lost work, an ensemble sweep of 32 two-reservoir
 * engines, and the single-reservoir free-expansion Clausius loop (lesson 7.1, figure fig-7-1b).
 * Computed live from src/physics/engines.ts and src/physics/kinetics.ts (uniform(seed)).
 *
 * Three views:
 *  1. `gaps`: Endoreversible engine (1 mol, f = 3, r = 2.5) with symmetric heat-exchanger gap ΔT.
 *     Left: η(ΔT) vs ΔT against η_Carnot and η_CA, plus dimensionless entropy S_gen / (Q_h / T_h).
 *     Right: Gouy–Stodola work budget per 1000 J absorbed (W_Carnot = W_out + W_lost).
 *  2. `sweep`: 32 randomly proportioned engines across T_c/T_h ∈ [0.15, 0.90] (8 reversible right
 *     on the Carnot ceiling, 24 finite-gap strictly below it, zero violations above).
 *  3. `clausius`: Irreversible free expansion V_1 → r V_1 (no P–V curve, isolated endpoints) +
 *     reversible isothermal compression back at T = 300 K, paired with the 5-bar entropy ledger.
 *
 * Steps may set { view, tHot, tCold, gap, ratio, seed }.
 * Tasks: open-gap, run-sweep, clausius-free.
 */

import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Lang } from '~/i18n';
import {
  carnotCycle,
  carnotEfficiency,
  curzonAhlbornEfficiency,
  endoreversibleCycle,
  freeExpansionReturnCycle,
  N_A,
  randomTwoReservoirEngine,
} from '~/physics/engines';
import { uniform } from '~/physics/kinetics';
import { markTask } from '~/progress/store';
import { subscribeSteps } from '~/ui/steps';
import { useFigureCanvas, type FrameInfo } from './core/canvas';
import { chevron, withAlpha } from './core/ink';
import { drawAxes, drawCurve, drawMarker, insetBox, makePlot, niceTicks } from './core/plot';
import SimShell, { Slider, Toggle, type TaskDef } from './core/SimShell';
import { useNarrow } from './core/useNarrow';

export type BoundViewId = 'gaps' | 'sweep' | 'clausius';
export type EfficiencyBoundTaskId = 'open-gap' | 'run-sweep' | 'clausius-free';

export interface EfficiencyBoundProps {
  id: string;
  lang: Lang;
  view?: BoundViewId;
  tHot?: number;
  tCold?: number;
  gap?: number;
  ratio?: number;
  seed?: number;
  tasks?: EfficiencyBoundTaskId[];
}

const VIEW_LIST: BoundViewId[] = ['gaps', 'sweep', 'clausius'];

const T_HOT_MIN = 400;
const T_HOT_MAX = 900;
const T_COLD_MIN = 200;
const T_COLD_MAX = 450;
const MIN_SPAN = 50;

const RATIO_MIN = 1.2;
const RATIO_MAX = 4.0;
const DEFAULT_SEED = 202607;
const ENDO_V_START = 0.01;
const ENDO_RATIO = 2.5;
const ENDO_DOF = 3;
const CLAUSIUS_T = 300;
const Q_NORM = 1000; // J absorbed reference for Gouy–Stodola ledger
const SWEEP_COUNT = 32;
const SWEEP_REV_COUNT = 8;

const MINUS = '−';
const iso = (s: string) => `⁦${s}⁩`;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const signed = (v: number, digits = 2) => {
  const t = Math.abs(v).toFixed(digits);
  return Number(t) === 0 ? (0).toFixed(digits) : (v < 0 ? MINUS : '') + t;
};

function clampTemps(rawHot: number, rawCold: number): [number, number] {
  let tCold = clamp(Math.round(rawCold / 10) * 10, T_COLD_MIN, T_COLD_MAX);
  let tHot = clamp(Math.round(rawHot / 10) * 10, T_HOT_MIN, T_HOT_MAX);
  if (tHot < tCold + MIN_SPAN) {
    if (tCold + MIN_SPAN <= T_HOT_MAX) tHot = tCold + MIN_SPAN;
    else tCold = tHot - MIN_SPAN;
  }
  return [tHot, tCold];
}

function maxGapFor(tHot: number, tCold: number): number {
  return Math.max(0, Math.floor((tHot - tCold) / 2 - 10));
}

const VIEW_SWATCH: Record<BoundViewId, string> = {
  gaps: 'var(--entropy)',
  sweep: 'var(--cold)',
  clausius: 'var(--hot)',
};

const TEXT = {
  en: {
    task: {
      'open-gap':
        'In the temperature-gap view, slide ΔT down to 0 K and up toward the limit. Verify that W_lost equals T_c S_gen everywhere.',
      'run-sweep':
        'Open the 32-engine sweep and draw a fresh sample. Reversible engines sit right on η_Carnot; every finite-gap engine falls below it.',
      'clausius-free':
        'Open the Clausius loop view and vary the free-expansion ratio r. Why is ΔS_loop = 0 while ∮ δQ/T_res < 0?',
    } satisfies Record<EfficiencyBoundTaskId, string>,
    label:
      'Live figure: endoreversible temperature gaps and Gouy–Stodola lost work, an ensemble sweep of 32 two-reservoir engines against the Carnot bound, and a single-reservoir free-expansion Clausius loop.',
    keys: 'Keys: up and down arrows switch the view, left and right arrows adjust ΔT or r, Enter draws a new ensemble sample in the sweep view.',
    viewGroup: 'view',
    view: {
      gaps: 'temperature gaps',
      sweep: '32-engine sweep',
      clausius: 'Clausius loop',
    } satisfies Record<BoundViewId, string>,
    newSample: 'New sample',
    tHot: 'hot reservoir T_h',
    tCold: 'cold reservoir T_c',
    gap: 'heat-exchanger gap ΔT',
    ratio: 'free-expansion ratio r',
    xGap: 'temperature gap ΔT (K)',
    yEta: 'efficiency η',
    ySnorm: 'S_gen / (Q_h / T_h)',
    workBudgetTitle: 'work per 1000 J of Q_h (J)',
    xRatioT: 'temperature ratio T_c / T_h',
    forbidden: 'forbidden by 2nd law',
    revLegend: 'reversible (ΔT = 0)',
    irrevLegend: 'finite gap (ΔT > 0)',
    carnotCeiling: 'η_Carnot = 1 − T_c/T_h',
    caRef: 'η_CA = 1 − √(T_c/T_h)',
    xAxisV: 'volume V (L)',
    yAxisP: 'pressure P (kPa)',
    noCurveNote: 'free expansion: no P–V curve',
    isoReturnNote: 'reversible return (300 K)',
    entropyLedgerTitle: 'entropy ledger (J/K)',
    enginesLabel: 'engines',
    violationsLabel: 'above Carnot',
    maxRatioLabel: 'max η/η_Carnot',
    meanRatioLabel: 'mean η/η_Carnot',
    describeGaps: (gap: number, eta: number, etaC: number, wOut: number, wLost: number, sGen: number) =>
      `Endoreversible gap ΔT = ${gap} K: η = ${eta.toFixed(4)}, η_Carnot = ${etaC.toFixed(4)}, W_out = ${wOut.toFixed(1)} J, W_lost = T_c S_gen = ${wLost.toFixed(1)} J, S_gen = ${sGen.toFixed(3)} J/K per 1000 J absorbed.`,
    describeSweep: (n: number, viol: number, maxR: number, meanR: number) =>
      `Ensemble sweep of ${n} engines: ${viol} above Carnot, max η/η_Carnot = ${maxR.toFixed(3)}, mean η/η_Carnot = ${meanR.toFixed(3)}.`,
    describeClausius: (r: number, dsFree: number, dsLoop: number, cl: number, sGen: number, wLost: number) =>
      `Free expansion ratio r = ${r.toFixed(1)}: ΔS_free = ${dsFree.toFixed(2)} J/K, ΔS_loop = ${dsLoop.toFixed(2)} J/K, ∮ δQ/T_res = ${signed(cl, 2)} J/K, S_gen = ${sGen.toFixed(2)} J/K, W_lost = ${wLost.toFixed(1)} J.`,
  },
  he: {
    task: {
      'open-gap': `בתצוגת פערי הטמפרטורה, הזיזו את ${iso('ΔT')} אל ${iso('0 K')} ומעלה לכיוון הגבול. ודאו כי ${iso('W_lost')} שווה ל-${iso('T_c S_gen')} בכל נקודה.`,
      'run-sweep': `פתחו את סריקת ${iso('32')} המנועים והגרילו דגימה חדשה. מנועים הפיכים יושבים בדיוק על נצילות קרנו ${iso('η_Carnot')}, וכל מנוע עם פער סופי נופל מתחתיה.`,
      'clausius-free': `פתחו את לולאת קלאוזיוס ושנו את יחס ההתפשטות החופשית ${iso('r')}. מדוע ${iso('ΔS_loop = 0')} בעוד ${iso('∮ δQ/T_res < 0')}?`,
    } satisfies Record<EfficiencyBoundTaskId, string>,
    label: `איור חי: פערי טמפרטורה במנוע אנדו-הפיך ועבודה אבודה לפי גואי–סטודולה, סריקת ${iso('32')} מנועים מול חסם קרנו, ולולאת קלאוזיוס עם התפשטות חופשית מול מאגר חום יחיד.`,
    keys: `במקלדת: מקשי החצים למעלה ולמטה מחליפים תצוגה, מקשי החצים ימינה ושמאלה משנים את ${iso('ΔT')} או ${iso('r')}, ומקש Enter מגריל דגימה חדשה בסריקת המנועים.`,
    viewGroup: 'תצוגה',
    view: {
      gaps: 'פערי טמפרטורה',
      sweep: `סריקת ${iso('32')} מנועים`,
      clausius: 'לולאת קלאוזיוס',
    } satisfies Record<BoundViewId, string>,
    newSample: 'דגימה חדשה',
    tHot: `מאגר חם ${iso('T_h')}`,
    tCold: `מאגר קר ${iso('T_c')}`,
    gap: `פער במחליף החום ${iso('ΔT')}`,
    ratio: `יחס התפשטות חופשית ${iso('r')}`,
    xGap: `פער טמפרטורה ${iso('ΔT (K)')}`,
    yEta: `נצילות ${iso('η')}`,
    ySnorm: `${iso('S_gen / (Q_h / T_h)')} (חסר ממד)`,
    workBudgetTitle: `עבודה (${iso('J')}) לכל ${iso('1000 J')} של ${iso('Q_h')}`,
    xRatioT: `יחס טמפרטורות ${iso('T_c / T_h')}`,
    forbidden: 'אסור לפי החוק השני',
    revLegend: `הפיך (${iso('ΔT = 0')})`,
    irrevLegend: `פער סופי (${iso('ΔT > 0')})`,
    carnotCeiling: iso('η_Carnot = 1 − T_c/T_h'),
    caRef: iso('η_CA = 1 − √(T_c/T_h)'),
    xAxisV: `נפח ${iso('V (L)')}`,
    yAxisP: `לחץ ${iso('P (kPa)')}`,
    noCurveNote: `התפשטות חופשית: אין עקומת ${iso('P–V')}`,
    isoReturnNote: `חזרה הפיכה (${iso('300 K')})`,
    entropyLedgerTitle: `מאזן אנטרופיה (${iso('J/K')})`,
    enginesLabel: 'מנועים',
    violationsLabel: 'מעל קרנו',
    maxRatioLabel: `${iso('η/η_Carnot')} מרבי`,
    meanRatioLabel: `ממוצע ${iso('η/η_Carnot')}`,
    describeGaps: (gap: number, eta: number, etaC: number, wOut: number, wLost: number, sGen: number) =>
      `פער אנדו-הפיך ${iso(`ΔT = ${gap} K`)}: נצילות ${iso(`η = ${eta.toFixed(4)}`)}, נצילות קרנו ${iso(`η_Carnot = ${etaC.toFixed(4)}`)}, ${iso(`W_out = ${wOut.toFixed(1)} J`)}, ${iso(`W_lost = T_c S_gen = ${wLost.toFixed(1)} J`)}, ${iso(`S_gen = ${sGen.toFixed(3)} J/K`)} לכל ${iso('1000 J')} חום נבלע.`,
    describeSweep: (n: number, viol: number, maxR: number, meanR: number) =>
      `סריקת ${iso(String(n))} מנועים: ${iso(String(viol))} מעל חסם קרנו, יחס מרבי ${iso(`η/η_Carnot = ${maxR.toFixed(3)}`)}, ממוצע ${iso(meanR.toFixed(3))}.`,
    describeClausius: (r: number, dsFree: number, dsLoop: number, cl: number, sGen: number, wLost: number) =>
      `התפשטות חופשית ביחס ${iso(`r = ${r.toFixed(1)}`)}: ${iso(`ΔS_free = ${dsFree.toFixed(2)} J/K`)}, ${iso(`ΔS_loop = ${dsLoop.toFixed(2)} J/K`)}, ${iso(`∮ δQ/T_res = ${signed(cl, 2)} J/K`)}, ${iso(`S_gen = ${sGen.toFixed(2)} J/K`)}, ${iso(`W_lost = ${wLost.toFixed(1)} J`)}.`,
  },
} satisfies Record<Lang, unknown>;

interface SweepPoint {
  tr: number;
  eta: number;
  etaCarnot: number;
  ratioToCarnot: number;
  reversible: boolean;
}

function generateSweep(seed: number): {
  points: SweepPoint[];
  count: number;
  violations: number;
  maxRatio: number;
  meanRatio: number;
} {
  const rand = uniform(seed);
  const points: SweepPoint[] = [];
  let violations = 0;
  let maxRatio = 0;
  let sumRatio = 0;

  for (let i = 0; i < SWEEP_COUNT; i++) {
    const tHot = 400 + 600 * rand();
    const tr = 0.15 + 0.75 * rand();
    const tCold = tHot * tr;
    const dof = ([3, 5, 6] as const)[Math.floor(rand() * 3)];
    const reversible = i < SWEEP_REV_COUNT;
    const cyc = reversible
      ? carnotCycle(1000, tHot, tCold, (0.5 + 1.5 * rand()) * 1e-3, 1.2 + 2.8 * rand(), dof, 9)
      : randomTwoReservoirEngine(rand, tHot, tCold, 1000, dof);

    const eta = cyc.efficiency;
    const etaCarnot = cyc.carnotBound;
    const ratioToCarnot = eta / etaCarnot;
    if (eta > etaCarnot + 1e-12) violations++;
    if (ratioToCarnot > maxRatio) maxRatio = ratioToCarnot;
    sumRatio += ratioToCarnot;
    points.push({ tr, eta, etaCarnot, ratioToCarnot, reversible });
  }

  return {
    points,
    count: SWEEP_COUNT,
    violations,
    maxRatio,
    meanRatio: sumRatio / SWEEP_COUNT,
  };
}

export default function EfficiencyBound(props: EfficiencyBoundProps) {
  const L = TEXT[props.lang];
  const dir = props.lang === 'he' ? 'rtl' : 'ltr';
  const narrow = useNarrow();

  const [initHot, initCold] = clampTemps(props.tHot ?? 600, props.tCold ?? 300);
  const initMaxGap = maxGapFor(initHot, initCold);

  const base = {
    view: (props.view && VIEW_LIST.includes(props.view) ? props.view : 'gaps') as BoundViewId,
    tHot: initHot,
    tCold: initCold,
    gap: clamp(Math.round(props.gap ?? 40), 0, initMaxGap),
    ratio: clamp(props.ratio ?? 2.0, RATIO_MIN, RATIO_MAX),
    seed: props.seed ?? DEFAULT_SEED,
  };

  const [view, setView] = useState<BoundViewId>(base.view);
  const [tHot, setTHot] = useState(base.tHot);
  const [tCold, setTCold] = useState(base.tCold);
  const [gap, setGap] = useState(base.gap);
  const [ratio, setRatio] = useState(base.ratio);
  const [seed, setSeed] = useState(base.seed);
  const [live, setLive] = useState('');

  const tempsRef = useRef({ tHot, tCold });
  tempsRef.current = { tHot, tCold };

  const seen = useRef({
    gapMoved: false,
    visitedSweep: base.view === 'sweep',
    visitedClausius: base.view === 'clausius',
  });

  const tasks: TaskDef[] = (props.tasks ?? []).map((id) => ({ id, label: L.task[id] }));

  useEffect(
    () =>
      subscribeSteps(props.id, (st) => {
        if (typeof st.view === 'string' && (VIEW_LIST as string[]).includes(st.view)) {
          setView(st.view as BoundViewId);
        }
        let nh = tempsRef.current.tHot;
        let nc = tempsRef.current.tCold;
        if (typeof st.tHot === 'number' || typeof st.tCold === 'number') {
          [nh, nc] = clampTemps(
            typeof st.tHot === 'number' ? st.tHot : nh,
            typeof st.tCold === 'number' ? st.tCold : nc,
          );
          setTHot(nh);
          setTCold(nc);
        }
        if (typeof st.gap === 'number' && Number.isFinite(st.gap)) {
          setGap(clamp(Math.round(st.gap), 0, maxGapFor(nh, nc)));
        } else {
          setGap((g) => clamp(g, 0, maxGapFor(nh, nc)));
        }
        if (typeof st.ratio === 'number' && Number.isFinite(st.ratio)) {
          setRatio(clamp(st.ratio, RATIO_MIN, RATIO_MAX));
        }
        if (typeof st.seed === 'number' && Number.isFinite(st.seed)) {
          setSeed(Math.round(st.seed));
        }
      }),
    [props.id],
  );

  const curMaxGap = maxGapFor(tHot, tCold);
  const effectiveGap = clamp(gap, 0, curMaxGap);

  // View 1: Endoreversible gaps model (normalized per 1000 J absorbed)
  const gapsData = useMemo(() => {
    const cyc = endoreversibleCycle(
      N_A,
      tHot,
      tCold,
      ENDO_V_START,
      ENDO_RATIO,
      effectiveGap,
      effectiveGap,
      ENDO_DOF,
      33,
    );
    const scale = Q_NORM / cyc.heatAbsorbed;
    const eta = cyc.efficiency;
    const etaCarnot = carnotEfficiency(tHot, tCold);
    const etaCA = curzonAhlbornEfficiency(tHot, tCold);
    const wCarnot = Q_NORM * etaCarnot;
    const wOut = cyc.workOutput * scale;
    const wLost = cyc.lostWork * scale;
    const sGen = cyc.entropyProduced * scale;
    const tcSgen = tCold * sGen;
    const sNorm = cyc.entropyProduced / cyc.entropyScale;
    return { eta, etaCarnot, etaCA, wCarnot, wOut, wLost, sGen, tcSgen, sNorm };
  }, [tHot, tCold, effectiveGap]);

  // View 2: 32-engine sweep
  const sweepData = useMemo(() => generateSweep(seed), [seed]);

  // View 3: Free expansion + reversible isothermal return at 300 K
  const clausiusData = useMemo(
    () => freeExpansionReturnCycle(N_A, CLAUSIUS_T, ENDO_V_START, ratio, ENDO_DOF, 129),
    [ratio],
  );

  // Task completion & ARIA live summary
  useEffect(() => {
    const s = seen.current;
    if (view === 'gaps' && Math.abs(effectiveGap - base.gap) >= 5) s.gapMoved = true;
    if (view === 'sweep') s.visitedSweep = true;
    if (view === 'clausius') s.visitedClausius = true;

    const t = props.tasks;
    if (t?.includes('open-gap') && s.gapMoved) markTask(`${props.id}:open-gap`);
    if (t?.includes('run-sweep') && s.visitedSweep) markTask(`${props.id}:run-sweep`);
    if (t?.includes('clausius-free') && s.visitedClausius) markTask(`${props.id}:clausius-free`);

    if (view === 'gaps') {
      setLive(
        L.describeGaps(
          effectiveGap,
          gapsData.eta,
          gapsData.etaCarnot,
          gapsData.wOut,
          gapsData.wLost,
          gapsData.sGen,
        ),
      );
    } else if (view === 'sweep') {
      setLive(L.describeSweep(sweepData.count, sweepData.violations, sweepData.maxRatio, sweepData.meanRatio));
    } else {
      setLive(
        L.describeClausius(
          ratio,
          clausiusData.gasEntropyFree,
          clausiusData.gasEntropyLoop,
          clausiusData.clausiusSum,
          clausiusData.entropyProduced,
          clausiusData.lostWork,
        ),
      );
    }
  }, [view, effectiveGap, tHot, tCold, seed, ratio, props.lang]);

  const draw = ({ ctx, view: vw, palette: p }: FrameInfo) => {
    // ==================== VIEW 1: TEMPERATURE GAPS ====================
    if (view === 'gaps') {
      const lRegion = narrow
        ? { x: 0, y: 0, w: vw.w, h: vw.h * 0.56 }
        : { x: 0, y: 0, w: vw.w * 0.6, h: vw.h };
      const rRegion = narrow
        ? { x: 0, y: vw.h * 0.56, w: vw.w, h: vw.h * 0.44 }
        : { x: vw.w * 0.6, y: 0, w: vw.w * 0.4, h: vw.h };

      // Left plot: η(ΔT) and S_gen/(Q_h/T_h) vs ΔT
      const lBox = insetBox(lRegion, narrow ? { l: 54, r: 52, t: 18, b: 42 } : { l: 56, r: 56, t: 20, b: 46 });
      const etaMax = Math.min(1, Math.max(0.25, Math.ceil((gapsData.etaCarnot + 0.08) * 10) / 10));
      const xMax = Math.max(10, curMaxGap);

      const etaPlot = makePlot(
        lBox,
        { min: 0, max: xMax, ticks: niceTicks(0, xMax, 5), label: L.xGap, format: (v) => String(Math.round(v)) },
        { min: 0, max: etaMax, ticks: niceTicks(0, etaMax, 5), label: L.yEta, format: (v) => v.toFixed(2) },
      );
      drawAxes(ctx, etaPlot, p, { dir });

      // Secondary right y-axis for dimensionless entropy S_gen / (Q_h / T_h)
      const sNormAt = (dT: number) => (tHot / tCold) * ((tCold + dT) / (tHot - dT)) - 1;
      const sNormMaxRaw = sNormAt(xMax);
      const sNormMax = Math.max(0.4, Math.ceil(sNormMaxRaw * 1.15 * 5) / 5);
      const sPlot = makePlot(
        lBox,
        { min: 0, max: xMax, ticks: [] },
        { min: 0, max: sNormMax, ticks: niceTicks(0, sNormMax, 4) },
      );

      // Draw right y-axis spine, ticks and title for S_gen/(Q_h/T_h)
      ctx.save();
      ctx.strokeStyle = p.entropy;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(lBox.x + lBox.w, lBox.y);
      ctx.lineTo(lBox.x + lBox.w, lBox.y + lBox.h);
      ctx.stroke();

      ctx.font = `10.5px ${p.fontUi}`;
      ctx.direction = 'ltr';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = p.entropy;
      for (const v of sPlot.y.ticks ?? []) {
        const sy = sPlot.py(v);
        ctx.fillText(v.toFixed(1), lBox.x + lBox.w + 5, sy);
      }

      ctx.save();
      ctx.font = `600 11px ${p.fontUi}`;
      ctx.fillStyle = p.entropy;
      ctx.direction = dir;
      ctx.textAlign = 'center';
      ctx.translate(lBox.x + lBox.w + 42, lBox.y + lBox.h / 2);
      ctx.rotate(Math.PI / 2);
      ctx.textBaseline = 'top';
      ctx.fillText(L.ySnorm, 0, 0);
      ctx.restore();
      ctx.restore();

      // Horizontal Carnot ceiling & Curzon–Ahlborn reference
      ctx.save();
      ctx.beginPath();
      ctx.rect(lBox.x, lBox.y, lBox.w, lBox.h);
      ctx.clip();

      const yCarnot = etaPlot.py(gapsData.etaCarnot);
      ctx.strokeStyle = p.ink2;
      ctx.lineWidth = 1.6;
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(lBox.x, yCarnot);
      ctx.lineTo(lBox.x + lBox.w, yCarnot);
      ctx.stroke();

      const yCA = etaPlot.py(gapsData.etaCA);
      ctx.strokeStyle = p.heat;
      ctx.lineWidth = 1.6;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.moveTo(lBox.x, yCA);
      ctx.lineTo(lBox.x + lBox.w, yCA);
      ctx.stroke();
      ctx.setLineDash([]);

      // Inline curve reference labels
      ctx.font = `600 10.5px ${p.fontUi}`;
      ctx.direction = 'ltr';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'bottom';
      ctx.fillStyle = p.ink2;
      ctx.fillText(`η_C = ${gapsData.etaCarnot.toFixed(3)}`, lBox.x + lBox.w - 4, yCarnot - 3);
      ctx.fillStyle = p.heat;
      ctx.fillText(`η_CA = ${gapsData.etaCA.toFixed(3)}`, lBox.x + lBox.w - 4, yCA - 3);

      // Vertical guide at current gap
      const gx = etaPlot.px(effectiveGap);
      ctx.strokeStyle = withAlpha(p.ink2, 0.55);
      ctx.lineWidth = 1.1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(gx, lBox.y);
      ctx.lineTo(gx, lBox.y + lBox.h);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();

      // Curves: η(ΔT) and S_gen/(Q_h/T_h)
      drawCurve(ctx, etaPlot, (dT) => 1 - (tCold + dT) / (tHot - dT), {
        color: p.cold,
        width: 2.8,
        samples: 140,
      });
      drawCurve(ctx, sPlot, sNormAt, {
        color: p.entropy,
        width: 2.2,
        dash: [5, 3],
        samples: 140,
      });

      // Markers at current ΔT
      drawMarker(ctx, etaPlot, effectiveGap, gapsData.eta, p.cold, { radius: 5.5 });
      drawMarker(ctx, sPlot, effectiveGap, gapsData.sNorm, p.entropy, { radius: 4.8 });

      // Right panel: Gouy–Stodola work budget bar chart (per 1000 J absorbed)
      const rBox = insetBox(rRegion, narrow ? { l: 54, r: 16, t: 24, b: 36 } : { l: 56, r: 18, t: 28, b: 46 });
      const yLim = Math.max(100, Math.ceil((gapsData.wCarnot * 1.18) / 100) * 100);
      const yTicks = niceTicks(0, yLim, 5);
      const barPlot = makePlot(
        rBox,
        { min: 0, max: 2, ticks: [] },
        { min: 0, max: yLim, ticks: yTicks, label: L.workBudgetTitle, format: (v) => String(Math.round(v)) },
      );

      ctx.save();
      ctx.font = `11px ${p.fontUi}`;
      ctx.direction = 'ltr';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      for (const v of yTicks) {
        const sy = barPlot.py(v);
        ctx.strokeStyle = v === 0 ? p.ink2 : p.rule;
        ctx.lineWidth = v === 0 ? 1.5 : 1;
        ctx.beginPath();
        ctx.moveTo(rBox.x, sy);
        ctx.lineTo(rBox.x + rBox.w, sy);
        ctx.stroke();
        ctx.fillStyle = p.ink2;
        ctx.fillText(String(Math.round(v)), rBox.x - 6, sy);
      }
      ctx.strokeStyle = p.ink2;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(rBox.x, rBox.y);
      ctx.lineTo(rBox.x, rBox.y + rBox.h);
      ctx.stroke();

      // Y-axis title
      ctx.save();
      ctx.font = `600 11.5px ${p.fontUi}`;
      ctx.fillStyle = p.ink;
      ctx.direction = dir;
      ctx.textAlign = 'center';
      ctx.translate(rBox.x - 42, rBox.y + rBox.h / 2);
      ctx.rotate(-Math.PI / 2);
      ctx.textBaseline = 'top';
      ctx.fillText(L.workBudgetTitle, 0, 0);
      ctx.restore();

      const y0 = barPlot.py(0);
      const barW = Math.min(54, (rBox.w / 2) * 0.56);
      const cx0 = barPlot.px(0.5);
      const cx1 = barPlot.px(1.5);

      // Bar 0: W_Carnot
      const yWC = barPlot.py(gapsData.wCarnot);
      ctx.fillStyle = withAlpha(p.ink2, 0.25);
      ctx.strokeStyle = p.ink2;
      ctx.lineWidth = 1.5;
      ctx.fillRect(cx0 - barW / 2, yWC, barW, y0 - yWC);
      ctx.strokeRect(cx0 - barW / 2, yWC, barW, y0 - yWC);

      // Tie line showing W_out + W_lost === W_Carnot
      ctx.strokeStyle = withAlpha(p.ink2, 0.7);
      ctx.lineWidth = 1.2;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(cx0 + barW / 2, yWC);
      ctx.lineTo(cx1 + barW / 2 + 4, yWC);
      ctx.stroke();
      ctx.setLineDash([]);

      // Bar 1 bottom: W_out
      const yWOut = barPlot.py(gapsData.wOut);
      if (y0 - yWOut > 0.5) {
        ctx.fillStyle = withAlpha(p.work, 0.85);
        ctx.strokeStyle = p.work;
        ctx.lineWidth = 1.5;
        ctx.fillRect(cx1 - barW / 2, yWOut, barW, y0 - yWOut);
        ctx.strokeRect(cx1 - barW / 2, yWOut, barW, y0 - yWOut);
      }

      // Bar 1 top: W_lost = T_c S_gen
      const hLost = yWOut - yWC;
      if (hLost > 0.5) {
        ctx.fillStyle = withAlpha(p.entropy, 0.35);
        ctx.strokeStyle = p.entropy;
        ctx.lineWidth = 1.5;
        ctx.fillRect(cx1 - barW / 2, yWC, barW, hLost);
        ctx.strokeRect(cx1 - barW / 2, yWC, barW, hLost);

        // Diagonal hatching on lost work segment
        ctx.save();
        ctx.beginPath();
        ctx.rect(cx1 - barW / 2, yWC, barW, hLost);
        ctx.clip();
        ctx.strokeStyle = withAlpha(p.entropy, 0.55);
        ctx.lineWidth = 1;
        for (let hx = cx1 - barW / 2 - hLost; hx < cx1 + barW / 2 + hLost; hx += 8) {
          ctx.beginPath();
          ctx.moveTo(hx, yWOut);
          ctx.lineTo(hx + hLost, yWC);
          ctx.stroke();
        }
        ctx.restore();
      }

      // Numeric labels on bars
      ctx.font = `600 11px ${p.fontUi}`;
      ctx.direction = 'ltr';
      ctx.textAlign = 'center';
      ctx.fillStyle = p.ink;
      ctx.textBaseline = 'bottom';
      ctx.fillText(`${gapsData.wCarnot.toFixed(1)} J`, cx0, yWC - 4);

      if (hLost >= 18) {
        ctx.fillStyle = p.entropy;
        ctx.textBaseline = 'middle';
        ctx.fillText(`T_c S_gen`, cx1, yWC + hLost / 2);
      }
      ctx.fillStyle = p.ink;
      ctx.textBaseline = 'bottom';
      ctx.fillText(`${gapsData.wOut.toFixed(1)} + ${gapsData.wLost.toFixed(1)}`, cx1, yWC - 4);

      // Category labels under bars
      ctx.font = `600 11.5px ${p.fontUi}`;
      ctx.textBaseline = 'top';
      ctx.fillStyle = p.ink2;
      ctx.fillText('W_Carnot', cx0, rBox.y + rBox.h + 8);
      ctx.fillStyle = p.work;
      ctx.fillText('W_out + W_lost', cx1, rBox.y + rBox.h + 8);

      ctx.restore();
      return;
    }

    // ==================== VIEW 2: 32-ENGINE SWEEP ====================
    if (view === 'sweep') {
      const box = insetBox(
        { x: 0, y: 0, w: vw.w, h: vw.h },
        narrow ? { l: 54, r: 18, t: 18, b: 44 } : { l: 58, r: 22, t: 20, b: 48 },
      );
      const plot = makePlot(
        box,
        { min: 0, max: 1, ticks: [0, 0.2, 0.4, 0.6, 0.8, 1], label: L.xRatioT, format: (v) => v.toFixed(1) },
        { min: 0, max: 1, ticks: [0, 0.2, 0.4, 0.6, 0.8, 1], label: L.yEta, format: (v) => v.toFixed(1) },
      );
      drawAxes(ctx, plot, p, { dir });

      ctx.save();
      ctx.beginPath();
      ctx.rect(box.x, box.y, box.w, box.h);
      ctx.clip();

      // Subtle shaded forbidden triangle above Carnot line: (0,1) -> (1,1) -> (1,0)
      ctx.fillStyle = withAlpha(p.hot, 0.07);
      ctx.beginPath();
      ctx.moveTo(plot.px(0), plot.py(1));
      ctx.lineTo(plot.px(1), plot.py(1));
      ctx.lineTo(plot.px(1), plot.py(0));
      ctx.closePath();
      ctx.fill();

      // Forbidden zone label
      ctx.font = `600 11.5px ${p.fontUi}`;
      ctx.fillStyle = withAlpha(p.hot, 0.72);
      ctx.direction = dir;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(L.forbidden, plot.px(0.72), plot.py(0.78));

      // Carnot ceiling: solid line η = 1 - T_c / T_h
      ctx.strokeStyle = p.ink;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(plot.px(0), plot.py(1));
      ctx.lineTo(plot.px(1), plot.py(0));
      ctx.stroke();

      ctx.restore();

      // Dashed Curzon–Ahlborn reference: η_CA = 1 - sqrt(T_c / T_h)
      drawCurve(ctx, plot, (tr) => 1 - Math.sqrt(Math.max(0, tr)), {
        color: p.heat,
        width: 1.8,
        dash: [6, 4],
        samples: 140,
      });

      // Plot finite-gap points first (lighter colored dots strictly below Carnot), then reversible dark dots ON Carnot
      for (const pt of sweepData.points) {
        if (pt.reversible) continue;
        const sx = plot.px(pt.tr);
        const sy = plot.py(pt.eta);
        ctx.save();
        ctx.fillStyle = withAlpha(p.cold, 0.76);
        ctx.strokeStyle = p.cold;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(sx, sy, 4.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
      for (const pt of sweepData.points) {
        if (!pt.reversible) continue;
        const sx = plot.px(pt.tr);
        const sy = plot.py(pt.eta);
        ctx.save();
        ctx.fillStyle = p.ink;
        ctx.strokeStyle = p.paper;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(sx, sy, 5.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }

      // Legend in top-right (inside the empty upper-right triangle)
      ctx.save();
      ctx.font = `600 11px ${p.fontUi}`;
      ctx.textBaseline = 'middle';
      const rx = box.x + box.w - 10;
      let ly = box.y + 14;

      const drawLegendRow = (kind: 'line' | 'dash' | 'dot-rev' | 'dot-irrev', color: string, label: string) => {
        if (kind === 'line' || kind === 'dash') {
          ctx.strokeStyle = color;
          ctx.lineWidth = 2.2;
          ctx.setLineDash(kind === 'dash' ? [5, 3] : []);
          ctx.beginPath();
          ctx.moveTo(rx - 18, ly);
          ctx.lineTo(rx, ly);
          ctx.stroke();
          ctx.setLineDash([]);
        } else {
          ctx.fillStyle = kind === 'dot-rev' ? color : withAlpha(color, 0.76);
          ctx.beginPath();
          ctx.arc(rx - 9, ly, 4.3, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = p.ink2;
        ctx.direction = dir;
        ctx.textAlign = 'right';
        ctx.fillText(label, rx - 24, ly);
        ly += 17;
      };

      drawLegendRow('line', p.ink, L.carnotCeiling);
      drawLegendRow('dash', p.heat, L.caRef);
      drawLegendRow('dot-rev', p.ink, L.revLegend);
      drawLegendRow('dot-irrev', p.cold, L.irrevLegend);
      ctx.restore();
      return;
    }

    // ==================== VIEW 3: CLAUSIUS FREE-EXPANSION LOOP ====================
    const lRegion = narrow
      ? { x: 0, y: 0, w: vw.w, h: vw.h * 0.54 }
      : { x: 0, y: 0, w: vw.w * 0.52, h: vw.h };
    const rRegion = narrow
      ? { x: 0, y: vw.h * 0.54, w: vw.w, h: vw.h * 0.46 }
      : { x: vw.w * 0.52, y: 0, w: vw.w * 0.48, h: vw.h };

    // Left: P–V plane with isolated start/end dots (NO curve for free expansion!) + solid blue return isotherm
    const lBox = insetBox(lRegion, narrow ? { l: 54, r: 16, t: 16, b: 42 } : { l: 56, r: 18, t: 18, b: 46 });
    const pvPlot = makePlot(
      lBox,
      { min: 0, max: 44, ticks: [0, 10, 20, 30, 40], label: L.xAxisV, format: (v) => String(v) },
      { min: 0, max: 300, ticks: [0, 50, 100, 150, 200, 250, 300], label: L.yAxisP, format: (v) => String(v) },
    );
    drawAxes(ctx, pvPlot, p, { dir });

    const [freeStroke, returnStroke] = clausiusData.strokes;
    const s1 = freeStroke.process.start;
    const s2 = freeStroke.process.end;
    const retPath = returnStroke.process.quasistaticPath;

    ctx.save();
    ctx.beginPath();
    ctx.rect(lBox.x, lBox.y, lBox.w, lBox.h);
    ctx.clip();

    // Subtle shading under the reversible isothermal compression return
    ctx.fillStyle = withAlpha(p.cold, 0.16);
    ctx.beginPath();
    ctx.moveTo(pvPlot.px(retPath.volumes[0] * 1e3), pvPlot.py(0));
    for (let i = 0; i < retPath.volumes.length; i++) {
      ctx.lineTo(pvPlot.px(retPath.volumes[i] * 1e3), pvPlot.py(retPath.pressures[i] * 1e-3));
    }
    ctx.lineTo(pvPlot.px(retPath.volumes[retPath.volumes.length - 1] * 1e3), pvPlot.py(0));
    ctx.closePath();
    ctx.fill();

    // Solid blue curve for reversible isothermal return (2 -> 1)
    ctx.strokeStyle = p.cold;
    ctx.lineWidth = 3.2;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(pvPlot.px(retPath.volumes[0] * 1e3), pvPlot.py(retPath.pressures[0] * 1e-3));
    for (let i = 1; i < retPath.volumes.length; i++) {
      ctx.lineTo(pvPlot.px(retPath.volumes[i] * 1e3), pvPlot.py(retPath.pressures[i] * 1e-3));
    }
    ctx.stroke();

    // Direction chevron on the reversible return curve (pointing from 2 toward 1)
    const mid = Math.floor(retPath.volumes.length / 2);
    const chx0 = pvPlot.px(retPath.volumes[mid - 2] * 1e3);
    const chy0 = pvPlot.py(retPath.pressures[mid - 2] * 1e-3);
    const chx1 = pvPlot.px(retPath.volumes[mid + 2] * 1e3);
    const chy1 = pvPlot.py(retPath.pressures[mid + 2] * 1e-3);
    const clen = Math.hypot(chx1 - chx0, chy1 - chy0);
    if (clen > 1) {
      chevron(ctx, (chx0 + chx1) / 2, (chy0 + chy1) / 2, (chx1 - chx0) / clen, (chy1 - chy0) / clen, 6.5, p.cold);
    }

    // Isolated endpoints 1 and 2 (NO curve drawn for the irreversible free expansion!)
    const drawDot = (vL: number, pKpa: number, label: string, dx: number, dy: number, color: string) => {
      const sx = pvPlot.px(vL);
      const sy = pvPlot.py(pKpa);
      ctx.fillStyle = color;
      ctx.strokeStyle = p.paper;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(sx, sy, 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.font = `600 12px ${p.fontUi}`;
      ctx.direction = 'ltr';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = withAlpha(p.paper, 0.9);
      ctx.strokeText(label, sx + dx, sy + dy);
      ctx.fillStyle = color;
      ctx.fillText(label, sx + dx, sy + dy);
    };

    drawDot(s1.volume * 1e3, s1.pressure * 1e-3, '1', -14, -10, p.hot);
    drawDot(s2.volume * 1e3, s2.pressure * 1e-3, '2', 14, -10, p.hot);

    // Annotations explaining why there is no curve from 1 to 2
    ctx.font = `600 11px ${p.fontUi}`;
    ctx.direction = dir;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = p.hot;
    ctx.fillText(L.noCurveNote, pvPlot.px(27), pvPlot.py(248));
    ctx.fillStyle = p.cold;
    ctx.fillText(L.isoReturnNote, pvPlot.px(26), pvPlot.py(34));
    ctx.restore();

    // Right: 5-bar entropy ledger (J/K)
    const rBox = insetBox(rRegion, narrow ? { l: 54, r: 16, t: 24, b: 40 } : { l: 56, r: 16, t: 24, b: 48 });
    const peakS = Math.max(4, Math.abs(clausiusData.gasEntropyFree) * 1.28);
    const yLim = Math.ceil(peakS / 2) * 2;
    const yTicks = niceTicks(-yLim, yLim, 5);
    const barPlot = makePlot(
      rBox,
      { min: 0, max: 5, ticks: [] },
      { min: -yLim, max: yLim, ticks: yTicks, label: L.entropyLedgerTitle, format: (v) => signed(v, 0) },
    );

    ctx.save();
    ctx.font = `11px ${p.fontUi}`;
    ctx.direction = 'ltr';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (const v of yTicks) {
      const sy = barPlot.py(v);
      ctx.strokeStyle = v === 0 ? p.ink2 : p.rule;
      ctx.lineWidth = v === 0 ? 1.5 : 1;
      ctx.beginPath();
      ctx.moveTo(rBox.x, sy);
      ctx.lineTo(rBox.x + rBox.w, sy);
      ctx.stroke();
      ctx.fillStyle = p.ink2;
      ctx.fillText(signed(v, 0), rBox.x - 6, sy);
    }
    ctx.strokeStyle = p.ink2;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(rBox.x, rBox.y);
    ctx.lineTo(rBox.x, rBox.y + rBox.h);
    ctx.stroke();

    ctx.save();
    ctx.font = `600 11.5px ${p.fontUi}`;
    ctx.fillStyle = p.ink;
    ctx.direction = dir;
    ctx.textAlign = 'center';
    ctx.translate(rBox.x - 40, rBox.y + rBox.h / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.textBaseline = 'top';
    ctx.fillText(L.entropyLedgerTitle, 0, 0);
    ctx.restore();

    const bars = [
      { label: 'ΔS_free', value: clausiusData.gasEntropyFree, color: p.hot },
      { label: 'ΔS_ret', value: clausiusData.gasEntropyReturn, color: p.cold },
      { label: 'ΔS_loop', value: clausiusData.gasEntropyLoop, color: p.work },
      { label: '∮δQ/T', value: clausiusData.clausiusSum, color: p.heat },
      { label: 'S_gen', value: clausiusData.entropyProduced, color: p.entropy },
    ];

    const y0 = barPlot.py(0);
    const barW = Math.min(34, (rBox.w / 5) * 0.62);

    bars.forEach((b, idx) => {
      const cx = barPlot.px(idx + 0.5);
      const yVal = barPlot.py(b.value);
      const top = Math.min(y0, yVal);
      const h = Math.abs(yVal - y0);

      if (h > 0.5) {
        ctx.fillStyle = withAlpha(b.color, 0.85);
        ctx.strokeStyle = b.color;
        ctx.lineWidth = 1.4;
        ctx.fillRect(cx - barW / 2, top, barW, h);
        ctx.strokeRect(cx - barW / 2, top, barW, h);
      } else {
        ctx.strokeStyle = b.color;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(cx - barW / 2, y0);
        ctx.lineTo(cx + barW / 2, y0);
        ctx.stroke();
      }

      ctx.font = `600 10.5px ${p.fontUi}`;
      ctx.direction = 'ltr';
      ctx.textAlign = 'center';
      ctx.fillStyle = p.ink;
      const valText = signed(b.value, 2);
      if (b.value >= 0) {
        ctx.textBaseline = 'bottom';
        ctx.fillText(valText, cx, top - 4);
      } else {
        ctx.textBaseline = 'top';
        ctx.fillText(valText, cx, top + h + 4);
      }

      ctx.font = `600 10.5px ${p.fontUi}`;
      ctx.fillStyle = b.color;
      ctx.textBaseline = 'top';
      ctx.fillText(b.label, cx, rBox.y + rBox.h + 8);
    });
    ctx.restore();
  };

  const { canvasRef, invalidate } = useFigureCanvas(draw, { worldWidth: 1, worldHeight: 1, animate: false });
  useEffect(invalidate, [view, tHot, tCold, effectiveGap, ratio, seed, narrow, props.lang]);

  const onTHotChange = (v: number) => {
    const nextHot = clamp(Math.round(v / 10) * 10, T_HOT_MIN, T_HOT_MAX);
    const nextCold = nextHot < tCold + MIN_SPAN ? Math.max(T_COLD_MIN, nextHot - MIN_SPAN) : tCold;
    setTHot(nextHot);
    if (nextCold !== tCold) setTCold(nextCold);
    setGap((g) => clamp(g, 0, maxGapFor(nextHot, nextCold)));
  };

  const onTColdChange = (v: number) => {
    const nextCold = clamp(Math.round(v / 10) * 10, T_COLD_MIN, T_COLD_MAX);
    const nextHot = tHot < nextCold + MIN_SPAN ? Math.min(T_HOT_MAX, nextCold + MIN_SPAN) : tHot;
    setTCold(nextCold);
    if (nextHot !== tHot) setTHot(nextHot);
    setGap((g) => clamp(g, 0, maxGapFor(nextHot, nextCold)));
  };

  const onKeyDown = (e: KeyboardEvent) => {
    const idx = VIEW_LIST.indexOf(view);
    if (e.key === 'ArrowUp') setView(VIEW_LIST[(idx + VIEW_LIST.length - 1) % VIEW_LIST.length]);
    else if (e.key === 'ArrowDown') setView(VIEW_LIST[(idx + 1) % VIEW_LIST.length]);
    else if (e.key === 'ArrowRight') {
      if (view === 'gaps') setGap((g) => clamp(g + 5, 0, curMaxGap));
      else if (view === 'clausius') setRatio((r) => clamp(Number((r + 0.1).toFixed(1)), RATIO_MIN, RATIO_MAX));
      else return;
    } else if (e.key === 'ArrowLeft') {
      if (view === 'gaps') setGap((g) => clamp(g - 5, 0, curMaxGap));
      else if (view === 'clausius') setRatio((r) => clamp(Number((r - 0.1).toFixed(1)), RATIO_MIN, RATIO_MAX));
      else return;
    } else if (e.key === 'Enter' && view === 'sweep') {
      setSeed((s) => s + 1);
    } else return;
    e.preventDefault();
  };

  const ariaSummary =
    view === 'gaps'
      ? L.describeGaps(
          effectiveGap,
          gapsData.eta,
          gapsData.etaCarnot,
          gapsData.wOut,
          gapsData.wLost,
          gapsData.sGen,
        )
      : view === 'sweep'
        ? L.describeSweep(sweepData.count, sweepData.violations, sweepData.maxRatio, sweepData.meanRatio)
        : L.describeClausius(
            ratio,
            clausiusData.gasEntropyFree,
            clausiusData.gasEntropyLoop,
            clausiusData.clausiusSum,
            clausiusData.entropyProduced,
            clausiusData.lostWork,
          );

  return (
    <SimShell
      fig={props.id}
      lang={props.lang}
      label={`${L.label} ${ariaSummary} ${L.keys}`}
      canvasRef={canvasRef}
      aspect={narrow ? (view === 'sweep' ? 1.15 : 0.72) : view === 'sweep' ? 1.85 : 1.95}
      live={live}
      tasks={tasks}
      onReset={() => {
        setView(base.view);
        setTHot(base.tHot);
        setTCold(base.tCold);
        setGap(base.gap);
        setRatio(base.ratio);
        setSeed(base.seed);
      }}
      onKeyDown={onKeyDown}
      readout={
        <span class="gas-readout">
          {view === 'gaps' && (
            <>
              <span>
                <bdi class="ltr">
                  η = <b class="q">{gapsData.eta.toFixed(4)}</b>
                </bdi>
              </span>
              <span>
                <bdi class="ltr">
                  η_Carnot = <b class="q">{gapsData.etaCarnot.toFixed(4)}</b>
                </bdi>
              </span>
              <span>
                <bdi class="ltr">
                  W_out = <b class="q">{gapsData.wOut.toFixed(1)}</b> J
                </bdi>
              </span>
              <span>
                <bdi class="ltr">
                  W_lost = <b class="q">{gapsData.wLost.toFixed(1)}</b> J
                </bdi>
              </span>
              <span>
                <bdi class="ltr">
                  S_gen = <b class="q">{signed(gapsData.sGen, 3)}</b> J/K
                </bdi>
              </span>
              <span>
                <bdi class="ltr">
                  T_c S_gen = <b class="q">{gapsData.tcSgen.toFixed(1)}</b> J
                </bdi>
              </span>
            </>
          )}
          {view === 'sweep' && (
            <>
              <span>
                {L.enginesLabel}:{' '}
                <bdi class="ltr">
                  <b class="q">{sweepData.count}</b>
                </bdi>
              </span>
              <span>
                {L.violationsLabel}:{' '}
                <bdi class="ltr">
                  <b class="q">{sweepData.violations}</b>
                </bdi>
              </span>
              <span>
                {L.maxRatioLabel}:{' '}
                <bdi class="ltr">
                  <b class="q">{sweepData.maxRatio.toFixed(3)}</b>
                </bdi>
              </span>
              <span>
                {L.meanRatioLabel}:{' '}
                <bdi class="ltr">
                  <b class="q">{sweepData.meanRatio.toFixed(3)}</b>
                </bdi>
              </span>
            </>
          )}
          {view === 'clausius' && (
            <>
              <span>
                <bdi class="ltr">
                  ΔS_free = <b class="q">{signed(clausiusData.gasEntropyFree, 2)}</b> J/K
                </bdi>
              </span>
              <span>
                <bdi class="ltr">
                  ΔS_loop = <b class="q">{signed(clausiusData.gasEntropyLoop, 2)}</b> J/K
                </bdi>
              </span>
              <span>
                <bdi class="ltr">
                  ∮ δQ/T_res = <b class="q">{signed(clausiusData.clausiusSum, 2)}</b> J/K
                </bdi>
              </span>
              <span>
                <bdi class="ltr">
                  S_gen = <b class="q">{signed(clausiusData.entropyProduced, 2)}</b> J/K
                </bdi>
              </span>
              <span>
                <bdi class="ltr">
                  W_lost = T S_gen = <b class="q">{clausiusData.lostWork.toFixed(1)}</b> J
                </bdi>
              </span>
            </>
          )}
        </span>
      }
      controls={
        <>
          <div class="group" role="group" aria-label={L.viewGroup}>
            {VIEW_LIST.map((v) => (
              <Toggle
                key={v}
                label={L.view[v]}
                swatch={VIEW_SWATCH[v]}
                on={view === v}
                onChange={() => setView(v)}
              />
            ))}
            {view === 'sweep' && (
              <button type="button" class="toggle" onClick={() => setSeed((s) => s + 1)}>
                {L.newSample}
              </button>
            )}
          </div>
          {view === 'gaps' && (
            <>
              <Slider
                label={L.tHot}
                min={T_HOT_MIN}
                max={T_HOT_MAX}
                step={10}
                value={tHot}
                format={(v) => `${Math.round(v)} K`}
                onChange={onTHotChange}
              />
              <Slider
                label={L.tCold}
                min={T_COLD_MIN}
                max={T_COLD_MAX}
                step={10}
                value={tCold}
                format={(v) => `${Math.round(v)} K`}
                onChange={onTColdChange}
              />
              <Slider
                label={L.gap}
                min={0}
                max={curMaxGap}
                step={1}
                value={effectiveGap}
                format={(v) => `${Math.round(v)} K`}
                onChange={(v) => setGap(clamp(Math.round(v), 0, curMaxGap))}
              />
            </>
          )}
          {view === 'clausius' && (
            <Slider
              label={L.ratio}
              min={RATIO_MIN}
              max={RATIO_MAX}
              step={0.1}
              value={ratio}
              format={(v) => v.toFixed(1)}
              onChange={(v) => setRatio(clamp(v, RATIO_MIN, RATIO_MAX))}
            />
          )}
        </>
      }
    />
  );
}
