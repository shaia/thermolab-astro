/**
 * The partition-function machine (lesson 12.1, figure 12.1a):
 *   1. `reconstruct`: 2×2 panel comparing exact U, S, F, C against finite-difference reconstruction
 *      from ln Z alone (`thermoFromZPoint`) across three canonical systems and seven step choices.
 *   2. `step-tradeoff`: log–log U and C relative error vs relative beta step h/beta showing the
 *      O(h^2) truncation slope, the roundoff walls (eps/h and eps/h^2), and the optimal steps.
 *   3. `freeze-out`: quantum harmonic oscillator level occupations P_n alongside the Einstein
 *      heat-capacity curve C(T)/k_B dropping away from the classical equipartition limit.
 *
 * Physics comes exclusively from src/physics/partition.ts.
 */

import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Lang } from '~/i18n';
import {
  EPSILON_REF,
  FIRST_DERIVATIVE_REL_STEP,
  K_B,
  MU_B,
  SECOND_DERIVATIVE_REL_STEP,
  harmonicCutoff,
  harmonicEnergy,
  harmonicEntropy,
  harmonicHeatCapacity,
  harmonicLevelProbs,
  logLogSlope,
  logZHarmonic,
  logZParamagnet,
  logZTwoLevel,
  levelSums,
  paramagnetEnergy,
  paramagnetEntropy,
  paramagnetHeatCapacity,
  thermoFromZPoint,
  twoLevelEnergy,
  twoLevelEntropy,
  twoLevelHeatCapacity,
} from '~/physics/partition';
import { subscribeSteps } from '~/ui/steps';
import { useFigureCanvas, type FrameInfo } from './core/canvas';
import { withAlpha } from './core/ink';
import { polyline } from './core/ising-view';
import { drawAxes, drawCurve, drawMarker, insetBox, makePlot, type Box, type Plot } from './core/plot';
import SimShell, { Slider } from './core/SimShell';
import { useNarrow } from './core/useNarrow';

export type PartitionView = 'reconstruct' | 'step-tradeoff' | 'freeze-out';
export type PartitionSystem = 'harmonic' | 'two-level' | 'paramagnet';
export type RelStepChoice = 'opt' | '0.1' | '0.03' | '0.01' | '1e-4' | '1e-6' | '1e-8';

export interface PartitionMachineProps {
  id?: string;
  lang: Lang;
  view?: PartitionView;
  system?: PartitionSystem;
  relStep?: RelStepChoice;
  tempRatio?: number;
}

const VIEWS: readonly PartitionView[] = ['reconstruct', 'step-tradeoff', 'freeze-out'];
const SYSTEMS: readonly PartitionSystem[] = ['harmonic', 'two-level', 'paramagnet'];
const STEP_CHOICES: readonly RelStepChoice[] = ['0.1', '0.03', '0.01', '1e-4', '1e-6', '1e-8', 'opt'];

const TEMP_MIN = 0.08;
const TEMP_MAX = 5.0;
const LOG_T_MIN = Math.log10(TEMP_MIN);
const LOG_T_MAX = Math.log10(TEMP_MAX);

const PARAMAGNET_N = 100;
const PARAMAGNET_B = 1; // T
const PARAMAGNET_GAP = 2 * MU_B * PARAMAGNET_B;

/** 21 log-spaced ratios k_B T / gap from 0.1 to 10 (includes 0.1, 1, 10). */
const RECON_RATIOS: readonly number[] = Array.from({ length: 21 }, (_, i) => 10 ** (-1 + (2 * i) / 20));
/** Steps for fitting the O(h^2) truncation order in step-tradeoff view. */
const SLOPE_STEPS: readonly number[] = [0.1, 0.05, 0.025, 0.0125, 0.00625];
/** Log-spaced relative steps from 1e-9 to 1e-1 for the error curve. */
const TRADEOFF_STEPS: readonly number[] = Array.from({ length: 65 }, (_, i) => 10 ** (-9 + (8 * i) / 64));

/** Wrap Latin/math/units inside Hebrew canvas strings with Unicode LRI..PDI so BiDi never flips them. */
const lri = (s: string) => `\u2066${s}\u2069`;

const clampTemp = (v: number) => Math.min(TEMP_MAX, Math.max(TEMP_MIN, v));

function parseStepChoice(v: unknown, fallback: RelStepChoice): RelStepChoice {
  if (typeof v === 'string' && (STEP_CHOICES as readonly string[]).includes(v)) return v as RelStepChoice;
  if (typeof v === 'number' && Number.isFinite(v)) {
    const match = STEP_CHOICES.find((c) => c !== 'opt' && Math.abs(Number(c) - v) / Math.max(v, 1e-12) < 0.05);
    if (match) return match;
  }
  return fallback;
}

function stepToNumber(choice: RelStepChoice): number | undefined {
  return choice === 'opt' ? undefined : Number(choice);
}

interface SystemSpec {
  gap: number;
  energyNorm: number;
  entropyNorm: number;
  logZ: (t: number) => number;
  uExact: (t: number) => number;
  sExact: (t: number) => number;
  fExact: (t: number) => number;
  cExact: (t: number) => number;
  fDiffAtGap: () => number;
  titles: { u: string; s: string; f: string; c: string };
  xLabel: string;
  ranges: {
    u: [number, number, number[]];
    s: [number, number, number[]];
    f: [number, number, number[]];
    c: [number, number, number[]];
  };
}

function getSystemSpec(sys: PartitionSystem): SystemSpec {
  if (sys === 'harmonic') {
    const gap = EPSILON_REF;
    return {
      gap,
      energyNorm: gap,
      entropyNorm: K_B,
      logZ: (t) => logZHarmonic(gap, t),
      uExact: (t) => harmonicEnergy(gap, t) / gap,
      sExact: (t) => harmonicEntropy(gap, t) / K_B,
      fExact: (t) => (-K_B * t * logZHarmonic(gap, t)) / gap,
      cExact: (t) => harmonicHeatCapacity(gap, t) / K_B,
      fDiffAtGap: () => {
        const tRef = gap / K_B;
        const nMax = harmonicCutoff(gap, tRef);
        const energies = Array.from({ length: nMax + 1 }, (_, n) => gap * (n + 0.5));
        const ls = levelSums(energies, tRef);
        return Math.abs(ls.freeEnergyDirect - ls.freeEnergyFromZ) / Math.abs(ls.freeEnergyFromZ);
      },
      titles: { u: 'U / ℏω', s: 'S / k_B', f: 'F / ℏω', c: 'C / k_B' },
      xLabel: 'k_B T / ℏω',
      ranges: {
        u: [0, 11, [0, 5, 10]],
        s: [0, 3.6, [0, 1, 2, 3]],
        f: [-26, 2, [-20, -10, 0]],
        c: [0, 1.25, [0, 0.5, 1]],
      },
    };
  }
  if (sys === 'two-level') {
    const gap = EPSILON_REF;
    return {
      gap,
      energyNorm: gap,
      entropyNorm: K_B,
      logZ: (t) => logZTwoLevel(gap, t),
      uExact: (t) => twoLevelEnergy(gap, t) / gap,
      sExact: (t) => twoLevelEntropy(gap, t) / K_B,
      fExact: (t) => (-K_B * t * logZTwoLevel(gap, t)) / gap,
      cExact: (t) => twoLevelHeatCapacity(gap, t) / K_B,
      fDiffAtGap: () => {
        const tRef = gap / K_B;
        const ls = levelSums([0, gap], tRef);
        return Math.abs(ls.freeEnergyDirect - ls.freeEnergyFromZ) / Math.abs(ls.freeEnergyFromZ);
      },
      titles: { u: 'U / Δ', s: 'S / k_B', f: 'F / Δ', c: 'C / k_B' },
      xLabel: 'k_B T / Δ',
      ranges: {
        u: [0, 0.55, [0, 0.25, 0.5]],
        s: [0, 0.8, [0, 0.35, 0.7]],
        f: [-7, 0.5, [-6, -3, 0]],
        c: [0, 0.55, [0, 0.2, 0.4]],
      },
    };
  }
  // paramagnet: N = 100 spins in B = 1 T, gap = 2 mu_B B, plotted per spin in units of mu B and k_B
  const gap = PARAMAGNET_GAP;
  const eNorm = PARAMAGNET_N * MU_B * PARAMAGNET_B;
  const sNorm = PARAMAGNET_N * K_B;
  return {
    gap,
    energyNorm: eNorm,
    entropyNorm: sNorm,
    logZ: (t) => logZParamagnet(PARAMAGNET_N, MU_B, PARAMAGNET_B, t),
    uExact: (t) => paramagnetEnergy(PARAMAGNET_N, MU_B, PARAMAGNET_B, t) / eNorm,
    sExact: (t) => paramagnetEntropy(PARAMAGNET_N, MU_B, PARAMAGNET_B, t) / sNorm,
    fExact: (t) => (-K_B * t * logZParamagnet(PARAMAGNET_N, MU_B, PARAMAGNET_B, t)) / eNorm,
    cExact: (t) => paramagnetHeatCapacity(PARAMAGNET_N, MU_B, PARAMAGNET_B, t) / sNorm,
    fDiffAtGap: () => {
      const tRef = gap / K_B;
      const ls = levelSums([-MU_B * PARAMAGNET_B, MU_B * PARAMAGNET_B], tRef);
      return Math.abs(ls.freeEnergyDirect - ls.freeEnergyFromZ) / Math.abs(ls.freeEnergyFromZ);
    },
    titles: { u: 'U / (NμB)', s: 'S / (Nk_B)', f: 'F / (NμB)', c: 'C / (Nk_B)' },
    xLabel: 'k_B T / (2μB)',
    ranges: {
      u: [-1.1, 0.1, [-1, -0.5, 0]],
      s: [0, 0.8, [0, 0.35, 0.7]],
      f: [-15, 0.5, [-15, -10, -5, 0]],
      c: [0, 0.55, [0, 0.2, 0.4]],
    },
  };
}

/** Precomputed step-tradeoff curves for harmonic oscillator at k_B T = hbar omega. */
function computeTradeoff() {
  const gap = EPSILON_REF;
  const tRef = gap / K_B;
  const logZ = (t: number) => logZHarmonic(gap, t);
  const u0 = harmonicEnergy(gap, tRef);
  const c0 = harmonicHeatCapacity(gap, tRef);

  const errU: number[] = [];
  const errC: number[] = [];
  for (const r of TRADEOFF_STEPS) {
    const pt = thermoFromZPoint(logZ, tRef, r);
    errU.push(Math.max(1e-16, Math.abs(pt.energy - u0) / Math.abs(u0)));
    errC.push(Math.max(1e-16, Math.abs(pt.heatCapacity - c0) / Math.abs(c0)));
  }

  const slopeU: number[] = [];
  const slopeC: number[] = [];
  for (const r of SLOPE_STEPS) {
    const pt = thermoFromZPoint(logZ, tRef, r);
    slopeU.push(Math.abs(pt.energy - u0) / Math.abs(u0));
    slopeC.push(Math.abs(pt.heatCapacity - c0) / Math.abs(c0));
  }
  return {
    steps: TRADEOFF_STEPS,
    errU,
    errC,
    orderU: logLogSlope(SLOPE_STEPS, slopeU),
    orderC: logLogSlope(SLOPE_STEPS, slopeC),
  };
}

const TRADEOFF_DATA = computeTradeoff();

const formatHeatCap = (c: number) => {
  if (c < 1e-4) return c.toExponential(2);
  if (c < 0.01) return c.toFixed(4);
  return c.toFixed(3);
};

const TEXT = {
  en: {
    label: 'Live figure: deriving thermodynamic quantities from the partition function, step-size error tradeoff, and harmonic oscillator freeze-out.',
    viewsLabel: 'Figure mode',
    views: {
      reconstruct: 'Reconstruct from ln Z',
      'step-tradeoff': 'Step-size tradeoff',
      'freeze-out': 'Oscillator freeze-out',
    } satisfies Record<PartitionView, string>,
    systemsLabel: 'Canonical system',
    systems: {
      harmonic: 'Harmonic oscillator',
      'two-level': 'Two-level system',
      paramagnet: 'Paramagnet (N = 100)',
    } satisfies Record<PartitionSystem, string>,
    stepLabel: 'Relative step h/β',
    stepOpt: 'opt',
    exact: 'Exact',
    fromZ: 'From ln Z',
    offScale: 'off-scale',
    uErr: 'max |ΔU/U|',
    cErr: 'max |ΔC/C| (0.2–5)',
    fDiff: '|F_direct − F_Z| / |F_Z|',
    orderU: 'U truncation order',
    orderC: 'C truncation order',
    tradeoffX: 'relative step h / β',
    tradeoffY: 'relative error',
    truncNote: 'truncation ~ h²',
    roundNoteU: 'roundoff ~ ε/h',
    roundNoteC: 'roundoff ~ ε/h²',
    uCurve: 'U error',
    cCurve: 'C error',
    tempSlider: 'k_B T / (ℏω)',
    coolSweep: 'Cool sweep',
    pause: 'Pause',
    levelX: 'level n',
    probY: 'P_n',
    capX: 'k_B T / (ℏω)',
    capY: 'C / k_B',
    equipartition: 'equipartition (k_B)',
    oscP0: 'ground P₀',
    oscU: 'U_ex / ℏω',
    oscC: 'C / k_B',
  },
  he: {
    label: 'איור חי: שחזור גדלים תרמודינמיים מפונקציית החלוקה, איזון שגיאת קטיעה מול שגיאת עיגול, וקפיאה של מתנד הרמוני.',
    viewsLabel: 'מצב תצוגה',
    views: {
      reconstruct: 'שחזור מפונקציית החלוקה',
      'step-tradeoff': 'שגיאת קטיעה מול עיגול',
      'freeze-out': 'קפיאת המתנד',
    } satisfies Record<PartitionView, string>,
    systemsLabel: 'מערכת קנונית',
    systems: {
      harmonic: 'מתנד הרמוני',
      'two-level': 'מערכת דו-רמתית',
      paramagnet: `פרמגנט (${lri('N = 100')})`,
    } satisfies Record<PartitionSystem, string>,
    stepLabel: `צעד יחסי ${lri('h/β')}`,
    stepOpt: 'מיטבי',
    exact: 'מדויק',
    fromZ: `מ-${lri('ln Z')}`,
    offScale: 'מחוץ לטווח',
    uErr: `שגיאה מרבית ב-${lri('U')}`,
    cErr: `שגיאה מרבית ב-${lri('C')}`,
    fDiff: `הפרש יחסי ב-${lri('F')}`,
    orderU: `סדר קטיעה של ${lri('U')}`,
    orderC: `סדר קטיעה של ${lri('C')}`,
    tradeoffX: `צעד יחסי ${lri('h / β')}`,
    tradeoffY: 'שגיאה יחסית',
    truncNote: `שגיאת קטיעה ${lri('~ h²')}`,
    roundNoteU: `שגיאת עיגול ${lri('~ ε/h')}`,
    roundNoteC: `שגיאת עיגול ${lri('~ ε/h²')}`,
    uCurve: `שגיאת ${lri('U')}`,
    cCurve: `שגיאת ${lri('C')}`,
    tempSlider: `יחס הטמפרטורה ${lri('k_B T / ℏω')}`,
    coolSweep: 'סריקת קירור',
    pause: 'עצירה',
    levelX: `רמה ${lri('n')}`,
    probY: lri('P_n'),
    capX: lri('k_B T / ℏω'),
    capY: lri('C / k_B'),
    equipartition: `חלוקה שווה (${lri('k_B')})`,
    oscP0: `הסתברות מצב היסוד ${lri('P₀')}`,
    oscU: `אנרגיה מעל מצב היסוד ${lri('U_ex / ℏω')}`,
    oscC: `קיבול חום ${lri('C / k_B')}`,
  },
} satisfies Record<Lang, unknown>;

interface State {
  view: PartitionView;
  system: PartitionSystem;
  relStep: RelStepChoice;
  tempRatio: number;
}

const fromProps = (p: PartitionMachineProps): State => ({
  view: p.view && (VIEWS as readonly string[]).includes(p.view) ? p.view : 'reconstruct',
  system: p.system && (SYSTEMS as readonly string[]).includes(p.system) ? p.system : 'harmonic',
  relStep: parseStepChoice(p.relStep, '0.03'),
  tempRatio: typeof p.tempRatio === 'number' && Number.isFinite(p.tempRatio) ? clampTemp(p.tempRatio) : 1.0,
});

export default function PartitionMachine(props: PartitionMachineProps) {
  const figId = props.id ?? 'fig-12-1a';
  const L = TEXT[props.lang];
  const dir = props.lang === 'he' ? 'rtl' : 'ltr';
  const narrow = useNarrow();

  const [state, setState] = useState<State>(() => fromProps(props));
  const [playing, setPlaying] = useState(false);
  const [live, setLive] = useState('');

  const stateRef = useRef(state);
  stateRef.current = state;
  const playingRef = useRef(playing);
  playingRef.current = playing;
  const lastAnimT = useRef<number | null>(null);

  const update = (patch: Partial<State>, announce?: string) => {
    setState((prev) => {
      const next = { ...prev, ...patch };
      stateRef.current = next;
      return next;
    });
    if (announce) setLive(announce);
  };

  useEffect(
    () =>
      subscribeSteps(figId, (st) => {
        setPlaying(false);
        playingRef.current = false;
        lastAnimT.current = null;
        setState((cur) => {
          const next: State = {
            view: typeof st.view === 'string' && (VIEWS as readonly string[]).includes(st.view) ? (st.view as PartitionView) : cur.view,
            system: typeof st.system === 'string' && (SYSTEMS as readonly string[]).includes(st.system) ? (st.system as PartitionSystem) : cur.system,
            relStep: parseStepChoice(st.relStep, cur.relStep),
            tempRatio: typeof st.tempRatio === 'number' && Number.isFinite(st.tempRatio) ? clampTemp(st.tempRatio) : cur.tempRatio,
          };
          stateRef.current = next;
          return next;
        });
      }),
    [figId],
  );

  // Reconstruct-view precomputed points and error readouts
  const recon = useMemo(() => {
    const spec = getSystemSpec(state.system);
    const stepNum = stepToNumber(state.relStep);
    const pts = RECON_RATIOS.map((r) => {
      const t = (r * spec.gap) / K_B;
      const num = thermoFromZPoint(spec.logZ, t, stepNum);
      const uNum = num.energy / spec.energyNorm;
      const sNum = num.entropy / spec.entropyNorm;
      const fNum = num.freeEnergy / spec.energyNorm;
      const cNum = num.heatCapacity / spec.entropyNorm;
      const uEx = spec.uExact(t);
      const sEx = spec.sExact(t);
      const fEx = spec.fExact(t);
      const cEx = spec.cExact(t);
      return { r, uNum, sNum, fNum, cNum, uEx, sEx, fEx, cEx };
    });

    let maxUErr = 0;
    let maxCErr = 0;
    for (const pt of pts) {
      if (Math.abs(pt.uEx) > 1e-12) {
        const e = Math.abs(pt.uNum - pt.uEx) / Math.abs(pt.uEx);
        if (Number.isFinite(e) && e > maxUErr) maxUErr = e;
      }
      if (pt.r >= 0.2 - 1e-9 && pt.r <= 5.0 + 1e-9 && Math.abs(pt.cEx) > 1e-12) {
        const e = Math.abs(pt.cNum - pt.cEx) / Math.abs(pt.cEx);
        if (Number.isFinite(e) && e > maxCErr) maxCErr = e;
      }
    }
    const fDiff = spec.fDiffAtGap();
    return { spec, pts, maxUErr, maxCErr, fDiff };
  }, [state.system, state.relStep]);

  // Freeze-out readouts
  const freeze = useMemo(() => {
    const t = (state.tempRatio * EPSILON_REF) / K_B;
    const probs = harmonicLevelProbs(EPSILON_REF, t, 11);
    const uEx = harmonicEnergy(EPSILON_REF, t, false) / EPSILON_REF;
    const cOverK = harmonicHeatCapacity(EPSILON_REF, t) / K_B;
    return { probs, uEx, cOverK };
  }, [state.tempRatio]);

  const draw = ({ ctx, view, palette: p, t }: FrameInfo) => {
    const st = stateRef.current;

    // Advance cooling sweep animation when active in freeze-out view
    if (playingRef.current && st.view === 'freeze-out') {
      if (lastAnimT.current !== null && t > lastAnimT.current) {
        const dt = Math.min(0.05, t - lastAnimT.current);
        const curLog = Math.log10(st.tempRatio);
        const speed = (LOG_T_MAX - LOG_T_MIN) / 6.0; // full sweep in 6 s
        const nextLog = curLog - speed * dt;
        if (nextLog <= LOG_T_MIN) {
          update({ tempRatio: TEMP_MIN });
          setPlaying(false);
          playingRef.current = false;
        } else {
          update({ tempRatio: clampTemp(10 ** nextLog) });
        }
      }
      lastAnimT.current = t;
    } else {
      lastAnimT.current = null;
    }

    const cur = stateRef.current;
    if (cur.view === 'reconstruct') {
      drawReconstruct(ctx, view.w, view.h, p, dir, narrow, recon, L, cur.relStep);
    } else if (cur.view === 'step-tradeoff') {
      drawTradeoff(ctx, view.w, view.h, p, dir, narrow, L);
    } else {
      drawFreezeOut(ctx, view.w, view.h, p, dir, narrow, cur.tempRatio, L);
    }
  };

  const { canvasRef, invalidate } = useFigureCanvas(draw, {
    worldWidth: 1,
    worldHeight: 1,
    animate: playing && state.view === 'freeze-out',
  });

  useEffect(() => {
    invalidate();
  }, [state, narrow, playing, props.lang, invalidate]);

  const aspect =
    state.view === 'reconstruct'
      ? narrow
        ? 0.92
        : 1.38
      : state.view === 'step-tradeoff'
        ? narrow
          ? 1.05
          : 1.65
        : narrow
          ? 0.78
          : 1.85;

  const togglePlay = () => {
    if (playing) {
      setPlaying(false);
      playingRef.current = false;
    } else {
      if (state.tempRatio <= TEMP_MIN * 1.05) {
        update({ tempRatio: TEMP_MAX });
      }
      lastAnimT.current = null;
      setPlaying(true);
      playingRef.current = true;
    }
  };

  const onReset = () => {
    setPlaying(false);
    playingRef.current = false;
    lastAnimT.current = null;
    const base = fromProps(props);
    stateRef.current = base;
    setState(base);
    setLive('');
  };

  return (
    <SimShell
      fig={figId}
      lang={props.lang}
      label={L.label}
      canvasRef={canvasRef}
      aspect={aspect}
      live={live}
      onReset={onReset}
      readout={
        <span class="gas-readout">
          {state.view === 'reconstruct' && (
            <>
              <span>
                {L.uErr}:{' '}
                <bdi dir="ltr">
                  <b class="q" data-testid="u-err">
                    {recon.maxUErr.toExponential(2)}
                  </b>
                </bdi>
              </span>
              <span>
                {L.cErr}:{' '}
                <bdi dir="ltr">
                  <b class="q" data-testid="c-err">
                    {recon.maxCErr.toExponential(2)}
                  </b>
                </bdi>
              </span>
              <span>
                {L.fDiff}:{' '}
                <bdi dir="ltr">
                  <b class="q" data-testid="f-diff">
                    {recon.fDiff.toExponential(2)}
                  </b>
                </bdi>
              </span>
            </>
          )}
          {state.view === 'step-tradeoff' && (
            <>
              <span>
                {L.orderU}:{' '}
                <bdi dir="ltr">
                  <b class="q" data-testid="order-u">
                    {TRADEOFF_DATA.orderU.toFixed(2)}
                  </b>
                </bdi>
              </span>
              <span>
                {L.orderC}:{' '}
                <bdi dir="ltr">
                  <b class="q" data-testid="order-c">
                    {TRADEOFF_DATA.orderC.toFixed(2)}
                  </b>
                </bdi>
              </span>
            </>
          )}
          {state.view === 'freeze-out' && (
            <>
              <span>
                {L.oscP0}:{' '}
                <bdi dir="ltr">
                  <b class="q" data-testid="osc-p0">
                    {freeze.probs[0].toFixed(3)}
                  </b>
                </bdi>
              </span>
              <span>
                {L.oscU}:{' '}
                <bdi dir="ltr">
                  <b class="q" data-testid="osc-u">
                    {freeze.uEx.toFixed(3)}
                  </b>
                </bdi>
              </span>
              <span>
                {L.oscC}:{' '}
                <bdi dir="ltr">
                  <b class="q" data-testid="osc-c">
                    {formatHeatCap(freeze.cOverK)}
                  </b>
                </bdi>
              </span>
            </>
          )}
        </span>
      }
      controls={
        <>
          <div class="group" role="group" aria-label={L.viewsLabel}>
            {VIEWS.map((v) => (
              <button
                key={v}
                type="button"
                class={`toggle ${state.view === v ? 'on' : ''}`}
                data-view={v}
                aria-pressed={state.view === v}
                onClick={() => {
                  if (v !== 'freeze-out') {
                    setPlaying(false);
                    playingRef.current = false;
                  }
                  update({ view: v }, L.views[v]);
                }}
              >
                {L.views[v]}
              </button>
            ))}
          </div>

          {state.view === 'reconstruct' && (
            <>
              <div class="group" role="group" aria-label={L.systemsLabel}>
                {SYSTEMS.map((sys) => (
                  <button
                    key={sys}
                    type="button"
                    class={`toggle ${state.system === sys ? 'on' : ''}`}
                    data-system={sys}
                    aria-pressed={state.system === sys}
                    onClick={() => update({ system: sys }, L.systems[sys])}
                  >
                    {L.systems[sys]}
                  </button>
                ))}
              </div>
              <div class="group" role="group" aria-label={L.stepLabel}>
                <span class="slider-label">{L.stepLabel}</span>
                {STEP_CHOICES.map((sc) => (
                  <button
                    key={sc}
                    type="button"
                    class={`toggle ${state.relStep === sc ? 'on' : ''}`}
                    data-step={sc}
                    aria-pressed={state.relStep === sc}
                    onClick={() => update({ relStep: sc })}
                  >
                    <bdi dir={sc === 'opt' ? dir : 'ltr'}>{sc === 'opt' ? L.stepOpt : sc}</bdi>
                  </button>
                ))}
              </div>
            </>
          )}

          {state.view === 'freeze-out' && (
            <>
              <Slider
                label={L.tempSlider}
                min={LOG_T_MIN}
                max={LOG_T_MAX}
                step={0.005}
                value={Math.log10(state.tempRatio)}
                format={(lv) => (10 ** lv).toFixed(2)}
                onChange={(lv) => {
                  setPlaying(false);
                  playingRef.current = false;
                  update({ tempRatio: clampTemp(10 ** lv) });
                }}
              />
              <div class="group">
                <button type="button" class={`toggle ${playing ? 'on' : ''}`} aria-pressed={playing} onClick={togglePlay}>
                  {playing ? L.pause : L.coolSweep}
                </button>
              </div>
            </>
          )}
        </>
      }
    />
  );
}

/* -------------------------------------------------------------------------- */
/* Canvas rendering helpers                                                   */
/* -------------------------------------------------------------------------- */

function drawReconstruct(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  p: FrameInfo['palette'],
  dir: 'ltr' | 'rtl',
  narrow: boolean,
  recon: {
    spec: SystemSpec;
    pts: { r: number; uNum: number; sNum: number; fNum: number; cNum: number; uEx: number; sEx: number; fEx: number; cEx: number }[];
  },
  L: (typeof TEXT)[Lang],
  relStep: RelStepChoice,
) {
  const { spec, pts } = recon;
  const topBar = 26;

  // Top legend
  ctx.save();
  ctx.font = `600 11.5px ${p.fontUi}`;
  ctx.textBaseline = 'middle';
  const yLeg = topBar * 0.54;
  // Exact curve swatch
  ctx.strokeStyle = p.ink;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(14, yLeg);
  ctx.lineTo(32, yLeg);
  ctx.stroke();
  ctx.fillStyle = p.ink;
  ctx.direction = dir;
  ctx.textAlign = 'left';
  ctx.fillText(L.exact, 37, yLeg);
  const w1 = ctx.measureText(L.exact).width;

  // Dots swatch
  const x2 = 52 + w1;
  ctx.fillStyle = p.cold;
  ctx.beginPath();
  ctx.arc(x2 + 5, yLeg, 3.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = p.cold;
  const dotLabel =
    relStep === 'opt' ? `${L.fromZ} (${L.stepOpt})` : `${L.fromZ} (${lri(`h/β = ${relStep}`)})`;
  ctx.fillText(dotLabel, x2 + 14, yLeg);
  ctx.restore();

  const gapX = narrow ? 6 : 10;
  const gapY = narrow ? 6 : 8;
  const cellW = (w - gapX) / 2;
  const cellH = (h - topBar - gapY) / 2;
  const leftPad = narrow ? 38 : 44;

  const panels: {
    row: number;
    col: number;
    title: string;
    range: [number, number, number[]];
    exact: (r: number) => number;
    numKey: 'uNum' | 'sNum' | 'fNum' | 'cNum';
  }[] = [
    { row: 0, col: 0, title: spec.titles.u, range: spec.ranges.u, exact: (r) => spec.uExact((r * spec.gap) / K_B), numKey: 'uNum' },
    { row: 0, col: 1, title: spec.titles.s, range: spec.ranges.s, exact: (r) => spec.sExact((r * spec.gap) / K_B), numKey: 'sNum' },
    { row: 1, col: 0, title: spec.titles.f, range: spec.ranges.f, exact: (r) => spec.fExact((r * spec.gap) / K_B), numKey: 'fNum' },
    { row: 1, col: 1, title: spec.titles.c, range: spec.ranges.c, exact: (r) => spec.cExact((r * spec.gap) / K_B), numKey: 'cNum' },
  ];

  for (const pan of panels) {
    const outer: Box = {
      x: pan.col * (cellW + gapX),
      y: topBar + pan.row * (cellH + gapY),
      w: cellW,
      h: cellH,
    };
    const isBottom = pan.row === 1;
    const box = insetBox(outer, { l: leftPad, r: 10, t: 20, b: isBottom ? 36 : 22 });
    const plot = makePlot(
      box,
      {
        min: 0.1,
        max: 10,
        scale: 'log',
        ticks: [0.1, 1, 10],
        format: (v) => (v < 1 ? '0.1' : String(v)),
        label: isBottom ? lri(spec.xLabel) : undefined,
      },
      {
        min: pan.range[0],
        max: pan.range[1],
        ticks: pan.range[2],
        format: (v) => (Math.abs(v) < 1e-9 ? '0' : Number.isInteger(v) ? String(v) : v.toFixed(2).replace(/0$/, '')),
      },
    );
    drawAxes(ctx, plot, p, { dir: 'ltr' });

    // Panel title above plot box
    ctx.save();
    ctx.font = `600 11.5px ${p.fontUi}`;
    ctx.fillStyle = p.ink;
    ctx.direction = 'ltr';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillText(pan.title, box.x + 2, box.y - 5);
    ctx.restore();

    // Exact black curve
    drawCurve(ctx, plot, pan.exact, { color: p.ink, width: 2.0, samples: 120 });

    // Reconstructed dots
    const [yMin, yMax] = pan.range;
    ctx.save();
    for (const pt of pts) {
      const yv = pt[pan.numKey];
      const sx = plot.px(pt.r);
      if (!Number.isFinite(yv) || yv < yMin || yv > yMax) {
        // Visually pin out-of-range roundoff blow-up at top or bottom edge
        const sy = !Number.isFinite(yv) || yv > yMax ? box.y + 4 : box.y + box.h - 4;
        ctx.strokeStyle = p.hot;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(sx, sy - 3);
        ctx.lineTo(sx + 3, sy);
        ctx.lineTo(sx, sy + 3);
        ctx.lineTo(sx - 3, sy);
        ctx.closePath();
        ctx.stroke();
      } else {
        const sy = plot.py(yv);
        ctx.fillStyle = p.cold;
        ctx.strokeStyle = p.paper;
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        ctx.arc(sx, sy, narrow ? 2.6 : 3.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }
    ctx.restore();
  }
}

function drawTradeoff(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  p: FrameInfo['palette'],
  dir: 'ltr' | 'rtl',
  narrow: boolean,
  L: (typeof TEXT)[Lang],
) {
  const box = insetBox({ x: 0, y: 0, w, h }, { l: 62, r: 16, t: 32, b: 44 });
  const plot = makePlot(
    box,
    {
      min: 1e-9,
      max: 1e-1,
      scale: 'log',
      ticks: narrow ? [1e-9, 1e-7, 1e-5, 1e-3, 1e-1] : [1e-9, 1e-8, 1e-7, 1e-6, 1e-5, 1e-4, 1e-3, 1e-2, 1e-1],
      label: L.tradeoffX,
    },
    {
      min: 1e-13,
      max: 1e2,
      scale: 'log',
      ticks: [1e-12, 1e-9, 1e-6, 1e-3, 1],
    },
  );
  drawAxes(ctx, plot, p, { dir });

  // Draw y-axis title clear of wide 10⁻¹² tick labels
  ctx.save();
  ctx.font = `600 12px ${p.fontUi}`;
  ctx.fillStyle = p.ink;
  ctx.direction = dir;
  ctx.textAlign = 'center';
  ctx.translate(box.x - 54, box.y + box.h / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.textBaseline = 'top';
  ctx.fillText(L.tradeoffY, 0, 0);
  ctx.restore();

  // Vertical optimal step markers
  const vLine = (xv: number, color: string, label: string, yFrac: number) => {
    const sx = plot.px(xv);
    ctx.save();
    ctx.strokeStyle = withAlpha(color, 0.7);
    ctx.lineWidth = 1.3;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(sx, box.y);
    ctx.lineTo(sx, box.y + box.h);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.font = `600 10.5px ${p.fontUi}`;
    ctx.fillStyle = color;
    ctx.direction = 'ltr';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillText(label, sx, box.y + box.h * yFrac);
    ctx.restore();
  };
  vLine(FIRST_DERIVATIVE_REL_STEP, p.cold, 'ε¹ᐟ³', 0.96);
  vLine(SECOND_DERIVATIVE_REL_STEP, p.heat, 'ε¹ᐟ⁴', 0.87);

  // Reference truncation slope (~ h^2) and roundoff walls (~ eps/h and ~ eps/h^2)
  drawCurve(ctx, plot, (r) => 0.15 * r * r, { color: withAlpha(p.ink3, 0.7), width: 1.2, dash: [3, 4], samples: 20 });
  drawCurve(ctx, plot, (r) => 2e-16 / (r * r), { color: withAlpha(p.heat, 0.45), width: 1.2, dash: [3, 4], samples: 30 });
  drawCurve(ctx, plot, (r) => 3e-16 / r, { color: withAlpha(p.cold, 0.45), width: 1.2, dash: [3, 4], samples: 30 });

  // Actual numerical error curves
  polyline(ctx, plot, TRADEOFF_DATA.steps, TRADEOFF_DATA.errU, p.cold, 2.2);
  polyline(ctx, plot, TRADEOFF_DATA.steps, TRADEOFF_DATA.errC, p.heat, 2.2);

  // Slope annotations inside plot
  ctx.save();
  ctx.font = `600 ${narrow ? 10 : 11}px ${p.fontUi}`;
  ctx.direction = dir;
  ctx.textBaseline = 'middle';

  ctx.fillStyle = p.ink2;
  ctx.textAlign = 'right';
  ctx.fillText(L.truncNote, plot.px(8e-2), plot.py(3e-5));

  ctx.fillStyle = p.heat;
  ctx.textAlign = 'left';
  ctx.fillText(L.roundNoteC, plot.px(1.5e-9), plot.py(1e1));

  ctx.fillStyle = p.cold;
  ctx.textAlign = 'left';
  ctx.fillText(L.roundNoteU, plot.px(1.5e-9), plot.py(1.5e-8));
  ctx.restore();

  // Top legend
  ctx.save();
  ctx.font = `600 11.5px ${p.fontUi}`;
  ctx.direction = dir;
  ctx.textBaseline = 'middle';
  const ly = 15;
  ctx.strokeStyle = p.cold;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(box.x + 4, ly);
  ctx.lineTo(box.x + 22, ly);
  ctx.stroke();
  ctx.fillStyle = p.cold;
  ctx.textAlign = 'left';
  ctx.fillText(L.uCurve, box.x + 27, ly);
  const w1 = ctx.measureText(L.uCurve).width;

  const x2 = box.x + 42 + w1;
  ctx.strokeStyle = p.heat;
  ctx.beginPath();
  ctx.moveTo(x2, ly);
  ctx.lineTo(x2 + 18, ly);
  ctx.stroke();
  ctx.fillStyle = p.heat;
  ctx.fillText(L.cCurve, x2 + 23, ly);
  ctx.restore();
}

function drawFreezeOut(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  p: FrameInfo['palette'],
  dir: 'ltr' | 'rtl',
  narrow: boolean,
  tempRatio: number,
  L: (typeof TEXT)[Lang],
) {
  const leftOuter: Box = narrow ? { x: 0, y: 0, w, h: h * 0.48 } : { x: 0, y: 0, w: w * 0.46, h };
  const rightOuter: Box = narrow ? { x: 0, y: h * 0.48, w, h: h * 0.52 } : { x: w * 0.46, y: 0, w: w * 0.54, h };

  // Left: bar chart of P_n for n = 0..10
  const lBox = insetBox(leftOuter, { l: 48, r: 12, t: 22, b: 42 });
  const lPlot = makePlot(
    lBox,
    { min: -0.6, max: 10.6, ticks: [0, 2, 4, 6, 8, 10], format: (v) => String(v), label: L.levelX },
    { min: 0, max: 1.05, ticks: [0, 0.25, 0.5, 0.75, 1], format: (v) => (v === 0 || v === 1 ? String(v) : v.toFixed(2)), label: L.probY },
  );
  drawAxes(ctx, lPlot, p, { dir });

  const tNow = (tempRatio * EPSILON_REF) / K_B;
  const probs = harmonicLevelProbs(EPSILON_REF, tNow, 11);
  const barW = Math.max(4, (lPlot.px(1) - lPlot.px(0)) * 0.68);
  ctx.save();
  for (let n = 0; n < probs.length; n++) {
    const cx = lPlot.px(n);
    const yTop = lPlot.py(probs[n]);
    const yBot = lPlot.py(0);
    const bh = Math.max(0.5, yBot - yTop);
    ctx.fillStyle = n === 0 ? p.cold : withAlpha(p.cold, 0.5);
    ctx.fillRect(cx - barW / 2, yTop, barW, bh);
    ctx.strokeStyle = p.cold;
    ctx.lineWidth = 1;
    ctx.strokeRect(cx - barW / 2, yTop, barW, bh);
  }
  // Annotate ground-state probability above n = 0 bar
  ctx.font = `600 11px ${p.fontUi}`;
  ctx.fillStyle = p.cold;
  ctx.direction = 'ltr';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'bottom';
  ctx.fillText(`P₀ = ${probs[0].toFixed(2)}`, lPlot.px(0) - barW / 2, Math.max(lBox.y + 12, lPlot.py(probs[0]) - 4));
  ctx.restore();

  // Right: C / k_B vs k_B T / (hbar omega)
  const rBox = insetBox(rightOuter, { l: 50, r: 16, t: 22, b: 42 });
  const rPlot: Plot = makePlot(
    rBox,
    {
      min: 0.05,
      max: 10,
      scale: 'log',
      ticks: [0.1, 1, 10],
      format: (v) => (v < 1 ? '0.1' : String(v)),
      label: L.capX,
    },
    {
      min: 0,
      max: 1.15,
      ticks: [0, 0.25, 0.5, 0.75, 1],
      format: (v) => (v === 0 || v === 1 ? String(v) : v.toFixed(2)),
      label: L.capY,
    },
  );
  drawAxes(ctx, rPlot, p, { dir });

  // Dashed equipartition limit at C / k_B = 1
  drawCurve(ctx, rPlot, () => 1.0, { color: p.ink3, width: 1.4, dash: [6, 4], samples: 2 });
  ctx.save();
  ctx.font = `600 10.5px ${p.fontUi}`;
  ctx.fillStyle = p.ink2;
  ctx.direction = dir;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'bottom';
  ctx.fillText(L.equipartition, rBox.x + 6, rPlot.py(1.0) - 4);
  ctx.restore();

  // Exact Einstein curve
  drawCurve(ctx, rPlot, (r) => harmonicHeatCapacity(EPSILON_REF, (r * EPSILON_REF) / K_B) / K_B, {
    color: p.ink,
    width: 2.3,
    samples: 140,
  });

  // Current operating point marker
  const cNow = harmonicHeatCapacity(EPSILON_REF, tNow) / K_B;
  drawMarker(ctx, rPlot, tempRatio, cNow, p.hot, { guides: true, radius: 5.5 });
}
