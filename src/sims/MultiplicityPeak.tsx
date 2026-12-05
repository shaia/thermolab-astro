/**
 * Multiplicity peak sharpening, Stirling's approximation & finite-N extensivity, and two-subsystem
 * entropy exchange (lesson 8.1, figure fig-8-1b).
 *
 * Pure physics from src/physics/multiplicity.ts (`logMultiplicity`, `logMultiplicityArray`,
 * `probability`, `gaussianMultiplicityFraction`, `peakRelativeWidth`, `logRelativeToPeak`,
 * `exactLogFactorial`, `stirlingLogFactorial`, `extensivityCheck`, `twoSubsystemChange`).
 *
 * Three views:
 *  1. `peak`: exact relative multiplicity Ω(N, n) / Ω(N, N/2) vs Gaussian exp(-(n - N/2)^2 / (N/2))
 *     against fractional occupancy n/N, zooming cleanly around 0.5 when N >= 1000, with offset δ.
 *  2. `stirling`: left log–log plot of Stirling 2-term and 3-term absolute errors against 1/(12N)
 *     over N ∈ [10, 10000]; right log–log plot of finite-N extensivity discrepancy (%) over
 *     N ∈ [20, 200000], highlighting selected nHalf.
 *  3. `subsystems`: two independent N = 300 subsystems L (150 → n_L, ΔS_L ≤ 0) and R (n_R0 → 150,
 *     ΔS_R ≥ 0) shown on S(n)/k_B = ln Ω(300, n) alongside the ΔS_L, ΔS_R, ΔS_tot bar ledger.
 *
 * Steps may set `{ view, nObjects, offsetFrac, nHalf, nL, nR0 }`.
 */

import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Lang } from '~/i18n';
import {
  exactLogFactorial,
  extensivityCheck,
  gaussianMultiplicityFraction,
  logMultiplicity,
  logMultiplicityArray,
  logRelativeToPeak,
  peakRelativeWidth,
  probability,
  stirlingLogFactorial,
  twoSubsystemChange,
} from '~/physics/multiplicity';
import { markTask } from '~/progress/store';
import { subscribeSteps } from '~/ui/steps';
import { useFigureCanvas, type FrameInfo } from './core/canvas';
import { sci, superscript } from './core/format';
import { arrow, withAlpha } from './core/ink';
import { decadeTicks, drawAxes, drawMarker, insetBox, makePlot, niceTicks } from './core/plot';
import SimShell, { Slider, Toggle, type TaskDef } from './core/SimShell';
import { useNarrow } from './core/useNarrow';

export type MultiplicityView = 'peak' | 'stirling' | 'subsystems';
export type MultiplicityTaskId = 'narrowing' | 'stirling' | 'two-subsystems';

export interface MultiplicityPeakProps {
  id?: string;
  lang: Lang;
  view?: MultiplicityView;
  nObjects?: number;
  offsetFrac?: number;
  nHalf?: number;
  nL?: number;
  nR0?: number;
  tasks?: MultiplicityTaskId[];
}

const VIEW_LIST: MultiplicityView[] = ['peak', 'stirling', 'subsystems'];
const N_STOPS = [10, 20, 50, 100, 400, 1000, 4000, 10000] as const;
const NHALF_STOPS = [20, 200, 2000, 20000, 200000] as const;
const N_SUB = 300;
const N_EQ = 150;

const MINUS = '−';
const iso = (s: string) => `⁦${s}⁩`;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

const signed = (v: number, digits = 2): string => {
  const t = Math.abs(v).toFixed(digits);
  return Number(t) === 0 ? (0).toFixed(digits) : (v < 0 ? MINUS : '') + t;
};

const signedWithPlus = (v: number, digits = 2): string => {
  const t = Math.abs(v).toFixed(digits);
  if (Number(t) === 0) return (0).toFixed(digits);
  return (v < 0 ? MINUS : '+') + t;
};

/** Format exp(lnVal) without underflowing even when lnVal < -708. */
function fmtSuppression(lnVal: number): string {
  if (lnVal >= -1e-12) return '1.0000';
  if (lnVal >= Math.log(1e-3)) return Math.exp(lnVal).toFixed(4);
  const log10 = lnVal / Math.LN10;
  let exp = Math.floor(log10);
  let mant = 10 ** (log10 - exp);
  if (mant >= 9.995) {
    mant = 1;
    exp += 1;
  }
  return `${mant.toFixed(2)}·10${superscript(exp)}`;
}

function snapToStop<T extends readonly number[]>(val: unknown, stops: T, fallback: T[number]): T[number] {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  let best: T[number] = stops[0];
  let bestDist = Math.abs(val - best);
  for (const s of stops) {
    const d = Math.abs(val - s);
    if (d < bestDist) {
      best = s;
      bestDist = d;
    }
  }
  return best;
}

const cleanNum = (v: unknown, lo: number, hi: number, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(v, lo, hi) : fallback;

const cleanInt = (v: unknown, lo: number, hi: number, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v), lo, hi) : fallback;

const TEXT = {
  en: {
    task: {
      narrowing: 'Slide N from 10 up to 10,000 at δ = 0.10. How fast does Ω(N, n)/Ω_peak collapse while the relative width 1/√N shrinks by a factor of √1000?',
      stirling: 'Open the Stirling & extensivity view and step N from 20 to 200,000. Compare how the 3-term Stirling error tracks 1/(12N) and how the extensivity discrepancy vanishes.',
      'two-subsystems': 'Open the two-subsystems view and vary n_L and n_R0. Can subsystem L lose entropy (ΔS_L < 0) while the combined system still gains entropy (ΔS_tot > 0)?',
    } satisfies Record<MultiplicityTaskId, string>,
    label:
      'Live figure: three views of multiplicity and Boltzmann entropy — sharpening of the multiplicity peak with N, Stirling approximation error and finite-N extensivity discrepancy, and coupled entropy changes of two independent subsystems.',
    keys: 'Keys: Enter switches view; left and right arrows adjust the primary slider.',
    viewGroup: 'view',
    view: {
      peak: 'multiplicity peak',
      stirling: 'Stirling & extensivity',
      subsystems: 'two subsystems',
    } satisfies Record<MultiplicityView, string>,
    nObjects: 'total objects N',
    offset: 'offset δ = n/N − 0.5',
    nHalf: 'subsystem size N',
    nL: 'final left count n_L (from 150)',
    nR0: 'initial right count n_R0 (to 150)',
    reset: 'Reset',
    // Peak panel
    xPeak: 'fractional occupancy n / N',
    yPeak: 'relative multiplicity Ω / Ω_peak',
    exactLegend: 'exact Ω/Ω_peak',
    gaussLegend: 'Gaussian',
    zoomNote: 'zoomed near 0.5',
    // Stirling panels
    xStirling: 'N (log)',
    yStirling: 'Stirling abs. error (log)',
    xExt: 'N (log)',
    yExt: 'extensivity discrepancy % (log)',
    err2Label: '2-term err',
    err3Label: '3-term err',
    boundLabel: '1/(12N)',
    extLabel: 'extensivity gap',
    // Subsystems panels
    xSub: 'occupancy n (N = 300)',
    ySub: 'S(n) / k_B = ln Ω(300, n)',
    barTitle: 'entropy change ΔS / k_B',
    // Readout labels
    relWidth: 'σ/(N/2)',
    lnPeak: 'ln Ω_peak',
    lnRel: 'ln(Ω/Ω_peak)',
    ratio: 'Ω/Ω_peak',
    lnLFinal: 'ln Ω_L(final)',
    describePeak: (N: number, relW: number, lnP: number, lnR: number, ratioStr: string) =>
      `Multiplicity peak for N = ${N}: relative width 1/√N = ${relW.toFixed(4)}, ln Ω_peak = ${lnP.toFixed(2)}, ln(Ω/Ω_peak) = ${signed(lnR, 2)}, Ω/Ω_peak = ${ratioStr}.`,
    describeStirling: (N: number, err0: number, err1: number, bound: number, extPct: number) =>
      `Stirling and extensivity at N = ${N}: 2-term error ${err0.toFixed(3)}, 3-term error ${sci(err1, 3)}, 1/(12N) = ${sci(bound, 3)}, extensivity discrepancy ${sci(extPct, 3)}%.`,
    describeSub: (lnA1: number, dSA: number, dSB: number, dSTot: number) =>
      `Two N = 300 subsystems: ln Ω_L(final) = ${lnA1.toFixed(2)}, ΔS_L/k_B = ${signed(dSA, 2)}, ΔS_R/k_B = ${signedWithPlus(dSB, 2)}, ΔS_tot/k_B = ${signedWithPlus(dSTot, 2)}.`,
  },
  he: {
    task: {
      narrowing: `הזיזו את ${iso('N')} מ-${iso('10')} עד ${iso('10,000')} ב-${iso('δ = 0.10')}. כמה מהר קורס היחס ${iso('Ω(N, n)/Ω_peak')} בעוד הרוחב היחסי ${iso('1/√N')} קטן פי ${iso('√1000')}?`,
      stirling: `פתחו את תצוגת סטירלינג ואקסטנסיביות והעלו את ${iso('N')} מ-${iso('20')} ל-${iso('200,000')}. השוו כיצד שגיאת הקירוב התלת-איברי עוקבת אחרי ${iso('1/(12N)')} וכיצד פער האקסטנסיביות דועך.`,
      'two-subsystems': `פתחו את תצוגת שתי תת-המערכות ושנו את ${iso('n_L')} ואת ${iso('n_R0')}. האם תת-מערכת ${iso('L')} יכולה לאבד אנטרופיה (${iso('ΔS_L < 0')}) בעוד המערכת הכוללת עדיין צוברת אנטרופיה (${iso('ΔS_tot > 0')})?`,
    } satisfies Record<MultiplicityTaskId, string>,
    label: `איור חי: שלוש תצוגות של ריבוי מצבים ואנטרופיית בולצמן — התחדדות שיא ריבוי המצבים עם ${iso('N')}, שגיאת קירוב סטירלינג ופער האקסטנסיביות ב-${iso('N')} סופי, ושינויי האנטרופיה המצומדים של שתי תת-מערכות בלתי תלויות.`,
    keys: 'במקלדת: מקש Enter מחליף תצוגה; מקשי החצים ימינה ושמאלה משנים את המחוון הראשי.',
    viewGroup: 'תצוגה',
    view: {
      peak: 'שיא ריבוי המצבים',
      stirling: 'סטירלינג ואקסטנסיביות',
      subsystems: 'שתי תת-מערכות',
    } satisfies Record<MultiplicityView, string>,
    nObjects: `מספר העצמים ${iso('N')}`,
    offset: `היסט ${iso('δ = n/N − 0.5')}`,
    nHalf: `גודל תת-מערכת ${iso('N')}`,
    nL: `מצב סופי משמאל ${iso('n_L')} (מ-${iso('150')})`,
    nR0: `מצב התחלתי מימין ${iso('n_R0')} (ל-${iso('150')})`,
    reset: 'איפוס',
    xPeak: `שיעור אכלוס ${iso('n / N')}`,
    yPeak: `ריבוי מצבים יחסי ${iso('Ω / Ω_peak')}`,
    exactLegend: `מדויק ${iso('Ω/Ω_peak')}`,
    gaussLegend: 'גאוסית',
    zoomNote: `תקריב סביב ${iso('0.5')}`,
    xStirling: `${iso('N')} (לוגריתמי)`,
    yStirling: 'שגיאת סטירלינג מוחלטת (לוג׳)',
    xExt: `${iso('N')} (לוגריתמי)`,
    yExt: `פער אקסטנסיביות ${iso('%')} (לוג׳)`,
    err2Label: 'שגיאת 2 איברים',
    err3Label: 'שגיאת 3 איברים',
    boundLabel: '1/(12N)',
    extLabel: 'פער אקסטנסיביות',
    xSub: `אכלוס ${iso('n')} (${iso('N = 300')})`,
    ySub: `${iso('S(n) / k_B = ln Ω(300, n)')}`,
    barTitle: `שינוי אנטרופיה ${iso('ΔS / k_B')}`,
    relWidth: 'σ/(N/2)',
    lnPeak: 'ln Ω_peak',
    lnRel: 'ln(Ω/Ω_peak)',
    ratio: 'Ω/Ω_peak',
    lnLFinal: 'ln Ω_L′',
    describePeak: (N: number, relW: number, lnP: number, lnR: number, ratioStr: string) =>
      `שיא ריבוי המצבים עבור ${iso(`N = ${N}`)}: רוחב יחסי ${iso(`1/√N = ${relW.toFixed(4)}`)}, ${iso(`ln Ω_peak = ${lnP.toFixed(2)}`)}, ${iso(`ln(Ω/Ω_peak) = ${signed(lnR, 2)}`)}, ${iso(`Ω/Ω_peak = ${ratioStr}`)}.`,
    describeStirling: (N: number, err0: number, err1: number, bound: number, extPct: number) =>
      `סטירלינג ואקסטנסיביות ב-${iso(`N = ${N}`)}: שגיאת 2 איברים ${iso(err0.toFixed(3))}, שגיאת 3 איברים ${iso(sci(err1, 3))}, ${iso(`1/(12N) = ${sci(bound, 3)}`)}, פער אקסטנסיביות ${iso(`${sci(extPct, 3)}%`)}.`,
    describeSub: (lnA1: number, dSA: number, dSB: number, dSTot: number) =>
      `שתי תת-מערכות ${iso('N = 300')}: ${iso(`ln Ω_L′ = ${lnA1.toFixed(2)}`)}, ${iso(`ΔS_L/k_B = ${signed(dSA, 2)}`)}, ${iso(`ΔS_R/k_B = ${signedWithPlus(dSB, 2)}`)}, ${iso(`ΔS_tot/k_B = ${signedWithPlus(dSTot, 2)}`)}.`,
  },
} satisfies Record<Lang, unknown>;

/** Precompute Stirling error curves over N ∈ [10, 10000] and extensivity curve over N ∈ [20, 200000]. */
function buildStirlingCurves() {
  const stirN: number[] = [];
  const err0: number[] = [];
  const err1: number[] = [];
  const bound: number[] = [];
  const stepsS = 90;
  let prev = -1;
  for (let i = 0; i <= stepsS; i++) {
    const n = Math.round(10 * (10000 / 10) ** (i / stepsS));
    if (n === prev) continue;
    prev = n;
    const ex = exactLogFactorial(n);
    stirN.push(n);
    err0.push(ex - stirlingLogFactorial(n, 0));
    err1.push(ex - stirlingLogFactorial(n, 1));
    bound.push(1 / (12 * n));
  }

  const extN: number[] = [];
  const extPct: number[] = [];
  const stepsE = 80;
  let prevE = -1;
  for (let i = 0; i <= stepsE; i++) {
    let n = Math.round(20 * (200000 / 20) ** (i / stepsE));
    if (n % 2 !== 0) n += 1;
    n = clamp(n, 20, 200000);
    if (n === prevE) continue;
    prevE = n;
    extN.push(n);
    extPct.push(extensivityCheck(n).relativeDiscrepancy * 100);
  }
  return { stirN, err0, err1, bound, extN, extPct };
}

/** Precompute S(n)/k_B = ln Ω(300, n) for n = 0..300. */
function buildSubCurve(): Float64Array {
  const counts = new Int32Array(N_SUB + 1);
  for (let i = 0; i <= N_SUB; i++) counts[i] = i;
  return logMultiplicityArray(N_SUB, counts);
}

export default function MultiplicityPeak(props: MultiplicityPeakProps) {
  const figId = props.id ?? 'fig-8-1b';
  const L = TEXT[props.lang];
  const dir = props.lang === 'he' ? 'rtl' : 'ltr';
  const narrow = useNarrow();

  const base = useMemo(
    () => ({
      view: (props.view && VIEW_LIST.includes(props.view) ? props.view : 'peak') as MultiplicityView,
      nObjects: snapToStop(props.nObjects, N_STOPS, 100),
      offsetFrac: Math.round(cleanNum(props.offsetFrac, 0, 0.3, 0.1) * 50) / 50,
      nHalf: snapToStop(props.nHalf, NHALF_STOPS, 200),
      nL: cleanInt(props.nL, 110, 150, 145),
      nR0: cleanInt(props.nR0, 150, 295, 280),
    }),
    [props.view, props.nObjects, props.offsetFrac, props.nHalf, props.nL, props.nR0],
  );

  const [view, setView] = useState<MultiplicityView>(base.view);
  const [nObjects, setNObjects] = useState<number>(base.nObjects);
  const [offsetFrac, setOffsetFrac] = useState<number>(base.offsetFrac);
  const [nHalf, setNHalf] = useState<number>(base.nHalf);
  const [nL, setNL] = useState<number>(base.nL);
  const [nR0, setNR0] = useState<number>(base.nR0);
  const [live, setLive] = useState<string>('');

  const touched = useRef({ highN: false, stirlingSeen: false, subSeen: false });
  const tasks: TaskDef[] = (props.tasks ?? []).map((id) => ({ id, label: L.task[id] }));

  // Static precomputed curves
  const stirlingCurves = useMemo(() => buildStirlingCurves(), []);
  const subCurve = useMemo(() => buildSubCurve(), []);

  useEffect(
    () =>
      subscribeSteps(figId, (st) => {
        if (typeof st.view === 'string' && (VIEW_LIST as string[]).includes(st.view)) {
          setView(st.view as MultiplicityView);
        }
        if (typeof st.nObjects === 'number') setNObjects(snapToStop(st.nObjects, N_STOPS, 100));
        if (typeof st.offsetFrac === 'number') setOffsetFrac(Math.round(cleanNum(st.offsetFrac, 0, 0.3, 0.1) * 50) / 50);
        if (typeof st.nHalf === 'number') setNHalf(snapToStop(st.nHalf, NHALF_STOPS, 200));
        if (typeof st.nL === 'number') setNL(cleanInt(st.nL, 110, 150, 145));
        if (typeof st.nR0 === 'number') setNR0(cleanInt(st.nR0, 150, 295, 280));
      }),
    [figId],
  );

  // ---- View 0 (peak) computed values
  const peakK = Math.floor(nObjects / 2);
  const lnPeak = logMultiplicity(nObjects, peakK);
  const peakProb = probability(nObjects, peakK);
  const relWidth = peakRelativeWidth(nObjects);
  const nMark = clamp(Math.round(nObjects * (0.5 + offsetFrac)), 0, nObjects);
  const lnRel = logRelativeToPeak(nObjects, nMark);
  const ratioStr = fmtSuppression(lnRel);

  // ---- View 1 (stirling) computed values
  const exHalf = exactLogFactorial(nHalf);
  const err0Now = exHalf - stirlingLogFactorial(nHalf, 0);
  const err1Now = exHalf - stirlingLogFactorial(nHalf, 1);
  const boundNow = 1 / (12 * nHalf);
  const extNow = extensivityCheck(nHalf);
  const extPctNow = extNow.relativeDiscrepancy * 100;

  // ---- View 2 (subsystems) computed values
  const subNow = useMemo(() => twoSubsystemChange(N_SUB, N_EQ, nL, N_SUB, nR0, N_EQ), [nL, nR0]);

  const liveSummary =
    view === 'peak'
      ? L.describePeak(nObjects, relWidth, lnPeak, lnRel, ratioStr)
      : view === 'stirling'
        ? L.describeStirling(nHalf, err0Now, err1Now, boundNow, extPctNow)
        : L.describeSub(subNow.lnA1, subNow.deltaSAOverKb, subNow.deltaSBOverKb, subNow.deltaSTotOverKb);

  useEffect(() => {
    setLive(liveSummary);
    if (view === 'peak' && nObjects >= 1000) touched.current.highN = true;
    if (view === 'stirling') touched.current.stirlingSeen = true;
    if (view === 'subsystems') touched.current.subSeen = true;
    const t = props.tasks;
    if (!t) return;
    if (t.includes('narrowing') && touched.current.highN) markTask(`${figId}:narrowing`);
    if (t.includes('stirling') && touched.current.stirlingSeen && nHalf >= 2000) markTask(`${figId}:stirling`);
    if (t.includes('two-subsystems') && touched.current.subSeen) markTask(`${figId}:two-subsystems`);
  }, [view, nObjects, offsetFrac, nHalf, nL, nR0, liveSummary]);

  const draw = ({ ctx, view: vw, palette: p }: FrameInfo) => {
    if (view === 'peak') {
      // ---- VIEW 0: Multiplicity peak Ω(N, n) / Ω(N, N/2) vs Gaussian
      const zoomed = nObjects >= 1000;
      let xMin = 0;
      let xMax = 1;
      if (zoomed) {
        const needed = Math.max(0.04, offsetFrac + 0.03);
        const span = needed <= 0.05 ? 0.05 : needed <= 0.1 ? 0.1 : needed <= 0.15 ? 0.15 : needed <= 0.25 ? 0.25 : 0.35;
        xMin = Number((0.5 - span).toFixed(2));
        xMax = Number((0.5 + span).toFixed(2));
      }

      const box = insetBox(
        { x: 0, y: 0, w: vw.w, h: vw.h },
        narrow ? { l: 50, r: 16, t: 24, b: 42 } : { l: 58, r: 22, t: 26, b: 46 },
      );
      const xTicks = zoomed ? niceTicks(xMin, xMax, narrow ? 4 : 6) : [0, 0.25, 0.5, 0.75, 1];
      const plot = makePlot(
        box,
        { min: xMin, max: xMax, ticks: xTicks, label: L.xPeak, format: (v) => v.toFixed(zoomed ? 2 : 2) },
        { min: 0, max: 1.08, ticks: [0, 0.25, 0.5, 0.75, 1], label: L.yPeak, format: (v) => v.toFixed(2) },
      );
      drawAxes(ctx, plot, p, { dir });

      // Shaded ±σ band around 0.5 (σ/N = 1/(2√N) = relWidth / 2)
      const sigFrac = relWidth / 2;
      const bL = plot.px(Math.max(xMin, 0.5 - sigFrac));
      const bR = plot.px(Math.min(xMax, 0.5 + sigFrac));
      ctx.save();
      ctx.fillStyle = withAlpha(p.cold, 0.15);
      ctx.fillRect(bL, box.y, Math.max(1, bR - bL), box.h);

      // Peak centerline at 0.5
      ctx.strokeStyle = withAlpha(p.ink3, 0.65);
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(plot.px(0.5), box.y);
      ctx.lineTo(plot.px(0.5), box.y + box.h);
      ctx.stroke();
      ctx.setLineDash([]);

      // Sample integer counts across visible [xMin, xMax]
      const kLo = Math.max(0, Math.floor(xMin * nObjects));
      const kHi = Math.min(nObjects, Math.ceil(xMax * nObjects));
      const countSpan = kHi - kLo;
      const stride = Math.max(1, Math.floor(countSpan / 320));
      const sampleK: number[] = [];
      for (let k = kLo; k <= kHi; k += stride) sampleK.push(k);
      if (sampleK[sampleK.length - 1] !== kHi) sampleK.push(kHi);
      if (peakK >= kLo && peakK <= kHi && !sampleK.includes(peakK)) {
        sampleK.push(peakK);
        sampleK.sort((a, b) => a - b);
      }

      const lnArr = logMultiplicityArray(nObjects, sampleK);
      const gaussPeak = gaussianMultiplicityFraction(nObjects, [nObjects / 2])[0];

      // Clip inside plot box
      ctx.beginPath();
      ctx.rect(box.x, box.y - 2, box.w, box.h + 4);
      ctx.clip();

      // Shaded fill under exact curve
      ctx.fillStyle = withAlpha(p.entropy, 0.14);
      ctx.beginPath();
      ctx.moveTo(plot.px(sampleK[0] / nObjects), plot.py(0));
      for (let i = 0; i < sampleK.length; i++) {
        ctx.lineTo(plot.px(sampleK[i] / nObjects), plot.py(Math.exp(lnArr[i] - lnPeak)));
      }
      ctx.lineTo(plot.px(sampleK[sampleK.length - 1] / nObjects), plot.py(0));
      ctx.closePath();
      ctx.fill();

      // Exact curve (solid)
      ctx.strokeStyle = p.entropy;
      ctx.lineWidth = 2.4;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      for (let i = 0; i < sampleK.length; i++) {
        const sx = plot.px(sampleK[i] / nObjects);
        const sy = plot.py(Math.exp(lnArr[i] - lnPeak));
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.stroke();

      // Discrete dots for small N <= 50 so binomial discreteness is visible
      if (nObjects <= 50) {
        ctx.fillStyle = p.entropy;
        for (let i = 0; i < sampleK.length; i++) {
          const sx = plot.px(sampleK[i] / nObjects);
          const sy = plot.py(Math.exp(lnArr[i] - lnPeak));
          ctx.beginPath();
          ctx.arc(sx, sy, 2.7, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Gaussian approximation curve (dashed) — dense smooth sampling in visible range
      ctx.strokeStyle = p.hot;
      ctx.lineWidth = 1.9;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      const gSamples = 240;
      const gCounts = new Float64Array(gSamples + 1);
      for (let i = 0; i <= gSamples; i++) {
        const f = xMin + ((xMax - xMin) * i) / gSamples;
        gCounts[i] = f * nObjects;
      }
      const gVals = gaussianMultiplicityFraction(nObjects, gCounts);
      for (let i = 0; i <= gSamples; i++) {
        const sx = plot.px(gCounts[i] / nObjects);
        const sy = plot.py(gVals[i] / gaussPeak);
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();

      // Offset marker at n = round(N * (0.5 + offsetFrac))
      const xMark = nMark / nObjects;
      const yMark = Math.exp(lnRel);
      drawMarker(ctx, plot, xMark, yMark, p.accent, { guides: true, radius: 5.5 });

      // Marker label
      ctx.save();
      ctx.font = `600 11px ${p.fontUi}`;
      ctx.direction = 'ltr';
      const mx = plot.px(xMark);
      const my = plot.py(yMark);
      const labelRight = mx < box.x + box.w - 92;
      ctx.textAlign = labelRight ? 'left' : 'right';
      ctx.textBaseline = 'bottom';
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = withAlpha(p.paper, 0.9);
      const tag = `n/N = ${xMark.toFixed(2)} (${ratioStr})`;
      const tx = labelRight ? mx + 8 : mx - 8;
      const ty = Math.min(box.y + box.h - 10, Math.max(box.y + 18, my - 6));
      ctx.strokeText(tag, tx, ty);
      ctx.fillStyle = p.accent;
      ctx.fillText(tag, tx, ty);

      // Top legend bar (exact solid, Gaussian dashed, optional zoom badge + peak P(N/2))
      ctx.font = `600 11px ${p.fontUi}`;
      ctx.textBaseline = 'middle';
      const ly = box.y - 12;
      let lx = box.x + 2;
      ctx.strokeStyle = p.entropy;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(lx, ly);
      ctx.lineTo(lx + 16, ly);
      ctx.stroke();
      ctx.direction = dir;
      ctx.textAlign = 'left';
      ctx.fillStyle = p.ink;
      ctx.fillText(L.exactLegend, lx + 20, ly);
      lx += 20 + ctx.measureText(L.exactLegend).width + 12;

      ctx.strokeStyle = p.hot;
      ctx.lineWidth = 1.9;
      ctx.setLineDash([5, 3]);
      ctx.beginPath();
      ctx.moveTo(lx, ly);
      ctx.lineTo(lx + 16, ly);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = p.ink;
      ctx.fillText(L.gaussLegend, lx + 20, ly);

      // Right-aligned zoom / P_peak note
      ctx.textAlign = 'right';
      ctx.direction = zoomed ? dir : 'ltr';
      ctx.fillStyle = p.ink2;
      const rightNote = zoomed ? L.zoomNote : `P(N/2) = ${peakProb.toFixed(3)}`;
      ctx.fillText(rightNote, box.x + box.w - 2, ly);
      ctx.restore();
      return;
    }

    if (view === 'stirling') {
      // ---- VIEW 1: Left Stirling error log-log, Right Extensivity discrepancy (%) log-log
      const leftReg = narrow ? { x: 0, y: 0, w: vw.w, h: vw.h * 0.5 } : { x: 0, y: 0, w: vw.w * 0.5, h: vw.h };
      const rightReg = narrow ? { x: 0, y: vw.h * 0.5, w: vw.w, h: vw.h * 0.5 } : { x: vw.w * 0.5, y: 0, w: vw.w * 0.5, h: vw.h };

      // Left panel: Stirling absolute error over N ∈ [10, 10000]
      const lBox = insetBox(leftReg, narrow ? { l: 54, r: 16, t: 24, b: 40 } : { l: 56, r: 14, t: 26, b: 44 });
      const lPlot = makePlot(
        lBox,
        { min: 10, max: 10000, scale: 'log', ticks: [10, 100, 1000, 10000], label: L.xStirling },
        { min: 1e-6, max: 20, scale: 'log', ticks: [1e-6, 1e-4, 1e-2, 1, 10], label: L.yStirling },
      );
      drawAxes(ctx, lPlot, p, { dir });

      const drawLogPoly = (plot: ReturnType<typeof makePlot>, xs: number[], ys: number[], color: string, width: number, dash: number[] = []) => {
        ctx.save();
        ctx.beginPath();
        ctx.rect(plot.box.x, plot.box.y - 2, plot.box.w, plot.box.h + 4);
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
      };

      drawLogPoly(lPlot, stirlingCurves.stirN, stirlingCurves.err0, p.hot, 2.2);
      drawLogPoly(lPlot, stirlingCurves.stirN, stirlingCurves.err1, p.cold, 2.6);
      drawLogPoly(lPlot, stirlingCurves.stirN, stirlingCurves.bound, p.ink, 1.5, [5, 4]);

      if (nHalf <= 10000) {
        const sx = lPlot.px(nHalf);
        ctx.save();
        ctx.strokeStyle = withAlpha(p.accent, 0.6);
        ctx.lineWidth = 1.2;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(sx, lBox.y);
        ctx.lineTo(sx, lBox.y + lBox.h);
        ctx.stroke();
        ctx.restore();
        drawMarker(ctx, lPlot, nHalf, err0Now, p.hot, { radius: 4.5 });
        drawMarker(ctx, lPlot, nHalf, err1Now, p.cold, { radius: 4.5 });
      } else {
        ctx.save();
        ctx.font = `600 10.5px ${p.fontUi}`;
        ctx.direction = 'ltr';
        ctx.fillStyle = p.accent;
        ctx.textAlign = 'right';
        ctx.textBaseline = 'top';
        ctx.fillText(`N = ${nHalf.toLocaleString('en')} →`, lBox.x + lBox.w - 4, lBox.y + 4);
        ctx.restore();
      }

      // Left legend (measured dynamically so EN and HE labels never collide)
      ctx.save();
      ctx.font = `600 10.5px ${p.fontUi}`;
      ctx.textBaseline = 'middle';
      ctx.direction = dir;
      ctx.textAlign = 'left';
      const lLy = lBox.y - 12;
      const t2 = `━ ${L.err2Label}`;
      const t3 = `━ ${L.err3Label}`;
      ctx.fillStyle = p.hot;
      ctx.fillText(t2, lBox.x, lLy);
      ctx.fillStyle = p.cold;
      ctx.fillText(t3, lBox.x + ctx.measureText(t2).width + 10, lLy);
      ctx.direction = 'ltr';
      ctx.fillStyle = p.ink;
      ctx.textAlign = 'right';
      ctx.fillText(`┄ ${L.boundLabel}`, lBox.x + lBox.w, lLy);
      ctx.restore();

      // Right panel: Extensivity discrepancy (%) over N ∈ [20, 200000]
      const rBox = insetBox(rightReg, narrow ? { l: 54, r: 16, t: 24, b: 40 } : { l: 56, r: 16, t: 26, b: 44 });
      const rPlot = makePlot(
        rBox,
        { min: 15, max: 250000, scale: 'log', ticks: decadeTicks(15, 250000, 5), label: L.xExt },
        { min: 1e-3, max: 10, scale: 'log', ticks: [1e-3, 1e-2, 1e-1, 1, 10], label: L.yExt },
      );
      drawAxes(ctx, rPlot, p, { dir });

      drawLogPoly(rPlot, stirlingCurves.extN, stirlingCurves.extPct, p.entropy, 2.4);
      drawMarker(ctx, rPlot, nHalf, extPctNow, p.accent, { guides: true, radius: 5.5 });

      ctx.save();
      ctx.font = `600 11px ${p.fontUi}`;
      ctx.direction = 'ltr';
      const mx = rPlot.px(nHalf);
      const my = rPlot.py(extPctNow);
      const placeLeft = mx > rBox.x + rBox.w * 0.58;
      ctx.textAlign = placeLeft ? 'right' : 'left';
      ctx.textBaseline = 'bottom';
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = withAlpha(p.paper, 0.9);
      const extTag = `${sci(extPctNow, 3)}%`;
      const tx = placeLeft ? mx - 8 : mx + 8;
      const ty = Math.max(rBox.y + 16, my - 6);
      ctx.strokeText(extTag, tx, ty);
      ctx.fillStyle = p.accent;
      ctx.fillText(extTag, tx, ty);

      // Right title note
      ctx.font = `600 10.5px ${p.fontUi}`;
      ctx.direction = dir;
      ctx.textAlign = dir === 'rtl' ? 'right' : 'left';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = p.entropy;
      ctx.fillText(L.extLabel, dir === 'rtl' ? rBox.x + rBox.w : rBox.x, rBox.y - 12);
      ctx.restore();
      return;
    }

    // ---- VIEW 2: Two independent N = 300 subsystems L & R
    const leftReg = narrow ? { x: 0, y: 0, w: vw.w, h: vw.h * 0.56 } : { x: 0, y: 0, w: vw.w * 0.58, h: vw.h };
    const rightReg = narrow ? { x: 0, y: vw.h * 0.56, w: vw.w, h: vw.h * 0.44 } : { x: vw.w * 0.58, y: 0, w: vw.w * 0.42, h: vw.h };

    // Left panel: S(n)/k_B = ln Ω(300, n) curve with L and R transition arrows
    const lBox = insetBox(leftReg, narrow ? { l: 54, r: 16, t: 20, b: 40 } : { l: 58, r: 16, t: 20, b: 46 });
    const sPlot = makePlot(
      lBox,
      { min: 0, max: N_SUB, ticks: [0, 50, 100, 150, 200, 250, 300], label: L.xSub, format: (v) => String(v) },
      { min: 0, max: 225, ticks: [0, 50, 100, 150, 200], label: L.ySub, format: (v) => String(v) },
    );
    drawAxes(ctx, sPlot, p, { dir });

    // Peak vertical reference at n = 150
    ctx.save();
    ctx.strokeStyle = withAlpha(p.ink3, 0.65);
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(sPlot.px(N_EQ), lBox.y);
    ctx.lineTo(sPlot.px(N_EQ), lBox.y + lBox.h);
    ctx.stroke();
    ctx.setLineDash([]);

    // Full S(n)/k_B curve
    ctx.strokeStyle = withAlpha(p.entropy, 0.72);
    ctx.lineWidth = 2.2;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let k = 0; k <= N_SUB; k += 2) {
      const sx = sPlot.px(k);
      const sy = sPlot.py(subCurve[k]);
      if (k === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.stroke();

    // Highlight R arc from nR0 to 150 in p.work
    if (nR0 > N_EQ) {
      ctx.strokeStyle = p.work;
      ctx.lineWidth = 3.4;
      ctx.beginPath();
      for (let k = N_EQ; k <= nR0; k++) {
        const sx = sPlot.px(k);
        const sy = sPlot.py(subCurve[k]);
        if (k === N_EQ) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.stroke();
    }

    // Highlight L arc from 150 down to nL in p.hot
    if (nL < N_EQ) {
      ctx.strokeStyle = p.hot;
      ctx.lineWidth = 3.4;
      ctx.beginPath();
      for (let k = nL; k <= N_EQ; k++) {
        const sx = sPlot.px(k);
        const sy = sPlot.py(subCurve[k]);
        if (k === nL) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.stroke();
    }
    ctx.restore();

    // Arrows showing L: 150 -> nL (ΔS_L < 0) and R: nR0 -> 150 (ΔS_R > 0)
    const xEq = sPlot.px(N_EQ);
    const yEq = sPlot.py(subNow.lnA0);
    const xL = sPlot.px(nL);
    const yL = sPlot.py(subNow.lnA1);
    const xR0 = sPlot.px(nR0);
    const yR0 = sPlot.py(subNow.lnB0);

    // Arrow R (from nR0 up-left to 150, offset slightly inside curve for crisp visibility)
    if (nR0 > N_EQ) {
      arrow(ctx, xR0 - 4, yR0 - 6, xEq + 8, yEq + 6, { color: p.work, width: 2.2, head: 9 });
    }
    // Arrow L (from 150 down-left to nL, placed slightly above dome so even small 150->145 is legible)
    if (nL < N_EQ) {
      const lift = 12;
      arrow(ctx, xEq - 2, yEq - lift, Math.min(xEq - 14, xL), yL - lift, { color: p.hot, width: 2.2, head: 8 });
    }

    // Dots for L and R endpoints
    const dot = (sx: number, sy: number, color: string, hollow = false) => {
      ctx.save();
      ctx.fillStyle = hollow ? p.paper : color;
      ctx.strokeStyle = hollow ? color : p.paper;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(sx, sy, 4.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    };

    dot(xR0, yR0, p.work, true);
    dot(xEq, yEq, p.entropy, false);
    dot(xL, yL, p.hot, false);

    // Clean L and R annotations
    ctx.save();
    ctx.font = `600 11.5px ${p.fontUi}`;
    ctx.direction = 'ltr';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = withAlpha(p.paper, 0.92);
    const lTag = `L: 150→${nL}`;
    const lxPos = Math.max(lBox.x + 42, (xEq + xL) / 2 - 14);
    const lyPos = Math.max(lBox.y + 16, yEq - 18);
    ctx.strokeText(lTag, lxPos, lyPos);
    ctx.fillStyle = p.hot;
    ctx.fillText(lTag, lxPos, lyPos);

    const rTag = `R: ${nR0}→150`;
    const rxPos = clamp((xR0 + xEq) / 2 + 12, lBox.x + 50, lBox.x + lBox.w - 44);
    const ryPos = clamp((yR0 + yEq) / 2 + 18, lBox.y + 30, lBox.y + lBox.h - 10);
    ctx.strokeText(rTag, rxPos, ryPos);
    ctx.fillStyle = p.work;
    ctx.fillText(rTag, rxPos, ryPos);
    ctx.restore();

    // ---- Right panel: Bar chart of ΔS_L, ΔS_R, ΔS_tot
    const rBox = insetBox(rightReg, narrow ? { l: 54, r: 16, t: 24, b: 34 } : { l: 56, r: 16, t: 28, b: 46 });
    const yMin = Math.min(-25, Math.floor(subNow.deltaSAOverKb / 10) * 10 - 15);
    const yMax = Math.max(40, Math.ceil(Math.max(subNow.deltaSBOverKb, subNow.deltaSTotOverKb, 20) / 25) * 25 + 20);
    const yTicks = niceTicks(yMin, yMax, 5);
    const barPlot = makePlot(
      rBox,
      { min: 0, max: 3, ticks: [], label: undefined },
      { min: yMin, max: yMax, ticks: yTicks, label: L.barTitle },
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
    // Left spine
    ctx.strokeStyle = p.ink2;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(rBox.x, rBox.y);
    ctx.lineTo(rBox.x, rBox.y + rBox.h);
    ctx.stroke();

    // Y-axis title
    ctx.save();
    ctx.font = `600 12px ${p.fontUi}`;
    ctx.fillStyle = p.ink;
    ctx.direction = dir;
    ctx.textAlign = 'center';
    ctx.translate(rBox.x - 42, rBox.y + rBox.h / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.textBaseline = 'top';
    ctx.fillText(L.barTitle, 0, 0);
    ctx.restore();

    const bars = [
      { label: 'ΔS_L', value: subNow.deltaSAOverKb, color: p.hot },
      { label: 'ΔS_R', value: subNow.deltaSBOverKb, color: p.work },
      { label: 'ΔS_tot', value: subNow.deltaSTotOverKb, color: p.entropy },
    ];
    const y0 = barPlot.py(0);
    const barW = Math.min(44, (rBox.w / 3) * 0.56);

    bars.forEach((b, idx) => {
      const cx = barPlot.px(idx + 0.5);
      const yVal = barPlot.py(b.value);
      const top = Math.min(y0, yVal);
      const h = Math.abs(yVal - y0);

      if (h > 1.2) {
        ctx.fillStyle = withAlpha(b.color, 0.85);
        ctx.strokeStyle = b.color;
        ctx.lineWidth = 1.5;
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
      const valText = idx === 0 ? signed(b.value, 2) : signedWithPlus(b.value, 2);
      if (b.value >= 0) {
        ctx.textBaseline = 'bottom';
        ctx.fillText(valText, cx, top - 4);
      } else {
        ctx.textBaseline = 'top';
        ctx.fillText(valText, cx, top + h + 4);
      }

      ctx.font = `600 11.5px ${p.fontUi}`;
      ctx.fillStyle = b.color;
      ctx.textBaseline = 'top';
      ctx.fillText(b.label, cx, rBox.y + rBox.h + 8);
    });
    ctx.restore();
  };

  const { canvasRef, invalidate } = useFigureCanvas(draw, { worldWidth: 1, worldHeight: 1, animate: false });
  useEffect(invalidate, [view, nObjects, offsetFrac, nHalf, nL, nR0, narrow, props.lang]);

  const resetAll = () => {
    setView(base.view);
    setNObjects(base.nObjects);
    setOffsetFrac(base.offsetFrac);
    setNHalf(base.nHalf);
    setNL(base.nL);
    setNR0(base.nR0);
  };

  const nIdx = N_STOPS.indexOf(nObjects as (typeof N_STOPS)[number]);
  const nHalfIdx = NHALF_STOPS.indexOf(nHalf as (typeof NHALF_STOPS)[number]);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Enter') {
      const i = VIEW_LIST.indexOf(view);
      setView(VIEW_LIST[(i + 1) % VIEW_LIST.length]);
    } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      const dirStep = e.key === 'ArrowRight' ? 1 : -1;
      if (view === 'peak') {
        const nextIdx = clamp((nIdx < 0 ? 3 : nIdx) + dirStep, 0, N_STOPS.length - 1);
        setNObjects(N_STOPS[nextIdx]);
      } else if (view === 'stirling') {
        const nextIdx = clamp((nHalfIdx < 0 ? 1 : nHalfIdx) + dirStep, 0, NHALF_STOPS.length - 1);
        setNHalf(NHALF_STOPS[nextIdx]);
      } else {
        setNL((v) => clamp(v + dirStep, 110, 150));
      }
    } else {
      return;
    }
    e.preventDefault();
  };

  const aspect =
    view === 'peak'
      ? narrow
        ? 1.1
        : 1.9
      : narrow
        ? 0.72
        : 1.95;

  return (
    <SimShell
      fig={figId}
      lang={props.lang}
      label={`${L.label} ${liveSummary} ${L.keys}`}
      canvasRef={canvasRef}
      aspect={aspect}
      live={live}
      tasks={tasks}
      onReset={resetAll}
      onKeyDown={onKeyDown}
      readout={
        view === 'peak' ? (
          <span class="gas-readout">
            <span>
              <bdi class="ltr">
                N = <b class="q">{nObjects}</b>
              </bdi>
            </span>
            <span>
              <bdi class="ltr">
                {L.relWidth} = <b class="q">{relWidth.toFixed(4)}</b>
              </bdi>
            </span>
            <span>
              <bdi class="ltr">
                {L.lnPeak} = <b class="q">{lnPeak.toFixed(2)}</b>
              </bdi>
            </span>
            <span>
              <bdi class="ltr">
                {L.lnRel} = <b class="q">{signed(lnRel, 2)}</b>
              </bdi>
            </span>
            <span>
              <bdi class="ltr">
                {L.ratio} = <b class="q">{ratioStr}</b>
              </bdi>
            </span>
          </span>
        ) : view === 'stirling' ? (
          <span class="gas-readout">
            <span>
              <bdi class="ltr">
                N = <b class="q">{nHalf}</b>
              </bdi>
            </span>
            <span>
              {L.err2Label}:{' '}
              <bdi class="ltr">
                <b class="q">{err0Now.toFixed(3)}</b>
              </bdi>
            </span>
            <span>
              {L.err3Label}:{' '}
              <bdi class="ltr">
                <b class="q">{sci(err1Now, 3)}</b>
              </bdi>
            </span>
            <span>
              <bdi class="ltr">
                {L.boundLabel} = <b class="q">{sci(boundNow, 3)}</b>
              </bdi>
            </span>
            <span>
              {L.extLabel}:{' '}
              <bdi class="ltr">
                <b class="q">{sci(extPctNow, 3)}</b>%
              </bdi>
            </span>
          </span>
        ) : (
          <span class="gas-readout">
            <span>
              <bdi class="ltr">
                {L.lnLFinal} = <b class="q">{subNow.lnA1.toFixed(2)}</b>
              </bdi>
            </span>
            <span>
              <bdi class="ltr">
                ΔS_L / k_B = <b class="q">{signed(subNow.deltaSAOverKb, 2)}</b>
              </bdi>
            </span>
            <span>
              <bdi class="ltr">
                ΔS_R / k_B = <b class="q">{signedWithPlus(subNow.deltaSBOverKb, 2)}</b>
              </bdi>
            </span>
            <span>
              <bdi class="ltr">
                ΔS_tot / k_B = <b class="q">{signedWithPlus(subNow.deltaSTotOverKb, 2)}</b>
              </bdi>
            </span>
          </span>
        )
      }
      controls={
        <>
          <div class="group" role="group" aria-label={L.viewGroup}>
            {VIEW_LIST.map((v) => (
              <Toggle key={v} label={L.view[v]} on={view === v} onChange={() => setView(v)} />
            ))}
          </div>
          <div class="group">
            <button type="button" class="toggle" onClick={resetAll}>
              {L.reset}
            </button>
          </div>
          {view === 'peak' && (
            <>
              <Slider
                label={L.nObjects}
                min={0}
                max={N_STOPS.length - 1}
                step={1}
                value={nIdx < 0 ? 3 : nIdx}
                format={(i) => N_STOPS[clamp(Math.round(i), 0, N_STOPS.length - 1)].toLocaleString('en')}
                onChange={(i) => setNObjects(N_STOPS[clamp(Math.round(i), 0, N_STOPS.length - 1)])}
              />
              <Slider
                label={L.offset}
                min={0}
                max={0.3}
                step={0.02}
                value={offsetFrac}
                format={(v) => `+${v.toFixed(2)}`}
                onChange={(v) => setOffsetFrac(Math.round(clamp(v, 0, 0.3) * 50) / 50)}
              />
            </>
          )}
          {view === 'stirling' && (
            <Slider
              label={L.nHalf}
              min={0}
              max={NHALF_STOPS.length - 1}
              step={1}
              value={nHalfIdx < 0 ? 1 : nHalfIdx}
              format={(i) => NHALF_STOPS[clamp(Math.round(i), 0, NHALF_STOPS.length - 1)].toLocaleString('en')}
              onChange={(i) => setNHalf(NHALF_STOPS[clamp(Math.round(i), 0, NHALF_STOPS.length - 1)])}
            />
          )}
          {view === 'subsystems' && (
            <>
              <Slider
                label={L.nL}
                min={110}
                max={150}
                step={1}
                value={nL}
                format={(v) => String(Math.round(v))}
                onChange={(v) => setNL(clamp(Math.round(v), 110, 150))}
              />
              <Slider
                label={L.nR0}
                min={150}
                max={295}
                step={5}
                value={nR0}
                format={(v) => String(Math.round(v))}
                onChange={(v) => setNR0(clamp(Math.round(v), 150, 295))}
              />
            </>
          )}
        </>
      }
    />
  );
}
