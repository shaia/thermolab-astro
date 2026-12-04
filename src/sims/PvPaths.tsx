/**
 * Quasistatic paths in the P–V plane and their energy ledger (lesson 5.1, figure fig-5-1a).
 * One mole of monatomic ideal gas (f = 3, γ = 5/3) from A = (10.0 L, 200 kPa) to B = (20.0 L, 100 kPa)
 * along the 240.5 K isotherm, the upper two-leg route (isobar then isochore), the lower two-leg route
 * (isochore then isobar), an editable two-leg route through a movable waypoint C, or the quasistatic
 * adiabat from A to 20.0 L (ending at 63.0 kPa, 151.5 K).
 *
 * Pure physics from src/physics/paths.ts.
 * Steps may set { active, showAll, trace, midV, midP }.
 * Tasks: compare-routes, custom-path, adiabat, first-law.
 */

import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Lang } from '~/i18n';
import {
  adiabaticPath,
  isobaricPath,
  isochoricPath,
  isothermalPath,
  isothermalPressure,
  isothermalWorkOnGas,
  joinPaths,
  linearPath,
  N_A,
  R_GAS,
  type PvPath,
} from '~/physics/paths';
import { markTask } from '~/progress/store';
import { subscribeSteps } from '~/ui/steps';
import { useFigureCanvas, type FrameInfo, type Palette } from './core/canvas';
import { chevron, withAlpha } from './core/ink';
import { drawAxes, drawCurve, insetBox, makePlot, niceTicks, type Plot } from './core/plot';
import SimShell, { Slider, Toggle, type TaskDef } from './core/SimShell';
import { useNarrow } from './core/useNarrow';

export type RouteId = 'isotherm' | 'isobar-first' | 'isochore-first' | 'adiabat' | 'custom';
export type PvPathsTaskId = 'compare-routes' | 'custom-path' | 'adiabat' | 'first-law';

export interface PvPathsProps {
  id: string;
  lang: Lang;
  active?: RouteId;
  showAll?: boolean;
  trace?: number;
  midV?: number;
  midP?: number;
  tasks?: PvPathsTaskId[];
}

const ROUTE_LIST: RouteId[] = ['isotherm', 'isobar-first', 'isochore-first', 'adiabat', 'custom'];
const AB_ROUTES: RouteId[] = ['isotherm', 'isobar-first', 'isochore-first'];

const DOF = 3;
const GAMMA = 5 / 3;
const V1 = 0.01; // 10.0 L [m^3]
const P1 = 2e5; // 200 kPa [Pa]
const V2 = 0.02; // 20.0 L [m^3]
const P2 = 1e5; // 100 kPa [Pa]
const T1 = (P1 * V1) / R_GAS; // 240.545 K
const W_ISO_EXACT = isothermalWorkOnGas(N_A, T1, V1, V2); // -1386.294 J

const V_MIN_L = 6;
const V_MAX_L = 24;
const P_MIN_KPA = 0;
const P_MAX_KPA = 300;
const MID_V_MIN = 0.05;
const MID_V_MAX = 0.95;
const MID_P_MIN = 0.3;
const MID_P_MAX = 1.4;

const MINUS = '−';
const iso = (s: string) => `⁦${s}⁩`;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const signed = (v: number, digits = 1) => {
  const t = Math.abs(v).toFixed(digits);
  return Number(t) === 0 ? (0).toFixed(digits) : (v < 0 ? MINUS : '') + t;
};
const signedWithPlus = (v: number, digits = 1) => {
  const t = Math.abs(v).toFixed(digits);
  if (Number(t) === 0) return (0).toFixed(digits);
  return (v < 0 ? MINUS : '+') + t;
};

const ROUTE_COLOR: Record<RouteId, keyof Palette> = {
  isotherm: 'cold',
  'isobar-first': 'hot',
  'isochore-first': 'work',
  adiabat: 'entropy',
  custom: 'heat',
};

const ROUTE_CSS: Record<RouteId, string> = {
  isotherm: 'var(--cold)',
  'isobar-first': 'var(--hot)',
  'isochore-first': 'var(--work)',
  adiabat: 'var(--entropy)',
  custom: 'var(--heat)',
};

const TEXT = {
  en: {
    task: {
      'compare-routes': 'Compare at least two routes between A and B (isotherm, isobar first, isochore first). Why do W_on and Q change while ΔU stays 0?',
      'custom-path': 'Switch to the custom route and move waypoint C. Can you make |W_on| larger than 2000 J, or match the isotherm with a different shape?',
      adiabat: 'Select the adiabat from A to 20.0 L. Why does its pressure drop faster than the isotherm, and where does the work come from?',
      'first-law': 'Drag the trace slider along a route (or compare three routes) and watch W_on, ΔU, and Q accumulate in the ledger.',
    } satisfies Record<PvPathsTaskId, string>,
    label:
      'Live figure: quasistatic paths in the P–V plane for one mole of monatomic ideal gas from A = (10.0 L, 200 kPa) to B = (20.0 L, 100 kPa) or along the adiabat, paired with the accumulated energy ledger for W_on, ΔU and Q.',
    keys: 'Keys: up and down arrows switch the route, left and right arrows move along the path, Enter toggles showing all A to B routes.',
    routeGroup: 'route',
    route: {
      isotherm: 'isotherm',
      'isobar-first': 'isobar → isochore',
      'isochore-first': 'isochore → isobar',
      adiabat: 'adiabat',
      custom: 'custom (via C)',
    } satisfies Record<RouteId, string>,
    showAll: 'show all A→B routes',
    trace: 'trace along path',
    midV: 'waypoint volume V_C',
    midP: 'waypoint pressure P_C',
    xAxis: 'volume V (L)',
    yAxis: 'pressure P (kPa)',
    ledgerTitle: 'energy ledger (J)',
    isoRef: 'isotherm ref.',
    stateAt: 'state',
    vsIso: 'vs isotherm',
    sameIso: 'isothermal reference',
    customHint: 'drag C on the plot or use the sliders',
    describe: (route: string, w: number, du: number, q: number, pKpa: number, vL: number, tK: number) =>
      `${route}: W_on = ${signed(w)} J, ΔU = ${signed(du)} J, Q = ${signed(q)} J; state V = ${vL.toFixed(1)} L, P = ${pKpa.toFixed(1)} kPa, T = ${tK.toFixed(1)} K.`,
  },
  he: {
    task: {
      'compare-routes': `השוו לפחות שני מסלולים בין ${iso('A')} ל-${iso('B')} (איזותרמה, איזוברה ואז איזוכורה, או איזוכורה ואז איזוברה). מדוע ${iso('W_on')} ו-${iso('Q')} משתנים בעוד ${iso('ΔU')} נשאר ${iso('0')}?`,
      'custom-path': `עברו למסלול המותאם והזיזו את נקודת הביניים ${iso('C')}. האם אפשר להגיע ל-${iso('|W_on|')} גדול מ-${iso('2000 J')}, או לשחזר את עבודת האיזותרמה במסלול שונה?`,
      adiabat: `בחרו באדיאבטה מ-${iso('A')} אל ${iso('20.0 L')}. מדוע הלחץ בה יורד מהר יותר מבאיזותרמה, ומאין מגיעה העבודה?`,
      'first-law': `גררו את מחוון ההתקדמות לאורך מסלול (או השוו שלושה מסלולים) וצפו בהצטברות של ${iso('W_on')}, ${iso('ΔU')} ו-${iso('Q')} במאזן האנרגיה.`,
    } satisfies Record<PvPathsTaskId, string>,
    label: `איור חי: מסלולים כמו-סטטיים במישור ${iso('P–V')} עבור מול אחד של גז אידיאלי חד-אטומי מ-${iso('A = (10.0 L, 200 kPa)')} אל ${iso('B = (20.0 L, 100 kPa)')} או לאורך האדיאבטה, לצד מאזן האנרגיה המצטבר של ${iso('W_on')}, ${iso('ΔU')} ו-${iso('Q')}.`,
    keys: `במקלדת: מקשי החצים למעלה ולמטה מחליפים מסלול, מקשי החצים ימינה ושמאלה מזיזים את הנקודה לאורך המסלול, מקש Enter מציג או מסתיר את כל המסלולים מ-${iso('A')} ל-${iso('B')}.`,
    routeGroup: 'מסלול',
    route: {
      isotherm: 'איזותרמה',
      'isobar-first': 'איזוברה ← איזוכורה',
      'isochore-first': 'איזוכורה ← איזוברה',
      adiabat: 'אדיאבטה',
      custom: `מסלול מותאם (דרך ${iso('C')})`,
    } satisfies Record<RouteId, string>,
    showAll: `הצג את כל המסלולים מ-${iso('A')} ל-${iso('B')}`,
    trace: 'התקדמות לאורך המסלול',
    midV: `נפח נקודת הביניים ${iso('V_C')}`,
    midP: `לחץ נקודת הביניים ${iso('P_C')}`,
    xAxis: `נפח ${iso('V (L)')}`,
    yAxis: `לחץ ${iso('P (kPa)')}`,
    ledgerTitle: `מאזן אנרגיה (${iso('J')})`,
    isoRef: 'ייחוס איזותרמה',
    stateAt: 'מצב',
    vsIso: 'לעומת האיזותרמה',
    sameIso: 'מסלול הייחוס האיזותרמי',
    customHint: `גררו את ${iso('C')} על הגרף או השתמשו במחוונים`,
    describe: (route: string, w: number, du: number, q: number, pKpa: number, vL: number, tK: number) =>
      `${route}: ${iso(`W_on = ${signed(w)} J`)}, ${iso(`ΔU = ${signed(du)} J`)}, ${iso(`Q = ${signed(q)} J`)}; מצב ${iso(`V = ${vL.toFixed(1)} L`)}, ${iso(`P = ${pKpa.toFixed(1)} kPa`)}, ${iso(`T = ${tK.toFixed(1)} K`)}.`,
  },
} satisfies Record<Lang, unknown>;

interface RouteTrace {
  path: PvPath;
  cumLen: Float64Array;
  cumW: Float64Array;
  cumU: Float64Array;
  cumQ: Float64Array;
}

function buildTrace(path: PvPath): RouteTrace {
  const n = path.volumes.length;
  const cumLen = new Float64Array(n);
  const vScale = V_MAX_L - V_MIN_L;
  const pScale = P_MAX_KPA - P_MIN_KPA;
  for (let i = 1; i < n; i++) {
    const dv = ((path.volumes[i] - path.volumes[i - 1]) * 1e3) / vScale;
    const dp = ((path.pressures[i] - path.pressures[i - 1]) * 1e-3) / pScale;
    cumLen[i] = cumLen[i - 1] + Math.hypot(dv, dp);
  }
  return {
    path,
    cumLen,
    cumW: path.cumulativeWorkOnGas(),
    cumU: path.cumulativeInternalEnergyChange(DOF),
    cumQ: path.cumulativeHeatIntoGas(DOF),
  };
}

function sampleAt(rt: RouteTrace, s: number): { i: number; f: number; v: number; p: number; w: number; du: number; q: number } {
  const cum = rt.cumLen;
  const total = cum[cum.length - 1];
  const target = clamp(s, 0, 1) * total;
  let lo = 0;
  let hi = cum.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] <= target) lo = mid;
    else hi = mid;
  }
  const seg = cum[hi] - cum[lo];
  const f = seg > 0 ? clamp((target - cum[lo]) / seg, 0, 1) : 0;
  const lerp = (a: ArrayLike<number>) => a[lo] + (a[hi] - a[lo]) * f;
  return {
    i: lo,
    f,
    v: lerp(rt.path.volumes),
    p: lerp(rt.path.pressures),
    w: lerp(rt.cumW),
    du: lerp(rt.cumU),
    q: lerp(rt.cumQ),
  };
}

export default function PvPaths(props: PvPathsProps) {
  const L = TEXT[props.lang];
  const dir = props.lang === 'he' ? 'rtl' : 'ltr';
  const narrow = useNarrow();

  const base = {
    active: (props.active && ROUTE_LIST.includes(props.active) ? props.active : 'isobar-first') as RouteId,
    showAll: props.showAll ?? false,
    trace: clamp(props.trace ?? 1, 0, 1),
    midV: clamp(props.midV ?? 0.5, MID_V_MIN, MID_V_MAX),
    midP: clamp(props.midP ?? 1.15, MID_P_MIN, MID_P_MAX),
  };

  const [active, setActive] = useState<RouteId>(base.active);
  const [showAll, setShowAll] = useState(base.showAll);
  const [trace, setTrace] = useState(base.trace);
  const [midV, setMidV] = useState(base.midV);
  const [midP, setMidP] = useState(base.midP);
  const [live, setLive] = useState('');

  const pvPlotRef = useRef<Plot | null>(null);
  const draggingC = useRef(false);
  const seen = useRef({ routes: new Set<RouteId>([base.active]), customMoved: false });
  const tasks: TaskDef[] = (props.tasks ?? []).map((id) => ({ id, label: L.task[id] }));

  // Static routes computed once from src/physics/paths.ts
  const staticRoutes = useMemo(() => {
    return {
      isotherm: buildTrace(isothermalPath(N_A, T1, V1, V2, 257, 'isotherm')),
      'isobar-first': buildTrace(joinPaths([isobaricPath(P1, V1, V2, 129), isochoricPath(V2, P1, P2, 129)], 'isobar-first')),
      'isochore-first': buildTrace(joinPaths([isochoricPath(V1, P1, P2, 129), isobaricPath(P2, V1, V2, 129)], 'isochore-first')),
      adiabat: buildTrace(adiabaticPath(P1, V1, V2, GAMMA, 257, 'adiabat')),
    };
  }, []);

  const vC = V1 + midV * (V2 - V1);
  const pC = midP * P1;

  const customRoute = useMemo(() => {
    const vMid = V1 + midV * (V2 - V1);
    const pMid = midP * P1;
    return buildTrace(joinPaths([linearPath(V1, P1, vMid, pMid, 129), linearPath(vMid, pMid, V2, P2, 129)], 'custom'));
  }, [midV, midP]);

  const routeOf = (id: RouteId): RouteTrace => (id === 'custom' ? customRoute : staticRoutes[id]);

  useEffect(
    () =>
      subscribeSteps(props.id, (st) => {
        if (typeof st.active === 'string' && (ROUTE_LIST as string[]).includes(st.active)) setActive(st.active as RouteId);
        if (typeof st.showAll === 'boolean') setShowAll(st.showAll);
        if (typeof st.trace === 'number') setTrace(clamp(st.trace, 0, 1));
        if (typeof st.midV === 'number') setMidV(clamp(st.midV, MID_V_MIN, MID_V_MAX));
        if (typeof st.midP === 'number') setMidP(clamp(st.midP, MID_P_MIN, MID_P_MAX));
      }),
    [props.id],
  );

  const curTrace = routeOf(active);
  const cur = sampleAt(curTrace, trace);
  const curVL = cur.v * 1e3;
  const curPKpa = cur.p * 1e-3;
  const curTK = (cur.p * cur.v) / R_GAS;
  const wFinal = curTrace.cumW[curTrace.cumW.length - 1];
  const pctVsIso = ((Math.abs(wFinal) - Math.abs(W_ISO_EXACT)) / Math.abs(W_ISO_EXACT)) * 100;

  // Track task completion
  useEffect(() => {
    const s = seen.current;
    s.routes.add(active);
    if (active === 'custom' && (Math.abs(midV - base.midV) > 0.015 || Math.abs(midP - base.midP) > 0.015)) {
      s.customMoved = true;
    }
    const t = props.tasks;
    if (t?.includes('compare-routes')) {
      const abCount = AB_ROUTES.filter((r) => s.routes.has(r)).length;
      if (abCount >= 2) markTask(`${props.id}:compare-routes`);
    }
    if (t?.includes('custom-path') && s.customMoved) markTask(`${props.id}:custom-path`);
    if (t?.includes('adiabat') && active === 'adiabat') markTask(`${props.id}:adiabat`);
    if (t?.includes('first-law') && (trace < 0.9 || s.routes.size >= 3)) markTask(`${props.id}:first-law`);
    setLive(L.describe(L.route[active], cur.w, cur.du, cur.q, curPKpa, curVL, curTK));
  }, [active, trace, midV, midP]);

  const draw = ({ ctx, view: vw, palette: p }: FrameInfo) => {
    // ---- Left panel: P–V plane
    const pvRegion = narrow ? { x: 0, y: 0, w: vw.w, h: vw.h * 0.56 } : { x: 0, y: 0, w: vw.w * 0.58, h: vw.h };
    const pvBox = insetBox(pvRegion, narrow ? { l: 54, r: 16, t: 14, b: 42 } : { l: 56, r: 18, t: 16, b: 46 });
    const pvPlot = makePlot(
      pvBox,
      { min: V_MIN_L, max: V_MAX_L, ticks: [6, 10, 15, 20, 24], label: L.xAxis, format: (v) => String(v) },
      { min: P_MIN_KPA, max: P_MAX_KPA, ticks: [0, 50, 100, 150, 200, 250, 300], label: L.yAxis, format: (v) => String(v) },
    );
    pvPlotRef.current = pvPlot;
    drawAxes(ctx, pvPlot, p, { dir });

    // Reference 240.5 K isotherm across the full volume range
    drawCurve(ctx, pvPlot, (vL) => isothermalPressure(vL * 1e-3, N_A, T1) * 1e-3, {
      color: withAlpha(p.ink3, 0.75),
      width: 1.4,
      dash: [5, 4],
      samples: 180,
    });
    ctx.save();
    ctx.font = `11px ${p.fontUi}`;
    ctx.direction = 'ltr';
    ctx.fillStyle = p.ink2;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    const refP = isothermalPressure(23.5e-3, N_A, T1) * 1e-3;
    ctx.fillText(`${T1.toFixed(1)} K`, pvPlot.px(23.6), pvPlot.py(refP) - 4);
    ctx.restore();

    // Helper to stroke a route (either full or up to trace)
    const strokeRoute = (rt: RouteTrace, color: string, width: number, alpha: number, upTo = 1, dash: number[] = []) => {
      const samp = sampleAt(rt, upTo);
      const { volumes, pressures } = rt.path;
      ctx.save();
      ctx.beginPath();
      ctx.rect(pvBox.x, pvBox.y - 2, pvBox.w, pvBox.h + 4);
      ctx.clip();
      ctx.strokeStyle = color;
      ctx.globalAlpha = alpha;
      ctx.lineWidth = width;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.setLineDash(dash);
      ctx.beginPath();
      ctx.moveTo(pvPlot.px(volumes[0] * 1e3), pvPlot.py(pressures[0] * 1e-3));
      for (let k = 1; k <= samp.i; k++) {
        ctx.lineTo(pvPlot.px(volumes[k] * 1e3), pvPlot.py(pressures[k] * 1e-3));
      }
      ctx.lineTo(pvPlot.px(samp.v * 1e3), pvPlot.py(samp.p * 1e-3));
      ctx.stroke();
      ctx.restore();
    };

    // Draw background A→B routes when showAll is on
    if (showAll) {
      for (const r of AB_ROUTES) {
        if (r === active) continue;
        strokeRoute(routeOf(r), p[ROUTE_COLOR[r]] as string, 2.0, 0.42, 1);
      }
    }

    const activeColor = p[ROUTE_COLOR[active]] as string;

    // Shaded area under the traced segment of the active route
    if (trace > 0.001) {
      const samp = sampleAt(curTrace, trace);
      const { volumes, pressures } = curTrace.path;
      ctx.save();
      ctx.beginPath();
      ctx.rect(pvBox.x, pvBox.y, pvBox.w, pvBox.h);
      ctx.clip();
      ctx.fillStyle = withAlpha(activeColor, 0.2);
      ctx.beginPath();
      ctx.moveTo(pvPlot.px(volumes[0] * 1e3), pvPlot.py(0));
      ctx.lineTo(pvPlot.px(volumes[0] * 1e3), pvPlot.py(pressures[0] * 1e-3));
      for (let k = 1; k <= samp.i; k++) {
        ctx.lineTo(pvPlot.px(volumes[k] * 1e3), pvPlot.py(pressures[k] * 1e-3));
      }
      ctx.lineTo(pvPlot.px(samp.v * 1e3), pvPlot.py(samp.p * 1e-3));
      ctx.lineTo(pvPlot.px(samp.v * 1e3), pvPlot.py(0));
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Untraced remainder of active route (faint dashed) + traced part (bold)
    if (trace < 0.999) {
      strokeRoute(curTrace, activeColor, 2.0, 0.35, 1, [4, 4]);
    }
    strokeRoute(curTrace, activeColor, 3.4, 1, trace);

    // Direction chevrons along the active route
    const chevronStops = active === 'isotherm' || active === 'adiabat' ? [0.5] : [0.25, 0.75];
    for (const s of chevronStops) {
      if (s > trace) continue;
      const pA = sampleAt(curTrace, Math.max(0, s - 0.015));
      const pB = sampleAt(curTrace, Math.min(1, s + 0.015));
      const x1 = pvPlot.px(pA.v * 1e3);
      const y1 = pvPlot.py(pA.p * 1e-3);
      const x2 = pvPlot.px(pB.v * 1e3);
      const y2 = pvPlot.py(pB.p * 1e-3);
      const len = Math.hypot(x2 - x1, y2 - y1);
      if (len > 1) chevron(ctx, (x1 + x2) / 2, (y1 + y2) / 2, (x2 - x1) / len, (y2 - y1) / len, 6, activeColor);
    }

    // Endpoints A, B, and (for adiabat) B_ad
    const drawEndpoint = (vL: number, pKpa: number, label: string, dx: number, dy: number, color: string, faint = false) => {
      const sx = pvPlot.px(vL);
      const sy = pvPlot.py(pKpa);
      ctx.save();
      ctx.globalAlpha = faint ? 0.5 : 1;
      ctx.fillStyle = color;
      ctx.strokeStyle = p.paper;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(sx, sy, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.font = `600 12.5px ${p.fontUi}`;
      ctx.direction = 'ltr';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = withAlpha(p.paper, 0.9);
      ctx.strokeText(label, sx + dx, sy + dy);
      ctx.fillStyle = color;
      ctx.fillText(label, sx + dx, sy + dy);
      ctx.restore();
    };

    drawEndpoint(V1 * 1e3, P1 * 1e-3, 'A', -12, -12, p.ink);
    drawEndpoint(V2 * 1e3, P2 * 1e-3, 'B', 13, -10, p.ink, active === 'adiabat');
    if (active === 'adiabat') {
      const [vEnd, pEnd] = staticRoutes.adiabat.path.end;
      drawEndpoint(vEnd * 1e3, pEnd * 1e-3, 'B_ad', 18, 12, p.entropy);
    }

    // Draggable waypoint C when custom
    if (active === 'custom') {
      const cx = pvPlot.px(vC * 1e3);
      const cy = pvPlot.py(pC * 1e-3);
      ctx.save();
      ctx.fillStyle = p.paper;
      ctx.strokeStyle = activeColor;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(cx, cy, 6.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.font = `600 12.5px ${p.fontUi}`;
      ctx.direction = 'ltr';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = withAlpha(p.paper, 0.9);
      ctx.strokeText('C', cx, cy - 10);
      ctx.fillStyle = activeColor;
      ctx.fillText('C', cx, cy - 10);
      ctx.restore();
    }

    // Moving traced state dot
    ctx.save();
    ctx.fillStyle = activeColor;
    ctx.strokeStyle = p.paper;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(pvPlot.px(curVL), pvPlot.py(curPKpa), 6.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // ---- Right panel: Accumulated energy ledger bars (W_on, ΔU, Q)
    const rRegion = narrow
      ? { x: 0, y: vw.h * 0.56, w: vw.w, h: vw.h * 0.44 }
      : { x: vw.w * 0.58, y: 0, w: vw.w * 0.42, h: vw.h };
    const rBox = insetBox(rRegion, narrow ? { l: 54, r: 16, t: 24, b: 36 } : { l: 56, r: 16, t: 28, b: 46 });

    const maxNeeded = Math.max(2200, Math.abs(cur.w), Math.abs(cur.du), Math.abs(cur.q));
    const yLim = Math.ceil(maxNeeded / 500) * 500;
    const yTicks = niceTicks(-yLim, yLim, 5);
    const barPlot = makePlot(
      rBox,
      { min: 0, max: 3, ticks: [], label: undefined },
      { min: -yLim, max: yLim, ticks: yTicks, label: L.ledgerTitle, format: (v) => signed(v, 0) },
    );

    // Draw horizontal grid and y-axis manually for the bar chart (clean zero line, category x-labels)
    ctx.save();
    ctx.font = `11px ${p.fontUi}`;
    ctx.direction = 'ltr';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (const v of yTicks) {
      const sy = barPlot.py(v);
      ctx.strokeStyle = v === 0 ? p.ink2 : p.rule;
      ctx.lineWidth = v === 0 ? 1.5 : 1;
      ctx.beginPath();
      ctx.moveTo(rBox.x, sy);
      ctx.lineTo(rBox.x + rBox.w, sy);
      ctx.stroke();
      ctx.fillStyle = p.ink2;
      ctx.fillText(signed(v, 0), rBox.x - 6, sy);
    }
    // Left axis spine
    ctx.strokeStyle = p.ink2;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(rBox.x, rBox.y);
    ctx.lineTo(rBox.x, rBox.y + rBox.h);
    ctx.stroke();

    // Y-axis title
    ctx.save();
    ctx.font = `600 12px ${p.fontUi}`;
    ctx.fillStyle = p.ink;
    ctx.direction = dir;
    ctx.textAlign = 'center';
    ctx.translate(rBox.x - 42, rBox.y + rBox.h / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.textBaseline = 'top';
    ctx.fillText(L.ledgerTitle, 0, 0);
    ctx.restore();

    const bars: { key: string; label: string; value: number; color: string; ref?: number }[] = [
      { key: 'W', label: 'W_on', value: cur.w, color: p.cold, ref: W_ISO_EXACT },
      { key: 'U', label: 'ΔU', value: cur.du, color: p.work, ref: 0 },
      { key: 'Q', label: 'Q', value: cur.q, color: p.heat, ref: -W_ISO_EXACT },
    ];

    const y0 = barPlot.py(0);
    const barW = Math.min(46, (rBox.w / 3) * 0.56);

    bars.forEach((b, idx) => {
      const cx = barPlot.px(idx + 0.5);
      const yVal = barPlot.py(b.value);
      const top = Math.min(y0, yVal);
      const h = Math.abs(yVal - y0);

      // Hollow dashed reference rectangle for isothermal final value (W_on and Q)
      if (b.ref !== undefined && b.ref !== 0) {
        const yRef = barPlot.py(b.ref);
        const rTop = Math.min(y0, yRef);
        const rH = Math.abs(yRef - y0);
        ctx.save();
        ctx.strokeStyle = withAlpha(p.ink2, 0.75);
        ctx.lineWidth = 1.4;
        ctx.setLineDash([4, 3]);
        ctx.strokeRect(cx - barW / 2 - 3, rTop, barW + 6, rH);
        ctx.setLineDash([]);
        ctx.restore();
      }

      // Filled value bar
      if (h > 0.5) {
        ctx.fillStyle = withAlpha(b.color, 0.85);
        ctx.strokeStyle = b.color;
        ctx.lineWidth = 1.5;
        ctx.fillRect(cx - barW / 2, top, barW, h);
        ctx.strokeRect(cx - barW / 2, top, barW, h);
      } else {
        // Explicit zero bar marker so ΔU = 0 is clearly visible
        ctx.strokeStyle = b.color;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(cx - barW / 2, y0);
        ctx.lineTo(cx + barW / 2, y0);
        ctx.stroke();
      }

      // Value label near bar tip
      ctx.font = `600 11px ${p.fontUi}`;
      ctx.direction = 'ltr';
      ctx.textAlign = 'center';
      ctx.fillStyle = p.ink;
      const valText = `${signed(b.value, 0)} J`;
      if (b.value >= 0) {
        ctx.textBaseline = 'bottom';
        ctx.fillText(valText, cx, top - 4);
      } else {
        ctx.textBaseline = 'top';
        ctx.fillText(valText, cx, top + h + 4);
      }

      // Category label under plot box
      ctx.font = `600 12px ${p.fontUi}`;
      ctx.fillStyle = b.color;
      ctx.textBaseline = 'top';
      ctx.fillText(b.label, cx, rBox.y + rBox.h + 8);
    });

    // Subtle legend note for the dashed isothermal reference outline
    ctx.save();
    ctx.font = `10.5px ${p.fontUi}`;
    ctx.direction = dir;
    ctx.fillStyle = p.ink2;
    ctx.textAlign = dir === 'rtl' ? 'left' : 'right';
    ctx.textBaseline = 'bottom';
    const noteX = dir === 'rtl' ? rBox.x + 2 : rBox.x + rBox.w - 2;
    const refNums = `${signed(W_ISO_EXACT, 0)} / +${Math.abs(W_ISO_EXACT).toFixed(0)} J`;
    ctx.fillText(
      props.lang === 'he' ? `┄ ${L.isoRef} (${iso(refNums)})` : `┄ ${L.isoRef} (${refNums})`,
      noteX,
      rBox.y - 6,
    );
    ctx.restore();

    ctx.restore();
  };

  const { canvasRef, invalidate } = useFigureCanvas(draw, { worldWidth: 1, worldHeight: 1, animate: false });
  useEffect(invalidate, [active, showAll, trace, midV, midP, narrow, props.lang]);

  // Pointer drag on waypoint C when active === 'custom'
  const updateCFromPointer = (e: PointerEvent) => {
    const plot = pvPlotRef.current;
    if (!plot) return;
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const vL = V_MIN_L + ((sx - plot.box.x) / plot.box.w) * (V_MAX_L - V_MIN_L);
    const pKpa = P_MAX_KPA - ((sy - plot.box.y) / plot.box.h) * (P_MAX_KPA - P_MIN_KPA);
    const nextMidV = clamp((vL * 1e-3 - V1) / (V2 - V1), MID_V_MIN, MID_V_MAX);
    const nextMidP = clamp((pKpa * 1e3) / P1, MID_P_MIN, MID_P_MAX);
    setMidV(Number(nextMidV.toFixed(2)));
    setMidP(Number(nextMidP.toFixed(2)));
  };

  const onPointerDown = (e: PointerEvent) => {
    if (active !== 'custom') return;
    const plot = pvPlotRef.current;
    if (!plot) return;
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    if (sx < plot.box.x - 10 || sx > plot.box.x + plot.box.w + 10 || sy < plot.box.y - 10 || sy > plot.box.y + plot.box.h + 10) return;
    draggingC.current = true;
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    updateCFromPointer(e);
  };
  const onPointerMove = (e: PointerEvent) => {
    if (draggingC.current) updateCFromPointer(e);
  };
  const onPointerUp = () => {
    draggingC.current = false;
  };

  const onKeyDown = (e: KeyboardEvent) => {
    const idx = ROUTE_LIST.indexOf(active);
    if (e.key === 'ArrowUp') setActive(ROUTE_LIST[(idx + ROUTE_LIST.length - 1) % ROUTE_LIST.length]);
    else if (e.key === 'ArrowDown') setActive(ROUTE_LIST[(idx + 1) % ROUTE_LIST.length]);
    else if (e.key === 'ArrowRight') setTrace((t) => clamp(Number((t + 0.05).toFixed(2)), 0, 1));
    else if (e.key === 'ArrowLeft') setTrace((t) => clamp(Number((t - 0.05).toFixed(2)), 0, 1));
    else if (e.key === 'Enter') setShowAll((v) => !v);
    else return;
    e.preventDefault();
  };

  const swatch = (c: string) => (
    <span
      aria-hidden="true"
      style={{
        display: 'inline-block',
        width: '0.72em',
        height: '0.72em',
        borderRadius: '50%',
        background: c,
        marginInlineEnd: '0.35em',
        verticalAlign: 'middle',
      }}
    />
  );

  return (
    <SimShell
      fig={props.id}
      lang={props.lang}
      label={`${L.label} ${L.describe(L.route[active], cur.w, cur.du, cur.q, curPKpa, curVL, curTK)} ${L.keys}`}
      canvasRef={canvasRef}
      aspect={narrow ? 0.72 : 1.9}
      live={live}
      tasks={tasks}
      cursor={active === 'custom' ? 'grab' : 'default'}
      touchAction={active === 'custom' ? 'none' : 'pan-y'}
      onReset={() => {
        setActive(base.active);
        setShowAll(base.showAll);
        setTrace(base.trace);
        setMidV(base.midV);
        setMidP(base.midP);
      }}
      onKeyDown={onKeyDown}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      readout={
        <span class="gas-readout">
          <span style={{ fontWeight: 600 }}>
            {swatch(ROUTE_CSS[active])}
            {L.route[active]}
          </span>
          <span>
            <bdi class="ltr">
              W_on = <b class="q">{signed(cur.w, 1)}</b> J
            </bdi>
          </span>
          <span>
            <bdi class="ltr">
              ΔU = <b class="q">{signed(cur.du, 1)}</b> J
            </bdi>
          </span>
          <span>
            <bdi class="ltr">
              Q = <b class="q">{signed(cur.q, 1)}</b> J
            </bdi>
          </span>
          <span>
            {L.vsIso}:{' '}
            {active === 'isotherm' ? (
              <span>{L.sameIso}</span>
            ) : (
              <bdi class="ltr">
                ΔW_on = <b class="q">{signedWithPlus(wFinal - W_ISO_EXACT, 1)}</b> J (|W_on| {signedWithPlus(pctVsIso, 1)}%)
              </bdi>
            )}
          </span>
          <span>
            {L.stateAt}:{' '}
            <bdi class="ltr">
              V = <b class="q">{curVL.toFixed(1)}</b> L, P = <b class="q">{curPKpa.toFixed(1)}</b> kPa, T = <b class="q">{curTK.toFixed(1)}</b> K
            </bdi>
          </span>
          {active === 'custom' && <span class="gas-previous">{L.customHint}</span>}
        </span>
      }
      controls={
        <>
          <div class="group" role="group" aria-label={L.routeGroup}>
            {ROUTE_LIST.map((r) => (
              <Toggle key={r} label={L.route[r]} swatch={ROUTE_CSS[r]} on={active === r} onChange={() => setActive(r)} />
            ))}
            <Toggle label={L.showAll} on={showAll} onChange={setShowAll} />
          </div>
          <Slider label={L.trace} min={0} max={1} step={0.01} value={trace} format={(v) => `${Math.round(100 * v)}%`} onChange={setTrace} />
          {active === 'custom' && (
            <>
              <Slider
                label={L.midV}
                min={MID_V_MIN}
                max={MID_V_MAX}
                step={0.01}
                value={midV}
                format={(v) => `${((V1 + v * (V2 - V1)) * 1e3).toFixed(1)} L`}
                onChange={setMidV}
              />
              <Slider
                label={L.midP}
                min={MID_P_MIN}
                max={MID_P_MAX}
                step={0.01}
                value={midP}
                format={(v) => `${(v * P1 * 1e-3).toFixed(0)} kPa`}
                onChange={setMidP}
              />
            </>
          )}
        </>
      }
    />
  );
}
