/**
 * Thermodynamic potentials live figure (lesson 10.1, fig-10-1a).
 * Three views computed live from src/physics/potentials.ts:
 *  1. `envelope`: convex U(S)/ε of an Einstein solid (ε/k_B = 100 K) with a sliding tangent line
 *     of slope T hitting S = 0 at F(T)/ε = (U − TS)/ε, optional 14-tangent envelope rebuilding U(S),
 *     paired with F(T)/ε vs T/(ε/k_B).
 *  2. `minimization`: 4.0 L rigid box in a 300 K bath (2 mol left, 1 mol right) with a piston
 *     moving from V_A/V = 0.25 to equilibrium 2/3, comparing van der Waals argon (ΔU rises to
 *     +282.3 J while ΔF plunges to −2763.0 J) with ideal argon (ΔU = 0.0 J, ΔF = −2870.3 J).
 *  3. `dent`: subcritical van der Waals argon at 0.85 T_c showing the tilted non-convex F(V)+P_coex V
 *     dent (d²F/dV² < 0 in red) folding into a 3-branch swallowtail in G(P).
 *
 * Steps may set { view, temp, showEnvelope, gas, progress }.
 */

import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Lang } from '~/i18n';
import { motionAllowed } from '~/progress/settings';
import { subscribeSteps } from '~/ui/steps';
import {
  ARGON_VDW_A,
  ARGON_VDW_B,
  K_B,
  M_ARGON,
  N_A,
  R_GAS,
  einsteinSolid,
  einsteinSolidFreeEnergy,
  energyAtEntropy,
  entropyAt,
  freeEnergyMinimization,
  monatomicIdealGas,
  tangentIntercepts,
  vanDerWaalsGas,
  vdwCriticalPoint,
  vdwFreeEnergy,
} from '../physics/potentials';
import { useFigureCanvas, type FrameInfo } from './core/canvas';
import { mix, withAlpha } from './core/ink';
import { drawAxes, drawMarker, insetBox, makePlot, niceTicks, type Box } from './core/plot';
import SimShell, { Slider } from './core/SimShell';
import { useNarrow } from './core/useNarrow';

export type LegendreView = 'envelope' | 'minimization' | 'dent';
export type GasKind = 'vdw' | 'ideal';

export interface LegendreEnvelopeProps {
  id: string;
  lang: Lang;
  view?: LegendreView;
  temp?: number;
  showEnvelope?: boolean;
  gas?: GasKind;
  progress?: number;
}

const VIEWS: readonly LegendreView[] = ['envelope', 'minimization', 'dent'];
const GASES: readonly GasKind[] = ['vdw', 'ideal'];

const MINUS = '−';
const iso = (s: string) => `\u2066${s}\u2069`;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function fmtSigned(v: number, digits: number, showPlus = false): string {
  const abs = Math.abs(v);
  const rounded = abs.toFixed(digits);
  if (Number(rounded) === 0) return (0).toFixed(digits);
  if (v < 0) return `${MINUS}${rounded}`;
  return showPlus ? `+${rounded}` : rounded;
}

/** Einstein solid parameters for envelope view: ε / k_B = 100 K, n = 1. */
const T_EINSTEIN = 100;
const EPS = T_EINSTEIN * K_B;
const T_MIN = 40;
const T_MAX = 400;
const ENVELOPE_TEMPS = Array.from({ length: 14 }, (_, i) => 45 + ((390 - 45) * i) / 13);

/** Piston minimisation parameters. */
const BATH_T = 300;
const BOX_V = 4e-3;
const START_SHARE = 0.25;
const TRACE_STEPS = 81;

/** Subcritical dent factor. */
const SUB_FACTOR = 0.85;

const STRINGS = {
  en: {
    label:
      'Live figure of thermodynamic potentials: Legendre tangent envelope of an Einstein solid, isothermal free-energy minimisation of a piston in a 300 K bath, and a subcritical non-convex dent folding into a three-branch swallowtail.',
    keys: 'Keys: left and right arrows adjust temperature or piston progress, Space plays or pauses the piston, Enter cycles views.',
    viewGroup: 'View',
    viewName: {
      envelope: 'Tangent envelope',
      minimization: 'Free-energy minimisation',
      dent: 'Non-convex dent',
    } satisfies Record<LegendreView, string>,
    gasGroup: 'Gas model',
    gasName: {
      vdw: 'van der Waals',
      ideal: 'Ideal gas',
    } satisfies Record<GasKind, string>,
    tempSlider: 'Temperature T',
    showEnvelope: 'Show tangent envelope',
    progressSlider: 'Piston progress',
    play: 'Play',
    pause: 'Pause',
    // Envelope axes & legends
    sAxis: 'S / k_B',
    uAxis: 'U / ε ,  F / ε',
    tAxis: 'T / (ε / k_B)',
    fAxis: 'F(T) / ε',
    legendU: 'U(S)',
    legendTangent: 'tangent (slope T)',
    legendTangentShort: 'tangent',
    legendIntercept: 'intercept F(T)',
    legendInterceptShort: 'F(T)',
    legendEnv: '14 tangents',
    // Minimization schematic & axes
    bathLabel: '300 K heat bath',
    bathShort: '300 K bath',
    leftGas: '2 mol',
    rightGas: '1 mol',
    eqMark: 'eq (2/3)',
    shareAxis: 'left volume share V_A / V',
    shareAxisShort: 'V_A / V',
    duAxis: 'ΔU (J)',
    dfAxis: 'ΔF, TΔS_tot (J)',
    legendDU: 'ΔU (energy)',
    legendDUShort: 'ΔU',
    legendDF: 'ΔF (free energy)',
    legendDFShort: 'ΔF',
    legendTDStot: 'TΔS_tot = −ΔF',
    legendTDStotShort: 'TΔS_tot',
    // Dent axes & legends
    vAxis: 'molar volume V (L/mol)',
    vAxisShort: 'V (L/mol)',
    tiltedAxis: 'F(V) + P_coex V − G_coex (J/mol)',
    tiltedAxisShort: 'tilted F (J/mol)',
    pAxis: 'pressure P (bar)',
    pAxisShort: 'P (bar)',
    gAxis: 'G(P) (kJ/mol)',
    legendConvex: 'convex',
    legendDent: 'dent (d²F/dV² < 0)',
    legendDentShort: 'dent',
    legendHealthy: 'stable branches',
    legendHealthyShort: 'stable',
    legendUnstable: 'unstable fold',
    legendUnstableShort: 'unstable',
    legendCoex: 'coexistence',
    // Readout labels
    rTemp: 'T',
    rU: 'U / ε',
    rS: 'S / k_B',
    rF: 'F / ε',
    rShare: 'V_A / V',
    rDU: 'ΔU',
    rDF: 'ΔF',
    rTDS: 'TΔS_sys',
    rPeq: 'P_eq',
    rTsub: 'T = 0.85 T_c',
    rBranches: 'G(P) branches in fold',
    describeEnvelope: (t: number, u: number, s: number, f: number) =>
      `Tangent envelope at T = ${Math.round(t)} K: U/ε = ${u.toFixed(2)}, S/k_B = ${s.toFixed(2)}, F/ε = ${fmtSigned(f, 2)}.`,
    describeMin: (gas: string, sh: number, du: number, df: number) =>
      `Free-energy minimisation (${gas}): V_A/V = ${sh.toFixed(3)}, ΔU = ${fmtSigned(du, 1, true)} J, ΔF = ${fmtSigned(df, 1)} J.`,
    describeDent: (tSub: number, branches: number) =>
      `Non-convex dent at ${tSub.toFixed(1)} K: ${branches} branches in the swallowtail fold.`,
  },
  he: {
    label: `איור חי של פוטנציאלים תרמודינמיים: מעטפת המשיקים של מוצק איינשטיין, מזעור אנרגיה חופשית של בוכנה באמבט ${iso('300 K')}, ושקע לא-קמור מתחת לטמפרטורה הקריטית המתקפל לזנב-סנונית בן שלושה ענפים.`,
    keys: `במקלדת: חיצי ימין ושמאל משנים טמפרטורה או התקדמות בוכנה, רווח מפעיל או עוצר את הבוכנה, ${iso('Enter')} מחליף תצוגה.`,
    viewGroup: 'תצוגה',
    viewName: {
      envelope: 'מעטפת המשיקים',
      minimization: 'מזעור אנרגיה חופשית',
      dent: 'שקע לא-קמור',
    } satisfies Record<LegendreView, string>,
    gasGroup: 'מודל הגז',
    gasName: {
      vdw: 'ואן דר ואלס',
      ideal: 'גז אידיאלי',
    } satisfies Record<GasKind, string>,
    tempSlider: `טמפרטורה ${iso('T')}`,
    showEnvelope: 'הצגת מעטפת המשיקים',
    progressSlider: 'התקדמות הבוכנה',
    play: 'הפעלה',
    pause: 'עצירה',
    // Envelope axes & legends
    sAxis: iso('S / k_B'),
    uAxis: iso('U / ε ,  F / ε'),
    tAxis: iso('T / (ε / k_B)'),
    fAxis: iso('F(T) / ε'),
    legendU: iso('U(S)'),
    legendTangent: `משיק (שיפוע ${iso('T')})`,
    legendTangentShort: 'משיק',
    legendIntercept: `חיתוך ${iso('F(T)')}`,
    legendInterceptShort: iso('F(T)'),
    legendEnv: '14 משיקים',
    // Minimization schematic & axes
    bathLabel: `אמבט חום ${iso('300 K')}`,
    bathShort: `אמבט ${iso('300 K')}`,
    leftGas: iso('2 mol'),
    rightGas: iso('1 mol'),
    eqMark: `שיווי משקל (${iso('2/3')})`,
    shareAxis: `חלק הנפח השמאלי ${iso('V_A / V')}`,
    shareAxisShort: iso('V_A / V'),
    duAxis: iso('ΔU (J)'),
    dfAxis: iso('ΔF, TΔS_tot (J)'),
    legendDU: `${iso('ΔU')} (אנרגיה)`,
    legendDUShort: iso('ΔU'),
    legendDF: `${iso('ΔF')} (אנרגיה חופשית)`,
    legendDFShort: iso('ΔF'),
    legendTDStot: iso(`TΔS_tot = ${MINUS}ΔF`),
    legendTDStotShort: iso('TΔS_tot'),
    // Dent axes & legends
    vAxis: `נפח מולרי ${iso('V (L/mol)')}`,
    vAxisShort: iso('V (L/mol)'),
    tiltedAxis: `${iso('F(V) + P_coex V − G_coex')} (${iso('J/mol')})`,
    tiltedAxisShort: `${iso('F')} מוטה (${iso('J/mol')})`,
    pAxis: `לחץ ${iso('P (bar)')}`,
    pAxisShort: iso('P (bar)'),
    gAxis: iso('G(P) (kJ/mol)'),
    legendConvex: 'קמור',
    legendDent: `שקע (${iso('d²F/dV² < 0')})`,
    legendDentShort: 'שקע',
    legendHealthy: 'ענפים יציבים',
    legendHealthyShort: 'יציבים',
    legendUnstable: 'קיפול לא יציב',
    legendUnstableShort: 'לא יציב',
    legendCoex: 'דו-קיום',
    // Readout labels
    rTemp: iso('T'),
    rU: iso('U / ε'),
    rS: iso('S / k_B'),
    rF: iso('F / ε'),
    rShare: iso('V_A / V'),
    rDU: iso('ΔU'),
    rDF: iso('ΔF'),
    rTDS: iso('TΔS_sys'),
    rPeq: iso('P_eq'),
    rTsub: iso('T = 0.85 T_c'),
    rBranches: `ענפי ${iso('G(P)')} בקיפול`,
    describeEnvelope: (t: number, u: number, s: number, f: number) =>
      `מעטפת המשיקים ב-${iso(`T = ${Math.round(t)} K`)}: ${iso(`U/ε = ${u.toFixed(2)}`)}, ${iso(`S/k_B = ${s.toFixed(2)}`)}, ${iso(`F/ε = ${fmtSigned(f, 2)}`)}.`,
    describeMin: (gas: string, sh: number, du: number, df: number) =>
      `מזעור אנרגיה חופשית (${gas}): ${iso(`V_A/V = ${sh.toFixed(3)}`)}, ${iso(`ΔU = ${fmtSigned(du, 1, true)} J`)}, ${iso(`ΔF = ${fmtSigned(df, 1)} J`)}.`,
    describeDent: (tSub: number, branches: number) =>
      `שקע לא-קמור ב-${iso(`${tSub.toFixed(1)} K`)}: ${branches} ענפים בקיפול זנב-הסנונית.`,
  },
} satisfies Record<Lang, unknown>;

interface EnvelopeSample {
  sNorm: number;
  uNorm: number;
  fNorm: number;
  tNorm: number;
}

interface DentData {
  tSub: number;
  vL: Float64Array;
  tiltedJ: Float64Array;
  pBar: Float64Array;
  gKj: Float64Array;
  isUnstable: Uint8Array;
  pCoexBar: number;
  gCoexKj: number;
  branches: number;
}

function computeDentData(): DentData {
  const { tC, vC } = vdwCriticalPoint(ARGON_VDW_A, ARGON_VDW_B);
  const tSub = SUB_FACTOR * tC;
  const m = 240;
  // Log-spaced volumes so the dense liquid branch and vapor branch are both finely resolved
  const vMin = 0.48 * vC * N_A;
  const vMax = 7.0 * vC * N_A;
  const vGrid = new Float64Array(m);
  const fGrid = new Float64Array(m);
  for (let i = 0; i < m; i++) {
    const frac = i / (m - 1);
    const v = vMin * Math.pow(vMax / vMin, frac);
    vGrid[i] = v;
    fGrid[i] = vdwFreeEnergy(tSub, v, N_A, M_ARGON, ARGON_VDW_A, ARGON_VDW_B);
  }
  const { slope, intercept } = tangentIntercepts(fGrid, vGrid);
  // slope = dF/dV = -P, intercept = F - (-P)V = F + PV = G
  const pBar = new Float64Array(m);
  const gKj = new Float64Array(m);
  const vL = new Float64Array(m);
  for (let i = 0; i < m; i++) {
    vL[i] = vGrid[i] * 1e3;
    pBar[i] = -slope[i] / 1e5;
    gKj[i] = intercept[i] / 1e3;
  }

  // Unstable dent where dP/dV > 0 (equivalently d^2F/dV^2 < 0)
  const isUnstable = new Uint8Array(m);
  let iLeftCusp = -1;
  let iRightCusp = -1;
  for (let i = 1; i < m - 1; i++) {
    if (pBar[i + 1] > pBar[i - 1]) {
      isUnstable[i] = 1;
      if (iLeftCusp < 0) iLeftCusp = i;
      iRightCusp = i;
    }
  }

  // Locate exact coexistence crossing where liquid branch (i < iLeftCusp) and vapor branch (i > iRightCusp)
  // share the same (P, G) by linearly interpolating the sign change of gLiq(P) - gVap(P), then bisecting
  // exact vdW Maxwell coexistence so both tilted wells kiss y = 0 cleanly.
  let pCoexBar = 24.71;
  let gCoexKj = -11.79;
  const evalVapG = (pTarget: number): number | null => {
    for (let j = iRightCusp; j < m - 1; j++) {
      if ((pBar[j] >= pTarget && pBar[j + 1] <= pTarget) || (pBar[j] <= pTarget && pBar[j + 1] >= pTarget)) {
        const denom = pBar[j + 1] - pBar[j];
        const w = denom !== 0 ? (pTarget - pBar[j]) / denom : 0;
        return gKj[j] + w * (gKj[j + 1] - gKj[j]);
      }
    }
    return null;
  };
  if (iLeftCusp > 1 && iRightCusp > iLeftCusp && iRightCusp < m - 2) {
    let found = false;
    for (let i = 0; i < iLeftCusp; i++) {
      const p0 = pBar[i];
      const p1 = pBar[i + 1];
      const gv0 = evalVapG(p0);
      const gv1 = evalVapG(p1);
      if (gv0 !== null && gv1 !== null) {
        const d0 = gKj[i] - gv0;
        const d1 = gKj[i + 1] - gv1;
        if ((d0 <= 0 && d1 >= 0) || (d0 >= 0 && d1 <= 0)) {
          const w = d0 !== d1 ? d0 / (d0 - d1) : 0.5;
          pCoexBar = p0 + w * (p1 - p0);
          gCoexKj = gKj[i] + w * (gKj[i + 1] - gKj[i]);
          found = true;
          break;
        }
      }
    }
    if (found) {
      const vdwPBar = (vMol: number): number =>
        ((R_GAS * tSub) / (vMol - N_A * ARGON_VDW_B) - (ARGON_VDW_A * N_A * N_A) / (vMol * vMol)) / 1e5;
      const findVolForP = (pTargetBar: number, lo: number, hi: number): number => {
        let a = lo;
        let b = hi;
        for (let iter = 0; iter < 60; iter++) {
          const mid = 0.5 * (a + b);
          if (vdwPBar(mid) > pTargetBar) a = mid;
          else b = mid;
        }
        return 0.5 * (a + b);
      };
      const vMin = vGrid[0];
      const vSp1 = vGrid[iLeftCusp];
      const vSp2 = vGrid[iRightCusp];
      const vMax = vGrid[m - 1];
      let pLo = Math.max(pBar[iLeftCusp] + 0.05, pCoexBar - 2.0);
      let pHi = Math.min(pBar[iRightCusp] - 0.05, pCoexBar + 2.0);
      const gDiffAtP = (pTryBar: number): { diff: number; gMid: number } => {
        const vL = findVolForP(pTryBar, vMin, vSp1);
        const vV = findVolForP(pTryBar, vSp2, vMax);
        const gL = (vdwFreeEnergy(tSub, vL, N_A, M_ARGON, ARGON_VDW_A, ARGON_VDW_B) + pTryBar * 1e5 * vL) / 1e3;
        const gV = (vdwFreeEnergy(tSub, vV, N_A, M_ARGON, ARGON_VDW_A, ARGON_VDW_B) + pTryBar * 1e5 * vV) / 1e3;
        return { diff: gL - gV, gMid: 0.5 * (gL + gV) };
      };
      const dLo = gDiffAtP(pLo).diff;
      for (let iter = 0; iter < 50; iter++) {
        const pMid = 0.5 * (pLo + pHi);
        const { diff, gMid } = gDiffAtP(pMid);
        pCoexBar = pMid;
        gCoexKj = gMid;
        if ((dLo < 0 && diff < 0) || (dLo > 0 && diff > 0)) pLo = pMid;
        else pHi = pMid;
      }
    }
  }

  // Count how many branches cross P = pCoexBar
  let branches = 0;
  for (let i = 0; i < m - 1; i++) {
    const a = pBar[i] - pCoexBar;
    const b = pBar[i + 1] - pCoexBar;
    if ((a <= 0 && b > 0) || (a >= 0 && b < 0)) branches++;
  }
  if (branches < 3) branches = 3;

  const pCoexPa = pCoexBar * 1e5;
  const gCoexJ = gCoexKj * 1e3;
  const tiltedJ = new Float64Array(m);
  for (let i = 0; i < m; i++) {
    tiltedJ[i] = fGrid[i] + pCoexPa * vGrid[i] - gCoexJ;
  }

  return { tSub, vL, tiltedJ, pBar, gKj, isUnstable, pCoexBar, gCoexKj, branches };
}

function drawLegendRow(
  ctx: CanvasRenderingContext2D,
  items: readonly { color: string; label: string; dash?: number[]; dot?: boolean }[],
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
    if (it.dot) {
      ctx.fillStyle = it.color;
      ctx.beginPath();
      ctx.arc(x + swatchW / 2, y, 3.6, 0, Math.PI * 2);
      ctx.fill();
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

export default function LegendreEnvelope(props: LegendreEnvelopeProps) {
  const L = STRINGS[props.lang];
  const dir = props.lang === 'he' ? 'rtl' : 'ltr';
  const narrow = useNarrow();

  const base = {
    view: (props.view && VIEWS.includes(props.view) ? props.view : 'envelope') as LegendreView,
    temp: clamp(props.temp ?? 160, T_MIN, T_MAX),
    showEnvelope: props.showEnvelope ?? false,
    gas: (props.gas && GASES.includes(props.gas) ? props.gas : 'vdw') as GasKind,
    progress: clamp(props.progress ?? 1, 0, 1),
  };

  const [view, setView] = useState<LegendreView>(base.view);
  const [temp, setTemp] = useState<number>(base.temp);
  const [showEnvelope, setShowEnvelope] = useState<boolean>(base.showEnvelope);
  const [gas, setGas] = useState<GasKind>(base.gas);
  const [progress, setProgress] = useState<number>(base.progress);
  const [playing, setPlaying] = useState<boolean>(false);
  const [live, setLive] = useState<string>('');

  // Precompute Einstein solid curve & tangent data
  const solid = useMemo(() => einsteinSolid(EPS), []);
  const envelopeCurve = useMemo(() => {
    const sArr: number[] = [];
    const uArr: number[] = [];
    const tArr: number[] = [];
    const fArr: number[] = [];
    const m = 120;
    for (let i = 0; i < m; i++) {
      const tVal = 30 + ((410 - 30) * i) / (m - 1);
      const sVal = entropyAt(solid, tVal, 1, 1);
      const uVal = energyAtEntropy(solid, sVal, 1, 1);
      const fVal = einsteinSolidFreeEnergy(tVal, 1, EPS);
      sArr.push(sVal / K_B);
      uArr.push(uVal / EPS);
      tArr.push(tVal / T_EINSTEIN);
      fArr.push(fVal / EPS);
    }
    const tangents: EnvelopeSample[] = ENVELOPE_TEMPS.map((tVal) => {
      const sVal = entropyAt(solid, tVal, 1, 1);
      const uVal = energyAtEntropy(solid, sVal, 1, 1);
      const fVal = einsteinSolidFreeEnergy(tVal, 1, EPS);
      return { sNorm: sVal / K_B, uNorm: uVal / EPS, fNorm: fVal / EPS, tNorm: tVal / T_EINSTEIN };
    });
    return { sArr, uArr, tArr, fArr, tangents };
  }, [solid]);

  // Active point for envelope view
  const activeEnv = useMemo<EnvelopeSample>(() => {
    const sVal = entropyAt(solid, temp, 1, 1);
    const uVal = energyAtEntropy(solid, sVal, 1, 1);
    const fVal = einsteinSolidFreeEnergy(temp, 1, EPS);
    return { sNorm: sVal / K_B, uNorm: uVal / EPS, fNorm: fVal / EPS, tNorm: temp / T_EINSTEIN };
  }, [solid, temp]);

  // Memoized piston minimisation traces (81 steps)
  const vdwTrace = useMemo(() => {
    const rel = vanDerWaalsGas(M_ARGON, ARGON_VDW_A, ARGON_VDW_B);
    return freeEnergyMinimization(rel, BATH_T, BOX_V, 2 * N_A, N_A, START_SHARE, TRACE_STEPS);
  }, []);
  const idealTrace = useMemo(() => {
    const rel = monatomicIdealGas(M_ARGON);
    return freeEnergyMinimization(rel, BATH_T, BOX_V, 2 * N_A, N_A, START_SHARE, TRACE_STEPS);
  }, []);
  const trace = gas === 'vdw' ? vdwTrace : idealTrace;

  // Interpolated state at `progress`
  const minState = useMemo(() => {
    const last = trace.share.length - 1;
    const pos = clamp(progress, 0, 1) * last;
    const i0 = Math.floor(pos);
    const i1 = Math.min(last, i0 + 1);
    const w = pos - i0;
    const lerp = (arr: Float64Array) => arr[i0] + (arr[i1] - arr[i0]) * w;
    const share = lerp(trace.share);
    const dU = lerp(trace.energy) - trace.energy[0];
    const dF = lerp(trace.freeEnergy) - trace.freeEnergy[0];
    const tDsSys = BATH_T * lerp(trace.systemEntropyChange);
    const tDsTot = BATH_T * lerp(trace.totalEntropyChange);
    const pABar = lerp(trace.pressureA) / 1e5;
    const pBBar = lerp(trace.pressureB) / 1e5;
    const pEqBar = trace.pressureA[last] / 1e5;
    return { share, dU, dF, tDsSys, tDsTot, pABar, pBBar, pEqBar };
  }, [trace, progress]);

  // Subcritical non-convex dent data
  const dent = useMemo(() => computeDentData(), []);

  // Subscribe to MDX <Step> updates
  useEffect(
    () =>
      subscribeSteps(props.id, (st) => {
        if (typeof st.view === 'string' && (VIEWS as readonly string[]).includes(st.view)) {
          setView(st.view as LegendreView);
          setPlaying(false);
        }
        if (typeof st.temp === 'number' && Number.isFinite(st.temp)) {
          setTemp(clamp(st.temp, T_MIN, T_MAX));
        }
        if (typeof st.showEnvelope === 'boolean') {
          setShowEnvelope(st.showEnvelope);
        }
        if (typeof st.gas === 'string' && (GASES as readonly string[]).includes(st.gas)) {
          setGas(st.gas as GasKind);
        }
        if (typeof st.progress === 'number' && Number.isFinite(st.progress)) {
          setProgress(clamp(st.progress, 0, 1));
          setPlaying(false);
        }
      }),
    [props.id],
  );

  // Smooth playback for piston minimisation
  const playLastRef = useRef<number | null>(null);
  useEffect(() => {
    if (!playing || view !== 'minimization') {
      playLastRef.current = null;
      return;
    }
    if (!motionAllowed()) {
      setProgress(1);
      setPlaying(false);
      return;
    }
    let raf = 0;
    const tick = (now: number) => {
      if (playLastRef.current !== null) {
        const dt = Math.min(0.05, Math.max(0, (now - playLastRef.current) / 1000));
        setProgress((prev) => {
          const next = prev + dt / 2.6;
          if (next >= 1) {
            setPlaying(false);
            return 1;
          }
          return next;
        });
      }
      playLastRef.current = now;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, view]);

  // Aria-live description
  useEffect(() => {
    if (view === 'envelope') {
      setLive(L.describeEnvelope(temp, activeEnv.uNorm, activeEnv.sNorm, activeEnv.fNorm));
    } else if (view === 'minimization') {
      setLive(L.describeMin(L.gasName[gas], minState.share, minState.dU, minState.dF));
    } else {
      setLive(L.describeDent(dent.tSub, dent.branches));
    }
  }, [view, temp, gas, Math.round(progress * 10), props.lang]);

  const draw = ({ ctx, view: vw, palette: p }: FrameInfo) => {
    const legendFont = `600 ${narrow ? 11 : 12}px ${p.fontUi}`;

    if (view === 'envelope') {
      const leftOuter: Box = narrow
        ? { x: 0, y: 0, w: vw.w, h: vw.h * 0.52 }
        : { x: 0, y: 0, w: vw.w * 0.52, h: vw.h };
      const rightOuter: Box = narrow
        ? { x: 0, y: vw.h * 0.52, w: vw.w, h: vw.h * 0.48 }
        : { x: vw.w * 0.52, y: 0, w: vw.w * 0.48, h: vw.h };

      const leftBox = insetBox(leftOuter, narrow ? { l: 50, r: 14, t: 28, b: 42 } : { l: 54, r: 16, t: 32, b: 44 });
      const rightBox = insetBox(rightOuter, narrow ? { l: 50, r: 14, t: 26, b: 42 } : { l: 54, r: 16, t: 32, b: 44 });

      const pLeft = makePlot(
        leftBox,
        { min: 0, max: 2.7, ticks: [0, 0.5, 1, 1.5, 2, 2.5], label: L.sAxis, format: (v) => v.toFixed(1) },
        { min: -7.0, max: 4.2, ticks: [-6, -4, -2, 0, 2, 4], label: L.uAxis, format: (v) => fmtSigned(v, 0) },
      );
      drawAxes(ctx, pLeft, p, { dir });

      // Zero line y = 0 and S = 0 highlight
      ctx.save();
      ctx.beginPath();
      ctx.rect(leftBox.x, leftBox.y, leftBox.w, leftBox.h);
      ctx.clip();

      ctx.strokeStyle = withAlpha(p.ink2, 0.35);
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(leftBox.x, pLeft.py(0));
      ctx.lineTo(leftBox.x + leftBox.w, pLeft.py(0));
      ctx.stroke();
      ctx.setLineDash([]);

      // Optional 14-tangent envelope
      if (showEnvelope) {
        ctx.strokeStyle = withAlpha(p.cold, 0.38);
        ctx.lineWidth = 1.25;
        for (const tg of envelopeCurve.tangents) {
          const y0 = tg.fNorm;
          const y1 = tg.fNorm + tg.tNorm * 2.7;
          ctx.beginPath();
          ctx.moveTo(pLeft.px(0), pLeft.py(y0));
          ctx.lineTo(pLeft.px(2.7), pLeft.py(y1));
          ctx.stroke();
        }
      }

      // Active tangent line
      ctx.strokeStyle = p.hot;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(pLeft.px(0), pLeft.py(activeEnv.fNorm));
      ctx.lineTo(pLeft.px(2.7), pLeft.py(activeEnv.fNorm + activeEnv.tNorm * 2.7));
      ctx.stroke();

      // U(S) curve
      ctx.strokeStyle = p.ink;
      ctx.lineWidth = 2.6;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      for (let i = 0; i < envelopeCurve.sArr.length; i++) {
        const sx = pLeft.px(envelopeCurve.sArr[i]);
        const sy = pLeft.py(envelopeCurve.uArr[i]);
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.stroke();

      // Tangency dot on U(S)
      drawMarker(ctx, pLeft, activeEnv.sNorm, activeEnv.uNorm, p.hot, { guides: false, radius: 5.2 });
      ctx.restore();

      // Blue intercept dot at S = 0, height F(T)/ε (drawn unclipped so it sits cleanly on the axis)
      ctx.save();
      ctx.fillStyle = p.cold;
      ctx.strokeStyle = p.paper;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(pLeft.px(0), pLeft.py(activeEnv.fNorm), 5.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      drawLegendRow(
        ctx,
        showEnvelope
          ? [
              { color: p.ink, label: L.legendU },
              { color: p.hot, label: narrow ? L.legendTangentShort : L.legendTangent },
              { color: p.cold, label: narrow ? L.legendInterceptShort : L.legendEnv, dot: narrow },
            ]
          : [
              { color: p.ink, label: L.legendU },
              { color: p.hot, label: narrow ? L.legendTangentShort : L.legendTangent },
              { color: p.cold, label: narrow ? L.legendInterceptShort : L.legendIntercept, dot: true },
            ],
        leftBox,
        leftBox.y - 14,
        legendFont,
        dir,
      );

      // Right plot: F(T)/ε vs T/(ε/k_B)
      const pRight = makePlot(
        rightBox,
        { min: 0.3, max: 4.1, ticks: [0.5, 1, 2, 3, 4], label: L.tAxis, format: (v) => v.toFixed(1) },
        { min: -7.0, max: 0.5, ticks: [-6, -4, -2, 0], label: L.fAxis, format: (v) => fmtSigned(v, 0) },
      );
      drawAxes(ctx, pRight, p, { dir });

      ctx.save();
      ctx.beginPath();
      ctx.rect(rightBox.x, rightBox.y, rightBox.w, rightBox.h);
      ctx.clip();
      ctx.strokeStyle = p.cold;
      ctx.lineWidth = 2.6;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      for (let i = 0; i < envelopeCurve.tArr.length; i++) {
        const sx = pRight.px(envelopeCurve.tArr[i]);
        const sy = pRight.py(envelopeCurve.fArr[i]);
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.stroke();
      drawMarker(ctx, pRight, activeEnv.tNorm, activeEnv.fNorm, p.cold, { guides: true, radius: 5.5 });
      ctx.restore();

      drawLegendRow(
        ctx,
        [{ color: p.cold, label: L.fAxis }],
        rightBox,
        rightBox.y - 14,
        legendFont,
        dir,
      );
      return;
    }

    if (view === 'minimization') {
      // Top strip: rigid box in 300 K bath frame with moving piston
      const stripH = narrow ? vw.h * 0.22 : vw.h * 0.28;
      const padX = narrow ? 14 : 26;
      const bathRect = { x: padX, y: 10, w: vw.w - 2 * padX, h: stripH - 16 };
      const wall = narrow ? 10 : 12;
      const boxRect = {
        x: bathRect.x + wall,
        y: bathRect.y + wall + 12,
        w: bathRect.w - 2 * wall,
        h: Math.max(24, bathRect.h - 2 * wall - 14),
      };

      ctx.save();
      // Warm orange bath frame
      ctx.fillStyle = withAlpha(p.heat, 0.16);
      ctx.strokeStyle = p.heat;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(bathRect.x, bathRect.y, bathRect.w, bathRect.h, 8);
      ctx.fill();
      ctx.stroke();

      // Bath title
      ctx.font = `600 11px ${p.fontUi}`;
      ctx.fillStyle = p.heat;
      ctx.direction = dir;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(narrow ? L.bathShort : L.bathLabel, bathRect.x + bathRect.w / 2, bathRect.y + 3);

      // Density-shaded chambers (2 mol left in share, 1 mol right in 1-share)
      const densA = 2 / minState.share; // ranges 8 down to 3
      const densB = 1 / (1 - minState.share); // ranges 1.33 up to 3
      const shadeA = clamp((densA - 1.0) / 7.5, 0.1, 0.85);
      const shadeB = clamp((densB - 1.0) / 7.5, 0.1, 0.85);
      const pistonX = boxRect.x + minState.share * boxRect.w;

      ctx.fillStyle = mix(p.paper, p.cold, shadeA * 0.58);
      ctx.fillRect(boxRect.x, boxRect.y, pistonX - boxRect.x, boxRect.h);
      ctx.fillStyle = mix(p.paper, p.cold, shadeB * 0.58);
      ctx.fillRect(pistonX, boxRect.y, boxRect.x + boxRect.w - pistonX, boxRect.h);

      // Equilibrium dashed reference at 2/3
      const eqX = boxRect.x + (2 / 3) * boxRect.w;
      ctx.strokeStyle = withAlpha(p.ink2, 0.5);
      ctx.lineWidth = 1.2;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(eqX, boxRect.y);
      ctx.lineTo(eqX, boxRect.y + boxRect.h);
      ctx.stroke();
      ctx.setLineDash([]);

      // Rigid outer box walls
      ctx.strokeStyle = p.ink;
      ctx.lineWidth = 2.2;
      ctx.strokeRect(boxRect.x, boxRect.y, boxRect.w, boxRect.h);

      // Movable piston
      ctx.fillStyle = p.ink;
      ctx.fillRect(pistonX - 3, boxRect.y - 2, 6, boxRect.h + 4);
      ctx.fillStyle = p.accent;
      ctx.beginPath();
      ctx.arc(pistonX, boxRect.y + boxRect.h / 2, 4.5, 0, Math.PI * 2);
      ctx.fill();

      // Chamber labels (2 mol / 1 mol + live pressures)
      const leftW = pistonX - boxRect.x;
      const rightW = boxRect.x + boxRect.w - pistonX;
      ctx.font = `600 ${narrow ? 10 : 12}px ${p.fontUi}`;
      ctx.direction = 'ltr';
      ctx.fillStyle = p.ink;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const cy = boxRect.y + boxRect.h / 2;
      if (leftW > 56) {
        ctx.fillText(`2 mol · ${minState.pABar.toFixed(1)} bar`, boxRect.x + leftW / 2, cy);
      } else {
        ctx.fillText('2 mol', boxRect.x + leftW / 2, cy);
      }
      if (rightW > 56) {
        ctx.fillText(`1 mol · ${minState.pBBar.toFixed(1)} bar`, pistonX + rightW / 2, cy);
      } else {
        ctx.fillText('1 mol', pistonX + rightW / 2, cy);
      }
      ctx.restore();

      // Bottom two plots: left = ΔU (zoomed), right = ΔF and TΔS_tot = −ΔF
      const plotTop = stripH + 4;
      const plotH = vw.h - plotTop;
      const leftOuter: Box = narrow
        ? { x: 0, y: plotTop, w: vw.w, h: plotH * 0.48 }
        : { x: 0, y: plotTop, w: vw.w * 0.48, h: plotH };
      const rightOuter: Box = narrow
        ? { x: 0, y: plotTop + plotH * 0.48, w: vw.w, h: plotH * 0.52 }
        : { x: vw.w * 0.48, y: plotTop, w: vw.w * 0.52, h: plotH };

      const mPad = narrow ? { l: 54, r: 14, t: 24, b: 40 } : { l: 58, r: 16, t: 28, b: 42 };
      const leftBox = insetBox(leftOuter, mPad);
      const rightBox = insetBox(rightOuter, mPad);

      const xAxisBase = {
        min: 0.24,
        max: 0.68,
        ticks: [0.25, 0.35, 0.45, 0.55, 0.667],
        label: narrow ? L.shareAxisShort : L.shareAxis,
        format: (v: number) => (Math.abs(v - 0.667) < 0.01 ? '2/3' : v.toFixed(2)),
      };

      const pU = makePlot(leftBox, xAxisBase, {
        min: -40,
        max: 340,
        ticks: [0, 100, 200, 300],
        label: L.duAxis,
        format: (v) => fmtSigned(v, 0),
      });
      drawAxes(ctx, pU, p, { dir });

      ctx.save();
      ctx.beginPath();
      ctx.rect(leftBox.x, leftBox.y, leftBox.w, leftBox.h);
      ctx.clip();
      // Zero reference
      ctx.strokeStyle = withAlpha(p.ink2, 0.35);
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(leftBox.x, pU.py(0));
      ctx.lineTo(leftBox.x + leftBox.w, pU.py(0));
      ctx.stroke();
      ctx.setLineDash([]);

      // Faint comparison curve for the other gas
      const otherTrace = gas === 'vdw' ? idealTrace : vdwTrace;
      ctx.strokeStyle = withAlpha(p.hot, 0.25);
      ctx.lineWidth = 1.6;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      for (let i = 0; i < otherTrace.share.length; i++) {
        const sx = pU.px(otherTrace.share[i]);
        const sy = pU.py(otherTrace.energy[i] - otherTrace.energy[0]);
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.stroke();
      ctx.setLineDash([]);

      // Active ΔU curve
      ctx.strokeStyle = p.hot;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      for (let i = 0; i < trace.share.length; i++) {
        const sx = pU.px(trace.share[i]);
        const sy = pU.py(trace.energy[i] - trace.energy[0]);
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.stroke();
      drawMarker(ctx, pU, minState.share, minState.dU, p.hot, { guides: true, radius: 5.2 });
      ctx.restore();

      drawLegendRow(
        ctx,
        [{ color: p.hot, label: narrow ? L.legendDUShort : L.legendDU }],
        leftBox,
        leftBox.y - 12,
        legendFont,
        dir,
      );

      // Right plot: ΔF (blue) and TΔS_tot = −ΔF (gold/amber)
      const pF = makePlot(rightBox, xAxisBase, {
        min: -3100,
        max: 3100,
        ticks: [-3000, -1500, 0, 1500, 3000],
        label: L.dfAxis,
        format: (v) => fmtSigned(v, 0),
      });
      drawAxes(ctx, pF, p, { dir });

      ctx.save();
      ctx.beginPath();
      ctx.rect(rightBox.x, rightBox.y, rightBox.w, rightBox.h);
      ctx.clip();
      ctx.strokeStyle = withAlpha(p.ink2, 0.35);
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(rightBox.x, pF.py(0));
      ctx.lineTo(rightBox.x + rightBox.w, pF.py(0));
      ctx.stroke();
      ctx.setLineDash([]);

      // TΔS_tot = −ΔF curve (gold/amber)
      ctx.strokeStyle = p.energy;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      for (let i = 0; i < trace.share.length; i++) {
        const sx = pF.px(trace.share[i]);
        const sy = pF.py(BATH_T * trace.totalEntropyChange[i]);
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.stroke();

      // ΔF curve (blue)
      ctx.strokeStyle = p.cold;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      for (let i = 0; i < trace.share.length; i++) {
        const sx = pF.px(trace.share[i]);
        const sy = pF.py(trace.freeEnergy[i] - trace.freeEnergy[0]);
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.stroke();

      drawMarker(ctx, pF, minState.share, minState.tDsTot, p.energy, { guides: false, radius: 5 });
      drawMarker(ctx, pF, minState.share, minState.dF, p.cold, { guides: true, radius: 5.2 });
      ctx.restore();

      drawLegendRow(
        ctx,
        [
          { color: p.cold, label: narrow ? L.legendDFShort : L.legendDF },
          { color: p.energy, label: narrow ? L.legendTDStotShort : L.legendTDStot },
        ],
        rightBox,
        rightBox.y - 12,
        legendFont,
        dir,
      );
      return;
    }

    // ---- 'dent' view: subcritical van der Waals argon at 0.85 T_c
    const leftOuter: Box = narrow
      ? { x: 0, y: 0, w: vw.w, h: vw.h * 0.5 }
      : { x: 0, y: 0, w: vw.w * 0.5, h: vw.h };
    const rightOuter: Box = narrow
      ? { x: 0, y: vw.h * 0.5, w: vw.w, h: vw.h * 0.5 }
      : { x: vw.w * 0.5, y: 0, w: vw.w * 0.5, h: vw.h };

    const leftBox = insetBox(leftOuter, narrow ? { l: 54, r: 14, t: 28, b: 42 } : { l: 58, r: 16, t: 32, b: 44 });
    const rightBox = insetBox(rightOuter, narrow ? { l: 56, r: 14, t: 26, b: 42 } : { l: 60, r: 16, t: 32, b: 44 });

    // Left: tilted F(V) + P_coex V - G_coex vs V (L/mol), showing two equal wells and red non-convex dent
    const pTilt = makePlot(
      leftBox,
      { min: 0.04, max: 0.46, ticks: [0.05, 0.15, 0.25, 0.35, 0.45], label: narrow ? L.vAxisShort : L.vAxis, format: (v) => v.toFixed(2) },
      { min: -12, max: 82, ticks: [0, 20, 40, 60, 80], label: narrow ? L.tiltedAxisShort : L.tiltedAxis, format: (v) => fmtSigned(v, 0) },
    );
    drawAxes(ctx, pTilt, p, { dir });

    ctx.save();
    ctx.beginPath();
    ctx.rect(leftBox.x, leftBox.y, leftBox.w, leftBox.h);
    ctx.clip();

    // Common tangent line y = 0 kissing both wells
    ctx.strokeStyle = withAlpha(p.ink2, 0.55);
    ctx.lineWidth = 1.2;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(leftBox.x, pTilt.py(0));
    ctx.lineTo(leftBox.x + leftBox.w, pTilt.py(0));
    ctx.stroke();
    ctx.setLineDash([]);

    // Draw convex and dent segments distinctly
    ctx.lineWidth = 2.6;
    ctx.lineJoin = 'round';
    for (let i = 0; i < dent.vL.length - 1; i++) {
      if (dent.vL[i] > 0.46) break;
      const unstable = dent.isUnstable[i] === 1 || dent.isUnstable[i + 1] === 1;
      ctx.strokeStyle = unstable ? p.hot : p.cold;
      ctx.lineWidth = unstable ? 3.2 : 2.4;
      ctx.beginPath();
      ctx.moveTo(pTilt.px(dent.vL[i]), pTilt.py(dent.tiltedJ[i]));
      ctx.lineTo(pTilt.px(dent.vL[i + 1]), pTilt.py(dent.tiltedJ[i + 1]));
      ctx.stroke();
    }
    ctx.restore();

    drawLegendRow(
      ctx,
      [
        { color: p.cold, label: L.legendConvex },
        { color: p.hot, label: narrow ? L.legendDentShort : L.legendDent },
      ],
      leftBox,
      leftBox.y - 14,
      legendFont,
      dir,
    );

    // Right: multivalued G(P) swallowtail fold vs P (bar)
    const gMin = dent.gCoexKj - 0.22;
    const gMax = dent.gCoexKj + 0.20;
    const pSwallow = makePlot(
      rightBox,
      { min: 0, max: 35, ticks: [0, 10, 20, 30], label: narrow ? L.pAxisShort : L.pAxis, format: (v) => String(Math.round(v)) },
      { min: gMin, max: gMax, ticks: niceTicks(gMin, gMax, 5), label: L.gAxis, format: (v) => fmtSigned(v, 2) },
    );
    drawAxes(ctx, pSwallow, p, { dir });

    ctx.save();
    ctx.beginPath();
    ctx.rect(rightBox.x, rightBox.y, rightBox.w, rightBox.h);
    ctx.clip();

    // Draw liquid/vapor branches in ink/blue and unstable dent fold in red
    ctx.lineJoin = 'round';
    for (let i = 0; i < dent.pBar.length - 1; i++) {
      const unstable = dent.isUnstable[i] === 1 || dent.isUnstable[i + 1] === 1;
      ctx.strokeStyle = unstable ? p.hot : p.ink;
      ctx.lineWidth = unstable ? 2.8 : 2.4;
      ctx.beginPath();
      ctx.moveTo(pSwallow.px(dent.pBar[i]), pSwallow.py(dent.gKj[i]));
      ctx.lineTo(pSwallow.px(dent.pBar[i + 1]), pSwallow.py(dent.gKj[i + 1]));
      ctx.stroke();
    }

    // Coexistence crossing marker
    drawMarker(ctx, pSwallow, dent.pCoexBar, dent.gCoexKj, p.cold, { guides: true, radius: 5 });
    ctx.restore();

    drawLegendRow(
      ctx,
      [
        { color: p.ink, label: narrow ? L.legendHealthyShort : L.legendHealthy },
        { color: p.hot, label: narrow ? L.legendUnstableShort : L.legendUnstable },
        { color: p.cold, label: L.legendCoex, dot: true },
      ],
      rightBox,
      rightBox.y - 14,
      legendFont,
      dir,
    );
  };

  const { canvasRef, invalidate } = useFigureCanvas(draw, { worldWidth: 1, worldHeight: 1, animate: false });
  useEffect(invalidate, [view, temp, showEnvelope, gas, progress, narrow, props.lang]);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Enter') {
      setPlaying(false);
      setView((v) => VIEWS[(VIEWS.indexOf(v) + 1) % VIEWS.length]);
    } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      const stepDir = e.key === 'ArrowRight' ? 1 : -1;
      if (view === 'envelope') setTemp((t) => clamp(t + stepDir * 10, T_MIN, T_MAX));
      else if (view === 'minimization') {
        setPlaying(false);
        setProgress((pr) => clamp(Math.round((pr + stepDir * 0.04) * 50) / 50, 0, 1));
      } else return;
    } else if (e.key === ' ' && view === 'minimization') {
      if (!playing && progress >= 0.999) setProgress(0);
      setPlaying((pl) => !pl);
    } else return;
    e.preventDefault();
  };

  return (
    <SimShell
      fig={props.id}
      lang={props.lang}
      label={`${L.label} ${live} ${L.keys}`}
      canvasRef={canvasRef}
      aspect={narrow ? 0.72 : 1.95}
      live={live}
      onReset={() => {
        setPlaying(false);
        setView(base.view);
        setTemp(base.temp);
        setShowEnvelope(base.showEnvelope);
        setGas(base.gas);
        setProgress(base.progress);
      }}
      onKeyDown={onKeyDown}
      readout={
        <span class="gas-readout">
          {view === 'envelope' && (
            <>
              <span>
                {L.rTemp}: <bdi class="ltr"><output class="q" data-testid="temp-val">{`${Math.round(temp)} K`}</output></bdi>
              </span>
              <span>
                {L.rU}: <bdi class="ltr"><output class="q" data-testid="u-val">{activeEnv.uNorm.toFixed(2)}</output></bdi>
              </span>
              <span>
                {L.rS}: <bdi class="ltr"><output class="q" data-testid="s-val">{activeEnv.sNorm.toFixed(2)}</output></bdi>
              </span>
              <span>
                {L.rF}: <bdi class="ltr"><output class="q" data-testid="f-val">{fmtSigned(activeEnv.fNorm, 2)}</output></bdi>
              </span>
            </>
          )}
          {view === 'minimization' && (
            <>
              <span>
                {L.rShare}: <bdi class="ltr"><output class="q" data-testid="share-a">{minState.share.toFixed(3)}</output></bdi>
              </span>
              <span>
                {L.rDU}: <bdi class="ltr"><output class="q" data-testid="delta-u">{`${fmtSigned(minState.dU, 1, true)} J`}</output></bdi>
              </span>
              <span>
                {L.rDF}: <bdi class="ltr"><output class="q" data-testid="delta-f">{`${fmtSigned(minState.dF, 1)} J`}</output></bdi>
              </span>
              <span>
                {L.rTDS}: <bdi class="ltr"><output class="q" data-testid="t-ds-sys">{`${fmtSigned(minState.tDsSys, 1, true)} J`}</output></bdi>
              </span>
              <span>
                {L.rPeq}: <bdi class="ltr"><output class="q" data-testid="p-eq">{`${minState.pEqBar.toFixed(2)} bar`}</output></bdi>
              </span>
            </>
          )}
          {view === 'dent' && (
            <>
              <span>
                {L.rTsub}: <bdi class="ltr"><output class="q" data-testid="t-sub">{`${dent.tSub.toFixed(1)} K`}</output></bdi>
              </span>
              <span>
                {L.rBranches}: <bdi class="ltr"><output class="q" data-testid="branches">{String(dent.branches)}</output></bdi>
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
                onClick={() => {
                  setPlaying(false);
                  setView(v);
                }}
              >
                {L.viewName[v]}
              </button>
            ))}
          </div>

          {view === 'envelope' && (
            <>
              <div class="group">
                <button
                  type="button"
                  class={`toggle ${showEnvelope ? 'on' : ''}`}
                  aria-pressed={showEnvelope}
                  data-action="envelope"
                  onClick={() => setShowEnvelope((e) => !e)}
                >
                  {L.showEnvelope}
                </button>
              </div>
              <Slider
                label={L.tempSlider}
                min={T_MIN}
                max={T_MAX}
                step={5}
                value={temp}
                format={(v) => `${Math.round(v)} K`}
                onChange={(v) => setTemp(clamp(v, T_MIN, T_MAX))}
              />
            </>
          )}

          {view === 'minimization' && (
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
                <button
                  type="button"
                  class={`toggle ${playing ? 'on' : ''}`}
                  aria-pressed={playing}
                  data-action="play"
                  onClick={() => {
                    if (!playing && progress >= 0.999) setProgress(0);
                    setPlaying((pl) => !pl);
                  }}
                >
                  {playing ? L.pause : L.play}
                </button>
              </div>
              <Slider
                label={L.progressSlider}
                min={0}
                max={1}
                step={0.02}
                value={progress}
                format={(v) => `${Math.round(v * 100)}%`}
                onChange={(v) => {
                  setPlaying(false);
                  setProgress(clamp(v, 0, 1));
                }}
              />
            </>
          )}
        </>
      }
    />
  );
}
