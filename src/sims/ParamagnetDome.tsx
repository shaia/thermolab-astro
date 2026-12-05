/**
 * Spin-1/2 paramagnet, entropy dome, and negative temperatures (lesson 12.1, figure 12.1b):
 *   1. `curie`: exact tanh(x) magnetization vs Curie's law alongside the Schottky heat-capacity
 *      peak, plus relative energy fluctuations for N = 1000 spins.
 *   2. `dome`: exact microcanonical entropy dome S(U)/k_B = ln C(100, n) with its red tangent line
 *      and inverse temperature beta*mu*B crossing zero into the T < 0 inverted-population branch.
 *   3. `contact`: isolated 100-spin paramagnet brought into contact with a 200-oscillator Einstein
 *      solid, showing total log-multiplicity ln Omega_tot(k) - max and proving heat always flows
 *      out of a negative-T spin system into any positive-T body (even at 1344 K).
 *
 * Physics comes exclusively from src/physics/partition.ts.
 */

import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Lang } from '~/i18n';
import {
  K_B,
  MU_B,
  curieMagnetization,
  harmonicTemperature,
  paramagnetEnergy,
  paramagnetHeatCapacity,
  paramagnetMagnetization,
  spinEntropyOfEnergy,
  spinSolidContact,
} from '~/physics/partition';
import { subscribeSteps } from '~/ui/steps';
import { useFigureCanvas, type FrameInfo } from './core/canvas';
import { arrow, withAlpha } from './core/ink';
import { polyline } from './core/ising-view';
import { drawAxes, drawCurve, drawMarker, insetBox, makePlot, type Box } from './core/plot';
import SimShell, { Slider } from './core/SimShell';
import { useNarrow } from './core/useNarrow';

export type ParamagnetView = 'curie' | 'dome' | 'contact';
export type SolidPreset = '0.56' | '1.94' | '14.1' | '1344';

export interface ParamagnetDomeProps {
  id?: string;
  lang: Lang;
  view?: ParamagnetView;
  fieldT?: number;
  tempK?: number;
  nFlipped?: number;
  solidPreset?: SolidPreset;
}

const VIEWS: readonly ParamagnetView[] = ['curie', 'dome', 'contact'];
const FIELDS: readonly number[] = [0.5, 1, 5];
const SOLID_PRESETS: readonly SolidPreset[] = ['0.56', '1.94', '14.1', '1344'];
const SOLID_QUANTA: Record<SolidPreset, number> = {
  '0.56': 20,
  '1.94': 200,
  '14.1': 2000,
  '1344': 200_000,
};

const T_MIN = 0.1;
const T_MAX = 300;
const LOG_T_MIN = Math.log10(T_MIN);
const LOG_T_MAX = Math.log10(T_MAX);

const N_DOME = 100;
const B_DOME = 1; // T
const N_SOLID_OSC = 200;
const FLUCT_N = 1000;
const SCHOTTKY_PEAK_R = 1 / 1.19967864; // k_B T / (mu B) ≈ 0.8336
const SCHOTTKY_PEAK_C = (1.19967864 / Math.cosh(1.19967864)) ** 2; // ≈ 0.4392

/** Exact microcanonical S(U) and beta(U) for 100 spin-1/2 moments in B = 1 T. */
const DOME = spinEntropyOfEnergy(N_DOME, MU_B, B_DOME);
const DOME_U: readonly number[] = DOME.nFlipped.map((n) => 2 * n - N_DOME);
const DOME_S: readonly number[] = DOME.entropy.map((s) => s / K_B);
const DOME_BETA_DIM: readonly number[] = DOME.beta.map((b) => b * MU_B * B_DOME);
const DOME_U_POS: readonly number[] = DOME_U.slice(1, 51);
const DOME_B_POS: readonly number[] = DOME_BETA_DIM.slice(1, 51);
const DOME_U_NEG: readonly number[] = DOME_U.slice(50, N_DOME);
const DOME_B_NEG: readonly number[] = DOME_BETA_DIM.slice(50, N_DOME);

const lri = (s: string) => `\u2066${s}\u2069`;

const clampTemp = (v: number) => Math.min(T_MAX, Math.max(T_MIN, v));
const clampFlipped = (v: number) => Math.min(99, Math.max(1, Math.round(v)));
const clampContactN = (v: number) => Math.min(95, Math.max(10, Math.round(v)));

function parsePreset(v: unknown, fallback: SolidPreset): SolidPreset {
  if (typeof v === 'string' && (SOLID_PRESETS as readonly string[]).includes(v)) return v as SolidPreset;
  if (typeof v === 'number' && Number.isFinite(v)) {
    const match = SOLID_PRESETS.find((p) => Math.abs(Number(p) - v) / Math.max(v, 0.01) < 0.05);
    if (match) return match;
  }
  return fallback;
}

function fmtFrac(v: number): string {
  const a = Math.abs(v);
  if (a === 0) return '0.000';
  if (a < 1e-4) return v.toExponential(2);
  if (a < 0.01) return v.toFixed(5);
  if (a < 10) return v.toFixed(3);
  return v.toFixed(2);
}

function fmtFluct(v: number): string {
  if (!Number.isFinite(v)) return '∞';
  if (v < 1e-3) return v.toExponential(2);
  if (v < 0.1) return v.toFixed(4);
  if (v < 10) return v.toFixed(3);
  return v.toFixed(1);
}

function fmtSignedTemp(beta: number): string {
  if (!Number.isFinite(beta) || Math.abs(beta) < 1e-12) return '±∞';
  const t = 1 / (K_B * beta);
  const sign = t > 0 ? '+' : '−';
  const a = Math.abs(t);
  const body = a >= 100 ? a.toFixed(0) : a >= 10 ? a.toFixed(1) : a.toFixed(2);
  return `${sign}${body}`;
}

function fmtPositiveTemp(t: number): string {
  if (t >= 100) return t.toFixed(0);
  if (t >= 10) return t.toFixed(1);
  return t.toFixed(2);
}

function fmtSignedBeta(b: number): string {
  if (Math.abs(b) < 1e-9) return '0.000';
  return `${b > 0 ? '+' : '−'}${Math.abs(b).toFixed(3)}`;
}

function fmtSignedInt(n: number): string {
  if (n === 0) return '0';
  return `${n > 0 ? '+' : '−'}${Math.abs(n)}`;
}

function fmtSignedFloat(v: number, digits = 2): string {
  if (!Number.isFinite(v)) return '—';
  if (Math.abs(v) < 10 ** -(digits + 1)) return (0).toFixed(digits);
  return `${v > 0 ? '+' : '−'}${Math.abs(v).toFixed(digits)}`;
}

const TEXT = {
  en: {
    label: 'Live figure: spin-1/2 paramagnet magnetization and Schottky peak, microcanonical entropy dome with negative temperatures, and spin-solid thermal contact.',
    viewsLabel: 'Figure mode',
    views: {
      curie: 'Curie law & Schottky',
      dome: 'Entropy dome (T < 0)',
      contact: 'Spin–solid contact',
    } satisfies Record<ParamagnetView, string>,
    fieldLabel: 'Field B',
    tempSlider: 'Temperature T',
    flippedSlider: 'Flipped spins n (N = 100)',
    initFlippedSlider: 'Initial flipped spins n_init',
    solidLabel: 'Solid T_init',
    sweep: 'Sweep n',
    pause: 'Pause',
    exactTanh: 'tanh x',
    curieLaw: 'Curie x',
    satLabel: 'saturation',
    schottkyPeak: 'peak 0.439',
    magX: 'μB / (k_B T)',
    magY: 'M / (Nμ)',
    schX: 'k_B T / (μB)',
    schY: 'C / (Nk_B)',
    domeX: 'U / (μB)',
    domeSY: 'S / k_B',
    domeBY: 'βμB',
    posT: 'T > 0',
    negT: 'T < 0',
    contactX: 'final flipped spins k',
    contactY: 'ln Ω_tot(k) − max',
    startLabel: 'start',
    heatOut: 'Q → solid',
    magFrac: 'M / (Nμ)',
    curieFrac: 'Curie μB/(k_B T)',
    schottkyC: 'C / (Nk_B)',
    fluctRel: 'σ_E / |U| (N = 1000)',
    domeN: 'n',
    domeS: 'S / k_B',
    domeBeta: 'βμB',
    domeT: 'T (K)',
    contactTSpin: 'T_spin (K)',
    contactTSolid: 'T_solid (K)',
    contactKStar: 'k*',
    contactQOut: 'quanta → solid',
    contactDln: 'Δ ln Ω (+1 out)',
  },
  he: {
    label: 'איור חי: מגנוט ואנומליית שוטקי של פרמגנט ספין-חצי, כיפת האנטרופיה וטמפרטורה שלילית, ומגע תרמי בין ספינים הפוכים למוצק.',
    viewsLabel: 'מצב תצוגה',
    views: {
      curie: 'חוק קירי ואנומליית שוטקי',
      dome: `כיפת האנטרופיה (${lri('T < 0')})`,
      contact: 'מגע ספינים–מוצק',
    } satisfies Record<ParamagnetView, string>,
    fieldLabel: `שדה מגנטי ${lri('B')}`,
    tempSlider: `טמפרטורה ${lri('T')}`,
    flippedSlider: `ספינים הפוכים ${lri('n')} (${lri('N = 100')})`,
    initFlippedSlider: `ספינים הפוכים בהתחלה ${lri('n_init')}`,
    solidLabel: 'טמפרטורת המוצק',
    sweep: `סריקת ${lri('n')}`,
    pause: 'עצירה',
    exactTanh: lri('tanh x'),
    curieLaw: `חוק קירי ${lri('x')}`,
    satLabel: 'רוויה',
    schottkyPeak: `שיא ${lri('0.439')}`,
    magX: lri('μB / (k_B T)'),
    magY: lri('M / (Nμ)'),
    schX: lri('k_B T / (μB)'),
    schY: lri('C / (Nk_B)'),
    domeX: lri('U / (μB)'),
    domeSY: lri('S / k_B'),
    domeBY: lri('βμB'),
    posT: lri('T > 0'),
    negT: `טמפרטורה שלילית ${lri('T < 0')}`,
    contactX: `ספינים הפוכים בסוף ${lri('k')}`,
    contactY: lri('ln Ω_tot(k) − max'),
    startLabel: 'התחלה',
    heatOut: 'חום ← מוצק',
    magFrac: `מגנוט ${lri('M / (Nμ)')}`,
    curieFrac: `חוק קירי ${lri('μB/(k_B T)')}`,
    schottkyC: `אנומליית שוטקי ${lri('C/(Nk_B)')}`,
    fluctRel: `פלוקטואציה ${lri('σ_E / |U|')} (${lri('N = 1000')})`,
    domeN: lri('n'),
    domeS: lri('S / k_B'),
    domeBeta: lri('βμB'),
    domeT: `טמפרטורה ${lri('T (K)')}`,
    contactTSpin: `ספינים ${lri('T_spin (K)')}`,
    contactTSolid: `מוצק ${lri('T_solid (K)')}`,
    contactKStar: lri('k*'),
    contactQOut: 'קוונטים למוצק',
    contactDln: `${lri('Δ ln Ω')} (קוונט החוצה)`,
  },
} satisfies Record<Lang, unknown>;

interface State {
  view: ParamagnetView;
  fieldT: number;
  tempK: number;
  nFlipped: number;
  solidPreset: SolidPreset;
}

const fromProps = (p: ParamagnetDomeProps): State => ({
  view: p.view && (VIEWS as readonly string[]).includes(p.view) ? p.view : 'curie',
  fieldT: typeof p.fieldT === 'number' && Number.isFinite(p.fieldT) && p.fieldT > 0 ? p.fieldT : 1,
  tempK: typeof p.tempK === 'number' && Number.isFinite(p.tempK) ? clampTemp(p.tempK) : 1,
  nFlipped: typeof p.nFlipped === 'number' && Number.isFinite(p.nFlipped) ? clampFlipped(p.nFlipped) : 85,
  solidPreset: parsePreset(p.solidPreset, '1344'),
});

export default function ParamagnetDome(props: ParamagnetDomeProps) {
  const figId = props.id ?? 'fig-12-1b';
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
  const sweepFloat = useRef(state.nFlipped);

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
            view: typeof st.view === 'string' && (VIEWS as readonly string[]).includes(st.view) ? (st.view as ParamagnetView) : cur.view,
            fieldT: typeof st.fieldT === 'number' && Number.isFinite(st.fieldT) && st.fieldT > 0 ? st.fieldT : cur.fieldT,
            tempK: typeof st.tempK === 'number' && Number.isFinite(st.tempK) ? clampTemp(st.tempK) : cur.tempK,
            nFlipped: typeof st.nFlipped === 'number' && Number.isFinite(st.nFlipped) ? clampFlipped(st.nFlipped) : cur.nFlipped,
            solidPreset: parsePreset(st.solidPreset, cur.solidPreset),
          };
          stateRef.current = next;
          sweepFloat.current = next.nFlipped;
          return next;
        });
      }),
    [figId],
  );

  // Curie view quantities
  const curieData = useMemo(() => {
    const magFrac = paramagnetMagnetization(1, MU_B, state.fieldT, state.tempK) / MU_B;
    const curieFrac = curieMagnetization(1, MU_B, state.fieldT, state.tempK) / MU_B;
    const schottkyC = paramagnetHeatCapacity(1, MU_B, state.fieldT, state.tempK) / K_B;
    const cN = paramagnetHeatCapacity(FLUCT_N, MU_B, state.fieldT, state.tempK);
    const sigmaE = Math.sqrt(K_B * state.tempK * state.tempK * cN);
    const uAbs = Math.abs(paramagnetEnergy(FLUCT_N, MU_B, state.fieldT, state.tempK));
    const fluctRel = uAbs > 0 ? sigmaE / uAbs : Infinity;
    return { magFrac, curieFrac, schottkyC, fluctRel };
  }, [state.fieldT, state.tempK]);

  // Contact view quantities
  const contactNInit = clampContactN(state.nFlipped);
  const contactData = useMemo(() => {
    const qSolid = SOLID_QUANTA[state.solidPreset];
    const contact = spinSolidContact(N_DOME, contactNInit, N_SOLID_OSC, qSolid);
    const tSolid = harmonicTemperature((qSolid / N_SOLID_OSC) * (2 * MU_B * B_DOME), 2 * MU_B * B_DOME);
    const betaSpin = DOME.beta[contactNInit];
    return { contact, tSolid, betaSpin };
  }, [contactNInit, state.solidPreset]);

  const draw = ({ ctx, view, palette: p, t }: FrameInfo) => {
    // Advance dome n-sweep animation when active
    if (playingRef.current && stateRef.current.view === 'dome') {
      if (lastAnimT.current !== null && t > lastAnimT.current) {
        const dt = Math.min(0.05, t - lastAnimT.current);
        const rate = 98 / 7.5; // full 1 -> 99 sweep in ~7.5 s
        sweepFloat.current += rate * dt;
        if (sweepFloat.current >= 99) {
          sweepFloat.current = 99;
          update({ nFlipped: 99 });
          setPlaying(false);
          playingRef.current = false;
        } else {
          const nextN = clampFlipped(sweepFloat.current);
          if (nextN !== stateRef.current.nFlipped) {
            update({ nFlipped: nextN });
          }
        }
      }
      lastAnimT.current = t;
    } else {
      lastAnimT.current = null;
    }

    const st = stateRef.current;
    if (st.view === 'curie') {
      drawCurieView(ctx, view.w, view.h, p, dir, narrow, st.fieldT, st.tempK, L);
    } else if (st.view === 'dome') {
      drawDomeView(ctx, view.w, view.h, p, dir, narrow, st.nFlipped, L);
    } else {
      const nInit = clampContactN(st.nFlipped);
      const qSolid = SOLID_QUANTA[st.solidPreset];
      const c = spinSolidContact(N_DOME, nInit, N_SOLID_OSC, qSolid);
      drawContactView(ctx, view.w, view.h, p, dir, narrow, c, L);
    }
  };

  const { canvasRef, invalidate } = useFigureCanvas(draw, {
    worldWidth: 1,
    worldHeight: 1,
    animate: playing && state.view === 'dome',
  });

  useEffect(() => {
    invalidate();
  }, [state, narrow, playing, props.lang, invalidate]);

  const aspect = state.view === 'contact' ? (narrow ? 1.05 : 1.65) : narrow ? 0.78 : 1.85;

  const togglePlay = () => {
    if (playing) {
      setPlaying(false);
      playingRef.current = false;
    } else {
      if (state.nFlipped >= 98) {
        sweepFloat.current = 1;
        update({ nFlipped: 1 });
      } else {
        sweepFloat.current = state.nFlipped;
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
    sweepFloat.current = base.nFlipped;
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
          {state.view === 'curie' && (
            <>
              <span>
                {L.magFrac}:{' '}
                <bdi dir="ltr">
                  <b class="q" data-testid="mag-frac">
                    {fmtFrac(curieData.magFrac)}
                  </b>
                </bdi>
              </span>
              <span>
                {L.curieFrac}:{' '}
                <bdi dir="ltr">
                  <b class="q" data-testid="curie-frac">
                    {fmtFrac(curieData.curieFrac)}
                  </b>
                </bdi>
              </span>
              <span>
                {L.schottkyC}:{' '}
                <bdi dir="ltr">
                  <b class="q" data-testid="schottky-c">
                    {fmtFrac(curieData.schottkyC)}
                  </b>
                </bdi>
              </span>
              <span>
                {L.fluctRel}:{' '}
                <bdi dir="ltr">
                  <b class="q" data-testid="fluct-rel">
                    {fmtFluct(curieData.fluctRel)}
                  </b>
                </bdi>
              </span>
            </>
          )}

          {state.view === 'dome' && (
            <>
              <span>
                {L.domeN}:{' '}
                <bdi dir="ltr">
                  <b class="q" data-testid="dome-n">
                    {state.nFlipped}
                  </b>
                </bdi>
              </span>
              <span>
                {L.domeS}:{' '}
                <bdi dir="ltr">
                  <b class="q" data-testid="dome-s">
                    {DOME_S[state.nFlipped].toFixed(2)}
                  </b>
                </bdi>
              </span>
              <span>
                {L.domeBeta}:{' '}
                <bdi dir="ltr">
                  <b class="q" data-testid="dome-beta">
                    {fmtSignedBeta(DOME_BETA_DIM[state.nFlipped])}
                  </b>
                </bdi>
              </span>
              <span>
                {L.domeT}:{' '}
                <bdi dir="ltr">
                  <b class="q" data-testid="dome-t">
                    {fmtSignedTemp(DOME.beta[state.nFlipped])}
                  </b>
                </bdi>
              </span>
            </>
          )}

          {state.view === 'contact' && (
            <>
              <span>
                {L.contactTSpin}:{' '}
                <bdi dir="ltr">
                  <b class="q" data-testid="contact-t-spin">
                    {fmtSignedTemp(contactData.betaSpin)}
                  </b>
                </bdi>
              </span>
              <span>
                {L.contactTSolid}:{' '}
                <bdi dir="ltr">
                  <b class="q" data-testid="contact-t-solid">
                    {fmtPositiveTemp(contactData.tSolid)}
                  </b>
                </bdi>
              </span>
              <span>
                {L.contactKStar}:{' '}
                <bdi dir="ltr">
                  <b class="q" data-testid="contact-k-star">
                    {contactData.contact.mostProbableFlipped}
                  </b>
                </bdi>
              </span>
              <span>
                {L.contactQOut}:{' '}
                <bdi dir="ltr">
                  <b class="q" data-testid="contact-q-out">
                    {fmtSignedInt(contactData.contact.energyToSolid)}
                  </b>
                </bdi>
              </span>
              <span>
                {L.contactDln}:{' '}
                <bdi dir="ltr">
                  <b class="q" data-testid="contact-dln-omega">
                    {fmtSignedFloat(contactData.contact.logOmegaStepOut, 2)}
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
                  if (v !== 'dome') {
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

          {state.view === 'curie' && (
            <>
              <div class="group" role="group" aria-label={L.fieldLabel}>
                <span class="slider-label">{L.fieldLabel}</span>
                {FIELDS.map((b) => (
                  <button
                    key={b}
                    type="button"
                    class={`toggle ${Math.abs(state.fieldT - b) < 1e-6 ? 'on' : ''}`}
                    data-field={String(b)}
                    aria-pressed={Math.abs(state.fieldT - b) < 1e-6}
                    onClick={() => update({ fieldT: b })}
                  >
                    <bdi dir="ltr">{b} T</bdi>
                  </button>
                ))}
              </div>
              <Slider
                label={L.tempSlider}
                min={LOG_T_MIN}
                max={LOG_T_MAX}
                step={0.005}
                value={Math.log10(state.tempK)}
                format={(lv) => {
                  const t = 10 ** lv;
                  return `${t >= 100 ? t.toFixed(0) : t >= 10 ? t.toFixed(1) : t.toFixed(2)} K`;
                }}
                onChange={(lv) => update({ tempK: clampTemp(10 ** lv) })}
              />
            </>
          )}

          {state.view === 'dome' && (
            <>
              <Slider
                label={L.flippedSlider}
                min={1}
                max={99}
                step={1}
                value={state.nFlipped}
                format={(v) => String(Math.round(v))}
                onChange={(v) => {
                  setPlaying(false);
                  playingRef.current = false;
                  const n = clampFlipped(v);
                  sweepFloat.current = n;
                  update({ nFlipped: n });
                }}
              />
              <div class="group">
                <button type="button" class={`toggle ${playing ? 'on' : ''}`} aria-pressed={playing} onClick={togglePlay}>
                  {playing ? L.pause : L.sweep}
                </button>
              </div>
            </>
          )}

          {state.view === 'contact' && (
            <>
              <div class="group" role="group" aria-label={L.solidLabel}>
                <span class="slider-label">{L.solidLabel}</span>
                {SOLID_PRESETS.map((pr) => (
                  <button
                    key={pr}
                    type="button"
                    class={`toggle ${state.solidPreset === pr ? 'on' : ''}`}
                    data-preset={pr}
                    aria-pressed={state.solidPreset === pr}
                    onClick={() => update({ solidPreset: pr })}
                  >
                    <bdi dir="ltr">{pr} K</bdi>
                  </button>
                ))}
              </div>
              <Slider
                label={L.initFlippedSlider}
                min={10}
                max={95}
                step={1}
                value={contactNInit}
                format={(v) => String(Math.round(v))}
                onChange={(v) => update({ nFlipped: clampContactN(v) })}
              />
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

function drawCurieView(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  p: FrameInfo['palette'],
  dir: 'ltr' | 'rtl',
  narrow: boolean,
  fieldT: number,
  tempK: number,
  L: (typeof TEXT)[Lang],
) {
  const leftOuter: Box = narrow ? { x: 0, y: 0, w, h: h * 0.5 } : { x: 0, y: 0, w: w * 0.5, h };
  const rightOuter: Box = narrow ? { x: 0, y: h * 0.5, w, h: h * 0.5 } : { x: w * 0.5, y: 0, w: w * 0.5, h };

  // Left: M / (N mu) vs x = mu B / (k_B T)
  const lBox = insetBox(leftOuter, { l: 50, r: 14, t: 28, b: 42 });
  const lPlot = makePlot(
    lBox,
    { min: 0, max: 4, ticks: [0, 1, 2, 3, 4], format: (v) => String(v), label: L.magX },
    { min: 0, max: 1.15, ticks: [0, 0.25, 0.5, 0.75, 1], format: (v) => (v === 0 || v === 1 ? String(v) : v.toFixed(2)), label: L.magY },
  );
  drawAxes(ctx, lPlot, p, { dir });

  // Dotted saturation line at 1.0
  drawCurve(ctx, lPlot, () => 1.0, { color: p.ink3, width: 1.3, dash: [3, 4], samples: 2 });
  // Dashed Curie line y = x clipped to 1.15
  drawCurve(ctx, lPlot, (x) => (x <= 1.15 ? x : NaN), { color: p.heat, width: 1.7, dash: [6, 4], samples: 40 });
  // Exact tanh(x)
  drawCurve(ctx, lPlot, (x) => Math.tanh(x), { color: p.cold, width: 2.3, samples: 120 });

  // Legend above left plot
  ctx.save();
  ctx.font = `600 11px ${p.fontUi}`;
  ctx.direction = dir;
  ctx.textBaseline = 'middle';
  const ly = lBox.y - 13;
  ctx.strokeStyle = p.cold;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(lBox.x + 2, ly);
  ctx.lineTo(lBox.x + 18, ly);
  ctx.stroke();
  ctx.fillStyle = p.cold;
  ctx.textAlign = 'left';
  ctx.fillText(L.exactTanh, lBox.x + 22, ly);
  const w1 = ctx.measureText(L.exactTanh).width;
  const x2 = lBox.x + 34 + w1;
  ctx.strokeStyle = p.heat;
  ctx.setLineDash([5, 3]);
  ctx.beginPath();
  ctx.moveTo(x2, ly);
  ctx.lineTo(x2 + 16, ly);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = p.heat;
  ctx.fillText(L.curieLaw, x2 + 20, ly);
  ctx.restore();

  // Current point marker
  const xNow = (MU_B * fieldT) / (K_B * tempK);
  const mNow = Math.tanh(xNow);
  if (xNow <= 4) {
    drawMarker(ctx, lPlot, xNow, mNow, p.hot, { guides: true, radius: 5.2 });
  } else {
    drawMarker(ctx, lPlot, 4, mNow, p.hot, { guides: false, radius: 4.5 });
    ctx.save();
    ctx.font = `600 10.5px ${p.fontUi}`;
    ctx.fillStyle = p.hot;
    ctx.direction = 'ltr';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    ctx.fillText(`x = ${xNow.toFixed(1)} →`, lBox.x + lBox.w - 4, lPlot.py(mNow) + 6);
    ctx.restore();
  }

  // Right: Schottky heat capacity C / (N k_B) vs k_B T / (mu B)
  const rBox = insetBox(rightOuter, { l: 50, r: 16, t: 28, b: 42 });
  const rPlot = makePlot(
    rBox,
    {
      min: 0.1,
      max: 20,
      scale: 'log',
      ticks: [0.1, 1, 10],
      format: (v) => (v < 1 ? '0.1' : String(v)),
      label: L.schX,
    },
    { min: 0, max: 0.52, ticks: [0, 0.1, 0.2, 0.3, 0.4, 0.5], format: (v) => (v === 0 ? '0' : v.toFixed(1)), label: L.schY },
  );
  drawAxes(ctx, rPlot, p, { dir });

  // Peak vertical guide at r ≈ 0.834, C ≈ 0.439
  ctx.save();
  const pxPeak = rPlot.px(SCHOTTKY_PEAK_R);
  const pyPeak = rPlot.py(SCHOTTKY_PEAK_C);
  ctx.strokeStyle = withAlpha(p.ink3, 0.75);
  ctx.lineWidth = 1.2;
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(pxPeak, rBox.y + rBox.h);
  ctx.lineTo(pxPeak, pyPeak);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.font = `600 10.5px ${p.fontUi}`;
  ctx.fillStyle = p.ink2;
  ctx.direction = dir;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'bottom';
  ctx.fillText(L.schottkyPeak, pxPeak + 5, pyPeak - 3);
  ctx.restore();

  // Exact Schottky curve
  drawCurve(
    ctx,
    rPlot,
    (r) => {
      const x = 1 / r;
      const c = Math.cosh(Math.min(x, 350));
      const ratio = x / c;
      return ratio * ratio;
    },
    { color: p.entropy, width: 2.3, samples: 140 },
  );

  const rNow = 1 / xNow;
  const cNow = paramagnetHeatCapacity(1, MU_B, fieldT, tempK) / K_B;
  if (rNow >= 0.1 && rNow <= 20) {
    drawMarker(ctx, rPlot, rNow, cNow, p.hot, { guides: true, radius: 5.2 });
  } else {
    const rPin = rNow < 0.1 ? 0.1 : 20;
    drawMarker(ctx, rPlot, rPin, cNow, p.hot, { guides: false, radius: 4.5 });
    ctx.save();
    ctx.font = `600 10.5px ${p.fontUi}`;
    ctx.fillStyle = p.hot;
    ctx.direction = 'ltr';
    ctx.textAlign = rNow < 0.1 ? 'left' : 'right';
    ctx.textBaseline = 'bottom';
    const note = rNow < 0.1 ? `← ${rNow.toFixed(2)}` : `${rNow >= 100 ? rNow.toFixed(0) : rNow.toFixed(1)} →`;
    ctx.fillText(note, rNow < 0.1 ? rBox.x + 4 : rBox.x + rBox.w - 4, Math.min(rBox.y + rBox.h - 6, rPlot.py(cNow) - 7));
    ctx.restore();
  }
}

function drawDomeView(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  p: FrameInfo['palette'],
  dir: 'ltr' | 'rtl',
  narrow: boolean,
  nFlipped: number,
  L: (typeof TEXT)[Lang],
) {
  const leftOuter: Box = narrow ? { x: 0, y: 0, w, h: h * 0.5 } : { x: 0, y: 0, w: w * 0.5, h };
  const rightOuter: Box = narrow ? { x: 0, y: h * 0.5, w, h: h * 0.5 } : { x: w * 0.5, y: 0, w: w * 0.5, h };

  // Left: Entropy dome S / k_B vs U / (mu B)
  const lBox = insetBox(leftOuter, { l: 48, r: 14, t: 22, b: 42 });
  const lPlot = makePlot(
    lBox,
    { min: -100, max: 100, ticks: [-100, -50, 0, 50, 100], format: (v) => String(v), label: L.domeX },
    { min: 0, max: 74, ticks: [0, 20, 40, 60], format: (v) => String(v), label: L.domeSY },
  );

  // Shaded negative-T right half (U > 0)
  const xZeroL = lPlot.px(0);
  ctx.save();
  ctx.fillStyle = withAlpha(p.hot, 0.08);
  ctx.fillRect(xZeroL, lBox.y, lBox.x + lBox.w - xZeroL, lBox.h);
  ctx.restore();

  drawAxes(ctx, lPlot, p, { dir });

  // Centerline at U = 0
  ctx.save();
  ctx.strokeStyle = p.ink3;
  ctx.lineWidth = 1.2;
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(xZeroL, lBox.y);
  ctx.lineTo(xZeroL, lBox.y + lBox.h);
  ctx.stroke();
  ctx.setLineDash([]);

  // Region labels T > 0 and T < 0
  ctx.font = `600 10.5px ${p.fontUi}`;
  ctx.textBaseline = 'top';
  ctx.direction = 'ltr';
  ctx.fillStyle = p.cold;
  ctx.textAlign = 'center';
  ctx.fillText(L.posT, (lBox.x + xZeroL) / 2, lBox.y + 5);
  ctx.direction = dir;
  ctx.fillStyle = p.hot;
  ctx.fillText(narrow ? lri('T < 0') : L.negT, (xZeroL + lBox.x + lBox.w) / 2, lBox.y + 5);
  ctx.restore();

  // Exact dome polyline
  polyline(ctx, lPlot, DOME_U, DOME_S, p.ink, 2.3);

  // Red tangent segment at current n
  const uNow = DOME_U[nFlipped];
  const sNow = DOME_S[nFlipped];
  const slope = DOME_BETA_DIM[nFlipped]; // ds/du = beta * mu * B
  const du = 28;
  ctx.save();
  ctx.beginPath();
  ctx.rect(lBox.x, lBox.y, lBox.w, lBox.h);
  ctx.clip();
  ctx.strokeStyle = p.hot;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(lPlot.px(uNow - du), lPlot.py(sNow - slope * du));
  ctx.lineTo(lPlot.px(uNow + du), lPlot.py(sNow + slope * du));
  ctx.stroke();
  ctx.restore();
  drawMarker(ctx, lPlot, uNow, sNow, p.hot, { radius: 5.2 });

  // Right: beta * mu * B vs U / (mu B)
  const rBox = insetBox(rightOuter, { l: 48, r: 14, t: 22, b: 42 });
  const rPlot = makePlot(
    rBox,
    { min: -100, max: 100, ticks: [-100, -50, 0, 50, 100], format: (v) => String(v), label: L.domeX },
    { min: -2.4, max: 2.4, ticks: [-2, -1, 0, 1, 2], format: (v) => String(v), label: L.domeBY },
  );

  // Shaded negative-beta quadrant (U > 0, beta < 0)
  const xZeroR = rPlot.px(0);
  const yZeroR = rPlot.py(0);
  ctx.save();
  ctx.fillStyle = withAlpha(p.hot, 0.08);
  ctx.fillRect(xZeroR, yZeroR, rBox.x + rBox.w - xZeroR, rBox.y + rBox.h - yZeroR);
  ctx.restore();

  drawAxes(ctx, rPlot, p, { dir });

  // Dashed zero lines
  ctx.save();
  ctx.strokeStyle = p.ink3;
  ctx.lineWidth = 1.2;
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(rBox.x, yZeroR);
  ctx.lineTo(rBox.x + rBox.w, yZeroR);
  ctx.moveTo(xZeroR, rBox.y);
  ctx.lineTo(xZeroR, rBox.y + rBox.h);
  ctx.stroke();
  ctx.restore();

  // Positive-T branch in blue, negative-T branch in red
  polyline(ctx, rPlot, DOME_U_POS, DOME_B_POS, p.cold, 2.3);
  polyline(ctx, rPlot, DOME_U_NEG, DOME_B_NEG, p.hot, 2.3);

  drawMarker(ctx, rPlot, uNow, slope, p.hot, { guides: true, radius: 5.2 });
}

function drawContactView(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  p: FrameInfo['palette'],
  dir: 'ltr' | 'rtl',
  narrow: boolean,
  contact: ReturnType<typeof spinSolidContact>,
  L: (typeof TEXT)[Lang],
) {
  const kStar = contact.mostProbableFlipped;
  const nInit = contact.initialFlipped;
  const maxLog = contact.logOmegaTotal[kStar];
  const relLog = contact.logOmegaTotal.map((v) => v - maxLog);

  const startDrop = Math.abs(relLog[nInit] ?? 0);
  const yMin = -Math.min(260, Math.max(20, Math.ceil((startDrop * 1.28) / 10) * 10));
  const yMax = Math.abs(yMin) * 0.16;

  const box = insetBox({ x: 0, y: 0, w, h }, { l: 58, r: 16, t: 26, b: 44 });
  const plot = makePlot(
    box,
    { min: 0, max: N_DOME, ticks: [0, 20, 40, 60, 80, 100], format: (v) => String(v), label: L.contactX },
    { min: yMin, max: yMax },
  );
  drawAxes(ctx, plot, p, { dir });

  // Draw y-axis title clear of wide negative tick labels (-200)
  ctx.save();
  ctx.font = `600 12px ${p.fontUi}`;
  ctx.fillStyle = p.ink;
  ctx.direction = dir;
  ctx.textAlign = 'center';
  ctx.translate(box.x - 50, box.y + box.h / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.textBaseline = 'top';
  ctx.fillText(L.contactY, 0, 0);
  ctx.restore();

  // Subtle vertical dotted line at k = 50 (T = ±infinity boundary)
  ctx.save();
  const xHalf = plot.px(50);
  ctx.strokeStyle = withAlpha(p.ink3, 0.7);
  ctx.lineWidth = 1.1;
  ctx.setLineDash([2, 4]);
  ctx.beginPath();
  ctx.moveTo(xHalf, box.y);
  ctx.lineTo(xHalf, box.y + box.h);
  ctx.stroke();
  ctx.restore();

  // Filled area under relLog curve (clipped to box)
  ctx.save();
  ctx.beginPath();
  ctx.rect(box.x, box.y, box.w, box.h);
  ctx.clip();
  ctx.fillStyle = withAlpha(p.entropy, 0.13);
  ctx.beginPath();
  ctx.moveTo(plot.px(contact.nFlipped[0]), box.y + box.h);
  for (let i = 0; i < contact.nFlipped.length; i++) {
    ctx.lineTo(plot.px(contact.nFlipped[i]), plot.py(relLog[i]));
  }
  ctx.lineTo(plot.px(contact.nFlipped[contact.nFlipped.length - 1]), box.y + box.h);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Curve
  polyline(ctx, plot, contact.nFlipped, relLog, p.entropy, 2.4);

  // Vertical dashed line at k = nInit (start)
  const xStart = plot.px(nInit);
  const yStart = Math.min(box.y + box.h - 2, plot.py(relLog[nInit]));
  ctx.save();
  ctx.strokeStyle = p.hot;
  ctx.lineWidth = 1.5;
  ctx.setLineDash([5, 4]);
  ctx.beginPath();
  ctx.moveTo(xStart, box.y + 4);
  ctx.lineTo(xStart, box.y + box.h);
  ctx.stroke();
  ctx.setLineDash([]);
  // Open circle at starting point on curve
  ctx.fillStyle = p.paper;
  ctx.strokeStyle = p.hot;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.arc(xStart, yStart, 4.8, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Label start line
  ctx.font = `600 ${narrow ? 10.5 : 11.5}px ${p.fontUi}`;
  ctx.fillStyle = p.hot;
  ctx.direction = dir;
  ctx.textBaseline = 'top';
  ctx.textAlign = xStart > box.x + box.w - 64 ? 'right' : 'left';
  const startTxt = `${L.startLabel} (${lri(`n = ${nInit}`)})`;
  ctx.fillText(startTxt, xStart + (xStart > box.x + box.w - 64 ? -6 : 6), box.y + 6);
  ctx.restore();

  // Peak marker at k*
  const xPeak = plot.px(kStar);
  const yPeak = plot.py(0);
  drawMarker(ctx, plot, kStar, 0, p.work, { radius: 5.8 });

  // Peak label
  ctx.save();
  ctx.font = `600 ${narrow ? 11 : 12}px ${p.fontUi}`;
  ctx.fillStyle = p.work;
  ctx.direction = 'ltr';
  ctx.textBaseline = 'bottom';
  ctx.textAlign = xPeak < box.x + 50 ? 'left' : 'center';
  ctx.fillText(`k* = ${kStar}`, xPeak, yPeak - 8);
  ctx.restore();

  // Horizontal flow arrow from start k = nInit to equilibrium k*
  if (Math.abs(xStart - xPeak) > 16) {
    const yArrow = box.y + box.h * 0.24;
    arrow(ctx, xStart - Math.sign(xStart - xPeak) * 5, yArrow, xPeak + Math.sign(xStart - xPeak) * 6, yArrow, {
      color: p.hot,
      width: 2.2,
      head: 9,
    });
    ctx.save();
    ctx.font = `600 ${narrow ? 10.5 : 11.5}px ${p.fontUi}`;
    ctx.fillStyle = p.hot;
    ctx.direction = dir;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    const flowLabel = kStar < nInit ? L.heatOut : lri(`→ k*`);
    ctx.fillText(flowLabel, (xStart + xPeak) / 2, yArrow - 5);
    ctx.restore();
  }
}
