/**
 * The Ehrenfest two-box urn: approach to equilibrium and finite-N fluctuations
 * (lesson 8.1, figure fig-8-1a).
 *
 * Pure physics from src/physics/multiplicity.ts (`runTwoBox`, `logMultiplicity`, `peakRelativeWidth`).
 * Left panel: the two chambers (Left / Right) showing `n` and `N − n` particles plus an occupancy bar.
 * Right panel: trace of `n(t)/N` against step `t` with the `0.5` equilibrium line and the shaded
 * Gaussian band `0.5 ± 1/(2√N)`.
 *
 * Renders deterministically on load with the full trace settled at `cursor = nSteps`, and offers
 * Play/Pause replay from `0` to `nSteps`, Step, Reset, and New Seed controls.
 * Steps may set `{ nObjects, nStart, nSteps, seed }`.
 */

import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Lang } from '~/i18n';
import { logMultiplicity, peakRelativeWidth, runTwoBox } from '~/physics/multiplicity';
import { motionAllowed } from '~/progress/settings';
import { markTask } from '~/progress/store';
import { subscribeSteps } from '~/ui/steps';
import { useFigureCanvas, type FrameInfo } from './core/canvas';
import { withAlpha } from './core/ink';
import { drawAxes, insetBox, makePlot, niceTicks } from './core/plot';
import SimShell, { Slider, type TaskDef } from './core/SimShell';
import { useNarrow } from './core/useNarrow';

export type EhrenfestTaskId = 'equilibrate' | 'spread-n' | 'starting-split';

export interface EhrenfestUrnProps {
  id?: string;
  lang: Lang;
  nObjects?: number;
  nStart?: number;
  nSteps?: number;
  seed?: number;
  tasks?: EhrenfestTaskId[];
}

const N_MIN = 10;
const N_MAX = 400;
const STEPS_MIN = 100;
const STEPS_MAX = 50000;
const REPLAY_SECONDS = 6;

const iso = (s: string) => `⁦${s}⁩`;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

const cleanInt = (v: unknown, lo: number, hi: number, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v), lo, hi) : fallback;

/** Low-discrepancy R2 quasirandom 2D point in (0, 1)^2 for flicker-free particle placement. */
function r2Point(index: number, offset: number): [number, number] {
  const k = index + 0.5 + offset;
  const x = (k * 0.7548776662466927) % 1;
  const y = (k * 0.5698402909980532) % 1;
  return [x, y];
}

const TEXT = {
  en: {
    task: {
      equilibrate: 'Replay the urn from all particles on the left. How quickly does n/N settle inside the shaded equilibrium band, and does it ever return to 1?',
      'spread-n': 'Increase N from 20 to 400. How does the late-half spread s(n/N) shrink relative to σ/N = 1/(2√N)?',
      'starting-split': 'Change the initial left fraction n_0/N to 0.00 or 0.50. Does the late-half mean ⟨n/N⟩ depend on where the urn started?',
    } satisfies Record<EhrenfestTaskId, string>,
    label:
      'Live figure: Ehrenfest two-box urn simulation. Left shows particles split between the left and right chambers with an occupancy bar; right plots the left-box fraction n(t)/N against step t with the equilibrium line at 0.5 and shaded band 0.5 ± 1/(2√N).',
    keys: 'Keys: space replays or pauses, right arrow steps, Enter draws a new seed.',
    nSlider: 'total objects N',
    startSlider: 'initial left fraction n_0 / N',
    play: 'Replay',
    pause: 'Pause',
    step: 'Step',
    reset: 'Reset',
    newSeed: 'New seed',
    leftBox: 'Left',
    rightBox: 'Right',
    xAxis: 'step t',
    yAxis: 'left fraction n(t) / N',
    bandLabel: '0.5 ± σ/N',
    lateWindow: 'late half',
    lateMean: 'late-half ⟨n/N⟩',
    lateStd: 'late-half s(n/N)',
    describe: (n: number, N: number, lnW: number, sig: number, mean: number, std: number) =>
      `N = ${N} objects: left count n = ${n} (n/N = ${(n / N).toFixed(3)}), ln Ω = ${lnW.toFixed(1)}, theoretical σ/N = ${sig.toFixed(4)}, late-half mean ${mean.toFixed(3)}, spread ${std.toFixed(4)}.`,
  },
  he: {
    task: {
      equilibrate: `הריצו מחדש את הכד כשכל החלקיקים משמאל. כמה מהר מתייצב ${iso('n/N')} בתוך רצועת שיווי המשקל המוצללת, והאם הוא חוזר אי פעם ל-${iso('1')}?`,
      'spread-n': `הגדילו את ${iso('N')} מ-${iso('20')} ל-${iso('400')}. כיצד קטן הפיזור במחצית המאוחרת ${iso('s(n/N)')} יחסית ל-${iso('σ/N = 1/(2√N)')}?`,
      'starting-split': `שנו את השבר ההתחלתי משמאל ${iso('n_0/N')} אל ${iso('0.00')} או ${iso('0.50')}. האם הממוצע במחצית המאוחרת ${iso('⟨n/N⟩')} תלוי בנקודת ההתחלה?`,
    } satisfies Record<EhrenfestTaskId, string>,
    label: `איור חי: סימולציית כד ארנפסט הדו-תאי. משמאל נראים החלקיקים המחולקים בין התא השמאלי לתא הימני עם מד אכלוס; מימין מוצג השבר ${iso('n(t)/N')} כתלות בצעד ${iso('t')} עם קו שיווי המשקל ב-${iso('0.5')} והרצועה המוצללת ${iso('0.5 ± 1/(2√N)')}.`,
    keys: 'במקלדת: מקש הרווח מריץ מחדש או משהה, חץ ימינה מתקדם בצעד, מקש Enter מגריל זרע חדש.',
    nSlider: `מספר העצמים ${iso('N')}`,
    startSlider: `שבר התחלתי משמאל ${iso('n_0 / N')}`,
    play: 'הרצה מחדש',
    pause: 'השהיה',
    step: 'צעד',
    reset: 'איפוס',
    newSeed: 'זרע חדש',
    leftBox: 'שמאל',
    rightBox: 'ימין',
    xAxis: `צעד ${iso('t')}`,
    yAxis: `שבר משמאל ${iso('n(t) / N')}`,
    bandLabel: '0.5 ± σ/N',
    lateWindow: 'מחצית מאוחרת',
    lateMean: `ממוצע מאוחר ${iso('⟨n/N⟩')}`,
    lateStd: `פיזור מאוחר ${iso('s(n/N)')}`,
    describe: (n: number, N: number, lnW: number, sig: number, mean: number, std: number) =>
      `${iso(`N = ${N}`)} עצמים: בתא השמאלי ${iso(`n = ${n}`)} (${iso(`n/N = ${(n / N).toFixed(3)}`)}), ${iso(`ln Ω = ${lnW.toFixed(1)}`)}, תאורטי ${iso(`σ/N = ${sig.toFixed(4)}`)}, ממוצע מאוחר ${iso(mean.toFixed(3))}, פיזור מאוחר ${iso(std.toFixed(4))}.`,
  },
} satisfies Record<Lang, unknown>;

interface UrnConfig {
  nObjects: number;
  nStart: number;
  nSteps: number;
  seed: number;
}

function configFromProps(p: EhrenfestUrnProps): UrnConfig {
  const nObjects = cleanInt(p.nObjects, N_MIN, N_MAX, 200);
  const nStart = cleanInt(p.nStart, 0, nObjects, nObjects);
  const nSteps = cleanInt(p.nSteps, STEPS_MIN, STEPS_MAX, 4000);
  const seed = cleanInt(p.seed, 0, 1e9, 7);
  return { nObjects, nStart, nSteps, seed };
}

export default function EhrenfestUrn(props: EhrenfestUrnProps) {
  const figId = props.id ?? 'fig-8-1a';
  const L = TEXT[props.lang];
  const dir = props.lang === 'he' ? 'rtl' : 'ltr';
  const narrow = useNarrow();

  const base = useMemo(() => configFromProps(props), [props.nObjects, props.nStart, props.nSteps, props.seed]);

  const [cfg, setCfg] = useState<UrnConfig>(base);
  const [cursor, setCursor] = useState<number>(base.nSteps);
  const [playing, setPlaying] = useState<boolean>(false);
  const [live, setLive] = useState<string>('');

  const cfgRef = useRef(cfg);
  cfgRef.current = cfg;
  const cursorRef = useRef(cursor);
  cursorRef.current = cursor;
  const playingRef = useRef(playing);
  playingRef.current = playing;
  const lastClockRef = useRef(-1);
  const carryRef = useRef(0);
  const lastUiSyncRef = useRef(0);
  const touched = useRef({ replayed: false, nChanged: false, startChanged: false });

  const tasks: TaskDef[] = (props.tasks ?? []).map((id) => ({ id, label: L.task[id] }));

  const sim = useMemo(
    () => runTwoBox(cfg.nObjects, cfg.nSteps, cfg.seed, cfg.nStart),
    [cfg.nObjects, cfg.nSteps, cfg.seed, cfg.nStart],
  );

  const settleConfig = (next: UrnConfig) => {
    playingRef.current = false;
    setPlaying(false);
    lastClockRef.current = -1;
    carryRef.current = 0;
    cfgRef.current = next;
    setCfg(next);
    cursorRef.current = next.nSteps;
    setCursor(next.nSteps);
  };

  useEffect(
    () =>
      subscribeSteps(figId, (st) => {
        const cur = cfgRef.current;
        const nextN = cleanInt(st.nObjects, N_MIN, N_MAX, cur.nObjects);
        let nextStart: number;
        if (typeof st.nStart === 'number' && Number.isFinite(st.nStart)) {
          nextStart = clamp(Math.round(st.nStart), 0, nextN);
        } else if (nextN !== cur.nObjects) {
          nextStart = clamp(Math.round((cur.nStart / cur.nObjects) * nextN), 0, nextN);
        } else {
          nextStart = clamp(cur.nStart, 0, nextN);
        }
        const nextSteps = cleanInt(st.nSteps, STEPS_MIN, STEPS_MAX, cur.nSteps);
        const nextSeed = cleanInt(st.seed, 0, 1e9, cur.seed);
        settleConfig({ nObjects: nextN, nStart: nextStart, nSteps: nextSteps, seed: nextSeed });
      }),
    [figId],
  );

  const clampedCursor = clamp(cursor, 0, cfg.nSteps);
  const nNow = clampedCursor === 0 ? cfg.nStart : sim.occupancy[clampedCursor - 1];
  const fracNow = nNow / cfg.nObjects;
  const lnOmega = logMultiplicity(cfg.nObjects, nNow);
  const sigmaOverN = peakRelativeWidth(cfg.nObjects) / 2;

  useEffect(() => {
    setLive(L.describe(nNow, cfg.nObjects, lnOmega, sigmaOverN, sim.lateMeanFrac, sim.lateStdFrac));
    const t = props.tasks;
    if (!t) return;
    if (t.includes('equilibrate') && touched.current.replayed && clampedCursor >= cfg.nSteps) {
      markTask(`${figId}:equilibrate`);
    }
    if (t.includes('spread-n') && touched.current.nChanged) markTask(`${figId}:spread-n`);
    if (t.includes('starting-split') && touched.current.startChanged) markTask(`${figId}:starting-split`);
  }, [nNow, cfg.nObjects, cfg.nSteps, lnOmega, sigmaOverN, sim.lateMeanFrac, sim.lateStdFrac, clampedCursor]);

  const draw = ({ ctx, view: vw, palette: p, t: clock }: FrameInfo) => {
    // Advance replay cursor if playing
    if (playingRef.current) {
      if (lastClockRef.current < 0) {
        lastClockRef.current = clock;
      } else {
        const dt = Math.max(0, clock - lastClockRef.current);
        lastClockRef.current = clock;
        const rate = cfgRef.current.nSteps / REPLAY_SECONDS;
        carryRef.current += rate * dt;
        const advance = Math.floor(carryRef.current);
        if (advance > 0) {
          carryRef.current -= advance;
          const nextC = Math.min(cfgRef.current.nSteps, cursorRef.current + advance);
          cursorRef.current = nextC;
          if (clock - lastUiSyncRef.current > 0.08 || nextC >= cfgRef.current.nSteps) {
            lastUiSyncRef.current = clock;
            setCursor(nextC);
          }
          if (nextC >= cfgRef.current.nSteps) {
            playingRef.current = false;
            lastClockRef.current = -1;
            setPlaying(false);
          }
        }
      }
    }

    const curStep = clamp(cursorRef.current, 0, cfg.nSteps);
    const curLeft = curStep === 0 ? cfg.nStart : sim.occupancy[curStep - 1];
    const curRight = cfg.nObjects - curLeft;
    const curFrac = curLeft / cfg.nObjects;

    // Layout: side-by-side (38% / 62%) on desktop, stacked (44% / 56%) on narrow screens
    const boxRegion = narrow
      ? { x: 0, y: 0, w: vw.w, h: vw.h * 0.44 }
      : { x: 0, y: 0, w: vw.w * 0.38, h: vw.h };
    const traceRegion = narrow
      ? { x: 0, y: vw.h * 0.44, w: vw.w, h: vw.h * 0.56 }
      : { x: vw.w * 0.38, y: 0, w: vw.w * 0.62, h: vw.h };

    // ---- Panel 1: Two-box urn + occupancy bar
    const padL = narrow ? 14 : 14;
    const padR = narrow ? 14 : 10;
    const padT = 26;
    const barSpace = 38;
    const chamberX = boxRegion.x + padL;
    const chamberY = boxRegion.y + padT;
    const chamberW = Math.max(40, boxRegion.w - padL - padR);
    const chamberH = Math.max(50, boxRegion.h - padT - barSpace - 10);
    const halfW = chamberW / 2;

    ctx.save();
    // Subtle fills for Left and Right chambers
    ctx.fillStyle = withAlpha(p.entropy, 0.06);
    ctx.fillRect(chamberX, chamberY, halfW, chamberH);
    ctx.fillStyle = withAlpha(p.cold, 0.05);
    ctx.fillRect(chamberX + halfW, chamberY, halfW, chamberH);

    // Outer frame
    ctx.strokeStyle = p.ink2;
    ctx.lineWidth = 1.6;
    ctx.strokeRect(chamberX, chamberY, chamberW, chamberH);

    // Central partition with a small opening in the middle for particle exchange
    const midX = chamberX + halfW;
    const gapH = Math.min(28, chamberH * 0.24);
    const gapTop = chamberY + (chamberH - gapH) / 2;
    const gapBot = gapTop + gapH;
    ctx.strokeStyle = p.ink2;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(midX, chamberY);
    ctx.lineTo(midX, gapTop);
    ctx.moveTo(midX, gapBot);
    ctx.lineTo(midX, chamberY + chamberH);
    ctx.stroke();

    // Faint dashed line across the passage opening
    ctx.strokeStyle = withAlpha(p.ink3, 0.55);
    ctx.lineWidth = 1;
    ctx.setLineDash([2, 3]);
    ctx.beginPath();
    ctx.moveTo(midX, gapTop);
    ctx.lineTo(midX, gapBot);
    ctx.stroke();
    ctx.setLineDash([]);

    // Chamber header labels with live counts
    ctx.font = `600 11.5px ${p.fontUi}`;
    ctx.textBaseline = 'bottom';
    ctx.textAlign = 'center';
    ctx.direction = dir;
    ctx.fillStyle = p.entropy;
    ctx.fillText(
      props.lang === 'he' ? `${L.leftBox} (${iso(String(curLeft))})` : `${L.leftBox} (${curLeft})`,
      chamberX + halfW / 2,
      chamberY - 6,
    );
    ctx.fillStyle = p.cold;
    ctx.fillText(
      props.lang === 'he' ? `${L.rightBox} (${iso(String(curRight))})` : `${L.rightBox} (${curRight})`,
      chamberX + halfW + halfW / 2,
      chamberY - 6,
    );

    // Deterministic particle dots inside each chamber
    const dotR = clamp(4.7 - Math.sqrt(cfg.nObjects) * 0.135, 1.9, 4.2);
    const inset = dotR + 4;
    const innerW = Math.max(4, halfW - 2 * inset);
    const innerH = Math.max(4, chamberH - 2 * inset);

    ctx.fillStyle = p.entropy;
    ctx.beginPath();
    for (let i = 0; i < curLeft; i++) {
      const [u, v] = r2Point(i, 0);
      const px = chamberX + inset + u * innerW;
      const py = chamberY + inset + v * innerH;
      ctx.moveTo(px + dotR, py);
      ctx.arc(px, py, dotR, 0, Math.PI * 2);
    }
    ctx.fill();

    ctx.fillStyle = p.cold;
    ctx.beginPath();
    for (let i = 0; i < curRight; i++) {
      const [u, v] = r2Point(i, 17);
      const px = midX + inset + u * innerW;
      const py = chamberY + inset + v * innerH;
      ctx.moveTo(px + dotR, py);
      ctx.arc(px, py, dotR, 0, Math.PI * 2);
    }
    ctx.fill();

    // Occupancy split bar below chambers
    const barY = chamberY + chamberH + 10;
    const barH = 12;
    const splitW = curFrac * chamberW;
    ctx.fillStyle = withAlpha(p.entropy, 0.85);
    ctx.fillRect(chamberX, barY, splitW, barH);
    ctx.fillStyle = withAlpha(p.cold, 0.35);
    ctx.fillRect(chamberX + splitW, barY, chamberW - splitW, barH);
    ctx.strokeStyle = p.ink2;
    ctx.lineWidth = 1;
    ctx.strokeRect(chamberX, barY, chamberW, barH);

    // 50% equilibrium tick on occupancy bar
    ctx.strokeStyle = p.hot;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(midX, barY - 3);
    ctx.lineTo(midX, barY + barH + 3);
    ctx.stroke();

    // Caption beneath bar
    ctx.font = `600 10.5px ${p.fontUi}`;
    ctx.direction = 'ltr';
    ctx.fillStyle = p.ink2;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(`n / N = ${curFrac.toFixed(3)}   ·   t = ${curStep} / ${cfg.nSteps}`, midX, barY + barH + 5);
    ctx.restore();

    // ---- Panel 2: Trace of n(t)/N vs step t
    const plotBox = insetBox(
      traceRegion,
      narrow ? { l: 52, r: 16, t: 16, b: 40 } : { l: 54, r: 16, t: 20, b: 44 },
    );
    const xTicks = niceTicks(0, cfg.nSteps, narrow ? 4 : 5);
    const plot = makePlot(
      plotBox,
      { min: 0, max: cfg.nSteps, ticks: xTicks, label: L.xAxis, format: (v) => String(Math.round(v)) },
      { min: 0, max: 1, ticks: [0, 0.25, 0.5, 0.75, 1], label: L.yAxis, format: (v) => v.toFixed(2) },
    );
    drawAxes(ctx, plot, p, { dir });

    // Shaded Gaussian band 0.5 ± σ/N
    const bandTop = plot.py(Math.min(1, 0.5 + sigmaOverN));
    const bandBot = plot.py(Math.max(0, 0.5 - sigmaOverN));
    ctx.save();
    ctx.fillStyle = withAlpha(p.cold, 0.17);
    ctx.fillRect(plotBox.x, bandTop, plotBox.w, bandBot - bandTop);

    // Late-half vertical divider
    const halfX = plot.px(cfg.nSteps / 2);
    ctx.strokeStyle = withAlpha(p.ink3, 0.55);
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 4]);
    ctx.beginPath();
    ctx.moveTo(halfX, plotBox.y);
    ctx.lineTo(halfX, plotBox.y + plotBox.h);
    ctx.stroke();

    // Equilibrium dashed line at 0.5
    const eqY = plot.py(0.5);
    ctx.strokeStyle = p.hot;
    ctx.lineWidth = 1.5;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.moveTo(plotBox.x, eqY);
    ctx.lineTo(plotBox.x + plotBox.w, eqY);
    ctx.stroke();
    ctx.setLineDash([]);

    // Band label and late-half note
    ctx.font = `10.5px ${p.fontUi}`;
    ctx.direction = 'ltr';
    ctx.fillStyle = p.cold;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillText(L.bandLabel, plotBox.x + plotBox.w - 4, bandTop - 2);

    ctx.direction = dir;
    ctx.fillStyle = p.ink2;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(L.lateWindow, (halfX + plotBox.x + plotBox.w) / 2, plotBox.y + 4);

    // Trace polyline up to curStep
    ctx.beginPath();
    ctx.rect(plotBox.x, plotBox.y - 1, plotBox.w, plotBox.h + 2);
    ctx.clip();
    ctx.strokeStyle = p.entropy;
    ctx.lineWidth = 1.6;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(plot.px(0), plot.py(cfg.nStart / cfg.nObjects));
    if (curStep > 0) {
      const stride = Math.max(1, Math.floor(curStep / 900));
      for (let t = stride; t < curStep; t += stride) {
        ctx.lineTo(plot.px(t), plot.py(sim.occupancy[t - 1] / cfg.nObjects));
      }
      ctx.lineTo(plot.px(curStep), plot.py(curFrac));
    }
    ctx.stroke();
    ctx.restore();

    // Current state marker dot
    ctx.save();
    ctx.fillStyle = p.entropy;
    ctx.strokeStyle = p.paper;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(plot.px(curStep), plot.py(curFrac), 4.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  };

  const { canvasRef, invalidate } = useFigureCanvas(draw, { worldWidth: 1, worldHeight: 1, animate: playing });
  useEffect(invalidate, [cfg, cursor, playing, narrow, props.lang]);

  const chunk = Math.max(1, Math.round(cfg.nSteps / 20));

  const togglePlay = () => {
    if (playingRef.current) {
      playingRef.current = false;
      lastClockRef.current = -1;
      setPlaying(false);
      return;
    }
    touched.current.replayed = true;
    if (cursorRef.current >= cfg.nSteps) {
      cursorRef.current = 0;
      setCursor(0);
    }
    carryRef.current = 0;
    lastClockRef.current = -1;
    if (!motionAllowed()) {
      // Respect reduced-motion: advance one chunk instead of animating continuously
      const next = Math.min(cfg.nSteps, cursorRef.current + chunk);
      cursorRef.current = next;
      setCursor(next);
      return;
    }
    playingRef.current = true;
    setPlaying(true);
  };

  const stepOnce = () => {
    playingRef.current = false;
    lastClockRef.current = -1;
    setPlaying(false);
    touched.current.replayed = true;
    const startAt = cursorRef.current >= cfg.nSteps ? 0 : cursorRef.current;
    const next = Math.min(cfg.nSteps, startAt + chunk);
    cursorRef.current = next;
    setCursor(next);
  };

  const resetAll = () => {
    settleConfig(base);
  };

  const newSeed = () => {
    settleConfig({ ...cfgRef.current, seed: cfgRef.current.seed + 1 });
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === ' ') togglePlay();
    else if (e.key === 'ArrowRight') stepOnce();
    else if (e.key === 'Enter') newSeed();
    else return;
    e.preventDefault();
  };

  const startFrac = cfg.nStart / cfg.nObjects;

  return (
    <SimShell
      fig={figId}
      lang={props.lang}
      label={`${L.label} ${L.describe(nNow, cfg.nObjects, lnOmega, sigmaOverN, sim.lateMeanFrac, sim.lateStdFrac)} ${L.keys}`}
      canvasRef={canvasRef}
      aspect={narrow ? 0.78 : 1.95}
      live={live}
      tasks={tasks}
      onReset={resetAll}
      onKeyDown={onKeyDown}
      readout={
        <span class="gas-readout">
          <span>
            <bdi class="ltr">
              n = <b class="q">{nNow}</b> / {cfg.nObjects}
            </bdi>
          </span>
          <span>
            <bdi class="ltr">
              n/N = <b class="q">{fracNow.toFixed(3)}</b>
            </bdi>
          </span>
          <span>
            <bdi class="ltr">
              ln Ω = <b class="q">{lnOmega.toFixed(1)}</b>
            </bdi>
          </span>
          <span>
            <bdi class="ltr">
              σ/N = <b class="q">{sigmaOverN.toFixed(4)}</b>
            </bdi>
          </span>
          <span>
            {L.lateMean}:{' '}
            <bdi class="ltr">
              <b class="q">{sim.lateMeanFrac.toFixed(3)}</b>
            </bdi>
          </span>
          <span>
            {L.lateStd}:{' '}
            <bdi class="ltr">
              <b class="q">{sim.lateStdFrac.toFixed(4)}</b>
            </bdi>
          </span>
        </span>
      }
      controls={
        <>
          <Slider
            label={L.nSlider}
            min={N_MIN}
            max={N_MAX}
            step={10}
            value={cfg.nObjects}
            format={(v) => String(Math.round(v))}
            onChange={(v) => {
              touched.current.nChanged = true;
              const nextN = clamp(Math.round(v), N_MIN, N_MAX);
              const nextStart = clamp(Math.round(startFrac * nextN), 0, nextN);
              settleConfig({ ...cfgRef.current, nObjects: nextN, nStart: nextStart });
            }}
          />
          <Slider
            label={L.startSlider}
            min={0}
            max={1}
            step={0.05}
            value={Math.round(startFrac * 20) / 20}
            format={(v) => v.toFixed(2)}
            onChange={(v) => {
              touched.current.startChanged = true;
              const nextStart = clamp(Math.round(v * cfgRef.current.nObjects), 0, cfgRef.current.nObjects);
              settleConfig({ ...cfgRef.current, nStart: nextStart });
            }}
          />
          <div class="group">
            <button type="button" class={`toggle ${playing ? 'on' : ''}`} aria-pressed={playing} onClick={togglePlay}>
              {playing ? L.pause : L.play}
            </button>
            <button type="button" class="toggle" onClick={stepOnce}>
              {L.step} <bdi class="ltr">+{chunk}</bdi>
            </button>
            <button type="button" class="toggle" onClick={resetAll}>
              {L.reset}
            </button>
            <button type="button" class="toggle" onClick={newSeed}>
              {L.newSeed}
            </button>
          </div>
        </>
      }
    />
  );
}
