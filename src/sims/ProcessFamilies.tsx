/**
 * The four named quasistatic process families and the unifying polytrope family P V^n = const
 * (lesson 6.1, figure fig-6-1a).
 *
 * Base state: 1 mol ideal gas (N = N_A), T_1 = 300 K, V_1 = 10.0 L (0.010 m^3),
 * P_1 = R T_1 / V_1 ≈ 249.43 kPa.
 *
 * Pure physics from src/physics/processes.ts.
 * Steps may set { family, showAll, dof, ratio, trace, polyN }.
 * Tasks: compare-families, change-dof, polytrope.
 */

import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Lang } from '~/i18n';
import {
  adiabatic,
  EquilibriumState,
  gammaFromDof,
  isobaric,
  isochoric,
  isothermal,
  N_A,
  polytropic,
  type ProcessResult,
} from '~/physics/processes';
import { markTask } from '~/progress/store';
import { subscribeSteps } from '~/ui/steps';
import { useFigureCanvas, type FrameInfo, type Palette } from './core/canvas';
import { chevron, withAlpha } from './core/ink';
import { drawAxes, insetBox, makePlot, niceTicks } from './core/plot';
import SimShell, { Slider, Toggle, type TaskDef } from './core/SimShell';
import { useNarrow } from './core/useNarrow';

export type FamilyId = 'isochoric' | 'isobaric' | 'isothermal' | 'adiabatic' | 'polytrope';
type NamedFamilyId = Exclude<FamilyId, 'polytrope'>;
export type ProcessFamiliesTaskId = 'compare-families' | 'change-dof' | 'polytrope';
export type Dof = 3 | 5 | 6;

export interface ProcessFamiliesProps {
  id: string;
  lang: Lang;
  family?: FamilyId;
  showAll?: boolean;
  dof?: Dof;
  ratio?: number;
  trace?: number;
  polyN?: number;
  tasks?: ProcessFamiliesTaskId[];
}

const FAMILY_LIST: FamilyId[] = ['isochoric', 'isobaric', 'isothermal', 'adiabatic', 'polytrope'];
const NAMED_FAMILIES: NamedFamilyId[] = ['isochoric', 'isobaric', 'isothermal', 'adiabatic'];
const isNamedFamily = (f: FamilyId): f is NamedFamilyId => f !== 'polytrope';
const DOF_LIST: Dof[] = [3, 5, 6];

const T1 = 300; // K
const V1 = 0.01; // 10.0 L [m^3]

const V_MIN_L = 4;
const V_MAX_L = 26;
const P_MIN_KPA = 0;
const P_MAX_KPA = 650;

const RATIO_MIN = 0.5;
const RATIO_MAX = 2.5;
const POLYN_MIN = 0;
const POLYN_MAX = 2.5;

const MINUS = '−';
const iso = (s: string) => `\u2066${s}\u2069`;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const signed = (v: number, digits = 1) => {
  const t = Math.abs(v).toFixed(digits);
  return Number(t) === 0 ? (0).toFixed(digits) : (v < 0 ? MINUS : '') + t;
};
const isDof = (v: unknown): v is Dof => v === 3 || v === 5 || v === 6;

const FAMILY_COLOR: Record<FamilyId, keyof Palette> = {
  isochoric: 'hot',
  isobaric: 'heat',
  isothermal: 'cold',
  adiabatic: 'entropy',
  polytrope: 'work',
};

const FAMILY_CSS: Record<FamilyId, string> = {
  isochoric: 'var(--hot)',
  isobaric: 'var(--heat)',
  isothermal: 'var(--cold)',
  adiabatic: 'var(--entropy)',
  polytrope: 'var(--work)',
};

const TEXT = {
  en: {
    task: {
      'compare-families':
        'Compare at least three named families (or show all four). Which bar in the energy ledger vanishes for isochoric, isothermal, and adiabatic processes?',
      'change-dof':
        'Switch the degrees of freedom from f = 3 to f = 5 or f = 6. How do γ, the adiabat slope, and ΔU change?',
      polytrope:
        'Select polytrope and sweep n from 0 past 1 and γ. Watch it pass continuously through isobaric, isothermal, and adiabatic limits.',
    } satisfies Record<ProcessFamiliesTaskId, string>,
    label:
      'Live figure: the four named quasistatic process families (isochoric, isobaric, isothermal, adiabatic) and the general polytrope P V^n = const for 1 mol of ideal gas starting at 300 K and 10.0 L, paired with the energy ledger for W_on, Q and ΔU.',
    keys: 'Keys: up and down arrows switch the process family, left and right arrows move trace along the path, Enter toggles showing all four named families.',
    familyGroup: 'process family',
    optionsGroup: 'overlay and degrees of freedom',
    family: {
      isochoric: 'isochoric',
      isobaric: 'isobaric',
      isothermal: 'isothermal',
      adiabatic: 'adiabatic',
      polytrope: 'polytrope',
    } satisfies Record<FamilyId, string>,
    showAll: 'show all 4 families',
    ratioP: 'pressure ratio P_2 / P_1',
    ratioV: 'volume ratio V_2 / V_1',
    trace: 'trace along path',
    polyN: 'polytropic index n',
    xAxis: 'volume V (L)',
    yAxis: 'pressure P (kPa)',
    ledgerTitle: 'energy ledger (kJ)',
    zeroNote: {
      isochoric: 'W_on = 0',
      isothermal: 'ΔU = 0',
      adiabatic: 'Q = 0',
    } as Partial<Record<FamilyId, string>>,
    aboveScale: 'above 650 kPa',
    describe: (fam: string, t2: number, p2: number, w: number, q: number, du: number, gOrN: string) =>
      `${fam}: T_2 = ${t2.toFixed(1)} K, P_2 = ${p2.toFixed(1)} kPa, W_on = ${signed(w)} J, Q = ${signed(q)} J, ΔU = ${signed(du)} J, ${gOrN}.`,
  },
  he: {
    task: {
      'compare-families': `השוו לפחות שלוש משפחות מוגדרות (או הציגו את ארבעתן). איזו עמודה במאזן האנרגיה מתאפסת בתהליך איזוכורי, איזותרמי ואדיאבטי?`,
      'change-dof': `שנו את מספר דרגות החופש מ-${iso('f = 3')} אל ${iso('f = 5')} או ${iso('f = 6')}. כיצד משתנים ${iso('γ')}, תלילות האדיאבטה ו-${iso('ΔU')}?`,
      polytrope: `בחרו בתהליך פוליטרופי והזיזו את ${iso('n')} מ-${iso('0')} דרך ${iso('1')} ו-${iso('γ')}. צפו במעבר הרציף דרך הגבולות האיזוברי, האיזותרמי והאדיאבטי.`,
    } satisfies Record<ProcessFamiliesTaskId, string>,
    label: `איור חי: ארבע משפחות התהליכים הכמו-סטטיים (איזוכורי, איזוברי, איזותרמי, אדיאבטי) והתהליך הפוליטרופי ${iso('P V^n = const')} עבור מול אחד של גז אידיאלי המתחיל ב-${iso('300 K')} וב-${iso('10.0 L')}, לצד מאזן האנרגיה של ${iso('W_on')}, ${iso('Q')} ו-${iso('ΔU')}.`,
    keys: `במקלדת: מקשי החצים למעלה ולמטה מחליפים משפחת תהליך, מקשי החצים ימינה ושמאלה מזיזים את הנקודה לאורך המסלול, מקש Enter מציג או מסתיר את ארבע המשפחות.`,
    familyGroup: 'משפחת תהליך',
    optionsGroup: 'תצוגת השוואה ודרגות חופש',
    family: {
      isochoric: 'איזוכורי',
      isobaric: 'איזוברי',
      isothermal: 'איזותרמי',
      adiabatic: 'אדיאבטי',
      polytrope: 'פוליטרופי',
    } satisfies Record<FamilyId, string>,
    showAll: `הצג את כל ${iso('4')} המשפחות`,
    ratioP: `יחס לחצים ${iso('P_2 / P_1')}`,
    ratioV: `יחס נפחים ${iso('V_2 / V_1')}`,
    trace: 'התקדמות לאורך המסלול',
    polyN: `מעריך פוליטרופי ${iso('n')}`,
    xAxis: `נפח ${iso('V (L)')}`,
    yAxis: `לחץ ${iso('P (kPa)')}`,
    ledgerTitle: `מאזן אנרגיה (${iso('kJ')})`,
    zeroNote: {
      isochoric: 'W_on = 0',
      isothermal: 'ΔU = 0',
      adiabatic: 'Q = 0',
    } as Partial<Record<FamilyId, string>>,
    aboveScale: `מעל ${iso('650 kPa')}`,
    describe: (fam: string, t2: number, p2: number, w: number, q: number, du: number, gOrN: string) =>
      `${fam}: ${iso(`T_2 = ${t2.toFixed(1)} K`)}, ${iso(`P_2 = ${p2.toFixed(1)} kPa`)}, ${iso(`W_on = ${signed(w)} J`)}, ${iso(`Q = ${signed(q)} J`)}, ${iso(`ΔU = ${signed(du)} J`)}, ${iso(gOrN)}.`,
  },
} satisfies Record<Lang, unknown>;

function computeProcess(start: EquilibriumState, family: FamilyId, ratio: number, polyN: number): ProcessResult {
  if (family === 'isochoric') return isochoric(start, ratio * start.pressure, 129);
  const vEnd = ratio * start.volume;
  if (family === 'isobaric') return isobaric(start, vEnd, 129);
  if (family === 'isothermal') return isothermal(start, vEnd, 257);
  if (family === 'adiabatic') return adiabatic(start, vEnd, 257);
  return polytropic(start, vEnd, polyN, 257);
}

function computePartial(start: EquilibriumState, family: FamilyId, ratio: number, polyN: number, trace: number): ProcessResult {
  const s = clamp(trace, 0, 1);
  const rCur = 1 + s * (ratio - 1);
  return computeProcess(start, family, rCur, polyN);
}

export default function ProcessFamilies(props: ProcessFamiliesProps) {
  const L = TEXT[props.lang];
  const dir = props.lang === 'he' ? 'rtl' : 'ltr';
  const narrow = useNarrow();

  const base = {
    family: (props.family && FAMILY_LIST.includes(props.family) ? props.family : 'isothermal') as FamilyId,
    showAll: props.showAll ?? false,
    dof: (isDof(props.dof) ? props.dof : 3) as Dof,
    ratio: clamp(props.ratio ?? 2.0, RATIO_MIN, RATIO_MAX),
    trace: clamp(props.trace ?? 1, 0, 1),
    polyN: clamp(props.polyN ?? 1.3, POLYN_MIN, POLYN_MAX),
  };

  const [family, setFamily] = useState<FamilyId>(base.family);
  const [showAll, setShowAll] = useState<boolean>(base.showAll);
  const [dof, setDof] = useState<Dof>(base.dof);
  const [ratio, setRatio] = useState<number>(base.ratio);
  const [trace, setTrace] = useState<number>(base.trace);
  const [polyN, setPolyN] = useState<number>(base.polyN);
  const [live, setLive] = useState('');

  const seen = useRef({
    named: new Set<NamedFamilyId>(isNamedFamily(base.family) ? [base.family] : []),
    toggledShowAll: false,
    polyMoved: false,
  });

  const tasks: TaskDef[] = (props.tasks ?? []).map((id) => ({ id, label: L.task[id] }));

  useEffect(
    () =>
      subscribeSteps(props.id, (st) => {
        if (typeof st.family === 'string' && (FAMILY_LIST as string[]).includes(st.family)) setFamily(st.family as FamilyId);
        if (typeof st.showAll === 'boolean') setShowAll(st.showAll);
        if (isDof(st.dof)) setDof(st.dof);
        if (typeof st.ratio === 'number' && Number.isFinite(st.ratio)) setRatio(clamp(st.ratio, RATIO_MIN, RATIO_MAX));
        if (typeof st.trace === 'number' && Number.isFinite(st.trace)) setTrace(clamp(st.trace, 0, 1));
        if (typeof st.polyN === 'number' && Number.isFinite(st.polyN)) setPolyN(clamp(st.polyN, POLYN_MIN, POLYN_MAX));
      }),
    [props.id],
  );

  const start = useMemo(() => EquilibriumState.fromTemperature(N_A, T1, V1, dof), [dof]);
  const gamma = gammaFromDof(dof);

  const namedResults = useMemo(() => {
    return {
      isochoric: computeProcess(start, 'isochoric', ratio, polyN),
      isobaric: computeProcess(start, 'isobaric', ratio, polyN),
      isothermal: computeProcess(start, 'isothermal', ratio, polyN),
      adiabatic: computeProcess(start, 'adiabatic', ratio, polyN),
    };
  }, [start, ratio]);

  const activeFull = useMemo(() => {
    if (family === 'polytrope') return computeProcess(start, 'polytrope', ratio, polyN);
    return namedResults[family];
  }, [start, family, ratio, polyN, namedResults]);

  const activeCur = useMemo(
    () => computePartial(start, family, ratio, polyN, trace),
    [start, family, ratio, polyN, trace],
  );

  const curT = activeCur.end.temperature;
  const curPKpa = activeCur.end.pressure * 1e-3;
  const curVL = activeCur.end.volume * 1e3;
  const curW = activeCur.workOnGas;
  const curQ = activeCur.heat;
  const curDU = activeCur.internalEnergyChange;

  useEffect(() => {
    const s = seen.current;
    if (isNamedFamily(family)) s.named.add(family);
    if (showAll !== base.showAll && showAll) s.toggledShowAll = true;
    if (family === 'polytrope' && Math.abs(polyN - base.polyN) >= 0.05) s.polyMoved = true;

    const t = props.tasks;
    if (t?.includes('compare-families') && (s.named.size >= 3 || s.toggledShowAll)) {
      markTask(`${props.id}:compare-families`);
    }
    if (t?.includes('change-dof') && dof !== 3) {
      markTask(`${props.id}:change-dof`);
    }
    if (t?.includes('polytrope') && family === 'polytrope' && s.polyMoved) {
      markTask(`${props.id}:polytrope`);
    }

    const gOrN = family === 'polytrope' ? `n = ${polyN.toFixed(2)}` : `γ = ${gamma.toFixed(3)}`;
    setLive(L.describe(L.family[family], curT, curPKpa, curW, curQ, curDU, gOrN));
  }, [family, showAll, dof, ratio, trace, polyN]);

  const draw = ({ ctx, view: vw, palette: p }: FrameInfo) => {
    // ---- Left panel: P–V plane
    const pvRegion = narrow ? { x: 0, y: 0, w: vw.w, h: vw.h * 0.56 } : { x: 0, y: 0, w: vw.w * 0.58, h: vw.h };
    const pvBox = insetBox(pvRegion, narrow ? { l: 54, r: 16, t: 16, b: 42 } : { l: 58, r: 18, t: 18, b: 46 });
    const pvPlot = makePlot(
      pvBox,
      { min: V_MIN_L, max: V_MAX_L, ticks: [5, 10, 15, 20, 25], label: L.xAxis, format: (v) => String(v) },
      { min: P_MIN_KPA, max: P_MAX_KPA, ticks: [0, 100, 200, 300, 400, 500, 600], label: L.yAxis, format: (v) => String(v) },
    );
    drawAxes(ctx, pvPlot, p, { dir });

    const strokeResult = (
      res: ProcessResult,
      color: string,
      width: number,
      alpha: number,
      upTo = 1,
      dash: number[] = [],
    ) => {
      const path = res.quasistaticPath;
      const { volumes, pressures } = path;
      const last = volumes.length - 1;
      const pos = clamp(upTo, 0, 1) * last;
      const i = Math.min(last - 1, Math.floor(pos));
      const f = pos - i;
      const vEnd = volumes[i] + (volumes[i + 1] - volumes[i]) * f;
      const pEnd = pressures[i] + (pressures[i + 1] - pressures[i]) * f;

      ctx.save();
      ctx.beginPath();
      ctx.rect(pvBox.x, pvBox.y, pvBox.w, pvBox.h);
      ctx.clip();
      ctx.strokeStyle = color;
      ctx.globalAlpha = alpha;
      ctx.lineWidth = width;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.setLineDash(dash);
      ctx.beginPath();
      ctx.moveTo(pvPlot.px(volumes[0] * 1e3), pvPlot.py(pressures[0] * 1e-3));
      for (let k = 1; k <= i; k++) {
        ctx.lineTo(pvPlot.px(volumes[k] * 1e3), pvPlot.py(pressures[k] * 1e-3));
      }
      ctx.lineTo(pvPlot.px(vEnd * 1e3), pvPlot.py(pEnd * 1e-3));
      ctx.stroke();
      ctx.restore();
    };

    // Polytrope references: lightly draw isotherm (n = 1) and adiabat (n = γ)
    if (family === 'polytrope') {
      strokeResult(namedResults.isothermal, p.cold, 1.6, 0.52, 1, [5, 4]);
      strokeResult(namedResults.adiabatic, p.entropy, 1.6, 0.52, 1, [5, 4]);

      const labelRef = (res: ProcessResult, text: string, color: string, dy: number) => {
        const vL = res.end.volume * 1e3;
        const pK = res.end.pressure * 1e-3;
        if (pK > P_MAX_KPA - 12 || pK < P_MIN_KPA + 8) return;
        ctx.save();
        ctx.font = `600 10.5px ${p.fontUi}`;
        ctx.direction = 'ltr';
        ctx.fillStyle = withAlpha(color, 0.9);
        ctx.textAlign = ratio >= 1 ? 'left' : 'right';
        ctx.textBaseline = 'middle';
        ctx.lineWidth = 3;
        ctx.strokeStyle = withAlpha(p.paper, 0.9);
        const sx = clamp(pvPlot.px(vL) + (ratio >= 1 ? 6 : -6), pvBox.x + 28, pvBox.x + pvBox.w - 32);
        const sy = clamp(pvPlot.py(pK) + dy, pvBox.y + 12, pvBox.y + pvBox.h - 12);
        ctx.strokeText(text, sx, sy);
        ctx.fillText(text, sx, sy);
        ctx.restore();
      };
      labelRef(namedResults.isothermal, 'n = 1', p.cold, -6);
      labelRef(namedResults.adiabatic, `n = γ (${gamma.toFixed(2)})`, p.entropy, 8);
    }

    // Show all 4 named families when showAll is enabled
    if (showAll) {
      for (const fam of NAMED_FAMILIES) {
        if (fam === family) continue;
        const col = p[FAMILY_COLOR[fam]] as string;
        const res = namedResults[fam];
        strokeResult(res, col, 2.0, 0.48, 1);
        const pEndK = res.end.pressure * 1e-3;
        const vEndL = res.end.volume * 1e3;
        if (pEndK <= P_MAX_KPA && pEndK >= P_MIN_KPA) {
          ctx.save();
          ctx.globalAlpha = 0.6;
          ctx.fillStyle = col;
          ctx.strokeStyle = p.paper;
          ctx.lineWidth = 1.3;
          ctx.beginPath();
          ctx.arc(pvPlot.px(vEndL), pvPlot.py(pEndK), 3.6, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }
      }
    }

    const activeColor = p[FAMILY_COLOR[family]] as string;

    // Shaded work area beneath the traced active curve (nonzero only when V changes)
    if (family !== 'isochoric' && trace > 0.001 && Math.abs(ratio - 1) > 1e-4) {
      const path = activeFull.quasistaticPath;
      const { volumes, pressures } = path;
      const last = volumes.length - 1;
      const pos = trace * last;
      const i = Math.min(last - 1, Math.floor(pos));
      const f = pos - i;
      const vNow = volumes[i] + (volumes[i + 1] - volumes[i]) * f;
      const pNow = pressures[i] + (pressures[i + 1] - pressures[i]) * f;

      ctx.save();
      ctx.beginPath();
      ctx.rect(pvBox.x, pvBox.y, pvBox.w, pvBox.h);
      ctx.clip();
      ctx.fillStyle = withAlpha(activeColor, 0.2);
      ctx.beginPath();
      ctx.moveTo(pvPlot.px(volumes[0] * 1e3), pvPlot.py(0));
      ctx.lineTo(pvPlot.px(volumes[0] * 1e3), pvPlot.py(pressures[0] * 1e-3));
      for (let k = 1; k <= i; k++) {
        ctx.lineTo(pvPlot.px(volumes[k] * 1e3), pvPlot.py(pressures[k] * 1e-3));
      }
      ctx.lineTo(pvPlot.px(vNow * 1e3), pvPlot.py(pNow * 1e-3));
      ctx.lineTo(pvPlot.px(vNow * 1e3), pvPlot.py(0));
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Untraced remainder (faint dashed) + traced active curve (bold)
    if (trace < 0.999) {
      strokeResult(activeFull, activeColor, 2.0, 0.35, 1, [4, 4]);
    }
    strokeResult(activeFull, activeColor, 3.4, 1, trace);

    // Direction chevron at midpoint of traced curve
    if (trace >= 0.5 && Math.abs(ratio - 1) > 0.03) {
      const path = activeFull.quasistaticPath;
      const last = path.volumes.length - 1;
      const iA = Math.max(0, Math.floor(0.47 * last));
      const iB = Math.min(last, Math.ceil(0.53 * last));
      const pA = path.pressures[iA] * 1e-3;
      const pB = path.pressures[iB] * 1e-3;
      if (pA <= P_MAX_KPA && pB <= P_MAX_KPA) {
        const x1 = pvPlot.px(path.volumes[iA] * 1e3);
        const y1 = pvPlot.py(pA);
        const x2 = pvPlot.px(path.volumes[iB] * 1e3);
        const y2 = pvPlot.py(pB);
        const len = Math.hypot(x2 - x1, y2 - y1);
        if (len > 1) chevron(ctx, (x1 + x2) / 2, (y1 + y2) / 2, (x2 - x1) / len, (y2 - y1) / len, 6, activeColor);
      }
    }

    // Start state dot (1)
    const drawDot = (vL: number, pKpa: number, label: string, dx: number, dy: number, color: string, r = 4.6) => {
      const sx = pvPlot.px(vL);
      const sy = pvPlot.py(pKpa);
      ctx.save();
      ctx.fillStyle = color;
      ctx.strokeStyle = p.paper;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.font = `600 12px ${p.fontUi}`;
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

    const startPKpa = start.pressure * 1e-3;
    drawDot(V1 * 1e3, startPKpa, '1', -12, -11, p.ink, 4.6);

    // Moving traced state dot (2)
    if (curPKpa <= P_MAX_KPA) {
      const offX = family === 'isochoric' ? 14 : ratio >= 1 ? 12 : -12;
      const offY = family === 'isochoric' ? (ratio >= 1 ? -10 : 12) : -11;
      drawDot(curVL, curPKpa, trace > 0.98 ? '2' : '', offX, offY, activeColor, 6.2);
    } else {
      // Off-scale indicator at top of plot box when strong adiabatic/polytropic compression exceeds 650 kPa
      const sx = clamp(pvPlot.px(curVL), pvBox.x + 12, pvBox.x + pvBox.w - 12);
      ctx.save();
      ctx.fillStyle = activeColor;
      ctx.beginPath();
      ctx.moveTo(sx, pvBox.y + 2);
      ctx.lineTo(sx - 5, pvBox.y + 11);
      ctx.lineTo(sx + 5, pvBox.y + 11);
      ctx.closePath();
      ctx.fill();
      ctx.font = `600 10.5px ${p.fontUi}`;
      ctx.direction = dir;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(L.aboveScale, sx + 8, pvBox.y + 2);
      ctx.restore();
    }

    // ---- Right panel: 3-bar energy ledger (W_on, Q, ΔU in kJ)
    const rRegion = narrow
      ? { x: 0, y: vw.h * 0.56, w: vw.w, h: vw.h * 0.44 }
      : { x: vw.w * 0.58, y: 0, w: vw.w * 0.42, h: vw.h };
    const rBox = insetBox(rRegion, narrow ? { l: 54, r: 16, t: 26, b: 36 } : { l: 56, r: 16, t: 28, b: 46 });

    const wKJ = curW * 1e-3;
    const qKJ = curQ * 1e-3;
    const duKJ = curDU * 1e-3;

    // Scale against the full end-state values so bars grow smoothly as trace moves 0 -> 1
    const fullMax = Math.max(
      Math.abs(activeFull.workOnGas) * 1e-3,
      Math.abs(activeFull.heat) * 1e-3,
      Math.abs(activeFull.internalEnergyChange) * 1e-3,
    );
    const maxNeeded = Math.max(4, fullMax * 1.18, Math.abs(wKJ) * 1.18, Math.abs(qKJ) * 1.18, Math.abs(duKJ) * 1.18);
    const yLim = Math.ceil(maxNeeded / 2) * 2;
    const yTicks = niceTicks(-yLim, yLim, 5);

    const barPlot = makePlot(
      rBox,
      { min: 0, max: 3, ticks: [], label: undefined },
      { min: -yLim, max: yLim, ticks: yTicks, label: L.ledgerTitle, format: (v) => signed(v, 0) },
    );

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

    const bars: { key: string; label: string; value: number; color: string; isZeroLaw: boolean }[] = [
      { key: 'W', label: 'W_on', value: wKJ, color: p.cold, isZeroLaw: family === 'isochoric' },
      { key: 'Q', label: 'Q', value: qKJ, color: p.heat, isZeroLaw: family === 'adiabatic' },
      { key: 'U', label: 'ΔU', value: duKJ, color: p.work, isZeroLaw: family === 'isothermal' },
    ];

    const y0 = barPlot.py(0);
    const barW = Math.min(46, (rBox.w / 3) * 0.56);

    bars.forEach((b, idx) => {
      const cx = barPlot.px(idx + 0.5);
      const yVal = barPlot.py(b.value);
      const top = Math.min(y0, yVal);
      const h = Math.abs(yVal - y0);

      if (h > 0.6 && !b.isZeroLaw) {
        ctx.fillStyle = withAlpha(b.color, 0.85);
        ctx.strokeStyle = b.color;
        ctx.lineWidth = 1.5;
        ctx.fillRect(cx - barW / 2, top, barW, h);
        ctx.strokeRect(cx - barW / 2, top, barW, h);
      } else {
        // Explicit bold zero bar marker so the vanishing term is unmistakable
        ctx.strokeStyle = b.color;
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.moveTo(cx - barW / 2 - 2, y0);
        ctx.lineTo(cx + barW / 2 + 2, y0);
        ctx.stroke();
      }

      // Numeric label near bar tip (kJ)
      ctx.font = `600 11px ${p.fontUi}`;
      ctx.direction = 'ltr';
      ctx.textAlign = 'center';
      ctx.fillStyle = b.isZeroLaw ? b.color : p.ink;
      const valText = b.isZeroLaw ? '0 kJ' : `${signed(b.value, 2)} kJ`;
      if (b.value >= 0) {
        ctx.textBaseline = 'bottom';
        ctx.fillText(valText, cx, top - 5);
      } else {
        ctx.textBaseline = 'top';
        ctx.fillText(valText, cx, top + h + 5);
      }

      // Category label under plot box
      ctx.font = `600 12px ${p.fontUi}`;
      ctx.fillStyle = b.color;
      ctx.textBaseline = 'top';
      ctx.fillText(b.label, cx, rBox.y + rBox.h + 8);
    });

    // Subtle header badge showing the family identity (e.g. "Q = 0", "f = 3, γ = 1.67")
    const zNote = L.zeroNote[family];
    const hdrText = zNote
      ? `${zNote}  ·  f = ${dof}, γ = ${gamma.toFixed(2)}`
      : family === 'polytrope'
        ? `P V^n = const  (n = ${polyN.toFixed(2)})`
        : `f = ${dof}, γ = ${gamma.toFixed(2)}`;
    ctx.font = `600 11px ${p.fontUi}`;
    ctx.direction = 'ltr';
    ctx.fillStyle = p.ink2;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillText(hdrText, rBox.x + rBox.w, rBox.y - 6);

    ctx.restore();
  };

  const { canvasRef, invalidate } = useFigureCanvas(draw, { worldWidth: 1, worldHeight: 1, animate: false });
  useEffect(invalidate, [family, showAll, dof, ratio, trace, polyN, narrow, props.lang]);

  const onKeyDown = (e: KeyboardEvent) => {
    const idx = FAMILY_LIST.indexOf(family);
    if (e.key === 'ArrowUp') setFamily(FAMILY_LIST[(idx + FAMILY_LIST.length - 1) % FAMILY_LIST.length]);
    else if (e.key === 'ArrowDown') setFamily(FAMILY_LIST[(idx + 1) % FAMILY_LIST.length]);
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

  const gOrNDesc = family === 'polytrope' ? `n = ${polyN.toFixed(2)}` : `γ = ${gamma.toFixed(3)}`;

  return (
    <SimShell
      fig={props.id}
      lang={props.lang}
      label={`${L.label} ${L.describe(L.family[family], curT, curPKpa, curW, curQ, curDU, gOrNDesc)} ${L.keys}`}
      canvasRef={canvasRef}
      aspect={narrow ? 0.72 : 1.9}
      live={live}
      tasks={tasks}
      onReset={() => {
        setFamily(base.family);
        setShowAll(base.showAll);
        setDof(base.dof);
        setRatio(base.ratio);
        setTrace(base.trace);
        setPolyN(base.polyN);
      }}
      onKeyDown={onKeyDown}
      readout={
        <span class="gas-readout">
          <span style={{ fontWeight: 600 }}>
            {swatch(FAMILY_CSS[family])}
            {L.family[family]}
          </span>
          <span>
            <bdi class="ltr">
              T_2 = <b class="q">{curT.toFixed(1)}</b> K
            </bdi>
          </span>
          <span>
            <bdi class="ltr">
              P_2 = <b class="q">{curPKpa.toFixed(1)}</b> kPa
            </bdi>
          </span>
          <span>
            <bdi class="ltr">
              W_on = <b class="q">{signed(curW, 1)}</b> J
            </bdi>
          </span>
          <span>
            <bdi class="ltr">
              Q = <b class="q">{signed(curQ, 1)}</b> J
            </bdi>
          </span>
          <span>
            <bdi class="ltr">
              ΔU = <b class="q">{signed(curDU, 1)}</b> J
            </bdi>
          </span>
          <span>
            <bdi class="ltr">
              {family === 'polytrope' ? (
                <>
                  n = <b class="q">{polyN.toFixed(2)}</b>
                </>
              ) : (
                <>
                  γ = <b class="q">{gamma.toFixed(3)}</b>
                </>
              )}
            </bdi>
          </span>
        </span>
      }
      controls={
        <>
          <div class="group" role="group" aria-label={L.familyGroup}>
            {FAMILY_LIST.map((f) => (
              <Toggle key={f} label={L.family[f]} swatch={FAMILY_CSS[f]} on={family === f} onChange={() => setFamily(f)} />
            ))}
          </div>
          <div class="group" role="group" aria-label={L.optionsGroup}>
            <Toggle label={L.showAll} on={showAll} onChange={setShowAll} />
            <span class="sep" aria-hidden="true" />
            {DOF_LIST.map((f) => (
              <Toggle key={f} label={<bdi class="ltr">f = {f}</bdi>} on={dof === f} onChange={() => setDof(f)} />
            ))}
          </div>
          <Slider
            label={family === 'isochoric' ? L.ratioP : L.ratioV}
            min={RATIO_MIN}
            max={RATIO_MAX}
            step={0.05}
            value={ratio}
            format={(v) =>
              family === 'isochoric'
                ? `${v.toFixed(2)}× (${(v * start.pressure * 1e-3).toFixed(0)} kPa)`
                : `${v.toFixed(2)}× (${(v * V1 * 1e3).toFixed(1)} L)`
            }
            onChange={setRatio}
          />
          <Slider label={L.trace} min={0} max={1} step={0.01} value={trace} format={(v) => `${Math.round(100 * v)}%`} onChange={setTrace} />
          {family === 'polytrope' && (
            <Slider
              label={L.polyN}
              min={POLYN_MIN}
              max={POLYN_MAX}
              step={0.01}
              value={polyN}
              format={(v) => v.toFixed(2)}
              onChange={setPolyN}
            />
          )}
        </>
      }
    />
  );
}
