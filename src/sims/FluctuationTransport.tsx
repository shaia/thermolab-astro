/**
 * Energy fluctuations, dilute-gas transport, and Perrin's 1909 Brownian projection counts
 * (lesson 18.1, figure fig-18-1b):
 *
 * - `mode: 'fluctuations'`: 1,500 canonical energy draws of N independent two-level systems
 *   (N ∈ {16, 64, 256, 1024, 4096}, k_B T / Δ ∈ [0.2, 2.5]).
 *   Left panel: lattice-aware histogram of E / (N Δ) with exact Gaussian overlay of width
 *   σ_E = √(k_B T² C_V) and annotated mean ⟨E⟩ and ±σ_E bar.
 *   Right panel: log-log relative fluctuation σ_E / ⟨E⟩ vs N showing the exact N^(-1/2) law,
 *   sampled values across all five system sizes, and a live amber marker at the active N.
 *
 * - `mode: 'transport'`: NIST 300 K isothermal gas viscosity and dilute-gas kinetic theory for
 *   He, N₂, and Ar over 0.001–10 MPa, plus Perrin's 1909 Series 1 gamboge-granule projections.
 *   Left panel: η (µPa·s) vs log P for all three gases, shaded 0.1–1 MPa decade, selected gas bold,
 *   dashed horizontal kinetic estimate, and live pressure marker.
 *   Right panel (`!showPerrin`): log-log mean free path λ (m) vs P with 100 nm pore and 1 cm pipe
 *   Kn = 1 reference lines and live pressure marker.
 *   Right panel (`showPerrin`): Perrin 1909 Series 1 histogram (0..17 µm), Perrin's published
 *   calculated counts, and the fitted half-normal curve yielding ⟨x²⟩ ≈ 50.4 µm² and N_A ≈ 6.5×10²³ mol⁻¹.
 *
 * Steps may set { mode, nSystems, tOverDelta, gas, pressureMPa, showPerrin }.
 */

import { useEffect, useMemo, useState } from 'preact/hooks';
import type { Lang } from '~/i18n';
import { uniform } from '../physics/kinetics';
import { gaussianPdf, mean, stdDev, walkerHistogram } from '../physics/sampling';
import {
  avogadroFromDiffusion,
  energyFluctuationCv,
  erf,
  fitBinnedGaussianVariance,
  GAS_SPECIES,
  GAS_TRANSPORT_DATA,
  hardSphereCrossSection,
  K_B,
  kineticEstimates,
  meanFreePath,
  N_A,
  PERRIN_PROJECTIONS_DATA,
  twoLevelEnergySamples,
  twoLevelHeatCapacity,
  twoLevelMeanEnergy,
  twoLevelRelativeFluctuation,
  type Estimate,
  type GasSpeciesId,
  type GasTransportPoint,
} from '../physics/transport';
import { subscribeSteps } from '~/ui/steps';
import { useFigureCanvas, type FrameInfo, type Palette } from './core/canvas';
import { sci } from './core/format';
import { withAlpha } from './core/ink';
import { drawAxes, drawCurve, drawMarker, insetBox, makePlot, niceTicks, type Box } from './core/plot';
import SimShell, { Slider, Toggle } from './core/SimShell';
import { useNarrow } from './core/useNarrow';

export type FluctTransportMode = 'fluctuations' | 'transport';
export type NSystemChoice = 16 | 64 | 256 | 1024 | 4096;

export interface FluctuationTransportProps {
  id: string;
  lang: Lang;
  mode?: FluctTransportMode;
  nSystems?: number;
  tOverDelta?: number;
  gas?: GasSpeciesId;
  pressureMPa?: number;
  showPerrin?: boolean;
}

const N_CHOICES: readonly NSystemChoice[] = [16, 64, 256, 1024, 4096];
const T_PRESETS = [0.25, 0.42, 1, 2] as const;
const GAS_LIST: readonly GasSpeciesId[] = ['He', 'N2', 'Ar'];
const GAS_FORMULA: Record<GasSpeciesId, string> = { He: 'He', N2: 'N₂', Ar: 'Ar' };
const T_GAS = 300; // K (NIST isothermal dataset)
const GAP = 1; // J (unit energy scale; T = tOverDelta / K_B gives k_B T / gap = tOverDelta)
const N_SAMPLES = 1500;
const SEED_FLUCT = 1810;

const MINUS = '−';
const lri = (s: string) => `\u2066${s}\u2069`;
const signed = (s: string) => s.replace('-', MINUS);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

const cleanMode = (v: unknown, fallback: FluctTransportMode): FluctTransportMode =>
  v === 'fluctuations' || v === 'transport' ? v : fallback;

function normalizeN(v: unknown, fallback: NSystemChoice): NSystemChoice {
  if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) return fallback;
  const lv = Math.log2(v);
  let best: NSystemChoice = N_CHOICES[0];
  let bestDist = Infinity;
  for (const c of N_CHOICES) {
    const d = Math.abs(Math.log2(c) - lv);
    if (d < bestDist) {
      bestDist = d;
      best = c;
    }
  }
  return best;
}

const cleanTOverDelta = (v: unknown, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.round(clamp(v, 0.2, 2.5) * 100) / 100 : fallback;

const cleanGas = (v: unknown, fallback: GasSpeciesId): GasSpeciesId =>
  v === 'He' || v === 'N2' || v === 'Ar' ? v : fallback;

const cleanPressure = (v: unknown, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(v, 0.001, 10) : fallback;

function logPFromPressure(p: number): number {
  return Math.round(clamp(Math.log10(clamp(p, 0.001, 10)), -3, 1) * 10) / 10;
}

function pressureFromLogP(lp: number): number {
  const r = Math.round(clamp(lp, -3, 1) * 10) / 10;
  if (r === -3) return 0.001;
  if (r === -2) return 0.01;
  if (r === -1) return 0.1;
  if (r === 0) return 1;
  if (r === 1) return 10;
  return Number((10 ** r).toPrecision(3));
}

function formatMPa(p: number): string {
  if (p >= 1) return Number(p.toFixed(2)).toString();
  if (p >= 0.01) return Number(p.toFixed(3)).toString();
  return Number(p.toFixed(4)).toString();
}

function formatEstimate(est: Estimate): string {
  const { value, error } = est;
  if (!(error > 0) || !Number.isFinite(error)) return signed(value.toFixed(3));
  const dec = Math.min(4, Math.max(0, 1 - Math.floor(Math.log10(error))));
  return `${signed(value.toFixed(dec))} ± ${error.toFixed(dec)}`;
}

const fmtNum = (v: number, d = 2) => signed(Number(v.toFixed(d)).toString());

/* ------------------------------------------------------------------ Cached fluctuation ensemble */

interface FluctData {
  ePerSys: Float64Array;
  cvNoise: Estimate; // dimensionless C_V / (N k_B)
  cvExact: number;   // dimensionless C_V / (N k_B)
  relFluctExact: number;
  relFluctSample: number;
  meanPer: number;   // ⟨E⟩ / (N Δ)
  sigmaPer: number;  // σ_E / (N Δ)
}

const fluctCache = new Map<string, FluctData>();

function getFluctData(nSystems: NSystemChoice, tOverDelta: number): FluctData {
  const tClean = cleanTOverDelta(tOverDelta, 0.42);
  const key = `${nSystems}:${tClean.toFixed(2)}`;
  const hit = fluctCache.get(key);
  if (hit) return hit;

  const T = tClean / K_B;
  const samples = twoLevelEnergySamples(nSystems, GAP, T, N_SAMPLES, uniform(SEED_FLUCT));
  const rawCv = energyFluctuationCv(samples, T);
  const norm = nSystems * K_B;
  const cvNoise: Estimate = { value: rawCv.value / norm, error: rawCv.error / norm };
  const cvExactFull = twoLevelHeatCapacity(nSystems, GAP, T);
  const cvExact = cvExactFull / norm;
  const relFluctExact = twoLevelRelativeFluctuation(nSystems, GAP, T);

  const mSample = mean(samples);
  const sSample = stdDev(samples);
  const relFluctSample = mSample > 0 ? sSample / mSample : relFluctExact;

  const meanE = twoLevelMeanEnergy(nSystems, GAP, T);
  const sigmaE = Math.sqrt(K_B * T * T * cvExactFull);
  const ePerSys = new Float64Array(samples.length);
  const invNGap = 1 / (nSystems * GAP);
  for (let i = 0; i < samples.length; i++) ePerSys[i] = samples[i] * invNGap;

  const data: FluctData = {
    ePerSys,
    cvNoise,
    cvExact,
    relFluctExact,
    relFluctSample,
    meanPer: meanE * invNGap,
    sigmaPer: sigmaE * invNGap,
  };
  fluctCache.set(key, data);
  return data;
}

/* ------------------------------------------------------------------ Gas interpolation & Perrin fit */

function interpolateGas(gas: GasSpeciesId, pressureMPa: number): GasTransportPoint {
  const pts = GAS_TRANSPORT_DATA[gas];
  const p = clamp(pressureMPa, pts[0].pressureMPa, pts[pts.length - 1].pressureMPa);
  if (p <= pts[0].pressureMPa) return pts[0];
  const last = pts[pts.length - 1];
  if (p >= last.pressureMPa) return last;

  let lo = 0;
  let hi = pts.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (pts[mid].pressureMPa <= p) lo = mid;
    else hi = mid;
  }
  const a = pts[lo];
  const b = pts[hi];
  const t = (Math.log(p) - Math.log(a.pressureMPa)) / (Math.log(b.pressureMPa) - Math.log(a.pressureMPa));
  return {
    pressureMPa: p,
    densityKgM3: Math.exp(Math.log(a.densityKgM3) + t * (Math.log(b.densityKgM3) - Math.log(a.densityKgM3))),
    cvJGK: a.cvJGK + t * (b.cvJGK - a.cvJGK),
    viscosityUPaS: a.viscosityUPaS + t * (b.viscosityUPaS - a.viscosityUPaS),
    conductivityWMK: a.conductivityWMK + t * (b.conductivityWMK - a.conductivityWMK),
  };
}

interface PerrinFit {
  varUm2: number;
  sigmaUm: number;
  dM2S: number;
  naInferred: number;
  totalCount: number;
  binWidthUm: number;
  truncMass: number;
}

let perrinFitCache: PerrinFit | null = null;
function getPerrinFit(): PerrinFit {
  if (perrinFitCache) return perrinFitCache;
  const { edgesUm, firstFound, dtS, firstTemperatureK, firstViscosityPaS, radiusM } = PERRIN_PROJECTIONS_DATA;
  const varUm2 = fitBinnedGaussianVariance(edgesUm, firstFound);
  const sigmaUm = Math.sqrt(varUm2);
  const dM2S = (varUm2 * 1e-12) / (2 * dtS);
  const naInferred = avogadroFromDiffusion(dM2S, firstTemperatureK, firstViscosityPaS, radiusM);
  let totalCount = 0;
  for (let i = 0; i < firstFound.length; i++) totalCount += firstFound[i];
  const binWidthUm = edgesUm[1] - edgesUm[0];
  const maxEdge = edgesUm[edgesUm.length - 1];
  const truncMass = erf(maxEdge / (Math.SQRT2 * sigmaUm));
  perrinFitCache = { varUm2, sigmaUm, dM2S, naInferred, totalCount, binWidthUm, truncMass };
  return perrinFitCache;
}

const GAS_COLOR = (gas: GasSpeciesId, p: Palette): string =>
  gas === 'He' ? p.work : gas === 'N2' ? p.cold : p.hot;

const TEXT = {
  en: {
    label: 'Live figure: canonical energy fluctuations and heat capacity from noise, dilute-gas viscosity and mean free path against pressure, and Perrin 1909 Brownian displacement projections.',
    keys: 'Keys: left and right arrows adjust temperature ratio or pressure, up and down arrows change N or gas species, m switches fluctuations or transport, p toggles Perrin 1909 data.',
    modeGroup: 'view mode',
    modeFluct: 'Energy fluctuations',
    modeTrans: 'Gas transport & Perrin',
    nGroup: 'system size N',
    tGroup: 'temperature ratio presets',
    tSlider: 'temperature k_B T / Δ',
    schottkyTag: ' (Schottky peak)',
    gasGroup: 'gas species',
    perrinToggle: 'Perrin 1909 (gamboge)',
    pSlider: 'pressure P (MPa)',
    // Readout labels
    rN: 'systems N',
    rTDelta: 'k_B T / Δ',
    rCvNoise: 'C_V / (N k_B) (noise)',
    rCvExact: 'C_V / (N k_B) (exact)',
    rRelFluct: 'σ_E / ⟨E⟩',
    rGas: 'gas',
    rPMpa: 'pressure P',
    rEtaNist: 'NIST η (300 K)',
    rEtaEst: 'kinetic η',
    rMfp: 'mean free path λ',
    rPerrinVar: 'fit ⟨x²⟩',
    rPerrinD: 'inferred D',
    rPerrinNa: 'inferred N_A',
    rNaExact: 'exact N_A',
    // Axes
    xEnergy: 'energy per system E / (N Δ)',
    yDens: 'density',
    xN: 'number of systems N',
    yRelFluct: 'relative spread σ_E / ⟨E⟩',
    xP: 'pressure P (MPa)',
    yEta: 'viscosity η (µPa·s)',
    yMfp: 'mean free path λ (m)',
    xPerrin: 'projection |x| (µm)',
    yPerrin: 'granule count',
    // Legends & annotations
    legSamples: 'canonical draws',
    legGauss: 'Gaussian (exact σ_E)',
    legExactScale: 'exact N⁻¹/²',
    legSamplePts: 'sampled',
    legKinetic: 'kinetic est.',
    legMfp: 'mean free path λ',
    legPerrinFound: 'Perrin observed',
    legPerrinFit: 'Gaussian fit',
    legPerrinCalc: 'Perrin calc.',
    pore100: '100 nm pore (Kn = 1)',
    pipe1cm: '1 cm pipe (Kn = 1)',
    decadeTag: '0.1–1 MPa',
    describeFluct: (n: number, td: number, cvExact: number, rel: number) =>
      `Fluctuations mode: N = ${n}, k_B T / Δ = ${td.toFixed(2)}, exact C_V/(N k_B) = ${cvExact.toFixed(3)}, relative fluctuation = ${rel.toPrecision(3)}.`,
    describeTrans: (gas: string, p: number, eta: number, mfpNm: string) =>
      `Transport mode: ${gas} at ${formatMPa(p)} MPa, NIST viscosity ${eta.toFixed(2)} µPa·s, mean free path ${mfpNm}.`,
    describePerrin: (varUm2: number, na23: string) =>
      `Perrin 1909 gamboge projections: fitted variance ${varUm2.toFixed(1)} µm², inferred Avogadro constant ${na23} × 10²³ mol⁻¹.`,
  },
  he: {
    label: 'איור חי: פלוקטואציות אנרגיה קנוניות וקיבול חום מתוך הרעש, צמיגות ומהלך חופשי ממוצע של גזים דלילים כתלות בלחץ, והיטלי תנועה בראונית של פרן (1909).',
    keys: `במקלדת: חיצי ימין ושמאל משנים את יחס הטמפרטורה או הלחץ, חיצי מעלה ומטה מחליפים ${lri('N')} או גז, ${lri('m')} מחליף בין פלוקטואציות להובלה, ${lri('p')} מפעיל או מכבה את נתוני פרן 1909.`,
    modeGroup: 'מצב תצוגה',
    modeFluct: 'פלוקטואציות אנרגיה',
    modeTrans: 'הובלה בגז ופרן 1909',
    nGroup: `מספר מערכות ${lri('N')}`,
    tGroup: `יחס טמפרטורה ${lri('k_B T / Δ')}`,
    tSlider: `טמפרטורה ${lri('k_B T / Δ')}`,
    schottkyTag: ' (שיא שוטקי)',
    gasGroup: 'סוג הגז',
    perrinToggle: "כדוריות גמבוג' (פרן 1909)",
    pSlider: `לחץ ${lri('P (MPa)')}`,
    // Readout labels
    rN: `מערכות ${lri('N')}`,
    rTDelta: lri('k_B T / Δ'),
    rCvNoise: `${lri('C_V / (N k_B)')} (מרעש)`,
    rCvExact: `${lri('C_V / (N k_B)')} (מדויק)`,
    rRelFluct: `פלוקטואציה יחסית ${lri('σ_E / ⟨E⟩')}`,
    rGas: 'גז',
    rPMpa: `לחץ ${lri('P')}`,
    rEtaNist: `צמיגות ${lri('NIST (300 K)')}`,
    rEtaEst: `צמיגות קינטית ${lri('η')}`,
    rMfp: `מהלך חופשי ממוצע ${lri('λ')}`,
    rPerrinVar: `שונות מותאמת ${lri('⟨x²⟩')}`,
    rPerrinD: `מקדם דיפוזיה ${lri('D')}`,
    rPerrinNa: `${lri('N_A')} מוסק`,
    rNaExact: `${lri('N_A')} מדויק`,
    // Axes
    xEnergy: `אנרגיה למערכת ${lri('E / (N Δ)')}`,
    yDens: 'צפיפות',
    xN: `מספר מערכות ${lri('N')}`,
    yRelFluct: `פלוקטואציה יחסית ${lri('σ_E / ⟨E⟩')}`,
    xP: `לחץ ${lri('P (MPa)')}`,
    yEta: `צמיגות ${lri('η (µPa·s)')}`,
    yMfp: `מהלך חופשי ממוצע ${lri('λ (m)')}`,
    xPerrin: `היטל ${lri('|x| (µm)')}`,
    yPerrin: 'מספר כדוריות',
    // Legends & annotations
    legSamples: 'דגימות קנוניות',
    legGauss: `גאוסית (${lri('σ_E')} מדויקת)`,
    legExactScale: `מדויק ${lri('N⁻¹/²')}`,
    legSamplePts: 'דגימות',
    legKinetic: 'אומדן קינטי',
    legMfp: `מהלך חופשי ${lri('λ')}`,
    legPerrinFound: 'מדידת פרן',
    legPerrinFit: 'התאמה גאוסית',
    legPerrinCalc: 'חישוב פרן',
    pore100: `נקבובית ${lri('100 nm')} (${lri('Kn = 1')})`,
    pipe1cm: `צינור ${lri('1 cm')} (${lri('Kn = 1')})`,
    decadeTag: lri('0.1–1 MPa'),
    describeFluct: (n: number, td: number, cvExact: number, rel: number) =>
      `מצב פלוקטואציות: ${lri(`N = ${n}`)}, ${lri(`k_B T / Δ = ${td.toFixed(2)}`)}, קיבול חום מדויק ${lri(cvExact.toFixed(3))}, פלוקטואציה יחסית ${lri(rel.toPrecision(3))}.`,
    describeTrans: (gas: string, p: number, eta: number, mfpNm: string) =>
      `מצב הובלה: ${lri(gas)} בלחץ ${lri(`${formatMPa(p)} MPa`)}, צמיגות ${lri(`${eta.toFixed(2)} µPa·s`)}, מהלך חופשי ממוצע ${lri(mfpNm)}.`,
    describePerrin: (varUm2: number, na23: string) =>
      `כדוריות גמבוג' (פרן 1909): שונות מותאמת ${lri(`${varUm2.toFixed(1)} µm²`)}, מספר אבוגדרו מוסק ${lri(`${na23}·10²³ mol⁻¹`)}.`,
  },
} satisfies Record<Lang, unknown>;

interface LegendItem {
  label: string;
  color: string;
  kind: 'line' | 'dashed' | 'box' | 'dot' | 'ring';
}

function drawLegendRow(
  ctx: CanvasRenderingContext2D,
  box: Box,
  y: number,
  items: LegendItem[],
  p: Palette,
  dir: 'ltr' | 'rtl',
  rightReserve = 0,
) {
  ctx.save();
  const avail = Math.max(80, box.w - rightReserve);
  const swatchW = 14;
  const gap = 5;
  const pad = 10;

  let fontSize = 11;
  ctx.font = `600 ${fontSize}px ${p.fontUi}`;
  const measureAll = () =>
    items.reduce((acc, it, idx) => acc + swatchW + gap + ctx.measureText(it.label).width + (idx > 0 ? pad : 0), 0);
  if (measureAll() > avail) {
    fontSize = 10;
    ctx.font = `600 ${fontSize}px ${p.fontUi}`;
  }

  ctx.textBaseline = 'middle';
  ctx.direction = dir;

  const drawSwatch = (sx: number, sy: number, it: LegendItem) => {
    ctx.save();
    if (it.kind === 'box') {
      ctx.fillStyle = withAlpha(it.color, 0.35);
      ctx.strokeStyle = withAlpha(it.color, 0.8);
      ctx.lineWidth = 1;
      ctx.fillRect(sx, sy - 4.5, swatchW - 2, 9);
      ctx.strokeRect(sx, sy - 4.5, swatchW - 2, 9);
    } else if (it.kind === 'dot') {
      ctx.fillStyle = it.color;
      ctx.beginPath();
      ctx.arc(sx + swatchW / 2, sy, 3.8, 0, Math.PI * 2);
      ctx.fill();
    } else if (it.kind === 'ring') {
      ctx.strokeStyle = it.color;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(sx + swatchW / 2, sy, 3.8, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      ctx.strokeStyle = it.color;
      ctx.lineWidth = 2.1;
      if (it.kind === 'dashed') ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx + swatchW, sy);
      ctx.stroke();
    }
    ctx.restore();
  };

  if (dir === 'ltr') {
    let lx = box.x;
    let ly = y;
    for (const it of items) {
      const tw = ctx.measureText(it.label).width;
      const w = swatchW + gap + tw;
      if (lx > box.x && lx + w > box.x + avail) {
        lx = box.x;
        ly += 14;
      }
      drawSwatch(lx, ly, it);
      ctx.fillStyle = p.ink;
      ctx.textAlign = 'left';
      ctx.fillText(it.label, lx + swatchW + gap, ly);
      lx += w + pad;
    }
  } else {
    const startX = box.x + box.w - rightReserve;
    let rx = startX;
    let ly = y;
    for (const it of items) {
      const tw = ctx.measureText(it.label).width;
      const w = swatchW + gap + tw;
      if (rx < startX && rx - w < box.x) {
        rx = startX;
        ly += 14;
      }
      drawSwatch(rx - swatchW, ly, it);
      ctx.fillStyle = p.ink;
      ctx.textAlign = 'right';
      ctx.fillText(it.label, rx - swatchW - gap, ly);
      rx -= w + pad;
    }
  }
  ctx.restore();
}

export default function FluctuationTransport(props: FluctuationTransportProps) {
  const L = TEXT[props.lang];
  const dir: 'ltr' | 'rtl' = props.lang === 'he' ? 'rtl' : 'ltr';
  const narrow = useNarrow();

  const initMode = cleanMode(props.mode, 'fluctuations');
  const initN = normalizeN(props.nSystems, 1024);
  const initT = cleanTOverDelta(props.tOverDelta, 0.42);
  const initGas = cleanGas(props.gas, 'N2');
  const initP = cleanPressure(props.pressureMPa, 0.1);
  const initPerrin = props.showPerrin === true;

  const [mode, setMode] = useState<FluctTransportMode>(initMode);
  const [nSystems, setNSystems] = useState<NSystemChoice>(initN);
  const [tOverDelta, setTOverDelta] = useState<number>(initT);
  const [gas, setGas] = useState<GasSpeciesId>(initGas);
  const [pressureMPa, setPressureMPa] = useState<number>(initP);
  const [showPerrin, setShowPerrin] = useState<boolean>(initPerrin);
  const [live, setLive] = useState('');

  useEffect(
    () =>
      subscribeSteps(props.id, (st) => {
        if (st.mode === 'fluctuations' || st.mode === 'transport') setMode(st.mode);
        if (typeof st.nSystems === 'number') setNSystems((prev) => normalizeN(st.nSystems, prev));
        if (typeof st.tOverDelta === 'number') setTOverDelta((prev) => cleanTOverDelta(st.tOverDelta, prev));
        if (st.gas === 'He' || st.gas === 'N2' || st.gas === 'Ar') setGas(st.gas);
        if (typeof st.pressureMPa === 'number') setPressureMPa((prev) => cleanPressure(st.pressureMPa, prev));
        if (typeof st.showPerrin === 'boolean') setShowPerrin(st.showPerrin);
      }),
    [props.id],
  );

  // Fluctuations computations (cached)
  const fluctAll = useMemo(
    () => N_CHOICES.map((n) => ({ n, data: getFluctData(n, tOverDelta) })),
    [tOverDelta],
  );
  const fluctCur = useMemo(() => getFluctData(nSystems, tOverDelta), [nSystems, tOverDelta]);

  // Transport computations
  const gasPoint = useMemo(() => interpolateGas(gas, pressureMPa), [gas, pressureMPa]);
  const species = GAS_SPECIES[gas];
  const sigmaGas = hardSphereCrossSection(species.vdwDiameterM);
  const nDensity = gasPoint.densityKgM3 / species.massKg;
  const kinEst = useMemo(
    () => kineticEstimates(nDensity, T_GAS, species.massKg, sigmaGas, species.cvOverKb * K_B),
    [nDensity, species.massKg, sigmaGas, species.cvOverKb],
  );
  const etaEstUPaS = kinEst.viscosity * 1e6;
  const mfpNmVal = kinEst.meanFreePath * 1e9;
  const mfpNmText =
    mfpNmVal >= 100
      ? `${mfpNmVal.toFixed(0)} nm`
      : mfpNmVal >= 10
        ? `${mfpNmVal.toFixed(1)} nm`
        : `${mfpNmVal.toFixed(2)} nm`;

  const perrin = useMemo(() => getPerrinFit(), []);

  useEffect(() => {
    if (mode === 'fluctuations') {
      setLive(L.describeFluct(nSystems, tOverDelta, fluctCur.cvExact, fluctCur.relFluctExact));
    } else if (showPerrin) {
      setLive(L.describePerrin(perrin.varUm2, (perrin.naInferred / 1e23).toFixed(2)));
    } else {
      setLive(L.describeTrans(GAS_FORMULA[gas], pressureMPa, gasPoint.viscosityUPaS, mfpNmText));
    }
  }, [mode, nSystems, tOverDelta, fluctCur, showPerrin, perrin, gas, pressureMPa, gasPoint, mfpNmText, props.lang]);

  const draw = ({ ctx, view: vw, palette: p }: FrameInfo) => {
    const panels: [Box, Box] = narrow
      ? [
          { x: 0, y: 0, w: vw.w, h: vw.h * 0.5 },
          { x: 0, y: vw.h * 0.5, w: vw.w, h: vw.h * 0.5 },
        ]
      : [
          { x: 0, y: 0, w: vw.w * 0.5, h: vw.h },
          { x: vw.w * 0.5, y: 0, w: vw.w * 0.5, h: vw.h },
        ];

    const mPanel = { l: 58, r: 16, t: 40, b: 44 };
    const reserveLeft = narrow ? 84 : 0;
    const reserveRight = narrow ? 0 : 84;

    if (mode === 'fluctuations') {
      // ---- Left panel: canonical energy histogram + exact Gaussian + ±σ_E bar
      const lb = insetBox(panels[0], mPanel);
      const { meanPer, sigmaPer, ePerSys } = fluctCur;
      const xMin = Math.max(0, meanPer - 4.3 * sigmaPer);
      const xMax = Math.min(1, meanPer + 4.3 * sigmaPer);
      const hist = walkerHistogram(ePerSys, 30, [xMin, xMax], 1 / nSystems);

      const gaussPeak = gaussianPdf(meanPer, meanPer, sigmaPer);
      let maxDens = gaussPeak;
      for (let i = 0; i < hist.density.length; i++) {
        if (hist.density[i] > maxDens) maxDens = hist.density[i];
      }
      const yTop = Math.max(1e-3, maxDens * 1.22);

      const xTicks = niceTicks(xMin, xMax, 4);
      const lPlot = makePlot(
        lb,
        { min: xMin, max: xMax, label: L.xEnergy, ticks: xTicks, format: (v) => sci(v, 3) },
        { min: 0, max: yTop, label: L.yDens, ticks: niceTicks(0, yTop, 4) },
      );
      drawAxes(ctx, lPlot, p, { dir });

      // Histogram bars
      ctx.save();
      ctx.beginPath();
      ctx.rect(lb.x, lb.y, lb.w, lb.h);
      ctx.clip();
      ctx.fillStyle = withAlpha(p.ink3, 0.34);
      ctx.strokeStyle = withAlpha(p.ink2, 0.45);
      ctx.lineWidth = 0.8;
      for (let b = 0; b < hist.centres.length; b++) {
        const d = hist.density[b];
        if (!(d > 0)) continue;
        const x0 = lPlot.px(hist.centres[b] - hist.width / 2);
        const x1 = lPlot.px(hist.centres[b] + hist.width / 2);
        const y0 = lPlot.py(d);
        const y1 = lPlot.py(0);
        const bw = Math.max(1, x1 - x0 - 0.6);
        ctx.fillRect(x0 + 0.3, y0, bw, y1 - y0);
        ctx.strokeRect(x0 + 0.3, y0, bw, y1 - y0);
      }

      // Dashed vertical mean line
      const mx = lPlot.px(meanPer);
      ctx.strokeStyle = p.ink2;
      ctx.lineWidth = 1.4;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(mx, lb.y + 14);
      ctx.lineTo(mx, lb.y + lb.h);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();

      // Exact Gaussian overlay
      drawCurve(ctx, lPlot, (e) => gaussianPdf(e, meanPer, sigmaPer), {
        color: p.cold,
        width: 2.5,
        samples: 200,
      });

      // Annotated ±σ_E bar at the 1/√e height of the Gaussian
      const barY = lPlot.py(gaussPeak * Math.exp(-0.5));
      const xLo = lPlot.px(Math.max(xMin, meanPer - sigmaPer));
      const xHi = lPlot.px(Math.min(xMax, meanPer + sigmaPer));
      ctx.save();
      ctx.strokeStyle = p.hot;
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.moveTo(xLo, barY);
      ctx.lineTo(xHi, barY);
      ctx.moveTo(xLo, barY - 4);
      ctx.lineTo(xLo, barY + 4);
      ctx.moveTo(xHi, barY - 4);
      ctx.lineTo(xHi, barY + 4);
      ctx.stroke();

      // Clean pill labels for ⟨E⟩ and ±σ_E
      ctx.font = `600 11px ${p.fontUi}`;
      ctx.direction = 'ltr';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      const drawPill = (text: string, rawCx: number, cy: number, color: string) => {
        const w = ctx.measureText(text).width + 8;
        const cx = clamp(rawCx, lb.x + w / 2 + 2, lb.x + lb.w - w / 2 - 2);
        ctx.fillStyle = withAlpha(p.paper, 0.88);
        ctx.fillRect(cx - w / 2, cy - 7.5, w, 15);
        ctx.fillStyle = color;
        ctx.fillText(text, cx, cy);
      };
      drawPill('⟨E⟩', mx, lb.y + 8, p.ink);
      drawPill('±σ_E', mx, barY - 12, p.hot);
      ctx.restore();

      drawLegendRow(
        ctx,
        lb,
        panels[0].y + 16,
        [
          { label: L.legSamples, color: p.ink2, kind: 'box' },
          { label: L.legGauss, color: p.cold, kind: 'line' },
        ],
        p,
        dir,
        reserveLeft,
      );

      // ---- Right panel: log-log σ_E / ⟨E⟩ vs N
      const rb = insetBox(panels[1], mPanel);
      const T = tOverDelta / K_B;
      const relMin = twoLevelRelativeFluctuation(4096, GAP, T);
      const relMax = twoLevelRelativeFluctuation(16, GAP, T);
      const yMin = 10 ** Math.floor(Math.log10(relMin * 0.6));
      const yMax = 10 ** Math.ceil(Math.log10(relMax * 1.8));
      const rPlot = makePlot(
        rb,
        { min: 10, max: 10000, scale: 'log', label: L.xN, ticks: [10, 100, 1000, 10000] },
        { min: yMin, max: yMax, scale: 'log', label: L.yRelFluct },
      );
      drawAxes(ctx, rPlot, p, { dir });

      // Exact N^(-1/2) line
      drawCurve(ctx, rPlot, (n) => twoLevelRelativeFluctuation(n, GAP, T), {
        color: p.cold,
        width: 2.1,
        dash: [6, 4],
        samples: 120,
      });

      // Sampled points for all 5 sizes
      for (const item of fluctAll) {
        if (item.n === nSystems) continue;
        drawMarker(ctx, rPlot, item.n, Math.max(yMin, item.data.relFluctSample), p.ink, { radius: 4.2 });
      }
      // Live amber dot at active nSystems
      const curRelPlot = Math.max(yMin, fluctCur.relFluctSample);
      drawMarker(ctx, rPlot, nSystems, curRelPlot, p.energy, { guides: true, radius: 6 });
      ctx.save();
      ctx.strokeStyle = p.ink;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(rPlot.px(nSystems), rPlot.py(curRelPlot), 6, 0, Math.PI * 2);
      ctx.stroke();

      // Slope tag away from curve
      ctx.font = `600 11px ${p.fontUi}`;
      ctx.direction = 'ltr';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'top';
      ctx.fillStyle = p.cold;
      ctx.fillText('∝ N⁻¹/²', rb.x + rb.w - 8, rb.y + 8);
      ctx.restore();

      drawLegendRow(
        ctx,
        rb,
        panels[1].y + 16,
        [
          { label: L.legExactScale, color: p.cold, kind: 'dashed' },
          { label: L.legSamplePts, color: p.ink, kind: 'dot' },
        ],
        p,
        dir,
        reserveRight,
      );
    } else {
      // ---- Transport mode
      // Left panel: NIST 300 K viscosity vs P (log x) for He, N2, Ar
      const lb = insetBox(panels[0], mPanel);
      const lPlot = makePlot(
        lb,
        { min: 0.001, max: 10, scale: 'log', label: L.xP, ticks: [0.001, 0.01, 0.1, 1, 10] },
        { min: 0, max: 28, label: L.yEta, ticks: [0, 5, 10, 15, 20, 25], format: (v) => String(v) },
      );
      drawAxes(ctx, lPlot, p, { dir });

      // Shaded 0.1–1 MPa decade
      ctx.save();
      ctx.beginPath();
      ctx.rect(lb.x, lb.y, lb.w, lb.h);
      ctx.clip();
      const xDecLo = lPlot.px(0.1);
      const xDecHi = lPlot.px(1.0);
      ctx.fillStyle = withAlpha(p.energy, 0.12);
      ctx.fillRect(xDecLo, lb.y, xDecHi - xDecLo, lb.h);
      ctx.fillStyle = p.ink2;
      ctx.font = `600 10px ${p.fontUi}`;
      ctx.direction = 'ltr';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText('0.1–1 MPa', 0.5 * (xDecLo + xDecHi), lb.y + lb.h - 6);

      // Draw all 3 gases: non-selected muted first, selected bold on top
      const drawGasCurve = (gId: GasSpeciesId, active: boolean) => {
        const pts = GAS_TRANSPORT_DATA[gId];
        const col = GAS_COLOR(gId, p);
        ctx.strokeStyle = active ? col : withAlpha(col, 0.42);
        ctx.lineWidth = active ? 2.8 : 1.5;
        ctx.lineJoin = 'round';
        ctx.beginPath();
        for (let i = 0; i < pts.length; i++) {
          const sx = lPlot.px(pts[i].pressureMPa);
          const sy = lPlot.py(pts[i].viscosityUPaS);
          if (i === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        }
        ctx.stroke();
      };
      for (const gId of GAS_LIST) if (gId !== gas) drawGasCurve(gId, false);
      drawGasCurve(gas, true);

      // Dashed horizontal kinetic estimate for selected gas
      const selCol = GAS_COLOR(gas, p);
      ctx.strokeStyle = selCol;
      ctx.lineWidth = 1.7;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.moveTo(lb.x, lPlot.py(etaEstUPaS));
      ctx.lineTo(lb.x + lb.w, lPlot.py(etaEstUPaS));
      ctx.stroke();

      // Live vertical line at pressureMPa
      const pxLive = lPlot.px(pressureMPa);
      ctx.strokeStyle = withAlpha(p.energy, 0.75);
      ctx.lineWidth = 1.3;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(pxLive, lb.y);
      ctx.lineTo(pxLive, lb.y + lb.h);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();

      // Live amber dot on active gas viscosity curve
      drawMarker(ctx, lPlot, pressureMPa, gasPoint.viscosityUPaS, p.energy, { radius: 5.5 });
      ctx.save();
      ctx.strokeStyle = p.ink;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(lPlot.px(pressureMPa), lPlot.py(gasPoint.viscosityUPaS), 5.5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      drawLegendRow(
        ctx,
        lb,
        panels[0].y + 16,
        [
          { label: 'He', color: GAS_COLOR('He', p), kind: 'line' },
          { label: 'N₂', color: GAS_COLOR('N2', p), kind: 'line' },
          { label: 'Ar', color: GAS_COLOR('Ar', p), kind: 'line' },
          { label: L.legKinetic, color: selCol, kind: 'dashed' },
        ],
        p,
        dir,
        reserveLeft,
      );

      // ---- Right panel: Mean free path OR Perrin 1909 Series 1
      const rb = insetBox(panels[1], mPanel);
      if (!showPerrin) {
        const rPlot = makePlot(
          rb,
          { min: 0.001, max: 10, scale: 'log', label: L.xP, ticks: [0.001, 0.01, 0.1, 1, 10] },
          { min: 2e-10, max: 1e-1, scale: 'log', label: L.yMfp, ticks: [1e-9, 1e-7, 1e-5, 1e-3, 1e-1] },
        );
        drawAxes(ctx, rPlot, p, { dir });

        ctx.save();
        ctx.beginPath();
        ctx.rect(rb.x, rb.y, rb.w, rb.h);
        ctx.clip();

        // 1 cm pipe reference line (y = 1e-2 m)
        const yPipe = rPlot.py(1e-2);
        ctx.strokeStyle = p.work;
        ctx.lineWidth = 1.5;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(rb.x, yPipe);
        ctx.lineTo(rb.x + rb.w, yPipe);
        ctx.stroke();

        // 100 nm pore reference line (y = 1e-7 m)
        const yPore = rPlot.py(1e-7);
        ctx.strokeStyle = p.hot;
        ctx.lineWidth = 1.6;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.moveTo(rb.x, yPore);
        ctx.lineTo(rb.x + rb.w, yPore);
        ctx.stroke();
        ctx.setLineDash([]);

        // Mean free path curve for selected gas
        const pts = GAS_TRANSPORT_DATA[gas];
        ctx.strokeStyle = selCol;
        ctx.lineWidth = 2.6;
        ctx.lineJoin = 'round';
        ctx.beginPath();
        for (let i = 0; i < pts.length; i++) {
          const nd = pts[i].densityKgM3 / species.massKg;
          const lam = meanFreePath(nd, sigmaGas);
          const sx = rPlot.px(pts[i].pressureMPa);
          const sy = rPlot.py(lam);
          if (i === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        }
        ctx.stroke();

        // Reference line labels positioned away from the diagonal λ(P) curve
        ctx.font = `600 10.5px ${p.fontUi}`;
        ctx.direction = dir;
        ctx.textBaseline = 'bottom';
        ctx.fillStyle = p.work;
        ctx.textAlign = 'left';
        ctx.fillText(L.pipe1cm, rb.x + 6, yPipe - 4);
        ctx.fillStyle = p.hot;
        ctx.textAlign = 'right';
        ctx.fillText(L.pore100, rb.x + rb.w - 6, yPore - 4);
        ctx.restore();

        // Live amber dot at current (pressureMPa, λ)
        drawMarker(ctx, rPlot, pressureMPa, kinEst.meanFreePath, p.energy, { guides: true, radius: 5.5 });
        ctx.save();
        ctx.strokeStyle = p.ink;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(rPlot.px(pressureMPa), rPlot.py(kinEst.meanFreePath), 5.5, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();

        drawLegendRow(
          ctx,
          rb,
          panels[1].y + 16,
          [
            {
              label: `${L.legMfp} (${dir === 'rtl' ? lri(GAS_FORMULA[gas]) : GAS_FORMULA[gas]})`,
              color: selCol,
              kind: 'line',
            },
          ],
          p,
          dir,
          reserveRight,
        );
      } else {
        // Perrin 1909 Series 1 bar chart + Gaussian fit + Perrin's calculated counts
        const { edgesUm, firstFound, firstCalc } = PERRIN_PROJECTIONS_DATA;
        const rPlot = makePlot(
          rb,
          {
            min: 0,
            max: 17,
            label: L.xPerrin,
            ticks: [0, 3.4, 6.8, 10.2, 13.6, 17],
            format: (v) => (Number.isInteger(v) ? String(v) : v.toFixed(1)),
          },
          { min: 0, max: 54, label: L.yPerrin, ticks: [0, 10, 20, 30, 40, 50], format: (v) => String(v) },
        );
        drawAxes(ctx, rPlot, p, { dir });

        // Bars for firstFound
        ctx.save();
        ctx.beginPath();
        ctx.rect(rb.x, rb.y, rb.w, rb.h);
        ctx.clip();
        ctx.fillStyle = withAlpha(p.cold, 0.45);
        ctx.strokeStyle = p.cold;
        ctx.lineWidth = 1.1;
        for (let i = 0; i < firstFound.length; i++) {
          const x0 = rPlot.px(edgesUm[i]);
          const x1 = rPlot.px(edgesUm[i + 1]);
          const y0 = rPlot.py(firstFound[i]);
          const y1 = rPlot.py(0);
          const bw = Math.max(2, x1 - x0 - 2);
          ctx.fillRect(x0 + 1, y0, bw, y1 - y0);
          ctx.strokeRect(x0 + 1, y0, bw, y1 - y0);
        }
        ctx.restore();

        // Exact half-normal Gaussian fit curve scaled to bin counts
        const scale =
          (perrin.totalCount * perrin.binWidthUm * (2 / (Math.sqrt(2 * Math.PI) * perrin.sigmaUm))) /
          perrin.truncMass;
        drawCurve(
          ctx,
          rPlot,
          (x) => scale * Math.exp(-(x * x) / (2 * perrin.varUm2)),
          { color: p.hot, width: 2.4, samples: 160 },
        );

        // Perrin's published calculated bin counts (open rings)
        ctx.save();
        ctx.strokeStyle = p.ink;
        ctx.fillStyle = p.paper;
        ctx.lineWidth = 1.8;
        for (let i = 0; i < firstCalc.length; i++) {
          const cx = rPlot.px(0.5 * (edgesUm[i] + edgesUm[i + 1]));
          const cy = rPlot.py(firstCalc[i]);
          ctx.beginPath();
          ctx.arc(cx, cy, 4, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
        ctx.restore();

        drawLegendRow(
          ctx,
          rb,
          panels[1].y + 16,
          [
            { label: L.legPerrinFound, color: p.cold, kind: 'box' },
            { label: L.legPerrinFit, color: p.hot, kind: 'line' },
            { label: L.legPerrinCalc, color: p.ink, kind: 'ring' },
          ],
          p,
          dir,
          reserveRight,
        );
      }
    }
  };

  const { canvasRef, invalidate } = useFigureCanvas(draw, { worldWidth: 1, worldHeight: 1, animate: false });
  useEffect(invalidate, [mode, nSystems, tOverDelta, gas, pressureMPa, showPerrin, narrow, props.lang]);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'm' || e.key === 'M') {
      setMode((m) => (m === 'fluctuations' ? 'transport' : 'fluctuations'));
    } else if (mode === 'fluctuations') {
      if (e.key === 'ArrowRight') setTOverDelta((t) => cleanTOverDelta(t + 0.02, t));
      else if (e.key === 'ArrowLeft') setTOverDelta((t) => cleanTOverDelta(t - 0.02, t));
      else if (e.key === 'ArrowUp') {
        const idx = N_CHOICES.indexOf(nSystems);
        setNSystems(N_CHOICES[Math.min(N_CHOICES.length - 1, idx + 1)]);
      } else if (e.key === 'ArrowDown') {
        const idx = N_CHOICES.indexOf(nSystems);
        setNSystems(N_CHOICES[Math.max(0, idx - 1)]);
      } else return;
    } else {
      if (e.key === 'p' || e.key === 'P') {
        setShowPerrin((s) => !s);
      } else if (e.key === 'ArrowRight') {
        setPressureMPa((pr) => pressureFromLogP(logPFromPressure(pr) + 0.1));
      } else if (e.key === 'ArrowLeft') {
        setPressureMPa((pr) => pressureFromLogP(logPFromPressure(pr) - 0.1));
      } else if (e.key === 'ArrowUp') {
        const idx = GAS_LIST.indexOf(gas);
        setGas(GAS_LIST[(idx + 1) % GAS_LIST.length]);
      } else if (e.key === 'ArrowDown') {
        const idx = GAS_LIST.indexOf(gas);
        setGas(GAS_LIST[(idx + GAS_LIST.length - 1) % GAS_LIST.length]);
      } else return;
    }
    e.preventDefault();
  };

  const onReset = () => {
    setMode(initMode);
    setNSystems(initN);
    setTOverDelta(initT);
    setGas(initGas);
    setPressureMPa(initP);
    setShowPerrin(initPerrin);
  };

  const logP = logPFromPressure(pressureMPa);

  return (
    <SimShell
      fig={props.id}
      lang={props.lang}
      label={`${L.label} ${live} ${L.keys}`}
      canvasRef={canvasRef}
      aspect={narrow ? 0.88 : 2.05}
      live={live}
      onReset={onReset}
      onKeyDown={onKeyDown}
      readout={
        mode === 'fluctuations' ? (
          <span class="gas-readout">
            <span>
              {L.rN}:{' '}
              <b class="q" dir="ltr" data-readout="n-sys">
                {nSystems}
              </b>
            </span>
            <span>
              {L.rTDelta}:{' '}
              <b class="q" dir="ltr" data-readout="t-delta">
                {fmtNum(tOverDelta, 2)}
              </b>
            </span>
            <span>
              {L.rCvNoise}:{' '}
              <b class="q" dir="ltr" data-readout="cv-noise">
                {formatEstimate(fluctCur.cvNoise)}
              </b>
            </span>
            <span>
              {L.rCvExact}:{' '}
              <b class="q" dir="ltr" data-readout="cv-exact">
                {fluctCur.cvExact.toFixed(3)}
              </b>
            </span>
            <span>
              {L.rRelFluct}:{' '}
              <b class="q" dir="ltr" data-readout="rel-fluct">
                {fluctCur.relFluctExact.toPrecision(3)}
              </b>
            </span>
          </span>
        ) : !showPerrin ? (
          <span class="gas-readout">
            <span>
              {L.rGas}:{' '}
              <b class="q" dir="ltr" data-readout="gas">
                {GAS_FORMULA[gas]}
              </b>
            </span>
            <span>
              {L.rPMpa}:{' '}
              <b class="q" dir="ltr" data-readout="p-mpa">
                {`${formatMPa(pressureMPa)} MPa`}
              </b>
            </span>
            <span>
              {L.rEtaNist}:{' '}
              <b class="q" dir="ltr" data-readout="eta-nist">
                {`${gasPoint.viscosityUPaS.toFixed(2)} µPa·s`}
              </b>
            </span>
            <span>
              {L.rEtaEst}:{' '}
              <b class="q" dir="ltr" data-readout="eta-est">
                {`${etaEstUPaS.toFixed(2)} µPa·s`}
              </b>
            </span>
            <span>
              {L.rMfp}:{' '}
              <b class="q" dir="ltr" data-readout="mfp-nm">
                {mfpNmText}
              </b>
            </span>
          </span>
        ) : (
          <span class="gas-readout">
            <span>
              {L.rPerrinVar}:{' '}
              <b class="q" dir="ltr" data-readout="perrin-var">
                {`${perrin.varUm2.toFixed(1)} µm²`}
              </b>
            </span>
            <span>
              {L.rPerrinD}:{' '}
              <b class="q" dir="ltr" data-readout="perrin-d">
                {`${sci(perrin.dM2S, 3)} m²/s`}
              </b>
            </span>
            <span>
              {L.rPerrinNa}:{' '}
              <b class="q" dir="ltr" data-readout="perrin-na">
                {`${(perrin.naInferred / 1e23).toFixed(2)}·10²³ mol⁻¹`}
              </b>
            </span>
            <span>
              {L.rNaExact}:{' '}
              <b class="q" dir="ltr" data-readout="na-exact">
                {`${(N_A / 1e23).toFixed(2)}·10²³ mol⁻¹`}
              </b>
            </span>
          </span>
        )
      }
      controls={
        <>
          <div class="group" role="group" aria-label={L.modeGroup}>
            <Toggle label={L.modeFluct} on={mode === 'fluctuations'} onChange={() => setMode('fluctuations')} />
            <Toggle label={L.modeTrans} on={mode === 'transport'} onChange={() => setMode('transport')} />
          </div>
          {mode === 'fluctuations' ? (
            <>
              <div class="group" role="group" aria-label={L.nGroup}>
                {N_CHOICES.map((n) => (
                  <Toggle
                    key={n}
                    label={<bdi dir="ltr">N = {n}</bdi>}
                    on={nSystems === n}
                    onChange={() => setNSystems(n)}
                  />
                ))}
              </div>
              <div class="group" role="group" aria-label={L.tGroup}>
                {T_PRESETS.map((tv) => (
                  <Toggle
                    key={tv}
                    label={
                      tv === 0.42 ? (
                        <>
                          <bdi dir="ltr">0.42</bdi>
                          {L.schottkyTag}
                        </>
                      ) : (
                        <bdi dir="ltr">{tv}</bdi>
                      )
                    }
                    on={tOverDelta === tv}
                    onChange={() => setTOverDelta(tv)}
                  />
                ))}
              </div>
              <Slider
                label={L.tSlider}
                min={0.2}
                max={2.5}
                step={0.01}
                value={tOverDelta}
                format={(v) => fmtNum(v, 2)}
                onChange={(v) => setTOverDelta(cleanTOverDelta(v, tOverDelta))}
              />
            </>
          ) : (
            <>
              <div class="group" role="group" aria-label={L.gasGroup}>
                {GAS_LIST.map((gId) => (
                  <Toggle
                    key={gId}
                    label={<bdi dir="ltr">{GAS_FORMULA[gId]}</bdi>}
                    on={gas === gId}
                    onChange={() => setGas(gId)}
                    swatch={gId === 'He' ? 'var(--work)' : gId === 'N2' ? 'var(--cold)' : 'var(--hot)'}
                  />
                ))}
              </div>
              <div class="group">
                <Toggle label={L.perrinToggle} on={showPerrin} onChange={setShowPerrin} />
              </div>
              <Slider
                label={L.pSlider}
                min={-3}
                max={1}
                step={0.1}
                value={logP}
                format={() => lri(`${formatMPa(pressureMPa)} MPa`)}
                onChange={(lp) => setPressureMPa(pressureFromLogP(lp))}
              />
            </>
          )}
        </>
      }
    />
  );
}
