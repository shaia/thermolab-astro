/**
 * Partition functions: everything a canonical system does, from one sum (lesson 12.1).
 * A standalone TypeScript port of `thermolab.partition`.
 *
 * MODEL SPECIFICATION
 *   System:        discrete-level canonical systems — two-level system (gap Delta),
 *                  ideal spin-1/2 paramagnet (N independent moments mu in field B, levels -/+ mu B),
 *                  quantum harmonic oscillator (E_n = hbar omega (n + 1/2)), plus semiclassical
 *                  monatomic ideal gas (z = V / lambda^3 with Gibbs 1/N!).
 *   Dynamics:      none — exact equilibrium canonical sums or closed forms; no random numbers.
 *   Boundary:      contact with an infinite heat bath at temperature T; fixed levels (no work).
 *   Ensemble:      canonical P_s = exp(-beta E_s) / Z, plus exact microcanonical counting for the
 *                  isolated paramagnet S(U) dome and isolated spin-solid contact.
 *   Ignored:       inter-subsystem interactions (module 15), quantum exchange degeneracy (module 17),
 *                  and level shifts beyond linear Zeeman splitting.
 *
 * Units: SI throughout (J, K, T, m, kg). All partition functions are returned as ln Z to avoid
 * floating-point overflow for macroscopic N.
 */

import { K_B } from './kinetics';

export { K_B };

/** Exact SI 2019 Planck constant [J s]. */
export const PLANCK_H = 6.62607015e-34;

/** Reduced Planck constant h / (2 pi) [J s]. */
export const H_BAR = PLANCK_H / (2 * Math.PI);

/** Bohr magneton [J/T] (CODATA 2018/2022). */
export const MU_B = 9.2740100783e-24;

/** Reference level spacing used across the module's numerical verifications: 1e-21 J (72.43 K). */
export const EPSILON_REF = 1e-21;

/** Atomic mass unit [kg]. */
export const AMU = 1.66053906660e-27;

/** Argon atomic mass [kg] (39.948 u). */
export const ARGON_MASS = 39.948 * AMU;

/** Float64 machine epsilon. */
export const EPS = Number.EPSILON;

/** Roundoff-optimal relative steps in beta for central first and second differences. */
export const FIRST_DERIVATIVE_REL_STEP = Math.cbrt(EPS);
export const SECOND_DERIVATIVE_REL_STEP = Math.pow(EPS, 0.25);

// ---------------------------------------------------------------------------
// Numerically safe helpers
// ---------------------------------------------------------------------------

/** Lanczos approximation to ln Gamma(z) for z > 0 (accurate to ~15 digits). */
export function logGamma(z: number): number {
  if (!(z > 0)) throw new RangeError('logGamma requires z > 0');
  const g = 7;
  const c = [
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
  const zm1 = z - 1;
  let x = c[0];
  for (let i = 1; i < g + 2; i++) x += c[i] / (zm1 + i);
  const t = zm1 + g + 0.5;
  return 0.5 * Math.log(2 * Math.PI) + (zm1 + 0.5) * Math.log(t) - t + Math.log(x);
}

/** Exact ln C(n, k) = ln(n! / (k! (n-k)!)). */
export function logBinomial(n: number, k: number): number {
  if (k < 0 || k > n) return -Infinity;
  if (k === 0 || k === n) return 0;
  return logGamma(n + 1) - logGamma(k + 1) - logGamma(n - k + 1);
}

/** Exact ln Omega(nOsc, q) = ln C(q + nOsc - 1, q) for an Einstein solid. */
export function einsteinLogMultiplicity(q: number, nOsc: number): number {
  if (!Number.isInteger(nOsc) || nOsc < 1) throw new RangeError('nOsc must be a positive integer');
  if (!Number.isInteger(q) || q < 0) return -Infinity;
  if (q === 0 || nOsc === 1) return 0;
  return logBinomial(q + nOsc - 1, q);
}

/** Numerically stable ln(e^a + e^b). */
export function logAddExp(a: number, b: number): number {
  if (a === -Infinity) return b;
  if (b === -Infinity) return a;
  const m = Math.max(a, b);
  return m + Math.log1p(Math.exp(-Math.abs(a - b)));
}

/** ln(1 - e^-x) for x > 0, accurate at both small and large x. */
export function logOneMinusExp(x: number): number {
  if (!(x > 0)) throw new RangeError('x must be positive');
  return Math.log(-Math.expm1(-x));
}

/** ln(2 cosh x) without overflow: |x| + ln(1 + e^(-2|x|)). */
export function logTwoCosh(x: number): number {
  const a = Math.abs(x);
  return a + Math.log1p(Math.exp(-2 * a));
}

function checkTemp(t: number): number {
  if (!(t > 0)) throw new RangeError('temperature must be positive');
  return 1 / (K_B * t);
}

// ---------------------------------------------------------------------------
// Two-level system (energies 0 and gap)
// ---------------------------------------------------------------------------

/** ln z = ln(1 + exp(-Delta / (k_B T))), ground state at 0. Dimensionless. */
export function logZTwoLevel(gap: number, temperature: number): number {
  if (!(gap > 0)) throw new RangeError('gap must be positive');
  return logAddExp(0, -gap * checkTemp(temperature));
}

/** U = Delta / (exp(Delta / (k_B T)) + 1) [J]. */
export function twoLevelEnergy(gap: number, temperature: number): number {
  if (!(gap > 0)) throw new RangeError('gap must be positive');
  const x = gap * checkTemp(temperature);
  return gap * Math.exp(-logAddExp(0, x));
}

/** C = k_B (x / (2 cosh(x/2)))^2 [J/K] — the Schottky peak. */
export function twoLevelHeatCapacity(gap: number, temperature: number): number {
  if (!(gap > 0)) throw new RangeError('gap must be positive');
  const x = gap * checkTemp(temperature);
  if (x > 700) return 0;
  const ratio = x / (2 * Math.cosh(0.5 * x));
  return K_B * ratio * ratio;
}

/** S = k_B [ln(1 + e^-x) + x / (e^x + 1)] [J/K]. */
export function twoLevelEntropy(gap: number, temperature: number): number {
  if (!(gap > 0)) throw new RangeError('gap must be positive');
  const x = gap * checkTemp(temperature);
  return K_B * (logAddExp(0, -x) + x * Math.exp(-logAddExp(0, x)));
}

// ---------------------------------------------------------------------------
// Ideal spin-1/2 paramagnet: N independent moments mu in field B
// ---------------------------------------------------------------------------

function paramagnetX(moment: number, field: number, temperature: number): number {
  if (!(moment > 0)) throw new RangeError('moment must be positive');
  if (!(field >= 0)) throw new RangeError('field must be non-negative');
  return moment * field * checkTemp(temperature);
}

/** ln Z_N = N ln(2 cosh(mu B / (k_B T))). Dimensionless. */
export function logZParamagnet(nSpins: number, moment: number, field: number, temperature: number): number {
  if (nSpins < 1) throw new RangeError('nSpins must be at least 1');
  return nSpins * logTwoCosh(paramagnetX(moment, field, temperature));
}

/** U = -N mu B tanh(mu B / (k_B T)) = -M B [J]. */
export function paramagnetEnergy(nSpins: number, moment: number, field: number, temperature: number): number {
  if (nSpins < 1) throw new RangeError('nSpins must be at least 1');
  const x = paramagnetX(moment, field, temperature);
  return -nSpins * moment * field * Math.tanh(x);
}

/** M = N mu tanh(mu B / (k_B T)) [J/T]. */
export function paramagnetMagnetization(nSpins: number, moment: number, field: number, temperature: number): number {
  if (nSpins < 1) throw new RangeError('nSpins must be at least 1');
  return nSpins * moment * Math.tanh(paramagnetX(moment, field, temperature));
}

/** Curie law M = N mu^2 B / (k_B T) [J/T]; valid for mu B << k_B T. */
export function curieMagnetization(nSpins: number, moment: number, field: number, temperature: number): number {
  if (nSpins < 1) throw new RangeError('nSpins must be at least 1');
  return nSpins * moment * paramagnetX(moment, field, temperature);
}

/** C_B = N k_B x^2 / cosh^2(x) [J/K]. */
export function paramagnetHeatCapacity(nSpins: number, moment: number, field: number, temperature: number): number {
  if (nSpins < 1) throw new RangeError('nSpins must be at least 1');
  const x = paramagnetX(moment, field, temperature);
  if (Math.abs(x) > 350) return 0;
  const r = x / Math.cosh(x);
  return nSpins * K_B * r * r;
}

/** S = N k_B [ln(2 cosh x) - x tanh x] [J/K]. */
export function paramagnetEntropy(nSpins: number, moment: number, field: number, temperature: number): number {
  if (nSpins < 1) throw new RangeError('nSpins must be at least 1');
  const x = paramagnetX(moment, field, temperature);
  return nSpins * K_B * (logTwoCosh(x) - x * Math.tanh(x));
}

// ---------------------------------------------------------------------------
// Quantum harmonic oscillator: E_n = hbar omega (n + 1/2)
// ---------------------------------------------------------------------------

/** Safe truncation level n_max = min(10000, ceil(30 k_B T / (hbar omega))). */
export function harmonicCutoff(hbarOmega: number, temperature: number): number {
  if (!(hbarOmega > 0)) throw new RangeError('hbarOmega must be positive');
  if (!(temperature > 0)) throw new RangeError('temperature must be positive');
  return Math.min(10_000, Math.ceil((30 * K_B * temperature) / hbarOmega));
}

/**
 * ln z of one harmonic oscillator with levels hbarOmega * (n + 1/2).
 * Pass `nMax` for an explicit truncated sum over n = 0..nMax; omit for the exact geometric series.
 */
export function logZHarmonic(
  hbarOmega: number,
  temperature: number,
  nMax?: number,
  zeroPoint = true,
): number {
  if (!(hbarOmega > 0)) throw new RangeError('hbarOmega must be positive');
  const x = hbarOmega * checkTemp(temperature);
  const offset = zeroPoint ? -0.5 * x : 0;
  if (nMax === undefined) {
    return offset - logOneMinusExp(x);
  }
  if (!Number.isInteger(nMax) || nMax < 0) throw new RangeError('nMax must be a non-negative integer');
  // Since x > 0, largest exponent is 0 at n = 0.
  let sum = 0;
  for (let n = 0; n <= nMax; n++) sum += Math.exp(-x * n);
  return offset + Math.log(sum);
}

/** U = hbarOmega * (1/2 + 1 / (e^x - 1)) [J] (or without 1/2 when zeroPoint = false). */
export function harmonicEnergy(hbarOmega: number, temperature: number, zeroPoint = true): number {
  if (!(hbarOmega > 0)) throw new RangeError('hbarOmega must be positive');
  const x = hbarOmega * checkTemp(temperature);
  const planck = x > 700 ? 0 : hbarOmega / Math.expm1(x);
  return planck + (zeroPoint ? 0.5 * hbarOmega : 0);
}

/** C = k_B (x / (2 sinh(x/2)))^2 [J/K] — the Einstein function. */
export function harmonicHeatCapacity(hbarOmega: number, temperature: number): number {
  if (!(hbarOmega > 0)) throw new RangeError('hbarOmega must be positive');
  const x = hbarOmega * checkTemp(temperature);
  if (x > 700) return 0;
  const r = x / (2 * Math.sinh(0.5 * x));
  return K_B * r * r;
}

/** S = k_B [x / (e^x - 1) - ln(1 - e^-x)] [J/K]; independent of zero-point energy. */
export function harmonicEntropy(hbarOmega: number, temperature: number): number {
  if (!(hbarOmega > 0)) throw new RangeError('hbarOmega must be positive');
  const x = hbarOmega * checkTemp(temperature);
  const term = x > 700 ? 0 : x / Math.expm1(x);
  return K_B * (term - logOneMinusExp(x));
}

/**
 * Invert U(T) above the ground state: T = hbarOmega / (k_B ln(1 + hbarOmega / u)) [K].
 * Matches both the oscillator partition function and the Einstein-solid microcanonical S(U) slope.
 */
export function harmonicTemperature(energyPerOscillator: number, hbarOmega: number): number {
  if (!(energyPerOscillator > 0)) throw new RangeError('energyPerOscillator must be positive');
  if (!(hbarOmega > 0)) throw new RangeError('hbarOmega must be positive');
  return hbarOmega / (K_B * Math.log1p(hbarOmega / energyPerOscillator));
}

/** Level occupation probability P_n = (1 - e^-x) e^(-n x) for a harmonic oscillator. */
export function harmonicLevelProbs(hbarOmega: number, temperature: number, nLevels: number): number[] {
  if (!(hbarOmega > 0)) throw new RangeError('hbarOmega must be positive');
  if (!Number.isInteger(nLevels) || nLevels < 1) throw new RangeError('nLevels must be a positive integer');
  const x = hbarOmega * checkTemp(temperature);
  const norm = -Math.expm1(-x);
  const out: number[] = [];
  for (let n = 0; n < nLevels; n++) out.push(norm * Math.exp(-n * x));
  return out;
}

// ---------------------------------------------------------------------------
// Advanced: semiclassical monatomic ideal gas & Sackur-Tetrode
// ---------------------------------------------------------------------------

/** Thermal de Broglie wavelength lambda = h / sqrt(2 pi m k_B T) [m]. */
export function thermalWavelength(temperature: number, mass: number): number {
  if (!(mass > 0)) throw new RangeError('mass must be positive');
  if (!(temperature > 0)) throw new RangeError('temperature must be positive');
  return PLANCK_H / Math.sqrt(2 * Math.PI * mass * K_B * temperature);
}

/** ln Z_N = N ln(V / lambda^3) - ln N! (with gibbsCorrection = true). */
export function logZIdealGas(
  nParticles: number,
  volume: number,
  temperature: number,
  mass: number,
  gibbsCorrection = true,
): number {
  if (nParticles < 1) throw new RangeError('nParticles must be at least 1');
  if (!(volume > 0)) throw new RangeError('volume must be positive');
  const lam = thermalWavelength(temperature, mass);
  let val = nParticles * Math.log(volume / (lam * lam * lam));
  if (gibbsCorrection) val -= logGamma(nParticles + 1);
  return val;
}

/** Sackur-Tetrode entropy S = N k_B [ln(V / (N lambda^3)) + 5/2] [J/K]. */
export function sackurTetrodeEntropy(
  nParticles: number,
  volume: number,
  temperature: number,
  mass: number,
): number {
  if (nParticles < 1) throw new RangeError('nParticles must be at least 1');
  if (!(volume > 0)) throw new RangeError('volume must be positive');
  const lam = thermalWavelength(temperature, mass);
  return nParticles * K_B * (Math.log(volume / (nParticles * lam * lam * lam)) + 2.5);
}

// ---------------------------------------------------------------------------
// Reconstruction from ln Z alone
// ---------------------------------------------------------------------------

export interface ThermoPoint {
  temperature: number;
  logZ: number;
  energy: number;
  energyVariance: number;
  heatCapacity: number;
  freeEnergy: number;
  entropy: number;
  ts: number;
}

/**
 * Reconstruct U, Var(E), C, F, and S at a single temperature from a callback returning ln Z(T).
 * Uses central differences in beta with roundoff-optimal default steps (eps^(1/3) and eps^(1/4)),
 * or a forced `relStep` on both to measure the stencil's O(h^2) convergence and roundoff wall.
 */
export function thermoFromZPoint(
  logZ: (temperature: number) => number,
  temperature: number,
  relStep?: number,
): ThermoPoint {
  const beta = checkTemp(temperature);
  const r1 = relStep ?? FIRST_DERIVATIVE_REL_STEP;
  const r2 = relStep ?? SECOND_DERIVATIVE_REL_STEP;
  if (!(r1 > 0 && r1 < 1) || !(r2 > 0 && r2 < 1)) {
    throw new RangeError('relStep must lie strictly between 0 and 1');
  }
  const h1 = beta * r1;
  const h2 = beta * r2;
  const at = (b: number) => logZ(1 / (K_B * b));

  const centre = at(beta);
  const energy = -(at(beta + h1) - at(beta - h1)) / (2 * h1);
  const energyVariance = (at(beta + h2) - 2 * centre + at(beta - h2)) / (h2 * h2);
  const heatCapacity = energyVariance / (K_B * temperature * temperature);
  const freeEnergy = -K_B * temperature * centre;
  const entropy = K_B * (centre + beta * energy);
  return {
    temperature,
    logZ: centre,
    energy,
    energyVariance,
    heatCapacity,
    freeEnergy,
    entropy,
    ts: temperature * entropy,
  };
}

/** Vectorized version of thermoFromZPoint over an array of temperatures. */
export function thermoFromZ(
  logZ: (temperature: number) => number,
  temperatures: readonly number[],
  relStep?: number,
): ThermoPoint[] {
  return temperatures.map((t) => thermoFromZPoint(logZ, t, relStep));
}

export interface LevelSums {
  temperature: number;
  probabilities: number[];
  logZ: number;
  energy: number;
  energyVariance: number;
  entropy: number;
  freeEnergyDirect: number;
  freeEnergyFromZ: number;
}

/**
 * Compute Z, U, Var(E), Gibbs entropy S = -k_B sum P_s ln P_s, and both F = U - T S and
 * F_Z = -k_B T ln Z from an explicit list of level energies (and optional degeneracies).
 */
export function levelSums(
  energies: readonly number[],
  temperature: number,
  degeneracy?: readonly number[],
): LevelSums {
  const beta = checkTemp(temperature);
  const n = energies.length;
  if (n === 0) throw new RangeError('energies must be non-empty');
  const g = degeneracy ?? energies.map(() => 1);
  if (g.length !== n) throw new RangeError('degeneracy length must match energies');
  const logW = new Array<number>(n);
  let shift = -Infinity;
  for (let i = 0; i < n; i++) {
    if (!(g[i] > 0)) throw new RangeError('degeneracies must be positive');
    const lw = Math.log(g[i]) - beta * energies[i];
    logW[i] = lw;
    if (lw > shift) shift = lw;
  }
  let sumExp = 0;
  for (let i = 0; i < n; i++) sumExp += Math.exp(logW[i] - shift);
  const logZ = shift + Math.log(sumExp);
  const probabilities = new Array<number>(n);
  let energy = 0;
  for (let i = 0; i < n; i++) {
    const p = Math.exp(logW[i] - logZ);
    probabilities[i] = p;
    energy += p * energies[i];
  }
  let energyVariance = 0;
  let entropy = 0;
  for (let i = 0; i < n; i++) {
    const p = probabilities[i];
    const d = energies[i] - energy;
    energyVariance += p * d * d;
    if (p > 0) entropy -= K_B * p * Math.log(p / g[i]);
  }
  return {
    temperature,
    probabilities,
    logZ,
    energy,
    energyVariance,
    entropy,
    freeEnergyDirect: energy - temperature * entropy,
    freeEnergyFromZ: -K_B * temperature * logZ,
  };
}

// ---------------------------------------------------------------------------
// Microcanonical paramagnet: S(U) dome and negative temperatures
// ---------------------------------------------------------------------------

export interface SpinEntropy {
  nSpins: number;
  moment: number;
  field: number;
  /** Energy cost of flipping one spin: 2 mu B [J]. */
  step: number;
  nFlipped: number[];
  energy: number[];
  entropy: number[];
  /** Central-difference beta = (1/k_B) dS/dU [1/J]; NaN at endpoints 0 and N. */
  beta: number[];
  /** Stirling beta = ln((N - n)/n) / (2 mu B) [1/J]; +/-Infinity at endpoints. */
  betaStirling: number[];
}

/** Exact microcanonical S(U) across the whole spin-1/2 energy band [-N mu B, +N mu B]. */
export function spinEntropyOfEnergy(nSpins: number, moment: number, field: number): SpinEntropy {
  if (!Number.isInteger(nSpins) || nSpins < 1) throw new RangeError('nSpins must be a positive integer');
  if (!(moment > 0) || !(field > 0)) throw new RangeError('moment and field must be positive');
  const step = 2 * moment * field;
  const nFlipped: number[] = [];
  const energy: number[] = [];
  const entropy: number[] = [];
  const lnOmega: number[] = [];
  const betaStirling: number[] = [];
  for (let n = 0; n <= nSpins; n++) {
    nFlipped.push(n);
    energy.push(moment * field * (2 * n - nSpins));
    const lw = logBinomial(nSpins, n);
    lnOmega.push(lw);
    entropy.push(K_B * lw);
    if (n === 0) betaStirling.push(Infinity);
    else if (n === nSpins) betaStirling.push(-Infinity);
    else betaStirling.push(Math.log((nSpins - n) / n) / step);
  }
  const beta = new Array<number>(nSpins + 1).fill(NaN);
  for (let n = 1; n < nSpins; n++) {
    beta[n] = (lnOmega[n + 1] - lnOmega[n - 1]) / (2 * step);
  }
  return { nSpins, moment, field, step, nFlipped, energy, entropy, beta, betaStirling };
}

// ---------------------------------------------------------------------------
// Isolated spin-solid contact: negative T heats every positive-T body
// ---------------------------------------------------------------------------

export interface SpinSolidContact {
  nSpins: number;
  nOscillators: number;
  initialFlipped: number;
  solidQuanta: number;
  totalQuanta: number;
  nFlipped: number[];
  logOmegaTotal: number[];
  mostProbableFlipped: number;
  /** Positive means quanta left the spins and entered the solid. */
  energyToSolid: number;
  /** Change in ln Omega_total if one flip is undone (1 quantum from spins to solid). */
  logOmegaStepOut: number;
  /** Change in ln Omega_total if one extra spin flips (1 quantum from solid to spins). */
  logOmegaStepIn: number;
}

/**
 * Enumerate every energy split between N spins (starting with `nFlipped` reversed) and an
 * Einstein solid of `nOscillators` oscillators (starting with `solidQuanta` quanta of size 2 mu B).
 */
export function spinSolidContact(
  nSpins: number,
  nFlipped: number,
  nOscillators: number,
  solidQuanta: number,
): SpinSolidContact {
  if (!Number.isInteger(nSpins) || nSpins < 1 || !Number.isInteger(nOscillators) || nOscillators < 1) {
    throw new RangeError('nSpins and nOscillators must be positive integers');
  }
  if (!Number.isInteger(nFlipped) || nFlipped < 0 || nFlipped > nSpins) {
    throw new RangeError('nFlipped must lie between 0 and nSpins');
  }
  if (!Number.isInteger(solidQuanta) || solidQuanta < 0) {
    throw new RangeError('solidQuanta must be a non-negative integer');
  }
  const totalQuanta = nFlipped + solidQuanta;
  const maxK = Math.min(nSpins, totalQuanta);
  const ks: number[] = [];
  const logOmegaTotal: number[] = [];
  let bestK = 0;
  let bestLog = -Infinity;
  for (let k = 0; k <= maxK; k++) {
    ks.push(k);
    const lw = logBinomial(nSpins, k) + einsteinLogMultiplicity(totalQuanta - k, nOscillators);
    logOmegaTotal.push(lw);
    if (lw > bestLog) {
      bestLog = lw;
      bestK = k;
    }
  }
  const logOmegaStepOut = nFlipped > 0 ? logOmegaTotal[nFlipped - 1] - logOmegaTotal[nFlipped] : NaN;
  const logOmegaStepIn = nFlipped < maxK ? logOmegaTotal[nFlipped + 1] - logOmegaTotal[nFlipped] : NaN;
  return {
    nSpins,
    nOscillators,
    initialFlipped: nFlipped,
    solidQuanta,
    totalQuanta,
    nFlipped: ks,
    logOmegaTotal,
    mostProbableFlipped: bestK,
    energyToSolid: nFlipped - bestK,
    logOmegaStepOut,
    logOmegaStepIn,
  };
}

/** Fit power-law slope d(ln y)/d(ln x) by ordinary least squares. */
export function logLogSlope(xs: readonly number[], ys: readonly number[]): number {
  const n = xs.length;
  let sx = 0;
  let sy = 0;
  let sxx = 0;
  let sxy = 0;
  for (let i = 0; i < n; i++) {
    const lx = Math.log(xs[i]);
    const ly = Math.log(ys[i]);
    sx += lx;
    sy += ly;
    sxx += lx * lx;
    sxy += lx * ly;
  }
  return (n * sxy - sx * sy) / (n * sxx - sx * sx);
}
