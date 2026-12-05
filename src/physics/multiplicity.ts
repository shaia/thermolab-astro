/**
 * Multiplicity, Boltzmann entropy, Stirling's approximation, and the Ehrenfest two-box urn:
 * `thermolab.multiplicity`, ported so the live figures and worked examples run the exact model
 * described in lesson 8.1. Tests: tests/physics/multiplicity.test.ts.
 *
 * MODEL SPECIFICATION
 *   System:        N distinguishable objects, each in one of two states — particles in a left
 *                  or right half of a box, coins showing heads or tails, spins up or down, or
 *                  two isotopes on crystal lattice sites
 *   Dynamics:      for the sampled (Ehrenfest urn) version, one randomly chosen object switches
 *                  state per step
 *   Boundary:      closed; N is fixed throughout
 *   Ensemble:      microcanonical in the sense that every microstate is postulated equally
 *                  probable — the fundamental assumption whose consequences this module tests
 *   Ignored:       interactions between objects, energy differences between the two states, and
 *                  any dynamics that prefers one state over the other
 *   Valid when:    the two states are energetically equivalent and objects are independent
 *   Failure modes: interacting systems (an Ising magnet below T_c), or states with different
 *                  energies where the Boltzmann factor takes over
 */

import { K_B, uniform } from './kinetics';

export { K_B };

// Lanczos approximation for ln Γ(z), g = 7, n = 9 (Paul Godfrey's coefficients, ~15 digits).
const LANCZOS_G = 7;
const LANCZOS_C = [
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
const HALF_LN_2PI = 0.5 * Math.log(2 * Math.PI);

/** Natural logarithm of the Gamma function, ln Γ(z), for z > 0. Matches math.lgamma to ~1e-14. */
export function logGamma(z: number): number {
  if (!(z > 0) || !Number.isFinite(z)) {
    throw new RangeError('logGamma requires a finite positive argument');
  }
  if (z < 0.5) {
    return Math.log(Math.PI / Math.sin(Math.PI * z)) - logGamma(1 - z);
  }
  const x = z - 1;
  let a = LANCZOS_C[0];
  for (let i = 1; i < LANCZOS_C.length; i++) {
    a += LANCZOS_C[i] / (x + i);
  }
  const t = x + LANCZOS_G + 0.5;
  return HALF_LN_2PI + (x + 0.5) * Math.log(t) - t + Math.log(a);
}

function validateCounts(nObjects: number, nInFirst: number): void {
  if (!Number.isInteger(nObjects) || nObjects < 0) {
    throw new RangeError('nObjects must be a non-negative integer');
  }
  if (!Number.isInteger(nInFirst) || nInFirst < 0 || nInFirst > nObjects) {
    throw new RangeError('nInFirst must be an integer between 0 and nObjects');
  }
}

/** Exact ln Ω(N, n) = ln(N! / (n!(N-n)!)), evaluated via logGamma so it never overflows. */
export function logMultiplicity(nObjects: number, nInFirst: number): number {
  validateCounts(nObjects, nInFirst);
  if (nInFirst === 0 || nInFirst === nObjects) return 0;
  return logGamma(nObjects + 1) - logGamma(nInFirst + 1) - logGamma(nObjects - nInFirst + 1);
}

/** Multiplicity Ω(N, n) = C(N, n) as a floating-point number (overflows to Infinity for N > ~1029 near N/2). */
export function multiplicity(nObjects: number, nInFirst: number): number {
  return Math.exp(logMultiplicity(nObjects, nInFirst));
}

/** Vectorised ln Ω(N, k) over an array of non-negative counts k in [0, N]. */
export function logMultiplicityArray(nObjects: number, counts: ArrayLike<number>): Float64Array {
  if (!Number.isInteger(nObjects) || nObjects < 0) {
    throw new RangeError('nObjects must be a non-negative integer');
  }
  const lnN = logGamma(nObjects + 1);
  const out = new Float64Array(counts.length);
  for (let i = 0; i < counts.length; i++) {
    const k = counts[i];
    if (k < 0 || k > nObjects) {
      throw new RangeError('counts must lie between 0 and nObjects');
    }
    out[i] = k === 0 || k === nObjects ? 0 : lnN - logGamma(k + 1) - logGamma(nObjects - k + 1);
  }
  return out;
}

/** Boltzmann entropy S = k_B ln Ω(N, n) in J/K. */
export function entropy(nObjects: number, nInFirst: number): number {
  return K_B * logMultiplicity(nObjects, nInFirst);
}

/** Exact probability P(n) = Ω(N, n) / 2^N under the fundamental equal-probability assumption. */
export function probability(nObjects: number, nInFirst: number): number {
  const logP = logMultiplicity(nObjects, nInFirst) - nObjects * Math.LN2;
  return Math.exp(logP);
}

/**
 * Stirling's approximation to ln(n!):
 *   order 0: n ln n - n
 *   order 1: n ln n - n + (1/2) ln(2πn)
 *   order 2: n ln n - n + (1/2) ln(2πn) + 1/(12n)
 */
export function stirlingLogFactorial(n: number, order: 0 | 1 | 2 = 1): number {
  if (!(n >= 1) || !Number.isFinite(n)) {
    throw new RangeError('Stirling approximation requires n >= 1');
  }
  let v = n * Math.log(n) - n;
  if (order >= 1) v += 0.5 * Math.log(2 * Math.PI * n);
  if (order >= 2) v += 1 / (12 * n);
  return v;
}

/** Exact ln(n!) via logGamma(n + 1). */
export function exactLogFactorial(n: number): number {
  if (!Number.isInteger(n) || n < 0) {
    throw new RangeError('exactLogFactorial requires a non-negative integer');
  }
  return n <= 1 ? 0 : logGamma(n + 1);
}

/** Asymptotic peak ln Ω(N, N/2) ≈ N ln 2 - (1/2) ln(πN / 2). */
export function stirlingPeakLogMultiplicity(nObjects: number): number {
  if (!(nObjects >= 1)) throw new RangeError('nObjects must be positive');
  return nObjects * Math.LN2 - 0.5 * Math.log((Math.PI * nObjects) / 2);
}

/**
 * Gaussian approximation to Ω(N, n) / 2^N near the peak n = N/2, with σ = √N / 2.
 */
export function gaussianMultiplicityFraction(nObjects: number, counts: ArrayLike<number>): Float64Array {
  if (!(nObjects >= 1)) throw new RangeError('nObjects must be positive');
  const sigma = Math.sqrt(nObjects) / 2;
  const norm = sigma * Math.sqrt(2 * Math.PI);
  const half = nObjects / 2;
  const out = new Float64Array(counts.length);
  for (let i = 0; i < counts.length; i++) {
    const d = counts[i] - half;
    out[i] = Math.exp(-(d * d) / (2 * sigma * sigma)) / norm;
  }
  return out;
}

/** Relative width of the multiplicity peak: σ / (N/2) = 1 / √N. */
export function peakRelativeWidth(nObjects: number): number {
  if (!(nObjects >= 1)) throw new RangeError('nObjects must be positive');
  return 1 / Math.sqrt(nObjects);
}

/**
 * Natural log of the suppression ratio Ω(N, n) / Ω(N, floor(N/2)), negative away from the peak.
 * Safe at any N (even N = 10^6 where the linear ratio underflows double precision).
 */
export function logRelativeToPeak(nObjects: number, nInFirst: number): number {
  const peak = Math.floor(nObjects / 2);
  return logMultiplicity(nObjects, nInFirst) - logMultiplicity(nObjects, peak);
}

export interface ExtensivityCheck {
  nHalf: number;
  lnOmega2N: number;
  twoLnOmegaN: number;
  /** (S(2N, N) - 2 S(N, N/2)) / S(2N, N) — positive, shrinking as ln(πN/4) / (4 N ln 2). */
  relativeDiscrepancy: number;
  /** Exact difference in k_B units: ln Ω(2N, N) - 2 ln Ω(N, N/2). */
  deltaOverKb: number;
}

/**
 * Compare S(2N, N) against 2 S(N, N/2) for even N: measures how closely Boltzmann entropy
 * approaches extensivity at finite N.
 */
export function extensivityCheck(nHalf: number): ExtensivityCheck {
  if (!Number.isInteger(nHalf) || nHalf < 2 || nHalf % 2 !== 0) {
    throw new RangeError('nHalf must be an even integer >= 2');
  }
  const lnOmega2N = logMultiplicity(2 * nHalf, nHalf);
  const twoLnOmegaN = 2 * logMultiplicity(nHalf, nHalf / 2);
  const deltaOverKb = lnOmega2N - twoLnOmegaN;
  return {
    nHalf,
    lnOmega2N,
    twoLnOmegaN,
    deltaOverKb,
    relativeDiscrepancy: deltaOverKb / lnOmega2N,
  };
}

export interface TwoSubsystemChange {
  lnA0: number;
  lnA1: number;
  lnB0: number;
  lnB1: number;
  deltaSAOverKb: number;
  deltaSBOverKb: number;
  deltaSTotOverKb: number;
}

/**
 * Entropy changes (in units of k_B) for two independent two-state subsystems A and B moving
 * from (nA0, nB0) to (nA1, nB1). Demonstrates ΔS_A < 0 alongside ΔS_tot = ΔS_A + ΔS_B > 0.
 */
export function twoSubsystemChange(
  nA: number,
  nA0: number,
  nA1: number,
  nB: number,
  nB0: number,
  nB1: number,
): TwoSubsystemChange {
  const lnA0 = logMultiplicity(nA, nA0);
  const lnA1 = logMultiplicity(nA, nA1);
  const lnB0 = logMultiplicity(nB, nB0);
  const lnB1 = logMultiplicity(nB, nB1);
  const deltaSAOverKb = lnA1 - lnA0;
  const deltaSBOverKb = lnB1 - lnB0;
  return {
    lnA0,
    lnA1,
    lnB0,
    lnB1,
    deltaSAOverKb,
    deltaSBOverKb,
    deltaSTotOverKb: deltaSAOverKb + deltaSBOverKb,
  };
}

/**
 * Dimensionless entropy of mixing per object (in units of k_B) in the large-N limit:
 *   s_mix(alpha) = -alpha ln(alpha) - (1 - alpha) ln(1 - alpha)
 * Maximum is ln 2 at alpha = 1/2.
 */
export function mixingEntropyPerObject(alpha: number): number {
  if (!(alpha >= 0 && alpha <= 1)) {
    throw new RangeError('alpha must lie in [0, 1]');
  }
  if (alpha === 0 || alpha === 1) return 0;
  return -(alpha * Math.log(alpha) + (1 - alpha) * Math.log(1 - alpha));
}

/**
 * Simulate the Ehrenfest two-box urn: one randomly chosen object switches box per step.
 * Returns the occupancy of box 1 after each of the nSteps steps (length nSteps).
 */
export function sampleTwoBox(
  nObjects: number,
  nSteps: number,
  rand: () => number,
  nInFirst?: number,
): Int32Array {
  if (!Number.isInteger(nObjects) || nObjects < 1) {
    throw new RangeError('nObjects must be a positive integer');
  }
  if (!Number.isInteger(nSteps) || nSteps < 1) {
    throw new RangeError('nSteps must be a positive integer');
  }
  const start = nInFirst === undefined ? nObjects : nInFirst;
  validateCounts(nObjects, start);

  const inFirst = new Uint8Array(nObjects);
  for (let i = 0; i < start; i++) inFirst[i] = 1;

  const occupancy = new Int32Array(nSteps);
  let running = start;
  for (let step = 0; step < nSteps; step++) {
    const idx = Math.floor(rand() * nObjects);
    if (inFirst[idx]) {
      inFirst[idx] = 0;
      running -= 1;
    } else {
      inFirst[idx] = 1;
      running += 1;
    }
    occupancy[step] = running;
  }
  return occupancy;
}

export interface TwoBoxSummary {
  occupancy: Int32Array;
  lateMeanFrac: number;
  lateStdFrac: number;
  /** First step where |n/N - 0.5| <= 0.05 (or -1 if never reached). */
  firstHitStep: number;
}

/** Run the Ehrenfest urn with a deterministic seed and compute late-half statistics. */
export function runTwoBox(
  nObjects: number,
  nSteps: number,
  seed: number,
  nInFirst?: number,
): TwoBoxSummary {
  const occupancy = sampleTwoBox(nObjects, nSteps, uniform(seed), nInFirst);
  let firstHitStep = -1;
  for (let i = 0; i < nSteps; i++) {
    if (Math.abs(occupancy[i] / nObjects - 0.5) <= 0.05) {
      firstHitStep = i + 1;
      break;
    }
  }
  const halfStart = Math.floor(nSteps / 2);
  const count = nSteps - halfStart;
  let sum = 0;
  for (let i = halfStart; i < nSteps; i++) sum += occupancy[i] / nObjects;
  const lateMeanFrac = sum / count;
  let sq = 0;
  for (let i = halfStart; i < nSteps; i++) {
    const d = occupancy[i] / nObjects - lateMeanFrac;
    sq += d * d;
  }
  const lateStdFrac = Math.sqrt(sq / Math.max(1, count - 1));
  return { occupancy, lateMeanFrac, lateStdFrac, firstHitStep };
}
