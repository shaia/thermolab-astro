/**
 * Convergence to the Boltzmann factor, the canonical two-level system, and the ISO 2533
 * standard atmosphere as a real-world Boltzmann barometric test (lesson 11.1, figure fig-11-1b).
 * All physics is computed strictly from src/physics/ensembles.ts.
 *
 * Three views:
 *   - scaling:    left shows log–log convergence max|P_k − P_k^B| vs N_bath over
 *                 [20, 40, 80, 160, 320, 640] at q/N = 1 for both twoLevel(1) and
 *                 einsteinLevels(3, 40) with dashed slope −1 guides; right shows exact
 *                 measuredLogCorrection (dots) vs predictedLogCorrection (curves) for
 *                 k = 0..8 at N_bath = 30, 100, 300.
 *   - two-level:  left shows canonical occupations p_0 and p_1 vs k_B T / Delta (log scale
 *                 0.05..20); right shows mean energy <E>/Delta approaching 0.5 from below.
 *   - atmosphere: left shows ln(P / P_0) vs altitude h (0–20 km) for all 41 ISO 2533 rows,
 *                 the exact stratosphere linear fit (11–20 km, T = 216.65 K, green dashed),
 *                 and the isothermal 288.15 K air line (blue dashed); right shows T(h)
 *                 explaining why the troposphere bends while the stratosphere is straight.
 *
 * Steps on 'fig-11-1b' may set { view, highlightBath, tempRatio, altKm }.
 */

import { useEffect, useRef, useState } from 'preact/hooks';
import type { Lang } from '~/i18n';
import {
  EPSILON_REF,
  G_STD,
  K_B,
  R_ISA,
  STANDARD_ATMOSPHERE_DATA,
  bathCurvatureExact,
  bathSizeSweep,
  einsteinLevels,
  enumerateJoint,
  fitStratosphere,
  measuredLogCorrection,
  predictedLogCorrection,
  scalingExponent,
  twoLevel,
  twoLevelCanon,
} from '~/physics/ensembles';
import { markTask } from '~/progress/store';
import { subscribeSteps } from '~/ui/steps';
import { useFigureCanvas, type FrameInfo, type Palette } from './core/canvas';
import { withAlpha } from './core/ink';
import { marker, polyline } from './core/ising-view';
import { drawAxes, drawCurve, drawMarker, insetBox, makePlot } from './core/plot';
import SimShell, { type TaskDef } from './core/SimShell';
import { useNarrow } from './core/useNarrow';

export type ConvergenceView = 'scaling' | 'two-level' | 'atmosphere';
export type HighlightBath = 30 | 100 | 300;
export type TaskId = 'scaling-law' | 'two-level-limit' | 'stratosphere';

const SCALING_BATHS = [20, 40, 80, 160, 320, 640];
const CURVATURE_BATHS: readonly HighlightBath[] = [30, 100, 300];
const CURV_MAX_K = 8;
const LOG_T_MIN = Math.log10(0.05);
const LOG_T_MAX = Math.log10(20);

const iso = (s: string) => `\u2066${s}\u2069`;
const MINUS = '\u2212';

const fmtSigned = (v: number, digits: number) =>
  v < 0 ? `${MINUS}${Math.abs(v).toFixed(digits)}` : v.toFixed(digits);

/* ------------------------------------------------------------------ precomputed exact datasets */

const SWEEP_TWO = bathSizeSweep(twoLevel(1, EPSILON_REF), SCALING_BATHS, 1);
const SWEEP_SOLID = bathSizeSweep(einsteinLevels(3, 40, EPSILON_REF), SCALING_BATHS, 1);
const SLOPE_TWO = scalingExponent(SWEEP_TWO.nBath, SWEEP_TWO.distances);
const SLOPE_SOLID = scalingExponent(SWEEP_SOLID.nBath, SWEEP_SOLID.distances);

interface CurvatureData {
  nBath: HighlightBath;
  curv: number;
  meas: Float64Array;
  pred: Float64Array;
}

const CURVATURE_MAP: Record<HighlightBath, CurvatureData> = (() => {
  const lv = einsteinLevels(3, 12, EPSILON_REF);
  const make = (nBath: HighlightBath): CurvatureData => {
    const joint = enumerateJoint(lv, nBath, nBath);
    return {
      nBath,
      curv: bathCurvatureExact(nBath, nBath, EPSILON_REF),
      meas: measuredLogCorrection(joint),
      pred: predictedLogCorrection(joint),
    };
  };
  return { 30: make(30), 100: make(100), 300: make(300) };
})();

const ATM_FIT = fitStratosphere();
const P0_PA = STANDARD_ATMOSPHERE_DATA[0].P;
const T0_K = STANDARD_ATMOSPHERE_DATA[0].T;
const H_288_M = (R_ISA * T0_K) / (G_STD * ATM_FIT.molarMassKgPerMol);

function interpolateISA(altKm: number): { pPa: number; tempK: number } {
  const rows = STANDARD_ATMOSPHERE_DATA;
  const hM = Math.max(0, Math.min(20000, altKm * 1000));
  const idx = Math.min(rows.length - 2, Math.max(0, Math.floor(hM / 500)));
  const r0 = rows[idx];
  const r1 = rows[idx + 1];
  const f = (hM - r0.h) / (r1.h - r0.h);
  const pPa = r0.P * Math.pow(r1.P / r0.P, f);
  const tempK = r0.T + f * (r1.T - r0.T);
  return { pPa, tempK };
}

function isothermalKpa(altKm: number): number {
  return (P0_PA / 1000) * Math.exp(-(altKm * 1000) / H_288_M);
}

/* ------------------------------------------------------------------ localization */

const TEXT = {
  en: {
    task: {
      'scaling-law': 'Inspect the 1/N_bath scaling plot and highlight N_bath = 30, 100, 300. How closely does the quadratic curvature formula match the exact finite-bath correction at k = 4?',
      'two-level-limit': 'Sweep k_B T / Δ from 0.05 to 20. At what regime do p₀ and p₁ approach 0.5, and why can ⟨E⟩/Δ never exceed 0.5 in thermal equilibrium?',
      stratosphere: 'Switch to the atmosphere view and drag the altitude across the 11 km tropopause. Why is ln(P/P₀) straight in the stratosphere but curved below 11 km?',
    } satisfies Record<TaskId, string>,
    label: 'Live figure: quantitative 1/N convergence to the Boltzmann distribution, canonical two-level occupations versus temperature, and ISO 2533 standard atmosphere barometric profile.',
    keys: 'Keys: Enter resets defaults.',
    viewGroup: 'view',
    viewName: {
      scaling: '1/N scaling & curvature',
      'two-level': 'Two-level canon.',
      atmosphere: 'Atmosphere (ISO 2533)',
    } satisfies Record<ConvergenceView, string>,
    bathGroup: 'highlight bath N_bath',
    tempSlider: 'temperature k_B T / Δ',
    altSlider: 'altitude h (km)',
    scalingLeftTitle: 'Distance to Boltzmann vs N_bath (q/N = 1)',
    scalingRightTitle: 'Log curvature correction (3-osc solid, k = 0..8)',
    nBathAxis: 'bath oscillators N_bath (log)',
    gapAxis: 'max|P_k − P_kᴮ| (log)',
    levelAxis: 'system level k',
    corrAxis: 'ln[Ω_b(q−k)/Ω_b(q)] + βE_k',
    tlLeftTitle: 'Canonical occupations p₀, p₁',
    tlRightTitle: 'Mean energy ⟨E⟩ / Δ',
    tempAxis: 'k_B T / Δ (log)',
    probAxis: 'occupation probability',
    energyAxis: '⟨E⟩ / Δ',
    atmLeftTitle: 'ISO 2533 barometric log-pressure',
    atmRightTitle: 'Temperature profile T(h)',
    altAxis: 'altitude h (km)',
    lnPAxis: 'ln(P / P₀)',
    tempProfileAxis: 'temperature T (K)',
    tropopause: '11 km',
    lapseNote: '−6.5 K/km',
    stratNote: 'T = 216.65 K',
    legendTwo: 'two-level',
    legendSolid: '3-osc solid',
    legendSlope: 'slope −1',
    legendIso288: 'isothermal 288 K',
    legendStratFit: 'stratosphere fit',
    legendIsa: 'ISO 2533',
    readSlopeTwo: 'slope (2-lvl)',
    readSlopeSolid: 'slope (3-osc)',
    readMeasK4: 'meas. (k=4)',
    readPredK4: 'pred. (k=4)',
    readHStrat: 'H_strat',
    readMolar: 'M_air',
    readPIsa: 'P_ISA',
    readPIso: 'P_iso(288 K)',
    describeScaling: (st: string, ss: string, n: number, cm: string, cp: string) =>
      `1/N convergence slopes: two-level ${st}, 3-oscillator solid ${ss}. At N_bath = ${n}, k = 4: measured correction ${cm}, predicted ${cp}.`,
    describeTwoLevel: (r: string, p0: string, p1: string, e: string) =>
      `Two-level system at k_B T / Δ = ${r}: p₀ = ${p0}, p₁ = ${p1}, mean energy ⟨E⟩/Δ = ${e}.`,
    describeAtm: (h: string, hStrat: string, m: string, pIsa: string, pIso: string) =>
      `ISO 2533 atmosphere at h = ${h} km: stratosphere scale height ${hStrat} km, inferred molar mass ${m} g/mol, ISA pressure ${pIsa} kPa vs 288 K isothermal ${pIso} kPa.`,
  },
  he: {
    task: {
      'scaling-law': `בחנו את גרף ההתכנסות ${iso('1/N_bath')} והדגישו ${iso('N_bath = 30, 100, 300')}. עד כמה נוסחת העקמומיות הריבועית מתאימה לתיקון המדויק ב-${iso('k = 4')}?`,
      'two-level-limit': `גררו את ${iso('k_B T / Δ')} מ-${iso('0.05')} עד ${iso('20')}. באיזה תחום מתקרבים ${iso('p₀')} ו-${iso('p₁')} ל-${iso('0.5')}, ומדוע ${iso('⟨E⟩/Δ')} אינו חוצה את ${iso('0.5')} בשיווי משקל?`,
      stratosphere: `עברו לתצוגת האטמוספרה וגררו את הגובה מעבר לטרופופאוזה ב-${iso('11 km')}. מדוע ${iso('ln(P/P₀)')} ישר בסטרטוספרה ומתעקם מתחת ל-${iso('11 km')}?`,
    } satisfies Record<TaskId, string>,
    label: `איור חי: התכנסות כמותית כ-${iso('1/N')} להתפלגות בולצמן, אכלוס מערכת דו-רמתית קנונית כתלות בטמפרטורה, ופרופיל הלחץ של האטמוספרה התקנית ${iso('ISO 2533')}.`,
    keys: 'במקלדת: אנטר מאפס לברירת המחדל.',
    viewGroup: 'תצוגה',
    viewName: {
      scaling: `התכנסות ${iso('1/N')} ועקמומיות`,
      'two-level': 'מערכת דו-רמתית',
      atmosphere: `אטמוספרה (${iso('ISO 2533')})`,
    } satisfies Record<ConvergenceView, string>,
    bathGroup: `הדגשת אמבט ${iso('N_bath')}`,
    tempSlider: `טמפרטורה ${iso('k_B T / Δ')}`,
    altSlider: `גובה ${iso('h (km)')}`,
    scalingLeftTitle: `מרחק מבולצמן מול ${iso('N_bath')} (${iso('q/N = 1')})`,
    scalingRightTitle: `תיקון עקמומיות לוגריתמי (3 מתנדים, ${iso('k = 0..8')})`,
    nBathAxis: `מתנדי אמבט ${iso('N_bath')} (לוג)`,
    gapAxis: `${iso(`max|P_k ${MINUS} P_kᴮ|`)} (לוג)`,
    levelAxis: `רמת מערכת ${iso('k')}`,
    corrAxis: iso(`ln[Ω_b(q${MINUS}k)/Ω_b(q)] + βE_k`),
    tlLeftTitle: `הסתברויות קנוניות ${iso('p₀, p₁')}`,
    tlRightTitle: `אנרגיה ממוצעת ${iso('⟨E⟩ / Δ')}`,
    tempAxis: `${iso('k_B T / Δ')} (לוג)`,
    probAxis: 'הסתברות אכלוס',
    energyAxis: iso('⟨E⟩ / Δ'),
    atmLeftTitle: `לחץ ברומטרי לוגריתמי (${iso('ISO 2533')})`,
    atmRightTitle: `פרופיל טמפרטורה ${iso('T(h)')}`,
    altAxis: `גובה ${iso('h (km)')}`,
    lnPAxis: iso('ln(P / P₀)'),
    tempProfileAxis: `טמפרטורה ${iso('T (K)')}`,
    tropopause: '11 km',
    lapseNote: `${MINUS}6.5 K/km`,
    stratNote: 'T = 216.65 K',
    legendTwo: 'דו-רמתית',
    legendSolid: '3 מתנדים',
    legendSlope: `שיפוע ${iso(`${MINUS}1`)}`,
    legendIso288: `איזותרמי ${iso('288 K')}`,
    legendStratFit: 'התאמת סטרטוספרה',
    legendIsa: iso('ISO 2533'),
    readSlopeTwo: 'שיפוע (2 רמות)',
    readSlopeSolid: 'שיפוע (3 מתנדים)',
    readMeasK4: `מדוד (${iso('k=4')})`,
    readPredK4: `חזוי (${iso('k=4')})`,
    readHStrat: iso('H_strat'),
    readMolar: iso('M_air'),
    readPIsa: iso('P_ISA'),
    readPIso: iso('P_iso(288 K)'),
    describeScaling: (st: string, ss: string, n: number, cm: string, cp: string) =>
      `שיפועי התכנסות ${iso('1/N')}: דו-רמתית ${iso(st)}, מוצק 3 מתנדים ${iso(ss)}. ב-${iso(`N_bath = ${n}, k = 4`)}: תיקון מדוד ${iso(cm)}, חזוי ${iso(cp)}.`,
    describeTwoLevel: (r: string, p0: string, p1: string, e: string) =>
      `מערכת דו-רמתית ב-${iso(`k_B T / Δ = ${r}`)}: ${iso(`p₀ = ${p0}`)}, ${iso(`p₁ = ${p1}`)}, אנרגיה ממוצעת ${iso(`⟨E⟩/Δ = ${e}`)}.`,
    describeAtm: (h: string, hStrat: string, m: string, pIsa: string, pIso: string) =>
      `אטמוספרה ${iso('ISO 2533')} בגובה ${iso(`${h} km`)}: גובה סקאלה בסטרטוספרה ${iso(`${hStrat} km`)}, מסה מולרית ${iso(`${m} g/mol`)}, לחץ תקני ${iso(`${pIsa} kPa`)} מול איזותרמי ${iso(`${pIso} kPa`)}.`,
  },
} satisfies Record<Lang, unknown>;

export interface BoltzmannConvergenceProps {
  id?: string;
  lang: Lang;
  view?: ConvergenceView;
  highlightBath?: HighlightBath;
  tempRatio?: number;
  altKm?: number;
  tasks?: TaskId[];
}

function cleanView(v: unknown, fallback: ConvergenceView): ConvergenceView {
  return v === 'scaling' || v === 'two-level' || v === 'atmosphere' ? v : fallback;
}

function cleanHighlightBath(v: unknown, fallback: HighlightBath): HighlightBath {
  if (v === 30 || v === 100 || v === 300) return v;
  return fallback;
}

function cleanTempRatio(v: unknown, fallback: number): number {
  if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
    return Math.min(20, Math.max(0.05, v));
  }
  return fallback;
}

function cleanAltKm(v: unknown, fallback: number): number {
  if (typeof v === 'number' && Number.isFinite(v)) {
    return Math.min(20, Math.max(0, Math.round(v * 10) / 10));
  }
  return fallback;
}

function formatRatio(r: number): string {
  if (r < 0.2) return r.toFixed(3);
  if (r < 2) return r.toFixed(2);
  return r.toFixed(1);
}

export default function BoltzmannConvergence(props: BoltzmannConvergenceProps) {
  const figId = props.id ?? 'fig-11-1b';
  const L = TEXT[props.lang];
  const dir = props.lang === 'he' ? 'rtl' : 'ltr';
  const narrow = useNarrow();

  const initView = cleanView(props.view, 'scaling');
  const initBath = cleanHighlightBath(props.highlightBath, 100);
  const initRatio = cleanTempRatio(props.tempRatio, 0.5);
  const initAlt = cleanAltKm(props.altKm, 4.8);

  const [view, setView] = useState<ConvergenceView>(initView);
  const [highlightBath, setHighlightBath] = useState<HighlightBath>(initBath);
  const [tempRatio, setTempRatio] = useState<number>(initRatio);
  const [altKm, setAltKm] = useState<number>(initAlt);
  const [live, setLive] = useState('');

  const stateRef = useRef({ view, highlightBath, tempRatio, altKm });
  stateRef.current = { view, highlightBath, tempRatio, altKm };
  const invalidateRef = useRef(() => {});

  const tasks: TaskDef[] = (props.tasks ?? []).map((id) => ({ id, label: L.task[id] }));

  // Live derived values for current controls
  const curvSel = CURVATURE_MAP[highlightBath];
  const tlRes = twoLevelCanon(EPSILON_REF, (tempRatio * EPSILON_REF) / K_B);
  const tlEnergyNorm = tlRes.meanEnergy / EPSILON_REF;
  const isaNow = interpolateISA(altKm);
  const pIsaKpa = isaNow.pPa / 1000;
  const pIsoKpa = isothermalKpa(altKm);

  const slopeTwoStr = fmtSigned(SLOPE_TWO, 3);
  const slopeSolidStr = fmtSigned(SLOPE_SOLID, 3);
  const corrMeasK4Str = fmtSigned(curvSel.meas[4], 4);
  const corrPredK4Str = fmtSigned(curvSel.pred[4], 4);
  const hStratKmStr = (ATM_FIT.scaleHeight / 1000).toFixed(2);
  const molarGStr = (ATM_FIT.molarMassKgPerMol * 1000).toFixed(2);

  // Step bus subscription
  useEffect(
    () =>
      subscribeSteps(figId, (st) => {
        if ('view' in st) setView(cleanView(st.view, stateRef.current.view));
        if ('highlightBath' in st) setHighlightBath(cleanHighlightBath(st.highlightBath, stateRef.current.highlightBath));
        if ('tempRatio' in st) setTempRatio(cleanTempRatio(st.tempRatio, stateRef.current.tempRatio));
        if ('altKm' in st) setAltKm(cleanAltKm(st.altKm, stateRef.current.altKm));
      }),
    [figId],
  );

  // Update tasks, live summary, and redraw
  useEffect(() => {
    const want = (t: TaskId) => props.tasks?.includes(t);
    if (want('scaling-law') && view === 'scaling' && highlightBath === 300) markTask(`${figId}:scaling-law`);
    if (want('two-level-limit') && view === 'two-level' && tempRatio >= 5) markTask(`${figId}:two-level-limit`);
    if (want('stratosphere') && view === 'atmosphere' && altKm >= 11) markTask(`${figId}:stratosphere`);

    if (view === 'scaling') {
      setLive(L.describeScaling(slopeTwoStr, slopeSolidStr, highlightBath, corrMeasK4Str, corrPredK4Str));
    } else if (view === 'two-level') {
      setLive(
        L.describeTwoLevel(
          formatRatio(tempRatio),
          tlRes.p0.toFixed(3),
          tlRes.p1.toFixed(3),
          tlEnergyNorm.toFixed(3),
        ),
      );
    } else {
      setLive(
        L.describeAtm(
          altKm.toFixed(1),
          hStratKmStr,
          molarGStr,
          pIsaKpa.toFixed(1),
          pIsoKpa.toFixed(1),
        ),
      );
    }
    invalidateRef.current();
  }, [view, highlightBath, tempRatio, altKm, narrow, props.lang]);

  // ---- Canvas drawing ----
  const drawScalingView = (
    ctx: CanvasRenderingContext2D,
    left: { x: number; y: number; w: number; h: number },
    right: { x: number; y: number; w: number; h: number },
    p: Palette,
    hb: HighlightBath,
  ) => {
    // --- Left: log–log max|P_k - P_k^B| vs N_bath ---
    ctx.save();
    ctx.font = `600 12px ${p.fontUi}`;
    ctx.fillStyle = p.ink;
    ctx.direction = dir;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(L.scalingLeftTitle, left.x + left.w / 2, left.y + 6);
    ctx.restore();

    const lBox = insetBox(left, { l: 54, r: 14, t: 38, b: 42 });
    const lPlot = makePlot(
      lBox,
      {
        min: 15,
        max: 900,
        scale: 'log',
        ticks: narrow ? [20, 80, 320, 640] : SCALING_BATHS,
        format: (v) => String(Math.round(v)),
        label: L.nBathAxis,
      },
      {
        min: 1e-4,
        max: 0.05,
        scale: 'log',
        label: L.gapAxis,
      },
    );
    drawAxes(ctx, lPlot, p, { dir });

    // Dashed slope -1 guide lines
    const n0 = SCALING_BATHS[0];
    const d0Two = SWEEP_TWO.distances[0];
    const d0Solid = SWEEP_SOLID.distances[0];
    drawCurve(ctx, lPlot, (n) => d0Two * (n0 / n), {
      color: withAlpha(p.cold, 0.5),
      width: 1.4,
      dash: [5, 4],
    });
    drawCurve(ctx, lPlot, (n) => d0Solid * (n0 / n), {
      color: withAlpha(p.heat, 0.5),
      width: 1.4,
      dash: [5, 4],
    });

    // Exact curves & markers
    polyline(ctx, lPlot, SWEEP_TWO.nBath, SWEEP_TWO.distances, p.cold, 2);
    polyline(ctx, lPlot, SWEEP_SOLID.nBath, SWEEP_SOLID.distances, p.heat, 2);
    for (let i = 0; i < SCALING_BATHS.length; i++) {
      marker(ctx, lPlot.px(SWEEP_TWO.nBath[i]), lPlot.py(SWEEP_TWO.distances[i]), 0, 3.8, p.cold, p.paper);
      marker(ctx, lPlot.px(SWEEP_SOLID.nBath[i]), lPlot.py(SWEEP_SOLID.distances[i]), 1, 3.6, p.heat, p.paper);
    }

    // Left legend
    ctx.save();
    ctx.font = `500 11px ${p.fontUi}`;
    ctx.direction = dir;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const ly = left.y + 26;
    let lx = lBox.x + 4;
    marker(ctx, lx + 4, ly, 0, 3.5, p.cold);
    ctx.fillStyle = p.ink2;
    ctx.fillText(L.legendTwo, lx + 12, ly);
    lx += 12 + ctx.measureText(L.legendTwo).width + 12;
    marker(ctx, lx + 4, ly, 1, 3.3, p.heat);
    ctx.fillStyle = p.ink2;
    ctx.fillText(L.legendSolid, lx + 12, ly);
    lx += 12 + ctx.measureText(L.legendSolid).width + 12;
    ctx.strokeStyle = p.ink2;
    ctx.lineWidth = 1.4;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(lx, ly);
    ctx.lineTo(lx + 14, ly);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = p.ink2;
    ctx.fillText(L.legendSlope, lx + 18, ly);
    ctx.restore();

    // --- Right: measuredLogCorrection (dots) vs predictedLogCorrection (curves) ---
    ctx.save();
    ctx.font = `600 12px ${p.fontUi}`;
    ctx.fillStyle = p.ink;
    ctx.direction = dir;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(L.scalingRightTitle, right.x + right.w / 2, right.y + 6);
    ctx.restore();

    const rBox = insetBox(right, { l: 54, r: 14, t: 38, b: 42 });
    const rPlot = makePlot(
      rBox,
      {
        min: 0,
        max: CURV_MAX_K,
        ticks: [0, 2, 4, 6, 8],
        format: (v) => String(Math.round(v)),
        label: L.levelAxis,
      },
      {
        min: -0.65,
        max: 0.05,
        ticks: [-0.6, -0.4, -0.2, 0],
        format: (v) => (v < 0 ? `${MINUS}${Math.abs(v).toFixed(1)}` : '0'),
        label: L.corrAxis,
      },
    );
    drawAxes(ctx, rPlot, p, { dir });

    // Zero baseline
    drawCurve(ctx, rPlot, () => 0, { color: p.ink3, width: 1.2, dash: [4, 4], samples: 2 });

    const bathStyles: Record<HighlightBath, { color: string; shape: number }> = {
      30: { color: p.hot, shape: 0 },
      100: { color: p.heat, shape: 1 },
      300: { color: p.cold, shape: 2 },
    };

    // Draw non-highlighted first, then highlighted on top
    const drawOrder: HighlightBath[] = [...CURVATURE_BATHS.filter((b) => b !== hb), hb];
    for (const b of drawOrder) {
      const data = CURVATURE_MAP[b];
      const st = bathStyles[b];
      const isHi = b === hb;
      const col = isHi ? st.color : withAlpha(st.color, 0.38);

      // Predicted quadratic curve
      drawCurve(ctx, rPlot, (k) => 0.5 * (k * EPSILON_REF) * (k * EPSILON_REF) * data.curv, {
        color: col,
        width: isHi ? 2.4 : 1.4,
      });

      // Exact measured points k = 0..8
      ctx.save();
      ctx.beginPath();
      ctx.rect(rBox.x - 4, rBox.y - 4, rBox.w + 8, rBox.h + 8);
      ctx.clip();
      for (let k = 0; k <= CURV_MAX_K; k++) {
        const yv = data.meas[k];
        if (!Number.isFinite(yv)) continue;
        const sx = rPlot.px(k);
        const sy = rPlot.py(yv);
        marker(ctx, sx, sy, st.shape, isHi ? 4.3 : 3.0, col, isHi ? p.paper : undefined);
      }
      // Subtle ring around k = 4 on the highlighted bath
      if (isHi && Number.isFinite(data.meas[4])) {
        const sx = rPlot.px(4);
        const sy = rPlot.py(data.meas[4]);
        ctx.strokeStyle = p.ink;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(sx, sy, 8, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Right legend
    ctx.save();
    ctx.font = `500 11px ${p.fontUi}`;
    ctx.direction = 'ltr';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const rly = right.y + 26;
    let rlx = rBox.x + 4;
    for (const b of CURVATURE_BATHS) {
      const st = bathStyles[b];
      const isHi = b === hb;
      marker(ctx, rlx + 4, rly, st.shape, isHi ? 3.8 : 3.0, st.color);
      ctx.font = `${isHi ? 700 : 500} 11px ${p.fontUi}`;
      ctx.fillStyle = isHi ? p.ink : p.ink2;
      const txt = `N=${b}`;
      ctx.fillText(txt, rlx + 12, rly);
      rlx += 12 + ctx.measureText(txt).width + 14;
    }
    ctx.restore();
  };

  const drawTwoLevelView = (
    ctx: CanvasRenderingContext2D,
    left: { x: number; y: number; w: number; h: number },
    right: { x: number; y: number; w: number; h: number },
    p: Palette,
    ratio: number,
  ) => {
    const xTicks = narrow ? [0.05, 0.1, 0.5, 1, 5, 20] : [0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20];
    const fmtX = (v: number) => (v < 1 ? String(v) : String(Math.round(v)));
    const cur = twoLevelCanon(EPSILON_REF, (ratio * EPSILON_REF) / K_B);
    const curE = cur.meanEnergy / EPSILON_REF;

    // --- Left: p_0 and p_1 vs k_B T / Delta ---
    ctx.save();
    ctx.font = `600 12px ${p.fontUi}`;
    ctx.fillStyle = p.ink;
    ctx.direction = dir;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(L.tlLeftTitle, left.x + left.w / 2, left.y + 6);
    ctx.restore();

    const lBox = insetBox(left, { l: 50, r: 14, t: 38, b: 42 });
    const lPlot = makePlot(
      lBox,
      { min: 0.05, max: 20, scale: 'log', ticks: xTicks, format: fmtX, label: L.tempAxis },
      { min: 0, max: 1.05, ticks: [0, 0.25, 0.5, 0.75, 1], format: (v) => v.toFixed(2), label: L.probAxis },
    );
    drawAxes(ctx, lPlot, p, { dir });

    // Dashed 0.5 asymptote
    drawCurve(ctx, lPlot, () => 0.5, { color: p.ink3, width: 1.3, dash: [5, 4], samples: 2 });

    // Vertical marker at current tempRatio
    ctx.save();
    ctx.strokeStyle = withAlpha(p.accent, 0.7);
    ctx.lineWidth = 1.4;
    ctx.setLineDash([4, 4]);
    const mx = lPlot.px(ratio);
    ctx.beginPath();
    ctx.moveTo(mx, lBox.y);
    ctx.lineTo(mx, lBox.y + lBox.h);
    ctx.stroke();
    ctx.restore();

    drawCurve(ctx, lPlot, (r) => twoLevelCanon(EPSILON_REF, (r * EPSILON_REF) / K_B).p0, {
      color: p.cold,
      width: 2.3,
    });
    drawCurve(ctx, lPlot, (r) => twoLevelCanon(EPSILON_REF, (r * EPSILON_REF) / K_B).p1, {
      color: p.hot,
      width: 2.3,
    });

    drawMarker(ctx, lPlot, ratio, cur.p0, p.cold, { radius: 5 });
    drawMarker(ctx, lPlot, ratio, cur.p1, p.hot, { radius: 5 });

    // Left legend
    ctx.save();
    ctx.font = `600 11px ${p.fontUi}`;
    ctx.direction = 'ltr';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const ly = left.y + 26;
    ctx.fillStyle = p.cold;
    ctx.fillText('— p₀', lBox.x + 6, ly);
    ctx.fillStyle = p.hot;
    ctx.fillText('— p₁', lBox.x + 56, ly);
    ctx.fillStyle = p.ink2;
    ctx.fillText('- - 0.5', lBox.x + 106, ly);
    ctx.restore();

    // --- Right: <E>/Delta vs k_B T / Delta ---
    ctx.save();
    ctx.font = `600 12px ${p.fontUi}`;
    ctx.fillStyle = p.ink;
    ctx.direction = dir;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(L.tlRightTitle, right.x + right.w / 2, right.y + 6);
    ctx.restore();

    const rBox = insetBox(right, { l: 50, r: 14, t: 38, b: 42 });
    const rPlot = makePlot(
      rBox,
      { min: 0.05, max: 20, scale: 'log', ticks: xTicks, format: fmtX, label: L.tempAxis },
      { min: 0, max: 0.6, ticks: [0, 0.1, 0.2, 0.3, 0.4, 0.5], format: (v) => v.toFixed(1), label: L.energyAxis },
    );
    drawAxes(ctx, rPlot, p, { dir });

    drawCurve(ctx, rPlot, () => 0.5, { color: p.ink3, width: 1.3, dash: [5, 4], samples: 2 });
    drawCurve(ctx, rPlot, (r) => twoLevelCanon(EPSILON_REF, (r * EPSILON_REF) / K_B).meanEnergy / EPSILON_REF, {
      color: p.accent,
      width: 2.3,
    });
    drawMarker(ctx, rPlot, ratio, curE, p.accent, { guides: true, radius: 5 });

    // Right legend
    ctx.save();
    ctx.font = `600 11px ${p.fontUi}`;
    ctx.direction = 'ltr';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const rly = right.y + 26;
    ctx.fillStyle = p.accent;
    ctx.fillText('— ⟨E⟩/Δ', rBox.x + 6, rly);
    ctx.fillStyle = p.ink2;
    ctx.fillText('- - 0.5 (T → ∞)', rBox.x + 76, rly);
    ctx.restore();
  };

  const drawAtmosphereView = (
    ctx: CanvasRenderingContext2D,
    left: { x: number; y: number; w: number; h: number },
    right: { x: number; y: number; w: number; h: number },
    p: Palette,
    alt: number,
  ) => {
    const cur = interpolateISA(alt);
    const curLnP = Math.log(cur.pPa / P0_PA);

    // --- Left: ln(P / P_0) vs altitude h (0..20 km) ---
    ctx.save();
    ctx.font = `600 12px ${p.fontUi}`;
    ctx.fillStyle = p.ink;
    ctx.direction = dir;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(L.atmLeftTitle, left.x + left.w / 2, left.y + 6);
    ctx.restore();

    const lBox = insetBox(left, { l: 50, r: 14, t: 38, b: 42 });
    const lPlot = makePlot(
      lBox,
      { min: 0, max: 20, ticks: [0, 5, 10, 15, 20], format: (v) => String(Math.round(v)), label: L.altAxis },
      {
        min: -3.2,
        max: 0.15,
        ticks: [-3, -2, -1, 0],
        format: (v) => (v < 0 ? `${MINUS}${Math.abs(v).toFixed(0)}` : '0'),
        label: L.lnPAxis,
      },
    );
    drawAxes(ctx, lPlot, p, { dir });

    // Tropopause vertical divider at h = 11 km
    const x11L = lPlot.px(11);
    ctx.save();
    ctx.fillStyle = withAlpha(p.work, 0.06);
    ctx.fillRect(x11L, lBox.y, lBox.x + lBox.w - x11L, lBox.h);
    ctx.strokeStyle = p.ink3;
    ctx.lineWidth = 1.1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(x11L, lBox.y);
    ctx.lineTo(x11L, lBox.y + lBox.h);
    ctx.stroke();
    ctx.restore();

    // Isothermal 288.15 K air line (blue dashed)
    drawCurve(ctx, lPlot, (hKm) => -(hKm * 1000) / H_288_M, {
      color: p.cold,
      width: 1.8,
      dash: [6, 4],
      samples: 40,
    });

    // Stratosphere exact OLS fit (green dashed across 11-20 km, faint extension below)
    drawCurve(ctx, lPlot, (hKm) => (hKm < 11 ? ATM_FIT.intercept + ATM_FIT.slope * (hKm * 1000) : Number.NaN), {
      color: withAlpha(p.work, 0.35),
      width: 1.4,
      dash: [4, 4],
      samples: 40,
    });
    drawCurve(ctx, lPlot, (hKm) => (hKm >= 11 ? ATM_FIT.intercept + ATM_FIT.slope * (hKm * 1000) : Number.NaN), {
      color: p.work,
      width: 2.2,
      dash: [6, 3],
      samples: 40,
    });

    // All 41 ISO 2533 rows as crisp data points
    for (const row of STANDARD_ATMOSPHERE_DATA) {
      const sx = lPlot.px(row.h / 1000);
      const sy = lPlot.py(Math.log(row.P / P0_PA));
      ctx.beginPath();
      ctx.arc(sx, sy, 2.5, 0, Math.PI * 2);
      ctx.fillStyle = row.h >= 11000 ? p.work : p.ink;
      ctx.fill();
    }

    // Current altitude vertical marker + highlighted dot
    ctx.save();
    ctx.strokeStyle = withAlpha(p.accent, 0.75);
    ctx.lineWidth = 1.4;
    ctx.setLineDash([4, 4]);
    const xAltL = lPlot.px(alt);
    ctx.beginPath();
    ctx.moveTo(xAltL, lBox.y);
    ctx.lineTo(xAltL, lBox.y + lBox.h);
    ctx.stroke();
    ctx.restore();
    drawMarker(ctx, lPlot, alt, curLnP, p.accent, { radius: 5 });

    // Left legend
    ctx.save();
    ctx.font = `500 10.5px ${p.fontUi}`;
    ctx.direction = dir;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const ly = left.y + 26;
    let lx = lBox.x + 2;
    ctx.fillStyle = p.ink;
    ctx.fillText(`● ${L.legendIsa}`, lx, ly);
    lx += ctx.measureText(`● ${L.legendIsa}`).width + 8;
    ctx.fillStyle = p.work;
    ctx.fillText(`-- ${L.legendStratFit}`, lx, ly);
    lx += ctx.measureText(`-- ${L.legendStratFit}`).width + 8;
    ctx.fillStyle = p.cold;
    ctx.fillText(`-- ${L.legendIso288}`, lx, ly);
    ctx.restore();

    // --- Right: Temperature profile T(h) ---
    ctx.save();
    ctx.font = `600 12px ${p.fontUi}`;
    ctx.fillStyle = p.ink;
    ctx.direction = dir;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(L.atmRightTitle, right.x + right.w / 2, right.y + 6);
    ctx.restore();

    const rBox = insetBox(right, { l: 50, r: 14, t: 38, b: 42 });
    const rPlot = makePlot(
      rBox,
      { min: 0, max: 20, ticks: [0, 5, 10, 15, 20], format: (v) => String(Math.round(v)), label: L.altAxis },
      {
        min: 200,
        max: 300,
        ticks: [200, 220, 240, 260, 280, 300],
        format: (v) => String(Math.round(v)),
        label: L.tempProfileAxis,
      },
    );
    drawAxes(ctx, rPlot, p, { dir });

    // Shaded stratosphere band (11-20 km)
    const x11R = rPlot.px(11);
    ctx.save();
    ctx.fillStyle = withAlpha(p.work, 0.06);
    ctx.fillRect(x11R, rBox.y, rBox.x + rBox.w - x11R, rBox.h);
    ctx.strokeStyle = p.ink3;
    ctx.lineWidth = 1.1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(x11R, rBox.y);
    ctx.lineTo(x11R, rBox.y + rBox.h);
    ctx.stroke();
    ctx.restore();

    // Isothermal 288.15 K reference line
    drawCurve(ctx, rPlot, () => T0_K, { color: withAlpha(p.cold, 0.65), width: 1.5, dash: [6, 4], samples: 2 });

    // Piecewise ISA temperature curve: troposphere (0-11 km) in hot, stratosphere (11-20 km) in work/green
    const tropH = STANDARD_ATMOSPHERE_DATA.filter((r) => r.h <= 11000).map((r) => r.h / 1000);
    const tropT = STANDARD_ATMOSPHERE_DATA.filter((r) => r.h <= 11000).map((r) => r.T);
    const stratH = STANDARD_ATMOSPHERE_DATA.filter((r) => r.h >= 11000).map((r) => r.h / 1000);
    const stratT = STANDARD_ATMOSPHERE_DATA.filter((r) => r.h >= 11000).map((r) => r.T);
    polyline(ctx, rPlot, tropH, tropT, p.hot, 2.3);
    polyline(ctx, rPlot, stratH, stratT, p.work, 2.3);

    // Annotations for troposphere lapse rate and constant stratosphere T
    ctx.save();
    ctx.font = `600 11px ${p.fontUi}`;
    ctx.direction = 'ltr';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillStyle = p.hot;
    ctx.fillText(L.lapseNote, rPlot.px(5.2), rPlot.py(262));
    ctx.fillStyle = p.work;
    ctx.fillText(L.stratNote, rPlot.px(15.5), rPlot.py(221));
    ctx.fillStyle = p.ink2;
    ctx.textBaseline = 'top';
    ctx.fillText(L.tropopause, x11R, rBox.y + 4);
    ctx.restore();

    // Current altitude marker
    ctx.save();
    ctx.strokeStyle = withAlpha(p.accent, 0.75);
    ctx.lineWidth = 1.4;
    ctx.setLineDash([4, 4]);
    const xAltR = rPlot.px(alt);
    ctx.beginPath();
    ctx.moveTo(xAltR, rBox.y);
    ctx.lineTo(xAltR, rBox.y + rBox.h);
    ctx.stroke();
    ctx.restore();
    drawMarker(ctx, rPlot, alt, cur.tempK, p.accent, { radius: 5 });
  };

  const draw = ({ ctx, view: vw, palette: p }: FrameInfo) => {
    const st = stateRef.current;
    const leftBox = narrow
      ? { x: 0, y: 0, w: vw.w, h: vw.h * 0.49 }
      : { x: 0, y: 0, w: vw.w * 0.5, h: vw.h };
    const rightBox = narrow
      ? { x: 0, y: vw.h * 0.51, w: vw.w, h: vw.h * 0.49 }
      : { x: vw.w * 0.5, y: 0, w: vw.w * 0.5, h: vw.h };

    if (st.view === 'scaling') {
      drawScalingView(ctx, leftBox, rightBox, p, st.highlightBath);
    } else if (st.view === 'two-level') {
      drawTwoLevelView(ctx, leftBox, rightBox, p, st.tempRatio);
    } else {
      drawAtmosphereView(ctx, leftBox, rightBox, p, st.altKm);
    }
  };

  const { canvasRef, invalidate } = useFigureCanvas(draw, {
    worldWidth: 1,
    worldHeight: 1,
    animate: false,
  });
  invalidateRef.current = invalidate;

  const reset = () => {
    setView(initView);
    setHighlightBath(initBath);
    setTempRatio(initRatio);
    setAltKm(initAlt);
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Enter') {
      reset();
      e.preventDefault();
    }
  };

  const logTempSliderVal = Math.max(LOG_T_MIN, Math.min(LOG_T_MAX, Math.log10(tempRatio)));
  const handleTempSlider = (e: Event) => {
    const v = Number((e.target as HTMLInputElement).value);
    if (Number.isFinite(v)) {
      setTempRatio(cleanTempRatio(Math.pow(10, v), 0.5));
    }
  };
  const handleAltSlider = (e: Event) => {
    const v = Number((e.target as HTMLInputElement).value);
    if (Number.isFinite(v)) {
      setAltKm(cleanAltKm(v, 4.8));
    }
  };

  return (
    <SimShell
      fig={figId}
      lang={props.lang}
      label={`${L.label} ${live} ${L.keys}`}
      canvasRef={canvasRef}
      aspect={narrow ? 0.72 : 1.95}
      live={live}
      tasks={tasks}
      onReset={reset}
      onKeyDown={onKeyDown}
      readout={
        view === 'scaling' ? (
          <span class="gas-readout">
            <span>
              {L.readSlopeTwo} ={' '}
              <bdi class="ltr">
                <output class="q" data-testid="slope-two">{slopeTwoStr}</output>
              </bdi>
            </span>
            <span>
              {L.readSlopeSolid} ={' '}
              <bdi class="ltr">
                <output class="q" data-testid="slope-solid">{slopeSolidStr}</output>
              </bdi>
            </span>
            <span>
              {L.readMeasK4} ={' '}
              <bdi class="ltr">
                <output class="q" data-testid="corr-meas-k4">{corrMeasK4Str}</output>
              </bdi>
            </span>
            <span>
              {L.readPredK4} ={' '}
              <bdi class="ltr">
                <output class="q" data-testid="corr-pred-k4">{corrPredK4Str}</output>
              </bdi>
            </span>
          </span>
        ) : view === 'two-level' ? (
          <span class="gas-readout">
            <span>
              <bdi class="ltr">
                p₀ = <output class="q" data-testid="tl-p0">{tlRes.p0.toFixed(3)}</output>
              </bdi>
            </span>
            <span>
              <bdi class="ltr">
                p₁ = <output class="q" data-testid="tl-p1">{tlRes.p1.toFixed(3)}</output>
              </bdi>
            </span>
            <span>
              <bdi class="ltr">
                ⟨E⟩/Δ = <output class="q" data-testid="tl-energy">{tlEnergyNorm.toFixed(3)}</output>
              </bdi>
            </span>
          </span>
        ) : (
          <span class="gas-readout">
            <span>
              {L.readHStrat} ={' '}
              <bdi class="ltr">
                <output class="q" data-testid="atm-h-strat">{hStratKmStr}</output> km
              </bdi>
            </span>
            <span>
              {L.readMolar} ={' '}
              <bdi class="ltr">
                <output class="q" data-testid="atm-molar">{molarGStr}</output> g/mol
              </bdi>
            </span>
            <span>
              {L.readPIsa} ={' '}
              <bdi class="ltr">
                <output class="q" data-testid="atm-p-isa">{pIsaKpa.toFixed(1)}</output> kPa
              </bdi>
            </span>
            <span>
              {L.readPIso} ={' '}
              <bdi class="ltr">
                <output class="q" data-testid="atm-p-iso">{pIsoKpa.toFixed(1)}</output> kPa
              </bdi>
            </span>
          </span>
        )
      }
      controls={
        <>
          <div class="group" role="group" aria-label={L.viewGroup}>
            {(['scaling', 'two-level', 'atmosphere'] as ConvergenceView[]).map((v) => (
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

          {view === 'scaling' && (
            <div class="group" role="group" aria-label={L.bathGroup}>
              {CURVATURE_BATHS.map((b) => (
                <button
                  key={b}
                  type="button"
                  class={`toggle ${highlightBath === b ? 'on' : ''}`}
                  aria-pressed={highlightBath === b}
                  data-bath={String(b)}
                  onClick={() => setHighlightBath(b)}
                >
                  <bdi dir="ltr">N = {b}</bdi>
                </button>
              ))}
            </div>
          )}

          {view === 'two-level' && (
            <label class="slider">
              <span class="slider-label">{L.tempSlider}</span>
              <input
                type="range"
                dir="ltr"
                data-control="temp-ratio"
                min={LOG_T_MIN}
                max={LOG_T_MAX}
                step={0.01}
                value={logTempSliderVal}
                aria-valuetext={formatRatio(tempRatio)}
                onInput={handleTempSlider}
                onChange={handleTempSlider}
              />
              <output class="q">{formatRatio(tempRatio)}</output>
            </label>
          )}

          {view === 'atmosphere' && (
            <label class="slider">
              <span class="slider-label">{L.altSlider}</span>
              <input
                type="range"
                dir="ltr"
                data-control="alt-km"
                min={0}
                max={20}
                step={0.1}
                value={altKm}
                aria-valuetext={`${altKm.toFixed(1)} km`}
                onInput={handleAltSlider}
                onChange={handleAltSlider}
              />
              <output class="q">{altKm.toFixed(1)} km</output>
            </label>
          )}
        </>
      }
    />
  );
}
