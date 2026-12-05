/**
 * Phase diagrams: critical-point detour (CO2) & real water + Clausius-Clapeyron (lesson 14.1, figure 14.1b).
 *
 * Mode 'critical':
 *   Left panel: reduced P_r vs T_r showing the van der Waals boiling curve ending at (1, 1),
 *   overlaid with real CO2_SATURATION_DATA points (showing the ~26% gap at 280 K), plus two paths
 *   from gas (0.85, 0.25) to liquid (0.85, 1.25): a red direct vertical crossing and a blue
 *   supercritical detour around the critical point.
 *   Right panel: reduced density rho/rho_c = v_c / v_eq(P, T) vs path parameter s in [0, 1],
 *   contrasting the first-order jump on the red path with the smooth climb on the blue detour.
 *
 * Mode 'water':
 *   Left panel: real water phase diagram (log10 P vs T) from WATER_PHASE_BOUNDARIES (sublimation,
 *   left-leaning melting, vaporization to critical point, triple point) plus the dashed red
 *   van der Waals boiling curve (15x too high at 100 C) and ambient-pressure boiling marker.
 *   Right panel: Clausius-Clapeyron plot of ln(P_sat / Pa) vs 1000 / T with selectable fit window
 *   ('full', 'narrow', 'low'), fitted line, and aligned lower residual strip.
 *
 * Physics comes exclusively from ../physics/phases.
 */

import { useEffect, useRef, useState } from 'preact/hooks';
import type { Lang } from '../i18n';
import {
  CO2_CRITICAL,
  CO2_SATURATION_DATA,
  CO2_VDW,
  N_A,
  WATER_CRITICAL,
  WATER_PHASE_BOUNDARIES,
  WATER_SATURATION_DATA,
  WATER_VDW,
  clausiusClapeyronFit,
  coexistenceCurve,
  equilibriumVolume,
  maxwellConstruction,
  maxwellConstructionReduced,
  phaseRule,
  vdwCriticalPoint,
} from '../physics/phases';
import { subscribeSteps } from '../ui/steps';
import { useFigureCanvas, type FrameInfo } from './core/canvas';
import { withAlpha } from './core/ink';
import { drawAxes, insetBox, makePlot, type Box, type Plot } from './core/plot';
import SimShell, { Slider, Toggle } from './core/SimShell';
import { useNarrow } from './core/useNarrow';

export type PhaseMode = 'critical' | 'water';
export type FitWindow = 'full' | 'narrow' | 'low';

export interface PhaseDiagramProps {
  id?: string;
  lang?: Lang;
  mode?: PhaseMode;
  /** Path parameter s in [0, 1] along both gas->liquid routes in 'critical' mode. */
  progress?: number;
  /** Clausius-Clapeyron fit window on WATER_SATURATION_DATA in 'water' mode. */
  window?: FitWindow;
  /** Ambient pressure [atm] in [0.30, 2.50] for water boiling point in 'water' mode. */
  ambientAtm?: number;
}

interface Params {
  mode: PhaseMode;
  progress: number;
  window: FitWindow;
  ambientAtm: number;
}

const lri = (s: string) => '\u2066' + s + '\u2069';
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

const ATM_PA = 101325;
const T_TRIPLE = 273.16;
const P_TRIPLE = 611.657;

const FIT_RANGES: Record<FitWindow, { tMin: number; tMax: number }> = {
  full: { tMin: 275, tMax: 425 },
  narrow: { tMin: 345, tMax: 405 },
  low: { tMin: 275, tMax: 325 },
};

const AMBIENT_PRESETS = [
  { key: 'everest', atm: 0.33 },
  { key: 'alt3000', atm: 0.7 },
  { key: 'sea', atm: 1.0 },
  { key: 'cooker', atm: 2.0 },
] as const;

/* ------------------------------------------------------------------ path geometry & precomputed curves */

const CO2_VC = vdwCriticalPoint(CO2_VDW.a, CO2_VDW.b).vC;
const P_SAT_085 = maxwellConstructionReduced(0.85).pSat;
const S_CROSS = P_SAT_085 - 0.25; // Direct path crosses P_sat(0.85) here.

function directPoint(s: number): { tR: number; pR: number } {
  const u = clamp(s, 0, 1);
  return { tR: 0.85, pR: 0.25 + 1.0 * u };
}

function detourPoint(s: number): { tR: number; pR: number } {
  const u = clamp(s, 0, 1);
  if (u <= 0.25) {
    const f = u / 0.25;
    return { tR: 0.85 + 0.25 * f, pR: 0.25 };
  }
  if (u <= 0.75) {
    const f = (u - 0.25) / 0.5;
    return { tR: 1.1, pR: 0.25 + 1.0 * f };
  }
  const f = (u - 0.75) / 0.25;
  return { tR: 1.1 - 0.25 * f, pR: 1.25 };
}

function reducedDensity(pR: number, tR: number): number {
  const vEq = equilibriumVolume(pR * CO2_CRITICAL.pC, tR * CO2_CRITICAL.tC, CO2_VDW.a, CO2_VDW.b);
  return CO2_VC / vEq;
}

const VDW_BOILING_REDUCED: [number, number][] = (() => {
  const pts: [number, number][] = [];
  const n = 80;
  for (let i = 0; i < n; i++) {
    const u = i / (n - 1);
    const tR = 0.68 + (0.9995 - 0.68) * (1 - (1 - u) * (1 - u));
    pts.push([tR, maxwellConstructionReduced(tR).pSat]);
  }
  pts.push([1, 1]);
  return pts;
})();

const CO2_REDUCED_PTS: [number, number][] = CO2_SATURATION_DATA.map((pt) => [
  pt.t / CO2_CRITICAL.tC,
  pt.p / CO2_CRITICAL.pC,
]);

const CO2_RATIO_280: number = (() => {
  const pt280 = CO2_SATURATION_DATA.find((q) => Math.abs(q.t - 280) < 0.01) ?? CO2_SATURATION_DATA[16];
  return maxwellConstruction(pt280.t, CO2_VDW.a, CO2_VDW.b).pSat / pt280.p;
})();

const PATH_PROFILES = (() => {
  const directGas: [number, number][] = [];
  const directLiq: [number, number][] = [];
  const detour: [number, number][] = [];
  const n = 160;
  for (let i = 0; i <= n; i++) {
    const s = i / n;
    const d1 = detourPoint(s);
    detour.push([s, reducedDensity(d1.pR, d1.tR)]);
    const d0 = directPoint(s);
    const rho = reducedDensity(d0.pR, d0.tR);
    if (s < S_CROSS - 1e-4) directGas.push([s, rho]);
    else if (s > S_CROSS + 1e-4) directLiq.push([s, rho]);
  }
  // Exact endpoints right beside the first-order discontinuity at S_CROSS
  const eps = 1e-4;
  const rhoGasJump = reducedDensity(P_SAT_085 - eps, 0.85);
  const rhoLiqJump = reducedDensity(P_SAT_085 + eps, 0.85);
  directGas.push([S_CROSS, rhoGasJump]);
  directLiq.unshift([S_CROSS, rhoLiqJump]);
  return { directGas, directLiq, detour, rhoGasJump, rhoLiqJump };
})();

const WATER_VDW_CURVE: [number, number][] = (() => {
  const n = 80;
  const ts: number[] = [];
  for (let i = 0; i < n; i++) {
    const u = i / (n - 1);
    ts.push(T_TRIPLE + (WATER_CRITICAL.tC - T_TRIPLE) * u);
  }
  const { pSat } = coexistenceCurve(ts, WATER_VDW.a, WATER_VDW.b);
  const pts: [number, number][] = [];
  for (let i = 0; i < ts.length; i++) {
    if (Number.isFinite(pSat[i]) && pSat[i] > 0) pts.push([ts[i], pSat[i]]);
  }
  return pts;
})();

function waterBoilingTempK(pPa: number): number {
  const data = WATER_SATURATION_DATA;
  if (pPa <= data[0].p) return data[0].t;
  if (pPa >= data[data.length - 1].p) return data[data.length - 1].t;
  const lnP = Math.log(pPa);
  for (let i = 0; i < data.length - 1; i++) {
    if (pPa >= data[i].p && pPa <= data[i + 1].p) {
      const ln0 = Math.log(data[i].p);
      const ln1 = Math.log(data[i + 1].p);
      const u = (lnP - ln0) / (ln1 - ln0);
      const invT = 1 / data[i].t + u * (1 / data[i + 1].t - 1 / data[i].t);
      return 1 / invT;
    }
  }
  return 373.15;
}

function fitWaterWindow(win: FitWindow) {
  const { tMin, tMax } = FIT_RANGES[win];
  const subset = WATER_SATURATION_DATA.filter((pt) => pt.t >= tMin - 1e-6 && pt.t <= tMax + 1e-6);
  const ts = subset.map((pt) => pt.t);
  const ps = subset.map((pt) => pt.p);
  const fit = clausiusClapeyronFit(ts, ps);
  return {
    subset,
    fit,
    lKjMol: (fit.latentHeat * N_A) / 1000,
    lErrKjMol: (fit.latentHeatError * N_A) / 1000,
  };
}

const WATER_FITS = {
  full: fitWaterWindow('full'),
  narrow: fitWaterWindow('narrow'),
  low: fitWaterWindow('low'),
} as const;

const PHASE_F_BOILING = phaseRule(1, 2);

/* ------------------------------------------------------------------ localized text */

const TEXT = {
  en: {
    label: 'Live figure: critical-point supercritical detour in CO2 and real water phase diagram with Clausius-Clapeyron fit.',
    keys: 'Keys: space plays or pauses in critical mode, left and right arrows move along the path or change ambient pressure.',
    modeGroup: 'Diagram mode',
    modeCritical: 'Critical detour (CO₂)',
    modeWater: 'Water & Clausius–Clapeyron',
    progressSlider: 'Path progress s',
    play: 'Play',
    pause: 'Pause',
    windowGroup: 'Fit window',
    winFull: 'Full (275–425 K)',
    winNarrow: 'Narrow (345–405 K)',
    winLow: 'Low (275–325 K)',
    presetGroup: 'Ambient pressure presets',
    presets: {
      everest: 'Everest (0.33 atm)',
      alt3000: '3000 m (0.70 atm)',
      sea: 'Sea level (1.00 atm)',
      cooker: 'Cooker (2.00 atm)',
    },
    ambientSlider: 'Ambient pressure',
    tReducedAxis: 'Reduced temperature T / T_c',
    pReducedAxis: 'Reduced pressure P / P_c',
    sAxis: 'Path parameter s',
    rhoAxis: 'Reduced density ρ / ρ_c',
    vdwLegend: 'vdW curve',
    co2Legend: 'CO₂ data',
    directLegend: 'Direct',
    detourLegend: 'Supercritical',
    tAxisK: 'Temperature T (K)',
    pAxisPa: 'Pressure P (Pa)',
    lnPAxis: 'ln(P_sat / Pa)',
    residAxis: 'Residual',
    invTAxis: '1000 / T (K⁻¹)',
    solidLbl: 'Solid (s)',
    liquidLbl: 'Liquid (l)',
    gasLbl: 'Gas (g)',
    superLbl: 'Supercritical',
    tripleLbl: 'Triple pt',
    vdwWaterLbl: 'vdW (15×)',
    readoutDirect: 'Direct',
    readoutDetour: 'Detour',
    readoutCo2Ratio: 'vdW / CO₂ at 280 K',
    readoutFitL: 'Fitted L',
    readoutFitErr: 'SE',
    readoutTBoil: 'Boiling point',
    readoutPhaseF: 'Gibbs F (boiling)',
    describe: (p: Params) =>
      p.mode === 'critical'
        ? `Critical detour mode at path progress s = ${p.progress.toFixed(2)}.`
        : `Water phase diagram mode, Clausius-Clapeyron window ${p.window}, ambient pressure ${p.ambientAtm.toFixed(2)} atm.`,
  },
  he: {
    label: `איור חי: מעקף על-קריטי ב-${lri('CO₂')} ודיאגרמת פאזות של מים עם התאמת משוואת קלאוזיוס–קלפרון.`,
    keys: 'במקלדת: רווח מריץ או עוצר במסלול העל-קריטי, חיצי ימין ושמאל משנים את ההתקדמות או הלחץ הסביבתי.',
    modeGroup: 'מצב תצוגה',
    modeCritical: `מעקף על-קריטי (${lri('CO₂')})`,
    modeWater: 'מים ומשוואת קלאוזיוס–קלפרון',
    progressSlider: `התקדמות במסלול ${lri('s')}`,
    play: 'הרצה',
    pause: 'עצירה',
    windowGroup: 'חלון התאמה',
    winFull: `מלא (${lri('275–425 K')})`,
    winNarrow: `צר (${lri('345–405 K')})`,
    winLow: `נמוך (${lri('275–325 K')})`,
    presetGroup: 'לחץ סביבתי מוכן מראש',
    presets: {
      everest: `אוורסט (${lri('0.33 atm')})`,
      alt3000: `${lri('3000')} מ׳ (${lri('0.70 atm')})`,
      sea: `גובה פני הים (${lri('1.00 atm')})`,
      cooker: `סיר לחץ (${lri('2.00 atm')})`,
    },
    ambientSlider: `לחץ סביבתי (${lri('atm')})`,
    tReducedAxis: `טמפרטורה מצומצמת ${lri('T / T_c')}`,
    pReducedAxis: `לחץ מצומצם ${lri('P / P_c')}`,
    sAxis: `פרמטר מסלול ${lri('s')}`,
    rhoAxis: `צפיפות מצומצמת ${lri('ρ / ρ_c')}`,
    vdwLegend: 'ואן דר ואלס',
    co2Legend: `נתוני ${lri('CO₂')}`,
    directLegend: 'ישיר',
    detourLegend: 'זורם על-קריטי',
    tAxisK: `טמפרטורה ${lri('T (K)')}`,
    pAxisPa: `לחץ ${lri('P (Pa)')}`,
    lnPAxis: lri('ln(P_sat / Pa)'),
    residAxis: 'שארית',
    invTAxis: lri('1000 / T (K⁻¹)'),
    solidLbl: `מוצק (${lri('s')})`,
    liquidLbl: `נוזל (${lri('l')})`,
    gasLbl: `גז (${lri('g')})`,
    superLbl: 'זורם על-קריטי',
    tripleLbl: 'נקודה משולשת',
    vdwWaterLbl: `ואן דר ואלס (פי ${lri('15')})`,
    readoutDirect: 'מסלול ישיר',
    readoutDetour: 'מעקף על-קריטי',
    readoutCo2Ratio: `יחס ואן דר ואלס ל-${lri('CO₂')} ב-${lri('280 K')}`,
    readoutFitL: 'חום כמוס מותאם',
    readoutFitErr: 'שגיאת תקן',
    readoutTBoil: 'נקודת רתיחה',
    readoutPhaseF: `כלל הפאזות ${lri('F')}`,
    describe: (p: Params) => {
      const winHe = p.window === 'full' ? 'מלא' : p.window === 'narrow' ? 'צר' : 'נמוך';
      return p.mode === 'critical'
        ? `מצב מעקף על-קריטי בהתקדמות ${lri(`s = ${p.progress.toFixed(2)}`)}.`
        : `מצב דיאגרמת פאזות של מים, חלון התאמה ${winHe}, לחץ סביבתי ${lri(`${p.ambientAtm.toFixed(2)} atm`)}.`;
    },
  },
} satisfies Record<Lang, unknown>;

/* ------------------------------------------------------------------ canvas helpers */

function strokeClipped(
  ctx: CanvasRenderingContext2D,
  box: Box,
  pts: readonly [number, number][],
  color: string,
  width: number,
  dash: number[] = [],
) {
  if (pts.length < 2) return;
  ctx.save();
  ctx.beginPath();
  ctx.rect(box.x, box.y - 1, box.w, box.h + 2);
  ctx.clip();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineJoin = 'round';
  ctx.setLineDash(dash);
  ctx.beginPath();
  let started = false;
  for (let i = 0; i < pts.length; i++) {
    const [x, y] = pts[i];
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      started = false;
      continue;
    }
    if (started) ctx.lineTo(x, y);
    else ctx.moveTo(x, y);
    started = true;
  }
  ctx.stroke();
  ctx.restore();
}

function drawDot(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  fill: string,
  stroke?: string,
  lineWidth = 1.6,
) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }
  ctx.restore();
}

function drawLineLegend(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  color: string,
  label: string,
  font: string,
  dir: 'ltr' | 'rtl',
  opts: { dash?: number[]; dotOnly?: boolean; hollow?: boolean; textColor?: string } = {},
) {
  ctx.save();
  if (opts.dotOnly) {
    drawDot(ctx, x + 7, y, 3.6, opts.hollow ? 'transparent' : color, color, 1.5);
  } else {
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.2;
    ctx.setLineDash(opts.dash ?? []);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + 14, y);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  ctx.font = `600 11px ${font}`;
  ctx.fillStyle = opts.textColor ?? color;
  ctx.direction = dir;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, x + 19, y);
  ctx.restore();
}

/* ------------------------------------------------------------------ hit-test state for dragging */

interface CriticalDragBoxes {
  ptPlot: Plot;
  rhoPlot: Plot;
}

function projectOntoSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): { t: number; dist2: number } {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 > 0 ? clamp(((px - ax) * dx + (py - ay) * dy) / len2, 0, 1) : 0;
  const qx = ax + t * dx;
  const qy = ay + t * dy;
  return { t, dist2: (px - qx) ** 2 + (py - qy) ** 2 };
}

function sFromPointer(mx: number, my: number, boxes: CriticalDragBoxes): number | null {
  const { ptPlot, rhoPlot } = boxes;
  // Right panel: direct mapping x -> s
  if (
    mx >= rhoPlot.box.x - 10 &&
    mx <= rhoPlot.box.x + rhoPlot.box.w + 10 &&
    my >= rhoPlot.box.y - 10 &&
    my <= rhoPlot.box.y + rhoPlot.box.h + 10
  ) {
    return clamp((mx - rhoPlot.box.x) / rhoPlot.box.w, 0, 1);
  }
  // Left panel: project onto direct path or 3-segment detour path, whichever is closest
  if (
    mx >= ptPlot.box.x - 10 &&
    mx <= ptPlot.box.x + ptPlot.box.w + 10 &&
    my >= ptPlot.box.y - 10 &&
    my <= ptPlot.box.y + ptPlot.box.h + 10
  ) {
    const segs: { a: [number, number]; b: [number, number]; s0: number; s1: number }[] = [
      { a: [0.85, 0.25], b: [0.85, 1.25], s0: 0, s1: 1 },
      { a: [0.85, 0.25], b: [1.1, 0.25], s0: 0, s1: 0.25 },
      { a: [1.1, 0.25], b: [1.1, 1.25], s0: 0.25, s1: 0.75 },
      { a: [1.1, 1.25], b: [0.85, 1.25], s0: 0.75, s1: 1 },
    ];
    let bestD2 = Infinity;
    let bestS = 0.5;
    for (const seg of segs) {
      const res = projectOntoSegment(
        mx,
        my,
        ptPlot.px(seg.a[0]),
        ptPlot.py(seg.a[1]),
        ptPlot.px(seg.b[0]),
        ptPlot.py(seg.b[1]),
      );
      if (res.dist2 < bestD2) {
        bestD2 = res.dist2;
        bestS = seg.s0 + res.t * (seg.s1 - seg.s0);
      }
    }
    return clamp(bestS, 0, 1);
  }
  return null;
}

/* ------------------------------------------------------------------ component */

const fromProps = (p: PhaseDiagramProps): Params => ({
  mode: p.mode === 'water' ? 'water' : 'critical',
  progress: clamp(typeof p.progress === 'number' && Number.isFinite(p.progress) ? p.progress : 0.55, 0, 1),
  window: p.window === 'full' || p.window === 'narrow' || p.window === 'low' ? p.window : 'narrow',
  ambientAtm: clamp(typeof p.ambientAtm === 'number' && Number.isFinite(p.ambientAtm) ? p.ambientAtm : 1.0, 0.3, 2.5),
});

export default function PhaseDiagram(props: PhaseDiagramProps) {
  const figId = props.id ?? 'fig-14-1b';
  const lang: Lang = props.lang ?? 'en';
  const dir = lang === 'he' ? 'rtl' : 'ltr';
  const L = TEXT[lang];
  const narrow = useNarrow();

  const [params, setParams] = useState<Params>(() => fromProps(props));
  const P = useRef(params);
  const [playing, setPlaying] = useState(false);
  const playingRef = useRef(false);
  const lastAnimT = useRef<number | null>(null);
  const lastUiSync = useRef(0);
  const draggingRef = useRef(false);
  const dragBoxesRef = useRef<CriticalDragBoxes | null>(null);
  const [live, setLive] = useState('');
  const invalidateRef = useRef(() => {});

  const setPlay = (on: boolean) => {
    if (on && P.current.progress >= 0.995) {
      P.current = { ...P.current, progress: 0 };
      setParams(P.current);
    }
    playingRef.current = on;
    setPlaying(on);
    lastAnimT.current = null;
    invalidateRef.current();
  };

  const update = (patch: Partial<Params>, announce = false) => {
    const cur = P.current;
    const next: Params = {
      mode: patch.mode ?? cur.mode,
      progress: clamp(patch.progress ?? cur.progress, 0, 1),
      window: patch.window ?? cur.window,
      ambientAtm: clamp(patch.ambientAtm ?? cur.ambientAtm, 0.3, 2.5),
    };
    if (next.mode !== 'critical' && playingRef.current) {
      playingRef.current = false;
      setPlaying(false);
    }
    P.current = next;
    setParams(next);
    invalidateRef.current();
    if (announce) setLive(L.describe(next));
  };

  useEffect(
    () =>
      subscribeSteps(figId, (st) => {
        const cur = P.current;
        const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
        if (playingRef.current) setPlay(false);
        update(
          {
            mode: st.mode === 'water' || st.mode === 'critical' ? st.mode : cur.mode,
            progress: num(st.progress, cur.progress),
            window: st.window === 'full' || st.window === 'narrow' || st.window === 'low' ? st.window : cur.window,
            ambientAtm: num(st.ambientAtm, cur.ambientAtm),
          },
          true,
        );
      }),
    [figId],
  );

  const draw = ({ ctx, view, palette: p, t }: FrameInfo) => {
    if (playingRef.current && P.current.mode === 'critical') {
      if (lastAnimT.current !== null && t > lastAnimT.current) {
        const dt = Math.min(0.05, t - lastAnimT.current);
        const nextS = P.current.progress + dt * 0.18;
        if (nextS >= 1) {
          P.current = { ...P.current, progress: 1 };
          playingRef.current = false;
          setPlaying(false);
          setParams(P.current);
        } else {
          P.current = { ...P.current, progress: nextS };
          if (t - lastUiSync.current > 0.06) {
            lastUiSync.current = t;
            setParams(P.current);
          }
        }
      }
      lastAnimT.current = t;
    } else {
      lastAnimT.current = null;
    }

    const par = P.current;
    if (par.mode === 'critical') {
      dragBoxesRef.current = drawCriticalView(ctx, view.w, view.h, par, p, narrow, lang, dir);
    } else {
      dragBoxesRef.current = null;
      drawWaterView(ctx, view.w, view.h, par, p, narrow, lang, dir);
    }
  };

  const { canvasRef, invalidate } = useFigureCanvas(draw, {
    worldWidth: 2,
    worldHeight: 1,
    animate: playing && params.mode === 'critical',
  });
  invalidateRef.current = invalidate;

  useEffect(() => {
    invalidate();
  }, [narrow, lang, playing]);

  const applyPointer = (e: PointerEvent) => {
    if (P.current.mode !== 'critical' || !dragBoxesRef.current) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const s = sFromPointer(e.clientX - rect.left, e.clientY - rect.top, dragBoxesRef.current);
    if (s !== null) {
      if (playingRef.current) setPlay(false);
      update({ progress: Math.round(s * 100) / 100 });
    }
  };

  const onPointerDown = (e: PointerEvent) => {
    if (P.current.mode !== 'critical') return;
    draggingRef.current = true;
    (e.target as HTMLElement | null)?.setPointerCapture?.(e.pointerId);
    applyPointer(e);
  };
  const onPointerMove = (e: PointerEvent) => {
    if (!draggingRef.current) return;
    applyPointer(e);
  };
  const onPointerUp = () => {
    draggingRef.current = false;
  };

  const onKeyDown = (e: KeyboardEvent) => {
    const cur = P.current;
    if (cur.mode === 'critical') {
      if (e.key === ' ') setPlay(!playingRef.current);
      else if (e.key === 'ArrowRight') {
        setPlay(false);
        update({ progress: Math.round(clamp(cur.progress + 0.02, 0, 1) * 100) / 100 }, true);
      } else if (e.key === 'ArrowLeft') {
        setPlay(false);
        update({ progress: Math.round(clamp(cur.progress - 0.02, 0, 1) * 100) / 100 }, true);
      } else return;
    } else {
      if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
        update({ ambientAtm: Math.round(clamp(cur.ambientAtm + 0.05, 0.3, 2.5) * 100) / 100 }, true);
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
        update({ ambientAtm: Math.round(clamp(cur.ambientAtm - 0.05, 0.3, 2.5) * 100) / 100 }, true);
      } else return;
    }
    e.preventDefault();
  };

  // Current readouts
  const dirPt = directPoint(params.progress);
  const detPt = detourPoint(params.progress);
  const rhoDirect = reducedDensity(dirPt.pR, dirPt.tR);
  const rhoDetour = reducedDensity(detPt.pR, detPt.tR);

  const wFit = WATER_FITS[params.window];
  const tBoilC = waterBoilingTempK(params.ambientAtm * ATM_PA) - 273.15;

  const aspect =
    params.mode === 'critical' ? (narrow ? 0.72 : 1.95) : narrow ? 0.66 : 1.95;

  return (
    <SimShell
      fig={figId}
      lang={lang}
      label={`${L.label} ${L.describe(params)} ${L.keys}`}
      canvasRef={canvasRef}
      aspect={aspect}
      live={live}
      cursor={params.mode === 'critical' ? 'ew-resize' : 'default'}
      touchAction={params.mode === 'critical' ? 'pan-y' : undefined}
      onReset={() => {
        setPlay(false);
        update(fromProps(props), true);
      }}
      onKeyDown={onKeyDown}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      readout={
        params.mode === 'critical' ? (
          <span class="gas-readout">
            <span>
              {L.readoutDirect}{' '}
              <bdi dir="ltr">
                ρ/ρ<sub>c</sub>
              </bdi>
              :{' '}
              <b class="q" dir="ltr" data-readout="rho-direct">
                {rhoDirect.toFixed(3)}
              </b>
            </span>
            <span>
              {L.readoutDetour}{' '}
              <bdi dir="ltr">
                ρ/ρ<sub>c</sub>
              </bdi>
              :{' '}
              <b class="q" dir="ltr" data-readout="rho-detour">
                {rhoDetour.toFixed(3)}
              </b>
            </span>
            <span>
              {L.readoutCo2Ratio}:{' '}
              <b class="q" dir="ltr" data-readout="co2-ratio">
                {CO2_RATIO_280.toFixed(2)}
              </b>
            </span>
          </span>
        ) : (
          <span class="gas-readout">
            <span>
              {L.readoutFitL}:{' '}
              <b class="q" dir="ltr" data-readout="fit-l">
                {wFit.lKjMol.toFixed(2)} kJ/mol
              </b>
            </span>
            <span>
              {L.readoutFitErr}:{' '}
              <b class="q" dir="ltr" data-readout="fit-l-err">
                ±{wFit.lErrKjMol.toFixed(2)} kJ/mol
              </b>
            </span>
            <span>
              {L.readoutTBoil}:{' '}
              <b class="q" dir="ltr" data-readout="amb-tboil">
                {tBoilC.toFixed(1)} °C
              </b>
            </span>
            <span>
              {L.readoutPhaseF}:{' '}
              <b class="q" dir="ltr" data-readout="phase-f">
                {PHASE_F_BOILING}
              </b>
            </span>
          </span>
        )
      }
      controls={
        <>
          <div class="group" role="group" aria-label={L.modeGroup}>
            <Toggle
              label={L.modeCritical}
              on={params.mode === 'critical'}
              onChange={() => update({ mode: 'critical' }, true)}
            />
            <Toggle
              label={L.modeWater}
              on={params.mode === 'water'}
              onChange={() => update({ mode: 'water' }, true)}
            />
          </div>
          {params.mode === 'critical' ? (
            <>
              <Slider
                label={L.progressSlider}
                min={0}
                max={1}
                step={0.01}
                value={params.progress}
                format={(v) => v.toFixed(2)}
                onChange={(v) => {
                  if (playingRef.current) setPlay(false);
                  update({ progress: Math.round(v * 100) / 100 });
                }}
              />
              <div class="group">
                <button
                  type="button"
                  class={`toggle ${playing ? 'on' : ''}`}
                  aria-pressed={playing}
                  onClick={() => setPlay(!playing)}
                >
                  {playing ? L.pause : L.play}
                </button>
              </div>
            </>
          ) : (
            <>
              <div class="group" role="group" aria-label={L.windowGroup}>
                <Toggle
                  label={L.winFull}
                  on={params.window === 'full'}
                  onChange={() => update({ window: 'full' }, true)}
                />
                <Toggle
                  label={L.winNarrow}
                  on={params.window === 'narrow'}
                  onChange={() => update({ window: 'narrow' }, true)}
                />
                <Toggle
                  label={L.winLow}
                  on={params.window === 'low'}
                  onChange={() => update({ window: 'low' }, true)}
                />
              </div>
              <div class="group" role="group" aria-label={L.presetGroup}>
                {AMBIENT_PRESETS.map((pr) => (
                  <Toggle
                    key={pr.key}
                    label={L.presets[pr.key]}
                    on={Math.abs(params.ambientAtm - pr.atm) < 0.005}
                    onChange={() => update({ ambientAtm: pr.atm }, true)}
                  />
                ))}
              </div>
              <Slider
                label={L.ambientSlider}
                min={0.3}
                max={2.5}
                step={0.01}
                value={params.ambientAtm}
                format={(v) => `${v.toFixed(2)} atm`}
                onChange={(v) => update({ ambientAtm: Math.round(v * 100) / 100 })}
              />
            </>
          )}
        </>
      }
    />
  );
}

/* ------------------------------------------------------------------ drawing: Critical detour mode */

function drawCriticalView(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  par: Params,
  p: FrameInfo['palette'],
  narrow: boolean,
  lang: Lang,
  dir: 'ltr' | 'rtl',
): CriticalDragBoxes {
  const L = TEXT[lang];

  const leftOuter: Box = narrow ? { x: 0, y: 0, w, h: h * 0.52 } : { x: 0, y: 0, w: w * 0.52, h };
  const rightOuter: Box = narrow ? { x: 0, y: h * 0.52, w, h: h * 0.48 } : { x: w * 0.52, y: 0, w: w * 0.48, h };

  const leftBox = insetBox(leftOuter, { l: 54, r: 14, t: 26, b: 42 });
  const rightBox = insetBox(rightOuter, { l: 54, r: 14, t: 26, b: 42 });

  // ---- Left panel: Reduced P_r vs T_r
  const ptPlot = makePlot(
    leftBox,
    { min: 0.68, max: 1.15, label: L.tReducedAxis, ticks: [0.7, 0.8, 0.9, 1.0, 1.1], format: (v) => v.toFixed(1) },
    { min: 0, max: 1.55, label: L.pReducedAxis, ticks: [0, 0.5, 1.0, 1.5], format: (v) => v.toFixed(1) },
  );
  drawAxes(ctx, ptPlot, p, { dir });

  // Supercritical region shading (T_r > 1, P_r > 1)
  ctx.save();
  ctx.fillStyle = withAlpha(p.cold, 0.07);
  ctx.fillRect(
    ptPlot.px(1),
    leftBox.y,
    leftBox.x + leftBox.w - ptPlot.px(1),
    ptPlot.py(1) - leftBox.y,
  );
  ctx.restore();

  // van der Waals boiling curve ending at (1, 1)
  strokeClipped(
    ctx,
    leftBox,
    VDW_BOILING_REDUCED.map(([tR, pR]) => [ptPlot.px(tR), ptPlot.py(pR)]),
    p.ink,
    2.2,
  );

  // Real CO2 saturation data overlaid as small filled dots
  ctx.save();
  ctx.beginPath();
  ctx.rect(leftBox.x, leftBox.y, leftBox.w, leftBox.h);
  ctx.clip();
  for (const [tR, pR] of CO2_REDUCED_PTS) {
    drawDot(ctx, ptPlot.px(tR), ptPlot.py(pR), 2.8, p.paper, p.ink2, 1.3);
  }
  ctx.restore();

  // Hollow critical point circle at (1, 1)
  drawDot(ctx, ptPlot.px(1), ptPlot.py(1), 5.2, p.paper, p.ink, 2.2);

  // Direct red vertical path: (0.85, 0.25) -> (0.85, 1.25)
  strokeClipped(
    ctx,
    leftBox,
    [
      [ptPlot.px(0.85), ptPlot.py(0.25)],
      [ptPlot.px(0.85), ptPlot.py(1.25)],
    ],
    p.hot,
    2.4,
  );

  // Blue supercritical detour: (0.85, 0.25) -> (1.10, 0.25) -> (1.10, 1.25) -> (0.85, 1.25)
  strokeClipped(
    ctx,
    leftBox,
    [
      [ptPlot.px(0.85), ptPlot.py(0.25)],
      [ptPlot.px(1.1), ptPlot.py(0.25)],
      [ptPlot.px(1.1), ptPlot.py(1.25)],
      [ptPlot.px(0.85), ptPlot.py(1.25)],
    ],
    p.cold,
    2.4,
  );

  // Start (gas) & end (liquid) endpoint rings
  drawDot(ctx, ptPlot.px(0.85), ptPlot.py(0.25), 3.6, p.paper, p.ink, 1.6);
  drawDot(ctx, ptPlot.px(0.85), ptPlot.py(1.25), 3.6, p.paper, p.ink, 1.6);

  // Animated / draggable red & blue dots at current s
  const d0 = directPoint(par.progress);
  const d1 = detourPoint(par.progress);
  drawDot(ctx, ptPlot.px(d0.tR), ptPlot.py(d0.pR), 6, p.hot, p.paper, 1.8);
  drawDot(ctx, ptPlot.px(d1.tR), ptPlot.py(d1.pR), 6, p.cold, p.paper, 1.8);

  // Left legend above plot
  const lgY = leftBox.y - 12;
  drawLineLegend(ctx, leftBox.x + 2, lgY, p.ink, L.vdwLegend, p.fontUi, dir);
  drawLineLegend(ctx, leftBox.x + Math.min(106, leftBox.w * 0.48), lgY, p.ink2, L.co2Legend, p.fontUi, dir, {
    dotOnly: true,
    hollow: true,
  });

  // ---- Right panel: Reduced density rho/rho_c vs s
  const rhoPlot = makePlot(
    rightBox,
    { min: 0, max: 1, label: L.sAxis, ticks: [0, 0.25, 0.5, 0.75, 1], format: (v) => v.toFixed(2) },
    { min: 0, max: 2.15, label: L.rhoAxis, ticks: [0, 0.5, 1.0, 1.5, 2.0], format: (v) => v.toFixed(1) },
  );
  drawAxes(ctx, rhoPlot, p, { dir });

  // Vertical dotted line at current s
  strokeClipped(
    ctx,
    rightBox,
    [
      [rhoPlot.px(par.progress), rightBox.y],
      [rhoPlot.px(par.progress), rightBox.y + rightBox.h],
    ],
    p.ink3,
    1.2,
    [3, 3],
  );

  // Direct path density (red) with first-order vertical jump at S_CROSS
  strokeClipped(
    ctx,
    rightBox,
    PATH_PROFILES.directGas.map(([s, rho]) => [rhoPlot.px(s), rhoPlot.py(rho)]),
    p.hot,
    2.4,
  );
  strokeClipped(
    ctx,
    rightBox,
    PATH_PROFILES.directLiq.map(([s, rho]) => [rhoPlot.px(s), rhoPlot.py(rho)]),
    p.hot,
    2.4,
  );
  // Dotted vertical jump indicator
  strokeClipped(
    ctx,
    rightBox,
    [
      [rhoPlot.px(S_CROSS), rhoPlot.py(PATH_PROFILES.rhoGasJump)],
      [rhoPlot.px(S_CROSS), rhoPlot.py(PATH_PROFILES.rhoLiqJump)],
    ],
    p.hot,
    1.5,
    [3, 3],
  );
  drawDot(ctx, rhoPlot.px(S_CROSS), rhoPlot.py(PATH_PROFILES.rhoGasJump), 3.3, p.paper, p.hot, 1.5);
  drawDot(ctx, rhoPlot.px(S_CROSS), rhoPlot.py(PATH_PROFILES.rhoLiqJump), 3.3, p.paper, p.hot, 1.5);

  // Detour path density (blue continuous)
  strokeClipped(
    ctx,
    rightBox,
    PATH_PROFILES.detour.map(([s, rho]) => [rhoPlot.px(s), rhoPlot.py(rho)]),
    p.cold,
    2.4,
  );

  // Current s markers on density curves
  const rho0 = reducedDensity(d0.pR, d0.tR);
  const rho1 = reducedDensity(d1.pR, d1.tR);
  drawDot(ctx, rhoPlot.px(par.progress), rhoPlot.py(rho0), 5.6, p.hot, p.paper, 1.8);
  drawDot(ctx, rhoPlot.px(par.progress), rhoPlot.py(rho1), 5.6, p.cold, p.paper, 1.8);

  // Right legend above plot
  const rLgY = rightBox.y - 12;
  drawLineLegend(ctx, rightBox.x + 2, rLgY, p.hot, L.directLegend, p.fontUi, dir);
  drawLineLegend(ctx, rightBox.x + Math.min(92, rightBox.w * 0.44), rLgY, p.cold, L.detourLegend, p.fontUi, dir);

  return { ptPlot, rhoPlot };
}

/* ------------------------------------------------------------------ drawing: Water & Clausius-Clapeyron mode */

function drawWaterView(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  par: Params,
  p: FrameInfo['palette'],
  narrow: boolean,
  lang: Lang,
  dir: 'ltr' | 'rtl',
) {
  const L = TEXT[lang];

  const leftOuter: Box = narrow ? { x: 0, y: 0, w, h: h * 0.5 } : { x: 0, y: 0, w: w * 0.52, h };
  const rightOuter: Box = narrow ? { x: 0, y: h * 0.5, w, h: h * 0.5 } : { x: w * 0.52, y: 0, w: w * 0.48, h };

  // ---- Left panel: Real water phase diagram (log10 P vs T)
  const leftBox = insetBox(leftOuter, { l: 56, r: 14, t: 24, b: 42 });
  const wPlot = makePlot(
    leftBox,
    { min: 200, max: 680, label: L.tAxisK, ticks: [200, 300, 400, 500, 600], format: (v) => String(Math.round(v)) },
    { min: 0.1, max: 5e8, scale: 'log', label: L.pAxisPa, ticks: [1e-1, 1e1, 1e3, 1e5, 1e7] },
  );
  drawAxes(ctx, wPlot, p, { dir });

  // Sublimation curve (grey)
  strokeClipped(
    ctx,
    leftBox,
    WATER_PHASE_BOUNDARIES.sublimation.map((pt) => [wPlot.px(pt.t), wPlot.py(pt.p)]),
    p.ink2,
    2.2,
  );
  // Melting curve (blue, left-leaning!)
  strokeClipped(
    ctx,
    leftBox,
    WATER_PHASE_BOUNDARIES.melting.map((pt) => [wPlot.px(pt.t), wPlot.py(pt.p)]),
    p.cold,
    2.4,
  );
  // Real vaporization curve (red)
  strokeClipped(
    ctx,
    leftBox,
    WATER_PHASE_BOUNDARIES.vaporization.map((pt) => [wPlot.px(pt.t), wPlot.py(pt.p)]),
    p.hot,
    2.5,
  );
  // Dashed red van der Waals boiling curve for water (showing 15x error at 100 C)
  strokeClipped(
    ctx,
    leftBox,
    WATER_VDW_CURVE.map(([tK, pPa]) => [wPlot.px(tK), wPlot.py(pPa)]),
    withAlpha(p.hot, 0.72),
    1.7,
    [5, 4],
  );

  // Horizontal ambient pressure line + boiling point marker
  const pAmbPa = par.ambientAtm * ATM_PA;
  const tBoilK = waterBoilingTempK(pAmbPa);
  const yAmb = wPlot.py(pAmbPa);
  const xBoil = wPlot.px(tBoilK);
  strokeClipped(
    ctx,
    leftBox,
    [
      [leftBox.x, yAmb],
      [leftBox.x + leftBox.w, yAmb],
    ],
    p.work,
    1.5,
    [5, 4],
  );
  strokeClipped(
    ctx,
    leftBox,
    [
      [xBoil, yAmb],
      [xBoil, leftBox.y + leftBox.h],
    ],
    p.work,
    1.3,
    [3, 3],
  );
  drawDot(ctx, xBoil, yAmb, 5, p.work, p.paper, 1.6);

  // Triple point (solid black dot) & Critical point (hollow red circle)
  drawDot(ctx, wPlot.px(T_TRIPLE), wPlot.py(P_TRIPLE), 4.6, p.ink, p.paper, 1.2);
  drawDot(ctx, wPlot.px(WATER_CRITICAL.tC), wPlot.py(WATER_CRITICAL.pC), 5.2, p.paper, p.hot, 2.2);

  // Region labels (s, l, g) & vdW annotation
  ctx.save();
  ctx.font = `600 11px ${p.fontUi}`;
  ctx.direction = dir;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = p.ink2;
  ctx.fillText(L.solidLbl, wPlot.px(232), wPlot.py(4e5));
  ctx.fillStyle = p.cold;
  ctx.fillText(L.liquidLbl, wPlot.px(415), wPlot.py(6e7));
  ctx.fillStyle = p.ink2;
  ctx.fillText(L.gasLbl, wPlot.px(520), wPlot.py(40));
  ctx.fillStyle = p.hot;
  ctx.font = `500 10.5px ${p.fontUi}`;
  ctx.fillText(L.vdwWaterLbl, wPlot.px(385), wPlot.py(6.5e6));
  ctx.fillStyle = p.ink;
  ctx.fillText(L.tripleLbl, wPlot.px(320), wPlot.py(180));
  ctx.restore();

  // ---- Right panel: Clausius-Clapeyron plot (upper 68%) + Residual strip (lower 32%)
  const splitY = rightOuter.y + rightOuter.h * 0.67;
  const ccBox = insetBox(
    { x: rightOuter.x, y: rightOuter.y, w: rightOuter.w, h: splitY - rightOuter.y },
    { l: 54, r: 14, t: 22, b: 8 },
  );
  const resBox = insetBox(
    { x: rightOuter.x, y: splitY, w: rightOuter.w, h: rightOuter.y + rightOuter.h - splitY },
    { l: 54, r: 14, t: 6, b: 42 },
  );

  const xMin = 2.3;
  const xMax = 3.7;
  const xTicks = [2.4, 2.7, 3.0, 3.3, 3.6];

  const ccPlot = makePlot(
    ccBox,
    { min: xMin, max: xMax, ticks: xTicks, format: () => '' },
    { min: 6.2, max: 13.5, label: L.lnPAxis, ticks: [7, 9, 11, 13], format: (v) => String(Math.round(v)) },
  );
  drawAxes(ctx, ccPlot, p, { dir });

  const wFit = WATER_FITS[par.window];
  const { tMin, tMax } = FIT_RANGES[par.window];
  const invTLo = 1000 / tMax;
  const invTHi = 1000 / tMin;

  // Shaded active fit window in both upper plot and residual strip
  ctx.save();
  ctx.fillStyle = withAlpha(p.accent, 0.11);
  ctx.fillRect(ccPlot.px(invTLo), ccBox.y, ccPlot.px(invTHi) - ccPlot.px(invTLo), ccBox.h);
  ctx.fillRect(ccPlot.px(invTLo), resBox.y, ccPlot.px(invTHi) - ccPlot.px(invTLo), resBox.h);
  ctx.restore();

  // Fitted straight line: extrapolated dashed across whole axis, solid inside window
  const lnFitAt = (invT1000: number) => Math.log(wFit.fit.pressure(1000 / invT1000));
  strokeClipped(
    ctx,
    ccBox,
    [
      [ccPlot.px(xMin), ccPlot.py(lnFitAt(xMin))],
      [ccPlot.px(xMax), ccPlot.py(lnFitAt(xMax))],
    ],
    withAlpha(p.accent, 0.55),
    1.5,
    [5, 4],
  );
  strokeClipped(
    ctx,
    ccBox,
    [
      [ccPlot.px(invTLo), ccPlot.py(lnFitAt(invTLo))],
      [ccPlot.px(invTHi), ccPlot.py(lnFitAt(invTHi))],
    ],
    p.accent,
    2.4,
  );

  // WATER_SATURATION_DATA points (filled inside window, hollow outside)
  ctx.save();
  ctx.beginPath();
  ctx.rect(ccBox.x, ccBox.y, ccBox.w, ccBox.h);
  ctx.clip();
  for (const pt of WATER_SATURATION_DATA) {
    const inWin = pt.t >= tMin - 1e-6 && pt.t <= tMax + 1e-6;
    const sx = ccPlot.px(1000 / pt.t);
    const sy = ccPlot.py(Math.log(pt.p));
    if (inWin) drawDot(ctx, sx, sy, 3.1, p.ink, p.paper, 0.9);
    else drawDot(ctx, sx, sy, 2.6, p.paper, p.ink3, 1.2);
  }
  ctx.restore();

  // ---- Lower strip: Residuals ln(P_data) - ln(P_fit)
  const maxAbsRes = Math.max(0.002, ...wFit.fit.residuals.map((r) => Math.abs(r)));
  const rStep = maxAbsRes < 0.015 ? 0.005 : 0.01;
  const rLim = Math.ceil((maxAbsRes * 1.3) / rStep) * rStep;
  const rFmt = (v: number) => (Math.abs(v) < 1e-9 ? '0' : rLim < 0.02 ? v.toFixed(3) : v.toFixed(2));
  const resPlot = makePlot(
    resBox,
    { min: xMin, max: xMax, ticks: xTicks, label: L.invTAxis, format: (v) => v.toFixed(1) },
    { min: -rLim, max: rLim, label: L.residAxis, ticks: [-rLim, 0, rLim], format: rFmt },
  );
  drawAxes(ctx, resPlot, p, { dir });

  // Zero reference line
  strokeClipped(
    ctx,
    resBox,
    [
      [resBox.x, resPlot.py(0)],
      [resBox.x + resBox.w, resPlot.py(0)],
    ],
    p.ink3,
    1.1,
    [3, 3],
  );

  // Curved residuals inside the active fit window
  const resPts: [number, number][] = wFit.subset.map((pt, idx) => [
    resPlot.px(1000 / pt.t),
    resPlot.py(wFit.fit.residuals[idx]),
  ]);
  strokeClipped(ctx, resBox, resPts, p.accent, 1.8);
  ctx.save();
  ctx.beginPath();
  ctx.rect(resBox.x, resBox.y, resBox.w, resBox.h);
  ctx.clip();
  for (const [sx, sy] of resPts) {
    drawDot(ctx, sx, sy, 2.7, p.accent, p.paper, 0.8);
  }
  ctx.restore();
}
