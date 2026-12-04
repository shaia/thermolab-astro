/**
 * The fundamental relation S(U, V, N): equilibrium as maximum entropy, sequential constraint release,
 * and concavity vs convexity (lesson 9.1, figure fig-9-1a). Three views powered live by
 * src/physics/fundamental.ts:
 *
 *  1. `partition`: two Einstein solids (n_A = 40, n_B = 40·ratio, Q = 1100, ε = 5 k_B) showing
 *     (S_tot − S_max)/k_B against U_A/U_tot above, and the dimensionless slopes ε/(k_B T_A),
 *     ε/(k_B T_B) with their closing gap below.
 *  2. `constraints`: 2D entropy heatmap and contours S_tot(u_A, v_A) for a divided monatomic argon
 *     box (0.010 mol at 600 K in 0.5 L | 0.020 mol at 300 K in 2.5 L), stepping through locked,
 *     thermal, movable, and permeable internal walls.
 *  3. `concavity`: chord stability diagram comparing a concave ideal gas (C_V = +1.5 N k_B, stable)
 *     and a convex self-gravitating star (C = −1.5 N k_B, unstable), both with T > 0 at x = 0.
 *
 * Steps may set { view, ratio, shareA, stage, regime, split }.
 */

import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Lang } from '~/i18n';
import {
  compositeSlopesA,
  compositeSlopesB,
  compositeTotalEntropy,
  einsteinSolid,
  einsteinSolidEntropy,
  einsteinSolidTemperature,
  energyScan,
  K_B,
  M_ARGON,
  monatomicIdealGas,
  N_A,
  R_GAS,
  releaseComposite,
  selfGravitatingEntropy,
  type Composite,
} from '~/physics/fundamental';
import { motionAllowed } from '~/progress/settings';
import { markTask } from '~/progress/store';
import { subscribeSteps } from '~/ui/steps';
import { useFigureCanvas, type FrameInfo, type Palette } from './core/canvas';
import { arrow, mix, withAlpha } from './core/ink';
import { drawAxes, drawCurve, insetBox, makePlot, niceTicks } from './core/plot';
import SimShell, { Slider, type TaskDef } from './core/SimShell';
import { useNarrow } from './core/useNarrow';

export type PartitionView = 'partition' | 'constraints' | 'concavity';
export type ConstraintStage = 'locked' | 'thermal' | 'movable' | 'permeable';
export type ConcavityRegime = 'concave' | 'convex';
export type RatioOption = 1 | 3 | 10;
export type EntropyPartitionTaskId = 'find-peak' | 'release-wall' | 'convex-split';

export interface EntropyPartitionProps {
  id: string;
  lang: Lang;
  view?: PartitionView;
  ratio?: number;
  shareA?: number;
  stage?: ConstraintStage;
  regime?: ConcavityRegime;
  split?: number;
  tasks?: EntropyPartitionTaskId[];
}

const VIEW_LIST: readonly PartitionView[] = ['partition', 'constraints', 'concavity'];
const STAGE_LIST: readonly ConstraintStage[] = ['locked', 'thermal', 'movable', 'permeable'];
const REGIME_LIST: readonly ConcavityRegime[] = ['concave', 'convex'];
const RATIO_LIST: readonly RatioOption[] = [1, 3, 10];

const N_A_OSC = 40;
const Q_TOT = 1100;
const EPS = 5 * K_B;
const U_TOT = Q_TOT * EPS;

const SHARE_MIN = 0.03;
const SHARE_MAX = 0.95;
const SPLIT_MIN = 0.05;
const SPLIT_MAX = 0.4;

const GRID_N = 80;
const UV_MIN = 0.06;
const UV_MAX = 0.94;
const CONTOUR_LEVELS = [-0.005, -0.015, -0.03, -0.05, -0.08, -0.12, -0.17];

const MINUS = '−';
const iso = (s: string) => `⁦${s}⁩`;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function snapRatio(r: number | undefined): RatioOption {
  if (typeof r !== 'number' || !Number.isFinite(r)) return 10;
  let best: RatioOption = 10;
  let dist = Infinity;
  for (const c of RATIO_LIST) {
    const d = Math.abs(r - c);
    if (d < dist) {
      dist = d;
      best = c;
    }
  }
  return best;
}

const fmtSigned = (v: number, digits = 1, showPlus = false) => {
  const rounded = Math.abs(v).toFixed(digits);
  if (Number(rounded) === 0) return (showPlus ? '+' : '') + (0).toFixed(digits);
  if (v < 0) return MINUS + rounded;
  return (showPlus ? '+' : '') + rounded;
};

const OUT_STYLE = { fontWeight: 600, color: 'var(--ink)' } as const;

const STRINGS = {
  en: {
    task: {
      'find-peak': 'Slide U_A / U_tot to the entropy peak (or press Equilibrate) for two different ratios. What happens to the gap between ε/(k_B T_A) and ε/(k_B T_B) directly under the peak?',
      'release-wall': 'Open the Constraints view and step from Locked through Thermal, Movable, and Permeable. Why does perforating the wall at the final stage produce ΔS_step = 0?',
      'convex-split': 'Open the Concavity view and compare Ideal gas against Self-gravitating star at the same split. Why does splitting lower S for the gas yet raise S for the star?',
    } satisfies Record<EntropyPartitionTaskId, string>,
    label:
      'Live figure: total entropy and inverse-temperature slopes of two Einstein solids, constrained entropy contours of a divided argon box, and concavity versus convexity chord stability.',
    keys: 'Keys: Enter switches view; left and right arrows adjust the active slider or constraint stage.',
    viewGroup: 'view',
    view: {
      partition: '1 · Entropy peak',
      constraints: '2 · Constraints',
      concavity: '3 · Concavity',
    } satisfies Record<PartitionView, string>,
    ratioGroup: 'oscillator ratio n_A : n_B',
    shareLabel: 'energy share U_A / U_tot',
    sweep: 'Sweep',
    pause: 'Pause',
    equilibrate: 'Equilibrate',
    stageGroup: 'internal wall stage',
    stage: {
      locked: 'Locked',
      thermal: 'Thermal',
      movable: 'Movable',
      permeable: 'Permeable',
    } satisfies Record<ConstraintStage, string>,
    regimeGroup: 'system curvature',
    regime: {
      concave: 'Ideal gas (concave)',
      convex: 'Self-gravitating star (convex)',
    } satisfies Record<ConcavityRegime, string>,
    splitLabel: 'energy split δ = ΔU / |U_0|',
    xShare: 'energy share U_A / U_tot',
    yDeltaS: '(S_tot − S_max) / k_B',
    ySlope: 'slope ε / (k_B T)',
    peakLabel: 'peak',
    xUShare: 'energy share u_A = U_A / U_tot',
    yVShare: 'volume share v_A = V_A / V_tot',
    ridgeLabel: 'T_A = T_B (u_A = 1/3)',
    muEqualNote: 'μ_A = μ_B already! (ΔS_step = 0)',
    xShift: 'energy shift (U − U_0) / |U_0|',
    yEntropyUnit: '(S − S_0) / (N k_B)',
    tangentNote: 'same T > 0',
    stable: 'Stable',
    unstable: 'Unstable',
    readoutShare: 'U_A / U_tot',
    readoutDeltaS: 'ΔS',
    readoutGap: 'slope gap',
    readoutHeatCap: 'heat capacity',
    readoutChord: 'ΔS_split / (N k_B)',
    readoutStability: 'stability',
    permeableReadoutNote: 'perforating adds ΔS_step = 0.0000 J/K (μ_A = μ_B)',
    describePartition: (share: number, ds: number, tA: number, tB: number, gap: number) =>
      `Partition view: U_A/U_tot = ${share.toFixed(3)}, S_tot − S_max = ${fmtSigned(ds, 1)} k_B, T_A = ${tA.toFixed(1)} K, T_B = ${tB.toFixed(1)} K, slope gap = ${gap.toFixed(3)}.`,
    describeConstraints: (stage: string, tA: number, tB: number, pA: number, pB: number, ds: number) =>
      `Constraints view (${stage}): T_A = ${tA.toFixed(1)} K, T_B = ${tB.toFixed(1)} K, P_A = ${pA.toFixed(1)} kPa, P_B = ${pB.toFixed(1)} kPa, ΔS = ${fmtSigned(ds, 4, true)} J/K.`,
    describeConcavity: (regime: string, split: number, chord: number, stability: string) =>
      `Concavity view (${regime}), split = ${split.toFixed(2)}: chord ΔS = ${fmtSigned(chord, 3, true)} N k_B, ${stability}.`,
  },
  he: {
    task: {
      'find-peak': `הזיזו את ${iso('U_A / U_tot')} אל שיא האנטרופיה (או לחצו על שיווי משקל) עבור שני יחסים שונים. מה קורה לפער בין ${iso('ε/(k_B T_A)')} ל-${iso('ε/(k_B T_B)')} בדיוק מתחת לשיא?`,
      'release-wall': `עברו לתצוגת האילוצים והתקדמו ממחיצה נעולה אל תרמית, ניידת וחדירה. מדוע ניקוב המחיצה בשלב האחרון מוסיף ${iso('ΔS_step = 0')}?`,
      'convex-split': `עברו לתצוגת הקעירות והשוו בין הגז האידיאלי לכוכב הכבידתי באותו פיצול. מדוע הפיצול מקטין את ${iso('S')} בגז אך מגדיל את ${iso('S')} בכוכב?`,
    } satisfies Record<EntropyPartitionTaskId, string>,
    label:
      'איור חי: האנטרופיה הכוללת ושיפועי הופכי הטמפרטורה של שני מוצקי איינשטיין, מפת קווי גובה של אנטרופיה בקופסת ארגון מחולקת, ודיאגרמת מיתר של קעירות מול קמירות.',
    keys: `במקלדת: ${iso('Enter')} מחליף תצוגה; חיצי ימין ושמאל משנים את המחוון או את שלב המחיצה.`,
    viewGroup: 'תצוגה',
    view: {
      partition: '1 · שיא האנטרופיה',
      constraints: '2 · שחרור אילוצים',
      concavity: '3 · קעירות ויציבות',
    } satisfies Record<PartitionView, string>,
    ratioGroup: `יחס מתנדים ${iso('n_A : n_B')}`,
    shareLabel: `חלק האנרגיה ${iso('U_A / U_tot')}`,
    sweep: 'סריקה',
    pause: 'עצירה',
    equilibrate: 'שיווי משקל',
    stageGroup: 'שלב המחיצה הפנימית',
    stage: {
      locked: 'נעולה',
      thermal: 'תרמית',
      movable: 'ניידת',
      permeable: 'חדירה',
    } satisfies Record<ConstraintStage, string>,
    regimeGroup: 'עקמומיות המערכת',
    regime: {
      concave: `גז אידיאלי (${iso('S')} קעורה)`,
      convex: `כוכב כבידתי (${iso('S')} קמורה)`,
    } satisfies Record<ConcavityRegime, string>,
    splitLabel: `פיצול אנרגיה ${iso('δ = ΔU / |U_0|')}`,
    xShare: `חלק האנרגיה ${iso('U_A / U_tot')}`,
    yDeltaS: `${iso('(S_tot − S_max) / k_B')}`,
    ySlope: `שיפוע ${iso('ε / (k_B T)')}`,
    peakLabel: 'שיא',
    xUShare: `חלק האנרגיה ${iso('u_A = U_A / U_tot')}`,
    yVShare: `חלק הנפח ${iso('v_A = V_A / V_tot')}`,
    ridgeLabel: `${iso('T_A = T_B (u_A = 1/3)')}`,
    muEqualNote: `כבר ${iso('μ_A = μ_B')}! (${iso('ΔS_step = 0')})`,
    xShift: `הסטת אנרגיה ${iso('(U − U_0) / |U_0|')}`,
    yEntropyUnit: `${iso('(S − S_0) / (N k_B)')}`,
    tangentNote: `אותה ${iso('T > 0')}`,
    stable: 'יציב',
    unstable: 'לא יציב',
    readoutShare: 'U_A / U_tot',
    readoutDeltaS: 'ΔS',
    readoutGap: 'פער שיפועים',
    readoutHeatCap: 'קיבול חום',
    readoutChord: 'ΔS_split / (N k_B)',
    readoutStability: 'יציבות',
    permeableReadoutNote: `ניקוב המחיצה מוסיף ${iso('ΔS_step = 0.0000 J/K')} (${iso('μ_A = μ_B')})`,
    describePartition: (share: number, ds: number, tA: number, tB: number, gap: number) =>
      `תצוגת חלוקה: ${iso(`U_A/U_tot = ${share.toFixed(3)}`)}, ${iso(`S_tot − S_max = ${fmtSigned(ds, 1)} k_B`)}, ${iso(`T_A = ${tA.toFixed(1)} K`)}, ${iso(`T_B = ${tB.toFixed(1)} K`)}, פער שיפועים ${iso(gap.toFixed(3))}.`,
    describeConstraints: (stage: string, tA: number, tB: number, pA: number, pB: number, ds: number) =>
      `תצוגת אילוצים (${stage}): ${iso(`T_A = ${tA.toFixed(1)} K`)}, ${iso(`T_B = ${tB.toFixed(1)} K`)}, ${iso(`P_A = ${pA.toFixed(1)} kPa`)}, ${iso(`P_B = ${pB.toFixed(1)} kPa`)}, ${iso(`ΔS = ${fmtSigned(ds, 4, true)} J/K`)}.`,
    describeConcavity: (regime: string, split: number, chord: number, stability: string) =>
      `תצוגת קעירות (${regime}), פיצול ${iso(split.toFixed(2))}: הפרש מיתר ${iso(`${fmtSigned(chord, 3, true)} N k_B`)}, ${stability}.`,
  },
} satisfies Record<Lang, unknown>;

interface ArgonModel {
  locked: Composite;
  thermal: Composite;
  movable: Composite;
  sLocked: number;
  sMax: number;
  uTot: number;
  vTot: number;
  grid: Float64Array;
}

function buildArgonModel(): ArgonModel {
  const gas = monatomicIdealGas(M_ARGON);
  const nA = 0.01 * N_A;
  const nB = 0.02 * N_A;
  const uA0 = 1.5 * 0.01 * R_GAS * 600;
  const uB0 = 1.5 * 0.02 * R_GAS * 300;
  const vA0 = 0.5e-3;
  const vB0 = 2.5e-3;
  const uTot = uA0 + uB0;
  const vTot = vA0 + vB0;

  const locked: Composite = {
    relationA: gas,
    relationB: gas,
    a: { energy: uA0, volume: vA0, number: nA },
    b: { energy: uB0, volume: vB0, number: nB },
  };
  const thermal = releaseComposite(locked, ['energy']);
  const movable = releaseComposite(locked, ['energy', 'volume']);
  const sLocked = compositeTotalEntropy(locked);
  const sMax = compositeTotalEntropy(movable);

  // Precompute GRID_N x GRID_N entropy deficit S_tot(u, v) - S_max
  const grid = new Float64Array(GRID_N * GRID_N);
  for (let iy = 0; iy < GRID_N; iy++) {
    const vShare = UV_MIN + ((UV_MAX - UV_MIN) * iy) / (GRID_N - 1);
    const vA = vShare * vTot;
    const vB = vTot - vA;
    for (let ix = 0; ix < GRID_N; ix++) {
      const uShare = UV_MIN + ((UV_MAX - UV_MIN) * ix) / (GRID_N - 1);
      const uA = uShare * uTot;
      const uB = uTot - uA;
      grid[iy * GRID_N + ix] = gas(uA, vA, nA) + gas(uB, vB, nB) - sMax;
    }
  }

  return { locked, thermal, movable, sLocked, sMax, uTot, vTot, grid };
}

function parseRgb(c: string): [number, number, number] {
  const s = c.trim();
  if (s.startsWith('#')) {
    const h = s.slice(1);
    const full = h.length === 3 ? h.split('').map((ch) => ch + ch).join('') : h;
    const n = parseInt(full.slice(0, 6), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  const m = s.match(/rgba?\(([^)]+)\)/);
  if (m) {
    const parts = m[1].split(',').map((x) => parseFloat(x));
    return [parts[0] || 0, parts[1] || 0, parts[2] || 0];
  }
  return [128, 128, 128];
}

function lerpRgb(a: [number, number, number], b: [number, number, number], t: number): [number, number, number] {
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
  ];
}

function buildHeatmapCanvas(grid: Float64Array, p: Palette): HTMLCanvasElement {
  const off = document.createElement('canvas');
  off.width = GRID_N;
  off.height = GRID_N;
  const octx = off.getContext('2d');
  if (!octx) return off;
  const img = octx.createImageData(GRID_N, GRID_N);
  const c0 = parseRgb(mix(p.paper2, p.cold, 0.25));
  const c1 = parseRgb(mix(p.paper2, p.velocity, 0.55));
  const c2 = parseRgb(mix(p.paper2, p.entropy, 0.62));
  const c3 = parseRgb(mix(p.paper, p.energy, 0.65));

  const span = 0.2;
  for (let iy = 0; iy < GRID_N; iy++) {
    const rowFlip = GRID_N - 1 - iy;
    for (let ix = 0; ix < GRID_N; ix++) {
      const ds = grid[iy * GRID_N + ix];
      const u = clamp(1 + ds / span, 0, 1);
      const t = Math.pow(u, 0.72);
      let rgb: [number, number, number];
      if (t < 0.4) rgb = lerpRgb(c0, c1, t / 0.4);
      else if (t < 0.78) rgb = lerpRgb(c1, c2, (t - 0.4) / 0.38);
      else rgb = lerpRgb(c2, c3, (t - 0.78) / 0.22);
      const idx = (rowFlip * GRID_N + ix) * 4;
      img.data[idx] = rgb[0];
      img.data[idx + 1] = rgb[1];
      img.data[idx + 2] = rgb[2];
      img.data[idx + 3] = 230;
    }
  }
  octx.putImageData(img, 0, 0);
  return off;
}

/** Marching-squares iso-contour segments for a single threshold on the GRID_N x GRID_N grid. */
function drawContours(
  ctx: CanvasRenderingContext2D,
  grid: Float64Array,
  levels: readonly number[],
  px: (u: number) => number,
  py: (v: number) => number,
  strokeStyle: string,
) {
  ctx.save();
  ctx.strokeStyle = strokeStyle;
  ctx.lineWidth = 1.1;
  const du = (UV_MAX - UV_MIN) / (GRID_N - 1);
  const dv = (UV_MAX - UV_MIN) / (GRID_N - 1);

  for (const level of levels) {
    ctx.beginPath();
    for (let iy = 0; iy < GRID_N - 1; iy++) {
      const v0 = UV_MIN + iy * dv;
      const v1 = v0 + dv;
      for (let ix = 0; ix < GRID_N - 1; ix++) {
        const u0 = UV_MIN + ix * du;
        const u1 = u0 + du;
        const z00 = grid[iy * GRID_N + ix] - level;
        const z10 = grid[iy * GRID_N + ix + 1] - level;
        const z11 = grid[(iy + 1) * GRID_N + ix + 1] - level;
        const z01 = grid[(iy + 1) * GRID_N + ix] - level;

        const pts: [number, number][] = [];
        const cross = (za: number, zb: number, ua: number, va: number, ub: number, vb: number) => {
          if ((za < 0 && zb >= 0) || (za >= 0 && zb < 0)) {
            const t = za / (za - zb);
            pts.push([ua + (ub - ua) * t, va + (vb - va) * t]);
          }
        };
        cross(z00, z10, u0, v0, u1, v0);
        cross(z10, z11, u1, v0, u1, v1);
        cross(z11, z01, u1, v1, u0, v1);
        cross(z01, z00, u0, v1, u0, v0);

        if (pts.length === 2) {
          ctx.moveTo(px(pts[0][0]), py(pts[0][1]));
          ctx.lineTo(px(pts[1][0]), py(pts[1][1]));
        } else if (pts.length === 4) {
          ctx.moveTo(px(pts[0][0]), py(pts[0][1]));
          ctx.lineTo(px(pts[1][0]), py(pts[1][1]));
          ctx.moveTo(px(pts[2][0]), py(pts[2][1]));
          ctx.lineTo(px(pts[3][0]), py(pts[3][1]));
        }
      }
    }
    ctx.stroke();
  }
  ctx.restore();
}

/** Dimensionless entropy shift (S(x) - S(0)) / (N k_B) for concave ideal gas vs convex self-gravitating star. */
function concavityCurve(regime: ConcavityRegime, x: number): number {
  if (regime === 'concave') return 1.5 * Math.log(1 + x);
  // Uses selfGravitatingEntropy directly: S(-(1 - x), 1, 1) / k_B = -1.5 ln(1 - x)
  return selfGravitatingEntropy(-(1 - x), 1, 1) / K_B;
}

export default function EntropyPartition(props: EntropyPartitionProps) {
  const L = STRINGS[props.lang];
  const dir = props.lang === 'he' ? 'rtl' : 'ltr';
  const narrow = useNarrow();

  const base = {
    view: (props.view && VIEW_LIST.includes(props.view) ? props.view : 'partition') as PartitionView,
    ratio: snapRatio(props.ratio),
    shareA: clamp(props.shareA ?? 0.5, SHARE_MIN, SHARE_MAX),
    stage: (props.stage && STAGE_LIST.includes(props.stage) ? props.stage : 'locked') as ConstraintStage,
    regime: (props.regime && REGIME_LIST.includes(props.regime) ? props.regime : 'concave') as ConcavityRegime,
    split: clamp(props.split ?? 0.25, 0, SPLIT_MAX),
  };

  const [view, setView] = useState<PartitionView>(base.view);
  const [ratio, setRatio] = useState<RatioOption>(base.ratio);
  const [shareA, setShareA] = useState<number>(base.shareA);
  const [sweeping, setSweeping] = useState<boolean>(false);
  const [stage, setStage] = useState<ConstraintStage>(base.stage);
  const [regime, setRegime] = useState<ConcavityRegime>(base.regime);
  const [split, setSplit] = useState<number>(base.split);
  const [live, setLive] = useState<string>('');

  const heatmapCache = useRef<{ key: string; canvas: HTMLCanvasElement } | null>(null);
  const seen = useRef({ peakRatios: new Set<RatioOption>(), stages: new Set<ConstraintStage>([base.stage]), regimes: new Set<ConcavityRegime>([base.regime]) });
  const tasks: TaskDef[] = (props.tasks ?? []).map((id) => ({ id, label: L.task[id] }));

  // Subscribe to scrollytelling <Step> announcements
  useEffect(
    () =>
      subscribeSteps(props.id, (st) => {
        if (typeof st.view === 'string' && (VIEW_LIST as readonly string[]).includes(st.view)) {
          setView(st.view as PartitionView);
          setSweeping(false);
        }
        if (typeof st.ratio === 'number') setRatio(snapRatio(st.ratio));
        if (typeof st.shareA === 'number' && Number.isFinite(st.shareA)) {
          setSweeping(false);
          setShareA(clamp(st.shareA, SHARE_MIN, SHARE_MAX));
        }
        if (typeof st.stage === 'string' && (STAGE_LIST as readonly string[]).includes(st.stage)) {
          setStage(st.stage as ConstraintStage);
        }
        if (typeof st.regime === 'string' && (REGIME_LIST as readonly string[]).includes(st.regime)) {
          setRegime(st.regime as ConcavityRegime);
        }
        if (typeof st.split === 'number' && Number.isFinite(st.split)) {
          setSplit(clamp(st.split, 0, SPLIT_MAX));
        }
      }),
    [props.id],
  );

  // Smooth sweep loop when Sweeping is active in partition view
  useEffect(() => {
    if (!sweeping || view !== 'partition') return;
    if (!motionAllowed()) {
      setSweeping(false);
      return;
    }
    let raf = 0;
    let last = performance.now();
    let direction = 1;
    const step = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      setShareA((prev) => {
        let next = prev + direction * dt * 0.18;
        if (next >= SHARE_MAX) {
          next = SHARE_MAX;
          direction = -1;
        } else if (next <= SHARE_MIN) {
          next = SHARE_MIN;
          direction = 1;
        }
        return next;
      });
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [sweeping, view]);

  // View 1 physics: Einstein solid pair
  const nA = N_A_OSC;
  const nB = N_A_OSC * ratio;
  const eqShare = nA / (nA + nB);

  const partitionData = useMemo(() => {
    const solid = einsteinSolid(EPS);
    const comp: Composite = {
      relationA: solid,
      relationB: solid,
      a: { energy: eqShare * U_TOT, volume: 1, number: nA },
      b: { energy: (1 - eqShare) * U_TOT, volume: 1, number: nB },
    };
    const scan = energyScan(comp, 321, 0.02);
    const sMax = compositeTotalEntropy(comp);
    let minDeficit = 0;
    for (let i = 0; i < scan.sTot.length; i++) {
      const share = scan.uA[i] / U_TOT;
      if (share >= SHARE_MIN && share <= SHARE_MAX) {
        const d = (scan.sTot[i] - sMax) / K_B;
        if (d < minDeficit) minDeficit = d;
      }
    }
    return { scan, sMax, minDeficit };
  }, [ratio, nA, nB, eqShare]);

  const uA = shareA * U_TOT;
  const uB = U_TOT - uA;
  const sCur = einsteinSolidEntropy(uA, nA, EPS) + einsteinSolidEntropy(uB, nB, EPS);
  const deltaSOverKb = (sCur - partitionData.sMax) / K_B;
  const tA = einsteinSolidTemperature(uA, nA, EPS);
  const tB = einsteinSolidTemperature(uB, nB, EPS);
  const slopeA = EPS / (K_B * tA);
  const slopeB = EPS / (K_B * tB);
  const slopeGap = Math.abs(slopeA - slopeB);

  // View 2 physics: Divided Argon box (Problem 5)
  const argon = useMemo(() => buildArgonModel(), []);
  const activeBox = stage === 'locked' ? argon.locked : stage === 'thermal' ? argon.thermal : argon.movable;
  const activeSlopes = useMemo(
    () => ({
      a: compositeSlopesA(activeBox),
      b: compositeSlopesB(activeBox),
      dS: compositeTotalEntropy(activeBox) - argon.sLocked,
    }),
    [activeBox, argon.sLocked],
  );

  // View 3 physics: Concavity vs Convexity
  const chordDelta = 0.5 * (concavityCurve(regime, split) + concavityCurve(regime, -split));
  const heatCapText = regime === 'concave' ? `+1.50 N k_B` : `${MINUS}1.50 N k_B`;
  const stabilityText = regime === 'concave' ? L.stable : L.unstable;

  // Task completion & aria-live announcements
  useEffect(() => {
    const s = seen.current;
    if (view === 'partition') {
      if (Math.abs(shareA - eqShare) < 0.015) s.peakRatios.add(ratio);
      if (props.tasks?.includes('find-peak') && s.peakRatios.size >= 2) markTask(`${props.id}:find-peak`);
      setLive(L.describePartition(shareA, deltaSOverKb, tA, tB, slopeGap));
    } else if (view === 'constraints') {
      s.stages.add(stage);
      if (props.tasks?.includes('release-wall') && s.stages.has('thermal') && s.stages.has('movable') && s.stages.has('permeable')) {
        markTask(`${props.id}:release-wall`);
      }
      setLive(
        L.describeConstraints(
          L.stage[stage],
          activeSlopes.a.temperature,
          activeSlopes.b.temperature,
          activeSlopes.a.pressure / 1e3,
          activeSlopes.b.pressure / 1e3,
          activeSlopes.dS,
        ),
      );
    } else {
      s.regimes.add(regime);
      if (props.tasks?.includes('convex-split') && s.regimes.has('concave') && s.regimes.has('convex')) {
        markTask(`${props.id}:convex-split`);
      }
      setLive(L.describeConcavity(L.regime[regime], split, chordDelta, stabilityText));
    }
  }, [view, ratio, Math.round(shareA * 50), stage, regime, Math.round(split * 50)]);

  const draw = ({ ctx, view: vw, palette: p }: FrameInfo) => {
    if (view === 'partition') {
      drawPartitionView(ctx, vw, p);
    } else if (view === 'constraints') {
      drawConstraintsView(ctx, vw, p);
    } else {
      drawConcavityView(ctx, vw, p);
    }
  };

  const drawPartitionView = (ctx: CanvasRenderingContext2D, vw: { w: number; h: number }, p: Palette) => {
    const padL = narrow ? 54 : 62;
    const padR = 16;
    const topRegion = { x: 0, y: 0, w: vw.w, h: vw.h * 0.5 };
    const botRegion = { x: 0, y: vw.h * 0.5, w: vw.w, h: vw.h * 0.5 };
    const topBox = insetBox(topRegion, { l: padL, r: padR, t: 22, b: 14 });
    const botBox = insetBox(botRegion, { l: padL, r: padR, t: 20, b: 44 });

    const xTicks = [0, 0.2, 0.4, 0.6, 0.8, 1];
    const minY = Math.min(-40, Math.floor((partitionData.minDeficit * 1.08) / 20) * 20);
    const maxY = Math.max(8, Math.abs(minY) * 0.08);
    const topPlot = makePlot(
      topBox,
      { min: 0, max: 1, ticks: xTicks, format: () => '' },
      { min: minY, max: maxY, ticks: niceTicks(minY, 0, 4), label: L.yDeltaS, format: (v) => fmtSigned(v, 0) },
    );

    const slopeMax = ratio === 1 ? 1.0 : ratio === 3 ? 1.5 : 2.5;
    const botPlot = makePlot(
      botBox,
      { min: 0, max: 1, ticks: xTicks, label: L.xShare, format: (v) => v.toFixed(1) },
      { min: 0, max: slopeMax, ticks: niceTicks(0, slopeMax, 4), label: L.ySlope, format: (v) => v.toFixed(1) },
    );

    drawAxes(ctx, topPlot, p, { dir });
    drawAxes(ctx, botPlot, p, { dir });

    // Subtle horizontal zero line on top plot
    ctx.save();
    ctx.strokeStyle = withAlpha(p.ink2, 0.45);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(topBox.x, topPlot.py(0));
    ctx.lineTo(topBox.x + topBox.w, topPlot.py(0));
    ctx.stroke();
    ctx.restore();

    // Shared vertical dashed equilibrium line spanning both plots
    const xEq = topPlot.px(eqShare);
    ctx.save();
    ctx.strokeStyle = withAlpha(p.ink2, 0.72);
    ctx.lineWidth = 1.4;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(xEq, topBox.y);
    ctx.lineTo(xEq, botBox.y + botBox.h);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.font = `600 11px ${p.fontUi}`;
    ctx.fillStyle = p.ink2;
    ctx.direction = dir;
    ctx.textAlign = eqShare < 0.25 ? 'left' : 'center';
    ctx.textBaseline = 'bottom';
    const peakTag = `${L.peakLabel} (${eqShare.toFixed(2)})`;
    ctx.fillText(peakTag, eqShare < 0.25 ? xEq + 5 : xEq, topBox.y - 3);
    ctx.restore();

    // Top curve: (S_tot - S_max)/k_B from energyScan
    ctx.save();
    ctx.beginPath();
    ctx.rect(topBox.x, topBox.y, topBox.w, topBox.h);
    ctx.clip();
    const { uA: scanU, sTot: scanS } = partitionData.scan;
    ctx.strokeStyle = p.entropy;
    ctx.lineWidth = 2.6;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let i = 0; i < scanU.length; i++) {
      const sx = topPlot.px(scanU[i] / U_TOT);
      const sy = topPlot.py((scanS[i] - partitionData.sMax) / K_B);
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.stroke();
    ctx.restore();

    // Bottom curves: dimensionless slopes ε/(k_B T_A) and ε/(k_B T_B)
    drawCurve(
      ctx,
      botPlot,
      (x) => (x > 0.005 ? EPS / (K_B * einsteinSolidTemperature(x * U_TOT, nA, EPS)) : Number.NaN),
      { color: p.hot, width: 2.3, samples: 180 },
    );
    drawCurve(
      ctx,
      botPlot,
      (x) => (x < 0.995 ? EPS / (K_B * einsteinSolidTemperature((1 - x) * U_TOT, nB, EPS)) : Number.NaN),
      { color: p.velocity, width: 2.3, samples: 180 },
    );

    // Current share vertical hairline + dots + closing slope-gap segment
    const xCur = topPlot.px(shareA);
    const yCurS = topPlot.py(deltaSOverKb);
    const yCurA = botPlot.py(clamp(slopeA, 0, slopeMax));
    const yCurB = botPlot.py(clamp(slopeB, 0, slopeMax));

    ctx.save();
    ctx.strokeStyle = withAlpha(p.accent, 0.32);
    ctx.lineWidth = 1.1;
    ctx.setLineDash([2, 3]);
    ctx.beginPath();
    ctx.moveTo(xCur, topBox.y);
    ctx.lineTo(xCur, botBox.y + botBox.h);
    ctx.stroke();
    ctx.setLineDash([]);

    // Vertical dotted gap segment between the two slopes
    ctx.strokeStyle = p.accent;
    ctx.lineWidth = 2.4;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(xCur, yCurA);
    ctx.lineTo(xCur, yCurB);
    ctx.stroke();
    ctx.setLineDash([]);

    // Top dot on S_tot curve
    ctx.fillStyle = p.accent;
    ctx.strokeStyle = p.paper;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(xCur, clamp(yCurS, topBox.y + 2, topBox.y + topBox.h - 2), 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Bottom dots on slope A and slope B
    for (const [yy, col] of [
      [yCurA, p.hot],
      [yCurB, p.velocity],
    ] as const) {
      ctx.fillStyle = col;
      ctx.strokeStyle = p.paper;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(xCur, yy, 4.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Legend on bottom plot
    ctx.font = `600 11.5px ${p.fontUi}`;
    ctx.direction = 'ltr';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    const ly = botBox.y - 4;
    const rx = botBox.x + botBox.w - 4;
    const tBLabel = '— ε / (k_B T_B)';
    ctx.fillStyle = p.velocity;
    ctx.fillText(tBLabel, rx, ly);
    const wB = ctx.measureText(tBLabel).width;
    ctx.fillStyle = p.hot;
    ctx.fillText('— ε / (k_B T_A)', rx - wB - 14, ly);

    // Ratio badge in top-right corner of top plot
    ctx.fillStyle = p.ink2;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillText(`n_A : n_B = 1 : ${ratio}  (${nA} : ${nB})`, topBox.x + topBox.w - 4, topBox.y - 3);
    ctx.restore();
  };

  const drawConstraintsView = (ctx: CanvasRenderingContext2D, vw: { w: number; h: number }, p: Palette) => {
    const padL = narrow ? 54 : 62;
    const padR = 18;
    const box = insetBox({ x: 0, y: 0, w: vw.w, h: vw.h }, { l: padL, r: padR, t: 26, b: 46 });
    const ticks = [0.1, 0.3, 0.5, 0.7, 0.9];
    const plot = makePlot(
      box,
      { min: UV_MIN, max: UV_MAX, ticks, label: L.xUShare, format: (v) => v.toFixed(1) },
      { min: UV_MIN, max: UV_MAX, ticks, label: L.yVShare, format: (v) => v.toFixed(1) },
    );

    // Cached heatmap canvas (rebuilt only on palette/theme change)
    const cacheKey = `${p.paper}|${p.paper2}|${p.cold}|${p.entropy}|${p.energy}`;
    if (!heatmapCache.current || heatmapCache.current.key !== cacheKey) {
      heatmapCache.current = { key: cacheKey, canvas: buildHeatmapCanvas(argon.grid, p) };
    }

    ctx.save();
    ctx.beginPath();
    ctx.rect(box.x, box.y, box.w, box.h);
    ctx.clip();
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(heatmapCache.current.canvas, box.x, box.y, box.w, box.h);
    drawContours(ctx, argon.grid, CONTOUR_LEVELS, plot.px, plot.py, withAlpha(p.ink, 0.3));

    // Equal-temperature ridge u_A = 1/3
    const xRidge = plot.px(1 / 3);
    ctx.strokeStyle = withAlpha(p.ink, 0.72);
    ctx.lineWidth = 1.5;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.moveTo(xRidge, box.y);
    ctx.lineTo(xRidge, box.y + box.h);
    ctx.stroke();
    ctx.setLineDash([]);

    // Ridge label
    ctx.font = `600 11px ${p.fontUi}`;
    ctx.direction = 'ltr';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = withAlpha(p.paper, 0.9);
    ctx.strokeText(L.ridgeLabel, xRidge + 6, box.y + 8);
    ctx.fillStyle = p.ink;
    ctx.fillText(L.ridgeLabel, xRidge + 6, box.y + 8);
    ctx.restore();

    drawAxes(ctx, plot, p, { dir, grid: false });

    const pLock = [plot.px(0.5), plot.py(1 / 6)] as const;
    const pTherm = [plot.px(1 / 3), plot.py(1 / 6)] as const;
    const pMov = [plot.px(1 / 3), plot.py(1 / 3)] as const;

    // Path segments between stages
    const seg1Active = stage !== 'locked';
    const seg2Active = stage === 'movable' || stage === 'permeable';

    arrow(ctx, pLock[0] - 6, pLock[1], pTherm[0] + 7, pTherm[1], {
      color: seg1Active ? p.accent : withAlpha(p.ink2, 0.45),
      width: seg1Active ? 2.8 : 1.6,
      head: 8,
    });
    arrow(ctx, pTherm[0], pTherm[1] - 6, pMov[0], pMov[1] + 7, {
      color: seg2Active ? p.accent : withAlpha(p.ink2, 0.45),
      width: seg2Active ? 2.8 : 1.6,
      head: 8,
    });

    // Draw the 3 equilibrium/initial points
    const drawNode = (pt: readonly [number, number], label: string, dx: number, dy: number, active: boolean) => {
      ctx.save();
      if (active) {
        ctx.strokeStyle = withAlpha(p.accent, 0.45);
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(pt[0], pt[1], 10, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.fillStyle = active ? p.accent : p.paper;
      ctx.strokeStyle = active ? p.paper : p.ink;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(pt[0], pt[1], active ? 6.2 : 4.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.font = `600 11.5px ${p.fontUi}`;
      ctx.direction = dir;
      ctx.textAlign = dx >= 0 ? 'left' : 'right';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = withAlpha(p.paper, 0.92);
      ctx.strokeText(label, pt[0] + dx, pt[1] + dy);
      ctx.fillStyle = active ? p.accent : p.ink;
      ctx.fillText(label, pt[0] + dx, pt[1] + dy);
      ctx.restore();
    };

    drawNode(pLock, L.stage.locked, 10, 0, stage === 'locked');
    drawNode(pTherm, L.stage.thermal, -10, 12, stage === 'thermal');
    drawNode(pMov, stage === 'permeable' ? L.stage.permeable : L.stage.movable, 12, -4, stage === 'movable' || stage === 'permeable');

    // Permeable callout badge
    if (stage === 'permeable') {
      ctx.save();
      ctx.font = `600 12px ${p.fontUi}`;
      ctx.direction = dir;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      const bx = clamp(pMov[0] + 12, box.x + 8, box.x + box.w - 175);
      const by = pMov[1] - 18;
      ctx.lineWidth = 4;
      ctx.strokeStyle = withAlpha(p.paper, 0.95);
      ctx.strokeText(L.muEqualNote, bx, by);
      ctx.fillStyle = p.work;
      ctx.fillText(L.muEqualNote, bx, by);
      ctx.restore();
    }

    // Header badge
    ctx.save();
    ctx.font = `600 11.5px ${p.fontUi}`;
    ctx.direction = 'ltr';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillStyle = p.ink2;
    ctx.fillText('Ar: 0.010 mol | 0.020 mol · V_tot = 3.0 L', box.x + box.w - 2, box.y - 5);
    ctx.restore();
  };

  const drawConcavityView = (ctx: CanvasRenderingContext2D, vw: { w: number; h: number }, p: Palette) => {
    const padL = narrow ? 54 : 62;
    const padR = 18;
    const box = insetBox({ x: 0, y: 0, w: vw.w, h: vw.h }, { l: padL, r: padR, t: 24, b: 46 });
    const plot = makePlot(
      box,
      { min: -0.55, max: 0.55, ticks: [-0.4, -0.2, 0, 0.2, 0.4], label: L.xShift, format: (v) => fmtSigned(v, 1) },
      { min: -1.3, max: 1.3, ticks: [-1.0, -0.5, 0, 0.5, 1.0], label: L.yEntropyUnit, format: (v) => fmtSigned(v, 1) },
    );
    drawAxes(ctx, plot, p, { dir });

    // Subtle origin crosshairs
    ctx.save();
    ctx.strokeStyle = withAlpha(p.ink3, 0.65);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(plot.px(0), box.y);
    ctx.lineTo(plot.px(0), box.y + box.h);
    ctx.moveTo(box.x, plot.py(0));
    ctx.lineTo(box.x + box.w, plot.py(0));
    ctx.stroke();
    ctx.restore();

    // Shared positive-temperature tangent line y = 1.5 x
    drawCurve(ctx, plot, (x) => 1.5 * x, { color: withAlpha(p.ink2, 0.55), width: 1.3, dash: [4, 4], samples: 4 });
    ctx.save();
    ctx.font = `600 11px ${p.fontUi}`;
    ctx.direction = dir;
    ctx.fillStyle = p.ink2;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillText(L.tangentNote, plot.px(0.32), plot.py(1.5 * 0.32) - 6);
    ctx.restore();

    // Main entropy curve S(x)
    const curveColor = regime === 'concave' ? p.cold : p.hot;
    drawCurve(ctx, plot, (x) => concavityCurve(regime, x), { color: curveColor, width: 3.0, samples: 180 });

    // Split points and dashed chord
    const xL = -split;
    const xR = split;
    const yL = concavityCurve(regime, xL);
    const yR = concavityCurve(regime, xR);
    const yMid = 0.5 * (yL + yR);

    ctx.save();
    // Dashed chord
    ctx.strokeStyle = p.ink;
    ctx.lineWidth = 1.9;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.moveTo(plot.px(xL), plot.py(yL));
    ctx.lineTo(plot.px(xR), plot.py(yR));
    ctx.stroke();
    ctx.setLineDash([]);

    // Vertical ΔS_split arrow from S(0)=0 to chord midpoint (0, yMid)
    const cx = plot.px(0);
    const y0 = plot.py(0);
    const ym = plot.py(yMid);
    const arrowCol = regime === 'concave' ? p.work : p.hot;
    if (Math.abs(ym - y0) > 2) {
      arrow(ctx, cx, y0, cx, ym, { color: arrowCol, width: 2.8, head: 8 });
    }

    // Endpoint dots at -split and +split
    for (const [pxv, pyv, lbl] of [
      [plot.px(xL), plot.py(yL), `${MINUS}δ`],
      [plot.px(xR), plot.py(yR), `+δ`],
    ] as const) {
      ctx.fillStyle = curveColor;
      ctx.strokeStyle = p.paper;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(pxv, pyv, 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.font = `600 11.5px ${p.fontUi}`;
      ctx.direction = 'ltr';
      ctx.fillStyle = curveColor;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText(lbl, pxv, pyv - 8);
    }

    // Center uniform state dot (0, 0) and chord midpoint dot (0, yMid)
    ctx.fillStyle = p.paper;
    ctx.strokeStyle = p.ink;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, y0, 4.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = arrowCol;
    ctx.strokeStyle = p.paper;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(cx, ym, 4.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Annotation next to the vertical arrow
    ctx.font = `600 12px ${p.fontUi}`;
    ctx.direction = 'ltr';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const signLabel = regime === 'concave' ? 'ΔS_split < 0' : 'ΔS_split > 0';
    const textY = regime === 'concave' ? Math.max(ym + 14, y0 + 18) : Math.min(ym - 14, y0 - 18);
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = withAlpha(p.paper, 0.92);
    ctx.strokeText(`${signLabel} (${fmtSigned(chordDelta, 3, true)})`, cx + 10, textY);
    ctx.fillStyle = arrowCol;
    ctx.fillText(`${signLabel} (${fmtSigned(chordDelta, 3, true)})`, cx + 10, textY);

    // Top-right badge naming regime & curvature sign
    ctx.font = `600 11.5px ${p.fontUi}`;
    ctx.direction = 'ltr';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillStyle = curveColor;
    ctx.fillText(
      regime === 'concave' ? "S'' < 0 · C_V = +1.5 N k_B" : "S'' > 0 · C = −1.5 N k_B",
      box.x + box.w - 4,
      box.y - 4,
    );
    ctx.restore();
  };

  const { canvasRef, invalidate } = useFigureCanvas(draw, { worldWidth: 1, worldHeight: 1, animate: false });
  useEffect(invalidate, [view, ratio, shareA, stage, regime, split, narrow, props.lang]);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Enter') {
      const idx = VIEW_LIST.indexOf(view);
      setSweeping(false);
      setView(VIEW_LIST[(idx + 1) % VIEW_LIST.length]);
    } else if (view === 'partition') {
      if (e.key === 'ArrowRight') {
        setSweeping(false);
        setShareA((v) => clamp(Number((v + 0.02).toFixed(3)), SHARE_MIN, SHARE_MAX));
      } else if (e.key === 'ArrowLeft') {
        setSweeping(false);
        setShareA((v) => clamp(Number((v - 0.02).toFixed(3)), SHARE_MIN, SHARE_MAX));
      } else return;
    } else if (view === 'constraints') {
      const idx = STAGE_LIST.indexOf(stage);
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') setStage(STAGE_LIST[Math.min(STAGE_LIST.length - 1, idx + 1)]);
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') setStage(STAGE_LIST[Math.max(0, idx - 1)]);
      else return;
    } else {
      if (e.key === 'ArrowRight') setSplit((v) => clamp(Number((v + 0.02).toFixed(2)), SPLIT_MIN, SPLIT_MAX));
      else if (e.key === 'ArrowLeft') setSplit((v) => clamp(Number((v - 0.02).toFixed(2)), SPLIT_MIN, SPLIT_MAX));
      else return;
    }
    e.preventDefault();
  };

  const resetAll = () => {
    setSweeping(false);
    setView(base.view);
    setRatio(base.ratio);
    setShareA(base.shareA);
    setStage(base.stage);
    setRegime(base.regime);
    setSplit(base.split);
  };

  const deltaSFormatted = Math.abs(deltaSOverKb) < 0.005 ? '0.00 k_B' : `${fmtSigned(deltaSOverKb, 1)} k_B`;

  return (
    <SimShell
      fig={props.id}
      lang={props.lang}
      label={`${L.label} ${live} ${L.keys}`}
      canvasRef={canvasRef}
      aspect={narrow ? 0.82 : 1.38}
      live={live}
      tasks={tasks}
      onReset={resetAll}
      onKeyDown={onKeyDown}
      readout={
        view === 'partition' ? (
          <span class="gas-readout">
            <span>
              <bdi class="ltr">
                {L.readoutShare} ={' '}
                <output class="q" data-testid="share-a" style={OUT_STYLE}>
                  {shareA.toFixed(3)}
                </output>
              </bdi>
            </span>
            <span>
              <bdi class="ltr">
                S_tot {MINUS} S_max ={' '}
                <output class="q" data-testid="delta-s" style={OUT_STYLE}>
                  {deltaSFormatted}
                </output>
              </bdi>
            </span>
            <span>
              <bdi class="ltr">
                T_A ={' '}
                <output class="q" data-testid="temp-a" style={OUT_STYLE}>
                  {tA.toFixed(1)} K
                </output>
              </bdi>
            </span>
            <span>
              <bdi class="ltr">
                T_B ={' '}
                <output class="q" data-testid="temp-b" style={OUT_STYLE}>
                  {tB.toFixed(1)} K
                </output>
              </bdi>
            </span>
            <span>
              {L.readoutGap}:{' '}
              <output class="q" data-testid="slope-gap" style={OUT_STYLE}>
                {slopeGap.toFixed(3)}
              </output>
            </span>
          </span>
        ) : view === 'constraints' ? (
          <span class="gas-readout">
            <span>
              <bdi class="ltr">
                T_A ={' '}
                <output class="q" data-testid="temp-a" style={OUT_STYLE}>
                  {activeSlopes.a.temperature.toFixed(1)} K
                </output>
              </bdi>
            </span>
            <span>
              <bdi class="ltr">
                T_B ={' '}
                <output class="q" data-testid="temp-b" style={OUT_STYLE}>
                  {activeSlopes.b.temperature.toFixed(1)} K
                </output>
              </bdi>
            </span>
            <span>
              <bdi class="ltr">
                P_A ={' '}
                <output class="q" data-testid="press-a" style={OUT_STYLE}>
                  {(activeSlopes.a.pressure / 1e3).toFixed(1)} kPa
                </output>
              </bdi>
            </span>
            <span>
              <bdi class="ltr">
                P_B ={' '}
                <output class="q" data-testid="press-b" style={OUT_STYLE}>
                  {(activeSlopes.b.pressure / 1e3).toFixed(1)} kPa
                </output>
              </bdi>
            </span>
            <span>
              <bdi class="ltr">
                {L.readoutDeltaS} ={' '}
                <output class="q" data-testid="delta-s" style={OUT_STYLE}>
                  {fmtSigned(activeSlopes.dS, 4, true)} J/K
                </output>
              </bdi>
            </span>
            {stage === 'permeable' && <span class="gas-previous">{L.permeableReadoutNote}</span>}
          </span>
        ) : (
          <span class="gas-readout">
            <span>
              {L.readoutHeatCap}:{' '}
              <output class="q" data-testid="heat-cap" style={OUT_STYLE}>
                {heatCapText}
              </output>
            </span>
            <span>
              <bdi class="ltr">
                {L.readoutChord} ={' '}
                <output class="q" data-testid="chord-delta" style={OUT_STYLE}>
                  {fmtSigned(chordDelta, 3, true)}
                </output>
              </bdi>
            </span>
            <span>
              {L.readoutStability}:{' '}
              <output data-testid="stability" style={OUT_STYLE}>
                {stabilityText}
              </output>
            </span>
          </span>
        )
      }
      controls={
        <>
          <div class="group" role="group" aria-label={L.viewGroup}>
            {VIEW_LIST.map((v) => (
              <button
                key={v}
                type="button"
                class={`toggle ${view === v ? 'on' : ''}`}
                data-view={v}
                aria-pressed={view === v}
                onClick={() => {
                  setSweeping(false);
                  setView(v);
                }}
              >
                {L.view[v]}
              </button>
            ))}
          </div>

          {view === 'partition' && (
            <>
              <div class="group" role="group" aria-label={L.ratioGroup}>
                {RATIO_LIST.map((r) => (
                  <button
                    key={r}
                    type="button"
                    class={`toggle ${ratio === r ? 'on' : ''}`}
                    data-ratio={r}
                    aria-pressed={ratio === r}
                    onClick={() => setRatio(r)}
                  >
                    <bdi class="ltr">1:{r}</bdi>
                  </button>
                ))}
                <button
                  type="button"
                  class={`toggle ${sweeping ? 'on' : ''}`}
                  aria-pressed={sweeping}
                  onClick={() => setSweeping((on) => !on)}
                >
                  {sweeping ? L.pause : L.sweep}
                </button>
                <button
                  type="button"
                  class="toggle"
                  onClick={() => {
                    setSweeping(false);
                    setShareA(eqShare);
                  }}
                >
                  {L.equilibrate}
                </button>
              </div>
              <Slider
                label={L.shareLabel}
                min={SHARE_MIN}
                max={SHARE_MAX}
                step={0.005}
                value={shareA}
                format={(v) => v.toFixed(3)}
                onChange={(v) => {
                  setSweeping(false);
                  setShareA(v);
                }}
              />
            </>
          )}

          {view === 'constraints' && (
            <div class="group" role="group" aria-label={L.stageGroup}>
              {STAGE_LIST.map((s) => (
                <button
                  key={s}
                  type="button"
                  class={`toggle ${stage === s ? 'on' : ''}`}
                  data-stage={s}
                  aria-pressed={stage === s}
                  onClick={() => setStage(s)}
                >
                  {L.stage[s]}
                </button>
              ))}
            </div>
          )}

          {view === 'concavity' && (
            <>
              <div class="group" role="group" aria-label={L.regimeGroup}>
                {REGIME_LIST.map((r) => (
                  <button
                    key={r}
                    type="button"
                    class={`toggle ${regime === r ? 'on' : ''}`}
                    data-regime={r}
                    aria-pressed={regime === r}
                    onClick={() => setRegime(r)}
                  >
                    {L.regime[r]}
                  </button>
                ))}
              </div>
              <Slider
                label={L.splitLabel}
                min={SPLIT_MIN}
                max={SPLIT_MAX}
                step={0.01}
                value={clamp(split, SPLIT_MIN, SPLIT_MAX)}
                format={(v) => v.toFixed(2)}
                onChange={setSplit}
              />
            </>
          )}
        </>
      }
    />
  );
}
