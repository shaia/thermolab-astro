/**
 * Statistical ensembles: a small system sharing quanta with a finite Einstein-solid bath,
 * and how equal weights on the isolated composite produce the Boltzmann factor on the part
 * (lesson 11.1). A TypeScript port of `thermolab.ensembles`, self-contained on `master`.
 * Tests: tests/physics/ensembles.test.ts.
 *
 * MODEL SPECIFICATION
 *   System:        a small system with discrete energy levels — a two-level system whose gap
 *                  is a whole number of quanta, or an Einstein solid of n oscillators with
 *                  level degeneracy g_k = C(k + n - 1, k) — sharing q_tot quanta with an
 *                  Einstein-solid bath of N_bath oscillators
 *   Dynamics:      none — every accessible joint microstate of system plus bath is counted
 *                  and weighted equally (no time evolution, no sampling, no random numbers)
 *   Boundary:      composite is isolated (q_tot fixed); internal wall is rigid and passes
 *                  quanta only (dW_on = 0)
 *   Ensemble:      exact microcanonical for the composite; system marginal converges to the
 *                  canonical (Boltzmann) distribution as N_bath -> infinity
 *   Ignored:       wall coupling energy, unequal quantum sizes, spatial structure, exchange rate
 *   Valid when:    shared quantum size and genuinely isolated composite (enumeration exact at
 *                  every size; canonical limit additionally needs E_s << U_bath and small
 *                  bath curvature E_s^2 |d^2 ln Omega_bath / dU^2| << 1)
 *   Failure modes: tiny bath with no smooth slope (N_bath = 1 gives beta = 0), or E_s comparable
 *                  to U_tot where the marginal visibly bends below the exponential
 */

import { K_B } from './kinetics';

export { K_B };
export const EPSILON_REF = 1e-21; // J, default quantum used throughout Module 11 verification
export const EV_TO_J = 1.602176634e-19; // J/eV, exact (SI 2019)
export const G_STD = 9.80665; // m/s^2, ISO 2533 standard gravity
export const R_ISA = 8.31432; // J/(mol K), ISO 2533 standard gas constant

/* ------------------------------------------------------------------ exact log-gamma & multiplicities */

/**
 * Lanczos approximation to ln Gamma(z) for real z > 0 (g = 7, 9 coefficients; ~15-digit accuracy).
 */
export function logGamma(z: number): number {
  if (!(z > 0) || !Number.isFinite(z)) {
    throw new RangeError('logGamma requires a finite positive argument');
  }
  const p = [
    0.99999999999980993,
    676.5203681218851,
    -1259.1392167224028,
    771.32342877765313,
    -176.61502916214059,
    12.507343278686905,
    -0.13857109526572012,
    9.9843695780195716e-6,
    1.5056327351493116e-7,
  ];
  if (z < 0.5) {
    return Math.log(Math.PI / Math.sin(Math.PI * z)) - logGamma(1 - z);
  }
  const x = z - 1;
  let a = p[0];
  for (let i = 1; i < p.length; i++) {
    a += p[i] / (x + i);
  }
  const t = x + 7.5;
  return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a);
}

/**
 * Exact ln Omega(n, q) = ln C(q + n - 1, q) for an Einstein solid of `n` oscillators holding `q` quanta.
 * Returns -Infinity for q < 0 (unreachable level).
 */
export function einsteinLogMultiplicity(q: number, n: number): number {
  if (!Number.isInteger(n) || n < 1) {
    throw new RangeError('n must be a positive integer');
  }
  if (q < 0) return -Infinity;
  if (q === 0) return 0;
  return logGamma(q + n) - logGamma(q + 1) - logGamma(n);
}

/** Numerically stable ln(sum_i exp(values[i])), ignoring -Infinity entries. */
export function logSumExp(values: ArrayLike<number>): number {
  let max = -Infinity;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (Number.isFinite(v) && v > max) max = v;
  }
  if (max === -Infinity) return -Infinity;
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (Number.isFinite(v)) sum += Math.exp(v - max);
  }
  return max + Math.log(sum);
}

/* ------------------------------------------------------------------ system levels */

export interface Levels {
  /** level energies in whole quanta k_s >= 0 */
  quanta: Int32Array;
  /** ln g_s for each level */
  logDegeneracy: Float64Array;
  /** energy quantum epsilon [J] */
  quantum: number;
  /** E_s = k_s * epsilon [J] */
  energies: Float64Array;
  /** g_s = exp(logDegeneracy) */
  degeneracy: Float64Array;
}

export function makeLevels(
  quantaList: ArrayLike<number>,
  logDegeneracyList: ArrayLike<number>,
  quantum = EPSILON_REF,
): Levels {
  if (quantaList.length === 0) throw new RangeError('levels need at least one entry');
  if (logDegeneracyList.length !== quantaList.length) {
    throw new RangeError('every level needs exactly one degeneracy');
  }
  if (!(quantum > 0)) throw new RangeError('quantum must be positive');
  const n = quantaList.length;
  const quanta = new Int32Array(n);
  const logDegeneracy = new Float64Array(n);
  const energies = new Float64Array(n);
  const degeneracy = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const k = quantaList[i];
    if (!Number.isInteger(k) || k < 0) {
      throw new RangeError('level energies must be non-negative integers');
    }
    quanta[i] = k;
    logDegeneracy[i] = logDegeneracyList[i];
    energies[i] = k * quantum;
    degeneracy[i] = Math.exp(logDegeneracyList[i]);
  }
  return { quanta, logDegeneracy, quantum, energies, degeneracy };
}

/** A non-degenerate ground state at 0 and one excited state at `gapQuanta * quantum`. */
export function twoLevel(gapQuanta: number, quantum = EPSILON_REF): Levels {
  if (!Number.isInteger(gapQuanta) || gapQuanta < 1) {
    throw new RangeError('gapQuanta must be a positive integer');
  }
  return makeLevels([0, gapQuanta], [0, 0], quantum);
}

/** Levels k = 0..maxQuanta of an Einstein solid of `nOscillators` oscillators. */
export function einsteinLevels(
  nOscillators: number,
  maxQuanta: number,
  quantum = EPSILON_REF,
): Levels {
  if (!Number.isInteger(nOscillators) || nOscillators < 1) {
    throw new RangeError('nOscillators must be a positive integer');
  }
  if (!Number.isInteger(maxQuanta) || maxQuanta < 0) {
    throw new RangeError('maxQuanta must be a non-negative integer');
  }
  const q = new Int32Array(maxQuanta + 1);
  const lg = new Float64Array(maxQuanta + 1);
  for (let k = 0; k <= maxQuanta; k++) {
    q[k] = k;
    lg[k] = einsteinLogMultiplicity(k, nOscillators);
  }
  return makeLevels(q, lg, quantum);
}

/* ------------------------------------------------------------------ exact joint enumeration */

export interface JointEnumeration {
  levels: Levels;
  nBath: number;
  totalQuanta: number;
  bathQuanta: Int32Array;
  logBathMultiplicity: Float64Array;
  logJointCount: Float64Array;
  accessible: boolean[];
  logTotalMultiplicity: number;
  jointMicrostateProbability: number;
}

/** Exact enumeration of all joint microstates of `levels` sharing `totalQuanta` with an Einstein bath. */
export function enumerateJoint(
  levels: Levels,
  nBath: number,
  totalQuanta: number,
): JointEnumeration {
  if (!Number.isInteger(nBath) || nBath < 1) {
    throw new RangeError('nBath must be a positive integer');
  }
  if (!Number.isInteger(totalQuanta) || totalQuanta < 0) {
    throw new RangeError('totalQuanta must be a non-negative integer');
  }
  const m = levels.quanta.length;
  const bathQuanta = new Int32Array(m);
  const logBathMultiplicity = new Float64Array(m);
  const logJointCount = new Float64Array(m);
  const accessible: boolean[] = new Array(m);
  for (let i = 0; i < m; i++) {
    const qb = totalQuanta - levels.quanta[i];
    bathQuanta[i] = qb;
    const lb = einsteinLogMultiplicity(qb, nBath);
    logBathMultiplicity[i] = lb;
    logJointCount[i] = levels.logDegeneracy[i] + lb;
    accessible[i] = qb >= 0;
  }
  const logTotalMultiplicity = logSumExp(logJointCount);
  const jointMicrostateProbability = Math.exp(-logTotalMultiplicity);
  return {
    levels,
    nBath,
    totalQuanta,
    bathQuanta,
    logBathMultiplicity,
    logJointCount,
    accessible,
    logTotalMultiplicity,
    jointMicrostateProbability,
  };
}

/** System marginal P(level s) = g_s Omega_bath(q_tot - k_s) / Omega_total. Exact at every bath size. */
export function marginalOccupation(joint: JointEnumeration): Float64Array {
  const m = joint.logJointCount.length;
  const out = new Float64Array(m);
  for (let i = 0; i < m; i++) {
    const v = joint.logJointCount[i];
    out[i] = Number.isFinite(v) ? Math.exp(v - joint.logTotalMultiplicity) : 0;
  }
  return out;
}

export interface ExplicitJointState {
  levelIndex: number;
  subState: number;
  bathOccupation: number[];
}

function compositions(total: number, parts: number): number[][] {
  const result: number[][] = [];
  const current = new Array<number>(parts);
  const rec = (idx: number, rem: number) => {
    if (idx === parts - 1) {
      current[idx] = rem;
      result.push(current.slice());
      return;
    }
    for (let v = 0; v <= rem; v++) {
      current[idx] = v;
      rec(idx + 1, rem - v);
    }
  };
  rec(0, total);
  return result;
}

/**
 * List every joint microstate one by one, for hand-checkable sizes only.
 * Throws if Omega_total exceeds `limit` (default 100_000).
 */
export function explicitJointMicrostates(
  levels: Levels,
  nBath: number,
  totalQuanta: number,
  limit = 100_000,
): ExplicitJointState[] {
  const joint = enumerateJoint(levels, nBath, totalQuanta);
  if (joint.logTotalMultiplicity > Math.log(limit)) {
    throw new RangeError(`more than ${limit} joint microstates; use enumerateJoint instead`);
  }
  const states: ExplicitJointState[] = [];
  for (let i = 0; i < joint.bathQuanta.length; i++) {
    const qb = joint.bathQuanta[i];
    if (qb < 0) continue;
    const g = Math.round(levels.degeneracy[i]);
    const comps = compositions(qb, nBath);
    for (const occ of comps) {
      for (let sub = 0; sub < g; sub++) {
        states.push({ levelIndex: i, subState: sub, bathOccupation: occ });
      }
    }
  }
  return states;
}

/* ------------------------------------------------------------------ canonical limit & sweeps */

/**
 * Temperature T [K] of an infinite Einstein bath with `quantaPerOscillator` quanta per oscillator:
 * T = epsilon / (k_B ln(1 + 1 / x)).
 */
export function bathTemperature(quantaPerOscillator: number, quantum = EPSILON_REF): number {
  if (!(quantaPerOscillator > 0)) {
    throw new RangeError('quantaPerOscillator must be positive');
  }
  if (!(quantum > 0)) throw new RangeError('quantum must be positive');
  return quantum / (K_B * Math.log(1 + 1 / quantaPerOscillator));
}

/** Canonical Boltzmann distribution P_k = g_k exp(-E_k / (k_B T)) / Z. */
export function boltzmannDistribution(levels: Levels, temperature: number): Float64Array {
  if (!(temperature > 0)) throw new RangeError('temperature must be positive');
  const m = levels.quanta.length;
  const logW = new Float64Array(m);
  const invKt = 1 / (K_B * temperature);
  for (let i = 0; i < m; i++) {
    logW[i] = levels.logDegeneracy[i] - levels.energies[i] * invKt;
  }
  const logZ = logSumExp(logW);
  const out = new Float64Array(m);
  for (let i = 0; i < m; i++) {
    out[i] = Math.exp(logW[i] - logZ);
  }
  return out;
}

/** Sup-norm distance max_s |p_s - q_s|. */
export function supNorm(p: ArrayLike<number>, q: ArrayLike<number>): number {
  let max = 0;
  for (let i = 0; i < p.length; i++) {
    const d = Math.abs(p[i] - q[i]);
    if (d > max) max = d;
  }
  return max;
}

export interface BathSweep {
  levels: Levels;
  nBath: number[];
  totalQuanta: number[];
  quantaPerOscillator: number;
  marginals: Float64Array[];
  temperature: number;
  reference: Float64Array;
  distances: number[];
}

/** Exact marginals across growing bath sizes at fixed energy per oscillator, vs Boltzmann limit. */
export function bathSizeSweep(
  levels: Levels,
  nBathValues: number[],
  quantaPerOscillator: number,
): BathSweep {
  const temperature = bathTemperature(quantaPerOscillator, levels.quantum);
  const reference = boltzmannDistribution(levels, temperature);
  const totalQuanta: number[] = [];
  const marginals: Float64Array[] = [];
  const distances: number[] = [];
  for (const n of nBathValues) {
    const qTot = Math.round(quantaPerOscillator * n);
    totalQuanta.push(qTot);
    const m = marginalOccupation(enumerateJoint(levels, n, qTot));
    marginals.push(m);
    distances.push(supNorm(m, reference));
  }
  return {
    levels,
    nBath: nBathValues.slice(),
    totalQuanta,
    quantaPerOscillator,
    marginals,
    temperature,
    reference,
    distances,
  };
}

/** Ordinary least-squares slope in log–log space: y ~ C x^alpha. */
export function scalingExponent(xs: ArrayLike<number>, ys: ArrayLike<number>): number {
  const n = xs.length;
  let sx = 0;
  let sy = 0;
  for (let i = 0; i < n; i++) {
    sx += Math.log(xs[i]);
    sy += Math.log(ys[i]);
  }
  const mx = sx / n;
  const my = sy / n;
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    const dx = Math.log(xs[i]) - mx;
    const dy = Math.log(ys[i]) - my;
    num += dx * dy;
    den += dx * dx;
  }
  return num / den;
}

/* ------------------------------------------------------------------ exact bath slope & curvature */

function harmonicTerms(nBath: number, quanta: number, power: 1 | 2): number {
  if (!Number.isInteger(nBath) || nBath < 1) {
    throw new RangeError('nBath must be a positive integer');
  }
  if (quanta < 0) throw new RangeError('quanta must be non-negative');
  let sum = 0;
  for (let j = 1; j < nBath; j++) {
    const inv = 1 / (quanta + j);
    sum += power === 1 ? inv : inv * inv;
  }
  return sum;
}

/** Exact beta = d(ln Omega_bath)/dU = (1/epsilon) sum_{j=1}^{N-1} 1/(q + j) [1/J]. */
export function bathBetaExact(nBath: number, quanta: number, quantum = EPSILON_REF): number {
  if (!(quantum > 0)) throw new RangeError('quantum must be positive');
  return harmonicTerms(nBath, quanta, 1) / quantum;
}

/** Exact curvature d^2(ln Omega_bath)/dU^2 = -(1/epsilon^2) sum_{j=1}^{N-1} 1/(q + j)^2 [1/J^2]. */
export function bathCurvatureExact(nBath: number, quanta: number, quantum = EPSILON_REF): number {
  if (!(quantum > 0)) throw new RangeError('quantum must be positive');
  const s = harmonicTerms(nBath, quanta, 2);
  return s === 0 ? 0 : -s / (quantum * quantum);
}

/** Central-difference estimate beta ~ [ln Omega(N, q+1) - ln Omega(N, q-1)] / (2 epsilon) [1/J]. */
export function betaOfBath(nBath: number, quanta: number, quantum = EPSILON_REF): number {
  if (!Number.isInteger(quanta) || quanta < 1) {
    throw new RangeError('betaOfBath needs quanta >= 1');
  }
  if (!(quantum > 0)) throw new RangeError('quantum must be positive');
  const up = einsteinLogMultiplicity(quanta + 1, nBath);
  const down = einsteinLogMultiplicity(quanta - 1, nBath);
  return (up - down) / (2 * quantum);
}

/** Measured log correction beyond -beta E_s: ln[Omega_bath(q - k)/Omega_bath(q)] + beta E_k. */
export function measuredLogCorrection(joint: JointEnumeration): Float64Array {
  const beta = bathBetaExact(joint.nBath, joint.totalQuanta, joint.levels.quantum);
  const base = einsteinLogMultiplicity(joint.totalQuanta, joint.nBath);
  const m = joint.levels.quanta.length;
  const out = new Float64Array(m);
  for (let i = 0; i < m; i++) {
    out[i] = joint.accessible[i]
      ? joint.logBathMultiplicity[i] - base + beta * joint.levels.energies[i]
      : Number.NaN;
  }
  return out;
}

/** Second-order predicted log correction: (1/2) E_k^2 * d^2(ln Omega_bath)/dU^2. */
export function predictedLogCorrection(joint: JointEnumeration): Float64Array {
  const curv = bathCurvatureExact(joint.nBath, joint.totalQuanta, joint.levels.quantum);
  const m = joint.levels.quanta.length;
  const out = new Float64Array(m);
  for (let i = 0; i < m; i++) {
    const e = joint.levels.energies[i];
    out[i] = joint.accessible[i] ? 0.5 * e * e * curv : Number.NaN;
  }
  return out;
}

/* ------------------------------------------------------------------ closed-form two-level & energy moments */

export interface TwoLevelResult {
  p0: number;
  p1: number;
  meanEnergy: number;
}

/** Closed-form canonical occupations and mean energy of a two-level system with gap `gap` [J] at `T` [K]. */
export function twoLevelCanon(gap: number, temperature: number): TwoLevelResult {
  if (!(gap > 0)) throw new RangeError('gap must be positive');
  if (!(temperature > 0)) throw new RangeError('temperature must be positive');
  const r = gap / (K_B * temperature);
  // Stable log(1 + exp(r)) and log(1 + exp(-r))
  const log1pExpPos = r > 0 ? r + Math.log1p(Math.exp(-r)) : Math.log1p(Math.exp(r));
  const log1pExpNeg = -r > 0 ? -r + Math.log1p(Math.exp(r)) : Math.log1p(Math.exp(-r));
  const p1 = Math.exp(-log1pExpPos);
  const p0 = Math.exp(-log1pExpNeg);
  return { p0, p1, meanEnergy: gap * p1 };
}

export interface EnergyMoments {
  mean: number;
  std: number;
  relSpread: number;
}

/** Mean, standard deviation, and relative spread sigma_E / <E> under the Boltzmann distribution. */
export function energyMoments(levels: Levels, temperature: number): EnergyMoments {
  const p = boltzmannDistribution(levels, temperature);
  let mean = 0;
  for (let i = 0; i < p.length; i++) mean += p[i] * levels.energies[i];
  let variance = 0;
  for (let i = 0; i < p.length; i++) {
    const d = levels.energies[i] - mean;
    variance += p[i] * d * d;
  }
  const std = Math.sqrt(Math.max(variance, 0));
  return { mean, std, relSpread: mean > 0 ? std / mean : 0 };
}

/* ------------------------------------------------------------------ ISO 2533 Standard Atmosphere (11-standard-atmosphere.csv) */

export interface AtmosphereRow {
  /** geopotential altitude h [m] */
  h: number;
  /** temperature T [K] */
  T: number;
  /** pressure P [Pa] */
  P: number;
}

/** International Standard Atmosphere (ISO 2533:1975), 0–20 km every 500 m (41 rows). */
export const STANDARD_ATMOSPHERE_DATA: readonly AtmosphereRow[] = [
  { h: 0, T: 288.15, P: 101325.0 },
  { h: 500, T: 284.90, P: 95460.8 },
  { h: 1000, T: 281.65, P: 89874.6 },
  { h: 1500, T: 278.40, P: 84556.0 },
  { h: 2000, T: 275.15, P: 79495.2 },
  { h: 2500, T: 271.90, P: 74682.5 },
  { h: 3000, T: 268.65, P: 70108.5 },
  { h: 3500, T: 265.40, P: 65764.1 },
  { h: 4000, T: 262.15, P: 61640.2 },
  { h: 4500, T: 258.90, P: 57728.3 },
  { h: 5000, T: 255.65, P: 54019.9 },
  { h: 5500, T: 252.40, P: 50506.8 },
  { h: 6000, T: 249.15, P: 47181.0 },
  { h: 6500, T: 245.90, P: 44034.8 },
  { h: 7000, T: 242.65, P: 41060.7 },
  { h: 7500, T: 239.40, P: 38251.4 },
  { h: 8000, T: 236.15, P: 35599.8 },
  { h: 8500, T: 232.90, P: 33099.0 },
  { h: 9000, T: 229.65, P: 30742.5 },
  { h: 9500, T: 226.40, P: 28523.6 },
  { h: 10000, T: 223.15, P: 26436.3 },
  { h: 10500, T: 219.90, P: 24474.4 },
  { h: 11000, T: 216.65, P: 22632.1 },
  { h: 11500, T: 216.65, P: 20916.2 },
  { h: 12000, T: 216.65, P: 19330.4 },
  { h: 12500, T: 216.65, P: 17864.8 },
  { h: 13000, T: 216.65, P: 16510.4 },
  { h: 13500, T: 216.65, P: 15258.7 },
  { h: 14000, T: 216.65, P: 14101.8 },
  { h: 14500, T: 216.65, P: 13032.7 },
  { h: 15000, T: 216.65, P: 12044.6 },
  { h: 15500, T: 216.65, P: 11131.4 },
  { h: 16000, T: 216.65, P: 10287.5 },
  { h: 16500, T: 216.65, P: 9507.5 },
  { h: 17000, T: 216.65, P: 8786.7 },
  { h: 17500, T: 216.65, P: 8120.5 },
  { h: 18000, T: 216.65, P: 7504.8 },
  { h: 18500, T: 216.65, P: 6935.9 },
  { h: 19000, T: 216.65, P: 6410.0 },
  { h: 19500, T: 216.65, P: 5924.0 },
  { h: 20000, T: 216.65, P: 5474.9 },
];

export interface AtmosphereFit {
  /** fitted slope of ln(P/P0) vs h [1/m] */
  slope: number;
  /** fitted intercept of ln(P/P0) vs h */
  intercept: number;
  /** scale height H = -1/slope [m] */
  scaleHeight: number;
  /** inferred molar mass M = R_ISA * T / (g * H) [kg/mol] */
  molarMassKgPerMol: number;
  /** max absolute residual in ln(P/P0) across the isothermal layer */
  maxResidual: number;
}

/** OLS fit of ln(P/P0) vs h on the isothermal stratosphere (11–20 km, T = 216.65 K). */
export function fitStratosphere(): AtmosphereFit {
  const p0 = STANDARD_ATMOSPHERE_DATA[0].P;
  const rows = STANDARD_ATMOSPHERE_DATA.filter((r) => r.h >= 11000);
  const n = rows.length;
  let sh = 0;
  let sy = 0;
  for (const r of rows) {
    sh += r.h;
    sy += Math.log(r.P / p0);
  }
  const mh = sh / n;
  const my = sy / n;
  let num = 0;
  let den = 0;
  for (const r of rows) {
    const dh = r.h - mh;
    const dy = Math.log(r.P / p0) - my;
    num += dh * dy;
    den += dh * dh;
  }
  const slope = num / den;
  const intercept = my - slope * mh;
  const scaleHeight = -1 / slope;
  const tStrat = rows[0].T;
  const molarMassKgPerMol = (R_ISA * tStrat) / (G_STD * scaleHeight);
  let maxResidual = 0;
  for (const r of rows) {
    const res = Math.abs(Math.log(r.P / p0) - (intercept + slope * r.h));
    if (res > maxResidual) maxResidual = res;
  }
  return { slope, intercept, scaleHeight, molarMassKgPerMol, maxResidual };
}
