/**
 * Thermodynamic cycles, sudden irreversible compression, and trapezoid quadrature convergence
 * (lesson 5.1, figure fig-5-1b). Three views computed live from src/physics/paths.ts:
 *
 *  1. `cycle`: rectangular cycle between V1 = 10 L, V2 = vRatio·V1 and P2 = 100 kPa, P1 = pRatio·P2,
 *     traversed clockwise (heat engine, W_on < 0) or counter-clockwise (refrigerator, W_on > 0),
 *     paired with cumulative W_on, ΔU (green, returning to 0) and Q around the four legs.
 *  2. `sudden`: thermally insulated compression from (10 L, 200 kPa) under constant external pressure
 *     P_ext = pExtRatio·P1 to mechanical equilibrium V_f, contrasted with a quasistatic adiabat to V_f.
 *  3. `quadrature`: trapezoid-rule chords on the 240.5 K isotherm for n sample points alongside the
 *     log–log relative error against n − 1 intervals and the O(h²) slope −2 reference line.
 *
 * Steps may set { view, direction, vRatio, pRatio, trace, pExtRatio, nPoints }.
 * Tasks: cycle-sign, sudden-compare, quadrature-order.
 */

import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Lang } from '~/i18n';
import {
  adiabaticPath,
  isothermalPath,
  isothermalPressure,
  isothermalWorkOnGas,
  N_A,
  quadratureConvergence,
  R_GAS,
  rectangularCycle,
  suddenAdiabaticCompression,
} from '~/physics/paths';
import { markTask } from '~/progress/store';
import { subscribeSteps } from '~/ui/steps';
import { useFigureCanvas, type FrameInfo } from './core/canvas';
import { sci } from './core/format';
import { arrow, withAlpha } from './core/ink';
import { drawAxes, drawCurve, drawMarker, insetBox, makePlot, niceTicks } from './core/plot';
import SimShell, { Slider, Toggle, type TaskDef } from './core/SimShell';
import { useNarrow } from './core/useNarrow';

export type CycleView = 'cycle' | 'sudden' | 'quadrature';
export type CycleDirection = 'cw' | 'ccw';
export type PvCycleTaskId = 'cycle-sign' | 'sudden-compare' | 'quadrature-order';

export interface PvCycleProps {
  id: string;
  lang: Lang;
  view?: CycleView;
  direction?: CycleDirection;
  vRatio?: number;
  pRatio?: number;
  trace?: number;
  pExtRatio?: number;
  nPoints?: number;
  tasks?: PvCycleTaskId[];
}

const VIEW_LIST: CycleView[] = ['cycle', 'sudden', 'quadrature'];
const DIR_LIST: CycleDirection[] = ['cw', 'ccw'];
const N_POINTS_LIST = [5, 9, 17, 33, 65, 129, 257] as const;
const FIT_REFINEMENTS = [17, 33, 65, 129, 257];

const DOF = 3;
const GAMMA = 5 / 3;
const V1 = 0.01; // 10.0 L [m^3]
const V2_ISO = 0.02; // 20.0 L [m^3]
const P1_BASE = 2e5; // 200 kPa [Pa]
const P2_BASE = 1e5; // 100 kPa [Pa]
const T1 = (P1_BASE * V1) / R_GAS; // 240.545 K
const W_ISO_EXACT = isothermalWorkOnGas(N_A, T1, V1, V2_ISO); // -1386.294 J

const MINUS = '−';
const iso = (s: string) => `⁦${s}⁩`;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const signed = (v: number, digits = 1) => {
  const t = Math.abs(v).toFixed(digits);
  return Number(t) === 0 ? (0).toFixed(digits) : (v < 0 ? MINUS : '') + t;
};

function snapNPoints(n: number | undefined): number {
  if (typeof n !== 'number' || !Number.isFinite(n)) return 17;
  let best: number = N_POINTS_LIST[0];
  let bestDist = Math.abs(n - best);
  for (const cand of N_POINTS_LIST) {
    const d = Math.abs(n - cand);
    if (d < bestDist) {
      best = cand;
      bestDist = d;
    }
  }
  return best;
}

const TEXT = {
  en: {
    task: {
      'cycle-sign': 'Switch the rectangular cycle between clockwise and counter-clockwise. How do the signs of W_on and Q flip, and what happens to ΔU?',
      'sudden-compare': 'Open the sudden compression view and vary P_ext / P_1. Why does the slammed piston do more work than the quasistatic adiabat to the same V_f?',
      'quadrature-order': 'Open the quadrature view and step n from 5 up to 257. How does the relative error shrink when the number of intervals doubles?',
    } satisfies Record<PvCycleTaskId, string>,
    label:
      'Live figure: a rectangular P–V cycle with cumulative W_on, ΔU and Q; a sudden thermally insulated compression compared against a quasistatic adiabat; and trapezoid-rule quadrature convergence on the isotherm.',
    keys: 'Keys: Enter switches view; in cycle view up/down flip direction and left/right trace the loop; in sudden view arrows change P_ext; in quadrature view arrows step n.',
    viewGroup: 'view',
    view: { cycle: 'cycle', sudden: 'sudden slam', quadrature: 'quadrature' } satisfies Record<CycleView, string>,
    dirGroup: 'direction',
    dir: { cw: 'clockwise (engine)', ccw: 'counter-clockwise (refrigerator)' } satisfies Record<CycleDirection, string>,
    modeShort: { cw: 'engine (CW)', ccw: 'refrigerator (CCW)' } satisfies Record<CycleDirection, string>,
    vRatio: 'volume ratio V_2 / V_1',
    pRatio: 'pressure ratio P_1 / P_2',
    trace: 'trace around cycle',
    pExtRatio: 'external pressure P_ext / P_1',
    nPointsGroup: 'sample points n',
    xAxisV: 'volume V (L)',
    yAxisP: 'pressure P (kPa)',
    xAxisFrac: 'fraction of cycle (4 legs)',
    yAxisEnergy: 'cumulative energy (J)',
    xAxisInt: 'intervals n − 1 (log)',
    yAxisErr: 'relative error (log)',
    areaLabel: 'enclosed area',
    noCurve: 'no equilibrium P(V)',
    suddenTitle: 'sudden',
    adiabatTitle: 'quasistatic adiabat',
    workBarTitle: 'work done on gas W_on (J)',
    tempBarTitle: 'final temperature T_f (K)',
    dissipated: 'dissipated',
    intervals: 'intervals',
    exact: 'exact',
    numeric: 'trapezoid',
    relErr: 'rel. error',
    order: 'fitted order',
    orderRef: 'slope −2 (O(h²))',
    describeCycle: (dirLabel: string, w: number, du: number, q: number, area: number) =>
      `Cycle view, ${dirLabel}: W_on = ${signed(w)} J, ΔU = ${signed(du)} J, Q = ${signed(q)} J, enclosed area = ${area.toFixed(1)} J.`,
    describeSudden: (pExtKpa: number, vfL: number, wSud: number, wAd: number, tSud: number, tAd: number) =>
      `Sudden compression at P_ext = ${pExtKpa.toFixed(0)} kPa to V_f = ${vfL.toFixed(2)} L: W_sud = ${signed(wSud)} J vs adiabat W_ad = ${signed(wAd)} J; T_sud = ${tSud.toFixed(1)} K vs T_ad = ${tAd.toFixed(1)} K.`,
    describeQuad: (n: number, err: number, order: number) =>
      `Quadrature view with n = ${n} points (${n - 1} intervals): relative error ${sci(err, 3)}, fitted order ${order.toFixed(2)}.`,
  },
  he: {
    task: {
      'cycle-sign': `החליפו את כיוון המחזור המלבני בין עם כיוון השעון לנגד כיוון השעון. כיצד מתהפכים הסימנים של ${iso('W_on')} ושל ${iso('Q')}, ומה קורה ל-${iso('ΔU')}?`,
      'sudden-compare': `עברו לתצוגת הדחיסה הפתאומית ושנו את ${iso('P_ext / P_1')}. מדוע דחיפת בוכנה פתאומית משקיעה יותר עבודה מהאדיאבטה הכמו-סטטית אל אותו ${iso('V_f')}?`,
      'quadrature-order': `עברו לתצוגת האינטגרציה הנומרית ושנו את ${iso('n')} מ-${iso('5')} עד ${iso('257')}. כיצד קטנה השגיאה היחסית כשמכפילים את מספר המרווחים?`,
    } satisfies Record<PvCycleTaskId, string>,
    label: `איור חי: מחזור מלבני במישור ${iso('P–V')} עם ${iso('W_on')}, ${iso('ΔU')} ו-${iso('Q')} המצטברים; דחיסה פתאומית מבודדת תרמית לעומת אדיאבטה כמו-סטטית; והתכנסות כלל הטרפזים על האיזותרמה.`,
    keys: `במקלדת: מקש Enter מחליף תצוגה; בתצוגת המחזור מקשי החצים למעלה ולמטה הופכים כיוון וימינה ושמאלה מזיזים את הנקודה לאורך המחזור; בדחיסה הפתאומית מקשי החצים משנים את ${iso('P_ext')}; באינטגרציה הנומרית מקשי החצים משנים את ${iso('n')}.`,
    viewGroup: 'תצוגה',
    view: { cycle: 'מחזור', sudden: 'דחיסה פתאומית', quadrature: 'אינטגרציה נומרית' } satisfies Record<CycleView, string>,
    dirGroup: 'כיוון',
    dir: { cw: 'עם כיוון השעון (מנוע)', ccw: 'נגד כיוון השעון (מקרר)' } satisfies Record<CycleDirection, string>,
    modeShort: { cw: 'מנוע (עם השעון)', ccw: 'מקרר (נגד השעון)' } satisfies Record<CycleDirection, string>,
    vRatio: `יחס נפחים ${iso('V_2 / V_1')}`,
    pRatio: `יחס לחצים ${iso('P_1 / P_2')}`,
    trace: 'התקדמות לאורך המחזור',
    pExtRatio: `לחץ חיצוני ${iso('P_ext / P_1')}`,
    nPointsGroup: `מספר נקודות הדגימה ${iso('n')}`,
    xAxisV: `נפח ${iso('V (L)')}`,
    yAxisP: `לחץ ${iso('P (kPa)')}`,
    xAxisFrac: `חלק המחזור (${iso('4')} שלבים)`,
    yAxisEnergy: `אנרגיה מצטברת (${iso('J')})`,
    xAxisInt: `מרווחים ${iso('n − 1')} (לוגריתמי)`,
    yAxisErr: 'שגיאה יחסית (לוגריתמי)',
    areaLabel: 'השטח הכלוא',
    noCurve: `אין עקומת ${iso('P(V)')} בשיווי משקל`,
    suddenTitle: 'פתאומית',
    adiabatTitle: 'אדיאבטה כמו-סטטית',
    workBarTitle: `עבודה על הגז ${iso('W_on (J)')}`,
    tempBarTitle: `טמפרטורה סופית ${iso('T_f (K)')}`,
    dissipated: 'דיסיפציה',
    intervals: 'מרווחים',
    exact: 'מדויק',
    numeric: 'טרפזים',
    relErr: 'שגיאה יחסית',
    order: 'סדר מותאם',
    orderRef: `שיפוע ${iso('−2')} (${iso('O(h²)')})`,
    describeCycle: (dirLabel: string, w: number, du: number, q: number, area: number) =>
      `תצוגת מחזור, ${dirLabel}: ${iso(`W_on = ${signed(w)} J`)}, ${iso(`ΔU = ${signed(du)} J`)}, ${iso(`Q = ${signed(q)} J`)}, השטח הכלוא ${iso(`${area.toFixed(1)} J`)}.`,
    describeSudden: (pExtKpa: number, vfL: number, wSud: number, wAd: number, tSud: number, tAd: number) =>
      `דחיסה פתאומית בלחץ ${iso(`P_ext = ${pExtKpa.toFixed(0)} kPa`)} אל ${iso(`V_f = ${vfL.toFixed(2)} L`)}: ${iso(`W_sud = ${signed(wSud)} J`)} לעומת אדיאבטה ${iso(`W_ad = ${signed(wAd)} J`)}; ${iso(`T_sud = ${tSud.toFixed(1)} K`)} לעומת ${iso(`T_ad = ${tAd.toFixed(1)} K`)}.`,
    describeQuad: (n: number, err: number, order: number) =>
      `תצוגת אינטגרציה נומרית עבור ${iso(`n = ${n}`)} נקודות (${iso(`${n - 1}`)} מרווחים): שגיאה יחסית ${iso(sci(err, 3))}, סדר התכנסות מותאם ${iso(order.toFixed(2))}.`,
  },
} satisfies Record<Lang, unknown>;

export default function PvCycle(props: PvCycleProps) {
  const L = TEXT[props.lang];
  const dir = props.lang === 'he' ? 'rtl' : 'ltr';
  const narrow = useNarrow();

  const base = {
    view: (props.view && VIEW_LIST.includes(props.view) ? props.view : 'cycle') as CycleView,
    direction: (props.direction && DIR_LIST.includes(props.direction) ? props.direction : 'cw') as CycleDirection,
    vRatio: clamp(props.vRatio ?? 2, 1.5, 3.0),
    pRatio: clamp(props.pRatio ?? 2, 1.5, 3.0),
    trace: clamp(props.trace ?? 1, 0, 1),
    pExtRatio: clamp(props.pExtRatio ?? 3, 1.5, 5.0),
    nPoints: snapNPoints(props.nPoints ?? 17),
  };

  const [view, setView] = useState<CycleView>(base.view);
  const [direction, setDirection] = useState<CycleDirection>(base.direction);
  const [vRatio, setVRatio] = useState(base.vRatio);
  const [pRatio, setPRatio] = useState(base.pRatio);
  const [trace, setTrace] = useState(base.trace);
  const [pExtRatio, setPExtRatio] = useState(base.pExtRatio);
  const [nPoints, setNPoints] = useState(base.nPoints);
  const [live, setLive] = useState('');

  const seen = useRef({
    dirs: new Set<CycleDirection>(base.view === 'cycle' ? [base.direction] : []),
    suddenVisited: base.view === 'sudden',
    suddenMoved: false,
    quadNs: new Set<number>(base.view === 'quadrature' ? [base.nPoints] : []),
  });

  const tasks: TaskDef[] = (props.tasks ?? []).map((id) => ({ id, label: L.task[id] }));

  useEffect(
    () =>
      subscribeSteps(props.id, (st) => {
        if (typeof st.view === 'string' && (VIEW_LIST as string[]).includes(st.view)) setView(st.view as CycleView);
        if (typeof st.direction === 'string' && (DIR_LIST as string[]).includes(st.direction)) setDirection(st.direction as CycleDirection);
        if (typeof st.vRatio === 'number') setVRatio(clamp(st.vRatio, 1.5, 3.0));
        if (typeof st.pRatio === 'number') setPRatio(clamp(st.pRatio, 1.5, 3.0));
        if (typeof st.trace === 'number') setTrace(clamp(st.trace, 0, 1));
        if (typeof st.pExtRatio === 'number') setPExtRatio(clamp(st.pExtRatio, 1.5, 5.0));
        if (typeof st.nPoints === 'number') setNPoints(snapNPoints(st.nPoints));
      }),
    [props.id],
  );

  // ---- View 1 data: rectangular cycle
  const cycleData = useMemo(() => {
    const v2 = vRatio * V1;
    const p1 = pRatio * P2_BASE;
    const path = rectangularCycle(V1, v2, p1, P2_BASE, direction, 65);
    const cumW = path.cumulativeWorkOnGas();
    const cumU = path.cumulativeInternalEnergyChange(DOF);
    const cumQ = path.cumulativeHeatIntoGas(DOF);
    const area = (p1 - P2_BASE) * (v2 - V1);
    return { v2, p1, path, cumW, cumU, cumQ, area };
  }, [vRatio, pRatio, direction]);

  const cycleSample = useMemo(() => {
    const { path, cumW, cumU, cumQ } = cycleData;
    const last = path.volumes.length - 1;
    const pos = clamp(trace, 0, 1) * last;
    const i = Math.min(last - 1, Math.floor(pos));
    const f = pos - i;
    const lerp = (a: ArrayLike<number>) => a[i] + (a[i + 1] - a[i]) * f;
    return { i, f, v: lerp(path.volumes), p: lerp(path.pressures), w: lerp(cumW), du: lerp(cumU), q: lerp(cumQ) };
  }, [cycleData, trace]);

  // ---- View 2 data: sudden insulated compression
  const suddenData = useMemo(() => {
    const pExt = pExtRatio * P1_BASE;
    const cmp = suddenAdiabaticCompression(P1_BASE, V1, pExt, DOF);
    const adPath = adiabaticPath(P1_BASE, V1, cmp.vFinal, GAMMA, 129, 'adiabat');
    const tSud = cmp.tRatioSudden * T1;
    const tAd = cmp.tRatioAdiabatic * T1;
    return { pExt, cmp, adPath, tSud, tAd };
  }, [pExtRatio]);

  // ---- View 3 data: trapezoid quadrature convergence
  const quadAll = useMemo(() => {
    const pOfV = (v: number) => isothermalPressure(v, N_A, T1);
    const fit = quadratureConvergence(pOfV, V1, V2_ISO, W_ISO_EXACT, FIT_REFINEMENTS);
    const all = quadratureConvergence(pOfV, V1, V2_ISO, W_ISO_EXACT, [...N_POINTS_LIST]);
    return { fit, all };
  }, []);

  const quadNow = useMemo(() => {
    const samplePath = isothermalPath(N_A, T1, V1, V2_ISO, nPoints, 'trapezoid');
    const wNum = samplePath.workOnGas();
    const relErr = Math.abs(wNum - W_ISO_EXACT) / Math.abs(W_ISO_EXACT);
    return { samplePath, wNum, relErr };
  }, [nPoints]);

  // Tasks and screen-reader announcements
  useEffect(() => {
    const s = seen.current;
    if (view === 'cycle') s.dirs.add(direction);
    if (view === 'sudden') {
      s.suddenVisited = true;
      if (Math.abs(pExtRatio - base.pExtRatio) > 0.05) s.suddenMoved = true;
    }
    if (view === 'quadrature') s.quadNs.add(nPoints);

    const t = props.tasks;
    if (t?.includes('cycle-sign') && s.dirs.has('cw') && s.dirs.has('ccw')) markTask(`${props.id}:cycle-sign`);
    if (t?.includes('sudden-compare') && s.suddenVisited && (s.suddenMoved || base.view !== 'sudden')) {
      markTask(`${props.id}:sudden-compare`);
    }
    if (t?.includes('quadrature-order') && s.quadNs.size >= 2) markTask(`${props.id}:quadrature-order`);

    if (view === 'cycle') {
      setLive(L.describeCycle(L.dir[direction], cycleSample.w, cycleSample.du, cycleSample.q, cycleData.area));
    } else if (view === 'sudden') {
      setLive(
        L.describeSudden(
          suddenData.pExt * 1e-3,
          suddenData.cmp.vFinal * 1e3,
          suddenData.cmp.workSudden,
          suddenData.cmp.workAdiabatic,
          suddenData.tSud,
          suddenData.tAd,
        ),
      );
    } else {
      setLive(L.describeQuad(nPoints, quadNow.relErr, quadAll.fit.orderByIntervals));
    }
  }, [view, direction, vRatio, pRatio, trace, pExtRatio, nPoints]);

  const draw = ({ ctx, view: vw, palette: p }: FrameInfo) => {
    const lRegion = narrow ? { x: 0, y: 0, w: vw.w, h: vw.h * 0.54 } : { x: 0, y: 0, w: vw.w * 0.5, h: vw.h };
    const rRegion = narrow ? { x: 0, y: vw.h * 0.54, w: vw.w, h: vw.h * 0.46 } : { x: vw.w * 0.5, y: 0, w: vw.w * 0.5, h: vw.h };

    // ==================== VIEW 1: RECTANGULAR CYCLE ====================
    if (view === 'cycle') {
      const lBox = insetBox(lRegion, narrow ? { l: 54, r: 16, t: 14, b: 42 } : { l: 56, r: 16, t: 16, b: 46 });
      const pvPlot = makePlot(
        lBox,
        { min: 5, max: 35, ticks: [5, 10, 15, 20, 25, 30, 35], label: L.xAxisV, format: (v) => String(v) },
        { min: 0, max: 350, ticks: [0, 100, 200, 300], label: L.yAxisP, format: (v) => String(v) },
      );
      drawAxes(ctx, pvPlot, p, { dir });

      const v1L = V1 * 1e3;
      const v2L = cycleData.v2 * 1e3;
      const p1K = cycleData.p1 * 1e-3;
      const p2K = P2_BASE * 1e-3;
      const cycColor = direction === 'cw' ? p.hot : p.cold;

      // Shaded enclosed area
      const x1 = pvPlot.px(v1L);
      const x2 = pvPlot.px(v2L);
      const y1 = pvPlot.py(p1K);
      const y2 = pvPlot.py(p2K);
      ctx.save();
      ctx.fillStyle = withAlpha(cycColor, 0.16);
      ctx.fillRect(x1, y1, x2 - x1, y2 - y1);

      // Faint full outline
      ctx.strokeStyle = withAlpha(cycColor, 0.35);
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 4]);
      ctx.strokeRect(x1, y1, x2 - x1, y2 - y1);
      ctx.setLineDash([]);
      ctx.restore();

      // Traced portion of the cycle
      const { volumes, pressures } = cycleData.path;
      ctx.save();
      ctx.strokeStyle = cycColor;
      ctx.lineWidth = 3.2;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(pvPlot.px(volumes[0] * 1e3), pvPlot.py(pressures[0] * 1e-3));
      for (let k = 1; k <= cycleSample.i; k++) {
        ctx.lineTo(pvPlot.px(volumes[k] * 1e3), pvPlot.py(pressures[k] * 1e-3));
      }
      ctx.lineTo(pvPlot.px(cycleSample.v * 1e3), pvPlot.py(cycleSample.p * 1e-3));
      ctx.stroke();
      ctx.restore();

      // Directional arrows on all 4 legs
      const xm = (x1 + x2) / 2;
      const ym = (y1 + y2) / 2;
      const legArr = direction === 'cw'
        ? [
            [xm - 10, y1, xm + 12, y1],
            [x2, ym - 10, x2, ym + 12],
            [xm + 10, y2, xm - 12, y2],
            [x1, ym + 10, x1, ym - 12],
          ]
        : [
            [x1, ym - 10, x1, ym + 12],
            [xm - 10, y2, xm + 12, y2],
            [x2, ym + 10, x2, ym - 12],
            [xm + 10, y1, xm - 12, y1],
          ];
      for (const [ax1, ay1, ax2, ay2] of legArr) {
        arrow(ctx, ax1, ay1, ax2, ay2, { color: cycColor, width: 2.2, head: 8 });
      }

      // Label inside rectangle: enclosed area + mode
      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `600 12px ${p.fontUi}`;
      ctx.direction = 'ltr';
      ctx.fillStyle = p.ink;
      ctx.fillText(`${cycleData.area.toFixed(0)} J`, xm, ym - 7);
      ctx.font = `11px ${p.fontUi}`;
      ctx.direction = dir;
      ctx.fillStyle = cycColor;
      ctx.fillText(L.modeShort[direction], xm, ym + 9);
      ctx.restore();

      // Start corner A and moving dot
      ctx.save();
      ctx.fillStyle = p.ink;
      ctx.beginPath();
      ctx.arc(x1, y1, 4.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = `600 12px ${p.fontUi}`;
      ctx.direction = 'ltr';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'bottom';
      ctx.fillText('A', x1 - 6, y1 - 5);

      ctx.fillStyle = cycColor;
      ctx.strokeStyle = p.paper;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(pvPlot.px(cycleSample.v * 1e3), pvPlot.py(cycleSample.p * 1e-3), 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      // ---- Right panel: cumulative W_on, ΔU (green!), Q vs fraction of cycle
      const rBox = insetBox(rRegion, narrow ? { l: 58, r: 16, t: 24, b: 42 } : { l: 60, r: 16, t: 26, b: 46 });
      const { cumW, cumU, cumQ } = cycleData;
      let lo = 0;
      let hi = 0;
      for (let i = 0; i < cumW.length; i++) {
        lo = Math.min(lo, cumW[i], cumU[i], cumQ[i]);
        hi = Math.max(hi, cumW[i], cumU[i], cumQ[i]);
      }
      const pad = Math.max(300, 0.12 * (hi - lo));
      const yMin = Math.floor((lo - pad) / 500) * 500;
      const yMax = Math.ceil((hi + pad) / 500) * 500;
      const yTicks = niceTicks(yMin, yMax, 5);

      const cPlot = makePlot(
        rBox,
        { min: 0, max: 1, ticks: [0, 0.25, 0.5, 0.75, 1], label: L.xAxisFrac, format: (v) => (v === 0 || v === 1 ? String(v) : v.toFixed(2)) },
        { min: yMin, max: yMax, ticks: yTicks, label: L.yAxisEnergy, format: (v) => signed(v, 0) },
      );
      drawAxes(ctx, cPlot, p, { dir });

      ctx.save();
      ctx.beginPath();
      ctx.rect(rBox.x, rBox.y - 2, rBox.w, rBox.h + 4);
      ctx.clip();

      // Emphasize y = 0 line
      ctx.strokeStyle = p.ink2;
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(rBox.x, cPlot.py(0));
      ctx.lineTo(rBox.x + rBox.w, cPlot.py(0));
      ctx.stroke();

      // Subtle leg boundary markers at 0.25, 0.5, 0.75
      ctx.strokeStyle = withAlpha(p.ink3, 0.5);
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 4]);
      for (const frac of [0.25, 0.5, 0.75]) {
        const sx = cPlot.px(frac);
        ctx.beginPath();
        ctx.moveTo(sx, rBox.y);
        ctx.lineTo(sx, rBox.y + rBox.h);
        ctx.stroke();
      }
      ctx.setLineDash([]);

      const series: { arr: Float64Array; color: string; width: number; dash: number[]; val: number; label: string }[] = [
        { arr: cumW, color: p.cold, width: 2.3, dash: [7, 3], val: cycleSample.w, label: 'W_on' },
        { arr: cumQ, color: p.heat, width: 2.3, dash: [], val: cycleSample.q, label: 'Q' },
        // ΔU is green (p.work) to match lesson 5.1 ("Watch the green ΔU curve")
        { arr: cumU, color: p.work, width: 3.0, dash: [], val: cycleSample.du, label: 'ΔU' },
      ];

      const lastIdx = cumW.length - 1;
      for (const s of series) {
        ctx.strokeStyle = s.color;
        ctx.lineWidth = s.width;
        ctx.setLineDash(s.dash);
        ctx.beginPath();
        for (let i = 0; i <= lastIdx; i++) {
          const sx = cPlot.px(i / lastIdx);
          const sy = cPlot.py(s.arr[i]);
          if (i === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        }
        ctx.stroke();
      }
      ctx.setLineDash([]);

      // Vertical trace cursor + dots
      const curX = cPlot.px(trace);
      ctx.strokeStyle = withAlpha(p.ink2, 0.75);
      ctx.lineWidth = 1.2;
      ctx.setLineDash([3, 4]);
      ctx.beginPath();
      ctx.moveTo(curX, rBox.y);
      ctx.lineTo(curX, rBox.y + rBox.h);
      ctx.stroke();
      ctx.setLineDash([]);

      for (const s of series) {
        ctx.fillStyle = s.color;
        ctx.strokeStyle = p.paper;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(curX, cPlot.py(s.val), 4.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();

      // Compact inline legend above right plot
      ctx.save();
      ctx.font = `600 11.5px ${p.fontUi}`;
      ctx.direction = 'ltr';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      const legendItems = [
        { label: 'ΔU', color: p.work, dash: false },
        { label: 'W_on', color: p.cold, dash: true },
        { label: 'Q', color: p.heat, dash: false },
      ];
      let lx = rBox.x + 2;
      const ly = rBox.y - 6;
      for (const item of legendItems) {
        ctx.strokeStyle = item.color;
        ctx.lineWidth = 2.6;
        ctx.setLineDash(item.dash ? [5, 2] : []);
        ctx.beginPath();
        ctx.moveTo(lx, ly - 5);
        ctx.lineTo(lx + 16, ly - 5);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = item.color;
        ctx.fillText(item.label, lx + 20, ly);
        lx += 20 + ctx.measureText(item.label).width + 14;
      }
      ctx.restore();
      return;
    }

    // ==================== VIEW 2: SUDDEN COMPRESSION ====================
    if (view === 'sudden') {
      const { pExt, cmp, adPath, tSud, tAd } = suddenData;
      const pExtK = pExt * 1e-3;
      const pAdK = cmp.pAdiabatic * 1e-3;
      const vfL = cmp.vFinal * 1e3;
      const v1L = V1 * 1e3;
      const p1K = P1_BASE * 1e-3;

      const lBox = insetBox(lRegion, narrow ? { l: 56, r: 16, t: 14, b: 42 } : { l: 58, r: 16, t: 16, b: 46 });
      const pTop = Math.max(700, Math.ceil((pExtK + 90) / 100) * 100);
      const pvPlot = makePlot(
        lBox,
        { min: 3, max: 12, ticks: [4, 6, 8, 10, 12], label: L.xAxisV, format: (v) => String(v) },
        { min: 0, max: pTop, ticks: niceTicks(0, pTop, 5), label: L.yAxisP, format: (v) => String(v) },
      );
      drawAxes(ctx, pvPlot, p, { dir });

      ctx.save();
      ctx.beginPath();
      ctx.rect(lBox.x, lBox.y, lBox.w, lBox.h);
      ctx.clip();

      // Hatched rectangle under P_ext from V_f to V_1 representing P_ext (V_1 - V_f)
      const rx1 = pvPlot.px(vfL);
      const rx2 = pvPlot.px(v1L);
      const ryTop = pvPlot.py(pExtK);
      const ryBot = pvPlot.py(0);
      ctx.fillStyle = withAlpha(p.hot, 0.13);
      ctx.fillRect(rx1, ryTop, rx2 - rx1, ryBot - ryTop);

      // Diagonal hatching inside the sudden work rectangle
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

      // Shaded area under quasistatic adiabat (V_f to V_1)
      ctx.fillStyle = withAlpha(p.cold, 0.22);
      ctx.beginPath();
      ctx.moveTo(pvPlot.px(adPath.volumes[0] * 1e3), pvPlot.py(0));
      for (let i = 0; i < adPath.volumes.length; i++) {
        ctx.lineTo(pvPlot.px(adPath.volumes[i] * 1e3), pvPlot.py(adPath.pressures[i] * 1e-3));
      }
      ctx.lineTo(pvPlot.px(vfL), pvPlot.py(0));
      ctx.closePath();
      ctx.fill();

      // Quasistatic adiabat curve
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

      // Horizontal dashed P_ext line from V_1 to V_f with leftward arrow
      ctx.strokeStyle = p.hot;
      ctx.lineWidth = 2.2;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.moveTo(rx2, ryTop);
      ctx.lineTo(rx1, ryTop);
      ctx.stroke();
      ctx.setLineDash([]);
      arrow(ctx, (rx1 + rx2) / 2 + 12, ryTop, (rx1 + rx2) / 2 - 14, ryTop, { color: p.hot, width: 2.2, head: 8 });

      // Wavy non-equilibrium dashed connector from A to B_sud with "?" annotation
      const ax = pvPlot.px(v1L);
      const ay = pvPlot.py(p1K);
      const bx = pvPlot.px(vfL);
      const by = pvPlot.py(pExtK);
      const dx = bx - ax;
      const dy = by - ay;
      const dist = Math.hypot(dx, dy);
      const nx = -dy / dist;
      const ny = dx / dist;
      ctx.strokeStyle = withAlpha(p.hot, 0.7);
      ctx.lineWidth = 1.6;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      const steps = 40;
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const amp = Math.sin(t * Math.PI) * Math.sin(t * Math.PI * 7) * 7;
        const px = ax + dx * t + nx * amp;
        const py = ay + dy * t + ny * amp;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
      ctx.setLineDash([]);

      // "no equilibrium P(V)" callout near midpoint of the wavy line
      const midX = (ax + bx) / 2 + nx * 16;
      const midY = (ay + by) / 2 + ny * 16;
      ctx.font = `600 11px ${p.fontUi}`;
      ctx.direction = dir;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = withAlpha(p.paper, 0.92);
      const noCurveText = props.lang === 'he' ? `${L.noCurve} (?)` : `?  ${L.noCurve}`;
      ctx.strokeText(noCurveText, clamp(midX, lBox.x + 68, lBox.x + lBox.w - 68), clamp(midY, lBox.y + 18, lBox.y + lBox.h - 14));
      ctx.fillStyle = p.hot;
      ctx.fillText(noCurveText, clamp(midX, lBox.x + 68, lBox.x + lBox.w - 68), clamp(midY, lBox.y + 18, lBox.y + lBox.h - 14));

      // Label P_ext
      ctx.font = `600 11px ${p.fontUi}`;
      ctx.direction = 'ltr';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      ctx.fillStyle = p.hot;
      ctx.fillText(`P_ext = ${pExtK.toFixed(0)} kPa`, rx1 + 4, ryTop - 5);

      ctx.restore();

      // Markers: A, B_sud, B_ad
      const mark = (vL: number, pK: number, name: string, color: string, ox: number, oy: number) => {
        const sx = pvPlot.px(vL);
        const sy = pvPlot.py(pK);
        ctx.save();
        ctx.fillStyle = color;
        ctx.strokeStyle = p.paper;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(sx, sy, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.font = `600 12px ${p.fontUi}`;
        ctx.direction = 'ltr';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineWidth = 3.5;
        ctx.strokeStyle = withAlpha(p.paper, 0.9);
        ctx.strokeText(name, sx + ox, sy + oy);
        ctx.fillStyle = color;
        ctx.fillText(name, sx + ox, sy + oy);
        ctx.restore();
      };

      mark(v1L, p1K, 'A', p.ink, 12, -10);
      mark(vfL, pExtK, 'B_sud', p.hot, -20, -10);
      mark(vfL, pAdK, 'B_ad', p.cold, -20, 4);

      // ---- Right panel: Grouped comparison bars for Work W_on (J) and Final Temperature T_f (K)
      const rPad = insetBox(rRegion, narrow ? { l: 18, r: 18, t: 16, b: 14 } : { l: 22, r: 18, t: 18, b: 20 });
      const drawBarGroup = (
        box: { x: number; y: number; w: number; h: number },
        title: string,
        sudVal: number,
        adVal: number,
        maxVal: number,
        unit: string,
        digits: number,
        refLine?: { val: number; label: string },
        extraLabel?: string,
      ) => {
        ctx.save();
        // Title
        ctx.font = `600 12px ${p.fontUi}`;
        ctx.direction = dir;
        ctx.fillStyle = p.ink;
        ctx.textAlign = dir === 'rtl' ? 'right' : 'left';
        ctx.textBaseline = 'top';
        ctx.fillText(title, dir === 'rtl' ? box.x + box.w : box.x, box.y);

        const barAreaY = box.y + 24;
        const barAreaH = Math.max(40, box.h - 32);
        const rowH = barAreaH / 2;
        const barH = Math.min(24, rowH * 0.56);
        const labelPad = 68;
        const trackX = box.x;
        const trackW = Math.max(40, box.w - labelPad);

        // Baseline spine
        ctx.strokeStyle = p.ink2;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(trackX, barAreaY - 2);
        ctx.lineTo(trackX, barAreaY + barAreaH);
        ctx.stroke();

        // Optional reference vertical line (e.g. T_1)
        if (refLine) {
          const rx = trackX + (refLine.val / maxVal) * trackW;
          ctx.strokeStyle = withAlpha(p.ink2, 0.7);
          ctx.lineWidth = 1.2;
          ctx.setLineDash([4, 3]);
          ctx.beginPath();
          ctx.moveTo(rx, barAreaY - 2);
          ctx.lineTo(rx, barAreaY + barAreaH);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.font = `10.5px ${p.fontUi}`;
          ctx.direction = 'ltr';
          ctx.fillStyle = p.ink2;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'top';
          ctx.fillText(refLine.label, rx, barAreaY + barAreaH + 2);
        }

        const rows = [
          { name: L.suddenTitle, val: sudVal, color: p.hot },
          { name: L.adiabatTitle, val: adVal, color: p.cold },
        ];

        rows.forEach((row, idx) => {
          const cy = barAreaY + idx * rowH + rowH / 2;
          const bw = clamp((row.val / maxVal) * trackW, 2, trackW);

          // For the sudden work bar, highlight the extra dissipated portion with diagonal hatch
          if (idx === 0 && extraLabel) {
            const adW = clamp((adVal / maxVal) * trackW, 2, trackW);
            ctx.fillStyle = withAlpha(row.color, 0.82);
            ctx.fillRect(trackX, cy - barH / 2, adW, barH);
            ctx.fillStyle = withAlpha(row.color, 0.45);
            ctx.fillRect(trackX + adW, cy - barH / 2, Math.max(0, bw - adW), barH);
            ctx.strokeStyle = row.color;
            ctx.lineWidth = 1.5;
            ctx.strokeRect(trackX, cy - barH / 2, bw, barH);
          } else {
            ctx.fillStyle = withAlpha(row.color, 0.82);
            ctx.strokeStyle = row.color;
            ctx.lineWidth = 1.5;
            ctx.fillRect(trackX, cy - barH / 2, bw, barH);
            ctx.strokeRect(trackX, cy - barH / 2, bw, barH);
          }

          // Row subtitle above bar
          ctx.font = `10.5px ${p.fontUi}`;
          ctx.direction = dir;
          ctx.fillStyle = p.ink2;
          ctx.textAlign = 'left';
          ctx.textBaseline = 'bottom';
          ctx.fillText(row.name, trackX + 3, cy - barH / 2 - 2);

          // Numeric value to the right of bar
          ctx.font = `600 11.5px ${p.fontUi}`;
          ctx.direction = 'ltr';
          ctx.fillStyle = p.ink;
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.fillText(`${row.val.toFixed(digits)} ${unit}`, trackX + bw + 6, cy);
        });

        if (extraLabel) {
          ctx.font = `600 10.5px ${p.fontUi}`;
          ctx.direction = dir;
          ctx.fillStyle = p.hot;
          ctx.textAlign = dir === 'rtl' ? 'left' : 'right';
          ctx.textBaseline = 'top';
          ctx.fillText(extraLabel, dir === 'rtl' ? box.x : box.x + box.w, box.y + 1);
        }
        ctx.restore();
      };

      const splitH = (rPad.h - 14) / 2;
      const wMax = Math.max(3000, Math.ceil((cmp.workSudden * 1.15) / 500) * 500);
      const tMax = Math.max(520, Math.ceil((tSud * 1.12) / 100) * 100);
      const extraTag =
        props.lang === 'he'
          ? `${L.dissipated}: ${iso(`+${cmp.extraWork.toFixed(0)} J`)}`
          : `${L.dissipated}: +${cmp.extraWork.toFixed(0)} J`;

      drawBarGroup(
        { x: rPad.x, y: rPad.y, w: rPad.w, h: splitH },
        L.workBarTitle,
        cmp.workSudden,
        cmp.workAdiabatic,
        wMax,
        'J',
        0,
        undefined,
        extraTag,
      );
      drawBarGroup(
        { x: rPad.x, y: rPad.y + splitH + 14, w: rPad.w, h: splitH },
        L.tempBarTitle,
        tSud,
        tAd,
        tMax,
        'K',
        1,
        { val: T1, label: `T_1 = ${T1.toFixed(1)} K` },
      );
      return;
    }

    // ==================== VIEW 3: QUADRATURE CONVERGENCE ====================
    const lBox = insetBox(lRegion, narrow ? { l: 54, r: 16, t: 14, b: 42 } : { l: 56, r: 16, t: 16, b: 46 });
    const pvPlot = makePlot(
      lBox,
      { min: 9, max: 21, ticks: [10, 12, 14, 16, 18, 20], label: L.xAxisV, format: (v) => String(v) },
      { min: 80, max: 220, ticks: [80, 100, 120, 140, 160, 180, 200, 220], label: L.yAxisP, format: (v) => String(v) },
    );
    drawAxes(ctx, pvPlot, p, { dir });

    const { samplePath } = quadNow;
    const nPts = samplePath.volumes.length;

    ctx.save();
    ctx.beginPath();
    ctx.rect(lBox.x, lBox.y, lBox.w, lBox.h);
    ctx.clip();

    // Light fill under exact isotherm
    ctx.fillStyle = withAlpha(p.cold, 0.12);
    ctx.beginPath();
    ctx.moveTo(pvPlot.px(10), pvPlot.py(80));
    for (let i = 0; i <= 160; i++) {
      const vL = 10 + (10 * i) / 160;
      const pK = isothermalPressure(vL * 1e-3, N_A, T1) * 1e-3;
      ctx.lineTo(pvPlot.px(vL), pvPlot.py(pK));
    }
    ctx.lineTo(pvPlot.px(20), pvPlot.py(80));
    ctx.closePath();
    ctx.fill();

    // Excess slivers between trapezoid chords and exact convex isotherm (visible for small n)
    if (nPts <= 33) {
      ctx.fillStyle = withAlpha(p.hot, 0.36);
      for (let i = 0; i < nPts - 1; i++) {
        const vA = samplePath.volumes[i] * 1e3;
        const pA = samplePath.pressures[i] * 1e-3;
        const vB = samplePath.volumes[i + 1] * 1e3;
        const pB = samplePath.pressures[i + 1] * 1e-3;
        ctx.beginPath();
        ctx.moveTo(pvPlot.px(vA), pvPlot.py(pA));
        ctx.lineTo(pvPlot.px(vB), pvPlot.py(pB));
        const sub = 16;
        for (let k = sub; k >= 0; k--) {
          const v = vA + ((vB - vA) * k) / sub;
          const pExact = isothermalPressure(v * 1e-3, N_A, T1) * 1e-3;
          ctx.lineTo(pvPlot.px(v), pvPlot.py(pExact));
        }
        ctx.closePath();
        ctx.fill();
      }

      // Vertical dashed trapezoid dividers
      ctx.strokeStyle = withAlpha(p.hot, 0.4);
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      for (let i = 0; i < nPts; i++) {
        const sx = pvPlot.px(samplePath.volumes[i] * 1e3);
        const sy = pvPlot.py(samplePath.pressures[i] * 1e-3);
        ctx.beginPath();
        ctx.moveTo(sx, pvPlot.py(80));
        ctx.lineTo(sx, sy);
        ctx.stroke();
      }
      ctx.setLineDash([]);
    }

    // Exact smooth isotherm
    drawCurve(ctx, pvPlot, (vL) => (vL >= 10 && vL <= 20 ? isothermalPressure(vL * 1e-3, N_A, T1) * 1e-3 : NaN), {
      color: p.cold,
      width: 2.5,
      samples: 200,
    });

    // Trapezoid chord polyline
    ctx.strokeStyle = p.hot;
    ctx.lineWidth = nPts <= 17 ? 2.2 : 1.6;
    ctx.beginPath();
    for (let i = 0; i < nPts; i++) {
      const sx = pvPlot.px(samplePath.volumes[i] * 1e3);
      const sy = pvPlot.py(samplePath.pressures[i] * 1e-3);
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.stroke();

    // Sample vertices for small n
    if (nPts <= 33) {
      ctx.fillStyle = p.hot;
      ctx.strokeStyle = p.paper;
      ctx.lineWidth = 1.2;
      const r = nPts <= 9 ? 4.2 : nPts <= 17 ? 3.2 : 2.3;
      for (let i = 0; i < nPts; i++) {
        ctx.beginPath();
        ctx.arc(pvPlot.px(samplePath.volumes[i] * 1e3), pvPlot.py(samplePath.pressures[i] * 1e-3), r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }
    ctx.restore();

    // ---- Right panel: log–log relative error vs n - 1 intervals
    const rBox = insetBox(rRegion, narrow ? { l: 58, r: 16, t: 20, b: 42 } : { l: 60, r: 16, t: 22, b: 46 });
    const logPlot = makePlot(
      rBox,
      { min: 3, max: 380, scale: 'log', ticks: [4, 8, 16, 32, 64, 128, 256], label: L.xAxisInt, format: (v) => String(v) },
      { min: 5e-7, max: 5e-2, scale: 'log', ticks: [1e-6, 1e-5, 1e-4, 1e-3, 1e-2], label: L.yAxisErr },
    );
    drawAxes(ctx, logPlot, p, { dir });

    // O(h^2) reference line (slope -2.00) anchored at m = 16 (n = 17)
    const idx17 = quadAll.all.refinements.indexOf(17);
    const err17 = quadAll.all.errors[idx17];
    drawCurve(ctx, logPlot, (m) => err17 * (16 / m) ** 2, {
      color: withAlpha(p.ink2, 0.75),
      width: 1.5,
      dash: [6, 4],
      samples: 80,
    });

    // Label the O(h^2) reference line
    ctx.save();
    ctx.font = `600 11px ${p.fontUi}`;
    ctx.direction = dir;
    ctx.fillStyle = p.ink2;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillText(L.orderRef, rBox.x + rBox.w - 4, rBox.y + 16);
    ctx.restore();

    // Connect all convergence points
    const { refinements, intervals, errors } = quadAll.all;
    ctx.save();
    ctx.strokeStyle = p.cold;
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i < intervals.length; i++) {
      const sx = logPlot.px(intervals[i]);
      const sy = logPlot.py(errors[i]);
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.stroke();

    // Draw all dots (fitted set solid, n = 5, 9 hollow-ring)
    for (let i = 0; i < intervals.length; i++) {
      const isFit = FIT_REFINEMENTS.includes(refinements[i]);
      const sx = logPlot.px(intervals[i]);
      const sy = logPlot.py(errors[i]);
      ctx.fillStyle = isFit ? p.cold : p.paper;
      ctx.strokeStyle = p.cold;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(sx, sy, 4.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();

    // Highlight currently selected nPoints
    const selIdx = refinements.indexOf(nPoints);
    if (selIdx >= 0) {
      drawMarker(ctx, logPlot, intervals[selIdx], errors[selIdx], p.hot, { guides: true, radius: 6.5 });
      ctx.save();
      ctx.strokeStyle = p.paper;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(logPlot.px(intervals[selIdx]), logPlot.py(errors[selIdx]), 6.5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  };

  const { canvasRef, invalidate } = useFigureCanvas(draw, { worldWidth: 1, worldHeight: 1, animate: false });
  useEffect(invalidate, [view, direction, vRatio, pRatio, trace, pExtRatio, nPoints, narrow, props.lang]);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Enter') {
      setView(VIEW_LIST[(VIEW_LIST.indexOf(view) + 1) % VIEW_LIST.length]);
    } else if (view === 'cycle') {
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') setDirection((d) => (d === 'cw' ? 'ccw' : 'cw'));
      else if (e.key === 'ArrowRight') setTrace((t) => clamp(Number((t + 0.05).toFixed(2)), 0, 1));
      else if (e.key === 'ArrowLeft') setTrace((t) => clamp(Number((t - 0.05).toFixed(2)), 0, 1));
      else return;
    } else if (view === 'sudden') {
      if (e.key === 'ArrowRight' || e.key === 'ArrowUp') setPExtRatio((r) => clamp(Number((r + 0.1).toFixed(1)), 1.5, 5.0));
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') setPExtRatio((r) => clamp(Number((r - 0.1).toFixed(1)), 1.5, 5.0));
      else return;
    } else {
      const idx = N_POINTS_LIST.indexOf(nPoints as (typeof N_POINTS_LIST)[number]);
      if (e.key === 'ArrowRight' || e.key === 'ArrowUp') setNPoints(N_POINTS_LIST[Math.min(N_POINTS_LIST.length - 1, idx + 1)]);
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') setNPoints(N_POINTS_LIST[Math.max(0, idx - 1)]);
      else return;
    }
    e.preventDefault();
  };

  const liveSummary =
    view === 'cycle'
      ? L.describeCycle(L.dir[direction], cycleSample.w, cycleSample.du, cycleSample.q, cycleData.area)
      : view === 'sudden'
        ? L.describeSudden(
            suddenData.pExt * 1e-3,
            suddenData.cmp.vFinal * 1e3,
            suddenData.cmp.workSudden,
            suddenData.cmp.workAdiabatic,
            suddenData.tSud,
            suddenData.tAd,
          )
        : L.describeQuad(nPoints, quadNow.relErr, quadAll.fit.orderByIntervals);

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
        setDirection(base.direction);
        setVRatio(base.vRatio);
        setPRatio(base.pRatio);
        setTrace(base.trace);
        setPExtRatio(base.pExtRatio);
        setNPoints(base.nPoints);
      }}
      onKeyDown={onKeyDown}
      readout={
        view === 'cycle' ? (
          <span class="gas-readout">
            <span style={{ fontWeight: 600 }}>{L.dir[direction]}</span>
            <span>
              <bdi class="ltr">
                W_on = <b class="q">{signed(cycleSample.w, 1)}</b> J
              </bdi>
            </span>
            <span>
              <bdi class="ltr">
                ΔU = <b class="q">{signed(cycleSample.du, 1)}</b> J
              </bdi>
            </span>
            <span>
              <bdi class="ltr">
                Q = <b class="q">{signed(cycleSample.q, 1)}</b> J
              </bdi>
            </span>
            <span>
              {L.areaLabel}:{' '}
              <bdi class="ltr">
                <b class="q">{cycleData.area.toFixed(1)}</b> J
              </bdi>
            </span>
          </span>
        ) : view === 'sudden' ? (
          <span class="gas-readout">
            <span>
              <bdi class="ltr">
                V_f = <b class="q">{(suddenData.cmp.vFinal * 1e3).toFixed(2)}</b> L
              </bdi>
            </span>
            <span>
              <bdi class="ltr">
                W_sud = <b class="q">{signed(suddenData.cmp.workSudden, 1)}</b> J
              </bdi>
            </span>
            <span>
              <bdi class="ltr">
                W_ad = <b class="q">{signed(suddenData.cmp.workAdiabatic, 1)}</b> J
              </bdi>
            </span>
            <span>
              {L.dissipated}:{' '}
              <bdi class="ltr">
                <b class="q">{signed(suddenData.cmp.extraWork, 1)}</b> J
              </bdi>
            </span>
            <span>
              <bdi class="ltr">
                T_sud = <b class="q">{suddenData.tSud.toFixed(1)}</b> K · T_ad = <b class="q">{suddenData.tAd.toFixed(1)}</b> K
              </bdi>
            </span>
          </span>
        ) : (
          <span class="gas-readout">
            <span>
              <bdi class="ltr">
                n = <b class="q">{nPoints}</b>
              </bdi>{' '}
              ({L.intervals}: <bdi class="ltr"><b class="q">{nPoints - 1}</b></bdi>)
            </span>
            <span>
              {L.numeric}:{' '}
              <bdi class="ltr">
                W_on = <b class="q">{signed(quadNow.wNum, 2)}</b> J
              </bdi>
            </span>
            <span>
              {L.exact}:{' '}
              <bdi class="ltr">
                W_on = <b class="q">{signed(W_ISO_EXACT, 2)}</b> J
              </bdi>
            </span>
            <span>
              {L.relErr}:{' '}
              <bdi class="ltr">
                <b class="q">{sci(quadNow.relErr, 3)}</b>
              </bdi>
            </span>
            <span>
              {L.order}:{' '}
              <bdi class="ltr">
                <b class="q">{quadAll.fit.orderByIntervals.toFixed(2)}</b>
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
          {view === 'cycle' && (
            <>
              <div class="group" role="group" aria-label={L.dirGroup}>
                {DIR_LIST.map((d) => (
                  <Toggle
                    key={d}
                    label={L.dir[d]}
                    swatch={d === 'cw' ? 'var(--hot)' : 'var(--cold)'}
                    on={direction === d}
                    onChange={() => setDirection(d)}
                  />
                ))}
              </div>
              <Slider
                label={L.vRatio}
                min={1.5}
                max={3.0}
                step={0.1}
                value={vRatio}
                format={(v) => `${(v * 10).toFixed(0)} L (${v.toFixed(1)}×)`}
                onChange={setVRatio}
              />
              <Slider
                label={L.pRatio}
                min={1.5}
                max={3.0}
                step={0.1}
                value={pRatio}
                format={(v) => `${(v * 100).toFixed(0)} kPa (${v.toFixed(1)}×)`}
                onChange={setPRatio}
              />
              <Slider label={L.trace} min={0} max={1} step={0.01} value={trace} format={(v) => `${Math.round(100 * v)}%`} onChange={setTrace} />
            </>
          )}
          {view === 'sudden' && (
            <Slider
              label={L.pExtRatio}
              min={1.5}
              max={5.0}
              step={0.1}
              value={pExtRatio}
              format={(v) => `${(v * 200).toFixed(0)} kPa (${v.toFixed(1)}×)`}
              onChange={setPExtRatio}
            />
          )}
          {view === 'quadrature' && (
            <div class="group" role="group" aria-label={L.nPointsGroup}>
              {N_POINTS_LIST.map((n) => (
                <Toggle key={n} label={<bdi class="ltr">n = {n}</bdi>} on={nPoints === n} onChange={() => setNPoints(n)} />
              ))}
            </div>
          )}
        </>
      }
    />
  );
}
