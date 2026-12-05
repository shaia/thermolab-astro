/**
 * Quantum statistics: identical particles, Bose–Einstein and Fermi–Dirac gases.
 *
 * Faithful TypeScript port of `thermolab/quantum.py`, standalone on `master` (imports only
 * K_B, N_A, R_GAS from `./gases` and seeded PRNG `uniform`, `normal` from `./kinetics`).
 *
 * MODEL SPECIFICATION
 *   System:        ideal gas of identical noninteracting particles (bosons, fermions, or classical)
 *                  in a rigid cubic box of volume V, spin degeneracy g_s.
 *   Dynamics:      none (thermal equilibrium); only `sampleOccupation` and
 *                  `syntheticMetalHeatCapacity` draw seeded random numbers.
 *   Boundary:      each single-particle state exchanges energy and particles with a reservoir at (T, mu);
 *                  mean particle number is held fixed by solving for mu.
 *   Ensemble:      grand canonical, state by state.
 *   Ignored:       all particle–particle interactions, trap geometry (uniform box only),
 *                  relativity (checked in `whiteDwarf`), crystal band structure / effective masses.
 */

import { K_B, N_A, R_GAS } from './gases';
import { normal, uniform } from './kinetics';

export { K_B, N_A, R_GAS };

/** Planck constant h [J s] (exact SI 2019). */
export const PLANCK_H = 6.62607015e-34;

/** Reduced Planck constant hbar = h / (2 pi) [J s]. */
export const H_BAR = PLANCK_H / (2 * Math.PI);

/** Speed of light in vacuum c [m/s] (exact SI 2019). */
export const C_LIGHT = 299_792_458;

/** Unified atomic mass unit m_u [kg] (CODATA 2018). */
export const AMU = 1.6605390666e-27;

/** Elementary charge / electronvolt [J/eV] (exact SI 2019). */
export const ELECTRON_VOLT = 1.602176634e-19;

/** Electron mass m_e [kg] (CODATA 2018). */
export const M_ELECTRON = 9.1093837015e-31;

/** Mass of a helium-4 atom [kg]: 4.002603254 u (AME 2016). */
export const M_HELIUM4 = 4.002603254 * AMU;

/** Newtonian gravitational constant G [m^3 kg^-1 s^-2] (CODATA 2018). */
export const GRAVITATIONAL_CONSTANT = 6.6743e-11;

/** Solar mass M_sun [kg]: IAU 2015 nominal G M_sun / G. */
export const SOLAR_MASS = 1.3271244e20 / GRAVITATIONAL_CONSTANT;

/** Riemann zeta(3/2): excited-state capacity of an ideal 3D Bose gas in units of g_s V / lambda^3. */
export const ZETA_3_2 = 2.612375348685488;

/** Riemann zeta(5/2): sets energy and pressure of an ideal 3D Bose gas below T_c. */
export const ZETA_5_2 = 1.341487257250917;

/** Molar mass of silver [kg/mol] (NIST Smith & Fickett 1995). */
export const SILVER_MOLAR_MASS = 0.1078682;

/** Density of silver [kg/m^3]. */
export const SILVER_DENSITY = 10_490;

export type QuantumStatistics = 'be' | 'fd' | 'mb';

export const STATISTICS: readonly QuantumStatistics[] = ['be', 'fd', 'mb'];

const X_TAIL = 60.0;
const DEFAULT_POINTS = 1024;
const BISECT_MAX_ITER = 200;

/* ------------------------------------------------------------------ exact helpers (gamma, erfc) */

/** Exact Gamma(s) for half-integer s = 1/2, 3/2, 5/2, ... */
function halfIntGamma(order: number): number {
  const twoS = Math.round(2 * order);
  if (order < 0.5 || Math.abs(2 * order - twoS) > 1e-12 || twoS % 2 === 0) {
    throw new RangeError('order must be a half-integer >= 1/2');
  }
  let g = Math.sqrt(Math.PI);
  for (let s = 0.5; s < order - 1e-12; s += 1) {
    g *= s;
  }
  return g;
}

/**
 * Full double-precision complementary error function erfc(x) for x >= 0.
 * Uses Maclaurin series of erf(x) for x < 2.2 and Lentz continued fraction for erfc(x) for x >= 2.2.
 * Accurate to < 1e-15 across all x >= 0.
 */
export function erfc(x: number): number {
  if (x < 0) return 2 - erfc(-x);
  if (x === 0) return 1;
  if (x > 27) return 0;
  if (x < 2.2) {
    const x2 = x * x;
    let term = x;
    let sum = x;
    for (let k = 1; k <= 60; k++) {
      term *= -x2 / k;
      const contrib = term / (2 * k + 1);
      sum += contrib;
      if (Math.abs(contrib) <= 1e-16 * Math.abs(sum)) break;
    }
    return 1 - (2 / Math.sqrt(Math.PI)) * sum;
  }
  // Continued fraction: erfc(x) = (e^(-x^2) / sqrt(pi)) * 1/(x + (1/2)/(x + (2/2)/(x + ...)))
  const tiny = 1e-300;
  let c = 1 / tiny;
  let d = 1 / x;
  let f = d;
  for (let n = 1; n <= 120; n++) {
    const a = 0.5 * n;
    d = x + a * d;
    if (Math.abs(d) < tiny) d = tiny;
    c = x + a / c;
    if (Math.abs(c) < tiny) c = tiny;
    d = 1 / d;
    const delta = c * d;
    f *= delta;
    if (Math.abs(delta - 1) <= 1e-15) break;
  }
  return (Math.exp(-x * x) / Math.sqrt(Math.PI)) * f;
}

function checkSpin(spinDegeneracy: number): void {
  if (!Number.isInteger(spinDegeneracy) || spinDegeneracy < 1) {
    throw new RangeError('spinDegeneracy must be an integer >= 1');
  }
}

function checkStats(statistics: QuantumStatistics): void {
  if (statistics !== 'be' && statistics !== 'fd' && statistics !== 'mb') {
    throw new RangeError(`invalid statistics: ${String(statistics)}`);
  }
}

function occupationX(x: number, statistics: QuantumStatistics): number {
  if (statistics === 'be') {
    if (x > 700) return 0;
    return Math.exp(-x) / -Math.expm1(-x);
  }
  if (statistics === 'fd') {
    if (x >= 0) {
      if (x > 700) return 0;
      const e = Math.exp(-x);
      return e / (1 + e);
    }
    if (x < -700) return 1;
    const e = Math.exp(x);
    return 1 / (1 + e);
  }
  return x > 700 ? 0 : Math.exp(-x);
}

/** Binomial coefficient C(n, k) for non-negative integers. */
export function comb(n: number, k: number): number {
  if (!Number.isInteger(n) || !Number.isInteger(k) || n < 0 || k < 0) {
    throw new RangeError('n and k must be non-negative integers');
  }
  if (k > n) return 0;
  const r = Math.min(k, n - k);
  let res = 1;
  for (let i = 1; i <= r; i++) {
    res = (res * (n - r + i)) / i;
  }
  return Math.round(res);
}

function logFactorial(n: number): number {
  let s = 0;
  for (let i = 2; i <= n; i++) s += Math.log(i);
  return s;
}

/* ------------------------------------------------------------------ counting & occupations */

/** Number of distinct many-particle states of N particles in M single-particle levels. */
export function countStates(
  nLevels: number,
  nParticles: number,
  statistics: QuantumStatistics,
): number {
  checkStats(statistics);
  if (!Number.isInteger(nLevels) || nLevels < 1 || !Number.isInteger(nParticles) || nParticles < 0) {
    throw new RangeError('need nLevels >= 1 and nParticles >= 0');
  }
  if (statistics === 'mb') return nLevels ** nParticles;
  if (statistics === 'be') return comb(nLevels + nParticles - 1, nParticles);
  return comb(nLevels, nParticles);
}

/** Bose–Einstein mean occupation 1 / (exp((eps - mu)/(k_B T)) - 1), requiring mu < eps. */
export function boseEinstein(eps: number, mu: number, temperature: number): number {
  if (!(temperature > 0)) throw new RangeError('temperature must be positive');
  const x = (eps - mu) / (K_B * temperature);
  if (!(x > 0)) {
    throw new RangeError('a boson state at or below mu would hold infinitely many particles: need mu < eps');
  }
  return occupationX(x, 'be');
}

/** Fermi–Dirac mean occupation 1 / (exp((eps - mu)/(k_B T)) + 1). */
export function fermiDirac(eps: number, mu: number, temperature: number): number {
  if (!(temperature > 0)) throw new RangeError('temperature must be positive');
  return occupationX((eps - mu) / (K_B * temperature), 'fd');
}

/** Maxwell–Boltzmann classical occupation exp(-(eps - mu)/(k_B T)). */
export function maxwellBoltzmann(eps: number, mu: number, temperature: number): number {
  if (!(temperature > 0)) throw new RangeError('temperature must be positive');
  return occupationX((eps - mu) / (K_B * temperature), 'mb');
}

/** Mean occupation under 'be', 'fd', or 'mb'. */
export function occupation(
  eps: number,
  mu: number,
  temperature: number,
  statistics: QuantumStatistics,
): number {
  checkStats(statistics);
  if (statistics === 'be') return boseEinstein(eps, mu, temperature);
  if (statistics === 'fd') return fermiDirac(eps, mu, temperature);
  return maxwellBoltzmann(eps, mu, temperature);
}

/** Variance of one state's occupation: n(1 + n) for BE, n(1 - n) for FD, n for MB. */
export function occupationVariance(
  eps: number,
  mu: number,
  temperature: number,
  statistics: QuantumStatistics,
): number {
  const n = occupation(eps, mu, temperature, statistics);
  const sign = statistics === 'be' ? 1 : statistics === 'fd' ? -1 : 0;
  return n * (1 + sign * n);
}

/** Explicit grand-canonical sum over n = 0..nMax (or {0, 1} for FD) returning { mean, variance }. */
export function explicitOccupation(
  eps: number,
  mu: number,
  temperature: number,
  statistics: QuantumStatistics,
  nMax = 4000,
): { readonly mean: number; readonly variance: number } {
  checkStats(statistics);
  if (!(temperature > 0)) throw new RangeError('temperature must be positive');
  const x = (eps - mu) / (K_B * temperature);
  const ns: number[] = [];
  const logW: number[] = [];
  if (statistics === 'fd') {
    ns.push(0, 1);
    logW.push(0, -x);
  } else {
    if (statistics === 'be') {
      if (!(x > 0)) throw new RangeError('need mu < eps for bosons');
      if (nMax * x < 40) throw new RangeError('nMax too small for this boson occupation');
    }
    let lf = 0;
    for (let k = 0; k <= nMax; k++) {
      if (k > 1) lf += Math.log(k);
      ns.push(k);
      logW.push(statistics === 'mb' ? -k * x - lf : -k * x);
    }
  }
  let maxLog = -Infinity;
  for (let i = 0; i < logW.length; i++) if (logW[i] > maxLog) maxLog = logW[i];
  let wSum = 0;
  const w = new Float64Array(ns.length);
  for (let i = 0; i < ns.length; i++) {
    const wi = Math.exp(logW[i] - maxLog);
    w[i] = wi;
    wSum += wi;
  }
  let mean = 0;
  for (let i = 0; i < ns.length; i++) {
    w[i] /= wSum;
    mean += ns[i] * w[i];
  }
  let variance = 0;
  for (let i = 0; i < ns.length; i++) {
    const d = ns[i] - mean;
    variance += d * d * w[i];
  }
  return { mean, variance };
}

/** Draw `size` independent single-state occupations from the grand-canonical distribution. */
export function sampleOccupation(
  eps: number,
  mu: number,
  temperature: number,
  statistics: QuantumStatistics,
  size: number,
  seed = 42,
): Int32Array {
  checkStats(statistics);
  if (!(temperature > 0) || !Number.isInteger(size) || size < 1) {
    throw new RangeError('temperature must be positive and size >= 1');
  }
  const x = (eps - mu) / (K_B * temperature);
  const rand = uniform(seed);
  const out = new Int32Array(size);
  if (statistics === 'be') {
    if (!(x > 0)) throw new RangeError('need mu < eps for bosons');
    // Geometric distribution P(n) = (1 - e^-x) e^(-n x): n = floor(-ln(U) / x)
    for (let i = 0; i < size; i++) {
      const u = Math.max(1e-16, rand());
      out[i] = Math.floor(-Math.log(u) / x);
    }
    return out;
  }
  if (statistics === 'fd') {
    const p1 = occupationX(x, 'fd');
    for (let i = 0; i < size; i++) out[i] = rand() < p1 ? 1 : 0;
    return out;
  }
  // Poisson with mean lambda = e^-x (Knuth for small lambda, exact inverse CDF)
  const lam = Math.exp(-x);
  if (lam > 500) {
    throw new RangeError('x too negative for exact Knuth Poisson sampler');
  }
  const lim = Math.exp(-lam);
  for (let i = 0; i < size; i++) {
    let k = 0;
    let p = 1;
    while (true) {
      p *= rand();
      if (p <= lim) break;
      k++;
    }
    out[i] = k;
  }
  return out;
}

/* ------------------------------------------------------------------ box states & thermal wavelength */

/** Thermal de Broglie wavelength lambda = h / sqrt(2 pi m k_B T) [m]. */
export function thermalWavelength(temperature: number, mass: number): number {
  if (!(temperature > 0) || !(mass > 0)) {
    throw new RangeError('temperature and mass must be positive');
  }
  return PLANCK_H / Math.sqrt(2 * Math.PI * mass * K_B * temperature);
}

/** Degeneracy parameter n lambda^3 = n / n_Q (dimensionless). Classical when << 1. */
export function degeneracyParameter(
  numberDensity: number,
  temperature: number,
  mass: number,
): number {
  if (!(numberDensity > 0)) throw new RangeError('numberDensity must be positive');
  const lam = thermalWavelength(temperature, mass);
  return numberDensity * lam * lam * lam;
}

/** Energy unit eps_1 = hbar^2 pi^2 / (2 m L^2) [J] of a hard-walled cube of side L. */
export function boxLevelUnit(side: number, mass: number): number {
  if (!(side > 0) || !(mass > 0)) throw new RangeError('side and mass must be positive');
  const k1 = (H_BAR * Math.PI) / side;
  return (k1 * k1) / (2 * mass);
}

/** Exact count of standing-wave states in a cube with energy <= epsMax (times spinDegeneracy). */
export function countBoxStates(
  side: number,
  mass: number,
  epsMax: number,
  spinDegeneracy = 1,
): number {
  checkSpin(spinDegeneracy);
  if (!(epsMax >= 0)) throw new RangeError('epsMax must be non-negative');
  if (epsMax === 0) return 0;
  const r2 = epsMax / boxLevelUnit(side, mass);
  const nTop = Math.floor(Math.sqrt(r2));
  if (nTop > 4000) throw new RangeError('too many states to enumerate explicitly');
  let count = 0;
  for (let nx = 1; nx <= nTop; nx++) {
    const rx = r2 - nx * nx;
    if (rx < 2) break;
    const nyMax = Math.floor(Math.sqrt(rx - 1));
    for (let ny = 1; ny <= nyMax; ny++) {
      const rem = rx - ny * ny;
      if (rem >= 1) count += Math.floor(Math.sqrt(rem));
    }
  }
  return spinDegeneracy * count;
}

/** Smooth continuum state count N(eps) = g_s V (2 m eps / hbar^2)^(3/2) / (6 pi^2). */
export function smoothStateCount(
  side: number,
  mass: number,
  epsMax: number,
  spinDegeneracy = 1,
): number {
  checkSpin(spinDegeneracy);
  if (!(side > 0) || !(mass > 0) || !(epsMax >= 0)) {
    throw new RangeError('side and mass must be positive and epsMax non-negative');
  }
  return (
    (spinDegeneracy * side ** 3 * ((2 * mass * epsMax) / (H_BAR * H_BAR)) ** 1.5) /
    (6 * Math.PI * Math.PI)
  );
}

/** 3D box density of states g(eps) = g_s V (2m / hbar^2)^(3/2) sqrt(eps) / (4 pi^2) [1/J]. */
export function densityOfStates3d(
  eps: number,
  volume: number,
  mass: number,
  spinDegeneracy = 1,
): number {
  checkSpin(spinDegeneracy);
  if (!(volume > 0) || !(mass > 0) || !(eps >= 0)) {
    throw new RangeError('volume and mass must be positive and eps non-negative');
  }
  return (
    (spinDegeneracy * volume * ((2 * mass) / (H_BAR * H_BAR)) ** 1.5 * Math.sqrt(eps)) /
    (4 * Math.PI * Math.PI)
  );
}

/** Degeneracy table d[s] = #{(nx, ny, nz) in Z_+^3 : nx^2 + ny^2 + nz^2 = s} for s <= sMax. */
export function boxLevelDegeneracies(sMax: number): Int32Array {
  if (!Number.isInteger(sMax) || sMax < 3) {
    throw new RangeError('sMax must be an integer >= 3');
  }
  if (sMax > 2_000_000) throw new RangeError('sMax too large');
  const mMax = Math.floor(Math.sqrt(sMax));
  const squares = new Int32Array(mMax);
  for (let i = 1; i <= mMax; i++) squares[i - 1] = i * i;

  const pairs = new Int32Array(sMax + 1);
  for (let i = 0; i < mMax; i++) {
    const si = squares[i];
    for (let j = 0; j < mMax; j++) {
      const sum = si + squares[j];
      if (sum > sMax) break;
      pairs[sum] += 1;
    }
  }

  const triples = new Int32Array(sMax + 1);
  for (let i = 0; i < mMax; i++) {
    const q = squares[i];
    const limit = sMax - q;
    for (let s = 2; s <= limit; s++) {
      const p = pairs[s];
      if (p > 0) triples[s + q] += p;
    }
  }
  return triples;
}

/* ------------------------------------------------------------------ occupation integrals & mu */

function bosePoleIntegral(a: number, order: number): number {
  if (order === 0.5) {
    return a === 0 ? Infinity : (Math.PI * erfc(Math.sqrt(a))) / Math.sqrt(a);
  }
  let value = Math.sqrt(Math.PI) * Math.exp(-a) - Math.PI * Math.sqrt(a) * erfc(Math.sqrt(a));
  let s = 1.5;
  while (s < order - 1e-12) {
    value = halfIntGamma(s) * Math.exp(-a) - a * value;
    s += 1;
  }
  return value;
}

/**
 * Dimensionless occupation integral F_s(eta) = (1/Gamma(s)) int_0^inf x^(s-1) n(x - eta) dx.
 * Uses x = y^2 trapezoidal quadrature (exponentially convergent for smooth even integrands)
 * with exact analytic pole subtraction for bosons when -1 < eta <= 0.
 */
export function occupationIntegral(
  eta: number,
  statistics: QuantumStatistics,
  order = 1.5,
  nPoints = DEFAULT_POINTS,
): number {
  checkStats(statistics);
  const gOrd = halfIntGamma(order);
  if (!Number.isInteger(nPoints) || nPoints < 16) {
    throw new RangeError('nPoints must be an integer >= 16');
  }
  if (statistics === 'be' && eta > 0) {
    throw new RangeError('a Bose gas needs eta <= 0');
  }
  if (statistics === 'fd' && eta > nPoints / 4) {
    throw new RangeError('eta too degenerate for nPoints; increase nPoints or use T = 0 forms');
  }
  const yMax = Math.sqrt(Math.max(eta, 0) + X_TAIL);
  const dy = yMax / nPoints;
  const pow = 2 * order - 1;

  if (statistics === 'be' && eta > -1) {
    const a = -eta;
    if (order === 0.5 && a === 0) return Infinity;
    let sum = 0;
    for (let i = 0; i <= nPoints; i++) {
      const y = i * dy;
      const u = y * y + a;
      const rem =
        u < 1e-3
          ? 0.5 - (5 * u) / 12 + (u * u) / 6 - (31 * u * u * u) / 720
          : 1 / Math.expm1(u) - Math.exp(-u) / u;
      const val = 2 * y ** pow * rem;
      sum += i === 0 || i === nPoints ? 0.5 * val : val;
    }
    return (dy * sum + bosePoleIntegral(a, order)) / gOrd;
  }

  let sum = 0;
  for (let i = 0; i <= nPoints; i++) {
    const y = i * dy;
    const val = 2 * y ** pow * occupationX(y * y - eta, statistics);
    sum += i === 0 || i === nPoints ? 0.5 * val : val;
  }
  return (dy * sum) / gOrd;
}

/** Solve F_{3/2}(eta) = reducedDensity (= n lambda^3 / g_s) for eta = mu / (k_B T) by bisection. */
export function solveEta(
  reducedDensity: number,
  statistics: QuantumStatistics,
  nPoints = DEFAULT_POINTS,
): number {
  checkStats(statistics);
  if (!(reducedDensity > 0)) throw new RangeError('reducedDensity must be positive');
  const logT = Math.log(reducedDensity);
  let lo: number;
  let hi: number;
  if (statistics === 'be') {
    if (reducedDensity >= ZETA_3_2) return 0;
    lo = logT - Math.log(ZETA_3_2);
    hi = Math.min(logT, 0);
  } else if (statistics === 'mb') {
    lo = logT - 1;
    hi = logT + 1;
  } else {
    const etaZeroT = (0.75 * Math.sqrt(Math.PI) * reducedDensity) ** (2 / 3);
    lo = logT;
    hi = Math.max(Math.log(2 * reducedDensity), etaZeroT);
  }

  const pts = statistics === 'fd' ? Math.max(nPoints, Math.ceil(hi * 6)) : nPoints;
  for (let i = 0; i < BISECT_MAX_ITER; i++) {
    const mid = 0.5 * (lo + hi);
    if (hi - lo <= 1e-14 * Math.max(1, Math.abs(lo), Math.abs(hi))) break;
    if (occupationIntegral(mid, statistics, 1.5, pts) < reducedDensity) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return 0.5 * (lo + hi);
}

/** Chemical potential mu [J] at fixed density n and temperature T. */
export function solveMu(
  numberDensity: number,
  temperature: number,
  mass: number,
  statistics: QuantumStatistics,
  spinDegeneracy = 1,
  nPoints = DEFAULT_POINTS,
): number {
  checkSpin(spinDegeneracy);
  const reduced = degeneracyParameter(numberDensity, temperature, mass) / spinDegeneracy;
  return K_B * temperature * solveEta(reduced, statistics, nPoints);
}

export interface IdealQuantumGas {
  readonly statistics: QuantumStatistics;
  readonly temperature: number;
  readonly numberDensity: number;
  readonly spinDegeneracy: number;
  readonly mu: number;
  readonly degeneracyParameter: number;
  readonly condensateFraction: number;
  readonly energyPerParticle: number;
  readonly pressure: number;
  readonly classicalPressure: number;
  readonly heatCapacityPerParticle: number;
}

/** Solve for mu and evaluate U/N, P, N_0/N, and C_V/N of an ideal quantum gas. */
export function idealQuantumGas(
  numberDensity: number,
  temperature: number,
  mass: number,
  statistics: QuantumStatistics,
  spinDegeneracy = 1,
  nPoints = DEFAULT_POINTS,
): IdealQuantumGas {
  checkStats(statistics);
  checkSpin(spinDegeneracy);
  const d = degeneracyParameter(numberDensity, temperature, mass);
  const eta = solveEta(d / spinDegeneracy, statistics, nPoints);
  const pts = statistics === 'fd' ? Math.max(nPoints, Math.ceil(Math.max(eta, 0) * 6)) : nPoints;
  const f52 = occupationIntegral(eta, statistics, 2.5, pts);
  const f32 = occupationIntegral(eta, statistics, 1.5, pts);
  const energy = (1.5 * K_B * temperature * spinDegeneracy * f52) / d;
  const condensed = statistics === 'be' && eta === 0;
  let fraction = 0;
  let heatCapacity: number;
  if (condensed) {
    fraction = Math.max(0, 1 - (spinDegeneracy * f32) / d);
    heatCapacity = (2.5 * energy) / temperature;
  } else {
    const f12 = occupationIntegral(eta, statistics, 0.5, pts);
    heatCapacity = K_B * ((3.75 * f52) / f32 - (2.25 * f32) / f12);
  }
  return {
    statistics,
    temperature,
    numberDensity,
    spinDegeneracy,
    mu: K_B * temperature * eta,
    degeneracyParameter: d,
    condensateFraction: fraction,
    energyPerParticle: energy,
    pressure: (2 / 3) * numberDensity * energy,
    classicalPressure: numberDensity * K_B * temperature,
    heatCapacityPerParticle: heatCapacity,
  };
}

/** Dimensionless thermodynamic properties directly from reduced density d = n lambda^3 / g_s. */
export function reducedQuantumGas(
  reducedDensity: number,
  statistics: QuantumStatistics,
  nPoints = 512,
): {
  readonly eta: number;
  readonly condensateFraction: number;
  readonly pressureRatio: number; // P / (n k_B T)
  readonly cvOverNkB: number; // C_V / (N k_B)
} {
  checkStats(statistics);
  const eta = solveEta(reducedDensity, statistics, nPoints);
  const pts = statistics === 'fd' ? Math.max(nPoints, Math.ceil(Math.max(eta, 0) * 6)) : nPoints;
  const f52 = occupationIntegral(eta, statistics, 2.5, pts);
  const f32 = occupationIntegral(eta, statistics, 1.5, pts);
  const pressureRatio = f52 / reducedDensity;
  if (statistics === 'be' && eta === 0) {
    return {
      eta: 0,
      condensateFraction: Math.max(0, 1 - f32 / reducedDensity),
      pressureRatio,
      cvOverNkB: 3.75 * pressureRatio,
    };
  }
  const f12 = occupationIntegral(eta, statistics, 0.5, pts);
  return {
    eta,
    condensateFraction: 0,
    pressureRatio,
    cvOverNkB: (3.75 * f52) / f32 - (2.25 * f32) / f12,
  };
}

/* ------------------------------------------------------------------ Bose–Einstein condensation */

/** Ideal 3D box condensation temperature T_c [K]. */
export function becTc(numberDensity: number, mass: number, spinDegeneracy = 1): number {
  checkSpin(spinDegeneracy);
  if (!(numberDensity > 0) || !(mass > 0)) {
    throw new RangeError('numberDensity and mass must be positive');
  }
  return (
    ((2 * Math.PI * H_BAR * H_BAR) / (mass * K_B)) *
    (numberDensity / (spinDegeneracy * ZETA_3_2)) ** (2 / 3)
  );
}

/** Ideal thermodynamic-limit condensate fraction N_0 / N = max(0, 1 - (T/T_c)^(3/2)). */
export function condensateFraction(temperature: number, tC: number): number {
  if (!(tC > 0) || !(temperature >= 0)) {
    throw new RangeError('tC must be positive and temperature non-negative');
  }
  return Math.max(0, 1 - (temperature / tC) ** 1.5);
}

/**
 * Exact level-by-level condensate fraction N_0 / N for `nParticles` spinless bosons
 * in a hard-walled cubic box, evaluated at an array of reduced temperatures T / T_c.
 */
export function finiteBoxCondensateFraction(
  nParticles: number,
  tOverTcList: readonly number[],
  xCut = 30.0,
): number[] {
  if (!Number.isInteger(nParticles) || nParticles < 2 || nParticles > 1_000_000) {
    throw new RangeError('nParticles must be an integer between 2 and 1e6');
  }
  let maxT = 0;
  for (const t of tOverTcList) {
    if (!(t >= 0)) throw new RangeError('tOverTc must be non-negative');
    if (t > maxT) maxT = t;
  }
  const tauC = (4 / Math.PI) * (nParticles / ZETA_3_2) ** (2 / 3);
  const sMax = 3 + Math.ceil(xCut * tauC * Math.max(maxT, 1e-9));
  const deg = boxLevelDegeneracies(sMax);

  const gaps: number[] = [];
  const weights: number[] = [];
  for (let s = 4; s <= sMax; s++) {
    if (deg[s] > 0) {
      gaps.push(s - 3);
      weights.push(deg[s]);
    }
  }

  return tOverTcList.map((t) => {
    if (t === 0) return 1;
    const tau = t * tauC;
    const total = (delta: number): number => {
      let sum = Math.exp(-delta) / -Math.expm1(-delta);
      for (let i = 0; i < gaps.length; i++) {
        const z = gaps[i] / tau + delta;
        if (z > 40) break;
        sum += (weights[i] * Math.exp(-z)) / -Math.expm1(-z);
      }
      return sum;
    };

    let lo = Math.log(Math.log1p(1 / nParticles));
    let hi = lo;
    while (total(Math.exp(hi)) > nParticles) hi += 1;
    for (let iter = 0; iter < 120; iter++) {
      const mid = 0.5 * (lo + hi);
      if (hi - lo < 1e-12) break;
      if (total(Math.exp(mid)) > nParticles) lo = mid;
      else hi = mid;
    }
    const delta = Math.exp(0.5 * (lo + hi));
    return Math.exp(-delta) / -Math.expm1(-delta) / nParticles;
  });
}

/* ------------------------------------------------------------------ degenerate Fermi gas */

/** Fermi wavevector k_F = (6 pi^2 n / g_s)^(1/3) [1/m]. */
export function fermiWavevector(numberDensity: number, spinDegeneracy = 2): number {
  checkSpin(spinDegeneracy);
  if (!(numberDensity > 0)) throw new RangeError('numberDensity must be positive');
  return ((6 * Math.PI * Math.PI * numberDensity) / spinDegeneracy) ** (1 / 3);
}

/** Fermi energy eps_F = hbar^2 k_F^2 / (2m) [J]. */
export function fermiEnergy(numberDensity: number, mass: number, spinDegeneracy = 2): number {
  if (!(mass > 0)) throw new RangeError('mass must be positive');
  const kf = fermiWavevector(numberDensity, spinDegeneracy);
  return (H_BAR * H_BAR * kf * kf) / (2 * mass);
}

/** Fermi temperature T_F = eps_F / k_B [K]. */
export function fermiTemperature(numberDensity: number, mass: number, spinDegeneracy = 2): number {
  return fermiEnergy(numberDensity, mass, spinDegeneracy) / K_B;
}

/** Fermi velocity v_F = hbar k_F / m [m/s]. */
export function fermiVelocity(numberDensity: number, mass: number, spinDegeneracy = 2): number {
  if (!(mass > 0)) throw new RangeError('mass must be positive');
  return (H_BAR * fermiWavevector(numberDensity, spinDegeneracy)) / mass;
}

/** Ground-state mean energy per fermion (3/5) eps_F [J]. */
export function fermiGasEnergy(numberDensity: number, mass: number, spinDegeneracy = 2): number {
  return 0.6 * fermiEnergy(numberDensity, mass, spinDegeneracy);
}

/** Ground-state degeneracy pressure P_0 = (2/5) n eps_F [Pa]. */
export function fermiGasPressure(numberDensity: number, mass: number, spinDegeneracy = 2): number {
  return 0.4 * numberDensity * fermiEnergy(numberDensity, mass, spinDegeneracy);
}

/** Low-temperature Sommerfeld electronic heat capacity C_el = (pi^2/2) N k_B (T / T_F) [J/K]. */
export function electronicHeatCapacity(temperature: number, tF: number, n = 1): number {
  if (!(tF > 0) || !(n > 0) || !(temperature >= 0)) {
    throw new RangeError('tF and n must be positive, temperature non-negative');
  }
  return (0.5 * Math.PI * Math.PI * n * K_B * temperature) / tF;
}

/** Free-electron Sommerfeld coefficient gamma = (pi^2/2) z R / T_F [J mol^-1 K^-2]. */
export function freeElectronGamma(
  electronDensity: number,
  electronsPerAtom = 1,
  mass = M_ELECTRON,
): number {
  if (!Number.isInteger(electronsPerAtom) || electronsPerAtom < 1) {
    throw new RangeError('electronsPerAtom must be an integer >= 1');
  }
  const tF = fermiTemperature(electronDensity, mass, 2);
  return (0.5 * Math.PI * Math.PI * electronsPerAtom * R_GAS) / tF;
}

/** Dimensionless ideal Fermi gas curves as a function of reduced temperature T / T_F. */
export function fermiGasAtReducedT(
  tOverTf: number,
  nPoints = 512,
): {
  readonly eta: number;
  readonly muOverEf: number;
  readonly cvOverNkB: number;
  readonly pressureOverP0: number;
} {
  if (!(tOverTf > 0)) throw new RangeError('tOverTf must be positive');
  // Since n lambda^3 / g_s = (4 / (3 sqrt(pi))) * (T_F / T)^(3/2)
  const reduced = (4 / (3 * Math.sqrt(Math.PI))) * tOverTf ** -1.5;
  if (tOverTf < 0.015) {
    // Sommerfeld expansion is accurate to < 1e-6 below T/T_F = 0.015
    const r2 = tOverTf * tOverTf;
    const muOverEf = 1 - (Math.PI * Math.PI * r2) / 12;
    const cvOverNkB = 0.5 * Math.PI * Math.PI * tOverTf * (1 - (3 * Math.PI * Math.PI * r2) / 10);
    const pressureOverP0 = 1 + (5 * Math.PI * Math.PI * r2) / 12;
    return { eta: muOverEf / tOverTf, muOverEf, cvOverNkB, pressureOverP0 };
  }
  const res = reducedQuantumGas(reduced, 'fd', nPoints);
  const muOverEf = res.eta * tOverTf;
  // P / P_0 = (P / n k_B T) * (5/2) * (T / T_F)
  const pressureOverP0 = res.pressureRatio * 2.5 * tOverTf;
  return { eta: res.eta, muOverEf, cvOverNkB: res.cvOverNkB, pressureOverP0 };
}

/* ------------------------------------------------------------------ low-T metal fit & NIST silver */

/** Debye low-temperature lattice heat capacity (12 pi^4 / 5) N k_B (T / theta_D)^3 [J/K]. */
export function debyeLowT(temperature: number, thetaD: number, n = N_A): number {
  if (!(thetaD > 0) || !(n > 0) || !(temperature >= 0)) {
    throw new RangeError('thetaD and n must be positive, temperature non-negative');
  }
  return ((12 * Math.PI ** 4) / 5) * n * K_B * (temperature / thetaD) ** 3;
}

export interface MetalFit {
  readonly gamma: number;
  readonly gammaSigma: number;
  readonly beta: number;
  readonly betaSigma: number;
  readonly n: number;
  readonly residuals: readonly number[];
  readonly debyeTemperature: number;
  readonly debyeTemperatureSigma: number;
}

/** Ordinary least-squares fit of C / T = gamma + beta T^2 for a metal at low T. */
export function fitMetalHeatCapacity(
  temperatures: readonly number[],
  heatCapacities: readonly number[],
  n = N_A,
): MetalFit {
  const m = temperatures.length;
  if (m !== heatCapacities.length || m < 3) {
    throw new RangeError('need matching arrays of at least 3 temperatures and heat capacities');
  }
  let s0 = 0;
  let sx = 0;
  let sxx = 0;
  let sy = 0;
  let sxy = 0;
  const xs = new Float64Array(m);
  const ys = new Float64Array(m);
  for (let i = 0; i < m; i++) {
    const t = temperatures[i];
    const c = heatCapacities[i];
    if (!(t > 0) || !(c > 0)) throw new RangeError('temperatures and heatCapacities must be positive');
    const x = t * t;
    const y = c / t;
    xs[i] = x;
    ys[i] = y;
    s0 += 1;
    sx += x;
    sxx += x * x;
    sy += y;
    sxy += x * y;
  }
  const det = s0 * sxx - sx * sx;
  const gamma = (sxx * sy - sx * sxy) / det;
  const beta = (s0 * sxy - sx * sy) / det;
  const residuals: number[] = [];
  let ssRes = 0;
  for (let i = 0; i < m; i++) {
    const r = ys[i] - (gamma + beta * xs[i]);
    residuals.push(r);
    ssRes += r * r;
  }
  const scatter = ssRes / (m - 2);
  const gammaSigma = Math.sqrt((scatter * sxx) / det);
  const betaSigma = Math.sqrt((scatter * s0) / det);
  const debyeTemperature = ((12 * Math.PI ** 4 * n * K_B) / (5 * beta)) ** (1 / 3);
  const debyeTemperatureSigma = (debyeTemperature * betaSigma) / (3 * beta);
  return {
    gamma,
    gammaSigma,
    beta,
    betaSigma,
    n,
    residuals,
    debyeTemperature,
    debyeTemperatureSigma,
  };
}

/** Synthetic low-T metal heat capacity gamma T + Debye T^3 with seeded relative Gaussian noise. */
export function syntheticMetalHeatCapacity(
  temperatures: readonly number[],
  gamma: number,
  thetaD: number,
  seed = 42,
  n = N_A,
  noise = 0.02,
): number[] {
  if (!(noise >= 0)) throw new RangeError('noise must be non-negative');
  const sampleNormal = normal(uniform(seed));
  return temperatures.map((t) => {
    if (!(t > 0)) throw new RangeError('temperatures must be positive');
    const clean = gamma * t + debyeLowT(t, thetaD, n);
    return clean * (1 + noise * sampleNormal());
  });
}

/* ------------------------------------------------------------------ white dwarf estimate */

export interface WhiteDwarf {
  readonly mass: number;
  readonly radius: number;
  readonly electronDensity: number;
  readonly fermiEnergy: number;
  readonly relativity: number; // p_F / (m_e c)
}

/** Nonrelativistic uniform-sphere white dwarf equilibrium radius and Fermi energy. */
export function whiteDwarf(mass: number, electronsPerNucleon = 0.5): WhiteDwarf {
  if (!(mass > 0) || !(electronsPerNucleon > 0) || electronsPerNucleon > 1) {
    throw new RangeError('mass must be positive and electronsPerNucleon in (0, 1]');
  }
  const nE = (electronsPerNucleon * mass) / AMU;
  const radius =
    (((H_BAR * H_BAR) / M_ELECTRON) *
      ((9 * Math.PI) / 4) ** (2 / 3) *
      nE ** (5 / 3)) /
    (GRAVITATIONAL_CONSTANT * mass * mass);
  const electronDensity = nE / ((4 / 3) * Math.PI * radius ** 3);
  const ef = fermiEnergy(electronDensity, M_ELECTRON, 2);
  const relativity = Math.sqrt(2 * M_ELECTRON * ef) / (M_ELECTRON * C_LIGHT);
  return { mass, radius, electronDensity, fermiEnergy: ef, relativity };
}

/* ------------------------------------------------------------------ NIST Silver Cp (1-300 K) */

export interface SilverCpPoint {
  readonly t: number;
  readonly cpJKgK: number;
}

/** Convert NIST specific heat [J/(kg K)] to molar heat capacity [J/(mol K)] for silver. */
export function silverMolarCp(cpJKgK: number): number {
  return cpJKgK * SILVER_MOLAR_MASS;
}

/**
 * Selected NIST recommended specific heat of pure silver (Smith & Fickett, J. Res. NIST 100,
 * 119–171, 1995, Table 8): all 1–10 K low-T points plus log-spaced points up to 300 K.
 */
export const SILVER_CP_DATA: readonly SilverCpPoint[] = [
  { t: 1.0, cpJKgK: 0.00758 },
  { t: 2.0, cpJKgK: 0.02457 },
  { t: 3.0, cpJKgK: 0.06026 },
  { t: 4.0, cpJKgK: 0.1242 },
  { t: 5.0, cpJKgK: 0.2253 },
  { t: 6.0, cpJKgK: 0.3736 },
  { t: 7.0, cpJKgK: 0.5803 },
  { t: 8.0, cpJKgK: 0.8594 },
  { t: 9.0, cpJKgK: 1.224 },
  { t: 10.0, cpJKgK: 1.696 },
  { t: 12.0, cpJKgK: 3.013 },
  { t: 15.0, cpJKgK: 6.211 },
  { t: 20.0, cpJKgK: 15.268 },
  { t: 30.0, cpJKgK: 44.257 },
  { t: 50.0, cpJKgK: 108.09 },
  { t: 75.0, cpJKgK: 158.89 },
  { t: 100.0, cpJKgK: 186.34 },
  { t: 150.0, cpJKgK: 212.29 },
  { t: 200.0, cpJKgK: 223.97 },
  { t: 250.0, cpJKgK: 230.65 },
  { t: 300.0, cpJKgK: 235.19 },
];

/** Reference metals table (Kittel 8th ed. p. 139, free-electron gamma from room-T density). */
export const METALS_GAMMA_TABLE = [
  { symbol: 'Ag', z: 1, measuredMJ: 0.646, densityKgM3: 10_490, molarMassKg: 0.1078682 },
  { symbol: 'Au', z: 1, measuredMJ: 0.729, densityKgM3: 19_300, molarMassKg: 0.19696657 },
  { symbol: 'Cu', z: 1, measuredMJ: 0.695, densityKgM3: 8_960, molarMassKg: 0.063546 },
  { symbol: 'Al', z: 3, measuredMJ: 1.35, densityKgM3: 2_700, molarMassKg: 0.026981538 },
] as const;

/** Keep logFactorial exported for explicit checks. */
export { logFactorial };
