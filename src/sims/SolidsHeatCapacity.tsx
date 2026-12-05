/**
 * Heat capacity of solids: Debye & Einstein models vs NIST silver, plus quantum mode freeze-out
 * (lesson 16.1, figure 16.1b).
 *
 * Two modes:
 * - 'models': Left panel shows molar C_V(T) on 1–300 K (linear or log–log with T³ slope guide)
 *   comparing Debye, Einstein, Dulong–Petit (3R), and the 78 NIST silver points. Right panel shows
 *   the low-temperature diagnostic C/T vs T² (1–8 K), exposing the conduction-electron intercept
 *   γ = 0.641 mJ/(mol·K²), Debye's straight T³ line, and Einstein's exponential collapse.
 * - 'modes': "One quantum rule, two rescues" — left panel plots ⟨E⟩/(k_B T) = x/(e^x − 1) vs u = ω/ω_D
 *   with the affordable thermal window (ħω ≤ k_B T); right panel compares Debye's 3u² spectral
 *   heat-capacity density, Einstein's single-frequency spike at u = 0.75, and cavity photons with no cutoff.
 *
 * All physics is imported strictly from ../physics/radiation.
 */

import { useEffect, useRef, useState } from 'preact/hooks';
import type { Lang } from '~/i18n';
import { subscribeSteps } from '~/ui/steps';
import {
  K_B,
  R_GAS,
  SILVER_CP_DATA,
  SILVER_GAMMA,
  debyeHeatCapacity,
  debyeLowT,
  einsteinHeatCapacity,
  harmonicHeatCapacity,
  modeOccupation,
  silverLatticeCp,
  silverMolarCp,
} from '../physics/radiation';
import { useFigureCanvas, type FrameInfo } from './core/canvas';
import { sci } from './core/format';
import { withAlpha } from './core/ink';
import { drawAxes, drawCurve, insetBox, makePlot, type Plot } from './core/plot';
import SimShell from './core/SimShell';
import { useNarrow } from './core/useNarrow';

export type SolidsMode = 'models' | 'modes';

export interface SolidsHeatCapacityProps {
  id?: string;
  fig?: string;
  lang: Lang;
  mode?: SolidsMode;
  thetaD?: number;
  thetaE?: number;
  logScale?: boolean;
  subtractElec?: boolean;
  tRatio?: number;
}

const lri = (s: string) => '\u2066' + s + '\u2069';

const THETA_D_MIN = 80;
const THETA_D_MAX = 2400;
const THETA_E_MIN = 50;
const THETA_E_MAX = 1800;
const T_RATIO_MIN = 0.05;
const T_RATIO_MAX = 2.0;

const DULONG_PETIT = 3 * R_GAS;
const EINSTEIN_U = Math.sqrt(3 / 5);
// Peak of photon heat-capacity spectral weight x^4 e^x / (e^x - 1)^2 occurs at x ≈ 3.830016
const PHOTON_C_X = 3.830016096;
const PHOTON_C_PEAK = (PHOTON_C_X ** 4 * Math.exp(PHOTON_C_X)) / Math.expm1(PHOTON_C_X) ** 2;
const SILVER_FIT_PTS = SILVER_CP_DATA.filter((pt) => pt.t >= 4 && pt.t <= 100);
const SILVER_LOW_PTS = SILVER_CP_DATA.filter((pt) => pt.t <= 8);

const PRESETS = [
  { id: 'silver', thetaD: 218, thetaE: 160 },
  { id: 'diamond', thetaD: 2230, thetaE: 1310 },
  { id: 'lead', thetaD: 105, thetaE: 78 },
] as const;

type PresetId = (typeof PRESETS)[number]['id'];

const TEXT = {
  en: {
    label: 'Live figure: Debye and Einstein heat capacity of solids compared with NIST silver data, and quantum mode freeze-out.',
    keys: 'Keys: left and right arrows adjust θ_D (or T/θ_D), L toggles log–log axes, E toggles electronic subtraction, M switches mode.',
    modesLabel: 'Display mode',
    modeModels: 'Models & NIST silver',
    modeModes: 'Quantum mode freeze-out',
    thetaDLabel: 'Debye temperature θ_D',
    thetaELabel: 'Einstein temperature θ_E',
    tRatioLabel: 'Reduced temperature T / θ_D',
    presetsLabel: 'Solid presets',
    preset: {
      silver: 'Silver (218 / 160 K)',
      diamond: 'Diamond (2230 / 1310 K)',
      lead: 'Lead (105 / 78 K)',
    } satisfies Record<PresetId, string>,
    logScale: 'Log–log axes',
    subtractElec: 'Subtract electronic γT',
    readoutDebyeRms: 'Debye RMS (Ag 4–100 K)',
    readoutEinsteinRms: 'Einstein RMS (Ag 4–100 K)',
    readoutC4: 'Debye C(4 K)',
    readoutC300: 'Debye C(300 K)',
    readoutModeX: 'θ_D / T',
    readoutDebyeC: 'C_Debye / 3Nk_B',
    readoutEinsteinC: 'C_Einstein / 3Nk_B',
    readoutDpFrac: 'Debye % of Dulong–Petit',
    panelCv: 'Molar heat capacity vs T',
    panelLowT: 'Low-T diagnostic: C/T vs T² (1–8 K)',
    xTemp: 'temperature T (K)',
    yCv: 'C (J / mol·K)',
    xT2: 'T² (K²)',
    yCT: 'C / T (mJ / mol·K²)',
    legDebye: 'Debye',
    legEinstein: 'Einstein',
    legNist: 'NIST Ag',
    legDp: '3R (Dulong–Petit)',
    legLatOnly: 'lattice βT² (Ag)',
    gammaTag: 'γ = 0.641',
    panelEnergy: 'Mean energy per mode ⟨E⟩ / (k_B T)',
    panelSpectral: 'Heat-capacity spectral weight vs u = ω / ω_D',
    xFreqU: 'dimensionless frequency u = ω / ω_D',
    yEnergy: '⟨E⟩ / (k_B T)',
    ySpec: 'heat-capacity weight',
    classicalLine: 'classical = 1',
    thermalWindow: 'ħω ≤ k_B T',
    cutoffTag: 'ω_D',
    legDebyeSpec: 'Debye 3u² c_osc',
    legEinsteinSpec: 'Einstein (u=√3/5)',
    legPhotonSpec: 'cavity photons (no cutoff)',
    describeModels: (td: number, te: number, logS: boolean, subE: boolean, dRms: number, eRms: number) =>
      `Solids heat capacity models: Debye temperature ${td} K, Einstein temperature ${te} K, ${logS ? 'log–log' : 'linear'} axes, electronic term ${subE ? 'subtracted' : 'included'}. Silver 4 to 100 K RMS residual: Debye ${dRms.toFixed(1)}%, Einstein ${eRms.toFixed(1)}%.`,
    describeModes: (tr: number, dc: number, ec: number) =>
      `Quantum mode freeze-out at T / θ_D = ${tr.toFixed(2)}. Debye reaches ${(dc * 100).toFixed(1)}% and Einstein reaches ${(ec * 100).toFixed(1)}% of Dulong–Petit.`,
  },
  he: {
    label: `איור חי: קיבול חום של מוצקים לפי מודל דבאי ומודל איינשטיין מול מדידות כסף של ${lri('NIST')}, וקפיאת אופנים קוונטית.`,
    keys: `במקלדת: חיצי ימין ושמאל משנים את ${lri('θ_D')} (או ${lri('T/θ_D')}), ${lri('L')} מחליף צירים לוגריתמיים, ${lri('E')} מחליף חיסור אלקטרונים, ${lri('M')} מחליף מצב.`,
    modesLabel: 'מצב תצוגה',
    modeModels: `מודלים ונתוני כסף (${lri('NIST')})`,
    modeModes: 'קפיאת אופנים קוונטית',
    thetaDLabel: `טמפרטורת דבאי ${lri('θ_D')}`,
    thetaELabel: `טמפרטורת איינשטיין ${lri('θ_E')}`,
    tRatioLabel: `טמפרטורה מצומצמת ${lri('T / θ_D')}`,
    presetsLabel: 'מוצקים קבועים מראש',
    preset: {
      silver: `כסף (${lri('218 / 160 K')})`,
      diamond: `יהלום (${lri('2230 / 1310 K')})`,
      lead: `עופרת (${lri('105 / 78 K')})`,
    } satisfies Record<PresetId, string>,
    logScale: 'צירים לוגריתמיים',
    subtractElec: `חיסור אלקטרונים ${lri('γT')}`,
    readoutDebyeRms: `שגיאת ${lri('RMS')} דבאי (${lri('Ag 4–100 K')})`,
    readoutEinsteinRms: `שגיאת ${lri('RMS')} איינשטיין (${lri('Ag 4–100 K')})`,
    readoutC4: `דבאי ב-${lri('4 K')}`,
    readoutC300: `דבאי ב-${lri('300 K')}`,
    readoutModeX: `היחס ${lri('θ_D / T')}`,
    readoutDebyeC: `דבאי ${lri('C / 3Nk_B')}`,
    readoutEinsteinC: `איינשטיין ${lri('C / 3Nk_B')}`,
    readoutDpFrac: 'אחוז דבאי מגבול דולונג–פטי',
    panelCv: `קיבול חום מולרי מול ${lri('T')}`,
    panelLowT: `אבחון טמפרטורה נמוכה: ${lri('C/T')} מול ${lri('T²')} (${lri('1–8 K')})`,
    xTemp: `טמפרטורה ${lri('T (K)')}`,
    yCv: `קיבול חום ${lri('C (J/mol·K)')}`,
    xT2: `${lri('T² (K²)')}`,
    yCT: `${lri('C/T (mJ/mol·K²)')}`,
    legDebye: 'דבאי',
    legEinstein: 'איינשטיין',
    legNist: `כסף ${lri('NIST')}`,
    legDp: `${lri('3R')} (דולונג–פטי)`,
    legLatOnly: `סריג בלבד ${lri('βT²')}`,
    gammaTag: lri('γ = 0.641'),
    panelEnergy: `אנרגיה ממוצעת לאופן ${lri('⟨E⟩ / (k_B T)')}`,
    panelSpectral: `משקל קיבול חום ספקטרלי מול ${lri('u = ω / ω_D')}`,
    xFreqU: `תדירות חסרת ממד ${lri('u = ω / ω_D')}`,
    yEnergy: lri('⟨E⟩ / (k_B T)'),
    ySpec: 'משקל קיבול חום',
    classicalLine: 'קלאסי: 1',
    thermalWindow: lri('ħω ≤ k_B T'),
    cutoffTag: lri('ω_D'),
    legDebyeSpec: `דבאי ${lri('3u² c_osc')}`,
    legEinsteinSpec: `איינשטיין (${lri('u=√3/5')})`,
    legPhotonSpec: 'פוטוני חלל (ללא קיטוע)',
    describeModels: (td: number, te: number, logS: boolean, subE: boolean, dRms: number, eRms: number) =>
      `מצב מודלים לקיבול חום של מוצקים: טמפרטורת דבאי ${lri(`${td} K`)}, טמפרטורת איינשטיין ${lri(`${te} K`)}, צירים ${logS ? 'לוגריתמיים' : 'ליניאריים'}, תרומת אלקטרונים ${subE ? 'מחוסרת' : 'כלולה'}. שגיאה יחסית לכסף בין ${lri('4')} ל-${lri('100 K')}: דבאי ${lri(`${dRms.toFixed(1)}%`)}, איינשטיין ${lri(`${eRms.toFixed(1)}%`)}.`,
    describeModes: (tr: number, dc: number, ec: number) =>
      `מצב קפיאת אופנים קוונטית ביחס ${lri(`T / θ_D = ${tr.toFixed(2)}`)}. דבאי מגיע ל-${lri(`${(dc * 100).toFixed(1)}%`)} ואיינשטיין ל-${lri(`${(ec * 100).toFixed(1)}%`)} מגבול דולונג–פטי.`,
  },
} satisfies Record<Lang, unknown>;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function rmsFractionalSilver(model: (t: number) => number, subtractElec: boolean): number {
  let sumSq = 0;
  for (const pt of SILVER_FIT_PTS) {
    const target = subtractElec ? silverLatticeCp(pt.t, pt.cpJKgK) : silverMolarCp(pt.cpJKgK);
    const frac = model(pt.t) / target - 1;
    sumSq += frac * frac;
  }
  return Math.sqrt(sumSq / SILVER_FIT_PTS.length) * 100;
}

function meanEnergyRatio(u: number, tRatio: number): number {
  if (u <= 1e-6) return 1;
  const x = u / tRatio;
  if (x > 700) return 0;
  return x * modeOccupation(K_B * u, tRatio);
}

function oscHeatCapacityRatio(u: number, tRatio: number): number {
  if (u <= 1e-6) return 1;
  const x = u / tRatio;
  if (x > 700) return 0;
  return harmonicHeatCapacity(K_B * u, tRatio) / K_B;
}

function fillCurveRange(
  ctx: CanvasRenderingContext2D,
  plot: Plot,
  x0: number,
  x1: number,
  f: (x: number) => number,
  color: string,
  samples = 140,
) {
  const { box } = plot;
  ctx.save();
  ctx.beginPath();
  ctx.rect(box.x, box.y, box.w, box.h);
  ctx.clip();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(plot.px(x0), plot.py(0));
  for (let i = 0; i <= samples; i++) {
    const xv = x0 + ((x1 - x0) * i) / samples;
    const yv = f(xv);
    ctx.lineTo(plot.px(xv), Number.isFinite(yv) ? plot.py(yv) : plot.py(0));
  }
  ctx.lineTo(plot.px(x1), plot.py(0));
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

export default function SolidsHeatCapacity(props: SolidsHeatCapacityProps) {
  const figId = props.id ?? props.fig ?? 'fig-16-1b';
  const L = TEXT[props.lang];
  const dir = props.lang === 'he' ? 'rtl' : 'ltr';
  const narrow = useNarrow();

  const [mode, setMode] = useState<SolidsMode>(props.mode ?? 'models');
  const [thetaD, setThetaD] = useState<number>(() => clamp(props.thetaD ?? 218, THETA_D_MIN, THETA_D_MAX));
  const [thetaE, setThetaE] = useState<number>(() => clamp(props.thetaE ?? 160, THETA_E_MIN, THETA_E_MAX));
  const [logScale, setLogScale] = useState<boolean>(!!props.logScale);
  const [subtractElec, setSubtractElec] = useState<boolean>(props.subtractElec ?? true);
  const [tRatio, setTRatio] = useState<number>(() => clamp(props.tRatio ?? 0.35, T_RATIO_MIN, T_RATIO_MAX));
  const [live, setLive] = useState('');

  const stateRef = useRef({ mode, thetaD, thetaE, logScale, subtractElec, tRatio });
  stateRef.current = { mode, thetaD, thetaE, logScale, subtractElec, tRatio };

  const describeCurrent = (
    m: SolidsMode,
    td: number,
    te: number,
    logS: boolean,
    subE: boolean,
    tr: number,
  ): string => {
    if (m === 'modes') {
      const dc = debyeHeatCapacity(tr, 1) / DULONG_PETIT;
      const ec = einsteinHeatCapacity(tr, 0.75) / DULONG_PETIT;
      return L.describeModes(tr, dc, ec);
    }
    const dRms = rmsFractionalSilver((t) => debyeHeatCapacity(t, td), subE);
    const eRms = rmsFractionalSilver((t) => einsteinHeatCapacity(t, te), subE);
    return L.describeModels(td, te, logS, subE, dRms, eRms);
  };

  useEffect(
    () =>
      subscribeSteps(figId, (st) => {
        const cur = stateRef.current;
        const nextMode: SolidsMode = st.mode === 'models' || st.mode === 'modes' ? st.mode : cur.mode;
        const nextThetaD =
          typeof st.thetaD === 'number' && Number.isFinite(st.thetaD)
            ? clamp(Math.round(st.thetaD), THETA_D_MIN, THETA_D_MAX)
            : cur.thetaD;
        const nextThetaE =
          typeof st.thetaE === 'number' && Number.isFinite(st.thetaE)
            ? clamp(Math.round(st.thetaE), THETA_E_MIN, THETA_E_MAX)
            : cur.thetaE;
        const nextLog = typeof st.logScale === 'boolean' ? st.logScale : cur.logScale;
        const nextSub = typeof st.subtractElec === 'boolean' ? st.subtractElec : cur.subtractElec;
        const nextTRatio =
          typeof st.tRatio === 'number' && Number.isFinite(st.tRatio)
            ? clamp(Math.round(st.tRatio * 100) / 100, T_RATIO_MIN, T_RATIO_MAX)
            : cur.tRatio;

        stateRef.current = {
          mode: nextMode,
          thetaD: nextThetaD,
          thetaE: nextThetaE,
          logScale: nextLog,
          subtractElec: nextSub,
          tRatio: nextTRatio,
        };
        setMode(nextMode);
        setThetaD(nextThetaD);
        setThetaE(nextThetaE);
        setLogScale(nextLog);
        setSubtractElec(nextSub);
        setTRatio(nextTRatio);
        setLive(describeCurrent(nextMode, nextThetaD, nextThetaE, nextLog, nextSub, nextTRatio));
      }),
    [figId],
  );

  const draw = ({ ctx, view, palette: p }: FrameInfo) => {
    const leftOuter = narrow
      ? { x: 0, y: 0, w: view.w, h: view.h / 2 }
      : { x: 0, y: 0, w: view.w / 2, h: view.h };
    const rightOuter = narrow
      ? { x: 0, y: view.h / 2, w: view.w, h: view.h / 2 }
      : { x: view.w / 2, y: 0, w: view.w / 2, h: view.h };

    const margin = narrow
      ? { l: 58, r: 16, t: 36, b: 44 }
      : { l: 60, r: 18, t: 42, b: 46 };
    const boxL = insetBox(leftOuter, margin);
    const boxR = insetBox(rightOuter, margin);

    const drawPanelTitle = (box: { x: number; y: number; w: number }, title: string) => {
      ctx.save();
      ctx.font = `600 12.5px ${p.fontUi}`;
      ctx.fillStyle = p.ink;
      ctx.direction = dir;
      ctx.textAlign = dir === 'rtl' ? 'right' : 'left';
      ctx.textBaseline = 'bottom';
      ctx.fillText(title, dir === 'rtl' ? box.x + box.w - (narrow ? 0 : 10) : box.x + 2, box.y - 10);
      ctx.restore();
    };

    if (mode === 'models') {
      // ---- Left panel: C_V vs T (1..300 K), linear or log-log
      const plotL = logScale
        ? makePlot(
            boxL,
            { min: 1, max: 350, scale: 'log', label: L.xTemp, ticks: [1, 10, 100] },
            { min: 1e-4, max: 40, scale: 'log', label: L.yCv, ticks: [1e-4, 1e-3, 1e-2, 1e-1, 1, 10] },
          )
        : makePlot(
            boxL,
            { min: 0, max: 310, label: L.xTemp, ticks: [0, 50, 100, 150, 200, 250, 300] },
            { min: 0, max: 28, label: L.yCv, ticks: [0, 5, 10, 15, 20, 25] },
          );
      drawAxes(ctx, plotL, p, { dir });

      // Dulong-Petit 3R horizontal dashed line
      drawCurve(ctx, plotL, () => DULONG_PETIT, { color: p.ink2, width: 1.4, dash: [6, 4], samples: 2 });
      ctx.save();
      ctx.font = `600 11px ${p.fontUi}`;
      ctx.fillStyle = p.ink2;
      ctx.direction = dir;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      ctx.fillText(L.legDp, boxL.x + 6, plotL.py(DULONG_PETIT) - 3);
      ctx.restore();

      // Subtle T^3 slope guide triangle on log-log
      if (logScale) {
        const t1 = 2.2;
        const t2 = 5.5;
        const c1 = 0.00045;
        const c2 = c1 * (t2 / t1) ** 3;
        const x1 = plotL.px(t1);
        const y1 = plotL.py(c1);
        const x2 = plotL.px(t2);
        const y2 = plotL.py(c2);
        ctx.save();
        ctx.strokeStyle = withAlpha(p.ink2, 0.7);
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y1);
        ctx.lineTo(x2, y2);
        ctx.closePath();
        ctx.stroke();
        ctx.fillStyle = p.ink2;
        ctx.font = `600 11px ${p.fontUi}`;
        ctx.direction = 'ltr';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText('∝ T³', x2 + 5, (y1 + y2) / 2);
        ctx.restore();
      }

      // Debye & Einstein curves
      drawCurve(
        ctx,
        plotL,
        (t) => (t <= 0.1 ? 0 : debyeHeatCapacity(t, thetaD)),
        { color: p.cold, width: 2.4, samples: 220 },
      );
      drawCurve(
        ctx,
        plotL,
        (t) => (t <= 0.1 ? 0 : einsteinHeatCapacity(t, thetaE)),
        { color: p.hot, width: 2.1, samples: 220 },
      );

      // NIST silver data dots
      ctx.save();
      ctx.beginPath();
      ctx.rect(boxL.x, boxL.y, boxL.w, boxL.h);
      ctx.clip();
      for (const pt of SILVER_CP_DATA) {
        const cv = subtractElec ? silverLatticeCp(pt.t, pt.cpJKgK) : silverMolarCp(pt.cpJKgK);
        if (logScale && cv <= 0) continue;
        const sx = plotL.px(pt.t);
        const sy = plotL.py(cv);
        ctx.fillStyle = withAlpha(p.ink, 0.78);
        ctx.beginPath();
        ctx.arc(sx, sy, 2.3, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // Compact inline legend (bottom-right of left plot)
      ctx.save();
      ctx.font = `600 11px ${p.fontUi}`;
      ctx.direction = dir;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      const lx = boxL.x + boxL.w - 8;
      const lyBase = boxL.y + boxL.h - 42;
      ctx.fillStyle = p.cold;
      ctx.fillText(`— ${L.legDebye}`, lx, lyBase);
      ctx.fillStyle = p.hot;
      ctx.fillText(`— ${L.legEinstein}`, lx, lyBase + 15);
      ctx.fillStyle = p.ink;
      ctx.fillText(`● ${L.legNist}`, lx, lyBase + 30);
      ctx.restore();
      drawPanelTitle(boxL, L.panelCv);

      // ---- Right panel: C/T [mJ/(mol·K²)] vs T² [K²] on 0..66 (T = 1..8 K)
      const nearSilver = Math.abs(thetaD - 226) <= 45;
      const elecMJ = !subtractElec && nearSilver ? SILVER_GAMMA * 1000 : 0;
      const debyeAt8 = (debyeHeatCapacity(8, thetaD) / 8) * 1000 + elecMJ;
      const yMaxCT = Math.max(14, Math.ceil((debyeAt8 * 1.15) / 2) * 2);

      const plotR = makePlot(
        boxR,
        { min: 0, max: 66, label: L.xT2, ticks: [0, 16, 32, 48, 64] },
        { min: 0, max: yMaxCT, label: L.yCT },
      );
      drawAxes(ctx, plotR, p, { dir });

      // Pure lattice Debye T^3 asymptote (dashed) when silver electronic term is shown
      if (elecMJ > 0) {
        drawCurve(
          ctx,
          plotR,
          (t2) => (t2 <= 1e-4 ? 0 : (debyeLowT(Math.sqrt(t2), thetaD) / Math.sqrt(t2)) * 1000),
          { color: withAlpha(p.cold, 0.55), width: 1.5, dash: [5, 4], samples: 100 },
        );
        ctx.save();
        ctx.font = `600 11px ${p.fontUi}`;
        ctx.fillStyle = withAlpha(p.cold, 0.85);
        ctx.direction = dir;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillText(`-- ${L.legLatOnly}`, boxR.x + 8, boxR.y + 6);
        ctx.restore();
      }

      // Debye curve on C/T vs T^2
      drawCurve(
        ctx,
        plotR,
        (t2) => {
          if (t2 <= 1e-4) return elecMJ;
          const t = Math.sqrt(t2);
          return (debyeHeatCapacity(t, thetaD) / t) * 1000 + elecMJ;
        },
        { color: p.cold, width: 2.4, samples: 160 },
      );

      // Einstein curve on C/T vs T^2 (collapses flat to 0 / elecMJ)
      drawCurve(
        ctx,
        plotR,
        (t2) => {
          if (t2 <= 1e-4) return elecMJ;
          const t = Math.sqrt(t2);
          return (einsteinHeatCapacity(t, thetaE) / t) * 1000 + elecMJ;
        },
        { color: p.hot, width: 2.1, samples: 160 },
      );

      // Electronic intercept marker when total silver C is shown
      if (elecMJ > 0 && elecMJ < yMaxCT) {
        const syG = plotR.py(SILVER_GAMMA * 1000);
        ctx.save();
        ctx.fillStyle = p.work;
        ctx.beginPath();
        ctx.arc(plotR.px(0), syG, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.font = `600 11px ${p.fontUi}`;
        ctx.direction = 'ltr';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'bottom';
        ctx.fillText(L.gammaTag, plotR.px(0) + 6, syG - 3);
        ctx.restore();
      }

      // NIST silver points T = 1..8 K
      ctx.save();
      ctx.beginPath();
      ctx.rect(boxR.x, boxR.y, boxR.w, boxR.h);
      ctx.clip();
      for (const pt of SILVER_LOW_PTS) {
        const cv = subtractElec ? silverLatticeCp(pt.t, pt.cpJKgK) : silverMolarCp(pt.cpJKgK);
        const ctMJ = (cv / pt.t) * 1000;
        const sx = plotR.px(pt.t * pt.t);
        const sy = plotR.py(ctMJ);
        ctx.fillStyle = p.ink;
        ctx.beginPath();
        ctx.arc(sx, sy, 3.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = p.paper;
        ctx.lineWidth = 0.9;
        ctx.stroke();
      }
      ctx.restore();
      drawPanelTitle(boxR, L.panelLowT);
    } else {
      // ---- Mode 'modes': One quantum rule, two rescues
      // Left panel: <E> / (k_B T) = x / (e^x - 1) vs u = omega / omega_D
      const plotL = makePlot(
        boxL,
        { min: 0, max: 2, label: L.xFreqU, ticks: [0, 0.5, 1, 1.5, 2] },
        { min: 0, max: 1.2, label: L.yEnergy, ticks: [0, 0.25, 0.5, 0.75, 1] },
      );
      drawAxes(ctx, plotL, p, { dir });

      // Shaded affordable thermal window: u <= tRatio (hbar omega <= k_B T)
      const uWin = Math.min(2, tRatio);
      ctx.save();
      ctx.fillStyle = withAlpha(p.work, 0.14);
      ctx.fillRect(plotL.px(0), boxL.y, plotL.px(uWin) - plotL.px(0), boxL.h);
      if (tRatio <= 2) {
        ctx.strokeStyle = withAlpha(p.work, 0.85);
        ctx.lineWidth = 1.4;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(plotL.px(tRatio), boxL.y);
        ctx.lineTo(plotL.px(tRatio), boxL.y + boxL.h);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = p.work;
        ctx.font = `600 11px ${p.fontUi}`;
        ctx.direction = 'ltr';
        ctx.textAlign = tRatio > 1.4 ? 'right' : 'left';
        ctx.textBaseline = 'top';
        ctx.fillText(L.thermalWindow, plotL.px(tRatio) + (tRatio > 1.4 ? -4 : 4), boxL.y + 6);
      }
      // Debye cutoff u = 1
      ctx.strokeStyle = withAlpha(p.ink2, 0.7);
      ctx.lineWidth = 1.3;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(plotL.px(1), boxL.y);
      ctx.lineTo(plotL.px(1), boxL.y + boxL.h);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = p.ink2;
      ctx.font = `600 11px ${p.fontUi}`;
      ctx.direction = 'ltr';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      ctx.fillText(L.cutoffTag, plotL.px(1) + 4, boxL.y + boxL.h - 4);
      ctx.restore();

      // Classical equipartition = 1
      drawCurve(ctx, plotL, () => 1, { color: p.hand, width: 1.6, dash: [6, 4], samples: 2 });
      ctx.save();
      ctx.fillStyle = p.hand;
      ctx.font = `600 11px ${p.fontUi}`;
      ctx.direction = dir;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'bottom';
      ctx.fillText(L.classicalLine, boxL.x + boxL.w - 6, plotL.py(1) - 3);
      ctx.restore();

      // Quantum mean energy curve
      const fEnergy = (u: number) => meanEnergyRatio(u, tRatio);
      fillCurveRange(ctx, plotL, 0, 2, fEnergy, withAlpha(p.cold, 0.16), 160);
      drawCurve(ctx, plotL, fEnergy, { color: p.cold, width: 2.5, samples: 200 });
      drawPanelTitle(boxL, L.panelEnergy);

      // ---- Right panel: Spectral contribution vs u = omega / omega_D
      const plotR = makePlot(
        boxR,
        { min: 0, max: 2, label: L.xFreqU, ticks: [0, 0.5, 1, 1.5, 2] },
        { min: 0, max: 3.3, label: L.ySpec, ticks: [0, 1, 2, 3] },
      );
      drawAxes(ctx, plotR, p, { dir });

      // Debye cutoff vertical dashed line at u = 1
      ctx.save();
      ctx.strokeStyle = withAlpha(p.ink2, 0.7);
      ctx.lineWidth = 1.3;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(plotR.px(1), boxR.y);
      ctx.lineTo(plotR.px(1), boxR.y + boxR.h);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = p.ink2;
      ctx.font = `600 11px ${p.fontUi}`;
      ctx.direction = 'ltr';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      ctx.fillText(L.cutoffTag, plotR.px(1) + 4, boxR.y + boxR.h - 4);
      ctx.restore();

      // 1. Debye spectral heat-capacity density: 3 u^2 c_osc(u / tRatio) / k_B on [0, 1]
      const fDebyeSpec = (u: number) => (u > 1 ? Number.NaN : 3 * u * u * oscHeatCapacityRatio(u, tRatio));
      fillCurveRange(ctx, plotR, 0, 1, (u) => 3 * u * u * oscHeatCapacityRatio(u, tRatio), withAlpha(p.cold, 0.18), 120);
      drawCurve(ctx, plotR, fDebyeSpec, { color: p.cold, width: 2.4, samples: 160 });
      // Drop line at u = 1
      const yAtCutoff = 3 * oscHeatCapacityRatio(1, tRatio);
      ctx.save();
      ctx.strokeStyle = p.cold;
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.moveTo(plotR.px(1), plotR.py(yAtCutoff));
      ctx.lineTo(plotR.px(1), plotR.py(0));
      ctx.stroke();
      ctx.restore();

      // 2. Cavity photon heat-capacity spectral weight x^4 e^x / (e^x - 1)^2 normalized to peak = 2.1 (no cutoff!)
      const fPhoton = (u: number) => {
        if (u <= 1e-6) return 0;
        const x = u / tRatio;
        if (x > 350) return 0;
        const em1 = Math.expm1(x);
        const val = (x ** 4 * Math.exp(x)) / (em1 * em1);
        return (2.1 * val) / PHOTON_C_PEAK;
      };
      drawCurve(ctx, plotR, fPhoton, { color: p.energy, width: 2.0, dash: [6, 4], samples: 220 });

      // 3. Einstein delta-spike indicator at u = sqrt(3/5) ≈ 0.775
      const einHeight = 3 * oscHeatCapacityRatio(EINSTEIN_U, tRatio);
      const sxE = plotR.px(EINSTEIN_U);
      const syE0 = plotR.py(0);
      const syE1 = plotR.py(einHeight);
      ctx.save();
      ctx.strokeStyle = p.hot;
      ctx.lineWidth = 3.0;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(sxE, syE0);
      ctx.lineTo(sxE, syE1);
      ctx.stroke();
      ctx.fillStyle = p.hot;
      ctx.beginPath();
      ctx.arc(sxE, syE1, 4.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Legend inside right plot top-right
      ctx.save();
      ctx.font = `600 11px ${p.fontUi}`;
      ctx.direction = dir;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      const lx = boxR.x + boxR.w - 6;
      ctx.fillStyle = p.cold;
      ctx.fillText(`— ${L.legDebyeSpec}`, lx, boxR.y + 12);
      ctx.fillStyle = p.hot;
      ctx.fillText(`● ${L.legEinsteinSpec}`, lx, boxR.y + 27);
      ctx.fillStyle = p.energy;
      ctx.fillText(`-- ${L.legPhotonSpec}`, lx, boxR.y + 42);
      ctx.restore();

      drawPanelTitle(boxR, L.panelSpectral);
    }
  };

  const { canvasRef, invalidate } = useFigureCanvas(draw, {
    worldWidth: 1,
    worldHeight: 1,
    animate: false,
  });
  useEffect(invalidate, [mode, thetaD, thetaE, logScale, subtractElec, tRatio, narrow]);

  const debyeRms = rmsFractionalSilver((t) => debyeHeatCapacity(t, thetaD), subtractElec);
  const einsteinRms = rmsFractionalSilver((t) => einsteinHeatCapacity(t, thetaE), subtractElec);
  const cAt4K = debyeHeatCapacity(4, thetaD);
  const cAt300K = debyeHeatCapacity(300, thetaD);

  const modeX = 1 / tRatio;
  const debyeFrac = debyeHeatCapacity(tRatio, 1) / DULONG_PETIT;
  const einsteinFrac = einsteinHeatCapacity(tRatio, EINSTEIN_U) / DULONG_PETIT;

  const updateMode = (next: SolidsMode) => {
    setMode(next);
    setLive(describeCurrent(next, thetaD, thetaE, logScale, subtractElec, tRatio));
  };

  const updateThetaD = (next: number) => {
    const c = clamp(Math.round(next), THETA_D_MIN, THETA_D_MAX);
    setThetaD(c);
    setLive(describeCurrent(mode, c, thetaE, logScale, subtractElec, tRatio));
  };

  const updateThetaE = (next: number) => {
    const c = clamp(Math.round(next), THETA_E_MIN, THETA_E_MAX);
    setThetaE(c);
    setLive(describeCurrent(mode, thetaD, c, logScale, subtractElec, tRatio));
  };

  const updateTRatio = (next: number) => {
    const c = clamp(Math.round(next * 100) / 100, T_RATIO_MIN, T_RATIO_MAX);
    setTRatio(c);
    setLive(describeCurrent(mode, thetaD, thetaE, logScale, subtractElec, c));
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      if (mode === 'models') updateThetaD(thetaD + 20);
      else updateTRatio(tRatio + 0.05);
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      if (mode === 'models') updateThetaD(thetaD - 20);
      else updateTRatio(tRatio - 0.05);
    } else if (e.key === 'l' || e.key === 'L') {
      const next = !logScale;
      setLogScale(next);
      setLive(describeCurrent(mode, thetaD, thetaE, next, subtractElec, tRatio));
    } else if (e.key === 'e' || e.key === 'E') {
      const next = !subtractElec;
      setSubtractElec(next);
      setLive(describeCurrent(mode, thetaD, thetaE, logScale, next, tRatio));
    } else if (e.key === 'm' || e.key === 'M') {
      updateMode(mode === 'models' ? 'modes' : 'models');
    } else {
      return;
    }
    e.preventDefault();
  };

  const onReset = () => {
    const m = props.mode ?? 'models';
    const td = clamp(props.thetaD ?? 218, THETA_D_MIN, THETA_D_MAX);
    const te = clamp(props.thetaE ?? 160, THETA_E_MIN, THETA_E_MAX);
    const ls = !!props.logScale;
    const se = props.subtractElec ?? true;
    const tr = clamp(props.tRatio ?? 0.35, T_RATIO_MIN, T_RATIO_MAX);
    setMode(m);
    setThetaD(td);
    setThetaE(te);
    setLogScale(ls);
    setSubtractElec(se);
    setTRatio(tr);
    setLive(describeCurrent(m, td, te, ls, se, tr));
  };

  return (
    <SimShell
      fig={figId}
      lang={props.lang}
      label={`${L.label} ${describeCurrent(mode, thetaD, thetaE, logScale, subtractElec, tRatio)} ${L.keys}`}
      canvasRef={canvasRef}
      aspect={narrow ? 0.76 : 2.1}
      live={live}
      onReset={onReset}
      onKeyDown={onKeyDown}
      readout={
        mode === 'models' ? (
          <span class="gas-readout">
            <span>
              {L.readoutDebyeRms}:{' '}
              <b class="q" dir="ltr" data-readout="debye-rms">
                {`${debyeRms < 10 ? debyeRms.toFixed(2) : debyeRms.toFixed(1)}%`}
              </b>
            </span>
            <span>
              {L.readoutEinsteinRms}:{' '}
              <b class="q" dir="ltr" data-readout="einstein-rms">
                {`${einsteinRms < 10 ? einsteinRms.toFixed(2) : einsteinRms.toFixed(1)}%`}
              </b>
            </span>
            <span>
              {L.readoutC4}:{' '}
              <b class="q" dir="ltr" data-readout="c-at-4k">
                {`${sci(cAt4K, 3)} J/(mol·K)`}
              </b>
            </span>
            <span>
              {L.readoutC300}:{' '}
              <b class="q" dir="ltr" data-readout="c-at-300k">
                {`${cAt300K.toFixed(2)} J/(mol·K)`}
              </b>
            </span>
          </span>
        ) : (
          <span class="gas-readout">
            <span>
              {L.readoutModeX}:{' '}
              <b class="q" dir="ltr" data-readout="mode-x">
                {modeX.toFixed(2)}
              </b>
            </span>
            <span>
              {L.readoutDebyeC}:{' '}
              <b class="q" dir="ltr" data-readout="debye-c">
                {debyeFrac.toFixed(3)}
              </b>
            </span>
            <span>
              {L.readoutEinsteinC}:{' '}
              <b class="q" dir="ltr" data-readout="einstein-c">
                {einsteinFrac.toFixed(3)}
              </b>
            </span>
            <span>
              {L.readoutDpFrac}:{' '}
              <b class="q" dir="ltr" data-readout="dp-frac">
                {`${(debyeFrac * 100).toFixed(1)}%`}
              </b>
            </span>
          </span>
        )
      }
      controls={
        <>
          <div class="group" role="group" aria-label={L.modesLabel}>
            <button
              type="button"
              class={`toggle ${mode === 'models' ? 'on' : ''}`}
              aria-pressed={mode === 'models'}
              data-mode="models"
              onClick={() => updateMode('models')}
            >
              {L.modeModels}
            </button>
            <button
              type="button"
              class={`toggle ${mode === 'modes' ? 'on' : ''}`}
              aria-pressed={mode === 'modes'}
              data-mode="modes"
              onClick={() => updateMode('modes')}
            >
              {L.modeModes}
            </button>
          </div>

          {mode === 'models' ? (
            <>
              <label class="slider">
                <span class="slider-label">{L.thetaDLabel}</span>
                <input
                  type="range"
                  dir="ltr"
                  data-control="theta-d"
                  min={THETA_D_MIN}
                  max={THETA_D_MAX}
                  step={2}
                  value={thetaD}
                  aria-valuetext={`${thetaD} K`}
                  onInput={(e) => updateThetaD(Number((e.target as HTMLInputElement).value))}
                />
                <output class="q" dir="ltr">
                  {`${thetaD} K`}
                </output>
              </label>

              <label class="slider">
                <span class="slider-label">{L.thetaELabel}</span>
                <input
                  type="range"
                  dir="ltr"
                  data-control="theta-e"
                  min={THETA_E_MIN}
                  max={THETA_E_MAX}
                  step={2}
                  value={thetaE}
                  aria-valuetext={`${thetaE} K`}
                  onInput={(e) => updateThetaE(Number((e.target as HTMLInputElement).value))}
                />
                <output class="q" dir="ltr">
                  {`${thetaE} K`}
                </output>
              </label>

              <div class="group" role="group" aria-label={L.presetsLabel}>
                {PRESETS.map((pr) => {
                  const active = thetaD === pr.thetaD && thetaE === pr.thetaE;
                  return (
                    <button
                      key={pr.id}
                      type="button"
                      class={`toggle ${active ? 'on' : ''}`}
                      aria-pressed={active}
                      data-preset={pr.id}
                      onClick={() => {
                        setThetaD(pr.thetaD);
                        setThetaE(pr.thetaE);
                        setLive(describeCurrent(mode, pr.thetaD, pr.thetaE, logScale, subtractElec, tRatio));
                      }}
                    >
                      {L.preset[pr.id]}
                    </button>
                  );
                })}
              </div>

              <div class="group">
                <button
                  type="button"
                  class={`toggle ${logScale ? 'on' : ''}`}
                  aria-pressed={logScale}
                  data-control="log-scale"
                  onClick={() => {
                    const next = !logScale;
                    setLogScale(next);
                    setLive(describeCurrent(mode, thetaD, thetaE, next, subtractElec, tRatio));
                  }}
                >
                  {L.logScale}
                </button>
                <button
                  type="button"
                  class={`toggle ${subtractElec ? 'on' : ''}`}
                  aria-pressed={subtractElec}
                  data-control="subtract-elec"
                  onClick={() => {
                    const next = !subtractElec;
                    setSubtractElec(next);
                    setLive(describeCurrent(mode, thetaD, thetaE, logScale, next, tRatio));
                  }}
                >
                  {L.subtractElec}
                </button>
              </div>
            </>
          ) : (
            <label class="slider">
              <span class="slider-label">{L.tRatioLabel}</span>
              <input
                type="range"
                dir="ltr"
                data-control="t-ratio"
                min={T_RATIO_MIN}
                max={T_RATIO_MAX}
                step={0.01}
                value={tRatio}
                aria-valuetext={tRatio.toFixed(2)}
                onInput={(e) => updateTRatio(Number((e.target as HTMLInputElement).value))}
              />
              <output class="q" dir="ltr">
                {tRatio.toFixed(2)}
              </output>
            </label>
          )}
        </>
      }
    />
  );
}
