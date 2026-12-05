/**
 * Thermodynamic potentials: `thermolab.potentials`, ported so the live figures and worked
 * examples of lesson 10.1 run the exact Legendre transforms, potentials (U, H, F, G), Maxwell
 * cross-derivative checks, isothermal free-energy minimisation, Joule-Thomson throttling,
 * noisy pressure-gauge entropy reconstruction, and rubber-band force-temperature analysis.
 * Tests: tests/physics/potentials.test.ts.
 *
 * MODEL SPECIFICATION
 *   System:        a substance given by a smooth fundamental relation S(U, V, N) — Sackur-Tetrode
 *                  ideal gas, Einstein solid, or monatomic van der Waals gas — alone, coupled to
 *                  an ideal heat bath at T (and free piston at P), or pushed through a porous plug
 *   Dynamics:      none for state functions; a released piston steps through constrained equilibria
 *                  while the bath absorbs whatever heat keeps T fixed
 *   Boundary:      diathermal wall to bath; frictionless piston for fixed P; insulated porous plug
 *   Ensemble:      macroscopic thermodynamics (ideal reservoir; finite bath is module 11)
 *   Ignored:       fluctuations, finite bath size, relaxation dynamics, and non-P dV work unless named
 *   Valid when:    reservoir >> system and S is strictly concave (for vdW gas, above T_c or outside loop)
 *   Failure modes: non-concave patches where Legendre transform folds multivalued (module 14);
 *                  small baths (module 11); fast non-equilibrium processes
 */

import { K_B, normal, uniform } from './kinetics';
import { N_A, R_GAS, vdwCriticalPoint } from './gases';

export { K_B, N_A, R_GAS, vdwCriticalPoint };

/** Exact SI 2019 Planck constant [J s]. */
export const PLANCK_H = 6.62607015e-34;
/** Atomic mass unit [kg] (CODATA 2018). */
export const AMU = 1.6605390666e-27;
/** Argon atomic mass [kg] (39.948 u). */
export const M_ARGON = 39.948 * AMU;
/** Argon molar van der Waals attraction constant a_m [Pa m^6 / mol^2]. */
export const ARGON_VDW_A_MOLAR = 0.1355;
/** Argon molar van der Waals excluded volume b_m [m^3 / mol]. */
export const ARGON_VDW_B_MOLAR = 3.201e-5;
/** Per-particle argon van der Waals constants a = a_m / N_A^2, b = b_m / N_A. */
export const ARGON_VDW_A = ARGON_VDW_A_MOLAR / (N_A * N_A);
export const ARGON_VDW_B = ARGON_VDW_B_MOLAR / N_A;
/** Exact SI 2019 Faraday constant [C / mol]. */
export const FARADAY = 96485.33212331001;

export type Relation = (u: number, v: number, n: number) => number;
export type Field = (x: number, y: number) => number;

export const DEFAULT_REL_STEP = 1e-4;
const BISECT_RTOL = 1e-13;
const BISECT_MAX_ITER = 400;
const EXPAND_MAX = 200;
const ENERGY_FLOOR = 1e-3;
const FLOOR_TEMPERATURE = 1.0;

/** Representative stretched rubber-band dataset from ThermoLab data/10-rubber-band.csv. */
export interface RubberBandReading {
  tK: number;
  forceN: number;
  sweep: 1 | 2;
}

export const RUBBER_BAND_DATA: readonly RubberBandReading[] = [
  { tK: 284.6, forceN: 1.96, sweep: 1 },
  { tK: 294.9, forceN: 2.00, sweep: 1 },
  { tK: 305.1, forceN: 2.06, sweep: 1 },
  { tK: 315.1, forceN: 2.14, sweep: 1 },
  { tK: 324.7, forceN: 2.19, sweep: 1 },
  { tK: 334.9, forceN: 2.23, sweep: 1 },
  { tK: 345.0, forceN: 2.29, sweep: 1 },
  { tK: 340.1, forceN: 2.27, sweep: 2 },
  { tK: 330.2, forceN: 2.20, sweep: 2 },
  { tK: 320.4, forceN: 2.14, sweep: 2 },
  { tK: 310.4, forceN: 2.08, sweep: 2 },
  { tK: 299.4, forceN: 2.02, sweep: 2 },
  { tK: 289.7, forceN: 1.96, sweep: 2 },
];

function xLogX(x: number): number {
  return x > 0 ? x * Math.log(x) : 0;
}

// ---------------------------------------------------------------------------
// Fundamental relations (returning NaN outside domain, matching potentials.py)
// ---------------------------------------------------------------------------

/** Stirling-form entropy S(U, n) of an Einstein solid [J/K]; NaN for U <= 0 or n <= 0. */
export function einsteinSolidEntropy(u: number, n: number, quantum: number): number {
  if (!(quantum > 0)) throw new RangeError('quantum must be positive');
  if (!(u > 0) || !(n > 0)) return Number.NaN;
  const q = u / quantum;
  return K_B * (xLogX(q + n) - xLogX(q) - xLogX(n));
}

export function einsteinSolid(quantum: number): Relation {
  if (!(quantum > 0)) throw new RangeError('quantum must be positive');
  return (u, _v, n) => einsteinSolidEntropy(u, n, quantum);
}

/** Sackur-Tetrode entropy S(U, V, N) of a monatomic ideal gas [J/K]; NaN outside domain. */
export function sackurTetrodeEntropy(u: number, v: number, n: number, mass: number): number {
  if (!(mass > 0)) throw new RangeError('mass must be positive');
  if (!(u > 0) || !(v > 0) || !(n > 0)) return Number.NaN;
  const perParticleV = v / n;
  const thermal = (4 * Math.PI * mass * u) / (3 * n * PLANCK_H * PLANCK_H);
  return n * K_B * (Math.log(perParticleV) + 1.5 * Math.log(thermal) + 2.5);
}

export function monatomicIdealGas(mass: number): Relation {
  if (!(mass > 0)) throw new RangeError('mass must be positive');
  return (u, v, n) => sackurTetrodeEntropy(u, v, n, mass);
}

/**
 * S(U, V, N) of a monatomic van der Waals gas [J/K]; NaN outside domain (V <= N b or U + aN^2/V <= 0).
 * Slopes return U = (3/2) N k_B T - a N^2 / V and P = N k_B T / (V - N b) - a N^2 / V^2.
 */
export function vanDerWaalsEntropy(
  u: number,
  v: number,
  n: number,
  mass: number,
  a: number,
  b: number,
): number {
  if (!(mass > 0) || a < 0 || b < 0) {
    throw new RangeError('mass must be positive and a, b non-negative');
  }
  if (!(v > 0) || !(n > 0)) return Number.NaN;
  const freeV = (v - n * b) / n;
  const kinetic = u + (a * n * n) / v;
  if (!(freeV > 0) || !(kinetic > 0)) return Number.NaN;
  const thermal = (4 * Math.PI * mass * kinetic) / (3 * n * PLANCK_H * PLANCK_H);
  return n * K_B * (Math.log(freeV) + 1.5 * Math.log(thermal) + 2.5);
}

export function vanDerWaalsGas(mass: number, a: number, b: number): Relation {
  if (!(mass > 0) || a < 0 || b < 0) {
    throw new RangeError('mass must be positive and a, b non-negative');
  }
  return (u, v, n) => vanDerWaalsEntropy(u, v, n, mass, a, b);
}

/** Thermal de Broglie wavelength λ = h / sqrt(2π m k_B T) [m]. */
export function thermalWavelength(mass: number, temperature: number): number {
  if (!(mass > 0) || !(temperature > 0)) throw new RangeError('mass and temperature must be positive');
  return PLANCK_H / Math.sqrt(2 * Math.PI * mass * K_B * temperature);
}

/** Closed-form Helmholtz free energy of an Einstein solid: F = n k_B T ln(1 - exp(-ε / (k_B T))) [J]. */
export function einsteinSolidFreeEnergy(temperature: number, n: number, quantum: number): number {
  if (!(temperature > 0) || !(n > 0) || !(quantum > 0)) {
    throw new RangeError('temperature, n, and quantum must be positive');
  }
  return n * K_B * temperature * Math.log(-Math.expm1(-quantum / (K_B * temperature)));
}

/** Closed-form Helmholtz free energy of a monatomic ideal gas: F = -N k_B T [ln(V/(N λ^3)) + 1] [J]. */
export function idealGasFreeEnergy(temperature: number, v: number, n: number, mass: number): number {
  const lam = thermalWavelength(mass, temperature);
  return -n * K_B * temperature * (Math.log(v / (n * lam * lam * lam)) + 1);
}

/** Closed-form Helmholtz free energy of a monatomic van der Waals gas [J]. */
export function vdwFreeEnergy(
  temperature: number,
  v: number,
  n: number,
  mass: number,
  a: number,
  b: number,
): number {
  const lam = thermalWavelength(mass, temperature);
  const freeV = v - n * b;
  if (!(freeV > 0)) return Number.NaN;
  return -n * K_B * temperature * (Math.log(freeV / (n * lam * lam * lam)) + 1) - (a * n * n) / v;
}

// ---------------------------------------------------------------------------
// Locating states: central slopes and bisections
// ---------------------------------------------------------------------------

function slopeAt(
  relation: Relation,
  u: number,
  v: number,
  n: number,
  axis: 0 | 1 | 2,
  relStep: number,
  floor = 0,
): number {
  const args: [number, number, number] = [u, v, n];
  const size = Math.max(Math.abs(args[axis]), floor);
  const step = relStep * (size > 0 ? size : 1);
  const up: [number, number, number] = [u, v, n];
  const dn: [number, number, number] = [u, v, n];
  up[axis] += step;
  dn[axis] -= step;
  return (relation(up[0], up[1], up[2]) - relation(dn[0], dn[1], dn[2])) / (2 * step);
}

function bisect(tooSmall: (x: number) => boolean, lo0: number, hi0: number, logSpace = false): number {
  let lo = lo0;
  let hi = hi0;
  for (let i = 0; i < BISECT_MAX_ITER; i++) {
    const mid = logSpace ? Math.sqrt(lo * hi) : 0.5 * (lo + hi);
    if (tooSmall(mid)) lo = mid;
    else hi = mid;
    if (Math.abs(hi - lo) <= BISECT_RTOL * Math.max(Math.abs(lo), Math.abs(hi))) break;
  }
  return 0.5 * (lo + hi);
}

function expandBracket(
  tooSmall: (x: number) => boolean,
  start: number,
  factor: number,
  upward: boolean,
): number {
  let x = start;
  for (let i = 0; i < EXPAND_MAX; i++) {
    const below = tooSmall(x);
    const wrong = upward ? below : !below;
    if (!wrong) return x;
    x = upward ? x * factor : x / factor;
  }
  throw new RangeError('could not bracket the state: is the relation monotone here?');
}

function energyWhere(tooSmall: (u: number) => boolean, scale: number): number {
  const hi = expandBracket(tooSmall, scale, 2.0, true);
  let lo = hi;
  let found = false;
  for (let i = 0; i < 64; i++) {
    lo /= 4.0;
    if (tooSmall(lo)) {
      found = true;
      break;
    }
  }
  if (!found) {
    lo = -Math.abs(hi);
    for (let i = 0; i < EXPAND_MAX; i++) {
      if (tooSmall(lo)) {
        found = true;
        break;
      }
      lo *= 2.0;
    }
    if (!found) throw new RangeError('could not bracket the energy from below');
  }
  return bisect(tooSmall, lo, hi, false);
}

function volumeWhere(tooSmall: (v: number) => boolean, guess: number): number {
  const hi = expandBracket(tooSmall, 2.0 * guess, 4.0, true);
  const lo = expandBracket(tooSmall, 0.5 * guess, 4.0, false);
  return bisect(tooSmall, lo, hi, true);
}

/** U such that (∂S/∂U)_{V,N} = 1/T [J]. */
export function energyAtTemperature(
  relation: Relation,
  temperature: number,
  volume: number,
  n: number,
  relStep = DEFAULT_REL_STEP,
): number {
  if (!(temperature > 0)) throw new RangeError('temperature must be positive');
  const target = 1 / temperature;
  const floor = ENERGY_FLOOR * n * K_B * temperature;
  return energyWhere((u) => {
    const sl = slopeAt(relation, u, volume, n, 0, relStep, floor);
    return Number.isNaN(sl) || sl > target;
  }, n * K_B * temperature);
}

/** U(S, V, N) [J]: invert S(U, V, N) for U at given entropy. */
export function energyAtEntropy(
  relation: Relation,
  entropy: number,
  volume: number,
  n: number,
): number {
  return energyWhere((u) => {
    const val = relation(u, volume, n);
    return Number.isNaN(val) || val < entropy;
  }, n * K_B * 300);
}

/** S(T, V, N) [J/K]. */
export function entropyAt(relation: Relation, temperature: number, volume: number, n: number): number {
  const u = energyAtTemperature(relation, temperature, volume, n);
  return relation(u, volume, n);
}

/** P(T, V, N) [Pa] from slopes of S(U, V, N). */
export function pressureAt(
  relation: Relation,
  temperature: number,
  volume: number,
  n: number,
  relStep = DEFAULT_REL_STEP,
): number {
  const u = energyAtTemperature(relation, temperature, volume, n, relStep);
  const floor = ENERGY_FLOOR * n * K_B * temperature;
  const dsDu = slopeAt(relation, u, volume, n, 0, relStep, floor);
  const dsDv = slopeAt(relation, u, volume, n, 1, relStep);
  return dsDv / dsDu;
}

/** (U, V) at given (T, P, N) [J, m^3]. */
export function stateAtTemperatureAndPressure(
  relation: Relation,
  temperature: number,
  pressure: number,
  n: number,
  relStep = DEFAULT_REL_STEP,
): { u: number; v: number } {
  if (!(pressure > 0)) throw new RangeError('pressure must be positive');
  const probeV = (n * K_B * temperature) / pressure;
  if (pressureAt(relation, temperature, probeV, n, relStep) === 0) {
    throw new RangeError('this relation has no volume dependence, so it has no pressure to set');
  }
  const v = volumeWhere((trialV) => {
    const p = pressureAt(relation, temperature, trialV, n, relStep);
    return Number.isNaN(p) || p > pressure;
  }, probeV);
  const u = energyAtTemperature(relation, temperature, v, n, relStep);
  return { u, v };
}

/** (U, V) at given (S, P, N) [J, m^3]. */
export function stateAtEntropyAndPressure(
  relation: Relation,
  entropy: number,
  pressure: number,
  n: number,
  relStep = DEFAULT_REL_STEP,
): { u: number; v: number } {
  if (!(pressure > 0)) throw new RangeError('pressure must be positive');
  const floor = ENERGY_FLOOR * n * K_B * FLOOR_TEMPERATURE;
  const v = volumeWhere((trialV) => {
    const u = energyAtEntropy(relation, entropy, trialV, n);
    const p =
      slopeAt(relation, u, trialV, n, 1, relStep) /
      slopeAt(relation, u, trialV, n, 0, relStep, floor);
    return Number.isNaN(p) || p > pressure;
  }, (n * K_B * 300) / pressure);
  return { u: energyAtEntropy(relation, entropy, v, n), v };
}

// ---------------------------------------------------------------------------
// The potentials and state ledger
// ---------------------------------------------------------------------------

/** F(T, V, N) = U - T S [J]. */
export function helmholtzFrom(relation: Relation, temperature: number, volume: number, n: number): number {
  const u = energyAtTemperature(relation, temperature, volume, n);
  return u - temperature * relation(u, volume, n);
}

/** G(T, P, N) = U - T S + P V [J]. */
export function gibbsFrom(relation: Relation, temperature: number, pressure: number, n: number): number {
  const { u, v } = stateAtTemperatureAndPressure(relation, temperature, pressure, n);
  return u - temperature * relation(u, v, n) + pressure * v;
}

/** H(S, P, N) = U + P V [J]. */
export function enthalpyFrom(relation: Relation, entropy: number, pressure: number, n: number): number {
  const { u, v } = stateAtEntropyAndPressure(relation, entropy, pressure, n);
  return u + pressure * v;
}

export interface Ledger {
  temperature: number;
  volume: number;
  n: number;
  energy: number;
  entropy: number;
  pressure: number;
  ts: number;
  pv: number;
  enthalpy: number;
  helmholtz: number;
  gibbs: number;
  chemicalPotential: number;
}

export function ledgerAt(relation: Relation, temperature: number, volume: number, n: number): Ledger {
  const u = energyAtTemperature(relation, temperature, volume, n);
  const s = relation(u, volume, n);
  const floor = ENERGY_FLOOR * n * K_B * temperature;
  const dsDu = slopeAt(relation, u, volume, n, 0, DEFAULT_REL_STEP, floor);
  const dsDv = slopeAt(relation, u, volume, n, 1, DEFAULT_REL_STEP);
  const dsDn = slopeAt(relation, u, volume, n, 2, DEFAULT_REL_STEP);
  const p = dsDv / dsDu;
  const mu = -dsDn / dsDu;
  const ts = temperature * s;
  const pv = p * volume;
  return {
    temperature,
    volume,
    n,
    energy: u,
    entropy: s,
    pressure: p,
    ts,
    pv,
    enthalpy: u + pv,
    helmholtz: u - ts,
    gibbs: u - ts + pv,
    chemicalPotential: mu,
  };
}

// ---------------------------------------------------------------------------
// Legendre transform (2nd-order finite differences, matching np.gradient edge_order=2)
// ---------------------------------------------------------------------------

/** Compute (slope, intercept) of tangent lines to sampled f(x): p = df/dx, g = f - p x. */
export function tangentIntercepts(
  f: ArrayLike<number>,
  x: ArrayLike<number>,
): { slope: Float64Array; intercept: Float64Array } {
  const m = x.length;
  if (m !== f.length) throw new RangeError('f and x must have the same length');
  if (m < 3) throw new RangeError('a second-order slope needs at least three samples');
  for (let i = 1; i < m; i++) {
    if (!(x[i] > x[i - 1])) throw new RangeError('x must increase strictly');
  }
  const slope = new Float64Array(m);
  const intercept = new Float64Array(m);

  // Left boundary (2nd-order Lagrange derivative on x[0], x[1], x[2])
  {
    const hs = x[1] - x[0];
    const hd = x[2] - x[1];
    slope[0] =
      -((2 * hs + hd) / (hs * (hs + hd))) * f[0] +
      ((hs + hd) / (hs * hd)) * f[1] -
      (hs / (hd * (hs + hd))) * f[2];
  }
  // Interior points (2nd-order non-uniform central difference)
  for (let i = 1; i < m - 1; i++) {
    const hs = x[i] - x[i - 1];
    const hd = x[i + 1] - x[i];
    slope[i] =
      -(hd / (hs * (hs + hd))) * f[i - 1] +
      ((hd - hs) / (hs * hd)) * f[i] +
      (hs / (hd * (hs + hd))) * f[i + 1];
  }
  // Right boundary (2nd-order Lagrange derivative on x[m-3], x[m-2], x[m-1])
  {
    const hs = x[m - 2] - x[m - 3];
    const hd = x[m - 1] - x[m - 2];
    slope[m - 1] =
      (hd / (hs * (hs + hd))) * f[m - 3] -
      ((hs + hd) / (hs * hd)) * f[m - 2] +
      ((hs + 2 * hd) / (hd * (hs + hd))) * f[m - 1];
  }

  for (let i = 0; i < m; i++) {
    intercept[i] = f[i] - slope[i] * x[i];
  }
  return { slope, intercept };
}

/** Legendre transform g(p) = f(x) - p x; throws unless slopes are strictly monotonic. */
export function legendreTransform(
  f: ArrayLike<number>,
  x: ArrayLike<number>,
): { slope: Float64Array; intercept: Float64Array } {
  const { slope, intercept } = tangentIntercepts(f, x);
  let allInc = true;
  let allDec = true;
  for (let i = 1; i < slope.length; i++) {
    if (!(slope[i] > slope[i - 1])) allInc = false;
    if (!(slope[i] < slope[i - 1])) allDec = false;
  }
  if (!allInc && !allDec) {
    throw new RangeError(
      'the slopes are not strictly monotone, so one slope names more than one point',
    );
  }
  return { slope, intercept };
}

// ---------------------------------------------------------------------------
// Maxwell cross-derivative check
// ---------------------------------------------------------------------------

/**
 * Relative cross-derivative gap (∂m/∂y - ∂n/∂x) / (|∂m/∂y| + |∂n/∂x|) in [-1, 1],
 * evaluated in log coordinates (x, y > 0) so one relStep handles scales from 1e-4 to 1e3.
 */
export function maxwellCheck(
  m: Field,
  n: Field,
  x: number,
  y: number,
  relStep = DEFAULT_REL_STEP,
): number {
  if (!(x > 0) || !(y > 0)) {
    throw new RangeError('maxwellCheck works in log coordinates; x and y must be positive');
  }
  const xi = Math.log(x);
  const eta = Math.log(y);
  const h = relStep;
  // ∂(x m)/∂ ln y = x y ∂m/∂y, and ∂(y n)/∂ ln x = x y ∂n/∂x
  const dm = (x * m(x, Math.exp(eta + h)) - x * m(x, Math.exp(eta - h))) / (2 * h);
  const dn = (y * n(Math.exp(xi + h), y) - y * n(Math.exp(xi - h), y)) / (2 * h);
  const size = Math.abs(dm) + Math.abs(dn);
  return size > 0 ? (dm - dn) / size : 0;
}

/** The coefficients of dF = -S dT - P dV at fixed N, as fields of (T, V). */
export function helmholtzForm(relation: Relation, n: number): [Field, Field] {
  const minusS: Field = (t, v) => -entropyAt(relation, t, v, n);
  const minusP: Field = (t, v) => -pressureAt(relation, t, v, n);
  return [minusS, minusP];
}

// ---------------------------------------------------------------------------
// Entropy from a pressure gauge + rubber-band linear fit
// ---------------------------------------------------------------------------

/** Simulated P(T, V) readings [Pa] with relative Gaussian noise (rows = volumes, cols = temperatures). */
export function gaugeReadings(
  relation: Relation,
  n: number,
  temperatures: ArrayLike<number>,
  volumes: ArrayLike<number>,
  noise: number,
  seed: number,
): Float64Array[] {
  if (noise < 0) throw new RangeError('noise must be non-negative');
  const rng = normal(uniform(seed));
  const rows: Float64Array[] = [];
  for (let i = 0; i < volumes.length; i++) {
    const row = new Float64Array(temperatures.length);
    for (let j = 0; j < temperatures.length; j++) {
      const pTrue = pressureAt(relation, temperatures[j], volumes[i], n);
      row[j] = pTrue * (1 + noise * rng());
    }
    rows.push(row);
  }
  return rows;
}

export interface LinearFit {
  slope: number;
  intercept: number;
  slopeError: number;
  interceptError: number;
}

/** Ordinary least-squares straight-line fit y = slope * x + intercept with unbiased SE. */
export function linearFit(x: ArrayLike<number>, y: ArrayLike<number>): LinearFit {
  const k = x.length;
  if (k !== y.length || k < 3) throw new RangeError('linearFit needs at least 3 paired points');
  let mx = 0;
  let my = 0;
  for (let i = 0; i < k; i++) {
    mx += x[i];
    my += y[i];
  }
  mx /= k;
  my /= k;
  let sxx = 0;
  let sxy = 0;
  for (let i = 0; i < k; i++) {
    const dx = x[i] - mx;
    sxx += dx * dx;
    sxy += dx * (y[i] - my);
  }
  const slope = sxy / sxx;
  const intercept = my - slope * mx;
  let rss = 0;
  for (let i = 0; i < k; i++) {
    const r = y[i] - (slope * x[i] + intercept);
    rss += r * r;
  }
  const s2 = rss / (k - 2);
  const slopeError = Math.sqrt(s2 / sxx);
  const interceptError = Math.sqrt(s2 * (1 / k + (mx * mx) / sxx));
  return { slope, intercept, slopeError, interceptError };
}

export interface GaugeEntropy {
  volumes: Float64Array;
  slopes: Float64Array;
  slopeErrors: Float64Array;
  entropyChange: Float64Array;
  entropyError: Float64Array;
}

/** Reconstruct ΔS(V) at fixed T from P(T, V) readings via (∂S/∂V)_T = (∂P/∂T)_V. */
export function entropyFromGauge(
  temperatures: ArrayLike<number>,
  volumes: ArrayLike<number>,
  pressures: readonly ArrayLike<number>[],
): GaugeEntropy {
  const nv = volumes.length;
  const nt = temperatures.length;
  if (pressures.length !== nv) throw new RangeError('pressures rows must match volumes');
  if (nt < 3) throw new RangeError('a slope with an error bar needs at least three temperatures');
  for (let i = 1; i < nv; i++) {
    if (!(volumes[i] > volumes[i - 1])) throw new RangeError('volumes must increase strictly');
  }
  const vArr = Float64Array.from(volumes);
  const slopes = new Float64Array(nv);
  const slopeErrors = new Float64Array(nv);
  for (let i = 0; i < nv; i++) {
    const fit = linearFit(temperatures, pressures[i]);
    slopes[i] = fit.slope;
    slopeErrors[i] = fit.slopeError;
  }

  const integrand = new Float64Array(nv);
  const sigma = new Float64Array(nv);
  for (let i = 0; i < nv; i++) {
    integrand[i] = slopes[i] * vArr[i];
    sigma[i] = slopeErrors[i] * vArr[i];
  }
  const dLnV = new Float64Array(nv - 1);
  for (let i = 0; i < nv - 1; i++) {
    dLnV[i] = Math.log(vArr[i + 1] / vArr[i]);
  }
  const entropyChange = new Float64Array(nv);
  const entropyError = new Float64Array(nv);
  for (let k = 1; k < nv; k++) {
    entropyChange[k] = entropyChange[k - 1] + 0.5 * (integrand[k - 1] + integrand[k]) * dLnV[k - 1];
    let variance = 0;
    for (let j = 0; j <= k; j++) {
      let w = 0;
      if (j < k) w += 0.5 * dLnV[j];
      if (j > 0) w += 0.5 * dLnV[j - 1];
      variance += (w * sigma[j]) ** 2;
    }
    entropyError[k] = Math.sqrt(variance);
  }
  return { volumes: vArr, slopes, slopeErrors, entropyChange, entropyError };
}

/** Fit the 13 reference rubber-band readings: returns (∂f/∂T)_L [N/K] and SE. */
export function rubberBandFit(data: readonly RubberBandReading[] = RUBBER_BAND_DATA): LinearFit {
  return linearFit(
    data.map((r) => r.tK),
    data.map((r) => r.forceN),
  );
}

// ---------------------------------------------------------------------------
// Free-energy minimisation at fixed T and V (piston against a heat bath)
// ---------------------------------------------------------------------------

export interface MinimizationTrace {
  temperature: number;
  share: Float64Array;
  energy: Float64Array;
  entropy: Float64Array;
  freeEnergy: Float64Array;
  pressureA: Float64Array;
  pressureB: Float64Array;
  bathEntropyChange: Float64Array;
  systemEntropyChange: Float64Array;
  totalEntropyChange: Float64Array;
}

const GOLDEN = (Math.sqrt(5) - 1) / 2;

function goldenMinimum(fn: (x: number) => number, lo0: number, hi0: number, tol: number): number {
  let lo = lo0;
  let hi = hi0;
  let x1 = hi - GOLDEN * (hi - lo);
  let x2 = lo + GOLDEN * (hi - lo);
  let f1 = fn(x1);
  let f2 = fn(x2);
  while (hi - lo > tol) {
    if (f1 > f2) {
      lo = x1;
      x1 = x2;
      f1 = f2;
      x2 = lo + GOLDEN * (hi - lo);
      f2 = fn(x2);
    } else {
      hi = x2;
      x2 = x1;
      f2 = f1;
      x1 = hi - GOLDEN * (hi - lo);
      f1 = fn(x1);
    }
  }
  return 0.5 * (lo + hi);
}

/**
 * Release a piston inside a rigid box of volume V in contact with a bath at tBath,
 * stepping from startShare = V_A/V to the minimum of F_A + F_B.
 */
export function freeEnergyMinimization(
  relation: Relation,
  tBath: number,
  volume: number,
  nA: number,
  nB: number,
  startShare: number,
  nSteps = 201,
  tolerance = 1e-10,
): MinimizationTrace {
  if (!(startShare > 0 && startShare < 1)) {
    throw new RangeError('startShare must lie strictly between 0 and 1');
  }
  if (nSteps < 2) throw new RangeError('nSteps must be at least 2');

  const totalF = (share: number): number =>
    helmholtzFrom(relation, tBath, share * volume, nA) +
    helmholtzFrom(relation, tBath, (1 - share) * volume, nB);

  const edge = 1e-6;
  const endShare = goldenMinimum(totalF, edge, 1 - edge, tolerance);

  const share = new Float64Array(nSteps);
  const energy = new Float64Array(nSteps);
  const entropy = new Float64Array(nSteps);
  const freeEnergy = new Float64Array(nSteps);
  const pressureA = new Float64Array(nSteps);
  const pressureB = new Float64Array(nSteps);
  const bathEntropyChange = new Float64Array(nSteps);
  const systemEntropyChange = new Float64Array(nSteps);
  const totalEntropyChange = new Float64Array(nSteps);

  for (let i = 0; i < nSteps; i++) {
    const sh = startShare + ((endShare - startShare) * i) / (nSteps - 1);
    const va = sh * volume;
    const vb = (1 - sh) * volume;
    const ua = energyAtTemperature(relation, tBath, va, nA);
    const ub = energyAtTemperature(relation, tBath, vb, nB);
    const sa = relation(ua, va, nA);
    const sb = relation(ub, vb, nB);
    const uTot = ua + ub;
    const sTot = sa + sb;
    share[i] = sh;
    energy[i] = uTot;
    entropy[i] = sTot;
    freeEnergy[i] = uTot - tBath * sTot;
    pressureA[i] = pressureAt(relation, tBath, va, nA);
    pressureB[i] = pressureAt(relation, tBath, vb, nB);
  }

  for (let i = 0; i < nSteps; i++) {
    bathEntropyChange[i] = -(energy[i] - energy[0]) / tBath;
    systemEntropyChange[i] = entropy[i] - entropy[0];
    totalEntropyChange[i] = systemEntropyChange[i] + bathEntropyChange[i];
  }

  return {
    temperature: tBath,
    share,
    energy,
    entropy,
    freeEnergy,
    pressureA,
    pressureB,
    bathEntropyChange,
    systemEntropyChange,
    totalEntropyChange,
  };
}

// ---------------------------------------------------------------------------
// Joule-Thomson throttling: H_in = H_out
// ---------------------------------------------------------------------------

export interface Throttled {
  pressureIn: number;
  pressureOut: number;
  temperatureIn: number;
  temperatureOut: number;
  volumeIn: number;
  volumeOut: number;
  energyIn: number;
  energyOut: number;
  enthalpyIn: number;
  enthalpyOut: number;
  temperatureChange: number;
}

export function throttle(
  relation: Relation,
  n: number,
  temperatureIn: number,
  pressureIn: number,
  pressureOut: number,
  relStep = DEFAULT_REL_STEP,
): Throttled {
  if (!(pressureIn > 0) || !(pressureOut > 0)) {
    throw new RangeError('pressures must be positive');
  }
  const { u: uIn, v: vIn } = stateAtTemperatureAndPressure(
    relation,
    temperatureIn,
    pressureIn,
    n,
    relStep,
  );
  const h = uIn + pressureIn * vIn;
  if (!(h > 0)) {
    throw new RangeError('throttle needs a positive enthalpy (a gas, not a dense liquid)');
  }
  const floor = ENERGY_FLOOR * n * K_B * FLOOR_TEMPERATURE;
  const pressureGivenV = (v: number): number => {
    const u = h - pressureOut * v;
    return (
      slopeAt(relation, u, v, n, 1, relStep) / slopeAt(relation, u, v, n, 0, relStep, floor)
    );
  };
  const hi = (h / pressureOut) * (1 - 1e-9);
  const vOut = bisect((v) => {
    const p = pressureGivenV(v);
    return Number.isNaN(p) || p > pressureOut;
  }, 1e-9 * hi, hi, true);
  const uOut = h - pressureOut * vOut;
  const tOut = 1 / slopeAt(relation, uOut, vOut, n, 0, relStep, floor);
  const hOut = uOut + pressureOut * vOut;
  return {
    pressureIn,
    pressureOut,
    temperatureIn,
    temperatureOut: tOut,
    volumeIn: vIn,
    volumeOut: vOut,
    energyIn: uIn,
    energyOut: uOut,
    enthalpyIn: h,
    enthalpyOut: hOut,
    temperatureChange: tOut - temperatureIn,
  };
}
