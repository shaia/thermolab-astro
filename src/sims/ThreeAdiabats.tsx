/**
 * Three adiabatic processes compared, the multi-step adiabatic staircase limit, and microscopic
 * free expansion in a 2D kinetic box (lesson 6.1, figure fig-6-1b).
 *
 * Base state: 1 mol ideal gas (N = N_A), T_1 = 300 K, V_1 = 10.0 L (0.010 m^3),
 * P_1 = R T_1 / V_1 ≈ 249.43 kPa.
 *
 * Three views computed live from src/physics/processes.ts and src/physics/kinetics.ts:
 *  1. `compare`: expand (V_1 → 2 V_1) comparing slow quasistatic adiabat, constant external load
 *     P_ext (adjustable down to 0 = free expansion), and free expansion; or compress (V_1 → V_1/2)
 *     comparing slow quasistatic adiabat vs sudden equilibrium slam. Left: P–V plane; Right: T–V plane
 *     (smooth curve ONLY for the quasistatic adiabat; isolated dots for irreversible routes).
 *  2. `staircase`: n spontaneous equilibrium release steps from V_1 to 2 V_1 approaching T_ad from
 *     above as O(1/n), paired with a log–log convergence plot of |T_n − T_ad|/T_ad vs n.
 *  3. `micro`: 120 argon particles initially confined to the left half of a 2D box; removing the
 *     partition calls `freeExpansionMicrostate(gas, 2, 'x')` without touching any velocity, keeping
 *     T_kin(t)/T_0 identically 1.000 while P(t)/P_0 drops from 1.00 toward 0.50.
 *
 * Steps may set { view, mode, dof, pExtFrac, steps, released }.
 * Tasks: three-routes, compress-compare, staircase-limit, micro-free.
 */

import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Lang } from '~/i18n';
import {
  ARGON_MASS,
  idealPressure,
  initialiseGas,
  kineticTemperature,
  longTimePressure,
  maxStableDt,
  rmsSpeed,
  step as stepGas,
  uniform,
  wallLength,
  type Gas,
  type Wall,
} from '~/physics/kinetics';
import {
  adiabatic,
  adiabaticAgainstConstantPressure,
  adiabaticFinalTemperature,
  adiabaticStaircase,
  againstConstantExternalPressure,
  EquilibriumState,
  externalPressureForEquilibriumAt,
  freeExpansion,
  freeExpansionMicrostate,
  N_A,
} from '~/physics/processes';
import { markTask } from '~/progress/store';
import { subscribeSteps } from '~/ui/steps';
import { useFigureCanvas, type FrameInfo } from './core/canvas';
import { arrow, withAlpha } from './core/ink';
import { drawAxes, drawCurve, drawMarker, insetBox, makePlot, niceTicks } from './core/plot';
import SimShell, { Slider, Toggle, type TaskDef } from './core/SimShell';
import { useNarrow } from './core/useNarrow';

export type ThreeView = 'compare' | 'staircase' | 'micro';
export type ThreeMode = 'expand' | 'compress';
export type ThreeAdiabatsTaskId = 'three-routes' | 'compress-compare' | 'staircase-limit' | 'micro-free';
export type Dof = 3 | 5 | 6;

export interface ThreeAdiabatsProps {
  id: string;
  lang: Lang;
  view?: ThreeView;
  mode?: ThreeMode;
  dof?: Dof;
  pExtFrac?: number;
  steps?: number;
  released?: boolean;
  tasks?: ThreeAdiabatsTaskId[];
}

const VIEW_LIST: ThreeView[] = ['compare', 'staircase', 'micro'];
const MODE_LIST: ThreeMode[] = ['expand', 'compress'];
const DOF_LIST: Dof[] = [3, 5, 6];
const STAIRCASE_STEPS = [1, 2, 4, 8, 16, 64, 256] as const;
const FIT_STEPS = [8, 16, 64, 256] as const;

const T1 = 300; // K
const V1 = 0.01; // 10.0 L [m^3]

// Microscopic box parameters (matching GasBox.tsx time-scale convention)
const MICRO_N = 120;
const MICRO_LX = 1e-6; // initial left chamber width [m]
const MICRO_LY = 1e-6; // chamber height [m]
const CROSS_REF = MICRO_LX / rmsSpeed(T1, ARGON_MASS);
const RATE = CROSS_REF / 1.5; // 1 crossing of left chamber ≈ 1.5 s of real time
const WIN_CROSS = 0.22; // short pressure averaging window in crossing times
const P0_MICRO = idealPressure(MICRO_N, T1, MICRO_LX * MICRO_LY);

const MINUS = '−';
const iso = (s: string) => `\u2066${s}\u2069`;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const signed = (v: number, digits = 1) => {
  const t = Math.abs(v).toFixed(digits);
  return Number(t) === 0 ? (0).toFixed(digits) : (v < 0 ? MINUS : '') + t;
};
const isDof = (v: unknown): v is Dof => v === 3 || v === 5 || v === 6;

const eqExpandFrac = (f: Dof) => f / (2 * f + 2);

function snapSteps(n: number | undefined): number {
  if (typeof n !== 'number' || !Number.isFinite(n)) return 16;
  let best: number = STAIRCASE_STEPS[0];
  let bestDist = Math.abs(n - best);
  for (const cand of STAIRCASE_STEPS) {
    const d = Math.abs(n - cand);
    if (d < bestDist) {
      best = cand;
      bestDist = d;
    }
  }
  return best;
}

interface MicroSim {
  gas: Gas;
  released: boolean;
  t: number;
  tBefore: number;
  tAfter: number;
  tRelease: number | null;
  segImpulse: number;
  segDt: number;
  winImpulse: number;
  winStart: number;
  /** [time ns, T_kin / T_0] */
  tTrace: [number, number][];
  /** [time ns, P_win / P_0] */
  pWinTrace: [number, number][];
  /** [time ns, P_run / P_0] */
  pRunTrace: [number, number][];
  hits: { x: number; y: number; wall: Wall; age: number }[];
  lastFrame: number | null;
  seed: number;
}

function createMicroSim(startReleased: boolean, seed: number): MicroSim {
  const confined = initialiseGas(MICRO_N, [MICRO_LX, MICRO_LY], T1, ARGON_MASS, uniform(seed));
  const tBefore = kineticTemperature(confined);
  const gas = startReleased ? freeExpansionMicrostate(confined, 2, 'x') : confined;
  const tAfter = kineticTemperature(gas);
  const initP = longTimePressure(gas) / P0_MICRO;
  return {
    gas,
    released: startReleased,
    t: 0,
    tBefore,
    tAfter,
    tRelease: startReleased ? 0 : null,
    segImpulse: 0,
    segDt: 0,
    winImpulse: 0,
    winStart: 0,
    tTrace: [[0, tAfter / T1]],
    pWinTrace: [],
    pRunTrace: [[0, initP]],
    hits: [],
    lastFrame: null,
    seed,
  };
}

const TEXT = {
  en: {
    task: {
      'three-routes':
        'In compare (expand) mode (expanding to a stop at 2V_1), drag the external load P_ext / P_1 down toward 0. Watch the fixed-load route merge into free expansion while staying hotter than the slow adiabat.',
      'compress-compare':
        'Switch compare mode to compress (V_1 → V_1/2). Compare the slammed piston temperature T_slam and work against the quasistatic adiabat.',
      'staircase-limit':
        'Open the staircase view and step n up from 1 to 64 or 256. Watch the step rectangles converge onto the adiabat (their equilibrium endpoints approaching from above while total work rises from below) and the error fall as 1/n.',
      'micro-free':
        'Open the microscopic view and remove the partition. Why does T_kin stay identically constant while P/P_0 drops toward 0.50?',
    } satisfies Record<ThreeAdiabatsTaskId, string>,
    label:
      'Live figure: three adiabatic processes compared in the P–V and T–V planes (slow adiabat, constant external load, free expansion), the multi-step adiabatic staircase converging as 1/n, and a 2D microscopic free-expansion box.',
    keys: 'Keys: Enter switches view; in compare view up/down flip expand/compress and left/right adjust P_ext; in staircase view arrows step n; in micro view Space toggles the partition.',
    viewGroup: 'view',
    view: { compare: 'three routes', staircase: 'staircase limit', micro: 'microscopic box' } satisfies Record<ThreeView, string>,
    modeGroup: 'mode and degrees of freedom',
    mode: { expand: 'expand (V₁ → 2V₁)', compress: 'compress (V₁ → V₁/2)' } satisfies Record<ThreeMode, string>,
    stepsGroup: 'step count and degrees of freedom',
    microGroup: 'partition controls',
    pExtSlider: 'external load P_ext / P_1',
    releasePartition: 'remove partition',
    reconfine: 'reset confined',
    xAxisV: 'volume V (L)',
    yAxisP: 'pressure P (kPa)',
    yAxisT: 'temperature T (K)',
    xAxisN: 'steps n (log)',
    yAxisErr: '|T_n − T_ad| / T_ad (log)',
    xAxisTime: 'time (ns)',
    yAxisNorm: 'normalized T / T_0, P / P_0',
    slowAd: 'slow adiabat',
    fixedLoad: 'fixed load',
    freeExp: 'free expansion',
    suddenSlam: 'sudden slam',
    noPath: 'no equilibrium path',
    slopeRef: 'slope −1 (∝ 1/n)',
    vacuum: 'vacuum',
    partition: 'partition',
    releasedNote: 'partition removed',
    relErr: 'rel. error',
    slope: 'slope',
    workRatio: 'W_slam / W_ad',
    freeLimit: 'free expansion',
    describeExpand: (tAd: number, wAd: number, tLoad: number, wLoad: number, tFree: number) =>
      `Three adiabatic expansions: slow adiabat T = ${tAd.toFixed(1)} K (W_on/(P_1V_1) = ${signed(wAd, 3)}), fixed load T = ${tLoad.toFixed(1)} K (W_on/(P_1V_1) = ${signed(wLoad, 3)}), free expansion T = ${tFree.toFixed(1)} K (W_on = 0).`,
    describeCompress: (tAd: number, wAd: number, tSlam: number, wSlam: number, ratio: number, dT: number) =>
      `Adiabatic compression to half volume: slow adiabat T = ${tAd.toFixed(1)} K (W_on/(P_1V_1) = ${signed(wAd, 3)}) vs sudden slam T = ${tSlam.toFixed(1)} K (W_on/(P_1V_1) = ${signed(wSlam, 3)}), work ratio ${ratio.toFixed(2)}, extra ΔT = ${dT.toFixed(1)} K.`,
    describeStaircase: (n: number, tn: number, tad: number, errPct: number, order: number) =>
      `Adiabatic staircase with n = ${n} steps: T_n = ${tn.toFixed(1)} K vs T_ad = ${tad.toFixed(1)} K (error ${errPct.toFixed(2)}%), fitted convergence slope ${order.toFixed(2)}.`,
    describeMicro: (rel: boolean, tBefore: number, tAfter: number, pRat: number) =>
      `Microscopic box (${rel ? 'partition removed' : 'confined to left half'}): T_before = ${tBefore.toFixed(1)} K, T_after = ${tAfter.toFixed(1)} K, P/P_0 = ${pRat.toFixed(2)}.`,
  },
  he: {
    task: {
      'three-routes': `בתצוגת שלושה מסלולים (התפשטות עד מעצור ב-${iso('2V_1')}), גררו את העומס החיצוני ${iso('P_ext / P_1')} לעבר ${iso('0')}. צפו במסלול העומס הקבוע מתמזג עם ההתפשטות החופשית בעודו חם יותר מהאדיאבטה הכמו-סטטית.`,
      'compress-compare': `עברו בתצוגת שלושה מסלולים לדחיסה (${iso('V_1 → V_1/2')}). השוו את הטמפרטורה ${iso('T_slam')} והעבודה של הדחיסה הפתאומית אל מול האדיאבטה הכמו-סטטית.`,
      'staircase-limit': `בתצוגת גבול מדרגות, העלו את מספר הצעדים מ-${iso('1')} ל-${iso('256')}. צפו במלבני הצעדים מתכנסים אל האדיאבטה (נקודות הקצה בשיווי משקל מתקרבות מלמעלה בעוד העבודה הכוללת עולה מלמטה) והשגיאה דועכת כמו ${iso('1/n')}.`,
      'micro-free': `פתחו את התצוגה המיקרוסקופית והסירו את המחיצה. מדוע ${iso('T_kin')} נשארת קבועה בדיוק בעוד ${iso('P/P_0')} יורד לעבר ${iso('0.50')}?`,
    } satisfies Record<ThreeAdiabatsTaskId, string>,
    label: `איור חי: השוואת שלושה תהליכים אדיאבטיים במישורי ${iso('P–V')} ו-${iso('T–V')} (אדיאבטה כמו-סטטית, עומס חיצוני קבוע, התפשטות חופשית), מדרגות הצעדים האדיאבטיים המתכנסות בשגיאה שדועכת כמו ${iso('1/n')}, וקופסה דו-ממדית של התפשטות חופשית מיקרוסקופית.`,
    keys: `במקלדת: מקש Enter מחליף תצוגה; בתצוגת ההשוואה מקשי החצים למעלה ולמטה מחליפים התפשטות/דחיסה וימינה ושמאלה משנים את ${iso('P_ext')}; בתצוגת המדרגות מקשי החצים משנים את ${iso('n')}; בתצוגה המיקרוסקופית מקש Space מסיר או מחזיר את המחיצה.`,
    viewGroup: 'תצוגה',
    view: { compare: 'שלושה מסלולים', staircase: 'גבול מדרגות', micro: 'קופסה מיקרוסקופית' } satisfies Record<ThreeView, string>,
    modeGroup: 'מצב ודרגות חופש',
    mode: { expand: `התפשטות (${iso('V₁ → 2V₁')})`, compress: `דחיסה (${iso('V₁ → V₁/2')})` } satisfies Record<ThreeMode, string>,
    stepsGroup: 'מספר מדרגות ודרגות חופש',
    microGroup: 'שליטה במחיצה',
    pExtSlider: `עומס חיצוני ${iso('P_ext / P_1')}`,
    releasePartition: 'הסר מחיצה',
    reconfine: 'החזר מחיצה',
    xAxisV: `נפח ${iso('V (L)')}`,
    yAxisP: `לחץ ${iso('P (kPa)')}`,
    yAxisT: `טמפרטורה ${iso('T (K)')}`,
    xAxisN: `מספר מדרגות ${iso('n')} (לוגריתמי)`,
    yAxisErr: `שגיאה ${iso('|T_n − T_ad| / T_ad')} (לוגריתמי)`,
    xAxisTime: `זמן (${iso('ns')})`,
    yAxisNorm: `יחסים מנורמלים ${iso('T / T_0, P / P_0')}`,
    slowAd: 'אדיאבטה כמו-סטטית',
    fixedLoad: 'עומס קבוע',
    freeExp: 'התפשטות חופשית',
    suddenSlam: 'דחיסה פתאומית',
    noPath: 'אין מסלול שיווי משקל',
    slopeRef: `שיפוע ${iso('−1')} (${iso('∝ 1/n')})`,
    vacuum: 'ריק',
    partition: 'מחיצה',
    releasedNote: 'המחיצה הוסרה',
    relErr: 'שגיאה יחסית',
    slope: 'שיפוע מותאם',
    workRatio: `יחס עבודה ${iso('W_slam / W_ad')}`,
    freeLimit: 'התפשטות חופשית',
    describeExpand: (tAd: number, wAd: number, tLoad: number, wLoad: number, tFree: number) =>
      `שלוש התפשטויות אדיאבטיות: אדיאבטה כמו-סטטית ${iso(`T = ${tAd.toFixed(1)} K`)} (${iso(`W_on/(P_1V_1) = ${signed(wAd, 3)}`)}), עומס קבוע ${iso(`T = ${tLoad.toFixed(1)} K`)} (${iso(`W_on/(P_1V_1) = ${signed(wLoad, 3)}`)}), התפשטות חופשית ${iso(`T = ${tFree.toFixed(1)} K`)} (${iso('W_on = 0')}).`,
    describeCompress: (tAd: number, wAd: number, tSlam: number, wSlam: number, ratio: number, dT: number) =>
      `דחיסה אדיאבטית לחצי נפח: אדיאבטה כמו-סטטית ${iso(`T = ${tAd.toFixed(1)} K`)} (${iso(`W_on/(P_1V_1) = ${signed(wAd, 3)}`)}) לעומת דחיסה פתאומית ${iso(`T = ${tSlam.toFixed(1)} K`)} (${iso(`W_on/(P_1V_1) = ${signed(wSlam, 3)}`)}), יחס עבודה ${iso(ratio.toFixed(2))}, חימום נוסף ${iso(`ΔT = ${dT.toFixed(1)} K`)}.`,
    describeStaircase: (n: number, tn: number, tad: number, errPct: number, order: number) =>
      `מדרגות אדיאבטיות עם ${iso(`n = ${n}`)} צעדים: ${iso(`T_n = ${tn.toFixed(1)} K`)} לעומת ${iso(`T_ad = ${tad.toFixed(1)} K`)} (שגיאה ${iso(`${errPct.toFixed(2)}%`)}), שיפוע התכנסות מותאם ${iso(order.toFixed(2))}.`,
    describeMicro: (rel: boolean, tBefore: number, tAfter: number, pRat: number) =>
      `קופסה מיקרוסקופית (${rel ? 'המחיצה הוסרה' : 'כלוא בחצי השמאלי'}): ${iso(`T_before = ${tBefore.toFixed(1)} K`)}, ${iso(`T_after = ${tAfter.toFixed(1)} K`)}, ${iso(`P/P_0 = ${pRat.toFixed(2)}`)}.`,
  },
} satisfies Record<Lang, unknown>;

export default function ThreeAdiabats(props: ThreeAdiabatsProps) {
  const L = TEXT[props.lang];
  const dir = props.lang === 'he' ? 'rtl' : 'ltr';
  const narrow = useNarrow();

  const baseDof: Dof = isDof(props.dof) ? props.dof : 3;
  const baseEqFrac = eqExpandFrac(baseDof);
  const base = {
    view: (props.view && VIEW_LIST.includes(props.view) ? props.view : 'compare') as ThreeView,
    mode: (props.mode && MODE_LIST.includes(props.mode) ? props.mode : 'expand') as ThreeMode,
    dof: baseDof,
    pExtFrac: clamp(props.pExtFrac ?? baseEqFrac, 0, baseEqFrac),
    steps: snapSteps(props.steps ?? 16),
    released: props.released ?? false,
  };

  const [view, setView] = useState<ThreeView>(base.view);
  const [mode, setMode] = useState<ThreeMode>(base.mode);
  const [dof, setDof] = useState<Dof>(base.dof);
  const [pExtFrac, setPExtFrac] = useState<number>(base.pExtFrac);
  const [steps, setSteps] = useState<number>(base.steps);
  const [released, setReleased] = useState<boolean>(base.released);
  const [live, setLive] = useState('');

  const microRef = useRef<MicroSim>(createMicroSim(base.released, 17));
  const lastReadoutRef = useRef(0);
  const dofRef = useRef<Dof>(base.dof);
  dofRef.current = dof;
  const [microReadout, setMicroReadout] = useState(() => ({
    tBefore: microRef.current.tBefore,
    tAfter: microRef.current.tAfter,
    pRatio: microRef.current.pRunTrace[0][1],
  }));

  const seen = useRef({
    pExtMoved: false,
    compressVisited: base.view === 'compare' && base.mode === 'compress',
    compressDofChanged: false,
    stairSteps: new Set<number>(base.view === 'staircase' ? [base.steps] : []),
    microReleased: base.view === 'micro' && base.released,
  });

  const tasks: TaskDef[] = (props.tasks ?? []).map((id) => ({ id, label: L.task[id] }));

  // Update DOF cleanly while keeping pExtFrac tracked to equilibrium load if it was sitting there
  const changeDof = (nextDof: Dof) => {
    const oldMax = eqExpandFrac(dof);
    const newMax = eqExpandFrac(nextDof);
    setDof(nextDof);
    setPExtFrac((prev) => (Math.abs(prev - oldMax) < 0.008 ? newMax : clamp(prev, 0, newMax)));
  };

  // Trigger partition release or re-confine cleanly
  const triggerRelease = (nextRel: boolean) => {
    const s = microRef.current;
    if (nextRel && !s.released) {
      s.tBefore = kineticTemperature(s.gas);
      s.gas = freeExpansionMicrostate(s.gas, 2, 'x');
      s.tAfter = kineticTemperature(s.gas);
      s.released = true;
      s.tRelease = s.t;
      s.segImpulse = 0;
      s.segDt = 0;
      s.winImpulse = 0;
      s.winStart = s.t;
      s.tTrace.push([s.t * 1e9, s.tAfter / T1]);
      const nextP = longTimePressure(s.gas) / P0_MICRO;
      setMicroReadout({ tBefore: s.tBefore, tAfter: s.tAfter, pRatio: nextP });
    } else if (!nextRel) {
      const fresh = createMicroSim(false, s.seed + 1);
      microRef.current = fresh;
      setMicroReadout({ tBefore: fresh.tBefore, tAfter: fresh.tAfter, pRatio: fresh.pRunTrace[0][1] });
    }
    setReleased(nextRel);
  };

  const resetMicro = (startReleased = false) => {
    const fresh = createMicroSim(startReleased, microRef.current.seed + 1);
    microRef.current = fresh;
    lastReadoutRef.current = 0;
    setMicroReadout({ tBefore: fresh.tBefore, tAfter: fresh.tAfter, pRatio: fresh.pRunTrace[0][1] });
    setReleased(startReleased);
  };

  useEffect(
    () =>
      subscribeSteps(props.id, (st) => {
        if (typeof st.view === 'string' && (VIEW_LIST as string[]).includes(st.view)) setView(st.view as ThreeView);
        if (typeof st.mode === 'string' && (MODE_LIST as string[]).includes(st.mode)) setMode(st.mode as ThreeMode);
        const nextDof = isDof(st.dof) ? st.dof : dofRef.current;
        if (isDof(st.dof)) setDof(st.dof);
        if (typeof st.pExtFrac === 'number' && Number.isFinite(st.pExtFrac)) {
          setPExtFrac(clamp(st.pExtFrac, 0, eqExpandFrac(nextDof)));
        } else if (isDof(st.dof)) {
          setPExtFrac(eqExpandFrac(st.dof));
        }
        if (typeof st.steps === 'number' && Number.isFinite(st.steps)) setSteps(snapSteps(st.steps));
        if (typeof st.released === 'boolean') triggerRelease(st.released);
      }),
    [props.id],
  );

  // ---- Physics calculations
  const start = useMemo(() => EquilibriumState.fromTemperature(N_A, T1, V1, dof), [dof]);
  const p1v1 = start.pressure * start.volume;
  const pEqExpandFrac = eqExpandFrac(dof);
  const effPExtFrac = clamp(pExtFrac, 0, pEqExpandFrac);

  // View 1: compare (expand & compress)
  const compareExpand = useMemo(() => {
    const ad = adiabatic(start, 2 * V1, 257);
    const load = againstConstantExternalPressure(start, effPExtFrac * start.pressure, 2 * V1);
    const free = freeExpansion(start, 2 * V1);
    return { ad, load, free };
  }, [start, effPExtFrac]);

  const compareCompress = useMemo(() => {
    const ad = adiabatic(start, 0.5 * V1, 257);
    const pSlam = externalPressureForEquilibriumAt(start, 0.5);
    const slam = adiabaticAgainstConstantPressure(start, pSlam);
    const workRatio = slam.workOnGas / ad.workOnGas;
    const dTExtra = slam.end.temperature - ad.end.temperature;
    return { ad, slam, pSlam, workRatio, dTExtra };
  }, [start]);

  // View 2: staircase convergence
  const stairAll = useMemo(() => {
    const ad = adiabatic(start, 2 * V1, 257);
    const tAd = ad.end.temperature;
    const runs = STAIRCASE_STEPS.map((n) => {
      const res = adiabaticStaircase(start, 2 * V1, n);
      const err = Math.abs(res.end.temperature - tAd) / tAd;
      return { n, res, err };
    });
    // OLS fit of log(err) vs log(n) on FIT_STEPS
    const xs: number[] = [];
    const ys: number[] = [];
    for (const r of runs) {
      if ((FIT_STEPS as readonly number[]).includes(r.n) && r.err > 0) {
        xs.push(Math.log(r.n));
        ys.push(Math.log(r.err));
      }
    }
    const mx = xs.reduce((a, b) => a + b, 0) / xs.length;
    const my = ys.reduce((a, b) => a + b, 0) / ys.length;
    let num = 0;
    let den = 0;
    for (let i = 0; i < xs.length; i++) {
      num += (xs[i] - mx) * (ys[i] - my);
      den += (xs[i] - mx) ** 2;
    }
    const order = den > 0 ? -num / den : 1;
    return { ad, tAd, runs, order };
  }, [start]);

  const curStair = useMemo(
    () => stairAll.runs.find((r) => r.n === steps) ?? stairAll.runs[4],
    [stairAll, steps],
  );

  // Tasks & screen-reader live announcements
  useEffect(() => {
    const s = seen.current;
    if (view === 'compare' && mode === 'expand') {
      if (Math.abs(effPExtFrac - base.pExtFrac) >= 0.04 || dof !== base.dof) s.pExtMoved = true;
    }
    if (view === 'compare' && mode === 'compress') {
      s.compressVisited = true;
      if (dof !== base.dof) s.compressDofChanged = true;
    }
    if (view === 'staircase') s.stairSteps.add(steps);
    if (view === 'micro' && released) s.microReleased = true;

    const t = props.tasks;
    if (t?.includes('three-routes') && s.pExtMoved) markTask(`${props.id}:three-routes`);
    if (
      t?.includes('compress-compare') &&
      s.compressVisited &&
      (base.mode !== 'compress' || base.view !== 'compare' || s.compressDofChanged)
    ) {
      markTask(`${props.id}:compress-compare`);
    }
    if (t?.includes('staircase-limit') && (s.stairSteps.size >= 2 || (view === 'staircase' && steps >= 64))) {
      markTask(`${props.id}:staircase-limit`);
    }
    if (t?.includes('micro-free') && s.microReleased) markTask(`${props.id}:micro-free`);

    if (view === 'compare' && mode === 'expand') {
      setLive(
        L.describeExpand(
          compareExpand.ad.end.temperature,
          compareExpand.ad.workOnGas / p1v1,
          compareExpand.load.end.temperature,
          compareExpand.load.workOnGas / p1v1,
          compareExpand.free.end.temperature,
        ),
      );
    } else if (view === 'compare') {
      setLive(
        L.describeCompress(
          compareCompress.ad.end.temperature,
          compareCompress.ad.workOnGas / p1v1,
          compareCompress.slam.end.temperature,
          compareCompress.slam.workOnGas / p1v1,
          compareCompress.workRatio,
          compareCompress.dTExtra,
        ),
      );
    } else if (view === 'staircase') {
      setLive(L.describeStaircase(steps, curStair.res.end.temperature, stairAll.tAd, curStair.err * 100, stairAll.order));
    } else {
      setLive(L.describeMicro(released, microReadout.tBefore, microReadout.tAfter, microReadout.pRatio));
    }
  }, [view, mode, dof, effPExtFrac, steps, released, microReadout.pRatio]);

  const draw = ({ ctx, view: vw, palette: p, t }: FrameInfo) => {
    const lRegion = narrow ? { x: 0, y: 0, w: vw.w, h: vw.h * 0.52 } : { x: 0, y: 0, w: vw.w * 0.5, h: vw.h };
    const rRegion = narrow ? { x: 0, y: vw.h * 0.52, w: vw.w, h: vw.h * 0.48 } : { x: vw.w * 0.5, y: 0, w: vw.w * 0.5, h: vw.h };

    // ==================== VIEW 1: COMPARE ====================
    if (view === 'compare') {
      const lBox = insetBox(lRegion, narrow ? { l: 56, r: 16, t: 22, b: 42 } : { l: 58, r: 16, t: 24, b: 46 });
      const rBox = insetBox(rRegion, narrow ? { l: 56, r: 16, t: 22, b: 42 } : { l: 58, r: 16, t: 24, b: 46 });

      const drawDot = (
        plot: ReturnType<typeof makePlot>,
        xv: number,
        yv: number,
        color: string,
        label: string,
        ox: number,
        oy: number,
        radius = 5,
      ) => {
        const sx = plot.px(xv);
        const sy = plot.py(yv);
        ctx.save();
        ctx.fillStyle = color;
        ctx.strokeStyle = p.paper;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(sx, sy, radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        if (label) {
          ctx.font = `600 11.5px ${p.fontUi}`;
          ctx.direction = 'ltr';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.lineWidth = 3.5;
          ctx.strokeStyle = withAlpha(p.paper, 0.92);
          ctx.strokeText(label, sx + ox, sy + oy);
          ctx.fillStyle = color;
          ctx.fillText(label, sx + ox, sy + oy);
        }
        ctx.restore();
      };

      const v1L = V1 * 1e3;
      const p1K = start.pressure * 1e-3;

      if (mode === 'expand') {
        const { ad, load, free } = compareExpand;
        const v2L = 20;
        const pExtK = effPExtFrac * p1K;
        const adPath = ad.quasistaticPath;

        // Left: P–V plane
        const pvPlot = makePlot(
          lBox,
          { min: 8, max: 22, ticks: [8, 10, 14, 18, 20, 22], label: L.xAxisV, format: (v) => String(v) },
          { min: 0, max: 280, ticks: [0, 50, 100, 150, 200, 250], label: L.yAxisP, format: (v) => String(v) },
        );
        drawAxes(ctx, pvPlot, p, { dir });

        ctx.save();
        ctx.beginPath();
        ctx.rect(lBox.x, lBox.y, lBox.w, lBox.h);
        ctx.clip();

        // Shaded area under slow adiabat
        ctx.fillStyle = withAlpha(p.cold, 0.2);
        ctx.beginPath();
        ctx.moveTo(pvPlot.px(adPath.volumes[0] * 1e3), pvPlot.py(0));
        for (let i = 0; i < adPath.volumes.length; i++) {
          ctx.lineTo(pvPlot.px(adPath.volumes[i] * 1e3), pvPlot.py(adPath.pressures[i] * 1e-3));
        }
        ctx.lineTo(pvPlot.px(v2L), pvPlot.py(0));
        ctx.closePath();
        ctx.fill();

        // Constant external load work rectangle (no gas curve!)
        if (pExtK > 0.5) {
          const rx1 = pvPlot.px(v1L);
          const rx2 = pvPlot.px(v2L);
          const ryTop = pvPlot.py(pExtK);
          const ryBot = pvPlot.py(0);
          ctx.fillStyle = withAlpha(p.heat, 0.22);
          ctx.fillRect(rx1, ryTop, rx2 - rx1, ryBot - ryTop);
          ctx.strokeStyle = p.heat;
          ctx.lineWidth = 2;
          ctx.setLineDash([6, 4]);
          ctx.beginPath();
          ctx.moveTo(rx1, ryTop);
          ctx.lineTo(rx2, ryTop);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.font = `600 10.5px ${p.fontUi}`;
          ctx.direction = 'ltr';
          ctx.fillStyle = p.heat;
          ctx.textAlign = 'left';
          ctx.textBaseline = 'bottom';
          ctx.fillText(`P_ext = ${pExtK.toFixed(0)} kPa`, rx1 + 5, ryTop - 3);
        }

        // Smooth slow adiabat curve
        ctx.strokeStyle = p.cold;
        ctx.lineWidth = 3;
        ctx.beginPath();
        for (let i = 0; i < adPath.volumes.length; i++) {
          const sx = pvPlot.px(adPath.volumes[i] * 1e3);
          const sy = pvPlot.py(adPath.pressures[i] * 1e-3);
          if (i === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        }
        ctx.stroke();
        ctx.restore();

        // Isolated dots (and start dot 1)
        drawDot(pvPlot, v1L, p1K, p.ink, '1', -11, -9, 4.6);
        drawDot(pvPlot, v2L, ad.end.pressure * 1e-3, p.cold, 'ad', 13, 10, 5.2);
        drawDot(pvPlot, v2L, load.end.pressure * 1e-3, p.heat, 'load', -20, -4, 5.2);
        drawDot(pvPlot, v2L, free.end.pressure * 1e-3, p.hot, 'free', 15, -10, 5.2);

        // Right: T–V plane (smooth curve ONLY for slow adiabat; isolated dots for fixed-load & free!)
        const tvPlot = makePlot(
          rBox,
          { min: 8, max: 22, ticks: [8, 10, 14, 18, 20, 22], label: L.xAxisV, format: (v) => String(v) },
          { min: 150, max: 330, ticks: [150, 200, 250, 300], label: L.yAxisT, format: (v) => String(v) },
        );
        drawAxes(ctx, tvPlot, p, { dir });

        // Reference dashed horizontal line at T_1 = 300 K (guide only, not a path)
        ctx.save();
        ctx.strokeStyle = withAlpha(p.ink3, 0.65);
        ctx.lineWidth = 1.2;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(rBox.x, tvPlot.py(T1));
        ctx.lineTo(rBox.x + rBox.w, tvPlot.py(T1));
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();

        // Smooth T(V) curve ONLY for the quasistatic adiabat
        const g = start.gamma;
        drawCurve(
          ctx,
          tvPlot,
          (vL) => (vL >= v1L && vL <= v2L ? adiabaticFinalTemperature(T1, V1, vL * 1e-3, g) : NaN),
          { color: p.cold, width: 3, samples: 160 },
        );

        // Start dot and isolated final dots (NO connecting curves for load or free!)
        drawDot(tvPlot, v1L, T1, p.ink, '1', -11, -10, 4.6);
        drawDot(tvPlot, v2L, ad.end.temperature, p.cold, 'ad', 13, 8, 5.2);
        drawDot(tvPlot, v2L, load.end.temperature, p.heat, 'load', -22, 0, 5.2);
        drawDot(tvPlot, v2L, free.end.temperature, p.hot, 'free', 15, -10, 5.2);

        // Subtle annotation reminding that irreversible endpoints have no curve
        ctx.save();
        ctx.font = `10.5px ${p.fontUi}`;
        ctx.direction = dir;
        ctx.fillStyle = p.ink2;
        ctx.textAlign = dir === 'rtl' ? 'left' : 'right';
        ctx.textBaseline = 'bottom';
        ctx.fillText(L.noPath, dir === 'rtl' ? rBox.x + 2 : rBox.x + rBox.w - 2, rBox.y - 5);
        ctx.restore();

        // Compact legend above left panel
        ctx.save();
        ctx.font = `600 11px ${p.fontUi}`;
        ctx.direction = dir;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'bottom';
        const items = [
          { label: L.slowAd, color: p.cold },
          { label: L.fixedLoad, color: p.heat },
          { label: L.freeExp, color: p.hot },
        ];
        let lx = lBox.x;
        const ly = lBox.y - 5;
        for (const it of items) {
          ctx.fillStyle = it.color;
          ctx.beginPath();
          ctx.arc(lx + 4, ly - 5, 3.8, 0, Math.PI * 2);
          ctx.fill();
          ctx.direction = dir;
          ctx.fillText(it.label, lx + 11, ly);
          lx += 11 + ctx.measureText(it.label).width + 10;
        }
        ctx.restore();
        return;
      }

      // ---- Compare: Compress mode (V_1 -> V_1/2)
      const { ad, slam, pSlam, dTExtra } = compareCompress;
      const v2L = 5;
      const pSlamK = pSlam * 1e-3;
      const pTop = Math.max(900, Math.ceil((pSlamK * 1.12) / 200) * 200);
      const tTop = Math.max(550, Math.ceil((slam.end.temperature * 1.1) / 100) * 100);
      const adPath = ad.quasistaticPath;

      // Left: P–V plane
      const pvPlot = makePlot(
        lBox,
        { min: 3.5, max: 11.5, ticks: [4, 5, 6, 8, 10], label: L.xAxisV, format: (v) => String(v) },
        { min: 0, max: pTop, ticks: niceTicks(0, pTop, 5), label: L.yAxisP, format: (v) => String(v) },
      );
      drawAxes(ctx, pvPlot, p, { dir });

      ctx.save();
      ctx.beginPath();
      ctx.rect(lBox.x, lBox.y, lBox.w, lBox.h);
      ctx.clip();

      // Hatched rectangle under P_ext = pSlam from 5 L to 10 L
      const rx1 = pvPlot.px(v2L);
      const rx2 = pvPlot.px(v1L);
      const ryTop = pvPlot.py(pSlamK);
      const ryBot = pvPlot.py(0);
      ctx.fillStyle = withAlpha(p.hot, 0.14);
      ctx.fillRect(rx1, ryTop, rx2 - rx1, ryBot - ryTop);

      ctx.save();
      ctx.beginPath();
      ctx.rect(rx1, ryTop, rx2 - rx1, ryBot - ryTop);
      ctx.clip();
      ctx.strokeStyle = withAlpha(p.hot, 0.25);
      ctx.lineWidth = 1;
      for (let hx = rx1 - (ryBot - ryTop); hx < rx2 + (ryBot - ryTop); hx += 10) {
        ctx.beginPath();
        ctx.moveTo(hx, ryBot);
        ctx.lineTo(hx + (ryBot - ryTop), ryTop);
        ctx.stroke();
      }
      ctx.restore();

      // Shaded area under slow adiabat
      ctx.fillStyle = withAlpha(p.cold, 0.24);
      ctx.beginPath();
      ctx.moveTo(pvPlot.px(adPath.volumes[0] * 1e3), pvPlot.py(0));
      for (let i = 0; i < adPath.volumes.length; i++) {
        ctx.lineTo(pvPlot.px(adPath.volumes[i] * 1e3), pvPlot.py(adPath.pressures[i] * 1e-3));
      }
      ctx.lineTo(pvPlot.px(v2L), pvPlot.py(0));
      ctx.closePath();
      ctx.fill();

      // Smooth slow adiabat curve
      ctx.strokeStyle = p.cold;
      ctx.lineWidth = 3;
      ctx.beginPath();
      for (let i = 0; i < adPath.volumes.length; i++) {
        const sx = pvPlot.px(adPath.volumes[i] * 1e3);
        const sy = pvPlot.py(adPath.pressures[i] * 1e-3);
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.stroke();

      // Dashed external load line with leftward compression arrow
      ctx.strokeStyle = p.hot;
      ctx.lineWidth = 2.2;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.moveTo(rx2, ryTop);
      ctx.lineTo(rx1, ryTop);
      ctx.stroke();
      ctx.setLineDash([]);
      arrow(ctx, (rx1 + rx2) / 2 + 12, ryTop, (rx1 + rx2) / 2 - 14, ryTop, { color: p.hot, width: 2.2, head: 8 });

      ctx.font = `600 10.5px ${p.fontUi}`;
      ctx.direction = 'ltr';
      ctx.fillStyle = p.hot;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      ctx.fillText(`P_ext = ${(pSlam / start.pressure).toFixed(2)} P_1`, rx1 + 4, ryTop - 5);
      ctx.restore();

      drawDot(pvPlot, v1L, p1K, p.ink, '1', 12, -10, 4.6);
      drawDot(pvPlot, v2L, ad.end.pressure * 1e-3, p.cold, 'ad', -15, 2, 5.2);
      drawDot(pvPlot, v2L, pSlamK, p.hot, 'slam', -18, 12, 5.2);

      // Right: T–V plane (smooth curve ONLY for slow adiabat; isolated dot for slam!)
      const tvPlot = makePlot(
        rBox,
        { min: 3.5, max: 11.5, ticks: [4, 5, 6, 8, 10], label: L.xAxisV, format: (v) => String(v) },
        { min: 250, max: tTop, ticks: niceTicks(250, tTop, 5), label: L.yAxisT, format: (v) => String(v) },
      );
      drawAxes(ctx, tvPlot, p, { dir });

      const g = start.gamma;
      drawCurve(
        ctx,
        tvPlot,
        (vL) => (vL >= v2L && vL <= v1L ? adiabaticFinalTemperature(T1, V1, vL * 1e-3, g) : NaN),
        { color: p.cold, width: 3, samples: 160 },
      );

      // Vertical gap callout showing ΔT_extra at V = 5 L
      const x5 = tvPlot.px(v2L);
      const yAd = tvPlot.py(ad.end.temperature);
      const ySlam = tvPlot.py(slam.end.temperature);
      ctx.save();
      ctx.strokeStyle = withAlpha(p.hot, 0.75);
      ctx.lineWidth = 1.6;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(x5, yAd);
      ctx.lineTo(x5, ySlam);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.font = `600 11px ${p.fontUi}`;
      ctx.direction = 'ltr';
      ctx.fillStyle = p.hot;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(`+${dTExtra.toFixed(1)} K`, x5 + 8, (yAd + ySlam) / 2);
      ctx.restore();

      drawDot(tvPlot, v1L, T1, p.ink, '1', 12, -10, 4.6);
      drawDot(tvPlot, v2L, ad.end.temperature, p.cold, 'ad', -15, 2, 5.2);
      drawDot(tvPlot, v2L, slam.end.temperature, p.hot, 'slam', 22, -2, 5.2);

      // Compact legend above left panel
      ctx.save();
      ctx.font = `600 11px ${p.fontUi}`;
      ctx.direction = dir;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      const items = [
        { label: L.slowAd, color: p.cold },
        { label: L.suddenSlam, color: p.hot },
      ];
      let lx = lBox.x;
      const ly = lBox.y - 5;
      for (const it of items) {
        ctx.fillStyle = it.color;
        ctx.beginPath();
        ctx.arc(lx + 4, ly - 5, 3.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillText(it.label, lx + 11, ly);
        lx += 11 + ctx.measureText(it.label).width + 12;
      }
      ctx.restore();
      return;
    }

    // ==================== VIEW 2: STAIRCASE LIMIT ====================
    if (view === 'staircase') {
      const lBox = insetBox(lRegion, narrow ? { l: 54, r: 16, t: 18, b: 42 } : { l: 58, r: 16, t: 20, b: 46 });
      const rBox = insetBox(rRegion, narrow ? { l: 58, r: 16, t: 20, b: 42 } : { l: 62, r: 16, t: 22, b: 46 });

      const pvPlot = makePlot(
        lBox,
        { min: 9, max: 21, ticks: [10, 12, 14, 16, 18, 20], label: L.xAxisV, format: (v) => String(v) },
        { min: 0, max: 275, ticks: [0, 50, 100, 150, 200, 250], label: L.yAxisP, format: (v) => String(v) },
      );
      drawAxes(ctx, pvPlot, p, { dir });

      const adPath = stairAll.ad.quasistaticPath;
      const stairSteps = curStair.res.steps;

      ctx.save();
      ctx.beginPath();
      ctx.rect(lBox.x, lBox.y, lBox.w, lBox.h);
      ctx.clip();

      // Light fill under exact smooth adiabat (lost work is the net area difference: gaps below the adiabat minus the overshoot corners above it)
      ctx.fillStyle = withAlpha(p.cold, 0.14);
      ctx.beginPath();
      ctx.moveTo(pvPlot.px(adPath.volumes[0] * 1e3), pvPlot.py(0));
      for (let i = 0; i < adPath.volumes.length; i++) {
        ctx.lineTo(pvPlot.px(adPath.volumes[i] * 1e3), pvPlot.py(adPath.pressures[i] * 1e-3));
      }
      ctx.lineTo(pvPlot.px(20), pvPlot.py(0));
      ctx.closePath();
      ctx.fill();

      // Draw each constant-P_ext step rectangle
      const yZero = pvPlot.py(0);
      ctx.fillStyle = withAlpha(p.heat, 0.25);
      for (const st of stairSteps) {
        const x1 = pvPlot.px(st.start.volume * 1e3);
        const x2 = pvPlot.px(st.end.volume * 1e3);
        const yP = pvPlot.py(st.end.pressure * 1e-3);
        ctx.fillRect(x1, yP, x2 - x1, yZero - yP);
      }

      // Staircase top/riser outline
      ctx.strokeStyle = p.heat;
      ctx.lineWidth = steps <= 16 ? 2.1 : 1.4;
      ctx.beginPath();
      for (let i = 0; i < stairSteps.length; i++) {
        const st = stairSteps[i];
        const x1 = pvPlot.px(st.start.volume * 1e3);
        const x2 = pvPlot.px(st.end.volume * 1e3);
        const yP = pvPlot.py(st.end.pressure * 1e-3);
        if (i === 0) {
          ctx.moveTo(x1, pvPlot.py(st.start.pressure * 1e-3));
          ctx.lineTo(x1, yP);
        } else {
          ctx.lineTo(x1, yP);
        }
        ctx.lineTo(x2, yP);
      }
      ctx.stroke();

      // Smooth quasistatic adiabat curve on top
      ctx.strokeStyle = p.cold;
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      for (let i = 0; i < adPath.volumes.length; i++) {
        const sx = pvPlot.px(adPath.volumes[i] * 1e3);
        const sy = pvPlot.py(adPath.pressures[i] * 1e-3);
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.stroke();

      // Intermediate equilibrium dots for small n
      if (steps <= 16) {
        ctx.fillStyle = p.heat;
        ctx.strokeStyle = p.paper;
        ctx.lineWidth = 1.3;
        const rad = steps <= 4 ? 4.2 : 3.1;
        for (const st of stairSteps) {
          ctx.beginPath();
          ctx.arc(pvPlot.px(st.end.volume * 1e3), pvPlot.py(st.end.pressure * 1e-3), rad, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      }
      ctx.restore();

      // Start dot
      ctx.save();
      ctx.fillStyle = p.ink;
      ctx.strokeStyle = p.paper;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(pvPlot.px(10), pvPlot.py(start.pressure * 1e-3), 4.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      // ---- Right panel: log–log convergence plot of |T_n - T_ad| / T_ad vs n
      const logPlot = makePlot(
        rBox,
        { min: 0.7, max: 380, scale: 'log', ticks: [1, 2, 4, 8, 16, 64, 256], label: L.xAxisN, format: (v) => String(v) },
        { min: 3e-4, max: 5e-1, scale: 'log', ticks: [1e-3, 1e-2, 1e-1], label: L.yAxisErr },
      );
      drawAxes(ctx, logPlot, p, { dir });

      // 1/n reference line anchored at n = 16
      const ref16 = stairAll.runs.find((r) => r.n === 16) ?? stairAll.runs[4];
      drawCurve(ctx, logPlot, (n) => ref16.err * (16 / n), {
        color: withAlpha(p.ink2, 0.75),
        width: 1.5,
        dash: [6, 4],
        samples: 80,
      });

      ctx.save();
      ctx.font = `600 11px ${p.fontUi}`;
      ctx.direction = dir;
      ctx.fillStyle = p.ink2;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'bottom';
      ctx.fillText(L.slopeRef, rBox.x + rBox.w - 4, rBox.y + 16);
      ctx.restore();

      // Connect convergence dots
      ctx.save();
      ctx.strokeStyle = p.cold;
      ctx.lineWidth = 2;
      ctx.beginPath();
      stairAll.runs.forEach((r, idx) => {
        const sx = logPlot.px(r.n);
        const sy = logPlot.py(r.err);
        if (idx === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      });
      ctx.stroke();

      for (const r of stairAll.runs) {
        const isFit = (FIT_STEPS as readonly number[]).includes(r.n);
        ctx.fillStyle = isFit ? p.cold : p.paper;
        ctx.strokeStyle = p.cold;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(logPlot.px(r.n), logPlot.py(r.err), 4.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();

      // Highlight selected n
      drawMarker(ctx, logPlot, curStair.n, curStair.err, p.hot, { guides: true, radius: 6.4 });
      ctx.save();
      ctx.strokeStyle = p.paper;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(logPlot.px(curStair.n), logPlot.py(curStair.err), 6.4, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
      return;
    }

    // ==================== VIEW 3: MICROSCOPIC FREE EXPANSION ====================
    const s = microRef.current;
    const g = s.gas;

    if (s.lastFrame !== null && t > s.lastFrame) {
      let remaining = Math.min(0.05, t - s.lastFrame) * RATE;
      const dtMax = maxStableDt(g);
      while (remaining > 0) {
        const dt = Math.min(dtMax, remaining);
        const imp = stepGas(g, dt, (i, wall) => {
          if (s.hits.length < 400) s.hits.push({ x: g.x[i], y: g.y[i], wall, age: 0 });
        });
        s.segImpulse += imp;
        s.segDt += dt;
        s.winImpulse += imp;
        s.t += dt;
        remaining -= dt;

        if (s.t - s.winStart >= WIN_CROSS * CROSS_REF) {
          const wl = wallLength(g);
          const winDt = s.t - s.winStart;
          const pWin = s.winImpulse / (winDt * wl) / P0_MICRO;
          const pRun = s.segDt > 0 ? s.segImpulse / (s.segDt * wl) / P0_MICRO : longTimePressure(g) / P0_MICRO;
          const tNow = kineticTemperature(g);
          const tNs = s.t * 1e9;
          if (s.tTrace.length < 1500) {
            s.tTrace.push([tNs, tNow / T1]);
            s.pWinTrace.push([(s.winStart + 0.5 * winDt) * 1e9, pWin]);
            s.pRunTrace.push([tNs, pRun]);
          }
          s.winImpulse = 0;
          s.winStart = s.t;
        }
      }
    }
    s.lastFrame = t;
    for (const h of s.hits) h.age += 1;
    s.hits = s.hits.filter((h) => h.age < 12);

    // Update readout a few times per second
    if (s.pRunTrace.length && t - lastReadoutRef.current > 0.22) {
      lastReadoutRef.current = t;
      const pRatio = s.pRunTrace[s.pRunTrace.length - 1][1];
      const tNow = kineticTemperature(g);
      setMicroReadout({ tBefore: s.tBefore, tAfter: tNow, pRatio });
    }

    // ---- Left panel: 2D box (2 L_x by L_y) with removable partition
    const pad = 16;
    const availW = lRegion.w - 2 * pad;
    const availH = lRegion.h - 2 * pad - 22;
    const boxW = Math.min(availW, availH * 2);
    const boxH = boxW / 2;
    const bx = lRegion.x + (lRegion.w - boxW) / 2;
    const by = lRegion.y + (lRegion.h - boxH) / 2;
    const k = boxW / (2 * MICRO_LX);

    ctx.save();
    // Left half fill (gas chamber)
    ctx.fillStyle = withAlpha(p.paper2, 0.92);
    ctx.fillRect(bx, by, boxW / 2, boxH);
    // Right half fill (vacuum before release, gas chamber after)
    ctx.fillStyle = s.released ? withAlpha(p.paper2, 0.92) : withAlpha(p.ink3, 0.14);
    ctx.fillRect(bx + boxW / 2, by, boxW / 2, boxH);

    // Vacuum label before release
    if (!s.released) {
      ctx.font = `600 12px ${p.fontUi}`;
      ctx.direction = dir;
      ctx.fillStyle = p.ink2;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(L.vacuum, bx + (3 * boxW) / 4, by + boxH / 2);
    }

    // Outer adiabatic walls
    ctx.strokeStyle = p.ink;
    ctx.lineWidth = 2.4;
    ctx.strokeRect(bx, by, boxW, boxH);

    // Removable central partition at x = L_x
    const partX = bx + boxW / 2;
    if (!s.released) {
      ctx.strokeStyle = p.hot;
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(partX, by);
      ctx.lineTo(partX, by + boxH);
      ctx.stroke();
    } else {
      ctx.strokeStyle = withAlpha(p.ink3, 0.45);
      ctx.lineWidth = 1.2;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(partX, by);
      ctx.lineTo(partX, by + boxH);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Partition / chamber caption below box
    ctx.font = `11px ${p.fontUi}`;
    ctx.direction = dir;
    ctx.fillStyle = s.released ? p.cold : p.hot;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(s.released ? L.releasedNote : L.partition, partX, by + boxH + 7);

    // Wall bounce flashes
    const activeW = g.lx * k;
    for (const h of s.hits) {
      const a = 1 - h.age / 12;
      const hx = bx + (h.wall === 0 ? 0 : h.wall === 1 ? activeW : h.x * k);
      const hy = by + boxH - (h.wall === 2 ? 0 : h.wall === 3 ? boxH : h.y * k);
      ctx.strokeStyle = withAlpha(p.hot, 0.8 * a);
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      if (h.wall < 2) {
        ctx.moveTo(hx, hy - 5);
        ctx.lineTo(hx, hy + 5);
      } else {
        ctx.moveTo(hx - 5, hy);
        ctx.lineTo(hx + 5, hy);
      }
      ctx.stroke();
    }

    // Particles
    ctx.fillStyle = p.ink;
    for (let i = 0; i < g.x.length; i++) {
      const px = bx + g.x[i] * k;
      const py = by + boxH - g.y[i] * k;
      ctx.beginPath();
      ctx.arc(px, py, 2.3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // ---- Right panel: Live trace of T_kin(t)/T_0 and P(t)/P_0
    const rBox = insetBox(rRegion, narrow ? { l: 54, r: 16, t: 24, b: 42 } : { l: 56, r: 16, t: 26, b: 46 });
    const spanNs = Math.max(18 * CROSS_REF * 1e9, s.t * 1e9 * 1.12);
    const tracePlot = makePlot(
      rBox,
      { min: 0, max: spanNs, label: L.xAxisTime },
      { min: 0, max: 1.4, ticks: [0, 0.5, 1.0, 1.4], label: L.yAxisNorm, format: (v) => v.toFixed(1) },
    );
    drawAxes(ctx, tracePlot, p, { dir });

    // Reference dashed lines at 1.0 and 0.5
    drawCurve(ctx, tracePlot, () => 1.0, { color: withAlpha(p.hot, 0.45), width: 1.3, dash: [5, 4], samples: 2 });
    drawCurve(ctx, tracePlot, () => 0.5, { color: withAlpha(p.cold, 0.55), width: 1.3, dash: [5, 4], samples: 2 });

    // Release time marker
    if (s.tRelease !== null && s.tRelease > 0) {
      const rx = tracePlot.px(s.tRelease * 1e9);
      ctx.save();
      ctx.strokeStyle = withAlpha(p.ink2, 0.7);
      ctx.lineWidth = 1.2;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(rx, rBox.y);
      ctx.lineTo(rx, rBox.y + rBox.h);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    const drawSeries = (pts: [number, number][], color: string, width: number) => {
      if (pts.length < 2) return;
      ctx.save();
      ctx.beginPath();
      ctx.rect(rBox.x, rBox.y, rBox.w, rBox.h);
      ctx.clip();
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      pts.forEach(([x, y], i) => (i ? ctx.lineTo(tracePlot.px(x), tracePlot.py(y)) : ctx.moveTo(tracePlot.px(x), tracePlot.py(y))));
      ctx.stroke();
      ctx.restore();
    };

    drawSeries(s.pWinTrace, withAlpha(p.cold, 0.32), 1.1);
    drawSeries(s.pRunTrace, p.cold, 2.3);
    drawSeries(s.tTrace, p.hot, 2.5);

    // Compact legend above right plot
    ctx.save();
    ctx.font = `600 11px ${p.fontUi}`;
    ctx.direction = 'ltr';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    const ly = rBox.y - 6;
    let lx = rBox.x + 2;
    for (const item of [
      { label: 'T_kin / T_0', color: p.hot },
      { label: 'P / P_0', color: p.cold },
    ]) {
      ctx.strokeStyle = item.color;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(lx, ly - 5);
      ctx.lineTo(lx + 16, ly - 5);
      ctx.stroke();
      ctx.fillStyle = item.color;
      ctx.fillText(item.label, lx + 20, ly);
      lx += 20 + ctx.measureText(item.label).width + 14;
    }
    ctx.restore();
  };

  const { canvasRef, invalidate } = useFigureCanvas(draw, {
    worldWidth: 1,
    worldHeight: 1,
    animate: view === 'micro',
  });
  useEffect(invalidate, [view, mode, dof, effPExtFrac, steps, released, narrow, props.lang]);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Enter') {
      setView(VIEW_LIST[(VIEW_LIST.indexOf(view) + 1) % VIEW_LIST.length]);
    } else if (view === 'compare') {
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        setMode((m) => (m === 'expand' ? 'compress' : 'expand'));
      } else if (mode === 'expand' && e.key === 'ArrowRight') {
        setPExtFrac((v) => clamp(Number((v + 0.025).toFixed(3)), 0, pEqExpandFrac));
      } else if (mode === 'expand' && e.key === 'ArrowLeft') {
        setPExtFrac((v) => clamp(Number((v - 0.025).toFixed(3)), 0, pEqExpandFrac));
      } else {
        return;
      }
    } else if (view === 'staircase') {
      const idx = STAIRCASE_STEPS.indexOf(steps as (typeof STAIRCASE_STEPS)[number]);
      if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
        setSteps(STAIRCASE_STEPS[Math.min(STAIRCASE_STEPS.length - 1, idx + 1)]);
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
        setSteps(STAIRCASE_STEPS[Math.max(0, idx - 1)]);
      } else {
        return;
      }
    } else if (view === 'micro') {
      if (e.key === ' ') {
        triggerRelease(!released);
      } else {
        return;
      }
    } else {
      return;
    }
    e.preventDefault();
  };

  const liveSummary =
    view === 'compare' && mode === 'expand'
      ? L.describeExpand(
          compareExpand.ad.end.temperature,
          compareExpand.ad.workOnGas / p1v1,
          compareExpand.load.end.temperature,
          compareExpand.load.workOnGas / p1v1,
          compareExpand.free.end.temperature,
        )
      : view === 'compare'
        ? L.describeCompress(
            compareCompress.ad.end.temperature,
            compareCompress.ad.workOnGas / p1v1,
            compareCompress.slam.end.temperature,
            compareCompress.slam.workOnGas / p1v1,
            compareCompress.workRatio,
            compareCompress.dTExtra,
          )
        : view === 'staircase'
          ? L.describeStaircase(steps, curStair.res.end.temperature, stairAll.tAd, curStair.err * 100, stairAll.order)
          : L.describeMicro(released, microReadout.tBefore, microReadout.tAfter, microReadout.pRatio);

  return (
    <SimShell
      fig={props.id}
      lang={props.lang}
      label={`${L.label} ${liveSummary} ${L.keys}`}
      canvasRef={canvasRef}
      aspect={narrow ? 0.72 : 1.9}
      live={live}
      tasks={tasks}
      onReset={() => {
        setView(base.view);
        setMode(base.mode);
        setDof(base.dof);
        setPExtFrac(base.pExtFrac);
        setSteps(base.steps);
        resetMicro(base.released);
      }}
      onKeyDown={onKeyDown}
      readout={
        view === 'compare' && mode === 'expand' ? (
          <span class="gas-readout">
            <span>
              <bdi class="ltr">
                T_ad = <b class="q">{compareExpand.ad.end.temperature.toFixed(1)}</b> K
              </bdi>
            </span>
            <span>
              <bdi class="ltr">
                W_ad/(P_1V_1) = <b class="q">{signed(compareExpand.ad.workOnGas / p1v1, 3)}</b>
              </bdi>
            </span>
            <span>
              <bdi class="ltr">
                T_load = <b class="q">{compareExpand.load.end.temperature.toFixed(1)}</b> K
              </bdi>
            </span>
            <span>
              <bdi class="ltr">
                W_load/(P_1V_1) = <b class="q">{signed(compareExpand.load.workOnGas / p1v1, 3)}</b>
              </bdi>
            </span>
            <span>
              <bdi class="ltr">
                T_free = <b class="q">{compareExpand.free.end.temperature.toFixed(1)}</b> K
              </bdi>
            </span>
            <span>
              <bdi class="ltr">
                W_free/(P_1V_1) = <b class="q">{signed(compareExpand.free.workOnGas / p1v1, 3)}</b>
              </bdi>
            </span>
          </span>
        ) : view === 'compare' ? (
          <span class="gas-readout">
            <span>
              <bdi class="ltr">
                T_ad = <b class="q">{compareCompress.ad.end.temperature.toFixed(1)}</b> K
              </bdi>
            </span>
            <span>
              <bdi class="ltr">
                W_ad/(P_1V_1) = <b class="q">{signed(compareCompress.ad.workOnGas / p1v1, 3)}</b>
              </bdi>
            </span>
            <span>
              <bdi class="ltr">
                T_slam = <b class="q">{compareCompress.slam.end.temperature.toFixed(1)}</b> K
              </bdi>
            </span>
            <span>
              <bdi class="ltr">
                W_slam/(P_1V_1) = <b class="q">{signed(compareCompress.slam.workOnGas / p1v1, 3)}</b>
              </bdi>
            </span>
            <span>
              <bdi class="ltr">
                W_slam/W_ad = <b class="q">{compareCompress.workRatio.toFixed(2)}</b>
              </bdi>
            </span>
            <span>
              <bdi class="ltr">
                ΔT_extra = <b class="q">{compareCompress.dTExtra.toFixed(1)}</b> K
              </bdi>
            </span>
          </span>
        ) : view === 'staircase' ? (
          <span class="gas-readout">
            <span>
              <bdi class="ltr">
                n = <b class="q">{steps}</b>
              </bdi>
            </span>
            <span>
              <bdi class="ltr">
                T_n = <b class="q">{curStair.res.end.temperature.toFixed(1)}</b> K
              </bdi>
            </span>
            <span>
              <bdi class="ltr">
                T_ad = <b class="q">{stairAll.tAd.toFixed(1)}</b> K
              </bdi>
            </span>
            <span>
              {L.relErr}:{' '}
              <bdi class="ltr">
                <b class="q">{(curStair.err * 100).toFixed(2)}</b>%
              </bdi>
            </span>
            <span>
              <bdi class="ltr">
                W_n/(P_1V_1) = <b class="q">{signed(curStair.res.totalWorkOnGas / p1v1, 3)}</b>
              </bdi>
            </span>
            <span>
              {L.slope}:{' '}
              <bdi class="ltr">
                <b class="q">{stairAll.order.toFixed(2)}</b>
              </bdi>
            </span>
          </span>
        ) : (
          <span class="gas-readout">
            <span>
              <bdi class="ltr">
                T_before = <b class="q">{microReadout.tBefore.toFixed(1)}</b> K
              </bdi>
            </span>
            <span>
              <bdi class="ltr">
                T_after = <b class="q">{microReadout.tAfter.toFixed(1)}</b> K
              </bdi>
            </span>
            <span>
              <bdi class="ltr">
                T_after/T_before = <b class="q">{(microReadout.tAfter / microReadout.tBefore).toFixed(3)}</b>
              </bdi>
            </span>
            <span>
              <bdi class="ltr">
                P/P_0 = <b class="q">{microReadout.pRatio.toFixed(2)}</b>
              </bdi>
            </span>
          </span>
        )
      }
      controls={
        <>
          <div class="group" role="group" aria-label={L.viewGroup}>
            {VIEW_LIST.map((v) => (
              <Toggle key={v} label={L.view[v]} on={view === v} onChange={() => setView(v)} />
            ))}
          </div>
          {view === 'compare' && (
            <>
              <div class="group" role="group" aria-label={L.modeGroup}>
                {MODE_LIST.map((m) => (
                  <Toggle key={m} label={L.mode[m]} on={mode === m} onChange={() => setMode(m)} />
                ))}
                <span class="sep" aria-hidden="true" />
                {DOF_LIST.map((f) => (
                  <Toggle key={f} label={<bdi class="ltr">f = {f}</bdi>} on={dof === f} onChange={() => changeDof(f)} />
                ))}
              </div>
              {mode === 'expand' && (
                <Slider
                  label={L.pExtSlider}
                  min={0}
                  max={pEqExpandFrac}
                  step={0.005}
                  value={effPExtFrac}
                  format={(v) =>
                    v <= 0.001
                      ? `0 (${L.freeLimit})`
                      : `${v.toFixed(3)} P_1 (${(v * start.pressure * 1e-3).toFixed(0)} kPa)`
                  }
                  onChange={setPExtFrac}
                />
              )}
            </>
          )}
          {view === 'staircase' && (
            <div class="group" role="group" aria-label={L.stepsGroup}>
              {STAIRCASE_STEPS.map((n) => (
                <Toggle key={n} label={<bdi class="ltr">n = {n}</bdi>} on={steps === n} onChange={() => setSteps(n)} />
              ))}
              <span class="sep" aria-hidden="true" />
              {DOF_LIST.map((f) => (
                <Toggle key={f} label={<bdi class="ltr">f = {f}</bdi>} on={dof === f} onChange={() => changeDof(f)} />
              ))}
            </div>
          )}
          {view === 'micro' && (
            <div class="group" role="group" aria-label={L.microGroup}>
              <Toggle label={L.releasePartition} swatch="var(--hot)" on={released} onChange={triggerRelease} />
              <button type="button" class="toggle" onClick={() => resetMicro(false)}>
                {L.reconfine}
              </button>
            </div>
          )}
        </>
      }
    />
  );
}
