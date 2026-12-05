/**
 * Blackbody dual-peak spectrum & COBE/FIRAS CMB monopole fit (lesson 16.1, figure 16.1a).
 *
 * Two modes:
 * - 'spectrum': Side-by-side Planck spectral energy densities u_ν(ν) and u_λ(λ), showing why
 *   ν_max and λ_max never coincide (ν_max · λ_max / c = 0.568), with visible rainbow band,
 *   optional classical Rayleigh–Jeans UV catastrophe curve, and peak-normalized vs true Sun-scaled view.
 * - 'cmb': The 43 COBE/FIRAS cosmic microwave background monopole points against a live Planck curve
 *   and ±1σ residuals in kJy/sr.
 *
 * All physics is imported strictly from ../physics/radiation.
 */

import { useEffect, useRef, useState } from 'preact/hooks';
import type { Lang } from '~/i18n';
import { subscribeSteps } from '~/ui/steps';
import {
  C_LIGHT,
  CMB_FIRAS_DATA,
  DUAL_PEAK_RATIO,
  MJY_SR_TO_SI,
  bandFraction,
  photonNumberDensity,
  planckRadianceNu,
  planckULambda,
  planckUNu,
  radiatedFlux,
  rayleighJeansULambda,
  rayleighJeansUNu,
  wavenumberCmToHz,
  wienPeakLambda,
  wienPeakNu,
} from '../physics/radiation';
import { useFigureCanvas, type FrameInfo } from './core/canvas';
import { sci } from './core/format';
import { withAlpha } from './core/ink';
import { drawAxes, drawCurve, insetBox, makePlot, type Plot } from './core/plot';
import SimShell from './core/SimShell';
import { useNarrow } from './core/useNarrow';

export type BlackbodyMode = 'spectrum' | 'cmb';

export interface BlackbodyDualPeakProps {
  id?: string;
  fig?: string;
  lang: Lang;
  mode?: BlackbodyMode;
  temp?: number;
  showClassical?: boolean;
  normalize?: boolean;
  cmbTemp?: number;
}

const lri = (s: string) => '\u2066' + s + '\u2069';

const TEMP_MIN = 300;
const TEMP_MAX = 10000;
const CMB_MIN = 2.6;
const CMB_MAX = 2.85;
const CMB_BEST_TEMP = 2.725;
const SUN_TEMP = 5772;

function unnormBand(temp: number) {
  if (temp < 1200) return { refT: 600, xMaxNu: 160, useUm: true, xMaxLam: 24 };
  if (temp < 3600) return { refT: 3000, xMaxNu: 650, useUm: true, xMaxLam: 4.0 };
  return { refT: SUN_TEMP, xMaxNu: temp > 7000 ? 2000 : 1200, useUm: false, xMaxLam: 2200 };
}

const PRESETS = [
  { id: 'room', temp: 300 },
  { id: 'tungsten', temp: 2800 },
  { id: 'sun', temp: 5772 },
  { id: 'sirius', temp: 9940 },
] as const;

type PresetId = (typeof PRESETS)[number]['id'];

const TEXT = {
  en: {
    label: 'Live figure: blackbody radiation dual-peak spectrum in frequency and wavelength, and the COBE/FIRAS cosmic microwave background monopole fit.',
    keys: 'Keys: left and right arrows adjust temperature, R toggles Rayleigh–Jeans, N toggles normalization, M switches mode.',
    modesLabel: 'Display mode',
    modeSpectrum: 'Blackbody spectrum',
    modeCmb: 'COBE/FIRAS CMB',
    tempLabel: 'Temperature T',
    presetsLabel: 'Temperature presets',
    preset: {
      room: 'Room (300 K)',
      tungsten: 'Tungsten (2800 K)',
      sun: 'Sun (5772 K)',
      sirius: 'Sirius (9940 K)',
    } satisfies Record<PresetId, string>,
    showClassical: 'Show Rayleigh–Jeans',
    normalize: 'Normalize peak',
    cmbTempLabel: 'CMB temperature T',
    snapCmb: 'Snap to best fit (2.7250 K)',
    readoutPeakNu: 'Peak of u_ν',
    readoutPeakLam: 'Peak of u_λ',
    readoutRatio: 'ν_max·λ_max / c',
    readoutFlux: 'Stefan–Boltzmann flux',
    readoutVis: 'Visible (380–750 nm)',
    readoutPhotons: 'Photon density',
    readoutCmbTemp: 'T_CMB',
    readoutCmbChi2: 'Reduced χ² (dof = 42)',
    readoutCmbPeakNu: 'Peak ν_max',
    readoutCmbPeakLam: 'Peak λ_max',
    panelNu: 'Per unit frequency u_ν',
    panelLam: 'Per unit wavelength u_λ',
    xNu: 'frequency ν (THz)',
    xLam: (unit: string) => `wavelength λ (${unit})`,
    yNormNu: 'u_ν / u_ν(max)',
    yRelNu: (refT: number) => `u_ν / u_ν(${refT} K peak)`,
    yNormLam: 'u_λ / u_λ(max)',
    yRelLam: (refT: number) => `u_λ / u_λ(${refT} K peak)`,
    rjTag: 'Rayleigh–Jeans',
    panelCmbSpec: 'COBE/FIRAS monopole spectrum',
    panelCmbRes: 'Residuals (data − Planck)',
    xWave: 'wavenumber ν̃ (cm⁻¹)',
    yCmbRad: 'B_ν (MJy/sr)',
    yCmbRes: 'residual (kJy/sr)',
    firasPoints: 'COBE/FIRAS (43 pts)',
    planckCurve: 'Planck law',
    describeSpectrum: (temp: number, classical: boolean, norm: boolean, nuStr: string, lamStr: string) =>
      `Blackbody spectrum at ${temp} K. Peak in frequency at ${nuStr}, peak in wavelength at ${lamStr}. Rayleigh–Jeans curve ${classical ? 'shown' : 'hidden'}, peaks ${norm ? 'normalized' : 'scaled to Sun peak'}.`,
    describeCmb: (t: number, chi2: number) =>
      `Cosmic microwave background mode at ${t.toFixed(4)} K. Reduced chi-squared is ${chi2.toFixed(2)}.`,
  },
  he: {
    label: `איור חי: ספקטרום קרינת גוף שחור בתדירות ובאורך גל עם שני שיאים נפרדים, והתאמת חוק פלאנק לקרינת הרקע הקוסמית מנתוני ${lri('COBE/FIRAS')}.`,
    keys: `במקלדת: חיצי ימין ושמאל משנים טמפרטורה, ${lri('R')} מציג או מסתיר את חוק ריילי–ג'ינס, ${lri('N')} מחליף נרמול, ${lri('M')} מחליף מצב.`,
    modesLabel: 'מצב תצוגה',
    modeSpectrum: 'ספקטרום קרינת גוף שחור',
    modeCmb: `קרינת הרקע הקוסמית (${lri('COBE/FIRAS')})`,
    tempLabel: `טמפרטורה ${lri('T')}`,
    presetsLabel: 'טמפרטורות קבועות מראש',
    preset: {
      room: `חדר (${lri('300 K')})`,
      tungsten: `טונגסטן (${lri('2800 K')})`,
      sun: `השמש (${lri('5772 K')})`,
      sirius: `סיריוס (${lri('9940 K')})`,
    } satisfies Record<PresetId, string>,
    showClassical: `הצגת חוק ריילי–ג'ינס`,
    normalize: 'נרמול שיא',
    cmbTempLabel: `טמפרטורת קרינת הרקע ${lri('T')}`,
    snapCmb: `התאמה מיטבית (${lri('2.7250 K')})`,
    readoutPeakNu: `שיא ${lri('u_ν')}`,
    readoutPeakLam: `שיא ${lri('u_λ')}`,
    readoutRatio: `היחס ${lri('ν_max·λ_max / c')}`,
    readoutFlux: 'שטף סטפן–בולצמן',
    readoutVis: `אור נראה (${lri('380–750 nm')})`,
    readoutPhotons: 'צפיפות פוטונים',
    readoutCmbTemp: `טמפרטורה ${lri('T_CMB')}`,
    readoutCmbChi2: `${lri('χ²')} מצומצם (${lri('42')} דרגות חופש)`,
    readoutCmbPeakNu: `שיא תדירות ${lri('ν_max')}`,
    readoutCmbPeakLam: `שיא אורך גל ${lri('λ_max')}`,
    panelNu: `צפיפות לתדירות ${lri('u_ν')}`,
    panelLam: `צפיפות לאורך גל ${lri('u_λ')}`,
    xNu: `תדירות ${lri('ν (THz)')}`,
    xLam: (unit: string) => `אורך גל ${lri(`λ (${unit})`)}`,
    yNormNu: `${lri('u_ν / u_ν(max)')}`,
    yRelNu: (refT: number) => `יחס לשיא ${lri(`${refT} K`)} (${lri('u_ν')})`,
    yNormLam: `${lri('u_λ / u_λ(max)')}`,
    yRelLam: (refT: number) => `יחס לשיא ${lri(`${refT} K`)} (${lri('u_λ')})`,
    rjTag: `ריילי–ג'ינס`,
    panelCmbSpec: `קרינת הרקע הקוסמית (${lri('COBE/FIRAS')})`,
    panelCmbRes: 'שאריות (מדידה פחות חוק פלאנק)',
    xWave: `מספר גל ${lri('ν̃ (cm⁻¹)')}`,
    yCmbRad: `רדיאנס ${lri('B_ν (MJy/sr)')}`,
    yCmbRes: `שארית ${lri('(kJy/sr)')}`,
    firasPoints: `מדידות ${lri('FIRAS')}`,
    planckCurve: 'חוק פלאנק',
    describeSpectrum: (temp: number, classical: boolean, norm: boolean, nuStr: string, lamStr: string) =>
      `מצב ספקטרום קרינת גוף שחור בטמפרטורה ${lri(`${temp} K`)}. שיא התדירות ב-${lri(nuStr)} ושיא אורך הגל ב-${lri(lamStr)}. עקומת ריילי–ג'ינס ${classical ? 'מוצגת' : 'מוסתרת'}, העקומות ${norm ? 'מנורמלות לשיא' : 'בקנה מידה יחסי קבוע'}.`,
    describeCmb: (t: number, chi2: number) =>
      `מצב קרינת הרקע הקוסמית בטמפרטורה ${lri(`${t.toFixed(4)} K`)}. ערך ${lri('χ²')} מצומצם הוא ${lri(chi2.toFixed(2))}.`,
  },
} satisfies Record<Lang, unknown>;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function formatWavelength(lamM: number): string {
  if (lamM < 1e-6) return `${(lamM * 1e9).toFixed(0)} nm`;
  return `${(lamM * 1e6).toFixed(2)} μm`;
}

function formatNuTHz(nuHz: number): string {
  const thz = nuHz / 1e12;
  return `${thz >= 100 ? thz.toFixed(0) : thz.toFixed(1)} THz`;
}

function drawVisibleBand(
  ctx: CanvasRenderingContext2D,
  plot: Plot,
  xLo: number,
  xHi: number,
  redOnLeft: boolean,
) {
  const visLo = Math.max(plot.x.min, xLo);
  const visHi = Math.min(plot.x.max, xHi);
  if (!(visHi > visLo)) return;
  const pxLo = plot.px(xLo);
  const pxHi = plot.px(xHi);
  if (Math.abs(pxHi - pxLo) < 0.5) return;
  ctx.save();
  ctx.beginPath();
  ctx.rect(plot.box.x, plot.box.y, plot.box.w, plot.box.h);
  ctx.clip();
  const grad = ctx.createLinearGradient(pxLo, 0, pxHi, 0);
  const stops = redOnLeft
    ? [
        [0, 'rgba(220, 38, 38, 0.22)'],
        [0.18, 'rgba(234, 88, 12, 0.22)'],
        [0.35, 'rgba(234, 179, 8, 0.22)'],
        [0.54, 'rgba(22, 163, 74, 0.22)'],
        [0.72, 'rgba(6, 182, 212, 0.22)'],
        [0.86, 'rgba(37, 99, 235, 0.22)'],
        [1, 'rgba(124, 58, 237, 0.22)'],
      ]
    : [
        [0, 'rgba(124, 58, 237, 0.22)'],
        [0.14, 'rgba(37, 99, 235, 0.22)'],
        [0.28, 'rgba(6, 182, 212, 0.22)'],
        [0.46, 'rgba(22, 163, 74, 0.22)'],
        [0.65, 'rgba(234, 179, 8, 0.22)'],
        [0.82, 'rgba(234, 88, 12, 0.22)'],
        [1, 'rgba(220, 38, 38, 0.22)'],
      ];
  for (const [offset, col] of stops) grad.addColorStop(offset as number, col as string);
  ctx.fillStyle = grad;
  ctx.fillRect(plot.px(visLo), plot.box.y, plot.px(visHi) - plot.px(visLo), plot.box.h);
  ctx.restore();
}

function fillUnderCurve(
  ctx: CanvasRenderingContext2D,
  plot: Plot,
  f: (x: number) => number,
  color: string,
  samples = 180,
) {
  const { box, x } = plot;
  ctx.save();
  ctx.beginPath();
  ctx.rect(box.x, box.y, box.w, box.h);
  ctx.clip();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(plot.px(x.min), box.y + box.h);
  for (let i = 0; i <= samples; i++) {
    const xv = x.min + ((x.max - x.min) * i) / samples;
    const yv = f(xv);
    const sy = Number.isFinite(yv) ? plot.py(yv) : box.y + box.h;
    ctx.lineTo(plot.px(xv), sy);
  }
  ctx.lineTo(plot.px(x.max), box.y + box.h);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawVerticalMarker(
  ctx: CanvasRenderingContext2D,
  plot: Plot,
  xv: number,
  color: string,
  label: string,
  opts: { dash?: number[]; labelYOffset?: number; align?: CanvasTextAlign; dotY?: number; fontUi: string },
) {
  if (xv < plot.x.min || xv > plot.x.max) return;
  const sx = plot.px(xv);
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.6;
  ctx.setLineDash(opts.dash ?? []);
  ctx.beginPath();
  ctx.moveTo(sx, plot.box.y);
  ctx.lineTo(sx, plot.box.y + plot.box.h);
  ctx.stroke();
  ctx.setLineDash([]);
  if (opts.dotY !== undefined && Number.isFinite(opts.dotY)) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(sx, plot.py(opts.dotY), 4, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = color;
  ctx.font = `600 11px ${opts.fontUi}`;
  ctx.direction = 'ltr';
  ctx.textAlign = opts.align ?? 'left';
  ctx.textBaseline = 'top';
  const dx = opts.align === 'right' ? -4 : 4;
  ctx.fillText(label, sx + dx, plot.box.y + (opts.labelYOffset ?? 4));
  ctx.restore();
}

function computeCmbStats(cmbTemp: number) {
  let chi2 = 0;
  const residuals: { k: number; res: number; sigma: number; intensity: number }[] = [];
  for (const pt of CMB_FIRAS_DATA) {
    const nu = wavenumberCmToHz(pt.wavenumberCm);
    const deltaMJySr = (planckRadianceNu(nu, CMB_BEST_TEMP) - planckRadianceNu(nu, cmbTemp)) / MJY_SR_TO_SI;
    const resKJySr = pt.residualKJySr + deltaMJySr * 1000;
    chi2 += (resKJySr / pt.sigmaKJySr) ** 2;
    residuals.push({ k: pt.wavenumberCm, res: resKJySr, sigma: pt.sigmaKJySr, intensity: pt.intensityMJySr });
  }
  const dof = CMB_FIRAS_DATA.length - 1;
  return { residuals, chi2, redChi2: chi2 / dof };
}

export default function BlackbodyDualPeak(props: BlackbodyDualPeakProps) {
  const figId = props.id ?? props.fig ?? 'fig-16-1a';
  const L = TEXT[props.lang];
  const dir = props.lang === 'he' ? 'rtl' : 'ltr';
  const narrow = useNarrow();

  const [mode, setMode] = useState<BlackbodyMode>(props.mode ?? 'spectrum');
  const [temp, setTemp] = useState<number>(() => clamp(props.temp ?? SUN_TEMP, TEMP_MIN, TEMP_MAX));
  const [showClassical, setShowClassical] = useState<boolean>(!!props.showClassical);
  const [normalize, setNormalize] = useState<boolean>(props.normalize ?? true);
  const [cmbTemp, setCmbTemp] = useState<number>(() => clamp(props.cmbTemp ?? CMB_BEST_TEMP, CMB_MIN, CMB_MAX));
  const [live, setLive] = useState('');

  const stateRef = useRef({ mode, temp, showClassical, normalize, cmbTemp });
  stateRef.current = { mode, temp, showClassical, normalize, cmbTemp };

  const describeCurrent = (
    m: BlackbodyMode,
    t: number,
    cl: boolean,
    norm: boolean,
    ct: number,
  ): string => {
    if (m === 'cmb') {
      return L.describeCmb(ct, computeCmbStats(ct).redChi2);
    }
    const nuPk = wienPeakNu(t);
    const lamPk = wienPeakLambda(t);
    return L.describeSpectrum(
      t,
      cl,
      norm,
      `${formatNuTHz(nuPk)} (${formatWavelength(C_LIGHT / nuPk)})`,
      formatWavelength(lamPk),
    );
  };

  useEffect(
    () =>
      subscribeSteps(figId, (st) => {
        const cur = stateRef.current;
        const nextMode: BlackbodyMode =
          st.mode === 'spectrum' || st.mode === 'cmb' ? st.mode : cur.mode;
        const nextTemp =
          typeof st.temp === 'number' && Number.isFinite(st.temp)
            ? clamp(Math.round(st.temp), TEMP_MIN, TEMP_MAX)
            : cur.temp;
        const nextClassical =
          typeof st.showClassical === 'boolean' ? st.showClassical : cur.showClassical;
        const nextNormalize =
          typeof st.normalize === 'boolean' ? st.normalize : cur.normalize;
        const nextCmbTemp =
          typeof st.cmbTemp === 'number' && Number.isFinite(st.cmbTemp)
            ? clamp(st.cmbTemp, CMB_MIN, CMB_MAX)
            : cur.cmbTemp;

        stateRef.current = {
          mode: nextMode,
          temp: nextTemp,
          showClassical: nextClassical,
          normalize: nextNormalize,
          cmbTemp: nextCmbTemp,
        };
        setMode(nextMode);
        setTemp(nextTemp);
        setShowClassical(nextClassical);
        setNormalize(nextNormalize);
        setCmbTemp(nextCmbTemp);
        setLive(describeCurrent(nextMode, nextTemp, nextClassical, nextNormalize, nextCmbTemp));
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

    if (mode === 'spectrum') {
      const nuPk = wienPeakNu(temp);
      const lamPk = wienPeakLambda(temp);
      const nuPkTHz = nuPk / 1e12;
      const cOverLamTHz = C_LIGHT / lamPk / 1e12;
      const band = unnormBand(temp);
      const refPeakNu = planckUNu(wienPeakNu(band.refT), band.refT);
      const refPeakLam = planckULambda(wienPeakLambda(band.refT), band.refT);

      const xMaxNu = normalize ? Math.max(10, nuPkTHz * 3.4) : band.xMaxNu;

      const peakValNu = planckUNu(nuPk, temp);
      const scaleNu = normalize ? peakValNu : refPeakNu;
      const relPeakNu = peakValNu / scaleNu;
      const yMaxNu = normalize ? 1.18 : Math.max(1.18, relPeakNu * 1.16);

      const plotL = makePlot(
        boxL,
        { min: 0, max: xMaxNu, label: L.xNu },
        { min: 0, max: yMaxNu, label: normalize ? L.yNormNu : L.yRelNu(band.refT) },
      );
      drawAxes(ctx, plotL, p, { dir });
      drawVisibleBand(ctx, plotL, 400, 789, true);

      const fNu = (thz: number) => (thz <= 0 ? 0 : planckUNu(thz * 1e12, temp) / scaleNu);
      if (!normalize && temp !== band.refT) {
        drawCurve(
          ctx,
          plotL,
          (thz) => (thz <= 0 ? 0 : planckUNu(thz * 1e12, band.refT) / refPeakNu),
          { color: withAlpha(p.ink3, 0.55), width: 1.4, dash: [3, 4], samples: 260 },
        );
      }
      fillUnderCurve(ctx, plotL, fNu, withAlpha(p.cold, 0.14), 200);
      drawCurve(ctx, plotL, fNu, { color: p.cold, width: 2.4, samples: 240 });

      if (showClassical) {
        const fRjNu = (thz: number) => rayleighJeansUNu(thz * 1e12, temp) / scaleNu;
        drawCurve(ctx, plotL, fRjNu, { color: p.hand, width: 1.9, dash: [6, 4], samples: 200 });
        ctx.save();
        ctx.fillStyle = p.hand;
        ctx.font = `600 11px ${p.fontUi}`;
        ctx.direction = dir;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillText(L.rjTag, boxL.x + 8, boxL.y + 6);
        ctx.restore();
      }

      drawVerticalMarker(ctx, plotL, nuPkTHz, p.cold, 'ν_max', {
        dotY: relPeakNu,
        labelYOffset: showClassical ? 22 : 6,
        align: 'left',
        fontUi: p.fontUi,
      });
      drawVerticalMarker(ctx, plotL, cOverLamTHz, p.hot, 'c/λ_max', {
        dash: [5, 4],
        labelYOffset: 6,
        align: 'left',
        fontUi: p.fontUi,
      });
      drawPanelTitle(boxL, L.panelNu);

      // ---- Right panel: u_lambda vs lambda
      const useUm = normalize ? lamPk >= 1e-6 : band.useUm;
      const unitScale = useUm ? 1e6 : 1e9;
      const unitStr = useUm ? 'μm' : 'nm';
      const lamPkU = lamPk * unitScale;
      const cOverNuU = (C_LIGHT / nuPk) * unitScale;
      const xMaxLam = normalize ? lamPkU * 4.0 : band.xMaxLam;

      const peakValLam = planckULambda(lamPk, temp);
      const scaleLam = normalize ? peakValLam : refPeakLam;
      const relPeakLam = peakValLam / scaleLam;
      const yMaxLam = normalize ? 1.18 : Math.max(1.18, relPeakLam * 1.16);

      const plotR = makePlot(
        boxR,
        { min: 0, max: xMaxLam, label: L.xLam(unitStr) },
        { min: 0, max: yMaxLam, label: normalize ? L.yNormLam : L.yRelLam(band.refT) },
      );
      drawAxes(ctx, plotR, p, { dir });
      drawVisibleBand(ctx, plotR, 380e-9 * unitScale, 750e-9 * unitScale, false);

      const fLam = (lamU: number) =>
        lamU <= xMaxLam * 1e-4 ? 0 : planckULambda(lamU / unitScale, temp) / scaleLam;
      if (!normalize && temp !== band.refT) {
        drawCurve(
          ctx,
          plotR,
          (lamU) =>
            lamU <= xMaxLam * 1e-4 ? 0 : planckULambda(lamU / unitScale, band.refT) / refPeakLam,
          { color: withAlpha(p.ink3, 0.55), width: 1.4, dash: [3, 4], samples: 260 },
        );
      }
      fillUnderCurve(ctx, plotR, fLam, withAlpha(p.hot, 0.14), 200);
      drawCurve(ctx, plotR, fLam, { color: p.hot, width: 2.4, samples: 260 });

      if (showClassical) {
        const fRjLam = (lamU: number) => {
          if (lamU <= xMaxLam * 0.02) return Number.NaN;
          const v = rayleighJeansULambda(lamU / unitScale, temp) / scaleLam;
          return v > yMaxLam * 5 ? yMaxLam * 5 : v;
        };
        drawCurve(ctx, plotR, fRjLam, { color: p.hand, width: 1.9, dash: [6, 4], samples: 220 });
      }

      drawVerticalMarker(ctx, plotR, lamPkU, p.hot, 'λ_max', {
        dotY: relPeakLam,
        labelYOffset: 6,
        align: 'left',
        fontUi: p.fontUi,
      });
      drawVerticalMarker(ctx, plotR, cOverNuU, p.cold, 'c/ν_max', {
        dash: [5, 4],
        labelYOffset: 6,
        align: 'left',
        fontUi: p.fontUi,
      });
      drawPanelTitle(boxR, L.panelLam);
    } else {
      // ---- CMB Mode: Left = COBE/FIRAS monopole spectrum; Right = residuals in kJy/sr
      const stats = computeCmbStats(cmbTemp);
      const plotL = makePlot(
        boxL,
        { min: 0, max: 23, label: L.xWave, ticks: [0, 5, 10, 15, 20] },
        { min: 0, max: 440, label: L.yCmbRad, ticks: [0, 100, 200, 300, 400] },
      );
      drawAxes(ctx, plotL, p, { dir });

      const fCmb = (kCm: number) =>
        kCm <= 0 ? 0 : planckRadianceNu(wavenumberCmToHz(kCm), cmbTemp) / MJY_SR_TO_SI;
      fillUnderCurve(ctx, plotL, fCmb, withAlpha(p.cold, 0.13), 200);
      drawCurve(ctx, plotL, fCmb, { color: p.cold, width: 2.3, samples: 240 });

      ctx.save();
      ctx.beginPath();
      ctx.rect(boxL.x, boxL.y, boxL.w, boxL.h);
      ctx.clip();
      for (const pt of CMB_FIRAS_DATA) {
        const sx = plotL.px(pt.wavenumberCm);
        const sy = plotL.py(pt.intensityMJySr);
        ctx.fillStyle = p.hot;
        ctx.beginPath();
        ctx.arc(sx, sy, 2.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = p.paper;
        ctx.lineWidth = 0.8;
        ctx.stroke();
      }
      ctx.restore();

      // Compact inline legend inside left plot top-right
      ctx.save();
      ctx.font = `600 11px ${p.fontUi}`;
      ctx.direction = dir;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      const lx = boxL.x + boxL.w - 8;
      ctx.fillStyle = p.cold;
      ctx.fillText(`— ${L.planckCurve}`, lx, boxL.y + 12);
      ctx.fillStyle = p.hot;
      ctx.fillText(`● ${L.firasPoints}`, lx, boxL.y + 28);
      ctx.restore();
      drawPanelTitle(boxL, L.panelCmbSpec);

      // ---- Right panel: Residuals (data - model) in kJy/sr with ±1σ error bars
      let innerMax = 0;
      for (let i = 0; i < Math.min(40, stats.residuals.length); i++) {
        const r = stats.residuals[i];
        innerMax = Math.max(innerMax, Math.abs(r.res) + r.sigma);
      }
      const yLim = Math.max(120, Math.ceil((innerMax * 1.2) / 20) * 20);
      const plotR = makePlot(
        boxR,
        { min: 0, max: 23, label: L.xWave, ticks: [0, 5, 10, 15, 20] },
        { min: -yLim, max: yLim, label: L.yCmbRes },
      );
      drawAxes(ctx, plotR, p, { dir });

      // Zero line
      ctx.save();
      ctx.strokeStyle = p.ink2;
      ctx.lineWidth = 1.2;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(boxR.x, plotR.py(0));
      ctx.lineTo(boxR.x + boxR.w, plotR.py(0));
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.beginPath();
      ctx.rect(boxR.x, boxR.y, boxR.w, boxR.h);
      ctx.clip();
      for (const r of stats.residuals) {
        const sx = plotR.px(r.k);
        const sy = plotR.py(r.res);
        const syTop = plotR.py(r.res + r.sigma);
        const syBot = plotR.py(r.res - r.sigma);
        const far = Math.abs(r.res) > 2.5 * r.sigma;
        const col = far ? p.hot : p.cold;
        ctx.strokeStyle = withAlpha(col, 0.8);
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.moveTo(sx, syTop);
        ctx.lineTo(sx, syBot);
        ctx.stroke();
        ctx.fillStyle = col;
        if (Math.abs(r.res) > yLim) {
          const atTop = r.res > yLim;
          const ey = atTop ? boxR.y + 4 : boxR.y + boxR.h - 4;
          const sign = atTop ? 1 : -1;
          ctx.beginPath();
          ctx.moveTo(sx, ey - sign * 3);
          ctx.lineTo(sx - 3.5, ey + sign * 3);
          ctx.lineTo(sx + 3.5, ey + sign * 3);
          ctx.closePath();
          ctx.fill();
        } else {
          ctx.beginPath();
          ctx.arc(sx, sy, 2.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
      drawPanelTitle(boxR, L.panelCmbRes);
    }
  };

  const { canvasRef, invalidate } = useFigureCanvas(draw, {
    worldWidth: 1,
    worldHeight: 1,
    animate: false,
  });
  useEffect(invalidate, [mode, temp, showClassical, normalize, cmbTemp, narrow]);

  const nuPk = wienPeakNu(temp);
  const lamPk = wienPeakLambda(temp);
  const flux = radiatedFlux(temp);
  const visFrac = bandFraction(temp, 380e-9, 750e-9, 256);
  const photonCm3 = photonNumberDensity(temp) * 1e-6;
  const peakNuText = `${formatNuTHz(nuPk)} (${formatWavelength(C_LIGHT / nuPk)})`;
  const peakLamText = formatWavelength(lamPk);

  const cmbStats = computeCmbStats(cmbTemp);
  const cmbPeakNuGHz = wienPeakNu(cmbTemp) / 1e9;
  const cmbPeakLamMm = wienPeakLambda(cmbTemp) * 1e3;

  const updateMode = (next: BlackbodyMode) => {
    setMode(next);
    setLive(describeCurrent(next, temp, showClassical, normalize, cmbTemp));
  };

  const updateTemp = (next: number) => {
    const c = clamp(Math.round(next), TEMP_MIN, TEMP_MAX);
    setTemp(c);
    setLive(describeCurrent(mode, c, showClassical, normalize, cmbTemp));
  };

  const updateCmbTemp = (next: number) => {
    const c = clamp(Math.round(next * 1000) / 1000, CMB_MIN, CMB_MAX);
    setCmbTemp(c);
    setLive(describeCurrent(mode, temp, showClassical, normalize, c));
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      if (mode === 'spectrum') updateTemp(temp + 100);
      else updateCmbTemp(cmbTemp + 0.005);
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      if (mode === 'spectrum') updateTemp(temp - 100);
      else updateCmbTemp(cmbTemp - 0.005);
    } else if (e.key === 'r' || e.key === 'R') {
      const next = !showClassical;
      setShowClassical(next);
      setLive(describeCurrent(mode, temp, next, normalize, cmbTemp));
    } else if (e.key === 'n' || e.key === 'N') {
      const next = !normalize;
      setNormalize(next);
      setLive(describeCurrent(mode, temp, showClassical, next, cmbTemp));
    } else if (e.key === 'm' || e.key === 'M') {
      updateMode(mode === 'spectrum' ? 'cmb' : 'spectrum');
    } else {
      return;
    }
    e.preventDefault();
  };

  const onReset = () => {
    const m = props.mode ?? 'spectrum';
    const t = clamp(props.temp ?? SUN_TEMP, TEMP_MIN, TEMP_MAX);
    const cl = !!props.showClassical;
    const norm = props.normalize ?? true;
    const ct = clamp(props.cmbTemp ?? CMB_BEST_TEMP, CMB_MIN, CMB_MAX);
    setMode(m);
    setTemp(t);
    setShowClassical(cl);
    setNormalize(norm);
    setCmbTemp(ct);
    setLive(describeCurrent(m, t, cl, norm, ct));
  };

  return (
    <SimShell
      fig={figId}
      lang={props.lang}
      label={`${L.label} ${describeCurrent(mode, temp, showClassical, normalize, cmbTemp)} ${L.keys}`}
      canvasRef={canvasRef}
      aspect={narrow ? 0.76 : 2.1}
      live={live}
      onReset={onReset}
      onKeyDown={onKeyDown}
      readout={
        mode === 'spectrum' ? (
          <span class="gas-readout">
            <span>
              {L.readoutPeakNu}:{' '}
              <b class="q" dir="ltr" data-readout="peak-nu">
                {peakNuText}
              </b>
            </span>
            <span>
              {L.readoutPeakLam}:{' '}
              <b class="q" dir="ltr" data-readout="peak-lam">
                {peakLamText}
              </b>
            </span>
            <span>
              {L.readoutRatio}:{' '}
              <b class="q" dir="ltr" data-readout="peak-ratio">
                {DUAL_PEAK_RATIO.toFixed(3)}
              </b>
            </span>
            <span>
              {L.readoutFlux}:{' '}
              <b class="q" dir="ltr" data-readout="flux">
                {`${sci(flux, 3)} W/m²`}
              </b>
            </span>
            <span>
              {L.readoutVis}:{' '}
              <b class="q" dir="ltr" data-readout="vis-frac">
                {`${(visFrac * 100).toFixed(1)}%`}
              </b>
            </span>
            <span>
              {L.readoutPhotons}:{' '}
              <b class="q" dir="ltr" data-readout="photon-n">
                {`${sci(photonCm3, 3)} cm⁻³`}
              </b>
            </span>
          </span>
        ) : (
          <span class="gas-readout">
            <span>
              {L.readoutCmbTemp}:{' '}
              <b class="q" dir="ltr" data-readout="cmb-temp">
                {`${cmbTemp.toFixed(4)} K`}
              </b>
            </span>
            <span>
              {L.readoutCmbChi2}:{' '}
              <b class="q" dir="ltr" data-readout="cmb-chi2">
                {cmbStats.redChi2 < 1000 ? cmbStats.redChi2.toFixed(2) : sci(cmbStats.redChi2, 3)}
              </b>
            </span>
            <span>
              {L.readoutCmbPeakNu}:{' '}
              <b class="q" dir="ltr" data-readout="cmb-peak-nu">
                {`${cmbPeakNuGHz.toFixed(1)} GHz`}
              </b>
            </span>
            <span>
              {L.readoutCmbPeakLam}:{' '}
              <b class="q" dir="ltr" data-readout="cmb-peak-lam">
                {`${cmbPeakLamMm.toFixed(3)} mm`}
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
              class={`toggle ${mode === 'spectrum' ? 'on' : ''}`}
              aria-pressed={mode === 'spectrum'}
              data-mode="spectrum"
              onClick={() => updateMode('spectrum')}
            >
              {L.modeSpectrum}
            </button>
            <button
              type="button"
              class={`toggle ${mode === 'cmb' ? 'on' : ''}`}
              aria-pressed={mode === 'cmb'}
              data-mode="cmb"
              onClick={() => updateMode('cmb')}
            >
              {L.modeCmb}
            </button>
          </div>

          {mode === 'spectrum' ? (
            <>
              <label class="slider">
                <span class="slider-label">{L.tempLabel}</span>
                <input
                  type="range"
                  dir="ltr"
                  data-control="temp"
                  min={TEMP_MIN}
                  max={TEMP_MAX}
                  step={10}
                  value={temp}
                  aria-valuetext={`${temp} K`}
                  onInput={(e) => updateTemp(Number((e.target as HTMLInputElement).value))}
                />
                <output class="q" dir="ltr">
                  {`${temp} K`}
                </output>
              </label>

              <div class="group" role="group" aria-label={L.presetsLabel}>
                {PRESETS.map((pr) => (
                  <button
                    key={pr.id}
                    type="button"
                    class={`toggle ${temp === pr.temp ? 'on' : ''}`}
                    aria-pressed={temp === pr.temp}
                    data-preset={pr.id}
                    onClick={() => updateTemp(pr.temp)}
                  >
                    {L.preset[pr.id]}
                  </button>
                ))}
              </div>

              <div class="group">
                <button
                  type="button"
                  class={`toggle ${showClassical ? 'on' : ''}`}
                  aria-pressed={showClassical}
                  data-control="classical"
                  onClick={() => {
                    const next = !showClassical;
                    setShowClassical(next);
                    setLive(describeCurrent(mode, temp, next, normalize, cmbTemp));
                  }}
                >
                  {L.showClassical}
                </button>
                <button
                  type="button"
                  class={`toggle ${normalize ? 'on' : ''}`}
                  aria-pressed={normalize}
                  data-control="normalize"
                  onClick={() => {
                    const next = !normalize;
                    setNormalize(next);
                    setLive(describeCurrent(mode, temp, showClassical, next, cmbTemp));
                  }}
                >
                  {L.normalize}
                </button>
              </div>
            </>
          ) : (
            <>
              <label class="slider">
                <span class="slider-label">{L.cmbTempLabel}</span>
                <input
                  type="range"
                  dir="ltr"
                  data-control="cmb-temp"
                  min={CMB_MIN}
                  max={CMB_MAX}
                  step={0.001}
                  value={cmbTemp}
                  aria-valuetext={`${cmbTemp.toFixed(4)} K`}
                  onInput={(e) => updateCmbTemp(Number((e.target as HTMLInputElement).value))}
                />
                <output class="q" dir="ltr">
                  {`${cmbTemp.toFixed(4)} K`}
                </output>
              </label>

              <div class="group">
                <button
                  type="button"
                  class="toggle"
                  data-action="snap-cmb"
                  onClick={() => updateCmbTemp(CMB_BEST_TEMP)}
                >
                  {L.snapCmb}
                </button>
              </div>
            </>
          )}
        </>
      }
    />
  );
}
