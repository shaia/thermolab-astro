/**
 * Equal weights on the isolated composite produce the Boltzmann marginal on a small system
 * (lesson 11.1, figure fig-11-1a). All numbers come from exact combinatorial enumeration in
 * src/physics/ensembles.ts — no sampling, no random numbers.
 *
 * Three views:
 *   - joint:       left shows the flat microcanonical band of all Omega_tot joint microstates
 *                  (equal height 1/Omega_tot, partitioned by system level k with individual
 *                  microstate dividers when Omega_tot <= 100); right shows the resulting
 *                  marginal P_k bars against infinite-bath Boltzmann black dots.
 *   - growth:      left shows P_k bars vs Boltzmann dots; right shows ln(P_k / g_k) vs k,
 *                  where finite-bath downward curvature straightens onto the Boltzmann line
 *                  as N_bath grows.
 *   - same-energy: compares three baths all holding Q = 100 quanta (N = 25, 100, 400) coupled
 *                  to a two-level system (Delta = epsilon), proving that temperature (bath
 *                  slope), not total bath energy, sets the occupation.
 *
 * Steps on 'fig-11-1a' may set { view, system, nBath, qPerOsc }.
 */

import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Lang } from '~/i18n';
import {
  EPSILON_REF,
  K_B,
  bathBetaExact,
  bathTemperature,
  boltzmannDistribution,
  einsteinLevels,
  enumerateJoint,
  marginalOccupation,
  supNorm,
  twoLevel,
  type Levels,
} from '~/physics/ensembles';
import { markTask } from '~/progress/store';
import { subscribeSteps } from '~/ui/steps';
import { useFigureCanvas, type FrameInfo, type Palette } from './core/canvas';
import { mix, withAlpha } from './core/ink';
import { drawAxes, drawCurve, insetBox, makePlot } from './core/plot';
import SimShell, { type TaskDef } from './core/SimShell';
import { useNarrow } from './core/useNarrow';

export type JointView = 'joint' | 'growth' | 'same-energy';
export type SystemKind = 'two-level' | 'einstein-3';
export type TaskId = 'equal-strips' | 'grow-bath' | 'same-energy';

const BATH_SIZES = [3, 6, 30, 100, 1000] as const;
const SAME_ENERGY_Q = 100;
const SAME_ENERGY_BATHS = [25, 100, 400] as const;

const iso = (s: string) => `\u2066${s}\u2069`;
const MINUS = '\u2212';

const TEXT = {
  en: {
    task: {
      'equal-strips': 'Inspect the flat joint band at N_bath = 3: every strip has the exact same height 1/Ω_tot, yet level k = 0 takes more strips than k = 1. Why?',
      'grow-bath': 'Switch to the 3-oscillator solid and the semi-log view, then grow N_bath from 3 to 1000. Watch the downward-bending finite-bath points straighten onto the Boltzmann line.',
      'same-energy': 'Open the same-energy comparison (Q = 100): all three baths hold the same energy, yet p₁ drops from 0.446 to 0.167 as N grows. What actually controls p₁?',
    } satisfies Record<TaskId, string>,
    label: 'Live figure: equal probability across all joint microstates of a small system plus an Einstein-solid bath produces a biased marginal distribution that converges to the Boltzmann factor as the bath grows.',
    keys: 'Keys: Space plays or pauses the bath-growth cycle, Enter resets defaults.',
    viewGroup: 'view',
    viewName: {
      joint: 'Joint → marginal',
      growth: 'Bath growth (semi-log)',
      'same-energy': 'Same energy (Q = 100)',
    } satisfies Record<JointView, string>,
    systemGroup: 'system',
    systemName: {
      'two-level': 'Two-level (Δ = ε)',
      'einstein-3': '3-oscillator solid',
    } satisfies Record<SystemKind, string>,
    bathGroup: 'bath size N_bath',
    play: 'Play growth',
    pause: 'Pause',
    jointTitle: 'Joint microstates (equal weight 1/Ω_tot)',
    jointSubExact: (n: number) => `${n} equal strips · each height = 1/${n}`,
    jointSubLarge: (s: string) => `Ω_tot = ${s} equal microstates (partitioned by k)`,
    jointXAxis: 'joint microstates grouped by system level k',
    margTitle: (n: number, t: number) => `Marginal P_k vs Boltzmann (N = ${n}, T_∞ = ${t.toFixed(1)} K)`,
    margYAxis: 'probability P_k',
    levelXAxis: 'system level k (E_k = kε)',
    semiLogTitle: 'Semi-log check: ln(P_k / g_k) vs k',
    semiLogYAxis: 'ln(P_k / g_k)',
    sameBanner: 'Same bath energy Q = 100ε — two-level system (Δ = ε)',
    samePanelTitle: (n: number, t: number) => `N = ${n} · T = ${Math.round(t)} K`,
    legendExact: 'exact marginal',
    legendBoltz: 'Boltzmann (N → ∞)',
    legendBoltzLine: 'Boltzmann (−βE_k − ln Z)',
    readOmega: 'Ω_tot',
    readP1: 'p₁ (exact)',
    readP0: 'P₀ (exact)',
    readBoltz: 'Boltzmann',
    readGap: 'max|P − Pᴮ|',
    describeJoint: (sys: string, n: number, om: string, pf: string, pb: string, g: string) =>
      `${sys}, N_bath = ${n}, total joint microstates ${om}, exact marginal ${pf} vs Boltzmann ${pb}, max gap ${g}.`,
    describeSame: (p25: string, p100: string, p400: string) =>
      `Same energy Q = 100 quanta across three bath sizes: p₁ = ${p25} at N = 25, ${p100} at N = 100, and ${p400} at N = 400.`,
  },
  he: {
    task: {
      'equal-strips': `בחנו את הרצועה השטוחה ב-${iso('N_bath = 3')}: לכל פס אותו גובה ${iso('1/Ω_tot')}, ובכל זאת לרמה ${iso('k = 0')} יש יותר פסים מאשר ל-${iso('k = 1')}. מדוע?`,
      'grow-bath': `עברו אל מוצק 3 מתנדים ואל תצוגת גדילת האמבט, והגדילו את ${iso('N_bath')} מ-${iso('3')} ל-${iso('1000')}. עקבו אחר הנקודות המתעקמות כלפי מטה המתיישרות אל קו בולצמן.`,
      'same-energy': `פתחו את השוואת אותה האנרגיה (${iso('Q = 100')}): שלושת האמבטים מחזיקים אותה אנרגיה בדיוק, ובכל זאת ${iso('p₁')} יורד מ-${iso('0.446')} ל-${iso('0.167')} כשהאמבט גדל. מה באמת קובע את ${iso('p₁')}?`,
    } satisfies Record<TaskId, string>,
    label: 'איור חי: הסתברות שווה לכל המיקרו-מצבים המשותפים של מערכת קטנה ואמבט איינשטיין יוצרת התפלגות שולית לא אחידה המתכנסת לגורם בולצמן עם גדילת האמבט.',
    keys: 'במקלדת: רווח מריץ או עוצר את אנימציית גדילת האמבט, אנטר מאפס לברירת המחדל.',
    viewGroup: 'תצוגה',
    viewName: {
      joint: 'משותפת ← שולית',
      growth: 'גדילת אמבט (חצי-לוג)',
      'same-energy': `אותה אנרגיה (${iso('Q = 100')})`,
    } satisfies Record<JointView, string>,
    systemGroup: 'מערכת',
    systemName: {
      'two-level': `דו-רמתית (${iso('Δ = ε')})`,
      'einstein-3': 'מוצק 3 מתנדים',
    } satisfies Record<SystemKind, string>,
    bathGroup: `גודל האמבט ${iso('N_bath')}`,
    play: 'הרצת גדילה',
    pause: 'עצירה',
    jointTitle: `מיקרו-מצבים משותפים (משקל אחיד ${iso('1/Ω_tot')})`,
    jointSubExact: (n: number) => `${iso(String(n))} פסים שווים · גובה כל פס ${iso(`1/${n}`)}`,
    jointSubLarge: (s: string) => `${iso(`Ω_tot = ${s}`)} מיקרו-מצבים שווים (לפי רמה ${iso('k')})`,
    jointXAxis: `מיקרו-מצבים משותפים מקובצים לפי רמת המערכת ${iso('k')}`,
    margTitle: (n: number, t: number) => `הסתברות שולית ${iso('P_k')} מול בולצמן (${iso(`N = ${n}, T_∞ = ${t.toFixed(1)} K`)})`,
    margYAxis: `הסתברות ${iso('P_k')}`,
    levelXAxis: `רמת המערכת ${iso('k (E_k = kε)')}`,
    semiLogTitle: `בדיקה חצי-לוגריתמית: ${iso('ln(P_k / g_k)')} מול ${iso('k')}`,
    semiLogYAxis: iso('ln(P_k / g_k)'),
    sameBanner: `אותה אנרגיית אמבט ${iso('Q = 100ε')} — מערכת דו-רמתית (${iso('Δ = ε')})`,
    samePanelTitle: (n: number, t: number) => iso(`N = ${n} · T = ${Math.round(t)} K`),
    legendExact: 'שולית מדויקת',
    legendBoltz: `בולצמן (${iso('N → ∞')})`,
    legendBoltzLine: `בולצמן (${iso(`${MINUS}βE_k ${MINUS} ln Z`)})`,
    readOmega: iso('Ω_tot'),
    readP1: `${iso('p₁')} (מדויק)`,
    readP0: `${iso('P₀')} (מדויק)`,
    readBoltz: 'בולצמן',
    readGap: iso(`max|P ${MINUS} Pᴮ|`),
    describeJoint: (sys: string, n: number, om: string, pf: string, pb: string, g: string) =>
      `${sys}, ${iso(`N_bath = ${n}`)}, מספר המיקרו-מצבים הכולל ${iso(om)}, הסתברות שולית מדויקת ${iso(pf)} מול בולצמן ${iso(pb)}, פער מרבי ${iso(g)}.`,
    describeSame: (p25: string, p100: string, p400: string) =>
      `אותה אנרגיה ${iso('Q = 100')} בשלושה אמבטים: ${iso(`p₁ = ${p25}`)} ב-${iso('N = 25')}, ${iso(p100)} ב-${iso('N = 100')}, ו-${iso(p400)} ב-${iso('N = 400')}.`,
  },
} satisfies Record<Lang, unknown>;

export interface JointMarginalProps {
  id?: string;
  lang: Lang;
  view?: JointView;
  system?: SystemKind;
  nBath?: number;
  qPerOsc?: number;
  tasks?: TaskId[];
}

function cleanView(v: unknown, fallback: JointView): JointView {
  return v === 'joint' || v === 'growth' || v === 'same-energy' ? v : fallback;
}

function cleanSystem(v: unknown, fallback: SystemKind): SystemKind {
  return v === 'two-level' || v === 'einstein-3' ? v : fallback;
}

function cleanBath(v: unknown, fallback: number): number {
  if (typeof v === 'number' && Number.isFinite(v) && v >= 2) {
    return Math.min(5000, Math.max(2, Math.round(v)));
  }
  return fallback;
}

function cleanQPerOsc(v: unknown, fallback: number): number {
  if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
    return Math.min(10, Math.max(0.2, v));
  }
  return fallback;
}

function formatOmega(logOmega: number): { text: string; exactInt: number | null } {
  if (logOmega <= Math.log(1e6) + 1e-9) {
    const exactInt = Math.round(Math.exp(logOmega));
    return { text: String(exactInt), exactInt };
  }
  const exp10 = Math.round(logOmega / Math.LN10);
  return { text: `10^${exp10}`, exactInt: null };
}

function formatGap(gap: number): string {
  if (gap === 0) return '0';
  if (gap >= 1e-3) return gap.toFixed(4);
  return gap.toExponential(2);
}

function levelColor(k: number, count: number, p: Palette): string {
  if (count <= 2) return k === 0 ? p.cold : p.hot;
  const stops = [p.cold, p.velocity, p.work, p.energy, p.heat, p.hot, p.entropy];
  const t = Math.min(1, k / Math.min(count - 1, 10)) * (stops.length - 1);
  const idx = Math.min(stops.length - 2, Math.floor(t));
  return mix(stops[idx], stops[idx + 1], t - idx);
}

function buildLevels(sys: SystemKind): Levels {
  return sys === 'two-level' ? twoLevel(1, EPSILON_REF) : einsteinLevels(3, 40, EPSILON_REF);
}

interface SameEnergyEntry {
  nBath: number;
  temperature: number;
  marginal: Float64Array;
  boltzmann: Float64Array;
}

const SAME_ENERGY_DATA: SameEnergyEntry[] = (() => {
  const lv = twoLevel(1, EPSILON_REF);
  return SAME_ENERGY_BATHS.map((nBath) => {
    const joint = enumerateJoint(lv, nBath, SAME_ENERGY_Q);
    const marginal = marginalOccupation(joint);
    const beta = bathBetaExact(nBath, SAME_ENERGY_Q, EPSILON_REF);
    const temperature = 1 / (K_B * beta);
    const boltzmann = boltzmannDistribution(lv, temperature);
    return { nBath, temperature, marginal, boltzmann };
  });
})();

export default function JointMarginal(props: JointMarginalProps) {
  const figId = props.id ?? 'fig-11-1a';
  const L = TEXT[props.lang];
  const dir = props.lang === 'he' ? 'rtl' : 'ltr';
  const narrow = useNarrow();

  const initView = cleanView(props.view, 'joint');
  const initSystem = cleanSystem(props.system, 'two-level');
  const initBath = cleanBath(props.nBath, 3);
  const initQ = cleanQPerOsc(props.qPerOsc, 1);

  const [view, setView] = useState<JointView>(initView);
  const [system, setSystem] = useState<SystemKind>(initSystem);
  const [nBath, setNBath] = useState<number>(initBath);
  const [qPerOsc, setQPerOsc] = useState<number>(initQ);
  const [playing, setPlaying] = useState(false);
  const [live, setLive] = useState('');

  const stateRef = useRef({ view, system, nBath, qPerOsc });
  stateRef.current = { view, system, nBath, qPerOsc };
  const invalidateRef = useRef(() => {});

  const tasks: TaskDef[] = (props.tasks ?? []).map((id) => ({ id, label: L.task[id] }));

  // Compute exact joint enumeration & Boltzmann reference for current state
  const model = useMemo(() => {
    const levels = buildLevels(system);
    const qTot = Math.max(1, Math.round(qPerOsc * nBath));
    const joint = enumerateJoint(levels, nBath, qTot);
    const marginal = marginalOccupation(joint);
    const tempInf = bathTemperature(qPerOsc, EPSILON_REF);
    const boltz = boltzmannDistribution(levels, tempInf);
    const maxGap = supNorm(marginal, boltz);
    const omega = formatOmega(joint.logTotalMultiplicity);
    const focusIdx = system === 'two-level' ? 1 : 0;
    return {
      levels,
      qTot,
      joint,
      marginal,
      tempInf,
      boltz,
      maxGap,
      omega,
      focusIdx,
      pFocus: marginal[focusIdx],
      pBoltz: boltz[focusIdx],
    };
  }, [system, nBath, qPerOsc]);

  const modelRef = useRef(model);
  modelRef.current = model;

  // Step bus subscription
  useEffect(
    () =>
      subscribeSteps(figId, (st) => {
        if ('view' in st) setView(cleanView(st.view, stateRef.current.view));
        if ('system' in st) setSystem(cleanSystem(st.system, stateRef.current.system));
        if ('nBath' in st) setNBath(cleanBath(st.nBath, stateRef.current.nBath));
        if ('qPerOsc' in st) setQPerOsc(cleanQPerOsc(st.qPerOsc, stateRef.current.qPerOsc));
        setPlaying(false);
      }),
    [figId],
  );

  // Growth cycle animation timer
  useEffect(() => {
    if (!playing) return;
    if (view === 'same-energy') {
      setPlaying(false);
      return;
    }
    const timer = window.setInterval(() => {
      setNBath((cur) => {
        const idx = BATH_SIZES.indexOf(cur as (typeof BATH_SIZES)[number]);
        const nextIdx = idx >= 0 ? (idx + 1) % BATH_SIZES.length : 0;
        return BATH_SIZES[nextIdx];
      });
    }, 1250);
    return () => window.clearInterval(timer);
  }, [playing, view]);

  // Task completion checks & screen-reader summary updates
  useEffect(() => {
    const want = (t: TaskId) => props.tasks?.includes(t);
    if (want('equal-strips') && view === 'joint' && nBath <= 6) markTask(`${figId}:equal-strips`);
    if (want('grow-bath') && view === 'growth' && nBath >= 100) markTask(`${figId}:grow-bath`);
    if (want('same-energy') && view === 'same-energy') markTask(`${figId}:same-energy`);

    if (view === 'same-energy') {
      setLive(
        L.describeSame(
          SAME_ENERGY_DATA[0].marginal[1].toFixed(3),
          SAME_ENERGY_DATA[1].marginal[1].toFixed(3),
          SAME_ENERGY_DATA[2].marginal[1].toFixed(3),
        ),
      );
    } else {
      setLive(
        L.describeJoint(
          L.systemName[system],
          nBath,
          model.omega.text,
          model.pFocus.toFixed(3),
          model.pBoltz.toFixed(3),
          formatGap(model.maxGap),
        ),
      );
    }
    invalidateRef.current();
  }, [view, system, nBath, qPerOsc, narrow, props.lang]);

  // ---- Canvas drawing helpers ----
  const drawMarginalBars = (
    ctx: CanvasRenderingContext2D,
    outer: { x: number; y: number; w: number; h: number },
    p: Palette,
    m: typeof model,
    title: string,
  ) => {
    const isTwo = m.levels.quanta.length === 2;
    const maxK = isTwo ? 1 : 12;
    const nBars = maxK + 1;

    // Panel title
    ctx.save();
    ctx.font = `600 12px ${p.fontUi}`;
    ctx.fillStyle = p.ink;
    ctx.direction = dir;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(title, outer.x + outer.w / 2, outer.y + 6);
    ctx.restore();

    const plotBox = insetBox(outer, { l: 48, r: 14, t: 38, b: 42 });
    const yMax = isTwo ? 0.85 : 0.35;
    const yTicks = isTwo ? [0, 0.2, 0.4, 0.6, 0.8] : [0, 0.1, 0.2, 0.3];
    const xTicks = isTwo ? [0, 1] : [0, 2, 4, 6, 8, 10, 12];

    const plot = makePlot(
      plotBox,
      {
        min: -0.6,
        max: maxK + 0.6,
        ticks: xTicks,
        format: (v) => String(Math.round(v)),
        label: L.levelXAxis,
      },
      {
        min: 0,
        max: yMax,
        ticks: yTicks,
        format: (v) => v.toFixed(1),
        label: L.margYAxis,
      },
    );
    drawAxes(ctx, plot, p, { dir });

    const barW = Math.max(4, (plotBox.w / (nBars + 0.6)) * (isTwo ? 0.52 : 0.72));
    const y0 = plot.py(0);

    for (let k = 0; k < nBars; k++) {
      const pk = m.marginal[k] ?? 0;
      const bk = m.boltz[k] ?? 0;
      const cx = plot.px(k);
      const top = plot.py(Math.min(pk, yMax));
      const h = Math.max(0, y0 - top);
      const col = levelColor(k, m.levels.quanta.length, p);

      if (h > 0.4) {
        ctx.fillStyle = withAlpha(col, 0.88);
        ctx.fillRect(cx - barW / 2, top, barW, h);
        ctx.strokeStyle = col;
        ctx.lineWidth = 1;
        ctx.strokeRect(cx - barW / 2, top, barW, h);
      }

      // Value annotation on two-level bars
      if (isTwo) {
        ctx.save();
        ctx.font = `600 11px ${p.fontUi}`;
        ctx.fillStyle = p.ink;
        ctx.direction = 'ltr';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.fillText(pk.toFixed(3), cx, Math.min(top, plot.py(bk)) - 8);
        ctx.restore();
      }

      // Boltzmann black dot with crisp paper halo
      const by = plot.py(Math.min(bk, yMax));
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, by, isTwo ? 5.2 : 3.8, 0, Math.PI * 2);
      ctx.fillStyle = p.ink;
      ctx.fill();
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = p.paper;
      ctx.stroke();
      ctx.restore();
    }

    // Legend row under title
    ctx.save();
    ctx.font = `500 11px ${p.fontUi}`;
    ctx.direction = dir;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    const ly = outer.y + 26;
    const lx = plotBox.x + 6;
    ctx.fillStyle = p.cold;
    ctx.fillRect(lx, ly - 4, 10, 8);
    ctx.fillStyle = p.ink2;
    ctx.fillText(L.legendExact, lx + 14, ly);
    const w1 = ctx.measureText(L.legendExact).width;
    const dotX = lx + 14 + w1 + 18;
    ctx.beginPath();
    ctx.arc(dotX, ly, 3.8, 0, Math.PI * 2);
    ctx.fillStyle = p.ink;
    ctx.fill();
    ctx.fillStyle = p.ink2;
    ctx.fillText(L.legendBoltz, dotX + 8, ly);
    ctx.restore();
  };

  const drawFlatJointPanel = (
    ctx: CanvasRenderingContext2D,
    outer: { x: number; y: number; w: number; h: number },
    p: Palette,
    m: typeof model,
  ) => {
    ctx.save();
    ctx.font = `600 12px ${p.fontUi}`;
    ctx.fillStyle = p.ink;
    ctx.direction = dir;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(L.jointTitle, outer.x + outer.w / 2, outer.y + 6);

    ctx.font = `500 11px ${p.fontUi}`;
    ctx.fillStyle = p.ink2;
    const sub =
      m.omega.exactInt !== null && m.omega.exactInt <= 100
        ? L.jointSubExact(m.omega.exactInt)
        : L.jointSubLarge(m.omega.text);
    ctx.fillText(sub, outer.x + outer.w / 2, outer.y + 23);
    ctx.restore();

    const padL = 52;
    const padR = 14;
    const padT = 50;
    const padB = 46;
    const bx = outer.x + padL;
    const by = outer.y + padT;
    const bw = Math.max(20, outer.w - padL - padR);
    const bh = Math.max(40, outer.h - padT - padB);

    // Subtle band height occupies 78% of box so y-axis 1/Omega_tot line sits cleanly below top
    const topPad = bh * 0.14;
    const bandY = by + topPad;
    const bandH = bh - topPad;

    // Axes for flat microcanonical distribution
    ctx.save();
    ctx.strokeStyle = p.rule;
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(bx, bandY);
    ctx.lineTo(bx + bw, bandY);
    ctx.stroke();
    ctx.setLineDash([]);

    // Draw contiguous colored level blocks of full height bandH
    let cursor = bx;
    const count = m.levels.quanta.length;
    for (let k = 0; k < count; k++) {
      const frac = m.marginal[k];
      if (!(frac > 0)) continue;
      const segW = frac * bw;
      const col = levelColor(k, count, p);
      ctx.fillStyle = withAlpha(col, 0.88);
      ctx.fillRect(cursor, bandY, segW, bandH);
      // Crisp separator between level blocks
      if (cursor > bx + 0.5) {
        ctx.strokeStyle = p.paper;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(cursor, bandY);
        ctx.lineTo(cursor, bandY + bandH);
        ctx.stroke();
      }
      // Label level inside block if wide enough
      if (segW >= 32) {
        ctx.font = `600 11px ${p.fontUi}`;
        ctx.direction = 'ltr';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#ffffff';
        ctx.fillText(`k=${k}`, cursor + segW / 2, bandY + bandH / 2 - 7);
        if (m.omega.exactInt !== null && m.omega.exactInt <= 1000) {
          const stripCount = Math.round(Math.exp(m.joint.logJointCount[k]));
          ctx.font = `500 10px ${p.fontUi}`;
          ctx.fillText(`(${stripCount})`, cursor + segW / 2, bandY + bandH / 2 + 8);
        } else {
          ctx.font = `500 10px ${p.fontUi}`;
          ctx.fillText(`${(frac * 100).toFixed(0)}%`, cursor + segW / 2, bandY + bandH / 2 + 8);
        }
      }
      cursor += segW;
    }

    // Crisp white vertical dividers between individual microstates when Omega_tot <= 100
    if (m.omega.exactInt !== null && m.omega.exactInt <= 100) {
      const nTot = m.omega.exactInt;
      ctx.strokeStyle = withAlpha(p.paper, 0.85);
      ctx.lineWidth = nTot <= 24 ? 1.4 : 0.9;
      ctx.beginPath();
      for (let j = 1; j < nTot; j++) {
        const sx = bx + (j / nTot) * bw;
        ctx.moveTo(sx, bandY);
        ctx.lineTo(sx, bandY + bandH);
      }
      ctx.stroke();
    }

    // Outer border around the flat band
    ctx.strokeStyle = p.ink;
    ctx.lineWidth = 1.4;
    ctx.strokeRect(bx, bandY, bw, bandH);

    // Y-axis frame + ticks: 0 and 1/Ω_tot
    ctx.strokeStyle = p.ink2;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.lineTo(bx, bandY + bandH);
    ctx.lineTo(bx + bw, bandY + bandH);
    ctx.stroke();

    ctx.font = `11px ${p.fontUi}`;
    ctx.fillStyle = p.ink2;
    ctx.direction = 'ltr';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText('0', bx - 6, bandY + bandH);
    ctx.fillText('1/Ω', bx - 6, bandY);

    // X-axis label
    ctx.font = `600 12px ${p.fontUi}`;
    ctx.fillStyle = p.ink;
    ctx.direction = dir;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillText(L.jointXAxis, bx + bw / 2, outer.y + outer.h - 6);
    ctx.restore();
  };

  const drawSemiLogPanel = (
    ctx: CanvasRenderingContext2D,
    outer: { x: number; y: number; w: number; h: number },
    p: Palette,
    m: typeof model,
  ) => {
    const isTwo = m.levels.quanta.length === 2;
    const maxK = isTwo ? 1 : 12;

    ctx.save();
    ctx.font = `600 12px ${p.fontUi}`;
    ctx.fillStyle = p.ink;
    ctx.direction = dir;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(L.semiLogTitle, outer.x + outer.w / 2, outer.y + 6);
    ctx.restore();

    const plotBox = insetBox(outer, { l: 50, r: 14, t: 38, b: 42 });
    const yMin = isTwo ? -1.4 : -12;
    const yMax = 0.2;
    const yTicks = isTwo ? [-1.2, -0.8, -0.4, 0] : [-12, -9, -6, -3, 0];
    const xTicks = isTwo ? [0, 1] : [0, 2, 4, 6, 8, 10, 12];

    const plot = makePlot(
      plotBox,
      {
        min: isTwo ? -0.2 : 0,
        max: isTwo ? 1.2 : maxK,
        ticks: xTicks,
        format: (v) => String(Math.round(v)),
        label: L.levelXAxis,
      },
      {
        min: yMin,
        max: yMax,
        ticks: yTicks,
        format: (v) => (v < 0 ? `${MINUS}${Math.abs(v).toFixed(isTwo ? 1 : 0)}` : '0'),
        label: L.semiLogYAxis,
      },
    );
    drawAxes(ctx, plot, p, { dir });

    // Boltzmann straight line: ln(P_k^B / g_k) = -beta * k * eps + ln(P_0^B)
    const betaInf = 1 / (K_B * m.tempInf);
    const intercept = Math.log(m.boltz[0]) - m.levels.logDegeneracy[0];
    const slopePerK = -betaInf * EPSILON_REF;
    drawCurve(ctx, plot, (k) => intercept + slopePerK * k, { color: p.ink, width: 2 });

    // Exact finite-bath points ln(P_k / g_k)
    const pts: [number, number][] = [];
    for (let k = 0; k <= maxK && k < m.levels.quanta.length; k++) {
      const pk = m.marginal[k];
      if (!(pk > 1e-12)) continue;
      const yVal = Math.log(pk) - m.levels.logDegeneracy[k];
      if (yVal < yMin - 1) continue;
      pts.push([k, yVal]);
    }

    // Connect exact points
    ctx.save();
    ctx.beginPath();
    ctx.rect(plotBox.x, plotBox.y - 2, plotBox.w, plotBox.h + 4);
    ctx.clip();
    if (pts.length >= 2) {
      ctx.strokeStyle = withAlpha(p.cold, 0.75);
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      for (let i = 0; i < pts.length; i++) {
        const sx = plot.px(pts[i][0]);
        const sy = plot.py(pts[i][1]);
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.stroke();
    }
    for (const [k, yVal] of pts) {
      const sx = plot.px(k);
      const sy = plot.py(yVal);
      ctx.beginPath();
      ctx.arc(sx, sy, 4.2, 0, Math.PI * 2);
      ctx.fillStyle = p.cold;
      ctx.fill();
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = p.paper;
      ctx.stroke();
    }
    ctx.restore();

    // Legend
    ctx.save();
    ctx.font = `500 11px ${p.fontUi}`;
    ctx.direction = dir;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const ly = outer.y + 26;
    const lx = plotBox.x + 6;
    ctx.beginPath();
    ctx.arc(lx + 4, ly, 3.8, 0, Math.PI * 2);
    ctx.fillStyle = p.cold;
    ctx.fill();
    ctx.fillStyle = p.ink2;
    ctx.fillText(L.legendExact, lx + 12, ly);
    const w1 = ctx.measureText(L.legendExact).width;
    const lineX = lx + 12 + w1 + 14;
    ctx.strokeStyle = p.ink;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(lineX, ly);
    ctx.lineTo(lineX + 14, ly);
    ctx.stroke();
    ctx.fillStyle = p.ink2;
    ctx.fillText(L.legendBoltzLine, lineX + 18, ly);
    ctx.restore();
  };

  const drawSameEnergyView = (ctx: CanvasRenderingContext2D, vw: { w: number; h: number }, p: Palette) => {
    // Banner title
    ctx.save();
    ctx.font = `600 12.5px ${p.fontUi}`;
    ctx.fillStyle = p.ink;
    ctx.direction = dir;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(L.sameBanner, vw.w / 2, 8);
    ctx.restore();

    const topOffset = 28;
    const availH = vw.h - topOffset;

    for (let idx = 0; idx < SAME_ENERGY_DATA.length; idx++) {
      const entry = SAME_ENERGY_DATA[idx];
      const box = narrow
        ? { x: 4, y: topOffset + (availH / 3) * idx, w: vw.w - 8, h: availH / 3 }
        : { x: (vw.w / 3) * idx, y: topOffset, w: vw.w / 3, h: availH };

      ctx.save();
      ctx.font = `600 12px ${p.fontUi}`;
      ctx.fillStyle = p.ink;
      ctx.direction = dir;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(L.samePanelTitle(entry.nBath, entry.temperature), box.x + box.w / 2, box.y + 4);
      ctx.restore();

      const plotBox = insetBox(box, { l: narrow ? 46 : idx === 0 ? 48 : 34, r: 12, t: 26, b: 34 });
      const plot = makePlot(
        plotBox,
        {
          min: -0.6,
          max: 1.6,
          ticks: [0, 1],
          format: (v) => (v === 0 ? 'k=0' : 'k=1'),
        },
        {
          min: 0,
          max: 1.0,
          ticks: [0, 0.25, 0.5, 0.75, 1],
          format: (v) => (idx === 0 || narrow ? v.toFixed(2) : v === 0 || v === 0.5 || v === 1 ? v.toFixed(1) : ''),
          label: idx === 0 && !narrow ? L.margYAxis : undefined,
        },
      );
      drawAxes(ctx, plot, p, { dir });

      const barW = Math.min(48, plotBox.w * 0.34);
      const y0 = plot.py(0);

      for (let k = 0; k < 2; k++) {
        const pk = entry.marginal[k];
        const bk = entry.boltzmann[k];
        const cx = plot.px(k);
        const top = plot.py(pk);
        const col = k === 0 ? p.cold : p.hot;

        ctx.fillStyle = withAlpha(col, 0.88);
        ctx.fillRect(cx - barW / 2, top, barW, Math.max(0, y0 - top));
        ctx.strokeStyle = col;
        ctx.lineWidth = 1.2;
        ctx.strokeRect(cx - barW / 2, top, barW, Math.max(0, y0 - top));

        // Boltzmann dot
        const by = plot.py(bk);
        ctx.beginPath();
        ctx.arc(cx, by, 4.6, 0, Math.PI * 2);
        ctx.fillStyle = p.ink;
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = p.paper;
        ctx.stroke();

        // Numeric label above bar
        ctx.save();
        ctx.font = `600 11px ${p.fontUi}`;
        ctx.fillStyle = p.ink;
        ctx.direction = 'ltr';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.fillText(pk.toFixed(3), cx, Math.min(top, by) - 6);
        ctx.restore();
      }
    }
  };

  const draw = ({ ctx, view: vw, palette: p }: FrameInfo) => {
    const curView = stateRef.current.view;
    const m = modelRef.current;

    if (curView === 'same-energy') {
      drawSameEnergyView(ctx, vw, p);
      return;
    }

    const leftBox = narrow
      ? { x: 0, y: 0, w: vw.w, h: vw.h * 0.48 }
      : { x: 0, y: 0, w: vw.w * 0.5, h: vw.h };
    const rightBox = narrow
      ? { x: 0, y: vw.h * 0.5, w: vw.w, h: vw.h * 0.5 }
      : { x: vw.w * 0.5, y: 0, w: vw.w * 0.5, h: vw.h };

    if (curView === 'joint') {
      drawFlatJointPanel(ctx, leftBox, p, m);
      drawMarginalBars(ctx, rightBox, p, m, L.margTitle(stateRef.current.nBath, m.tempInf));
    } else {
      drawMarginalBars(ctx, leftBox, p, m, L.margTitle(stateRef.current.nBath, m.tempInf));
      drawSemiLogPanel(ctx, rightBox, p, m);
    }
  };

  const { canvasRef, invalidate } = useFigureCanvas(draw, {
    worldWidth: 1,
    worldHeight: 1,
    animate: false,
  });
  invalidateRef.current = invalidate;

  const reset = () => {
    setPlaying(false);
    setView(initView);
    setSystem(initSystem);
    setNBath(initBath);
    setQPerOsc(initQ);
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === ' ') {
      if (stateRef.current.view !== 'same-energy') {
        setPlaying((prev) => !prev);
      }
    } else if (e.key === 'Enter') {
      reset();
    } else {
      return;
    }
    e.preventDefault();
  };

  const aspect = narrow ? (view === 'same-energy' ? 0.65 : 0.72) : 1.95;

  return (
    <SimShell
      fig={figId}
      lang={props.lang}
      label={`${L.label} ${live} ${L.keys}`}
      canvasRef={canvasRef}
      aspect={aspect}
      live={live}
      tasks={tasks}
      onReset={reset}
      onKeyDown={onKeyDown}
      readout={
        view === 'same-energy' ? (
          <span class="gas-readout">
            <span>
              <bdi class="ltr">
                p₁ (N = 25) = <output class="q" data-testid="p1-n25">{SAME_ENERGY_DATA[0].marginal[1].toFixed(3)}</output>
              </bdi>
            </span>
            <span>
              <bdi class="ltr">
                p₁ (N = 100) = <output class="q" data-testid="p1-n100">{SAME_ENERGY_DATA[1].marginal[1].toFixed(3)}</output>
              </bdi>
            </span>
            <span>
              <bdi class="ltr">
                p₁ (N = 400) = <output class="q" data-testid="p1-n400">{SAME_ENERGY_DATA[2].marginal[1].toFixed(3)}</output>
              </bdi>
            </span>
          </span>
        ) : (
          <span class="gas-readout">
            <span>
              {L.readOmega} ={' '}
              <bdi class="ltr">
                <output class="q" data-testid="omega-tot">{model.omega.text}</output>
              </bdi>
            </span>
            <span>
              {system === 'two-level' ? L.readP1 : L.readP0} ={' '}
              <bdi class="ltr">
                <output class="q" data-testid="p-focus">{model.pFocus.toFixed(3)}</output>
              </bdi>
            </span>
            <span>
              {L.readBoltz} ={' '}
              <bdi class="ltr">
                <output class="q" data-testid="p-boltz">{model.pBoltz.toFixed(3)}</output>
              </bdi>
            </span>
            <span>
              {L.readGap} ={' '}
              <bdi class="ltr">
                <output class="q" data-testid="max-gap">{formatGap(model.maxGap)}</output>
              </bdi>
            </span>
          </span>
        )
      }
      controls={
        <>
          <div class="group" role="group" aria-label={L.viewGroup}>
            {(['joint', 'growth', 'same-energy'] as JointView[]).map((v) => (
              <button
                key={v}
                type="button"
                class={`toggle ${view === v ? 'on' : ''}`}
                aria-pressed={view === v}
                data-view={v}
                onClick={() => {
                  setView(v);
                  if (v === 'same-energy') setPlaying(false);
                }}
              >
                {L.viewName[v]}
              </button>
            ))}
          </div>

          {view !== 'same-energy' && (
            <>
              <div class="group" role="group" aria-label={L.systemGroup}>
                {(['two-level', 'einstein-3'] as SystemKind[]).map((sys) => (
                  <button
                    key={sys}
                    type="button"
                    class={`toggle ${system === sys ? 'on' : ''}`}
                    aria-pressed={system === sys}
                    data-system={sys}
                    onClick={() => setSystem(sys)}
                  >
                    {L.systemName[sys]}
                  </button>
                ))}
              </div>

              <div class="group" role="group" aria-label={L.bathGroup}>
                {BATH_SIZES.map((b) => (
                  <button
                    key={b}
                    type="button"
                    class={`toggle ${nBath === b ? 'on' : ''}`}
                    aria-pressed={nBath === b}
                    data-nbath={String(b)}
                    onClick={() => {
                      setPlaying(false);
                      setNBath(b);
                    }}
                  >
                    <bdi dir="ltr">N = {b}</bdi>
                  </button>
                ))}
                <button
                  type="button"
                  class={`toggle ${playing ? 'on' : ''}`}
                  aria-pressed={playing}
                  data-action="play"
                  onClick={() => setPlaying((prev) => !prev)}
                >
                  {playing ? L.pause : L.play}
                </button>
              </div>
            </>
          )}
        </>
      }
    />
  );
}
