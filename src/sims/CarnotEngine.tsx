/**
 * Carnot engine, reversed Carnot refrigerator / heat pump, and idealised Otto cycle
 * (lesson 7.1, figure fig-7-1a). Computed live from src/physics/engines.ts.
 *
 * Left panel: P–V plane tracing the four quasistatic strokes with direction chevrons, colour-coded
 * by stroke type (hot isotherm, cold isotherm, adiabats, isochores) and shaded enclosed work area.
 * Right panel: three-bar energy ledger (Q_h, W_out / W_in, Q_c in kJ) accumulating up to `trace`
 * so the reader sees W_out overshoot during adiabatic expansion and return it on compression.
 *
 * Steps may set { cycle, tHot, tCold, ratio, dof, trace }.
 * Tasks: verify-invariance, reverse-cycle, compare-otto.
 */

import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Lang } from '~/i18n';
import {
  carnotCycle,
  carnotEfficiency,
  copHeatPump,
  copRefrigerator,
  gammaFromDof,
  heatCapacityConstantVolume,
  K_B,
  logMeanTemperature,
  N_A,
  ottoCycle,
  ottoEfficiency,
  reversedCarnotCycle,
  type CycleResult,
} from '~/physics/engines';
import { markTask } from '~/progress/store';
import { subscribeSteps } from '~/ui/steps';
import { useFigureCanvas, type FrameInfo, type Palette } from './core/canvas';
import { chevron, withAlpha } from './core/ink';
import { drawAxes, insetBox, makePlot, niceTicks } from './core/plot';
import SimShell, { Slider, Toggle, type TaskDef } from './core/SimShell';
import { useNarrow } from './core/useNarrow';

export type EngineCycleId = 'carnot' | 'refrigerator' | 'otto';
export type CarnotEngineTaskId = 'verify-invariance' | 'reverse-cycle' | 'compare-otto';

export interface CarnotEngineProps {
  id: string;
  lang: Lang;
  cycle?: EngineCycleId;
  tHot?: number;
  tCold?: number;
  ratio?: number;
  dof?: 3 | 5 | 6;
  trace?: number;
  tasks?: CarnotEngineTaskId[];
}

const CYCLE_LIST: EngineCycleId[] = ['carnot', 'refrigerator', 'otto'];
const DOF_LIST: readonly (3 | 5 | 6)[] = [3, 5, 6];

const V_START = 0.01; // 10.0 L [m^3]
const OTTO_T1 = 300; // K
const OTTO_T3 = 2000; // K
const N_POINTS = 129;

const T_HOT_MIN = 400;
const T_HOT_MAX = 900;
const T_COLD_MIN = 200;
const T_COLD_MAX = 450;
const MIN_SPAN = 50;

const CARNOT_RATIO_MIN = 1.3;
const CARNOT_RATIO_MAX = 5.0;
const OTTO_RATIO_MIN = 4;
const OTTO_RATIO_MAX = 14;

const MINUS = '−';
const iso = (s: string) => `⁦${s}⁩`;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const signed = (v: number, digits = 2) => {
  const t = Math.abs(v).toFixed(digits);
  return Number(t) === 0 ? (0).toFixed(digits) : (v < 0 ? MINUS : '') + t;
};

function validDof(v: unknown): 3 | 5 | 6 {
  return v === 3 || v === 5 || v === 6 ? v : 3;
}

function clampTemps(rawHot: number, rawCold: number): [number, number] {
  let tCold = clamp(Math.round(rawCold / 10) * 10, T_COLD_MIN, T_COLD_MAX);
  let tHot = clamp(Math.round(rawHot / 10) * 10, T_HOT_MIN, T_HOT_MAX);
  if (tHot < tCold + MIN_SPAN) {
    if (tCold + MIN_SPAN <= T_HOT_MAX) tHot = tCold + MIN_SPAN;
    else tCold = tHot - MIN_SPAN;
  }
  return [tHot, tCold];
}

const CYCLE_SWATCH: Record<EngineCycleId, string> = {
  carnot: 'var(--hot)',
  refrigerator: 'var(--cold)',
  otto: 'var(--heat)',
};

const TEXT = {
  en: {
    task: {
      'verify-invariance':
        'In the Carnot cycle, change the degrees of freedom f or the expansion ratio r. The enclosed area and Q_h change, yet η stays equal to η_Carnot.',
      'reverse-cycle':
        'Switch to the reversed Carnot refrigerator and notice the counter-clockwise traversal, W_in > 0, and COP_pump = COP_fridge + 1.',
      'compare-otto':
        'Switch to the Otto cycle and compare η_Otto against η_Carnot(T_1, T_3) and the log-mean intake and exhaust temperatures.',
    } satisfies Record<CarnotEngineTaskId, string>,
    label:
      'Live figure: P–V diagram and three-bar energy ledger for a Carnot engine, a reversed Carnot refrigerator and heat pump, and an idealised Otto cycle.',
    keys: 'Keys: up and down arrows switch the cycle, left and right arrows trace around the four strokes, Enter cycles the degrees of freedom f.',
    cycleGroup: 'cycle',
    dofGroup: 'degrees of freedom f',
    cycle: {
      carnot: 'Carnot engine',
      refrigerator: 'refrigerator (reversed)',
      otto: 'Otto cycle',
    } satisfies Record<EngineCycleId, string>,
    tHot: 'hot reservoir T_h',
    tCold: 'cold reservoir T_c',
    ratioCarnot: 'isothermal expansion ratio r',
    ratioOtto: 'compression ratio r',
    trace: 'trace around cycle',
    xAxisV: 'volume V (L)',
    yAxisPKpa: 'pressure P (kPa)',
    yAxisPMpa: 'pressure P (MPa)',
    ledgerTitle: 'energy ledger (kJ)',
    fullTarget: 'full cycle',
    strokeLabel: {
      hotIso: 'hot isotherm',
      coldIso: 'cold isotherm',
      adiabat: 'adiabat',
      ignition: 'ignition',
      exhaust: 'exhaust',
    },
    describeCarnot: (eta: number, qh: number, w: number, qc: number, sgen: number) =>
      `Carnot engine: η = ${eta.toFixed(4)}, Q_h = ${qh.toFixed(2)} kJ, W_out = ${w.toFixed(2)} kJ, Q_c = ${qc.toFixed(2)} kJ, S_gen = ${sgen.toFixed(3)} J/K.`,
    describeFridge: (copF: number, copP: number, qc: number, win: number, qh: number) =>
      `Reversed Carnot refrigerator: COP_fridge = ${copF.toFixed(2)}, COP_pump = ${copP.toFixed(2)}, Q_c = ${qc.toFixed(2)} kJ, W_in = ${win.toFixed(2)} kJ, Q_h = ${qh.toFixed(2)} kJ.`,
    describeOtto: (eta: number, etaC: number, tin: number, tout: number, w: number, qin: number) =>
      `Otto cycle: η_Otto = ${eta.toFixed(3)}, η_Carnot(T_1, T_3) = ${etaC.toFixed(3)}, T_in^avg = ${tin.toFixed(1)} K, T_out^avg = ${tout.toFixed(1)} K, W_out = ${w.toFixed(2)} kJ, Q_in = ${qin.toFixed(2)} kJ.`,
  },
  he: {
    task: {
      'verify-invariance': `במחזור קרנו, שנו את מספר דרגות החופש ${iso('f')} או את יחס ההתפשטות ${iso('r')}. השטח הכלוא ו-${iso('Q_h')} משתנים, אך הנצילות ${iso('η')} נשארת שווה לנצילות קרנו ${iso('η_Carnot')}.`,
      'reverse-cycle': `עברו למקרר (מחזור קרנו הפוך) וצפו במעבר נגד כיוון השעון, ב-${iso('W_in > 0')} ובקשר ${iso('COP_pump = COP_fridge + 1')}.`,
      'compare-otto': `עברו למחזור אוטו והשוו את ${iso('η_Otto')} לנצילות קרנו ${iso('η_Carnot(T_1, T_3)')} ולטמפרטורות הממוצעות הלוגריתמיות בכניסה ובפליטה.`,
    } satisfies Record<CarnotEngineTaskId, string>,
    label: `איור חי: דיאגרמת ${iso('P–V')} ומאזן אנרגיה בן שלוש עמודות עבור מחזור קרנו, מקרר ומשאבת חום (קרנו הפוך) ומחזור אוטו אידיאלי.`,
    keys: `במקלדת: מקשי החצים למעלה ולמטה מחליפים מחזור, מקשי החצים ימינה ושמאלה עוקבים לאורך ארבעת השלבים, ומקש Enter מחליף את דרגות החופש ${iso('f')}.`,
    cycleGroup: 'מחזור',
    dofGroup: `דרגות חופש ${iso('f')}`,
    cycle: {
      carnot: 'מחזור קרנו',
      refrigerator: 'מקרר (קרנו הפוך)',
      otto: 'מחזור אוטו',
    } satisfies Record<EngineCycleId, string>,
    tHot: `מאגר חם ${iso('T_h')}`,
    tCold: `מאגר קר ${iso('T_c')}`,
    ratioCarnot: `יחס התפשטות איזותרמי ${iso('r')}`,
    ratioOtto: `יחס דחיסה ${iso('r')}`,
    trace: 'התקדמות לאורך המחזור',
    xAxisV: `נפח ${iso('V (L)')}`,
    yAxisPKpa: `לחץ ${iso('P (kPa)')}`,
    yAxisPMpa: `לחץ ${iso('P (MPa)')}`,
    ledgerTitle: `מאזן אנרגיה (${iso('kJ')})`,
    fullTarget: 'מחזור מלא',
    strokeLabel: {
      hotIso: 'איזותרמה חמה',
      coldIso: 'איזותרמה קרה',
      adiabat: 'אדיאבטה',
      ignition: 'הצתה',
      exhaust: 'פליטה',
    },
    describeCarnot: (eta: number, qh: number, w: number, qc: number, sgen: number) =>
      `מחזור קרנו: נצילות ${iso(`η = ${eta.toFixed(4)}`)}, ${iso(`Q_h = ${qh.toFixed(2)} kJ`)}, ${iso(`W_out = ${w.toFixed(2)} kJ`)}, ${iso(`Q_c = ${qc.toFixed(2)} kJ`)}, ${iso(`S_gen = ${sgen.toFixed(3)} J/K`)}.`,
    describeFridge: (copF: number, copP: number, qc: number, win: number, qh: number) =>
      `מקרר קרנו הפוך: מקדם ביצועים ${iso(`COP_fridge = ${copF.toFixed(2)}`)}, ${iso(`COP_pump = ${copP.toFixed(2)}`)}, ${iso(`Q_c = ${qc.toFixed(2)} kJ`)}, ${iso(`W_in = ${win.toFixed(2)} kJ`)}, ${iso(`Q_h = ${qh.toFixed(2)} kJ`)}.`,
    describeOtto: (eta: number, etaC: number, tin: number, tout: number, w: number, qin: number) =>
      `מחזור אוטו: נצילות ${iso(`η_Otto = ${eta.toFixed(3)}`)}, נצילות קרנו ${iso(`η_Carnot(T_1, T_3) = ${etaC.toFixed(3)}`)}, ${iso(`T_in^avg = ${tin.toFixed(1)} K`)}, ${iso(`T_out^avg = ${tout.toFixed(1)} K`)}, ${iso(`W_out = ${w.toFixed(2)} kJ`)}, ${iso(`Q_in = ${qin.toFixed(2)} kJ`)}.`,
  },
} satisfies Record<Lang, unknown>;

type StrokeKind = 'hot-iso' | 'cold-iso' | 'adiabat' | 'isochore-in' | 'isochore-out';

function classifyStroke(cycle: EngineCycleId, index: number): StrokeKind {
  if (cycle === 'carnot') {
    return (['hot-iso', 'adiabat', 'cold-iso', 'adiabat'] as const)[index];
  }
  if (cycle === 'refrigerator') {
    // reversedCarnotCycle order: rev-compression (adiabat), rev-coldIso (cold-iso), rev-expansion (adiabat), rev-hotIso (hot-iso)
    return (['adiabat', 'cold-iso', 'adiabat', 'hot-iso'] as const)[index];
  }
  // ottoCycle order: compression (adiabat), ignition (isochore-in), power (adiabat), exhaust (isochore-out)
  return (['adiabat', 'isochore-in', 'adiabat', 'isochore-out'] as const)[index];
}

function strokeColor(kind: StrokeKind, p: Palette): string {
  switch (kind) {
    case 'hot-iso':
      return p.hot;
    case 'cold-iso':
      return p.cold;
    case 'adiabat':
      return p.ink2;
    case 'isochore-in':
      return p.heat;
    case 'isochore-out':
      return p.work;
  }
}

interface TracedState {
  strokeIndex: number;
  localU: number;
  v: number;
  p: number;
  /** Accumulated positive heat into hot/intake side [J] (Q_h for carnot, Q_h rejected for fridge, Q_in for otto) */
  qHotMag: number;
  /** Accumulated work [J]: W_out for carnot/otto, W_in for refrigerator */
  workVal: number;
  /** Accumulated cold/exhaust heat magnitude [J] (Q_c for carnot/fridge, Q_out for otto) */
  qColdMag: number;
}

function evaluateTrace(cyc: CycleResult, cycle: EngineCycleId, dof: number, trace: number): TracedState {
  const s = clamp(trace, 0, 1);
  const gamma = gammaFromDof(dof);
  const totalStrokes = cyc.strokes.length; // 4
  const exactPos = s * totalStrokes;
  const activeIdx = s >= 1 ? totalStrokes - 1 : Math.min(totalStrokes - 1, Math.floor(exactPos));
  const localU = s >= 1 ? 1 : exactPos - activeIdx;

  let qHotMag = 0;
  let qColdMag = 0;
  let wOnAcc = 0;

  const accumulate = (idx: number, u: number): [number, number] => {
    const stroke = cyc.strokes[idx];
    const proc = stroke.process;
    const path = proc.quasistaticPath;
    const n = path.volumes.length;
    const fIdx = clamp(u, 0, 1) * (n - 1);
    const lo = Math.min(n - 2, Math.floor(fIdx));
    const frac = fIdx - lo;
    const v = path.volumes[lo] + (path.volumes[lo + 1] - path.volumes[lo]) * frac;
    const p = path.pressures[lo] + (path.pressures[lo + 1] - path.pressures[lo]) * frac;

    let dwOn = 0;
    let dq = 0;
    const kind = classifyStroke(cycle, idx);

    if (u >= 1) {
      dwOn = proc.workOnGas;
      dq = proc.heat;
    } else if (u > 0) {
      if (kind === 'hot-iso' || kind === 'cold-iso') {
        const temp = proc.start.temperature;
        dq = proc.start.nParticles * K_B * temp * Math.log(v / proc.start.volume);
        dwOn = -dq;
      } else if (kind === 'adiabat') {
        dwOn = (p * v - proc.start.pressure * proc.start.volume) / (gamma - 1);
        dq = 0;
      } else {
        // isochore: W_on = 0, Q = ΔU linear in P
        dwOn = 0;
        dq = u * proc.heat;
      }
    }

    wOnAcc += dwOn;
    if (cycle === 'refrigerator') {
      // In refrigerator: cold isotherm absorbs Q_c (dq > 0), hot isotherm rejects Q_h (dq < 0)
      if (kind === 'cold-iso') qColdMag += dq;
      else if (kind === 'hot-iso') qHotMag += -dq;
    } else {
      // In carnot / otto: hot/ignition absorbs (dq > 0), cold/exhaust rejects (dq < 0)
      if (dq > 0) qHotMag += dq;
      else if (dq < 0) qColdMag += -dq;
    }

    return [v, p];
  };

  let curV = cyc.strokes[0].process.start.volume;
  let curP = cyc.strokes[0].process.start.pressure;
  for (let i = 0; i < totalStrokes; i++) {
    if (i < activeIdx) {
      accumulate(i, 1);
    } else if (i === activeIdx) {
      [curV, curP] = accumulate(i, localU);
    }
  }

  return {
    strokeIndex: activeIdx,
    localU,
    v: curV,
    p: curP,
    qHotMag,
    workVal: cycle === 'refrigerator' ? wOnAcc : -wOnAcc,
    qColdMag,
  };
}

export default function CarnotEngine(props: CarnotEngineProps) {
  const L = TEXT[props.lang];
  const dir = props.lang === 'he' ? 'rtl' : 'ltr';
  const narrow = useNarrow();

  const initialCycle: EngineCycleId =
    props.cycle && CYCLE_LIST.includes(props.cycle) ? props.cycle : 'carnot';
  const [initHot, initCold] = clampTemps(props.tHot ?? 600, props.tCold ?? 300);
  const initCarnotRatio =
    initialCycle === 'otto'
      ? 2.5
      : clamp(props.ratio ?? 2.5, CARNOT_RATIO_MIN, CARNOT_RATIO_MAX);
  const initOttoRatio =
    initialCycle === 'otto'
      ? clamp(props.ratio ?? 8, OTTO_RATIO_MIN, OTTO_RATIO_MAX)
      : props.ratio !== undefined && props.ratio >= OTTO_RATIO_MIN
        ? clamp(props.ratio, OTTO_RATIO_MIN, OTTO_RATIO_MAX)
        : 8;

  const base = {
    cycle: initialCycle,
    tHot: initHot,
    tCold: initCold,
    carnotRatio: initCarnotRatio,
    ottoRatio: initOttoRatio,
    dof: validDof(props.dof),
    trace: clamp(props.trace ?? 1, 0, 1),
  };

  const [cycle, setCycle] = useState<EngineCycleId>(base.cycle);
  const [tHot, setTHot] = useState(base.tHot);
  const [tCold, setTCold] = useState(base.tCold);
  const [carnotRatio, setCarnotRatio] = useState(base.carnotRatio);
  const [ottoRatio, setOttoRatio] = useState(base.ottoRatio);
  const [dof, setDof] = useState<3 | 5 | 6>(base.dof);
  const [trace, setTrace] = useState(base.trace);
  const [live, setLive] = useState('');

  const cycleRef = useRef(cycle);
  cycleRef.current = cycle;
  const tempsRef = useRef({ tHot, tCold });
  tempsRef.current = { tHot, tCold };

  const seen = useRef({
    invarianceChecked: false,
    visitedFridge: base.cycle === 'refrigerator',
    visitedOtto: base.cycle === 'otto',
  });

  const tasks: TaskDef[] = (props.tasks ?? []).map((id) => ({ id, label: L.task[id] }));

  useEffect(
    () =>
      subscribeSteps(props.id, (st) => {
        let nextCycle = cycleRef.current;
        if (typeof st.cycle === 'string' && (CYCLE_LIST as string[]).includes(st.cycle)) {
          nextCycle = st.cycle as EngineCycleId;
          setCycle(nextCycle);
        }
        if (typeof st.tHot === 'number' || typeof st.tCold === 'number') {
          const [nh, nc] = clampTemps(
            typeof st.tHot === 'number' ? st.tHot : tempsRef.current.tHot,
            typeof st.tCold === 'number' ? st.tCold : tempsRef.current.tCold,
          );
          setTHot(nh);
          setTCold(nc);
        }
        if (typeof st.ratio === 'number' && Number.isFinite(st.ratio)) {
          if (nextCycle === 'otto') {
            setOttoRatio(clamp(st.ratio, OTTO_RATIO_MIN, OTTO_RATIO_MAX));
          } else {
            setCarnotRatio(clamp(st.ratio, CARNOT_RATIO_MIN, CARNOT_RATIO_MAX));
          }
        }
        if (st.dof === 3 || st.dof === 5 || st.dof === 6) {
          setDof(st.dof);
        }
        if (typeof st.trace === 'number' && Number.isFinite(st.trace)) {
          setTrace(clamp(st.trace, 0, 1));
        }
      }),
    [props.id],
  );

  const activeRatio = cycle === 'otto' ? ottoRatio : carnotRatio;

  const model = useMemo(() => {
    if (cycle === 'carnot') {
      const cyc = carnotCycle(N_A, tHot, tCold, V_START, carnotRatio, dof, N_POINTS);
      return {
        cyc,
        eta: cyc.efficiency,
        etaCarnot: carnotEfficiency(tHot, tCold),
        copFridge: copRefrigerator(tHot, tCold),
        copPump: copHeatPump(tHot, tCold),
        tInAvg: tHot,
        tOutAvg: tCold,
        qHotKj: cyc.heatAbsorbed / 1e3,
        qColdKj: cyc.heatRejected / 1e3,
        workKj: cyc.workOutput / 1e3,
        sGen: cyc.entropyProduced,
      };
    }
    if (cycle === 'refrigerator') {
      const cyc = reversedCarnotCycle(N_A, tHot, tCold, V_START, carnotRatio, dof, N_POINTS);
      return {
        cyc,
        eta: 0,
        etaCarnot: carnotEfficiency(tHot, tCold),
        copFridge: copRefrigerator(tHot, tCold),
        copPump: copHeatPump(tHot, tCold),
        tInAvg: tHot,
        tOutAvg: tCold,
        qHotKj: cyc.heatRejected / 1e3,
        qColdKj: cyc.heatAbsorbed / 1e3,
        workKj: -cyc.workOutput / 1e3, // W_in > 0
        sGen: cyc.entropyProduced,
      };
    }
    // Otto cycle: T_1 = 300 K, T_3 = 2000 K, V_max = 0.01 m^3
    const gamma = gammaFromDof(dof);
    const cv = heatCapacityConstantVolume(N_A, dof);
    const t2 = OTTO_T1 * ottoRatio ** (gamma - 1);
    const heatInput = cv * (OTTO_T3 - t2);
    const cyc = ottoCycle(N_A, OTTO_T1, V_START, ottoRatio, heatInput, dof, N_POINTS);
    const t1 = cyc.strokes[0].process.start.temperature;
    const t2Exact = cyc.strokes[0].process.end.temperature;
    const t3 = cyc.strokes[1].process.end.temperature;
    const t4 = cyc.strokes[2].process.end.temperature;
    return {
      cyc,
      eta: ottoEfficiency(ottoRatio, gamma),
      etaCarnot: carnotEfficiency(t3, t1),
      copFridge: 0,
      copPump: 0,
      tInAvg: logMeanTemperature(t2Exact, t3),
      tOutAvg: logMeanTemperature(t4, t1),
      qHotKj: cyc.heatAbsorbed / 1e3,
      qColdKj: cyc.heatRejected / 1e3,
      workKj: cyc.workOutput / 1e3,
      sGen: 0,
    };
  }, [cycle, tHot, tCold, carnotRatio, ottoRatio, dof]);

  const traced = useMemo(() => evaluateTrace(model.cyc, cycle, dof, trace), [model.cyc, cycle, dof, trace]);

  // Maximum magnitude encountered across the whole trace so the ledger y-axis stays rock-steady while dragging `trace`
  const ledgerMaxKj = useMemo(() => {
    let peak = Math.max(Math.abs(model.qHotKj), Math.abs(model.workKj), Math.abs(model.qColdKj), 0.5);
    for (let k = 1; k <= 4; k++) {
      const st = evaluateTrace(model.cyc, cycle, dof, k / 4);
      peak = Math.max(peak, Math.abs(st.qHotMag) / 1e3, Math.abs(st.workVal) / 1e3, Math.abs(st.qColdMag) / 1e3);
    }
    return peak;
  }, [model.cyc, model.qHotKj, model.workKj, model.qColdKj, cycle, dof]);

  // Task completion and ARIA live summary
  useEffect(() => {
    const s = seen.current;
    if (cycle === 'carnot' && (dof !== base.dof || Math.abs(carnotRatio - base.carnotRatio) > 0.05)) {
      s.invarianceChecked = true;
    }
    if (cycle === 'refrigerator') s.visitedFridge = true;
    if (cycle === 'otto') s.visitedOtto = true;

    const t = props.tasks;
    if (t?.includes('verify-invariance') && s.invarianceChecked) markTask(`${props.id}:verify-invariance`);
    if (t?.includes('reverse-cycle') && s.visitedFridge) markTask(`${props.id}:reverse-cycle`);
    if (t?.includes('compare-otto') && s.visitedOtto) markTask(`${props.id}:compare-otto`);

    if (cycle === 'carnot') {
      setLive(L.describeCarnot(model.eta, model.qHotKj, model.workKj, model.qColdKj, model.sGen));
    } else if (cycle === 'refrigerator') {
      setLive(L.describeFridge(model.copFridge, model.copPump, model.qColdKj, model.workKj, model.qHotKj));
    } else {
      setLive(L.describeOtto(model.eta, model.etaCarnot, model.tInAvg, model.tOutAvg, model.workKj, model.qHotKj));
    }
  }, [cycle, tHot, tCold, carnotRatio, ottoRatio, dof, props.lang]);

  const draw = ({ ctx, view: vw, palette: p }: FrameInfo) => {
    const { cyc } = model;

    // ---- Left panel: P–V plane
    const pvRegion = narrow
      ? { x: 0, y: 0, w: vw.w, h: vw.h * 0.56 }
      : { x: 0, y: 0, w: vw.w * 0.58, h: vw.h };
    const pvBox = insetBox(pvRegion, narrow ? { l: 56, r: 16, t: 16, b: 42 } : { l: 58, r: 18, t: 18, b: 46 });

    // Compute data bounds across all 4 strokes
    let vMax = 0;
    let pMax = 0;
    for (const st of cyc.strokes) {
      const path = st.process.quasistaticPath;
      for (let i = 0; i < path.volumes.length; i++) {
        if (path.volumes[i] > vMax) vMax = path.volumes[i];
        if (path.pressures[i] > pMax) pMax = path.pressures[i];
      }
    }
    const useMpa = pMax >= 2e6;
    const pScale = useMpa ? 1e-6 : 1e-3;
    const vLim = vMax * 1e3 * 1.1;
    const pLim = pMax * pScale * 1.12;
    const vTicks = niceTicks(0, vLim, 5);
    const pTicks = niceTicks(0, pLim, 5);

    const pvPlot = makePlot(
      pvBox,
      {
        min: 0,
        max: vLim,
        ticks: vTicks,
        label: L.xAxisV,
        format: (v) => (v >= 100 || Number.isInteger(v) ? String(Math.round(v)) : v.toFixed(1)),
      },
      {
        min: 0,
        max: pLim,
        ticks: pTicks,
        label: useMpa ? L.yAxisPMpa : L.yAxisPKpa,
        format: (v) => (Number.isInteger(v) ? String(v) : v.toFixed(1)),
      },
    );
    drawAxes(ctx, pvPlot, p, { dir });

    // Build closed loop screen polygon for shading
    const traceFullLoopPath = () => {
      ctx.beginPath();
      let first = true;
      for (const st of cyc.strokes) {
        const path = st.process.quasistaticPath;
        for (let i = 0; i < path.volumes.length; i++) {
          const sx = pvPlot.px(path.volumes[i] * 1e3);
          const sy = pvPlot.py(path.pressures[i] * pScale);
          if (first) {
            ctx.moveTo(sx, sy);
            first = false;
          } else {
            ctx.lineTo(sx, sy);
          }
        }
      }
      ctx.closePath();
    };

    ctx.save();
    ctx.beginPath();
    ctx.rect(pvBox.x, pvBox.y, pvBox.w, pvBox.h);
    ctx.clip();

    const fillBase = cycle === 'refrigerator' ? p.cold : p.work;

    if (trace >= 0.99) {
      // Shaded enclosed work area
      ctx.fillStyle = withAlpha(fillBase, 0.17);
      traceFullLoopPath();
      ctx.fill();
    } else {
      // Faint ghost of enclosed area + active stroke shading under curve
      ctx.fillStyle = withAlpha(fillBase, 0.06);
      traceFullLoopPath();
      ctx.fill();

      const activeStroke = cyc.strokes[traced.strokeIndex];
      const activeKind = classifyStroke(cycle, traced.strokeIndex);
      const activePath = activeStroke.process.quasistaticPath;
      if (traced.localU > 0.005 && activeKind !== 'isochore-in' && activeKind !== 'isochore-out') {
        const n = activePath.volumes.length;
        const endIdx = Math.floor(traced.localU * (n - 1));
        ctx.fillStyle = withAlpha(strokeColor(activeKind, p), 0.16);
        ctx.beginPath();
        ctx.moveTo(pvPlot.px(activePath.volumes[0] * 1e3), pvPlot.py(0));
        for (let i = 0; i <= endIdx; i++) {
          ctx.lineTo(pvPlot.px(activePath.volumes[i] * 1e3), pvPlot.py(activePath.pressures[i] * pScale));
        }
        ctx.lineTo(pvPlot.px(traced.v * 1e3), pvPlot.py(traced.p * pScale));
        ctx.lineTo(pvPlot.px(traced.v * 1e3), pvPlot.py(0));
        ctx.closePath();
        ctx.fill();
      }
    }

    // Draw strokes: faint dashed untraced guide + bold traced portion
    const drawStroke = (idx: number, upTo: number, width: number, alpha: number, dash: number[] = []) => {
      const path = cyc.strokes[idx].process.quasistaticPath;
      const kind = classifyStroke(cycle, idx);
      const n = path.volumes.length;
      const fIdx = clamp(upTo, 0, 1) * (n - 1);
      const lo = Math.min(n - 2, Math.floor(fIdx));
      const frac = fIdx - lo;
      const endV = path.volumes[lo] + (path.volumes[lo + 1] - path.volumes[lo]) * frac;
      const endP = path.pressures[lo] + (path.pressures[lo + 1] - path.pressures[lo]) * frac;

      ctx.save();
      ctx.strokeStyle = strokeColor(kind, p);
      ctx.globalAlpha = alpha;
      ctx.lineWidth = width;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.setLineDash(dash);
      ctx.beginPath();
      ctx.moveTo(pvPlot.px(path.volumes[0] * 1e3), pvPlot.py(path.pressures[0] * pScale));
      for (let i = 1; i <= lo; i++) {
        ctx.lineTo(pvPlot.px(path.volumes[i] * 1e3), pvPlot.py(path.pressures[i] * pScale));
      }
      ctx.lineTo(pvPlot.px(endV * 1e3), pvPlot.py(endP * pScale));
      ctx.stroke();
      ctx.restore();
    };

    for (let i = 0; i < 4; i++) {
      if (trace < 0.999) {
        drawStroke(i, 1, 1.7, 0.3, [4, 4]);
      }
      if (i < traced.strokeIndex || trace >= 0.999) {
        drawStroke(i, 1, 3.0, 1);
      } else if (i === traced.strokeIndex && traced.localU > 0.001) {
        drawStroke(i, traced.localU, 3.0, 1);
      }

      // Direction chevron at midpoint of each traced stroke
      const completed = trace >= 0.999 || i < traced.strokeIndex || (i === traced.strokeIndex && traced.localU >= 0.52);
      if (completed) {
        const path = cyc.strokes[i].process.quasistaticPath;
        const n = path.volumes.length;
        const mid = Math.floor(n / 2);
        const i0 = Math.max(0, mid - 2);
        const i1 = Math.min(n - 1, mid + 2);
        const x0 = pvPlot.px(path.volumes[i0] * 1e3);
        const y0 = pvPlot.py(path.pressures[i0] * pScale);
        const x1 = pvPlot.px(path.volumes[i1] * 1e3);
        const y1 = pvPlot.py(path.pressures[i1] * pScale);
        const len = Math.hypot(x1 - x0, y1 - y0);
        if (len > 2) {
          chevron(ctx, (x0 + x1) / 2, (y0 + y1) / 2, (x1 - x0) / len, (y1 - y0) / len, 6, strokeColor(classifyStroke(cycle, i), p));
        }
      }
    }

    // Corner equilibrium dots (1, 2, 3, 4)
    for (let i = 0; i < 4; i++) {
      const st = cyc.strokes[i].process.start;
      const sx = pvPlot.px(st.volume * 1e3);
      const sy = pvPlot.py(st.pressure * pScale);
      ctx.fillStyle = p.ink;
      ctx.strokeStyle = p.paper;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(sx, sy, 3.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Moving state dot when tracing
    if (trace < 0.999) {
      const dotColor = strokeColor(classifyStroke(cycle, traced.strokeIndex), p);
      ctx.fillStyle = dotColor;
      ctx.strokeStyle = p.paper;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(pvPlot.px(traced.v * 1e3), pvPlot.py(traced.p * pScale), 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    ctx.restore();

    // Compact legend in top-right of P–V plot
    ctx.save();
    ctx.font = `600 10.5px ${p.fontUi}`;
    ctx.textBaseline = 'middle';
    const legendItems =
      cycle === 'otto'
        ? [
            { label: L.strokeLabel.ignition, color: p.heat },
            { label: L.strokeLabel.exhaust, color: p.work },
            { label: L.strokeLabel.adiabat, color: p.ink2 },
          ]
        : [
            { label: L.strokeLabel.hotIso, color: p.hot },
            { label: L.strokeLabel.coldIso, color: p.cold },
            { label: L.strokeLabel.adiabat, color: p.ink2 },
          ];
    let ly = pvBox.y + 10;
    const rx = pvBox.x + pvBox.w - 8;
    for (const item of legendItems) {
      ctx.strokeStyle = item.color;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(rx - 14, ly);
      ctx.lineTo(rx, ly);
      ctx.stroke();
      ctx.fillStyle = p.ink2;
      ctx.direction = dir;
      ctx.textAlign = 'right';
      ctx.fillText(item.label, rx - 19, ly);
      ly += 15;
    }
    ctx.restore();

    // ---- Right panel: 3-bar energy ledger (kJ) accumulating up to trace
    const rRegion = narrow
      ? { x: 0, y: vw.h * 0.56, w: vw.w, h: vw.h * 0.44 }
      : { x: vw.w * 0.58, y: 0, w: vw.w * 0.42, h: vw.h };
    const rBox = insetBox(rRegion, narrow ? { l: 56, r: 16, t: 24, b: 36 } : { l: 56, r: 16, t: 28, b: 46 });

    const qHotCur = traced.qHotMag / 1e3;
    const workCur = traced.workVal / 1e3;
    const qColdCur = traced.qColdMag / 1e3;

    // Determine whether negative values occur on the trace (refrigerator W_in or otto compression W_out)
    let minVal = 0;
    for (let k = 1; k <= 4; k++) {
      const st = evaluateTrace(cyc, cycle, dof, k / 4);
      minVal = Math.min(minVal, st.workVal / 1e3);
    }
    const yTop = ledgerMaxKj * 1.18;
    const yBot = minVal < -0.05 * ledgerMaxKj ? minVal * 1.18 : 0;
    const yTicks = niceTicks(yBot, yTop, 5);
    const barPlot = makePlot(
      rBox,
      { min: 0, max: 3, ticks: [], label: undefined },
      { min: yBot, max: yTop, ticks: yTicks, label: L.ledgerTitle, format: (v) => signed(v, 1) },
    );

    ctx.save();
    ctx.font = `11px ${p.fontUi}`;
    ctx.direction = 'ltr';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (const v of yTicks) {
      const sy = barPlot.py(v);
      ctx.strokeStyle = Math.abs(v) < 1e-9 ? p.ink2 : p.rule;
      ctx.lineWidth = Math.abs(v) < 1e-9 ? 1.5 : 1;
      ctx.beginPath();
      ctx.moveTo(rBox.x, sy);
      ctx.lineTo(rBox.x + rBox.w, sy);
      ctx.stroke();
      ctx.fillStyle = p.ink2;
      ctx.fillText(signed(v, yTop < 4 ? 1 : 0), rBox.x - 6, sy);
    }

    // Left spine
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

    const bars =
      cycle === 'otto'
        ? [
            { label: 'Q_in', value: qHotCur, target: model.qHotKj, color: p.hot },
            { label: 'W_out', value: workCur, target: model.workKj, color: p.work },
            { label: 'Q_out', value: qColdCur, target: model.qColdKj, color: p.cold },
          ]
        : cycle === 'refrigerator'
          ? [
              { label: 'Q_h', value: qHotCur, target: model.qHotKj, color: p.hot },
              { label: 'W_in', value: workCur, target: model.workKj, color: p.work },
              { label: 'Q_c', value: qColdCur, target: model.qColdKj, color: p.cold },
            ]
          : [
              { label: 'Q_h', value: qHotCur, target: model.qHotKj, color: p.hot },
              { label: 'W_out', value: workCur, target: model.workKj, color: p.work },
              { label: 'Q_c', value: qColdCur, target: model.qColdKj, color: p.cold },
            ];

    const y0 = barPlot.py(0);
    const barW = Math.min(46, (rBox.w / 3) * 0.56);

    bars.forEach((b, idx) => {
      const cx = barPlot.px(idx + 0.5);
      const yVal = barPlot.py(b.value);
      const top = Math.min(y0, yVal);
      const h = Math.abs(yVal - y0);

      // Dashed full-cycle reference outline while tracing
      if (trace < 0.999 && Math.abs(b.target) > 1e-4) {
        const yRef = barPlot.py(b.target);
        const rTop = Math.min(y0, yRef);
        const rH = Math.abs(yRef - y0);
        ctx.save();
        ctx.strokeStyle = withAlpha(p.ink2, 0.72);
        ctx.lineWidth = 1.4;
        ctx.setLineDash([4, 3]);
        ctx.strokeRect(cx - barW / 2 - 3, rTop, barW + 6, rH);
        ctx.setLineDash([]);
        ctx.restore();
      }

      if (h > 0.5) {
        ctx.fillStyle = withAlpha(b.color, 0.85);
        ctx.strokeStyle = b.color;
        ctx.lineWidth = 1.5;
        ctx.fillRect(cx - barW / 2, top, barW, h);
        ctx.strokeRect(cx - barW / 2, top, barW, h);
      } else {
        ctx.strokeStyle = b.color;
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(cx - barW / 2, y0);
        ctx.lineTo(cx + barW / 2, y0);
        ctx.stroke();
      }

      // Numeric label near bar tip
      ctx.font = `600 11px ${p.fontUi}`;
      ctx.direction = 'ltr';
      ctx.textAlign = 'center';
      ctx.fillStyle = p.ink;
      const valText = `${signed(b.value, 2)} kJ`;
      if (b.value >= 0) {
        ctx.textBaseline = 'bottom';
        ctx.fillText(valText, cx, Math.max(rBox.y + 10, top - 4));
      } else {
        ctx.textBaseline = 'top';
        ctx.fillText(valText, cx, Math.min(rBox.y + rBox.h - 12, top + h + 4));
      }

      // Category label under plot box
      ctx.font = `600 12px ${p.fontUi}`;
      ctx.fillStyle = b.color;
      ctx.textBaseline = 'top';
      ctx.fillText(b.label, cx, rBox.y + rBox.h + 8);
    });

    if (trace < 0.999) {
      ctx.save();
      ctx.font = `10.5px ${p.fontUi}`;
      ctx.direction = dir;
      ctx.fillStyle = p.ink2;
      ctx.textAlign = dir === 'rtl' ? 'left' : 'right';
      ctx.textBaseline = 'bottom';
      const noteX = dir === 'rtl' ? rBox.x + 2 : rBox.x + rBox.w - 2;
      ctx.fillText(`┄ ${L.fullTarget}`, noteX, rBox.y - 6);
      ctx.restore();
    }

    ctx.restore();
  };

  const { canvasRef, invalidate } = useFigureCanvas(draw, { worldWidth: 1, worldHeight: 1, animate: false });
  useEffect(invalidate, [cycle, tHot, tCold, carnotRatio, ottoRatio, dof, trace, narrow, props.lang]);

  const onTHotChange = (v: number) => {
    const nextHot = clamp(Math.round(v / 10) * 10, T_HOT_MIN, T_HOT_MAX);
    setTHot(nextHot);
    if (nextHot < tCold + MIN_SPAN) {
      setTCold(Math.max(T_COLD_MIN, nextHot - MIN_SPAN));
    }
  };

  const onTColdChange = (v: number) => {
    const nextCold = clamp(Math.round(v / 10) * 10, T_COLD_MIN, T_COLD_MAX);
    setTCold(nextCold);
    if (tHot < nextCold + MIN_SPAN) {
      setTHot(Math.min(T_HOT_MAX, nextCold + MIN_SPAN));
    }
  };

  const onKeyDown = (e: KeyboardEvent) => {
    const idx = CYCLE_LIST.indexOf(cycle);
    if (e.key === 'ArrowUp') setCycle(CYCLE_LIST[(idx + CYCLE_LIST.length - 1) % CYCLE_LIST.length]);
    else if (e.key === 'ArrowDown') setCycle(CYCLE_LIST[(idx + 1) % CYCLE_LIST.length]);
    else if (e.key === 'ArrowRight') setTrace((t) => clamp(Number((t + 0.05).toFixed(2)), 0, 1));
    else if (e.key === 'ArrowLeft') setTrace((t) => clamp(Number((t - 0.05).toFixed(2)), 0, 1));
    else if (e.key === 'Enter') {
      const dIdx = DOF_LIST.indexOf(dof);
      setDof(DOF_LIST[(dIdx + 1) % DOF_LIST.length]);
    } else return;
    e.preventDefault();
  };

  const ariaSummary =
    cycle === 'carnot'
      ? L.describeCarnot(model.eta, model.qHotKj, model.workKj, model.qColdKj, model.sGen)
      : cycle === 'refrigerator'
        ? L.describeFridge(model.copFridge, model.copPump, model.qColdKj, model.workKj, model.qHotKj)
        : L.describeOtto(model.eta, model.etaCarnot, model.tInAvg, model.tOutAvg, model.workKj, model.qHotKj);

  return (
    <SimShell
      fig={props.id}
      lang={props.lang}
      label={`${L.label} ${ariaSummary} ${L.keys}`}
      canvasRef={canvasRef}
      aspect={narrow ? 0.72 : 1.9}
      live={live}
      tasks={tasks}
      onReset={() => {
        setCycle(base.cycle);
        setTHot(base.tHot);
        setTCold(base.tCold);
        setCarnotRatio(base.carnotRatio);
        setOttoRatio(base.ottoRatio);
        setDof(base.dof);
        setTrace(base.trace);
      }}
      onKeyDown={onKeyDown}
      readout={
        <span class="gas-readout">
          {cycle === 'carnot' && (
            <>
              <span>
                <bdi class="ltr">
                  η = <b class="q">{model.eta.toFixed(4)}</b>
                </bdi>
              </span>
              <span>
                <bdi class="ltr">
                  η_Carnot = <b class="q">{model.etaCarnot.toFixed(4)}</b>
                </bdi>
              </span>
              <span>
                <bdi class="ltr">
                  Q_h = <b class="q">{model.qHotKj.toFixed(2)}</b> kJ
                </bdi>
              </span>
              <span>
                <bdi class="ltr">
                  W_out = <b class="q">{model.workKj.toFixed(2)}</b> kJ
                </bdi>
              </span>
              <span>
                <bdi class="ltr">
                  Q_c = <b class="q">{model.qColdKj.toFixed(2)}</b> kJ
                </bdi>
              </span>
              <span>
                <bdi class="ltr">
                  S_gen = <b class="q">{signed(model.sGen, 3)}</b> J/K
                </bdi>
              </span>
            </>
          )}
          {cycle === 'refrigerator' && (
            <>
              <span>
                <bdi class="ltr">
                  COP_fridge = <b class="q">{model.copFridge.toFixed(2)}</b>
                </bdi>
              </span>
              <span>
                <bdi class="ltr">
                  COP_pump = <b class="q">{model.copPump.toFixed(2)}</b>
                </bdi>
              </span>
              <span>
                <bdi class="ltr">
                  Q_c = <b class="q">{model.qColdKj.toFixed(2)}</b> kJ
                </bdi>
              </span>
              <span>
                <bdi class="ltr">
                  W_in = <b class="q">{model.workKj.toFixed(2)}</b> kJ
                </bdi>
              </span>
              <span>
                <bdi class="ltr">
                  Q_h = <b class="q">{model.qHotKj.toFixed(2)}</b> kJ
                </bdi>
              </span>
              <span>
                <bdi class="ltr">
                  S_gen = <b class="q">{signed(model.sGen, 3)}</b> J/K
                </bdi>
              </span>
            </>
          )}
          {cycle === 'otto' && (
            <>
              <span>
                <bdi class="ltr">
                  η_Otto = <b class="q">{model.eta.toFixed(3)}</b>
                </bdi>
              </span>
              <span>
                <bdi class="ltr">
                  η_Carnot(T_1, T_3) = <b class="q">{model.etaCarnot.toFixed(3)}</b>
                </bdi>
              </span>
              <span>
                <bdi class="ltr">
                  T_in^avg = <b class="q">{model.tInAvg.toFixed(1)}</b> K
                </bdi>
              </span>
              <span>
                <bdi class="ltr">
                  T_out^avg = <b class="q">{model.tOutAvg.toFixed(1)}</b> K
                </bdi>
              </span>
              <span>
                <bdi class="ltr">
                  W_out = <b class="q">{model.workKj.toFixed(2)}</b> kJ
                </bdi>
              </span>
              <span>
                <bdi class="ltr">
                  Q_in = <b class="q">{model.qHotKj.toFixed(2)}</b> kJ
                </bdi>
              </span>
            </>
          )}
        </span>
      }
      controls={
        <>
          <div class="group" role="group" aria-label={L.cycleGroup}>
            {CYCLE_LIST.map((c) => (
              <Toggle
                key={c}
                label={L.cycle[c]}
                swatch={CYCLE_SWATCH[c]}
                on={cycle === c}
                onChange={() => setCycle(c)}
              />
            ))}
          </div>
          <div class="group" role="group" aria-label={L.dofGroup}>
            {DOF_LIST.map((fVal) => (
              <Toggle
                key={fVal}
                label={<bdi dir="ltr">{`f = ${fVal}`}</bdi>}
                on={dof === fVal}
                onChange={() => setDof(fVal)}
              />
            ))}
          </div>
          {cycle !== 'otto' && (
            <>
              <Slider
                label={L.tHot}
                min={T_HOT_MIN}
                max={T_HOT_MAX}
                step={10}
                value={tHot}
                format={(v) => `${Math.round(v)} K`}
                onChange={onTHotChange}
              />
              <Slider
                label={L.tCold}
                min={T_COLD_MIN}
                max={T_COLD_MAX}
                step={10}
                value={tCold}
                format={(v) => `${Math.round(v)} K`}
                onChange={onTColdChange}
              />
            </>
          )}
          <Slider
            label={cycle === 'otto' ? L.ratioOtto : L.ratioCarnot}
            min={cycle === 'otto' ? OTTO_RATIO_MIN : CARNOT_RATIO_MIN}
            max={cycle === 'otto' ? OTTO_RATIO_MAX : CARNOT_RATIO_MAX}
            step={cycle === 'otto' ? 0.5 : 0.1}
            value={activeRatio}
            format={(v) => v.toFixed(1)}
            onChange={(v) => (cycle === 'otto' ? setOttoRatio(v) : setCarnotRatio(v))}
          />
          <Slider
            label={L.trace}
            min={0}
            max={1}
            step={0.01}
            value={trace}
            format={(v) => `${Math.round(100 * v)}%`}
            onChange={setTrace}
          />
        </>
      }
    />
  );
}
