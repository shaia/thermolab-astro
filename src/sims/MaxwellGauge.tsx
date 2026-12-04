/**
 * Maxwell relations & gauge-entropy live figure (lesson 10.1, fig-10-1b).
 * Three views computed live from src/physics/potentials.ts:
 *  1. `maxwell`: log-log convergence of the relative Maxwell gap |Δ| at T = 300 K, V = 0.15 L (1 mol)
 *     for genuine van der Waals argon (O(h^2), slope 2.00) vs mismatched ideal S + vdW P (stuck at 0.119).
 *  2. `gauge`: noisy simulated pressure-gauge readings P(T, V) -> OLS slopes (∂P/∂T)_V -> integrated
 *     ΔS(V) with ±1σ error bars (ideal 10^21 atoms 1->2 L, exact 9.570 mJ/K; or 1 mol vdW argon
 *     0.20->0.40 L, exact 6.520 J/K).
 *  3. `rubber`: live OLS fit of the 13 clamped rubber-band readings (heating sweep 1 terracotta dots,
 *     cooling sweep 2 teal squares) with horizontal 295 K force split (85% entropic vs 15% energetic).
 *
 * Steps may set { view, pair, step, gas, noise, seed }.
 */

import { useEffect, useMemo, useState } from 'preact/hooks';
import type { Lang } from '~/i18n';
import { subscribeSteps } from '~/ui/steps';
import {
  ARGON_VDW_A,
  ARGON_VDW_B,
  K_B,
  M_ARGON,
  N_A,
  R_GAS,
  RUBBER_BAND_DATA,
  entropyFromGauge,
  gaugeReadings,
  helmholtzForm,
  maxwellCheck,
  monatomicIdealGas,
  pressureAt,
  rubberBandFit,
  vanDerWaalsGas,
} from '../physics/potentials';
import { useFigureCanvas, type FrameInfo } from './core/canvas';
import { withAlpha } from './core/ink';
import { drawAxes, drawCurve, drawMarker, insetBox, makePlot, niceTicks, type Box } from './core/plot';
import SimShell from './core/SimShell';
import { useNarrow } from './core/useNarrow';

export type MaxwellView = 'maxwell' | 'gauge' | 'rubber';
export type PairKind = 'genuine' | 'mismatched';
export type StepSize = 0.04 | 0.02 | 0.01 | 0.005;
export type GaugeGas = 'ideal' | 'vdw';
export type NoiseLevel = 0 | 0.002 | 0.005;

export interface MaxwellGaugeProps {
  id: string;
  lang: Lang;
  view?: MaxwellView;
  pair?: PairKind;
  step?: StepSize;
  gas?: GaugeGas;
  noise?: NoiseLevel;
  seed?: number;
}

const VIEWS: readonly MaxwellView[] = ['maxwell', 'gauge', 'rubber'];
const PAIRS: readonly PairKind[] = ['genuine', 'mismatched'];
const STEPS: readonly StepSize[] = [0.04, 0.02, 0.01, 0.005];
const GASES: readonly GaugeGas[] = ['ideal', 'vdw'];
const NOISES: readonly NoiseLevel[] = [0, 0.002, 0.005];

const MINUS = '−';
const iso = (s: string) => `\u2066${s}\u2069`;

const MAXWELL_T = 300;
const MAXWELL_V = 1.5e-4; // 0.15 L for 1 mol
const RUBBER_T_REF = 295;

function nearestStep(v: number): StepSize {
  let best: StepSize = 0.01;
  let bestDist = Infinity;
  for (const s of STEPS) {
    const d = Math.abs(v - s);
    if (d < bestDist) {
      bestDist = d;
      best = s;
    }
  }
  return best;
}

function nearestNoise(v: number): NoiseLevel {
  let best: NoiseLevel = 0.002;
  let bestDist = Infinity;
  for (const n of NOISES) {
    const d = Math.abs(v - n);
    if (d < bestDist) {
      bestDist = d;
      best = n;
    }
  }
  return best;
}

const STRINGS = {
  en: {
    label:
      'Live figure of Maxwell relations and entropy reconstruction: log-log convergence of the cross-derivative gap for genuine and mismatched pairs, noisy pressure-gauge entropy reconstruction with error bars, and linear fit of stretched rubber-band force versus temperature.',
    keys: 'Keys: left and right arrows cycle step size or noise level, Enter cycles views, R picks a new seed in gauge view.',
    viewGroup: 'View',
    viewName: {
      maxwell: 'Maxwell gap',
      gauge: 'Gauge entropy',
      rubber: 'Rubber band',
    } satisfies Record<MaxwellView, string>,
    pairGroup: 'Equation pair',
    pairName: {
      genuine: 'Genuine vdW',
      mismatched: 'Mismatched pair',
    } satisfies Record<PairKind, string>,
    stepGroup: 'Fractional step h',
    gasGroup: 'Gas',
    gasName: {
      ideal: 'Ideal gas',
      vdw: 'van der Waals',
    } satisfies Record<GaugeGas, string>,
    noiseGroup: 'Gauge noise',
    newSeed: 'New seed',
    // Maxwell axes & legends
    hAxis: 'fractional step h (log)',
    hAxisShort: 'step h (log)',
    gapAxis: 'relative Maxwell gap |Δ| (log)',
    gapAxisShort: 'gap |Δ| (log)',
    legGenuine: 'genuine vdW (∝ h²)',
    legGenuineShort: 'genuine vdW',
    legMismatched: 'mismatched (ideal S + vdW P)',
    legMismatchedShort: 'mismatched',
    legSlope2: 'slope 2 ref',
    // Gauge axes & legends
    tAxis: 'temperature T (K)',
    tAxisShort: 'T (K)',
    pAxisIdeal: 'gauge pressure P (kPa)',
    pAxisVdw: 'gauge pressure P (bar)',
    vAxis: 'volume V (L)',
    dsAxisIdeal: 'ΔS(V) (mJ/K)',
    dsAxisVdw: 'ΔS(V) (J/K)',
    legExact: 'exact ΔS(V)',
    legExactShort: 'exact',
    legMeasured: 'gauge ±1σ',
    legMeasuredShort: 'gauge ±1σ',
    legIdealRef: 'ideal gas ref',
    legIdealRefShort: 'ideal ref',
    legRawP: 'noisy P(T) + OLS fits',
    legRawPShort: 'P(T) fits',
    // Rubber axes & legends
    fAxis: 'tension f (N)',
    legSweep1: 'sweep 1 (heating)',
    legSweep1Short: 'heating',
    legSweep2: 'sweep 2 (cooling)',
    legSweep2Short: 'cooling',
    legFit: 'OLS fit f(T)',
    legFitShort: 'fit',
    barTitle: 'Force split at 295 K',
    barEntropic: 'entropic',
    barEnergetic: 'energetic',
    // Readout labels
    rGapGen: 'Genuine |Δ|',
    rGapMis: 'Mismatched |Δ|',
    rOrder: 'Observed order',
    rDsMeas: 'Gauge ΔS',
    rDsExact: 'Exact ΔS',
    rDsErr: '1σ uncertainty',
    rRbSlope: '(∂f/∂T)_L',
    rRbDsDl: '(∂S/∂L)_T',
    rRbEnt: 'Entropic at 295 K',
    describeMaxwell: (pair: string, step: number, gGen: number, gMis: number) =>
      `Maxwell gap (${pair}) at h = ${step}: genuine ${gGen.toExponential(1)}, mismatched ${gMis.toFixed(3)}.`,
    describeGauge: (gas: string, meas: string, exact: string, err: string) =>
      `Gauge entropy (${gas}): measured ${meas} ${err}, exact ${exact}.`,
    describeRubber: (slopeStr: string, entStr: string) =>
      `Rubber band fit: slope ${slopeStr}, entropic share at 295 K is ${entStr}.`,
  },
  he: {
    label: `איור חי של יחסי מקסוול ושחזור אנטרופיה: התכנסות לוג-לוג של פער הנגזרות המעורבות עבור זוג עקבי וזוג לא תואם, שחזור אנטרופיה ממד-לחץ רועש עם פסי שגיאה, והתאמה ליניארית של כוח מול טמפרטורה בגומייה מתוחה.`,
    keys: `במקלדת: חיצי ימין ושמאל משנים צעד או רמת רעש, ${iso('Enter')} מחליף תצוגה, ${iso('R')} מגריל זרע חדש בתצוגת מד-הלחץ.`,
    viewGroup: 'תצוגה',
    viewName: {
      maxwell: 'פער מקסוול',
      gauge: 'אנטרופיה ממד-לחץ',
      rubber: 'גומייה מתוחה',
    } satisfies Record<MaxwellView, string>,
    pairGroup: 'זוג משוואות',
    pairName: {
      genuine: 'ואן דר ואלס עקבי',
      mismatched: 'זוג לא תואם',
    } satisfies Record<PairKind, string>,
    stepGroup: `צעד יחסי ${iso('h')}`,
    gasGroup: 'גז',
    gasName: {
      ideal: 'גז אידיאלי',
      vdw: 'ואן דר ואלס',
    } satisfies Record<GaugeGas, string>,
    noiseGroup: 'רעש מד-לחץ',
    newSeed: 'זרע חדש',
    // Maxwell axes & legends
    hAxis: `צעד יחסי ${iso('h')} (לוג)`,
    hAxisShort: `צעד ${iso('h')} (לוג)`,
    gapAxis: `פער מקסוול יחסי ${iso('|Δ|')} (לוג)`,
    gapAxisShort: `פער ${iso('|Δ|')} (לוג)`,
    legGenuine: `ואן דר ואלס עקבי (${iso('∝ h²')})`,
    legGenuineShort: 'ואן דר ואלס עקבי',
    legMismatched: `לא תואם (${iso('S')} אידיאלי + ${iso('P')} ואן דר ואלס)`,
    legMismatchedShort: 'לא תואם',
    legSlope2: 'שיפוע 2 (ייחוס)',
    // Gauge axes & legends
    tAxis: `טמפרטורה ${iso('T (K)')}`,
    tAxisShort: iso('T (K)'),
    pAxisIdeal: `לחץ מדוד ${iso('P (kPa)')}`,
    pAxisVdw: `לחץ מדוד ${iso('P (bar)')}`,
    vAxis: `נפח ${iso('V (L)')}`,
    dsAxisIdeal: iso('ΔS(V) (mJ/K)'),
    dsAxisVdw: iso('ΔS(V) (J/K)'),
    legExact: `${iso('ΔS(V)')} מדויק`,
    legExactShort: 'מדויק',
    legMeasured: `מד-לחץ ${iso('±1σ')}`,
    legMeasuredShort: `מד-לחץ ${iso('±1σ')}`,
    legIdealRef: 'ייחוס גז אידיאלי',
    legIdealRefShort: 'ייחוס אידיאלי',
    legRawP: `קריאות ${iso('P(T)')} רועשות + התאמה`,
    legRawPShort: `התאמות ${iso('P(T)')}`,
    // Rubber axes & legends
    fAxis: `מתיחות ${iso('f (N)')}`,
    legSweep1: 'סריקה 1 (חימום)',
    legSweep1Short: 'חימום',
    legSweep2: 'סריקה 2 (קירור)',
    legSweep2Short: 'קירור',
    legFit: `התאמה ליניארית ${iso('f(T)')}`,
    legFitShort: 'התאמה',
    barTitle: `חלוקת הכוח ב-${iso('295 K')}`,
    barEntropic: 'אנטרופי',
    barEnergetic: 'אנרגטי',
    // Readout labels
    rGapGen: `${iso('|Δ|')} עקבי`,
    rGapMis: `${iso('|Δ|')} לא תואם`,
    rOrder: 'סדר התכנסות',
    rDsMeas: `${iso('ΔS')} ממד-לחץ`,
    rDsExact: `${iso('ΔS')} מדויק`,
    rDsErr: `אי-ודאות ${iso('1σ')}`,
    rRbSlope: iso('(∂f/∂T)_L'),
    rRbDsDl: iso('(∂S/∂L)_T'),
    rRbEnt: `חלק אנטרופי ב-${iso('295 K')}`,
    describeMaxwell: (pair: string, step: number, gGen: number, gMis: number) =>
      `פער מקסוול (${pair}) ב-${iso(`h = ${step}`)}: עקבי ${iso(gGen.toExponential(1))}, לא תואם ${iso(gMis.toFixed(3))}.`,
    describeGauge: (gas: string, meas: string, exact: string, err: string) =>
      `אנטרופיה ממד-לחץ (${gas}): נמדד ${iso(`${meas} ${err}`)}, מדויק ${iso(exact)}.`,
    describeRubber: (slopeStr: string, entStr: string) =>
      `התאמת גומייה: שיפוע ${iso(slopeStr)}, החלק האנטרופי ב-${iso('295 K')} הוא ${iso(entStr)}.`,
  },
} satisfies Record<Lang, unknown>;

function drawLegendRow(
  ctx: CanvasRenderingContext2D,
  items: readonly { color: string; label: string; dash?: number[]; shape?: 'line' | 'dot' | 'square' }[],
  box: Box,
  y: number,
  font: string,
  dir: 'ltr' | 'rtl',
) {
  ctx.save();
  ctx.font = font;
  ctx.textBaseline = 'middle';
  ctx.direction = dir;
  const gap = 12;
  const swatchW = 14;
  const widths = items.map((it) => swatchW + 5 + ctx.measureText(it.label).width);
  const totalW = widths.reduce((a, b) => a + b, 0) + gap * Math.max(0, items.length - 1);
  let x = box.x + Math.max(4, (box.w - totalW) / 2);
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const shape = it.shape ?? 'line';
    if (shape === 'dot') {
      ctx.fillStyle = it.color;
      ctx.beginPath();
      ctx.arc(x + swatchW / 2, y, 3.8, 0, Math.PI * 2);
      ctx.fill();
    } else if (shape === 'square') {
      ctx.fillStyle = it.color;
      ctx.fillRect(x + swatchW / 2 - 3.5, y - 3.5, 7, 7);
    } else {
      ctx.strokeStyle = it.color;
      ctx.lineWidth = 2.2;
      ctx.setLineDash(it.dash ?? []);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + swatchW, y);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.fillStyle = it.color;
    ctx.textAlign = dir === 'rtl' ? 'right' : 'left';
    const textX = dir === 'rtl' ? x + swatchW + 5 + ctx.measureText(it.label).width : x + swatchW + 5;
    ctx.fillText(it.label, textX, y);
    x += widths[i] + gap;
  }
  ctx.restore();
}

export default function MaxwellGauge(props: MaxwellGaugeProps) {
  const L = STRINGS[props.lang];
  const dir = props.lang === 'he' ? 'rtl' : 'ltr';
  const narrow = useNarrow();

  const base = {
    view: (props.view && VIEWS.includes(props.view) ? props.view : 'maxwell') as MaxwellView,
    pair: (props.pair && PAIRS.includes(props.pair) ? props.pair : 'genuine') as PairKind,
    step: typeof props.step === 'number' ? nearestStep(props.step) : (0.01 as StepSize),
    gas: (props.gas && GASES.includes(props.gas) ? props.gas : 'ideal') as GaugeGas,
    noise: typeof props.noise === 'number' ? nearestNoise(props.noise) : (0.002 as NoiseLevel),
    seed: typeof props.seed === 'number' && Number.isFinite(props.seed) ? Math.round(props.seed) : 42,
  };

  const [view, setView] = useState<MaxwellView>(base.view);
  const [pair, setPair] = useState<PairKind>(base.pair);
  const [step, setStep] = useState<StepSize>(base.step);
  const [gas, setGas] = useState<GaugeGas>(base.gas);
  const [noise, setNoise] = useState<NoiseLevel>(base.noise);
  const [seed, setSeed] = useState<number>(base.seed);
  const [live, setLive] = useState<string>('');

  const idealAr = useMemo(() => monatomicIdealGas(M_ARGON), []);
  const vdwAr = useMemo(() => vanDerWaalsGas(M_ARGON, ARGON_VDW_A, ARGON_VDW_B), []);

  // Precompute Maxwell convergence table across all 4 steps
  const maxwellData = useMemo(() => {
    const [mVdw, nVdw] = helmholtzForm(vdwAr, N_A);
    const [mIdeal] = helmholtzForm(idealAr, N_A);
    const genuine = STEPS.map((h) => Math.abs(maxwellCheck(mVdw, nVdw, MAXWELL_T, MAXWELL_V, h)));
    const mismatched = STEPS.map((h) => Math.abs(maxwellCheck(mIdeal, nVdw, MAXWELL_T, MAXWELL_V, h)));
    // Log-log OLS slope of genuine gap vs h
    const xs = STEPS.map((h) => Math.log(h));
    const ys = genuine.map((g) => Math.log(g));
    const mx = xs.reduce((a, b) => a + b, 0) / xs.length;
    const my = ys.reduce((a, b) => a + b, 0) / ys.length;
    let sxx = 0;
    let sxy = 0;
    for (let i = 0; i < xs.length; i++) {
      sxx += (xs[i] - mx) ** 2;
      sxy += (xs[i] - mx) * (ys[i] - my);
    }
    const order = sxy / sxx;
    return { genuine, mismatched, order };
  }, [idealAr, vdwAr]);

  const stepIdx = STEPS.indexOf(step);
  const gapGenuine = maxwellData.genuine[stepIdx];
  const gapMismatched = maxwellData.mismatched[stepIdx];

  // Gauge reconstruction for active gas, noise, seed
  const gaugeData = useMemo(() => {
    const isIdeal = gas === 'ideal';
    const rel = isIdeal ? idealAr : vdwAr;
    const nParticles = isIdeal ? 1e21 : N_A;
    const temps = isIdeal
      ? Float64Array.from({ length: 9 }, (_, i) => 280 + 5 * i)
      : Float64Array.from({ length: 5 }, (_, i) => 280 + 10 * i);
    const vStart = isIdeal ? 1.0e-3 : 0.2e-3;
    const vols = Float64Array.from({ length: 9 }, (_, i) => vStart * Math.pow(2, i / 8));
    const readings = gaugeReadings(rel, nParticles, temps, vols, noise, seed);
    const recon = entropyFromGauge(temps, vols, readings);
    const exactCurve = (v: number) =>
      isIdeal
        ? nParticles * K_B * Math.log(v / vStart)
        : R_GAS * Math.log((v - N_A * ARGON_VDW_B) / (vStart - N_A * ARGON_VDW_B));
    const idealRefCurve = (v: number) => R_GAS * Math.log(v / vStart);
    const scale = isIdeal ? 1e3 : 1; // mJ/K for ideal, J/K for vdW
    const unit = isIdeal ? 'mJ/K' : 'J/K';
    const pScale = isIdeal ? 1e-3 : 1e-5; // kPa for ideal (~4 kPa), bar for vdW (~100 bar)
    const last = vols.length - 1;
    const measuredEnd = recon.entropyChange[last] * scale;
    const exactEnd = exactCurve(vols[last]) * scale;
    const errEnd = recon.entropyError[last] * scale;

    // Exact noiseless pressures at 3 representative volumes for the left-hand P(T) panel
    const repIndices = [0, 4, 8];
    const repExactP = repIndices.map((idx) =>
      Float64Array.from(temps, (tVal) => pressureAt(rel, tVal, vols[idx], nParticles)),
    );

    return {
      isIdeal,
      temps,
      vols,
      readings,
      recon,
      exactCurve,
      idealRefCurve,
      scale,
      unit,
      pScale,
      measuredEnd,
      exactEnd,
      errEnd,
      repIndices,
      repExactP,
    };
  }, [gas, noise, seed, idealAr, vdwAr]);

  // Rubber-band OLS fit (constant across dataset)
  const rubber = useMemo(() => {
    const fit = rubberBandFit(RUBBER_BAND_DATA);
    const f295 = fit.slope * RUBBER_T_REF + fit.intercept;
    const fEntropic = fit.slope * RUBBER_T_REF;
    const fEnergetic = fit.intercept;
    const pctEntropic = Math.round((fEntropic / f295) * 100);
    const pctEnergetic = 100 - pctEntropic;
    return { fit, f295, fEntropic, fEnergetic, pctEntropic, pctEnergetic };
  }, []);

  // Subscribe to MDX <Step>
  useEffect(
    () =>
      subscribeSteps(props.id, (st) => {
        if (typeof st.view === 'string' && (VIEWS as readonly string[]).includes(st.view)) {
          setView(st.view as MaxwellView);
        }
        if (typeof st.pair === 'string' && (PAIRS as readonly string[]).includes(st.pair)) {
          setPair(st.pair as PairKind);
        }
        if (typeof st.step === 'number' && Number.isFinite(st.step)) {
          setStep(nearestStep(st.step));
        }
        if (typeof st.gas === 'string' && (GASES as readonly string[]).includes(st.gas)) {
          setGas(st.gas as GaugeGas);
        }
        if (typeof st.noise === 'number' && Number.isFinite(st.noise)) {
          setNoise(nearestNoise(st.noise));
        }
        if (typeof st.seed === 'number' && Number.isFinite(st.seed)) {
          setSeed(Math.round(st.seed));
        }
      }),
    [props.id],
  );

  // Formatted readout strings
  const gapGenuineStr = gapGenuine.toExponential(1);
  const gapMismatchedStr = gapMismatched.toFixed(3);
  const orderStr = maxwellData.order.toFixed(2);
  const dsMeasuredStr = `${gaugeData.measuredEnd.toFixed(3)} ${gaugeData.unit}`;
  const dsExactStr = `${gaugeData.exactEnd.toFixed(3)} ${gaugeData.unit}`;
  const dsErrStr = `±${gaugeData.errEnd.toFixed(3)} ${gaugeData.unit}`;
  const rbSlopeStr = `${(rubber.fit.slope * 1e3).toFixed(2)} ± ${(rubber.fit.slopeError * 1e3).toFixed(2)} mN/K`;
  const rbDsDlStr = `${MINUS}${(rubber.fit.slope * 1e3).toFixed(2)} mJ/(K·m)`;
  const rbEntropicStr = `${rubber.fEntropic.toFixed(2)} N (${rubber.pctEntropic}%)`;

  useEffect(() => {
    if (view === 'maxwell') {
      setLive(L.describeMaxwell(L.pairName[pair], step, gapGenuine, gapMismatched));
    } else if (view === 'gauge') {
      setLive(L.describeGauge(L.gasName[gas], dsMeasuredStr, dsExactStr, dsErrStr));
    } else {
      setLive(L.describeRubber(rbSlopeStr, rbEntropicStr));
    }
  }, [view, pair, step, gas, noise, seed, props.lang]);

  const draw = ({ ctx, view: vw, palette: p }: FrameInfo) => {
    const legendFont = `600 ${narrow ? 11 : 12}px ${p.fontUi}`;

    if (view === 'maxwell') {
      const box = insetBox(
        { x: 0, y: 0, w: vw.w, h: vw.h },
        narrow ? { l: 56, r: 16, t: 32, b: 44 } : { l: 64, r: 24, t: 36, b: 46 },
      );
      const plot = makePlot(
        box,
        {
          min: 0.0035,
          max: 0.055,
          scale: 'log',
          ticks: [0.005, 0.01, 0.02, 0.04],
          label: narrow ? L.hAxisShort : L.hAxis,
          format: (v) => String(v),
        },
        {
          min: 1e-6,
          max: 0.4,
          scale: 'log',
          ticks: [1e-6, 1e-5, 1e-4, 1e-3, 1e-2, 1e-1],
          label: narrow ? L.gapAxisShort : L.gapAxis,
        },
      );
      drawAxes(ctx, plot, p, { dir });

      ctx.save();
      ctx.beginPath();
      ctx.rect(box.x, box.y, box.w, box.h);
      ctx.clip();

      // Exact O(h^2) slope-2 reference line anchored just below genuine
      const cRef = (maxwellData.genuine[0] / (STEPS[0] * STEPS[0])) * 0.52;
      drawCurve(ctx, plot, (h) => cRef * h * h, {
        color: withAlpha(p.ink2, 0.55),
        width: 1.4,
        dash: [5, 5],
        samples: 30,
      });

      // Vertical active-step guide
      ctx.strokeStyle = withAlpha(p.ink2, 0.4);
      ctx.lineWidth = 1.2;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(plot.px(step), box.y);
      ctx.lineTo(plot.px(step), box.y + box.h);
      ctx.stroke();
      ctx.setLineDash([]);

      // Draw genuine vdW curve
      const genActive = pair === 'genuine';
      ctx.strokeStyle = genActive ? p.cold : withAlpha(p.cold, 0.42);
      ctx.lineWidth = genActive ? 2.8 : 1.8;
      ctx.beginPath();
      for (let i = 0; i < STEPS.length; i++) {
        const sx = plot.px(STEPS[i]);
        const sy = plot.py(maxwellData.genuine[i]);
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.stroke();
      for (let i = 0; i < STEPS.length; i++) {
        const sx = plot.px(STEPS[i]);
        const sy = plot.py(maxwellData.genuine[i]);
        ctx.fillStyle = genActive ? p.cold : withAlpha(p.cold, 0.5);
        ctx.beginPath();
        ctx.arc(sx, sy, i === stepIdx && genActive ? 6.5 : 4.2, 0, Math.PI * 2);
        ctx.fill();
        if (i === stepIdx && genActive) {
          ctx.strokeStyle = p.paper;
          ctx.lineWidth = 2;
          ctx.stroke();
        }
      }

      // Draw mismatched curve (distinct square markers)
      const misActive = pair === 'mismatched';
      ctx.strokeStyle = misActive ? p.hot : withAlpha(p.hot, 0.42);
      ctx.lineWidth = misActive ? 2.8 : 1.8;
      ctx.beginPath();
      for (let i = 0; i < STEPS.length; i++) {
        const sx = plot.px(STEPS[i]);
        const sy = plot.py(maxwellData.mismatched[i]);
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.stroke();
      for (let i = 0; i < STEPS.length; i++) {
        const sx = plot.px(STEPS[i]);
        const sy = plot.py(maxwellData.mismatched[i]);
        const r = i === stepIdx && misActive ? 5.5 : 3.8;
        ctx.fillStyle = misActive ? p.hot : withAlpha(p.hot, 0.5);
        ctx.fillRect(sx - r, sy - r, 2 * r, 2 * r);
        if (i === stepIdx && misActive) {
          ctx.strokeStyle = p.paper;
          ctx.lineWidth = 1.8;
          ctx.strokeRect(sx - r, sy - r, 2 * r, 2 * r);
        }
      }
      ctx.restore();

      drawLegendRow(
        ctx,
        [
          { color: p.cold, label: narrow ? L.legGenuineShort : L.legGenuine, shape: 'dot' },
          { color: p.hot, label: narrow ? L.legMismatchedShort : L.legMismatched, shape: 'square' },
          { color: p.ink2, label: L.legSlope2, dash: [5, 4] },
        ],
        box,
        box.y - 16,
        legendFont,
        dir,
      );
      return;
    }

    if (view === 'gauge') {
      const leftOuter: Box = narrow
        ? { x: 0, y: 0, w: vw.w, h: vw.h * 0.46 }
        : { x: 0, y: 0, w: vw.w * 0.46, h: vw.h };
      const rightOuter: Box = narrow
        ? { x: 0, y: vw.h * 0.46, w: vw.w, h: vw.h * 0.54 }
        : { x: vw.w * 0.46, y: 0, w: vw.w * 0.54, h: vw.h };

      const leftBox = insetBox(leftOuter, narrow ? { l: 52, r: 14, t: 28, b: 40 } : { l: 56, r: 14, t: 32, b: 44 });
      const rightBox = insetBox(rightOuter, narrow ? { l: 52, r: 14, t: 26, b: 42 } : { l: 58, r: 18, t: 32, b: 44 });

      // Left panel: P(T) gauge readings & linear fits for 3 representative volumes
      let pMin = Infinity;
      let pMax = -Infinity;
      for (const idx of gaugeData.repIndices) {
        for (let j = 0; j < gaugeData.temps.length; j++) {
          const pv = gaugeData.readings[idx][j] * gaugeData.pScale;
          if (pv < pMin) pMin = pv;
          if (pv > pMax) pMax = pv;
        }
      }
      const pSpan = Math.max(0.5, pMax - pMin);
      const pPlot = makePlot(
        leftBox,
        {
          min: 276,
          max: 324,
          ticks: [280, 290, 300, 310, 320],
          label: narrow ? L.tAxisShort : L.tAxis,
          format: (v) => String(Math.round(v)),
        },
        {
          min: pMin - 0.12 * pSpan,
          max: pMax + 0.14 * pSpan,
          ticks: niceTicks(pMin - 0.1 * pSpan, pMax + 0.1 * pSpan, 5),
          label: gaugeData.isIdeal ? L.pAxisIdeal : L.pAxisVdw,
          format: (v) => (gaugeData.isIdeal ? v.toFixed(1) : v.toFixed(0)),
        },
      );
      drawAxes(ctx, pPlot, p, { dir });

      const repColors = [p.hot, p.energy, p.cold];
      ctx.save();
      ctx.beginPath();
      ctx.rect(leftBox.x, leftBox.y, leftBox.w, leftBox.h);
      ctx.clip();
      for (let r = 0; r < gaugeData.repIndices.length; r++) {
        const idx = gaugeData.repIndices[r];
        const col = repColors[r];
        // Faint noiseless pressureAt reference
        ctx.strokeStyle = withAlpha(col, 0.35);
        ctx.lineWidth = 1.4;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        for (let j = 0; j < gaugeData.temps.length; j++) {
          const sx = pPlot.px(gaugeData.temps[j]);
          const sy = pPlot.py(gaugeData.repExactP[r][j] * gaugeData.pScale);
          if (j === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        }
        ctx.stroke();
        ctx.setLineDash([]);

        // OLS fit line from noisy readings
        const row = gaugeData.readings[idx];
        const slope = gaugeData.recon.slopes[idx];
        let meanT = 0;
        let meanP = 0;
        for (let j = 0; j < gaugeData.temps.length; j++) {
          meanT += gaugeData.temps[j];
          meanP += row[j];
        }
        meanT /= gaugeData.temps.length;
        meanP /= gaugeData.temps.length;
        ctx.strokeStyle = col;
        ctx.lineWidth = 1.9;
        ctx.beginPath();
        ctx.moveTo(pPlot.px(280), pPlot.py((meanP + slope * (280 - meanT)) * gaugeData.pScale));
        ctx.lineTo(pPlot.px(320), pPlot.py((meanP + slope * (320 - meanT)) * gaugeData.pScale));
        ctx.stroke();

        // Noisy gauge readings
        ctx.fillStyle = col;
        for (let j = 0; j < gaugeData.temps.length; j++) {
          ctx.beginPath();
          ctx.arc(pPlot.px(gaugeData.temps[j]), pPlot.py(row[j] * gaugeData.pScale), 3.1, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();

      drawLegendRow(
        ctx,
        [{ color: p.ink, label: narrow ? L.legRawPShort : L.legRawP }],
        leftBox,
        leftBox.y - 14,
        legendFont,
        dir,
      );

      // Right panel: reconstructed ΔS(V) with ±1σ error bars + exact curve
      const vMinL = gaugeData.vols[0] * 1e3;
      const vMaxL = gaugeData.vols[gaugeData.vols.length - 1] * 1e3;
      const yMax = gaugeData.isIdeal ? 11.2 : 7.6;
      const sPlot = makePlot(
        rightBox,
        {
          min: vMinL - 0.05 * (vMaxL - vMinL),
          max: vMaxL + 0.06 * (vMaxL - vMinL),
          ticks: gaugeData.isIdeal ? [1.0, 1.25, 1.5, 1.75, 2.0] : [0.2, 0.25, 0.3, 0.35, 0.4],
          label: L.vAxis,
          format: (v) => v.toFixed(2),
        },
        {
          min: -0.4,
          max: yMax,
          ticks: gaugeData.isIdeal ? [0, 2, 4, 6, 8, 10] : [0, 2, 4, 6],
          label: gaugeData.isIdeal ? L.dsAxisIdeal : L.dsAxisVdw,
          format: (v) => v.toFixed(0),
        },
      );
      drawAxes(ctx, sPlot, p, { dir });

      ctx.save();
      ctx.beginPath();
      ctx.rect(rightBox.x, rightBox.y, rightBox.w, rightBox.h);
      ctx.clip();

      // For vdW, draw faint dashed ideal-gas reference curve to show +13% excluded-volume shift
      if (!gaugeData.isIdeal) {
        drawCurve(
          ctx,
          sPlot,
          (vL) => (vL >= vMinL ? gaugeData.idealRefCurve(vL * 1e-3) * gaugeData.scale : Number.NaN),
          { color: withAlpha(p.ink2, 0.55), width: 1.5, dash: [5, 4] },
        );
      }

      // Exact ΔS(V) solid curve
      drawCurve(
        ctx,
        sPlot,
        (vL) => (vL >= vMinL ? gaugeData.exactCurve(vL * 1e-3) * gaugeData.scale : Number.NaN),
        { color: p.cold, width: 2.5 },
      );

      // Reconstructed points with ±1σ error bars
      const { volumes, entropyChange, entropyError } = gaugeData.recon;
      ctx.strokeStyle = p.accent;
      ctx.fillStyle = p.accent;
      ctx.lineWidth = 1.7;
      for (let i = 0; i < volumes.length; i++) {
        const sx = sPlot.px(volumes[i] * 1e3);
        const val = entropyChange[i] * gaugeData.scale;
        const err = entropyError[i] * gaugeData.scale;
        const sy = sPlot.py(val);
        if (err > 0) {
          const syTop = sPlot.py(val + err);
          const syBot = sPlot.py(val - err);
          ctx.beginPath();
          ctx.moveTo(sx, syTop);
          ctx.lineTo(sx, syBot);
          ctx.moveTo(sx - 3.5, syTop);
          ctx.lineTo(sx + 3.5, syTop);
          ctx.moveTo(sx - 3.5, syBot);
          ctx.lineTo(sx + 3.5, syBot);
          ctx.stroke();
        }
        ctx.beginPath();
        ctx.arc(sx, sy, 4, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      drawLegendRow(
        ctx,
        gaugeData.isIdeal
          ? [
              { color: p.cold, label: narrow ? L.legExactShort : L.legExact },
              { color: p.accent, label: narrow ? L.legMeasuredShort : L.legMeasured, shape: 'dot' },
            ]
          : [
              { color: p.cold, label: narrow ? L.legExactShort : L.legExact },
              { color: p.accent, label: narrow ? L.legMeasuredShort : L.legMeasured, shape: 'dot' },
              { color: p.ink2, label: narrow ? L.legIdealRefShort : L.legIdealRef, dash: [5, 4] },
            ],
        rightBox,
        rightBox.y - 14,
        legendFont,
        dir,
      );
      return;
    }

    // ---- 'rubber' view: OLS fit of 13 rubber-band readings + 295 K entropic/energetic horizontal bar
    const splitY = vw.h * (narrow ? 0.72 : 0.74);
    const plotBox = insetBox(
      { x: 0, y: 0, w: vw.w, h: splitY },
      narrow ? { l: 50, r: 16, t: 30, b: 42 } : { l: 58, r: 22, t: 34, b: 44 },
    );

    const rPlot = makePlot(
      plotBox,
      {
        min: 280,
        max: 350,
        ticks: [285, 295, 305, 315, 325, 335, 345],
        label: narrow ? L.tAxisShort : L.tAxis,
        format: (v) => String(Math.round(v)),
      },
      {
        min: 1.9,
        max: 2.35,
        ticks: [1.9, 2.0, 2.1, 2.2, 2.3],
        label: L.fAxis,
        format: (v) => v.toFixed(1),
      },
    );
    drawAxes(ctx, rPlot, p, { dir });

    ctx.save();
    ctx.beginPath();
    ctx.rect(plotBox.x, plotBox.y, plotBox.w, plotBox.h);
    ctx.clip();

    // 295 K reference line
    ctx.strokeStyle = withAlpha(p.entropy, 0.55);
    ctx.lineWidth = 1.3;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(rPlot.px(RUBBER_T_REF), plotBox.y);
    ctx.lineTo(rPlot.px(RUBBER_T_REF), plotBox.y + plotBox.h);
    ctx.stroke();
    ctx.setLineDash([]);

    // OLS fit line
    drawCurve(ctx, rPlot, (tVal) => rubber.fit.slope * tVal + rubber.fit.intercept, {
      color: p.ink,
      width: 2.3,
      samples: 4,
    });

    // Sweep 1 (heating): terracotta filled dots
    // Sweep 2 (cooling): teal filled squares
    for (const pt of RUBBER_BAND_DATA) {
      const sx = rPlot.px(pt.tK);
      const sy = rPlot.py(pt.forceN);
      if (pt.sweep === 1) {
        ctx.fillStyle = p.accent;
        ctx.beginPath();
        ctx.arc(sx, sy, 4.6, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = p.velocity;
        ctx.fillRect(sx - 4.2, sy - 4.2, 8.4, 8.4);
      }
    }

    drawMarker(ctx, rPlot, RUBBER_T_REF, rubber.f295, p.entropy, { guides: false, radius: 5.5 });
    ctx.restore();

    drawLegendRow(
      ctx,
      [
        { color: p.accent, label: narrow ? L.legSweep1Short : L.legSweep1, shape: 'dot' },
        { color: p.velocity, label: narrow ? L.legSweep2Short : L.legSweep2, shape: 'square' },
        { color: p.ink, label: narrow ? L.legFitShort : L.legFit },
      ],
      plotBox,
      plotBox.y - 15,
      legendFont,
      dir,
    );

    // Bottom horizontal bar: 295 K split (entropic 85% vs energetic 15%)
    const barPadX = narrow ? 18 : 58;
    const barW = Math.max(80, vw.w - 2 * barPadX);
    const barH = narrow ? 22 : 24;
    const barY = splitY + Math.max(20, (vw.h - splitY - barH) * 0.42);
    const entFrac = rubber.fEntropic / rubber.f295;
    const entW = barW * entFrac;
    const eneW = barW - entW;

    ctx.save();
    ctx.font = `600 ${narrow ? 11 : 12}px ${p.fontUi}`;
    ctx.fillStyle = p.ink;
    ctx.direction = dir;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillText(L.barTitle, barPadX + barW / 2, barY - 5);

    // Entropic segment (violet)
    ctx.fillStyle = p.entropy;
    ctx.beginPath();
    ctx.roundRect(barPadX, barY, entW, barH, [6, 0, 0, 6]);
    ctx.fill();

    // Energetic segment (gold)
    ctx.fillStyle = p.energy;
    ctx.beginPath();
    ctx.roundRect(barPadX + entW, barY, eneW, barH, [0, 6, 6, 0]);
    ctx.fill();

    ctx.strokeStyle = p.ink2;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(barPadX, barY, barW, barH, 6);
    ctx.stroke();

    // Labels inside / under segments (localized!)
    ctx.font = `600 ${narrow ? 10 : 12}px ${p.fontUi}`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    ctx.direction = dir;
    ctx.fillStyle = '#ffffff';
    const entLabel = `${L.barEntropic} ${iso(`${rubber.fEntropic.toFixed(2)} N (${rubber.pctEntropic}%)`)}`;
    ctx.fillText(entLabel, barPadX + entW / 2, barY + barH / 2);

    const eneLabel = narrow
      ? iso(`${rubber.pctEnergetic}%`)
      : `${L.barEnergetic} ${iso(`${rubber.fEnergetic.toFixed(2)} N (${rubber.pctEnergetic}%)`)}`;
    if (eneW > ctx.measureText(eneLabel).width + 8) {
      ctx.fillStyle = '#1c2433';
      ctx.fillText(eneLabel, barPadX + entW + eneW / 2, barY + barH / 2);
    } else {
      ctx.fillStyle = p.ink;
      ctx.textBaseline = 'top';
      ctx.fillText(
        `${L.barEnergetic} ${iso(`${rubber.fEnergetic.toFixed(2)} N (${rubber.pctEnergetic}%)`)}`,
        barPadX + barW / 2,
        barY + barH + 4,
      );
    }
    ctx.restore();
  };

  const { canvasRef, invalidate } = useFigureCanvas(draw, { worldWidth: 1, worldHeight: 1, animate: false });
  useEffect(invalidate, [view, pair, step, gas, noise, seed, narrow, props.lang]);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Enter') {
      setView((v) => VIEWS[(VIEWS.indexOf(v) + 1) % VIEWS.length]);
    } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      const delta = e.key === 'ArrowRight' ? 1 : -1;
      if (view === 'maxwell') {
        const idx = (STEPS.indexOf(step) + delta + STEPS.length) % STEPS.length;
        setStep(STEPS[idx]);
      } else if (view === 'gauge') {
        const idx = (NOISES.indexOf(noise) + delta + NOISES.length) % NOISES.length;
        setNoise(NOISES[idx]);
      } else return;
    } else if ((e.key === 'r' || e.key === 'R') && view === 'gauge') {
      setSeed((s) => s + 1);
    } else return;
    e.preventDefault();
  };

  return (
    <SimShell
      fig={props.id}
      lang={props.lang}
      label={`${L.label} ${live} ${L.keys}`}
      canvasRef={canvasRef}
      aspect={narrow ? 0.74 : 1.95}
      live={live}
      onReset={() => {
        setView(base.view);
        setPair(base.pair);
        setStep(base.step);
        setGas(base.gas);
        setNoise(base.noise);
        setSeed(base.seed);
      }}
      onKeyDown={onKeyDown}
      readout={
        <span class="gas-readout">
          {view === 'maxwell' && (
            <>
              <span>
                {L.rGapGen}: <bdi class="ltr"><output class="q" data-testid="gap-genuine">{gapGenuineStr}</output></bdi>
              </span>
              <span>
                {L.rGapMis}: <bdi class="ltr"><output class="q" data-testid="gap-mismatched">{gapMismatchedStr}</output></bdi>
              </span>
              <span>
                {L.rOrder}: <bdi class="ltr"><output class="q" data-testid="conv-order">{orderStr}</output></bdi>
              </span>
            </>
          )}
          {view === 'gauge' && (
            <>
              <span>
                {L.rDsMeas}: <bdi class="ltr"><output class="q" data-testid="ds-measured">{dsMeasuredStr}</output></bdi>
              </span>
              <span>
                {L.rDsExact}: <bdi class="ltr"><output class="q" data-testid="ds-exact">{dsExactStr}</output></bdi>
              </span>
              <span>
                {L.rDsErr}: <bdi class="ltr"><output class="q" data-testid="ds-err">{dsErrStr}</output></bdi>
              </span>
            </>
          )}
          {view === 'rubber' && (
            <>
              <span>
                {L.rRbSlope}: <bdi class="ltr"><output class="q" data-testid="rb-slope">{rbSlopeStr}</output></bdi>
              </span>
              <span>
                {L.rRbDsDl}: <bdi class="ltr"><output class="q" data-testid="rb-dsdl">{rbDsDlStr}</output></bdi>
              </span>
              <span>
                {L.rRbEnt}: <bdi class="ltr"><output class="q" data-testid="rb-entropic">{rbEntropicStr}</output></bdi>
              </span>
            </>
          )}
        </span>
      }
      controls={
        <>
          <div class="group" role="group" aria-label={L.viewGroup}>
            {VIEWS.map((v) => (
              <button
                key={v}
                type="button"
                class={`toggle ${view === v ? 'on' : ''}`}
                aria-pressed={view === v}
                data-view={v}
                onClick={() => setView(v)}
              >
                {L.viewName[v]}
              </button>
            ))}
          </div>

          {view === 'maxwell' && (
            <>
              <div class="group" role="group" aria-label={L.pairGroup}>
                {PAIRS.map((pk) => (
                  <button
                    key={pk}
                    type="button"
                    class={`toggle ${pair === pk ? 'on' : ''}`}
                    aria-pressed={pair === pk}
                    data-pair={pk}
                    onClick={() => setPair(pk)}
                  >
                    {L.pairName[pk]}
                  </button>
                ))}
              </div>
              <div class="group" role="group" aria-label={L.stepGroup}>
                {STEPS.map((h) => (
                  <button
                    key={h}
                    type="button"
                    class={`toggle ${step === h ? 'on' : ''}`}
                    aria-pressed={step === h}
                    data-step={String(h)}
                    onClick={() => setStep(h)}
                  >
                    <bdi class="ltr">{`h = ${h}`}</bdi>
                  </button>
                ))}
              </div>
            </>
          )}

          {view === 'gauge' && (
            <>
              <div class="group" role="group" aria-label={L.gasGroup}>
                {GASES.map((g) => (
                  <button
                    key={g}
                    type="button"
                    class={`toggle ${gas === g ? 'on' : ''}`}
                    aria-pressed={gas === g}
                    data-gas={g}
                    onClick={() => setGas(g)}
                  >
                    {L.gasName[g]}
                  </button>
                ))}
              </div>
              <div class="group" role="group" aria-label={L.noiseGroup}>
                {NOISES.map((nl) => (
                  <button
                    key={nl}
                    type="button"
                    class={`toggle ${noise === nl ? 'on' : ''}`}
                    aria-pressed={noise === nl}
                    data-noise={String(nl)}
                    onClick={() => setNoise(nl)}
                  >
                    <bdi class="ltr">{`${(nl * 100).toFixed(nl === 0 ? 0 : 1)}%`}</bdi>
                  </button>
                ))}
                <button
                  type="button"
                  class="toggle"
                  data-action="new-seed"
                  onClick={() => setSeed((s) => s + 1)}
                >
                  {L.newSeed}
                </button>
              </div>
            </>
          )}
        </>
      }
    />
  );
}
