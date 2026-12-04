/**
 * The exact combinatorial Einstein entropy ledger (lesson 9.1, figure fig-9-1b).
 * Runs module 01's quantum-exchange simulation via `runEntropyLedger` in src/physics/fundamental.ts:
 *
 *  - Top plot: T_A(t) (terracotta) and T_B(t) (teal) in kelvin vs step count (thousands),
 *    approaching the dashed equilibrium temperature T_eq.
 *  - Bottom plot: exact combinatorial ΔS(t)/k_B rising from 0 alongside three horizontal
 *    reference ceilings — exact combinatorial maximum (dashed), Stirling surface (dotted),
 *    and constant-C contact formula (dot-dashed) — plus a plateau zoom inset revealing the
 *    gaps between the three predictions and the genuine downward microscopic fluctuations.
 *
 * Steps may set { nA, nB, tA0, tB0, quantum, steps, seed }.
 */

import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Lang } from '~/i18n';
import { runEntropyLedger } from '~/physics/fundamental';
import { markTask } from '~/progress/store';
import { subscribeSteps } from '~/ui/steps';
import { useFigureCanvas, type FrameInfo } from './core/canvas';
import { withAlpha } from './core/ink';
import { drawAxes, insetBox, makePlot, niceTicks, type Plot } from './core/plot';
import SimShell, { Slider, type TaskDef } from './core/SimShell';
import { useNarrow } from './core/useNarrow';

export type QuantumOption = 1 | 2 | 5 | 10 | 20;
export type EntropyLedgerTaskId = 'halve-quantum' | 'new-seed' | 'vary-size';

export interface EntropyLedgerProps {
  id: string;
  lang: Lang;
  nA?: number;
  nB?: number;
  tA0?: number;
  tB0?: number;
  quantum?: number;
  steps?: number;
  seed?: number;
  tasks?: EntropyLedgerTaskId[];
}

const QUANTUM_OPTIONS: readonly QuantumOption[] = [1, 2, 5, 10, 20];
const NA_MIN = 50;
const NA_MAX = 400;
const NA_STEP = 50;
const PLOT_BUCKETS = 300; // 2 points (min/max) per bucket ≈ 600 plotted vertices

const iso = (s: string) => `⁦${s}⁩`;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function snapQuantum(q: number | undefined): QuantumOption {
  if (typeof q !== 'number' || !Number.isFinite(q)) return 5;
  let best: QuantumOption = 5;
  let dist = Infinity;
  for (const c of QUANTUM_OPTIONS) {
    const d = Math.abs(q - c);
    if (d < dist) {
      dist = d;
      best = c;
    }
  }
  return best;
}

function snapNA(n: number | undefined): number {
  if (typeof n !== 'number' || !Number.isFinite(n)) return 300;
  return clamp(Math.round(n / NA_STEP) * NA_STEP, NA_MIN, NA_MAX);
}

const OUT_STYLE = { fontWeight: 600, color: 'var(--ink)' } as const;

const STRINGS = {
  en: {
    task: {
      'halve-quantum': 'Change ε/k_B from 10 K to 5 K (or 2 K to 1 K). How does the Stirling–contact gap respond compared to the ~0.4 k_B exact–Stirling gap?',
      'new-seed': 'Click New seed a couple of times. Does the fraction of downward entropy steps or the ceiling stay nearly fixed?',
      'vary-size': 'Slide n_A from 50 to 400. How do T_eq and total ΔS/k_B shift as body A grows relative to body B?',
    } satisfies Record<EntropyLedgerTaskId, string>,
    label:
      'Live figure: two stacked plots from a quantum-exchange simulation of two Einstein solids. Top shows T_A(t) and T_B(t) meeting at T_eq; bottom shows exact combinatorial ΔS(t)/k_B rising toward the exact, Stirling, and constant-C contact ceilings.',
    keys: 'Keys: left and right arrows change n_A, up and down arrows step the quantum ε/k_B, Enter draws a new seed.',
    nALabel: 'oscillators in A, n_A',
    quantumGroup: 'energy quantum ε / k_B',
    newSeed: 'New seed',
    reset: 'Reset',
    xSteps: 'exchange steps (×10³)',
    yTemp: 'temperature T (K)',
    yDeltaS: 'ΔS / k_B',
    legendExact: 'exact max',
    legendStirling: 'Stirling',
    legendContact: 'contact C',
    legendShortExact: 'exact',
    legendShortStirling: 'Stirl.',
    legendShortContact: 'C',
    insetTitle: 'plateau zoom',
    readoutTeq: 'T_eq',
    readoutExact: 'exact max',
    readoutStirling: 'Stirling',
    readoutContact: 'contact',
    readoutDown: 'down steps',
    readoutDrop: 'max drop',
    readoutDrawdown: 'max drawdown',
    describe: (
      nA: number,
      nB: number,
      q: number,
      tEq: number,
      ex: number,
      st: number,
      ct: number,
      downPct: number,
    ) =>
      `Einstein entropy ledger (n_A = ${nA}, n_B = ${nB}, ε/k_B = ${q} K): T_eq = ${tEq.toFixed(1)} K, exact max = ${ex.toFixed(2)} k_B, Stirling = ${st.toFixed(2)} k_B, contact = ${ct.toFixed(2)} k_B, downward steps ${downPct.toFixed(1)}%.`,
  },
  he: {
    task: {
      'halve-quantum': `שנו את ${iso('ε/k_B')} מ-${iso('10 K')} ל-${iso('5 K')} (או מ-${iso('2 K')} ל-${iso('1 K')}). כיצד מגיב הפער בין סטירלינג לנוסחת המגע לעומת הפער של כ-${iso('0.4 k_B')} בין המדויק לסטירלינג?`,
      'new-seed': 'לחצו על זרע חדש פעמיים. האם אחוז צעדי הירידה באנטרופיה או תקרת האנטרופיה נשארים כמעט קבועים?',
      'vary-size': `הזיזו את ${iso('n_A')} מ-${iso('50')} עד ${iso('400')}. כיצד משתנים ${iso('T_eq')} ו-${iso('ΔS/k_B')} כאשר גוף A גדל יחסית לגוף B?`,
    } satisfies Record<EntropyLedgerTaskId, string>,
    label:
      `איור חי: שני גרפים מוערמים מהדמיית חילופי קוונטים בין שני מוצקי איינשטיין. למעלה הטמפרטורות ${iso('T_A(t)')} ו-${iso('T_B(t)')} הנפגשות ב-${iso('T_eq')}; למטה האנטרופיה הקומבינטורית המדויקת ${iso('ΔS(t)/k_B')} העולה אל מול התקרה המדויקת, משטח סטירלינג ונוסחת המגע.`,
    keys: `במקלדת: חיצי ימין ושמאל משנים את ${iso('n_A')}, חיצי למעלה ולמטה משנים את הקוונט ${iso('ε/k_B')}, ${iso('Enter')} בוחר זרע חדש.`,
    nALabel: `מתנדים ב-${iso('A')}, ${iso('n_A')}`,
    quantumGroup: `קוונט אנרגיה ${iso('ε / k_B')}`,
    newSeed: 'זרע חדש',
    reset: 'איפוס',
    xSteps: `צעדי החלפה (${iso('×10³')})`,
    yTemp: `טמפרטורה ${iso('T (K)')}`,
    yDeltaS: `${iso('ΔS / k_B')}`,
    legendExact: 'תקרה מדויקת',
    legendStirling: 'סטירלינג',
    legendContact: `מגע (${iso('C')} קבוע)`,
    legendShortExact: 'מדויק',
    legendShortStirling: 'סטיר.',
    legendShortContact: 'מגע',
    insetTitle: 'תקריב על הרמה',
    readoutTeq: 'T_eq',
    readoutExact: 'תקרה מדויקת',
    readoutStirling: 'סטירלינג',
    readoutContact: 'מגע',
    readoutDown: 'צעדי ירידה',
    readoutDrop: 'ירידה מרבית',
    readoutDrawdown: 'נסיגה מרבית',
    describe: (
      nA: number,
      nB: number,
      q: number,
      tEq: number,
      ex: number,
      st: number,
      ct: number,
      downPct: number,
    ) =>
      `מאזן אנטרופיה (${iso(`n_A = ${nA}`)}, ${iso(`n_B = ${nB}`)}, ${iso(`ε/k_B = ${q} K`)}): ${iso(`T_eq = ${tEq.toFixed(1)} K`)}, תקרה מדויקת ${iso(`${ex.toFixed(2)} k_B`)}, סטירלינג ${iso(`${st.toFixed(2)} k_B`)}, מגע ${iso(`${ct.toFixed(2)} k_B`)}, צעדי ירידה ${iso(`${downPct.toFixed(1)}%`)}.`,
  },
} satisfies Record<Lang, unknown>;

interface DownsampledSeries {
  xs: Float64Array;
  ys: Float64Array;
  count: number;
}

/**
 * Downsample a dense Float64Array over [startIdx, endIdx] into min/max pairs per bucket
 * (~2 * buckets vertices) so microscopic fluctuations remain sharp while drawing stays fast.
 */
function downsampleMinMax(
  data: Float64Array,
  startIdx: number,
  endIdx: number,
  buckets: number,
  xScale = 1e-3,
): DownsampledSeries {
  const len = Math.max(1, endIdx - startIdx + 1);
  if (len <= buckets * 2) {
    const xs = new Float64Array(len);
    const ys = new Float64Array(len);
    for (let i = 0; i < len; i++) {
      xs[i] = (startIdx + i) * xScale;
      ys[i] = data[startIdx + i];
    }
    return { xs, ys, count: len };
  }
  const xs = new Float64Array(buckets * 2 + 2);
  const ys = new Float64Array(buckets * 2 + 2);
  let k = 0;
  xs[k] = startIdx * xScale;
  ys[k] = data[startIdx];
  k++;
  for (let b = 0; b < buckets; b++) {
    const i0 = startIdx + Math.floor((b * (len - 1)) / buckets);
    const i1 = startIdx + Math.floor(((b + 1) * (len - 1)) / buckets);
    let minV = data[i0];
    let maxV = data[i0];
    let minI = i0;
    let maxI = i0;
    for (let i = i0 + 1; i <= i1; i++) {
      const v = data[i];
      if (v < minV) {
        minV = v;
        minI = i;
      }
      if (v > maxV) {
        maxV = v;
        maxI = i;
      }
    }
    if (minI <= maxI) {
      xs[k] = minI * xScale;
      ys[k] = minV;
      k++;
      if (maxI !== minI) {
        xs[k] = maxI * xScale;
        ys[k] = maxV;
        k++;
      }
    } else {
      xs[k] = maxI * xScale;
      ys[k] = maxV;
      k++;
      xs[k] = minI * xScale;
      ys[k] = minV;
      k++;
    }
  }
  xs[k] = endIdx * xScale;
  ys[k] = data[endIdx];
  k++;
  return { xs, ys, count: k };
}

function strokeSeries(ctx: CanvasRenderingContext2D, plot: Plot, series: DownsampledSeries, color: string, width: number) {
  if (series.count < 2) return;
  ctx.save();
  ctx.beginPath();
  ctx.rect(plot.box.x, plot.box.y, plot.box.w, plot.box.h);
  ctx.clip();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(plot.px(series.xs[0]), plot.py(series.ys[0]));
  for (let i = 1; i < series.count; i++) {
    ctx.lineTo(plot.px(series.xs[i]), plot.py(series.ys[i]));
  }
  ctx.stroke();
  ctx.restore();
}

export default function EntropyLedger(props: EntropyLedgerProps) {
  const L = STRINGS[props.lang];
  const dir = props.lang === 'he' ? 'rtl' : 'ltr';
  const narrow = useNarrow();

  const base = {
    nA: snapNA(props.nA),
    nB: typeof props.nB === 'number' && Number.isFinite(props.nB) && props.nB >= 10 ? Math.round(props.nB) : 100,
    tA0: typeof props.tA0 === 'number' && Number.isFinite(props.tA0) && props.tA0 > 0 ? props.tA0 : 500,
    tB0: typeof props.tB0 === 'number' && Number.isFinite(props.tB0) && props.tB0 > 0 ? props.tB0 : 250,
    quantum: snapQuantum(props.quantum),
    steps: typeof props.steps === 'number' && Number.isFinite(props.steps) && props.steps >= 1000 ? Math.round(props.steps) : 300000,
    seed: typeof props.seed === 'number' && Number.isFinite(props.seed) ? Math.round(props.seed) : 0,
  };

  const [nA, setNA] = useState<number>(base.nA);
  const [nB, setNB] = useState<number>(base.nB);
  const [tA0, setTA0] = useState<number>(base.tA0);
  const [tB0, setTB0] = useState<number>(base.tB0);
  const [quantum, setQuantum] = useState<QuantumOption>(base.quantum);
  const [steps, setSteps] = useState<number>(base.steps);
  const [seed, setSeed] = useState<number>(base.seed);
  const [live, setLive] = useState<string>('');

  const seen = useRef({ quanta: new Set<QuantumOption>([base.quantum]), seeds: new Set<number>([base.seed]), nAs: new Set<number>([base.nA]) });
  const tasks: TaskDef[] = (props.tasks ?? []).map((id) => ({ id, label: L.task[id] }));

  useEffect(
    () =>
      subscribeSteps(props.id, (st) => {
        if (typeof st.nA === 'number') setNA(snapNA(st.nA));
        if (typeof st.nB === 'number' && Number.isFinite(st.nB) && st.nB >= 10) setNB(Math.round(st.nB));
        if (typeof st.tA0 === 'number' && Number.isFinite(st.tA0) && st.tA0 > 0) setTA0(st.tA0);
        if (typeof st.tB0 === 'number' && Number.isFinite(st.tB0) && st.tB0 > 0) setTB0(st.tB0);
        if (typeof st.quantum === 'number') setQuantum(snapQuantum(st.quantum));
        if (typeof st.steps === 'number' && Number.isFinite(st.steps) && st.steps >= 1000) setSteps(Math.round(st.steps));
        if (typeof st.seed === 'number' && Number.isFinite(st.seed)) setSeed(Math.round(st.seed));
      }),
    [props.id],
  );

  // Scale step count with total quanta Q so smaller ε/k_B (e.g. 1 K) still reaches a clean plateau;
  // for default 5 K (Q = 35k), 7*Q = 245k < 300k so steps stays at 300,000.
  const effectiveSteps = useMemo(() => {
    const qEst = (nA * tA0 + nB * tB0) / quantum;
    return Math.min(1_200_000, Math.max(steps, Math.round(7 * qEst)));
  }, [nA, nB, tA0, tB0, quantum, steps]);

  // Run exact combinatorial ledger (memoized, ~40 ms for 300k steps)
  const ledger = useMemo(
    () => runEntropyLedger(nA, nB, tA0, tB0, quantum, effectiveSteps, seed),
    [nA, nB, tA0, tB0, quantum, effectiveSteps, seed],
  );

  const sampled = useMemo(() => {
    const end = ledger.deltaSOverKb.length - 1;
    const zoomStart = Math.floor(end * 0.5);
    return {
      tA: downsampleMinMax(ledger.tA, 0, end, PLOT_BUCKETS),
      tB: downsampleMinMax(ledger.tB, 0, end, PLOT_BUCKETS),
      dS: downsampleMinMax(ledger.deltaSOverKb, 0, end, PLOT_BUCKETS),
      dSZoom: downsampleMinMax(ledger.deltaSOverKb, zoomStart, end, 180),
      zoomStartK: (zoomStart * 1e-3),
    };
  }, [ledger]);

  const downPct = ledger.downStepFraction * 100;

  useEffect(() => {
    const s = seen.current;
    s.quanta.add(quantum);
    s.seeds.add(seed);
    s.nAs.add(nA);
    if (props.tasks?.includes('halve-quantum') && s.quanta.size >= 2) markTask(`${props.id}:halve-quantum`);
    if (props.tasks?.includes('new-seed') && s.seeds.size >= 2) markTask(`${props.id}:new-seed`);
    if (props.tasks?.includes('vary-size') && s.nAs.size >= 2) markTask(`${props.id}:vary-size`);
    setLive(
      L.describe(
        nA,
        nB,
        quantum,
        ledger.tEq,
        ledger.maxExactDeltaSOverKb,
        ledger.stirlingDeltaSOverKb,
        ledger.contactDeltaSOverKb,
        downPct,
      ),
    );
  }, [nA, nB, quantum, seed, ledger]);

  const draw = ({ ctx, view: vw, palette: p }: FrameInfo) => {
    const padL = narrow ? 52 : 60;
    const padR = 16;
    const topRegion = { x: 0, y: 0, w: vw.w, h: vw.h * 0.47 };
    const botRegion = { x: 0, y: vw.h * 0.47, w: vw.w, h: vw.h * 0.53 };
    const topBox = insetBox(topRegion, { l: padL, r: padR, t: 22, b: 12 });
    const botBox = insetBox(botRegion, { l: padL, r: padR, t: 22, b: 44 });

    const maxK = effectiveSteps / 1000;
    const xTicks = niceTicks(0, maxK, narrow ? 4 : 6);

    // ---- Top plot: T_A(t) and T_B(t)
    const tLo = Math.max(0, Math.floor((Math.min(tA0, tB0) - 35) / 50) * 50);
    const tHi = Math.ceil((Math.max(tA0, tB0) + 35) / 50) * 50;
    const topPlot = makePlot(
      topBox,
      { min: 0, max: maxK, ticks: xTicks, format: () => '' },
      { min: tLo, max: tHi, ticks: niceTicks(tLo, tHi, 4), label: L.yTemp, format: (v) => String(Math.round(v)) },
    );
    drawAxes(ctx, topPlot, p, { dir });

    // Equilibrium temperature dashed line
    const yEq = topPlot.py(ledger.tEq);
    ctx.save();
    ctx.strokeStyle = withAlpha(p.ink2, 0.8);
    ctx.lineWidth = 1.4;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.moveTo(topBox.x, yEq);
    ctx.lineTo(topBox.x + topBox.w, yEq);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.font = `600 11px ${p.fontUi}`;
    ctx.direction = 'ltr';
    ctx.fillStyle = p.ink2;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillText(`T_eq = ${ledger.tEq.toFixed(1)} K`, topBox.x + topBox.w - 4, yEq - 3);
    ctx.restore();

    strokeSeries(ctx, topPlot, sampled.tA, p.hot, 1.8);
    strokeSeries(ctx, topPlot, sampled.tB, p.velocity, 1.8);

    // Top legend
    ctx.save();
    ctx.font = `600 11.5px ${p.fontUi}`;
    ctx.direction = 'ltr';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    let lx = topBox.x + 6;
    const ly = topBox.y - 4;
    for (const [col, txt] of [
      [p.hot, '— T_A(t)'],
      [p.velocity, '— T_B(t)'],
      [p.ink2, '- - T_eq'],
    ] as const) {
      ctx.fillStyle = col;
      ctx.fillText(txt, lx, ly);
      lx += ctx.measureText(txt).width + 14;
    }
    ctx.restore();

    // ---- Bottom plot: Exact combinatorial ΔS(t)/k_B + 3 reference ceilings
    const topCeiling = Math.max(
      ledger.contactDeltaSOverKb,
      ledger.stirlingDeltaSOverKb,
      ledger.maxExactDeltaSOverKb,
      1,
    );
    const sMaxY = topCeiling * 1.15;
    const botPlot = makePlot(
      botBox,
      { min: 0, max: maxK, ticks: xTicks, label: L.xSteps, format: (v) => String(Math.round(v)) },
      { min: 0, max: sMaxY, ticks: niceTicks(0, sMaxY, 4), label: L.yDeltaS, format: (v) => v.toFixed(0) },
    );
    drawAxes(ctx, botPlot, p, { dir });

    const refLines = [
      { value: ledger.maxExactDeltaSOverKb, color: p.work, dash: [6, 4], label: L.legendExact },
      { value: ledger.stirlingDeltaSOverKb, color: p.cold, dash: [2, 3], label: L.legendStirling },
      { value: ledger.contactDeltaSOverKb, color: p.hot, dash: [8, 3, 2, 3], label: L.legendContact },
    ] as const;

    // Horizontal reference lines across the full bottom plot
    ctx.save();
    ctx.beginPath();
    ctx.rect(botBox.x, botBox.y, botBox.w, botBox.h);
    ctx.clip();
    for (const ref of refLines) {
      const sy = botPlot.py(ref.value);
      ctx.strokeStyle = ref.color;
      ctx.lineWidth = 1.4;
      ctx.setLineDash([...ref.dash]);
      ctx.beginPath();
      ctx.moveTo(botBox.x, sy);
      ctx.lineTo(botBox.x + botBox.w, sy);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.restore();

    // Exact combinatorial ΔS(t)/k_B curve
    strokeSeries(ctx, botPlot, sampled.dS, p.accent, 1.9);

    // Bottom legend above plot box
    ctx.save();
    ctx.font = `600 11px ${p.fontUi}`;
    ctx.direction = 'ltr';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    let blx = botBox.x + 4;
    const bly = botBox.y - 4;
    const legendItems: readonly [string, string][] = narrow
      ? [
          [p.accent, '— ΔS'],
          [p.work, `- - ${L.legendShortExact}`],
          [p.cold, `··· ${L.legendShortStirling}`],
          [p.hot, `-·- ${L.legendShortContact}`],
        ]
      : [
          [p.accent, '— ΔS(t)/k_B'],
          [p.work, `- - ${ledger.maxExactDeltaSOverKb.toFixed(2)}`],
          [p.cold, `··· ${ledger.stirlingDeltaSOverKb.toFixed(2)}`],
          [p.hot, `-·- ${ledger.contactDeltaSOverKb.toFixed(2)}`],
        ];
    for (const [col, txt] of legendItems) {
      ctx.fillStyle = col;
      ctx.fillText(txt, blx, bly);
      blx += ctx.measureText(txt).width + (narrow ? 10 : 13);
    }
    ctx.restore();

    // Magnified plateau inset in the open lower-right area so the 3 ceilings & fluctuations separate cleanly
    if (botBox.w >= 210 && botBox.h >= 92) {
      const insetW = Math.min(botBox.w * 0.48, 250);
      const insetH = Math.min(botBox.h * 0.56, 98);
      const insetX = botBox.x + botBox.w - insetW - 8;
      const insetY = botBox.y + botBox.h - insetH - 8;

      const spread = Math.max(0.35, topCeiling - ledger.maxExactDeltaSOverKb);
      const zMin = ledger.maxExactDeltaSOverKb - Math.max(0.35, ledger.maxDrawdown * 2.2);
      const zMax = topCeiling + Math.max(0.16, spread * 0.35);

      const innerBox = { x: insetX + 34, y: insetY + 14, w: insetW - 42, h: insetH - 22 };
      const zoomPlot = makePlot(
        innerBox,
        { min: sampled.zoomStartK, max: maxK },
        { min: zMin, max: zMax },
      );

      // Panel card background
      ctx.save();
      ctx.fillStyle = withAlpha(p.paper, 0.94);
      ctx.strokeStyle = withAlpha(p.ink3, 0.75);
      ctx.lineWidth = 1;
      ctx.fillRect(insetX, insetY, insetW, insetH);
      ctx.strokeRect(insetX, insetY, insetW, insetH);

      // Inset header
      ctx.font = `600 10px ${p.fontUi}`;
      ctx.direction = dir;
      ctx.fillStyle = p.ink2;
      ctx.textAlign = dir === 'rtl' ? 'right' : 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(L.insetTitle, dir === 'rtl' ? insetX + insetW - 6 : insetX + 6, insetY + 2);

      // Inset y-axis tick numbers (min and max)
      ctx.font = `10px ${p.fontUi}`;
      ctx.direction = 'ltr';
      ctx.fillStyle = p.ink2;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(zMax.toFixed(1), innerBox.x - 4, innerBox.y + 3);
      ctx.fillText(zMin.toFixed(1), innerBox.x - 4, innerBox.y + innerBox.h - 2);

      // Reference lines in zoom
      ctx.beginPath();
      ctx.rect(innerBox.x, innerBox.y, innerBox.w, innerBox.h);
      ctx.clip();
      for (const ref of refLines) {
        const sy = zoomPlot.py(ref.value);
        ctx.strokeStyle = ref.color;
        ctx.lineWidth = 1.4;
        ctx.setLineDash([...ref.dash]);
        ctx.beginPath();
        ctx.moveTo(innerBox.x, sy);
        ctx.lineTo(innerBox.x + innerBox.w, sy);
        ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.restore();

      // Zoomed ΔS curve
      strokeSeries(ctx, zoomPlot, sampled.dSZoom, p.accent, 1.5);

      // Inset frame spine
      ctx.save();
      ctx.strokeStyle = withAlpha(p.ink2, 0.5);
      ctx.lineWidth = 1;
      ctx.strokeRect(innerBox.x, innerBox.y, innerBox.w, innerBox.h);
      ctx.restore();
    }
  };

  const { canvasRef, invalidate } = useFigureCanvas(draw, { worldWidth: 1, worldHeight: 1, animate: false });
  useEffect(invalidate, [ledger, narrow, props.lang]);

  const resetAll = () => {
    setNA(base.nA);
    setNB(base.nB);
    setTA0(base.tA0);
    setTB0(base.tB0);
    setQuantum(base.quantum);
    setSteps(base.steps);
    setSeed(base.seed);
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'ArrowRight') setNA((v) => clamp(v + NA_STEP, NA_MIN, NA_MAX));
    else if (e.key === 'ArrowLeft') setNA((v) => clamp(v - NA_STEP, NA_MIN, NA_MAX));
    else if (e.key === 'ArrowUp') {
      const idx = QUANTUM_OPTIONS.indexOf(quantum);
      setQuantum(QUANTUM_OPTIONS[Math.min(QUANTUM_OPTIONS.length - 1, idx + 1)]);
    } else if (e.key === 'ArrowDown') {
      const idx = QUANTUM_OPTIONS.indexOf(quantum);
      setQuantum(QUANTUM_OPTIONS[Math.max(0, idx - 1)]);
    } else if (e.key === 'Enter') setSeed((s) => s + 1);
    else return;
    e.preventDefault();
  };

  return (
    <SimShell
      fig={props.id}
      lang={props.lang}
      label={`${L.label} ${live} ${L.keys}`}
      canvasRef={canvasRef}
      aspect={narrow ? 0.8 : 1.38}
      live={live}
      tasks={tasks}
      onReset={resetAll}
      onKeyDown={onKeyDown}
      readout={
        <span class="gas-readout">
          <span>
            <bdi class="ltr">
              {L.readoutTeq} ={' '}
              <output class="q" data-testid="t-eq" style={OUT_STYLE}>
                {ledger.tEq.toFixed(1)} K
              </output>
            </bdi>
          </span>
          <span>
            {L.readoutExact}:{' '}
            <output class="q" data-testid="exact-max" style={OUT_STYLE}>
              {ledger.maxExactDeltaSOverKb.toFixed(2)} k_B
            </output>
          </span>
          <span>
            {L.readoutStirling}:{' '}
            <output class="q" data-testid="stirling-ds" style={OUT_STYLE}>
              {ledger.stirlingDeltaSOverKb.toFixed(2)} k_B
            </output>
          </span>
          <span>
            {L.readoutContact}:{' '}
            <output class="q" data-testid="contact-ds" style={OUT_STYLE}>
              {ledger.contactDeltaSOverKb.toFixed(2)} k_B
            </output>
          </span>
          <span>
            {L.readoutDown}:{' '}
            <output class="q" data-testid="down-pct" style={OUT_STYLE}>
              {downPct.toFixed(1)}%
            </output>
          </span>
          <span>
            {L.readoutDrop}:{' '}
            <output class="q" data-testid="max-drop" style={OUT_STYLE}>
              {ledger.maxSingleStepDrop.toFixed(3)} k_B
            </output>
          </span>
          <span>
            {L.readoutDrawdown}:{' '}
            <output class="q" data-testid="max-drawdown" style={OUT_STYLE}>
              {ledger.maxDrawdown.toFixed(3)} k_B
            </output>
          </span>
        </span>
      }
      controls={
        <>
          <Slider
            label={L.nALabel}
            min={NA_MIN}
            max={NA_MAX}
            step={NA_STEP}
            value={nA}
            format={(v) => String(Math.round(v))}
            onChange={(v) => setNA(snapNA(v))}
          />
          <div class="group" role="group" aria-label={L.quantumGroup}>
            {QUANTUM_OPTIONS.map((q) => (
              <button
                key={q}
                type="button"
                class={`toggle ${quantum === q ? 'on' : ''}`}
                data-quantum={q}
                aria-pressed={quantum === q}
                onClick={() => setQuantum(q)}
              >
                <bdi class="ltr">ε/k_B = {q} K</bdi>
              </button>
            ))}
          </div>
          <div class="group">
            <button
              type="button"
              class="toggle"
              data-action="new-seed"
              onClick={() => setSeed((s) => s + 1)}
            >
              {L.newSeed} ({seed})
            </button>
            <button
              type="button"
              class="toggle"
              data-action="reset"
              onClick={resetAll}
            >
              {L.reset}
            </button>
          </div>
        </>
      }
    />
  );
}
