/**
 * Maxwell equal-area construction & lever rule (lesson 14.1, figure 14.1a).
 *
 * Mode 'maxwell':
 *   Left panel: reduced P_r vs v_r isotherm with grey dashed binodal dome, orange dotted spinodal
 *   dome, van der Waals loop, spinodal dots, red horizontal tie-line at P_test, and blue/red
 *   shaded lower/upper lobes. Above T_r >= 1, shows the smooth supercritical isotherm and marks (1, 1).
 *   Right panel: reduced chemical potential mu_r = mu / (P_c v_c) vs P_r tracing the swallowtail
 *   loop that doubles back at the two spinodal cusps and self-intersects at P_sat, with a vertical
 *   drop-line at P_test highlighting mu_l != mu_g when pOffset != 0.
 *
 * Mode 'lever':
 *   Left: P_r-v_r equilibrium isotherm with dashed loop, flat coexistence tie-line, and state dot.
 *   Middle: scaled cylinder with piston showing liquid height x_l v_l under vapour height x_g v_g.
 *   Right: side-by-side stacked bars comparing particle fractions (x_l, x_g) vs volume fractions.
 *
 * Physics comes exclusively from ../physics/phases and ../physics/gases.
 */

import { useEffect, useRef, useState } from 'preact/hooks';
import type { Lang } from '../i18n';
import { Z_CRITICAL } from '../physics/gases';
import {
  isothermVolumesReduced,
  leverRule,
  lobeAreasReduced,
  maxwellConstructionReduced,
  spinodalVolumesReduced,
  vdwChemicalPotentialReduced,
  vdwPressureReduced,
} from '../physics/phases';
import { subscribeSteps } from '../ui/steps';
import { useFigureCanvas, type FrameInfo } from './core/canvas';
import { withAlpha } from './core/ink';
import { drawAxes, insetBox, makePlot, type Box, type Plot } from './core/plot';
import SimShell, { Slider, Toggle } from './core/SimShell';
import { useNarrow } from './core/useNarrow';

export type MaxwellMode = 'maxwell' | 'lever';

export interface MaxwellLoopProps {
  id?: string;
  lang?: Lang;
  mode?: MaxwellMode;
  /** Reduced temperature T / T_c in [0.75, 1.05]; default 0.9207 (CO2 at 280 K). */
  tR?: number;
  /** Fractional offset of test pressure from P_sat toward P_max (+) or P_min (-), in [-0.6, 0.6]. */
  pOffset?: number;
  /** Gas particle fraction x_g in [0, 1] along the coexistence tie-line in 'lever' mode. */
  vFrac?: number;
}

interface Params {
  mode: MaxwellMode;
  tR: number;
  pOffset: number;
  vFrac: number;
}

const lri = (s: string) => '\u2066' + s + '\u2069';

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const cleanZero = (v: number, eps = 1e-7) => (Math.abs(v) < eps ? 0 : v);

const SUBCRITICAL_MAX = 0.9995;
const LEVER_T_MAX = 0.985;
const T_MIN = 0.75;
const T_MAX = 1.05;
const DEFAULT_TR = 0.9207;

/* ------------------------------------------------------------------ precomputed domes (module scope) */

interface DomeCurves {
  binodal: [number, number][];
  spinodal: [number, number][];
}

const DOMES: DomeCurves = (() => {
  const n = 90;
  const tMin = 0.72;
  const binL: [number, number][] = [];
  const binR: [number, number][] = [];
  const spiL: [number, number][] = [];
  const spiR: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    // Cluster points near T_r = 1 so the crest of the dome is smooth.
    const u = i / (n - 1);
    const tR = tMin + (0.9995 - tMin) * (1 - (1 - u) * (1 - u));
    const c = maxwellConstructionReduced(tR);
    binL.push([c.vLiq, c.pSat]);
    binR.push([c.vGas, c.pSat]);
    const s = spinodalVolumesReduced(tR);
    spiL.push([s.vMin, vdwPressureReduced(s.vMin, tR)]);
    spiR.push([s.vMax, vdwPressureReduced(s.vMax, tR)]);
  }
  const binodal: [number, number][] = [...binL, [1, 1], ...binR.reverse()];
  const spinodal: [number, number][] = [...spiL, [1, 1], ...spiR.reverse()];
  return { binodal, spinodal };
})();

/* ------------------------------------------------------------------ localized text */

const TEXT = {
  en: {
    label: 'Live figure: van der Waals isotherm, Maxwell equal-area construction, chemical potential swallowtail, and lever rule.',
    keys: 'Keys: up and down arrows change T/T_c, left and right arrows adjust pressure offset or gas fraction, Enter snaps to saturation.',
    modeGroup: 'View mode',
    modeMaxwell: 'Maxwell construction',
    modeLever: 'Lever rule',
    tSlider: 'Reduced temperature T / T_c',
    pOffsetSlider: 'Test pressure offset',
    snapBtn: 'Snap to P_sat',
    xGasSlider: 'Gas fraction x_g',
    vAxis: 'Reduced volume v / v_c',
    pAxis: 'Reduced pressure P / P_c',
    muAxis: 'Chemical potential μ / (P_c v_c)',
    binodal: 'Binodal',
    spinodal: 'Spinodal',
    supercritical: 'Supercritical fluid',
    criticalPt: 'Critical point (1, 1)',
    pSatTag: 'P_sat',
    pTestTag: 'P_test',
    liquid: 'Liquid',
    vapour: 'Vapour',
    cylinderTitle: 'Container',
    particlesBar: 'Particles',
    volumeBar: 'Volume',
    readoutPSat: 'P_sat / P_c',
    readoutVLiq: 'v_ℓ / v_c',
    readoutVGas: 'v_g / v_c',
    readoutLobe: '(A_upper − A_lower)/(P_c v_c)',
    readoutMu: '(μ_ℓ − μ_g)/(k_B T)',
    readoutLatent: 'L / (k_B T)',
    readoutXLiq: 'x_ℓ',
    readoutXGas: 'x_g',
    readoutVFracLiq: 'V_ℓ / V',
    readoutVFracGas: 'V_g / V',
    describe: (p: Params) =>
      p.mode === 'maxwell'
        ? `Maxwell construction view at T/T_c = ${p.tR.toFixed(4)}, test pressure offset ${p.pOffset.toFixed(2)}.`
        : `Lever rule view at T/T_c = ${Math.min(LEVER_T_MAX, p.tR).toFixed(4)}, gas fraction x_g = ${p.vFrac.toFixed(2)}.`,
  },
  he: {
    label: 'איור חי: איזותרמת ואן דר ואלס, בניית מקסוול, לולאת הפוטנציאל הכימי וכלל המנוף.',
    keys: `במקלדת: חיצי מעלה ומטה משנים את ${lri('T / T_c')}, חיצי ימין ושמאל משנים את הלחץ או שבר האדים, אנטר מצמיד ללחץ הרוויה.`,
    modeGroup: 'מצב תצוגה',
    modeMaxwell: 'בניית מקסוול',
    modeLever: 'כלל המנוף',
    tSlider: `טמפרטורה מצומצמת ${lri('T / T_c')}`,
    pOffsetSlider: `הסטת לחץ מ-${lri('P_sat')}`,
    snapBtn: `הצמדה ל-${lri('P_sat')}`,
    xGasSlider: `שבר אדים ${lri('x_g')}`,
    vAxis: `נפח מצומצם ${lri('v / v_c')}`,
    pAxis: `לחץ מצומצם ${lri('P / P_c')}`,
    muAxis: `פוטנציאל כימי ${lri('μ / (P_c v_c)')}`,
    binodal: 'בינודל',
    spinodal: 'ספינודל',
    supercritical: 'זורם על-קריטי',
    criticalPt: `נקודה קריטית ${lri('(1, 1)')}`,
    pSatTag: lri('P_sat'),
    pTestTag: lri('P_test'),
    liquid: 'נוזל',
    vapour: 'אדים',
    cylinderTitle: 'מכל ובוכנה',
    particlesBar: 'חלקיקים',
    volumeBar: 'נפח',
    readoutPSat: 'לחץ רוויה',
    readoutVLiq: 'נפח נוזל',
    readoutVGas: 'נפח אדים',
    readoutLobe: 'הפרש שטחי אונות',
    readoutMu: 'הפרש פוטנציאל כימי',
    readoutLatent: 'חום כמוס',
    readoutXLiq: 'שבר נוזל',
    readoutXGas: 'שבר אדים',
    readoutVFracLiq: 'שבר נפח נוזל',
    readoutVFracGas: 'שבר נפח אדים',
    describe: (p: Params) =>
      p.mode === 'maxwell'
        ? `מצב בניית מקסוול ב-${lri(`T/T_c = ${p.tR.toFixed(4)}`)}, הסטת לחץ ${lri(p.pOffset.toFixed(2))}.`
        : `מצב כלל המנוף ב-${lri(`T/T_c = ${Math.min(LEVER_T_MAX, p.tR).toFixed(4)}`)}, שבר אדים ${lri(`x_g = ${p.vFrac.toFixed(2)}`)}.`,
  },
} satisfies Record<Lang, unknown>;

/* ------------------------------------------------------------------ physics state snapshot */

interface MaxwellState {
  subcritical: boolean;
  tR: number;
  pSat: number;
  vLiq: number;
  vGas: number;
  vMin: number;
  vMax: number;
  pMin: number;
  pMax: number;
  pTest: number;
  lobeLower: number;
  lobeUpper: number;
  lobeDiff: number;
  vTestLiq: number;
  vTestMid: number;
  vTestGas: number;
  muTestLiq: number;
  muTestGas: number;
  muDiffOverKt: number;
  latentOverKt: number;
}

function computeMaxwellState(tR: number, pOffset: number): MaxwellState {
  if (tR >= SUBCRITICAL_MAX) {
    return {
      subcritical: false,
      tR,
      pSat: NaN,
      vLiq: NaN,
      vGas: NaN,
      vMin: NaN,
      vMax: NaN,
      pMin: NaN,
      pMax: NaN,
      pTest: NaN,
      lobeLower: NaN,
      lobeUpper: NaN,
      lobeDiff: NaN,
      vTestLiq: NaN,
      vTestMid: NaN,
      vTestGas: NaN,
      muTestLiq: NaN,
      muTestGas: NaN,
      muDiffOverKt: NaN,
      latentOverKt: NaN,
    };
  }
  const { pSat, vLiq, vGas } = maxwellConstructionReduced(tR);
  const { vMin, vMax } = spinodalVolumesReduced(tR);
  const pMin = vdwPressureReduced(vMin, tR);
  const pMax = vdwPressureReduced(vMax, tR);
  // Keep pTest strictly positive and inside (pMin, pMax) so all three roots exist.
  const pMinEff = Math.max(pMin, 0.01 * pSat);
  const pTest =
    pOffset >= 0 ? pSat + pOffset * (pMax - pSat) : pSat + pOffset * (pSat - pMinEff);

  const lobe = lobeAreasReduced(pTest, tR);
  const muTestLiq = vdwChemicalPotentialReduced(lobe.vLiq, tR);
  const muTestGas = vdwChemicalPotentialReduced(lobe.vGas, tR);
  // mu / (k_B T) = (Z_c / T_r) * mu_r because P_c v_c / (k_B T_c) = Z_c = 3/8.
  const muDiffOverKt = (Z_CRITICAL / tR) * (muTestLiq - muTestGas);
  // L / (k_B T) = ln((v_g - b) / (v_l - b)) = ln((3 v_r,g - 1) / (3 v_r,l - 1))
  const latentOverKt = Math.log((3 * vGas - 1) / (3 * vLiq - 1));

  return {
    subcritical: true,
    tR,
    pSat,
    vLiq,
    vGas,
    vMin,
    vMax,
    pMin,
    pMax,
    pTest,
    lobeLower: lobe.lower,
    lobeUpper: lobe.upper,
    lobeDiff: lobe.upper - lobe.lower,
    vTestLiq: lobe.vLiq,
    vTestMid: lobe.vMid,
    vTestGas: lobe.vGas,
    muTestLiq,
    muTestGas,
    muDiffOverKt,
    latentOverKt,
  };
}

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

function drawLegendItem(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  color: string,
  label: string,
  font: string,
  dir: 'ltr' | 'rtl',
  kind: 'dash' | 'dot' | 'circle' | 'square',
  textColor?: string,
) {
  ctx.save();
  if (kind === 'dash' || kind === 'dot') {
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.setLineDash(kind === 'dash' ? [5, 3] : [2, 2.5]);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + 14, y);
    ctx.stroke();
    ctx.setLineDash([]);
  } else if (kind === 'circle') {
    drawDot(ctx, x + 6, y, 3.8, color);
  } else {
    ctx.fillStyle = color;
    ctx.fillRect(x + 2, y - 4.5, 9, 9);
  }
  ctx.font = `600 11px ${font}`;
  ctx.fillStyle = textColor ?? color;
  ctx.direction = dir;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, x + 18, y);
  ctx.restore();
}

function drawPvIsotherm(
  ctx: CanvasRenderingContext2D,
  plot: Plot,
  tR: number,
  color: string,
  width: number,
  dash: number[] = [],
  vStartOverride?: number,
  vEndOverride?: number,
) {
  const vLo = Math.max(0.355, vStartOverride ?? plot.x.min);
  const vHi = vEndOverride ?? plot.x.max;
  if (!(vHi > vLo)) return;
  const n = 220;
  const pts: [number, number][] = [];
  for (let i = 0; i <= n; i++) {
    // Log-like concentration near vLo so the steep liquid wall is crisp.
    const u = i / n;
    const v = vLo + (vHi - vLo) * (0.3 * u + 0.7 * u * u);
    const pr = vdwPressureReduced(v, tR);
    if (pr < plot.y.min - 3 || pr > plot.y.max + 3) {
      pts.push([NaN, NaN]);
    } else {
      pts.push([plot.px(v), plot.py(pr)]);
    }
  }
  strokeClipped(ctx, plot.box, pts, color, width, dash);
}

/* ------------------------------------------------------------------ component */

const fromProps = (p: MaxwellLoopProps): Params => ({
  mode: p.mode === 'lever' ? 'lever' : 'maxwell',
  tR: clamp(typeof p.tR === 'number' && Number.isFinite(p.tR) ? p.tR : DEFAULT_TR, T_MIN, T_MAX),
  pOffset: clamp(typeof p.pOffset === 'number' && Number.isFinite(p.pOffset) ? p.pOffset : 0, -0.6, 0.6),
  vFrac: clamp(typeof p.vFrac === 'number' && Number.isFinite(p.vFrac) ? p.vFrac : 0.5, 0, 1),
});

export default function MaxwellLoop(props: MaxwellLoopProps) {
  const figId = props.id ?? 'fig-14-1a';
  const lang: Lang = props.lang ?? 'en';
  const dir = lang === 'he' ? 'rtl' : 'ltr';
  const L = TEXT[lang];
  const narrow = useNarrow();

  const [params, setParams] = useState<Params>(() => fromProps(props));
  const P = useRef(params);
  const [live, setLive] = useState('');
  const invalidateRef = useRef(() => {});

  const update = (patch: Partial<Params>, announce = false) => {
    const cur = P.current;
    const next: Params = {
      mode: patch.mode ?? cur.mode,
      tR: clamp(patch.tR ?? cur.tR, T_MIN, T_MAX),
      pOffset: clamp(patch.pOffset ?? cur.pOffset, -0.6, 0.6),
      vFrac: clamp(patch.vFrac ?? cur.vFrac, 0, 1),
    };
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
        update(
          {
            mode: st.mode === 'lever' || st.mode === 'maxwell' ? st.mode : cur.mode,
            tR: num(st.tR, cur.tR),
            pOffset: num(st.pOffset, cur.pOffset),
            vFrac: num(st.vFrac, cur.vFrac),
          },
          true,
        );
      }),
    [figId],
  );

  const draw = ({ ctx, view, palette: p }: FrameInfo) => {
    const par = P.current;
    if (par.mode === 'maxwell') {
      drawMaxwellView(ctx, view.w, view.h, par, p, narrow, lang, dir);
    } else {
      drawLeverView(ctx, view.w, view.h, par, p, narrow, lang, dir);
    }
  };

  const { canvasRef, invalidate } = useFigureCanvas(draw, { worldWidth: 2, worldHeight: 1, animate: false });
  invalidateRef.current = invalidate;

  // Redraw when narrow breakpoint toggles.
  useEffect(() => {
    invalidate();
  }, [narrow, lang]);

  const onKeyDown = (e: KeyboardEvent) => {
    const cur = P.current;
    if (e.key === 'ArrowUp') {
      const hi = cur.mode === 'lever' ? LEVER_T_MAX : T_MAX;
      update({ tR: Math.round(clamp(cur.tR + 0.01, T_MIN, hi) * 1000) / 1000 }, true);
    } else if (e.key === 'ArrowDown') {
      update({ tR: Math.round(clamp(cur.tR - 0.01, T_MIN, T_MAX) * 1000) / 1000 }, true);
    } else if (e.key === 'ArrowRight') {
      if (cur.mode === 'maxwell') update({ pOffset: Math.round(clamp(cur.pOffset + 0.04, -0.6, 0.6) * 100) / 100 }, true);
      else update({ vFrac: Math.round(clamp(cur.vFrac + 0.02, 0, 1) * 100) / 100 }, true);
    } else if (e.key === 'ArrowLeft') {
      if (cur.mode === 'maxwell') update({ pOffset: Math.round(clamp(cur.pOffset - 0.04, -0.6, 0.6) * 100) / 100 }, true);
      else update({ vFrac: Math.round(clamp(cur.vFrac - 0.02, 0, 1) * 100) / 100 }, true);
    } else if (e.key === 'Enter') {
      if (cur.mode === 'maxwell') update({ pOffset: 0 }, true);
      else update({ vFrac: 0.5 }, true);
    } else {
      return;
    }
    e.preventDefault();
  };

  const effLeverTR = clamp(params.tR, T_MIN, LEVER_T_MAX);
  const mx = computeMaxwellState(params.mode === 'maxwell' ? params.tR : effLeverTR, params.pOffset);
  const vMix = mx.subcritical ? mx.vLiq + params.vFrac * (mx.vGas - mx.vLiq) : 1;
  const lever = mx.subcritical ? leverRule(vMix, mx.vLiq, mx.vGas) : { xLiq: 0.5, xGas: 0.5 };
  const volFracLiq = mx.subcritical ? (lever.xLiq * mx.vLiq) / vMix : 0.5;
  const volFracGas = mx.subcritical ? (lever.xGas * mx.vGas) / vMix : 0.5;

  const aspect =
    params.mode === 'maxwell' ? (narrow ? 0.72 : 1.95) : narrow ? 0.72 : 2.1;

  const fmtSigned = (v: number) => {
    const c = cleanZero(v);
    const digits = c !== 0 && Math.abs(c) < 5e-4 ? 4 : 3;
    return (c > 0 ? '+' : '') + c.toFixed(digits);
  };

  return (
    <SimShell
      fig={figId}
      lang={lang}
      label={`${L.label} ${L.describe(params)} ${L.keys}`}
      canvasRef={canvasRef}
      aspect={aspect}
      live={live}
      onReset={() => update(fromProps(props), true)}
      onKeyDown={onKeyDown}
      readout={
        params.mode === 'maxwell' ? (
          <span class="gas-readout">
            <span>
              {lang === 'he' ? `${L.readoutPSat} ` : ''}
              <bdi dir="ltr">
                P<sub>sat</sub>/P<sub>c</sub>
              </bdi>
              :{' '}
              <b class="q" dir="ltr" data-readout="p-sat">
                {mx.subcritical ? mx.pSat.toFixed(3) : '—'}
              </b>
            </span>
            <span>
              {lang === 'he' ? `${L.readoutVLiq} ` : ''}
              <bdi dir="ltr">
                v<sub>ℓ</sub>/v<sub>c</sub>
              </bdi>
              :{' '}
              <b class="q" dir="ltr" data-readout="v-liq">
                {mx.subcritical ? mx.vLiq.toFixed(3) : '—'}
              </b>
            </span>
            <span>
              {lang === 'he' ? `${L.readoutVGas} ` : ''}
              <bdi dir="ltr">
                v<sub>g</sub>/v<sub>c</sub>
              </bdi>
              :{' '}
              <b class="q" dir="ltr" data-readout="v-gas">
                {mx.subcritical ? mx.vGas.toFixed(3) : '—'}
              </b>
            </span>
            <span>
              {lang === 'he' ? `${L.readoutLobe} ` : ''}
              <bdi dir="ltr">
                (A<sub>+</sub> − A<sub>−</sub>)/(P<sub>c</sub>v<sub>c</sub>)
              </bdi>
              :{' '}
              <b class="q" dir="ltr" data-readout="lobe-diff">
                {mx.subcritical ? fmtSigned(mx.lobeDiff) : '—'}
              </b>
            </span>
            <span>
              {lang === 'he' ? `${L.readoutMu} ` : ''}
              <bdi dir="ltr">
                (μ<sub>ℓ</sub> − μ<sub>g</sub>)/(k<sub>B</sub>T)
              </bdi>
              :{' '}
              <b class="q" dir="ltr" data-readout="mu-diff">
                {mx.subcritical ? fmtSigned(mx.muDiffOverKt) : '—'}
              </b>
            </span>
            <span>
              {lang === 'he' ? `${L.readoutLatent} ` : ''}
              <bdi dir="ltr">
                L/(k<sub>B</sub>T)
              </bdi>
              :{' '}
              <b class="q" dir="ltr" data-readout="latent-heat">
                {mx.subcritical ? mx.latentOverKt.toFixed(3) : '—'}
              </b>
            </span>
          </span>
        ) : (
          <span class="gas-readout">
            <span>
              {lang === 'he' ? `${L.readoutPSat} ` : ''}
              <bdi dir="ltr">
                P<sub>sat</sub>/P<sub>c</sub>
              </bdi>
              :{' '}
              <b class="q" dir="ltr" data-readout="p-sat">
                {mx.pSat.toFixed(3)}
              </b>
            </span>
            <span>
              {lang === 'he' ? `${L.readoutXLiq} ` : ''}
              <bdi dir="ltr">
                x<sub>ℓ</sub>
              </bdi>
              :{' '}
              <b class="q" dir="ltr" data-readout="x-liq">
                {lever.xLiq.toFixed(2)}
              </b>
            </span>
            <span>
              {lang === 'he' ? `${L.readoutXGas} ` : ''}
              <bdi dir="ltr">
                x<sub>g</sub>
              </bdi>
              :{' '}
              <b class="q" dir="ltr" data-readout="x-gas">
                {lever.xGas.toFixed(2)}
              </b>
            </span>
            <span>
              {lang === 'he' ? `${L.readoutVFracLiq} ` : ''}
              <bdi dir="ltr">
                V<sub>ℓ</sub>/V
              </bdi>
              :{' '}
              <b class="q" dir="ltr" data-readout="vol-frac-liq">
                {volFracLiq.toFixed(3)}
              </b>
            </span>
            <span>
              {lang === 'he' ? `${L.readoutVFracGas} ` : ''}
              <bdi dir="ltr">
                V<sub>g</sub>/V
              </bdi>
              :{' '}
              <b class="q" dir="ltr" data-readout="vol-frac-gas">
                {volFracGas.toFixed(3)}
              </b>
            </span>
          </span>
        )
      }
      controls={
        <>
          <div class="group" role="group" aria-label={L.modeGroup}>
            <Toggle
              label={L.modeMaxwell}
              on={params.mode === 'maxwell'}
              onChange={() => update({ mode: 'maxwell' }, true)}
            />
            <Toggle
              label={L.modeLever}
              on={params.mode === 'lever'}
              onChange={() => update({ mode: 'lever', tR: Math.min(params.tR, LEVER_T_MAX) }, true)}
            />
          </div>
          {params.mode === 'maxwell' ? (
            <>
              <Slider
                label={L.tSlider}
                min={T_MIN}
                max={T_MAX}
                step={0.005}
                value={params.tR}
                format={(v) => v.toFixed(3)}
                onChange={(v) => update({ tR: Math.round(v * 1000) / 1000 })}
              />
              <Slider
                label={L.pOffsetSlider}
                min={-0.6}
                max={0.6}
                step={0.02}
                value={params.pOffset}
                disabled={!mx.subcritical}
                format={(v) => (Math.abs(v) < 1e-6 ? '0.00' : (v > 0 ? '+' : '') + v.toFixed(2))}
                onChange={(v) => update({ pOffset: Math.round(v * 100) / 100 })}
              />
              <div class="group">
                <button
                  type="button"
                  class="toggle"
                  disabled={!mx.subcritical || Math.abs(params.pOffset) < 1e-6}
                  onClick={() => update({ pOffset: 0 }, true)}
                >
                  {L.snapBtn}
                </button>
              </div>
            </>
          ) : (
            <>
              <Slider
                label={L.tSlider}
                min={T_MIN}
                max={LEVER_T_MAX}
                step={0.005}
                value={effLeverTR}
                format={(v) => v.toFixed(3)}
                onChange={(v) => update({ tR: Math.round(v * 1000) / 1000 })}
              />
              <Slider
                label={L.xGasSlider}
                min={0}
                max={1}
                step={0.01}
                value={params.vFrac}
                format={(v) => v.toFixed(2)}
                onChange={(v) => update({ vFrac: Math.round(v * 100) / 100 })}
              />
            </>
          )}
        </>
      }
    />
  );
}

/* ------------------------------------------------------------------ drawing: Maxwell mode */

function drawMaxwellView(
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
  const mx = computeMaxwellState(par.tR, par.pOffset);

  const leftOuter: Box = narrow ? { x: 0, y: 0, w, h: h * 0.5 } : { x: 0, y: 0, w: w * 0.52, h };
  const rightOuter: Box = narrow ? { x: 0, y: h * 0.5, w, h: h * 0.5 } : { x: w * 0.52, y: 0, w: w * 0.48, h };

  const leftBox = insetBox(leftOuter, { l: 56, r: 14, t: 24, b: 42 });
  const rightBox = insetBox(rightOuter, { l: 58, r: 14, t: 24, b: 42 });

  // ---- Left panel: P_r vs v_r (true linear v_r so equal areas are visually equal in pixels!)
  const vMaxAxis = mx.subcritical ? Math.max(3.6, Math.ceil(mx.vGas * 1.15 * 2) / 2) : 3.6;
  const pMinAxis = mx.subcritical && mx.pMin < 0 ? Math.floor((mx.pMin - 0.1) * 5) / 5 : 0;
  const pvPlot = makePlot(
    leftBox,
    { min: 0.35, max: vMaxAxis, label: L.vAxis },
    { min: pMinAxis, max: 1.5, label: L.pAxis },
  );
  drawAxes(ctx, pvPlot, p, { dir });

  // Hairline at P_r = 0 when negative pressures are shown
  if (pMinAxis < 0) {
    strokeClipped(
      ctx,
      leftBox,
      [
        [leftBox.x, pvPlot.py(0)],
        [leftBox.x + leftBox.w, pvPlot.py(0)],
      ],
      p.ink3,
      1,
      [3, 3],
    );
  }

  // Binodal dome (grey dashed) & spinodal dome (orange dotted)
  strokeClipped(
    ctx,
    leftBox,
    DOMES.binodal.map(([v, pr]) => [pvPlot.px(v), pvPlot.py(pr)]),
    p.ink3,
    1.6,
    [6, 4],
  );
  strokeClipped(
    ctx,
    leftBox,
    DOMES.spinodal.map(([v, pr]) => [pvPlot.px(v), pvPlot.py(pr)]),
    p.heat,
    1.6,
    [2, 3],
  );

  // Shaded lobes when subcritical
  if (mx.subcritical) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(leftBox.x, leftBox.y, leftBox.w, leftBox.h);
    ctx.clip();

    // Lower lobe [vTestLiq, vTestMid] shaded blue
    ctx.beginPath();
    ctx.moveTo(pvPlot.px(mx.vTestLiq), pvPlot.py(mx.pTest));
    for (let i = 0; i <= 60; i++) {
      const v = mx.vTestLiq + ((mx.vTestMid - mx.vTestLiq) * i) / 60;
      ctx.lineTo(pvPlot.px(v), pvPlot.py(vdwPressureReduced(v, mx.tR)));
    }
    ctx.lineTo(pvPlot.px(mx.vTestMid), pvPlot.py(mx.pTest));
    ctx.closePath();
    ctx.fillStyle = withAlpha(p.cold, 0.28);
    ctx.fill();

    // Upper lobe [vTestMid, vTestGas] shaded red
    ctx.beginPath();
    ctx.moveTo(pvPlot.px(mx.vTestMid), pvPlot.py(mx.pTest));
    for (let i = 0; i <= 60; i++) {
      const v = mx.vTestMid + ((mx.vTestGas - mx.vTestMid) * i) / 60;
      ctx.lineTo(pvPlot.px(v), pvPlot.py(vdwPressureReduced(v, mx.tR)));
    }
    ctx.lineTo(pvPlot.px(mx.vTestGas), pvPlot.py(mx.pTest));
    ctx.closePath();
    ctx.fillStyle = withAlpha(p.hot, 0.28);
    ctx.fill();
    ctx.restore();
  }

  // van der Waals isotherm (solid ink)
  drawPvIsotherm(ctx, pvPlot, par.tR, p.ink, 2.2);

  if (mx.subcritical) {
    // Red horizontal tie-line at P_test (or P_sat when pOffset === 0)
    const yTie = pvPlot.py(mx.pTest);
    strokeClipped(
      ctx,
      leftBox,
      [
        [pvPlot.px(mx.vTestLiq), yTie],
        [pvPlot.px(mx.vTestGas), yTie],
      ],
      p.hot,
      2.4,
    );
    drawDot(ctx, pvPlot.px(mx.vTestLiq), yTie, 4, p.hot, p.paper, 1.2);
    drawDot(ctx, pvPlot.px(mx.vTestGas), yTie, 4, p.hot, p.paper, 1.2);

    // Orange spinodal dots
    drawDot(ctx, pvPlot.px(mx.vMin), pvPlot.py(mx.pMin), 4.5, p.heat, p.paper, 1.2);
    drawDot(ctx, pvPlot.px(mx.vMax), pvPlot.py(mx.pMax), 4.5, p.heat, p.paper, 1.2);
  } else {
    // Critical point (1, 1) hollow circle
    const atCritical = Math.abs(par.tR - 1) < 1e-4;
    drawDot(ctx, pvPlot.px(1), pvPlot.py(1), 5, p.paper, p.hot, 2);
    ctx.save();
    ctx.font = `600 11px ${p.fontUi}`;
    ctx.fillStyle = p.hot;
    ctx.direction = dir;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillText(atCritical ? L.criticalPt : L.supercritical, pvPlot.px(1.15), pvPlot.py(1.18));
    ctx.restore();
  }

  // Compact legend above left panel
  const lgY = leftBox.y - 11;
  drawLegendItem(ctx, leftBox.x + 2, lgY, p.ink3, L.binodal, p.fontUi, dir, 'dash', p.ink2);
  drawLegendItem(ctx, leftBox.x + Math.min(96, leftBox.w * 0.44), lgY, p.heat, L.spinodal, p.fontUi, dir, 'dot');

  // ---- Right panel: mu_r vs P_r (swallowtail)
  if (mx.subcritical) {
    const dP = Math.max(0.06, mx.pMax - mx.pMin);
    const pLo = mx.pMin - 0.16 * dP;
    const pHi = mx.pMax + 0.22 * dP;
    const pGasFloor = Math.max(0.25 * mx.pSat, Math.max(0.02, pLo));

    // Compute volume bounds for liquid and gas tails inside [pLo, pHi]
    const vStartLiq = isothermVolumesReduced(Math.max(pHi, mx.pMax + 0.01), mx.tR)[0];
    const gasRoots = isothermVolumesReduced(pGasFloor, mx.tR);
    const vEndGas = Number.isFinite(gasRoots[2]) ? gasRoots[2] : gasRoots[0];

    const sampleBranch = (vA: number, vB: number, n: number, logSpace = false): [number, number][] => {
      const out: [number, number][] = [];
      for (let i = 0; i <= n; i++) {
        const u = i / n;
        const v = logSpace ? vA * (vB / vA) ** u : vA + (vB - vA) * u;
        out.push([vdwPressureReduced(v, mx.tR), vdwChemicalPotentialReduced(v, mx.tR)]);
      }
      return out;
    };

    const liqStable = sampleBranch(vStartLiq, mx.vLiq, 45);
    const liqMeta = sampleBranch(mx.vLiq, mx.vMin, 45);
    const unstable = sampleBranch(mx.vMin, mx.vMax, 60);
    const gasMeta = sampleBranch(mx.vMax, mx.vGas, 45);
    const gasStable = sampleBranch(mx.vGas, vEndGas, 55, true);

    // Frame y-axis tightly around the swallowtail core + test points
    const muSamples = [
      ...liqStable.map((q) => q[1]),
      ...liqMeta.map((q) => q[1]),
      ...unstable.map((q) => q[1]),
      ...gasMeta.map((q) => q[1]),
      mx.muTestLiq,
      mx.muTestGas,
    ];
    // Include part of stable gas tail near P_sat so the crossing stands out
    for (const [pr, mr] of gasStable) {
      if (pr >= Math.max(0.55 * mx.pSat, pLo)) muSamples.push(mr);
    }
    const muLoRaw = Math.min(...muSamples);
    const muHiRaw = Math.max(...muSamples);
    const muPad = Math.max(0.04, (muHiRaw - muLoRaw) * 0.16);

    const pDigits = pHi - pLo < 0.08 ? 3 : 2;
    const muSpan = muHiRaw - muLoRaw + 2 * muPad;
    const muDigits = muSpan < 0.08 ? 3 : 2;
    const muPlot = makePlot(
      rightBox,
      { min: pLo, max: pHi, label: L.pAxis, format: (v) => v.toFixed(pDigits) },
      { min: muLoRaw - muPad, max: muHiRaw + muPad, label: L.muAxis, format: (v) => v.toFixed(muDigits) },
    );
    drawAxes(ctx, muPlot, p, { dir });

    const mapPts = (arr: [number, number][]): [number, number][] =>
      arr.map(([pr, mr]) => [muPlot.px(pr), muPlot.py(mr)]);

    // Unstable branch (orange dotted), metastable branches (dashed), stable branches (solid)
    strokeClipped(ctx, rightBox, mapPts(unstable), p.heat, 1.8, [2, 3]);
    strokeClipped(ctx, rightBox, mapPts(liqMeta), p.ink2, 1.7, [5, 4]);
    strokeClipped(ctx, rightBox, mapPts(gasMeta), p.ink2, 1.7, [5, 4]);
    strokeClipped(ctx, rightBox, mapPts(liqStable), p.ink, 2.3);
    strokeClipped(ctx, rightBox, mapPts(gasStable), p.ink, 2.3);

    // Spinodal cusps (orange dots)
    const muSpinMin = vdwChemicalPotentialReduced(mx.vMin, mx.tR);
    const muSpinMax = vdwChemicalPotentialReduced(mx.vMax, mx.tR);
    drawDot(ctx, muPlot.px(mx.pMin), muPlot.py(muSpinMin), 4.5, p.heat, p.paper, 1.2);
    drawDot(ctx, muPlot.px(mx.pMax), muPlot.py(muSpinMax), 4.5, p.heat, p.paper, 1.2);

    // Self-intersection at P_sat (red dot)
    const muSat = vdwChemicalPotentialReduced(mx.vLiq, mx.tR);
    drawDot(ctx, muPlot.px(mx.pSat), muPlot.py(muSat), 4.8, p.hot, p.paper, 1.3);

    // Vertical drop-line at P_test highlighting mu_l != mu_g when pOffset != 0
    if (Math.abs(par.pOffset) > 1e-6) {
      const sx = muPlot.px(mx.pTest);
      const syL = muPlot.py(mx.muTestLiq);
      const syG = muPlot.py(mx.muTestGas);
      // Full dotted drop-line to P_test axis
      strokeClipped(
        ctx,
        rightBox,
        [
          [sx, rightBox.y + rightBox.h],
          [sx, Math.min(syL, syG)],
        ],
        p.ink3,
        1.3,
        [3, 3],
      );
      // Bold vertical gap segment between mu_l and mu_g
      strokeClipped(
        ctx,
        rightBox,
        [
          [sx, syL],
          [sx, syG],
        ],
        p.hot,
        2.6,
      );
      drawDot(ctx, sx, syL, 4.2, p.cold, p.paper, 1.2);
      drawDot(ctx, sx, syG, 4.2, p.hot, p.paper, 1.2);
    }

    // Legend tags above right panel
    const rLgY = rightBox.y - 11;
    drawLegendItem(ctx, rightBox.x + 2, rLgY, p.hot, L.pSatTag, p.fontUi, dir, 'circle');
    if (Math.abs(par.pOffset) > 1e-6) {
      drawLegendItem(ctx, rightBox.x + Math.min(76, rightBox.w * 0.34), rLgY, p.cold, L.liquid, p.fontUi, dir, 'circle');
      drawLegendItem(ctx, rightBox.x + Math.min(148, rightBox.w * 0.66), rLgY, p.hot, L.vapour, p.fontUi, dir, 'circle');
    }
  } else {
    // Supercritical smooth mu_r(P_r) curve
    const pLo = 0.2;
    const pHi = 1.9;
    const vHiP = isothermVolumesReduced(pHi, par.tR)[0];
    const vLoP = isothermVolumesReduced(pLo, par.tR)[0];
    const pts: [number, number][] = [];
    for (let i = 0; i <= 100; i++) {
      const u = i / 100;
      const v = vHiP * (vLoP / vHiP) ** u;
      pts.push([vdwPressureReduced(v, par.tR), vdwChemicalPotentialReduced(v, par.tR)]);
    }
    const mus = pts.map((q) => q[1]);
    const muLo = Math.min(...mus);
    const muHi = Math.max(...mus);
    const pad = Math.max(0.1, (muHi - muLo) * 0.14);
    const muPlot = makePlot(
      rightBox,
      { min: pLo, max: pHi, label: L.pAxis, format: (v) => v.toFixed(1) },
      { min: muLo - pad, max: muHi + pad, label: L.muAxis, format: (v) => v.toFixed(1) },
    );
    drawAxes(ctx, muPlot, p, { dir });
    strokeClipped(
      ctx,
      rightBox,
      pts.map(([pr, mr]) => [muPlot.px(pr), muPlot.py(mr)]),
      p.ink,
      2.3,
    );
    // Mark critical point (1, mu_c) only when sitting on the critical isotherm T_r ≈ 1
    if (Math.abs(par.tR - 1) < 1e-4) {
      drawDot(ctx, muPlot.px(1), muPlot.py(vdwChemicalPotentialReduced(1, par.tR)), 5, p.paper, p.hot, 2);
    }
  }
}

/* ------------------------------------------------------------------ drawing: Lever mode */

function drawLeverView(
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
  const tR = clamp(par.tR, T_MIN, LEVER_T_MAX);
  const { pSat, vLiq, vGas } = maxwellConstructionReduced(tR);
  const vMix = vLiq + par.vFrac * (vGas - vLiq);
  const { xLiq, xGas } = leverRule(vMix, vLiq, vGas);
  const volFracLiq = (xLiq * vLiq) / vMix;
  const volFracGas = (xGas * vGas) / vMix;

  const pvOuter: Box = narrow ? { x: 0, y: 0, w, h: h * 0.48 } : { x: 0, y: 0, w: w * 0.48, h };
  const cylOuter: Box = narrow
    ? { x: 0, y: h * 0.48, w: w * 0.44, h: h * 0.52 }
    : { x: w * 0.48, y: 0, w: w * 0.24, h };
  const barOuter: Box = narrow
    ? { x: w * 0.44, y: h * 0.48, w: w * 0.56, h: h * 0.52 }
    : { x: w * 0.72, y: 0, w: w * 0.28, h };

  // ---- Left: P_r - v_r equilibrium curve + tie-line + blue state dot
  const pvBox = insetBox(pvOuter, { l: 54, r: 14, t: 22, b: 42 });
  const vMaxAxis = Math.max(3.6, Math.ceil(vGas * 1.15 * 2) / 2);
  const pvPlot = makePlot(
    pvBox,
    { min: 0.35, max: vMaxAxis, label: L.vAxis },
    { min: 0, max: 1.5, label: L.pAxis },
  );
  drawAxes(ctx, pvPlot, p, { dir });

  // Dashed grey van der Waals loop inside [vLiq, vGas]
  drawPvIsotherm(ctx, pvPlot, tR, p.ink3, 1.6, [5, 4], vLiq, vGas);
  // Solid black equilibrium branches outside [vLiq, vGas]
  drawPvIsotherm(ctx, pvPlot, tR, p.ink, 2.3, [], 0.355, vLiq);
  drawPvIsotherm(ctx, pvPlot, tR, p.ink, 2.3, [], vGas, vMaxAxis);

  // Red flat coexistence tie-line
  const ySat = pvPlot.py(pSat);
  strokeClipped(
    ctx,
    pvBox,
    [
      [pvPlot.px(vLiq), ySat],
      [pvPlot.px(vGas), ySat],
    ],
    p.hot,
    2.6,
  );
  drawDot(ctx, pvPlot.px(vLiq), ySat, 3.8, p.hot);
  drawDot(ctx, pvPlot.px(vGas), ySat, 3.8, p.hot);

  // Blue state dot at vMix
  const xMix = pvPlot.px(vMix);
  drawDot(ctx, xMix, ySat, 6, p.cold, p.paper, 2);

  // Drop-line to v axis
  strokeClipped(
    ctx,
    pvBox,
    [
      [xMix, ySat + 6],
      [xMix, pvBox.y + pvBox.h],
    ],
    p.cold,
    1.3,
    [3, 3],
  );

  // ---- Middle: Scaled cylinder diagram
  ctx.save();
  const cPadX = Math.max(14, cylOuter.w * 0.16);
  const cTop = cylOuter.y + 34;
  const cBot = cylOuter.y + cylOuter.h - 28;
  const cW = Math.max(40, cylOuter.w - 2 * cPadX);
  const cX = cylOuter.x + (cylOuter.w - cW) / 2;
  const cH = Math.max(60, cBot - cTop);

  // Title
  ctx.font = `600 12px ${p.fontUi}`;
  ctx.fillStyle = p.ink;
  ctx.direction = dir;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillText(L.cylinderTitle, cylOuter.x + cylOuter.w / 2, cylOuter.y + 10);

  // Scaled fluid heights relative to maximum height = vGas
  const totalFluidH = cH * (vMix / vGas);
  const liqH = cH * ((xLiq * vLiq) / vGas);
  const gasH = totalFluidH - liqH;
  const pistonY = cBot - totalFluidH;

  // Empty upper cylinder space above piston
  ctx.fillStyle = withAlpha(p.paper2, 0.5);
  ctx.fillRect(cX, cTop, cW, cH);

  // Vapour layer
  if (gasH > 0.5) {
    ctx.fillStyle = withAlpha(p.velocity, 0.16);
    ctx.fillRect(cX, pistonY, cW, gasH);
    // Subtle deterministic vapour dots
    ctx.fillStyle = withAlpha(p.velocity, 0.55);
    const nDots = Math.max(0, Math.round(xGas * 28));
    for (let i = 0; i < nDots; i++) {
      // Golden-ratio quasi-random placement so dots don't flicker as slider moves
      const fx = ((i * 0.6180339887) % 1) * 0.84 + 0.08;
      const fy = ((i * 0.3819660113 + 0.17) % 1) * 0.84 + 0.08;
      const dx = cX + fx * cW;
      const dy = pistonY + fy * gasH;
      if (dy > pistonY + 2 && dy < cBot - liqH - 2) {
        ctx.beginPath();
        ctx.arc(dx, dy, 1.8, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // Liquid layer at bottom
  if (liqH > 0.4) {
    ctx.fillStyle = withAlpha(p.cold, 0.72);
    ctx.fillRect(cX, cBot - liqH, cW, liqH);
    ctx.strokeStyle = p.cold;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(cX, cBot - liqH);
    ctx.lineTo(cX + cW, cBot - liqH);
    ctx.stroke();
  }

  // Piston head & rod
  const pistonH = 7;
  ctx.fillStyle = p.ink2;
  ctx.fillRect(cX + 1, pistonY - pistonH, cW - 2, pistonH);
  ctx.strokeStyle = p.ink2;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(cX + cW / 2, pistonY - pistonH);
  ctx.lineTo(cX + cW / 2, Math.max(cTop - 8, pistonY - pistonH - 22));
  ctx.stroke();

  // Cylinder walls (U-shape open at top)
  ctx.strokeStyle = p.ink;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cX, cTop);
  ctx.lineTo(cX, cBot);
  ctx.lineTo(cX + cW, cBot);
  ctx.lineTo(cX + cW, cTop);
  ctx.stroke();

  // Bottom caption showing v / v_g scale
  ctx.font = `11px ${p.fontUi}`;
  ctx.fillStyle = p.ink2;
  ctx.direction = 'ltr';
  ctx.textBaseline = 'top';
  ctx.fillText(`v = ${vMix.toFixed(2)} v_c`, cX + cW / 2, cBot + 6);
  ctx.restore();

  // ---- Right: Side-by-side stacked bars (Particle fractions vs Volume fractions)
  ctx.save();
  const bTop = barOuter.y + 36;
  const bBot = barOuter.y + barOuter.h - 32;
  const bH = Math.max(60, bBot - bTop);
  const barW = Math.min(44, Math.max(24, barOuter.w * 0.28));
  const gap = Math.max(16, barOuter.w * 0.14);
  const x1 = barOuter.x + barOuter.w / 2 - gap / 2 - barW;
  const x2 = barOuter.x + barOuter.w / 2 + gap / 2;

  const drawStackedBar = (bx: number, liqF: number, gasF: number, title: string) => {
    const hLiq = bH * liqF;
    const hGas = bH * gasF;

    // Gas (top)
    ctx.fillStyle = withAlpha(p.velocity, 0.28);
    ctx.fillRect(bx, bTop, barW, hGas);
    // Liquid (bottom)
    ctx.fillStyle = withAlpha(p.cold, 0.78);
    ctx.fillRect(bx, bTop + hGas, barW, hLiq);

    // Frame
    ctx.strokeStyle = p.ink2;
    ctx.lineWidth = 1.4;
    ctx.strokeRect(bx, bTop, barW, bH);

    // Inside percentage labels when tall enough
    ctx.font = `600 11px ${p.fontUi}`;
    ctx.direction = 'ltr';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (hGas >= 18) {
      ctx.fillStyle = p.ink;
      ctx.fillText(`${Math.round(gasF * 100)}%`, bx + barW / 2, bTop + hGas / 2);
    }
    if (hLiq >= 18) {
      ctx.fillStyle = '#ffffff';
      ctx.fillText(`${Math.round(liqF * 100)}%`, bx + barW / 2, bTop + hGas + hLiq / 2);
    }

    // Bottom bar label
    ctx.font = `600 11px ${p.fontUi}`;
    ctx.fillStyle = p.ink;
    ctx.direction = dir;
    ctx.textBaseline = 'top';
    ctx.fillText(title, bx + barW / 2, bBot + 8);
  };

  drawStackedBar(x1, xLiq, xGas, L.particlesBar);
  drawStackedBar(x2, volFracLiq, volFracGas, L.volumeBar);

  // Legend row above bars
  const bLgY = barOuter.y + 15;
  drawLegendItem(ctx, x1 - 4, bLgY, withAlpha(p.cold, 0.78), L.liquid, p.fontUi, dir, 'square', p.cold);
  drawLegendItem(ctx, x2 - 4, bLgY, withAlpha(p.velocity, 0.45), L.vapour, p.fontUi, dir, 'square', p.velocity);
  ctx.restore();
}
