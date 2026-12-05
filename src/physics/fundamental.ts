/**
 * The fundamental relation S(U, V, N): `thermolab.fundamental`, ported so the live figures and
 * worked examples run the exact relations, numerical slopes, curvatures, Euler/Gibbs-Duhem
 * checks, constrained entropy maximiser, and exact Einstein entropy ledger described in lesson 9.1.
 * Tests: tests/physics/fundamental.test.ts.
 *
 * MODEL SPECIFICATION
 *   System:        a fundamental relation S(U, V, N) taken as the complete thermodynamic
 *                  description of a system — concretely the Einstein solid S(U, n) and the
 *                  monatomic ideal gas Sackur-Tetrode S(U, V, N), alone or as the two halves of
 *                  an isolated composite separated by an internal wall
 *   Dynamics:      none on the static surface; releasing an internal wall constraint maximises
 *                  S_A + S_B over permitted partitions. Module 01's quantum-exchange simulation
 *                  supplies one microscopic dynamics whose exact unlabelled Einstein entropy ledger
 *                  is tracked here (note: its hop rule treats quanta as labelled, so its equilibrium
 *                  distribution is binomial — same mean partition, narrower jitter than an unlabelled
 *                  Einstein microcanonical ensemble)
 *   Boundary:      composite isolated; internal wall controls energy, volume, and particle channels
 *   Ensemble:      equilibrium thermodynamics — every point on S(U, V, N) is an equilibrium state
 *   Ignored:       fluctuations about the maximum (relative size N^(-1/2)), surface/interface
 *                  terms, and long-range forces (except the explicit self-gravitating counterexample)
 *   Valid when:    each subsystem is macroscopic enough that S is smooth and extensive; Einstein
 *                  solid where Stirling holds; Sackur-Tetrode in the dilute classical regime
 *   Failure modes: small N (ln N extensivity corrections), low T where Sackur-Tetrode S -> -inf,
 *                  and convex patches marking phase coexistence or long-range gravity
 */

import { K_B, uniform } from './kinetics';
import {
  fromTemperatures,
  simulateEnergyExchange,
  temperatureSeries,
  totalQuanta,
  type TwoBodyState,
} from './equilibrium';

export { K_B };

/** Exact SI 2019 Planck constant [J s]. */
export const PLANCK_H = 6.62607015e-34;
/** Exact SI 2019 Avogadro constant [mol^-1]. */
export const N_A = 6.02214076e23;
/** Exact SI 2019 molar gas constant R = N_A * k_B [J/(mol K)]. */
export const R_GAS = K_B * N_A;
/** Atomic mass of argon [kg] (39.948 g/mol). */
export const M_ARGON = 39.948e-3 / N_A;
/** Atomic mass of helium [kg] (4.002602 g/mol). */
export const M_HELIUM = 4.002602e-3 / N_A;

export type Relation = (u: number, v: number, n: number) => number;
export type Channel = 'energy' | 'volume' | 'particles';

export const DEFAULT_REL_STEP = 1e-4;
export const CURVATURE_REL_STEP = 1e-3;

const CHANNELS: readonly Channel[] = ['energy', 'volume', 'particles'];

// Lanczos approximation for ln Γ(z), g = 7, n = 9 (~15 digits).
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

export function logGamma(z: number): number {
  if (!(z > 0) || !Number.isFinite(z)) {
    throw new RangeError('logGamma requires a finite positive argument');
  }
  if (z < 0.5) {
    return Math.log(Math.PI / Math.sin(Math.PI * z)) - logGamma(1 - z);
  }
  const x = z - 1;
  let a = LANCZOS_C[0];
  for (let i = 1; i < LANCZOS_C.length; i++) a += LANCZOS_C[i] / (x + i);
  const t = x + LANCZOS_G + 0.5;
  return HALF_LN_2PI + (x + 0.5) * Math.log(t) - t + Math.log(a);
}

function xLogX(x: number): number {
  return x > 0 ? x * Math.log(x) : 0;
}

// ---------------------------------------------------------------------------
// Fundamental relations
// ---------------------------------------------------------------------------

/** Stirling-form entropy S(U, n) of an Einstein solid [J/K], exactly extensive in (U, n). */
export function einsteinSolidEntropy(u: number, n: number, quantum: number): number {
  if (!(quantum > 0)) throw new RangeError('quantum must be positive');
  if (u < 0 || n < 0) throw new RangeError('u and n must be non-negative');
  const q = u / quantum;
  return K_B * (xLogX(q + n) - xLogX(q) - xLogX(n));
}

/** Closed-form T(U, n) = quantum / (k_B ln(1 + n*quantum / U)) of the Einstein solid [K]. */
export function einsteinSolidTemperature(u: number, n: number, quantum: number): number {
  if (!(quantum > 0)) throw new RangeError('quantum must be positive');
  if (!(u > 0) || !(n > 0)) throw new RangeError('u and n must be positive');
  return quantum / (K_B * Math.log1p((n * quantum) / u));
}

/** Exact combinatorial ln Ω(q, n) = ln C(q + n - 1, q) for an Einstein solid (dimensionless, S/k_B). */
export function exactEinsteinLogMultiplicity(q: number, n: number): number {
  if (q < 0 || n < 1) throw new RangeError('q must be >= 0 and n >= 1');
  if (q === 0) return 0;
  return logGamma(q + n) - logGamma(q + 1) - logGamma(n);
}

/** Sackur-Tetrode entropy S(U, V, N) of a monatomic classical ideal gas [J/K]. */
export function sackurTetrodeEntropy(u: number, v: number, n: number, mass: number): number {
  if (!(mass > 0)) throw new RangeError('mass must be positive');
  if (!(u > 0) || !(v > 0) || !(n > 0)) throw new RangeError('u, v, n must be positive');
  const perParticleV = v / n;
  const thermal = (4 * Math.PI * mass * u) / (3 * n * PLANCK_H * PLANCK_H);
  return n * K_B * (Math.log(perParticleV) + 1.5 * Math.log(thermal) + 2.5);
}

/** Thermal de Broglie wavelength λ = h / sqrt(2π m k_B T) [m]. */
export function thermalWavelength(mass: number, temperature: number): number {
  if (!(mass > 0) || !(temperature > 0)) throw new RangeError('mass and temperature must be positive');
  return PLANCK_H / Math.sqrt(2 * Math.PI * mass * K_B * temperature);
}

/** Self-gravitating ideal gas entropy S(U, N) = -(3/2) N k_B ln(-U / (N^3 E_0)) [J/K], convex (C < 0). */
export function selfGravitatingEntropy(u: number, n: number, energyScale: number): number {
  if (!(energyScale > 0)) throw new RangeError('energyScale must be positive');
  if (!(u < 0)) throw new RangeError('a bound self-gravitating gas has negative total energy');
  if (!(n > 0)) throw new RangeError('n must be positive');
  return -1.5 * n * K_B * Math.log(-u / (n * n * n * energyScale));
}

export function einsteinSolid(quantum: number): Relation {
  if (!(quantum > 0)) throw new RangeError('quantum must be positive');
  return (u, _v, n) => einsteinSolidEntropy(u, n, quantum);
}

export function monatomicIdealGas(mass: number): Relation {
  if (!(mass > 0)) throw new RangeError('mass must be positive');
  return (u, v, n) => sackurTetrodeEntropy(u, v, n, mass);
}

export function selfGravitatingGas(energyScale: number): Relation {
  if (!(energyScale > 0)) throw new RangeError('energyScale must be positive');
  return (u, _v, n) => selfGravitatingEntropy(u, n, energyScale);
}

// ---------------------------------------------------------------------------
// Slopes: intensive variables read off S(U, V, N) by central differences
// ---------------------------------------------------------------------------

export interface Slopes {
  dsDu: number;
  dsDv: number;
  dsDn: number;
  temperature: number;
  pressure: number;
  chemicalPotential: number;
}

function central(relation: Relation, p: [number, number, number], axis: 0 | 1 | 2, relStep: number): number {
  const step = relStep * Math.abs(p[axis]);
  if (step === 0) throw new RangeError('cannot take a fractional step from zero');
  const up: [number, number, number] = [p[0], p[1], p[2]];
  const dn: [number, number, number] = [p[0], p[1], p[2]];
  up[axis] += step;
  dn[axis] -= step;
  return (relation(up[0], up[1], up[2]) - relation(dn[0], dn[1], dn[2])) / (2 * step);
}

export function entropySlopes(
  relation: Relation,
  u: number,
  v: number,
  n: number,
  relStep = DEFAULT_REL_STEP,
): Slopes {
  const pt: [number, number, number] = [u, v, n];
  const dsDu = central(relation, pt, 0, relStep);
  const dsDv = central(relation, pt, 1, relStep);
  const dsDn = central(relation, pt, 2, relStep);
  return {
    dsDu,
    dsDv,
    dsDn,
    temperature: 1 / dsDu,
    pressure: dsDv / dsDu,
    chemicalPotential: -dsDn / dsDu,
  };
}

export function temperatureOf(
  relation: Relation,
  u: number,
  v: number,
  n: number,
  relStep = DEFAULT_REL_STEP,
): number {
  return 1 / central(relation, [u, v, n], 0, relStep);
}

export function pressureOf(
  relation: Relation,
  u: number,
  v: number,
  n: number,
  relStep = DEFAULT_REL_STEP,
): number {
  return entropySlopes(relation, u, v, n, relStep).pressure;
}

export function chemicalPotentialOf(
  relation: Relation,
  u: number,
  v: number,
  n: number,
  relStep = DEFAULT_REL_STEP,
): number {
  return entropySlopes(relation, u, v, n, relStep).chemicalPotential;
}

// ---------------------------------------------------------------------------
// Curvature and stability
// ---------------------------------------------------------------------------

function secondDeriv(
  relation: Relation,
  p: [number, number, number],
  i: 0 | 1 | 2,
  j: 0 | 1 | 2,
  relStep: number,
): number {
  const hi = relStep * Math.abs(p[i]);
  const hj = relStep * Math.abs(p[j]);
  const at = (di: number, dj: number): number => {
    const q: [number, number, number] = [p[0], p[1], p[2]];
    q[i] += di;
    q[j] += dj;
    return relation(q[0], q[1], q[2]);
  };
  if (i === j) {
    return (at(hi, 0) - 2 * at(0, 0) + at(-hi, 0)) / (hi * hi);
  }
  return (at(hi, hj) - at(hi, -hj) - at(-hi, hj) + at(-hi, -hj)) / (4 * hi * hj);
}

export function entropyCurvature(
  relation: Relation,
  u: number,
  v: number,
  n: number,
  relStep = CURVATURE_REL_STEP,
): number {
  return secondDeriv(relation, [u, v, n], 0, 0, relStep);
}

/** C_V = -1 / (T^2 d^2S/dU^2) [J/K]. */
export function heatCapacityOf(
  relation: Relation,
  u: number,
  v: number,
  n: number,
  relStep = CURVATURE_REL_STEP,
): number {
  const t = temperatureOf(relation, u, v, n);
  return -1 / (t * t * entropyCurvature(relation, u, v, n, relStep));
}

/** κ_T = -(1/V)(∂V/∂P)_T [1/Pa], computed from the Hessian of S in (U, V). */
export function isothermalCompressibilityOf(
  relation: Relation,
  u: number,
  v: number,
  n: number,
  relStep = CURVATURE_REL_STEP,
): number {
  const pt: [number, number, number] = [u, v, n];
  const sUU = secondDeriv(relation, pt, 0, 0, relStep);
  const sVV = secondDeriv(relation, pt, 1, 1, relStep);
  const sUV = secondDeriv(relation, pt, 0, 1, relStep);
  const t = temperatureOf(relation, u, v, n);
  const dpDv = (t * (sUU * sVV - sUV * sUV)) / sUU;
  return -1 / (v * dpDv);
}

export function isStable(
  relation: Relation,
  u: number,
  v: number,
  n: number,
  relStep = CURVATURE_REL_STEP,
): boolean {
  const pt: [number, number, number] = [u, v, n];
  const sUU = secondDeriv(relation, pt, 0, 0, relStep);
  const sVV = secondDeriv(relation, pt, 1, 1, relStep);
  const sUV = secondDeriv(relation, pt, 0, 1, relStep);
  const scale = Math.abs(sUU * sVV) + sUV * sUV;
  const detOk = sUU * sVV - sUV * sUV >= -1e-6 * scale;
  return sUU < 0 && sVV <= 1e-6 * Math.abs(sUU) && detOk;
}

// ---------------------------------------------------------------------------
// Extensivity checks: Euler and Gibbs-Duhem residuals
// ---------------------------------------------------------------------------

/** Relative residual |U - T S + P V - μ N| / |U|. */
export function eulerResidual(
  relation: Relation,
  u: number,
  v: number,
  n: number,
  relStep = DEFAULT_REL_STEP,
): number {
  const sl = entropySlopes(relation, u, v, n, relStep);
  const s = relation(u, v, n);
  return Math.abs(u - sl.temperature * s + sl.pressure * v - sl.chemicalPotential * n) / Math.abs(u);
}

/** Relative residual |S ΔT - V ΔP + N Δμ| / (|S ΔT| + |V ΔP| + |N Δμ|) across (du, dv, dn). */
export function gibbsDuhemResidual(
  relation: Relation,
  u: number,
  v: number,
  n: number,
  du: number,
  dv: number,
  dn: number,
  relStep = DEFAULT_REL_STEP,
): number {
  const start = entropySlopes(relation, u, v, n, relStep);
  const end = entropySlopes(relation, u + du, v + dv, n + dn, relStep);
  const uMid = u + du / 2;
  const vMid = v + dv / 2;
  const nMid = n + dn / 2;
  const sMid = relation(uMid, vMid, nMid);
  const t1 = sMid * (end.temperature - start.temperature);
  const t2 = -vMid * (end.pressure - start.pressure);
  const t3 = nMid * (end.chemicalPotential - start.chemicalPotential);
  const size = Math.abs(t1) + Math.abs(t2) + Math.abs(t3);
  return size === 0 ? 0 : Math.abs(t1 + t2 + t3) / size;
}

// ---------------------------------------------------------------------------
// Composite system and constrained entropy maximisation
// ---------------------------------------------------------------------------

export interface Part {
  energy: number;
  volume: number;
  number: number;
}

export interface Composite {
  relationA: Relation;
  relationB: Relation;
  a: Part;
  b: Part;
}

function getExtensive(p: Part, ch: Channel): number {
  return ch === 'energy' ? p.energy : ch === 'volume' ? p.volume : p.number;
}

function setExtensive(p: Part, ch: Channel, val: number): Part {
  if (ch === 'energy') return { ...p, energy: val };
  if (ch === 'volume') return { ...p, volume: val };
  return { ...p, number: val };
}

export function compositeEntropyA(c: Composite): number {
  return c.relationA(c.a.energy, c.a.volume, c.a.number);
}

export function compositeEntropyB(c: Composite): number {
  return c.relationB(c.b.energy, c.b.volume, c.b.number);
}

export function compositeTotalEntropy(c: Composite): number {
  return compositeEntropyA(c) + compositeEntropyB(c);
}

export function compositeTotal(c: Composite, ch: Channel): number {
  return getExtensive(c.a, ch) + getExtensive(c.b, ch);
}

export function compositeSlopesA(c: Composite): Slopes {
  return entropySlopes(c.relationA, c.a.energy, c.a.volume, c.a.number);
}

export function compositeSlopesB(c: Composite): Slopes {
  return entropySlopes(c.relationB, c.b.energy, c.b.volume, c.b.number);
}

export function compositeWithShare(c: Composite, ch: Channel, shareA: number): Composite {
  const tot = compositeTotal(c, ch);
  const valA = shareA * tot;
  return {
    ...c,
    a: setExtensive(c.a, ch, valA),
    b: setExtensive(c.b, ch, tot - valA),
  };
}

const GOLDEN = (Math.sqrt(5) - 1) / 2;

function goldenSection(
  fn: (x: number) => { value: number; comp: Composite },
  lo: number,
  hi: number,
  tolerance: number,
): { value: number; comp: Composite } {
  let a = lo;
  let b = hi;
  let x1 = b - GOLDEN * (b - a);
  let x2 = a + GOLDEN * (b - a);
  let r1 = fn(x1);
  let r2 = fn(x2);
  while (b - a > tolerance) {
    if (r1.value < r2.value) {
      a = x1;
      x1 = x2;
      r1 = r2;
      x2 = a + GOLDEN * (b - a);
      r2 = fn(x2);
    } else {
      b = x2;
      x2 = x1;
      r2 = r1;
      x1 = b - GOLDEN * (b - a);
      r1 = fn(x1);
    }
  }
  return r1.value >= r2.value ? r1 : r2;
}

function maximiseChannels(
  comp: Composite,
  channels: readonly Channel[],
  tolerance: number,
): { value: number; comp: Composite } {
  const [ch, ...rest] = channels;
  const edge = 1e-9;
  return goldenSection(
    (share) => {
      const trial = compositeWithShare(comp, ch, share);
      if (rest.length > 0) return maximiseChannels(trial, rest, tolerance);
      return { value: compositeTotalEntropy(trial), comp: trial };
    },
    edge,
    1 - edge,
    tolerance,
  );
}

/**
 * Maximise S_A + S_B over the released internal wall channels.
 * Refuses volume/particles without energy (adiabatic piston is ill-posed) and all three at once
 * (removes the wall completely).
 */
export function releaseComposite(
  comp: Composite,
  channels: readonly Channel[],
  tolerance = 1e-12,
): Composite {
  const unique = Array.from(new Set(channels));
  for (const ch of unique) {
    if (!CHANNELS.includes(ch)) throw new RangeError(`unknown channel ${ch}`);
  }
  if (unique.length === 0) return comp;
  if (!unique.includes('energy')) {
    throw new RangeError('releasing volume or particles requires also releasing energy');
  }
  if (unique.length === CHANNELS.length) {
    throw new RangeError('releasing all three channels removes the wall entirely');
  }
  return maximiseChannels(comp, unique, tolerance).comp;
}

export interface EnergyScan {
  uA: Float64Array;
  sA: Float64Array;
  sB: Float64Array;
  sTot: Float64Array;
}

export function energyScan(comp: Composite, nPoints = 401, margin = 1e-3): EnergyScan {
  if (nPoints < 3) throw new RangeError('energyScan needs at least 3 points');
  const tot = compositeTotal(comp, 'energy');
  const uA = new Float64Array(nPoints);
  const sA = new Float64Array(nPoints);
  const sB = new Float64Array(nPoints);
  const sTot = new Float64Array(nPoints);
  for (let i = 0; i < nPoints; i++) {
    const share = margin + ((1 - 2 * margin) * i) / (nPoints - 1);
    const ua = share * tot;
    const ub = tot - ua;
    const sa = comp.relationA(ua, comp.a.volume, comp.a.number);
    const sb = comp.relationB(ub, comp.b.volume, comp.b.number);
    uA[i] = ua;
    sA[i] = sa;
    sB[i] = sb;
    sTot[i] = sa + sb;
  }
  return { uA, sA, sB, sTot };
}

// ---------------------------------------------------------------------------
// Entropy production and the exact Einstein entropy ledger
// ---------------------------------------------------------------------------

/** ΔS_tot = C_A ln(T_eq / T_A) + C_B ln(T_eq / T_B) >= 0 for two constant-C bodies [J/K]. */
export function contactEntropyProduction(cA: number, tA: number, cB: number, tB: number): number {
  if (!(cA > 0) || !(cB > 0)) throw new RangeError('heat capacities must be positive');
  if (!(tA > 0) || !(tB > 0)) throw new RangeError('temperatures must be positive');
  const tEq = (cA * tA + cB * tB) / (cA + cB);
  return cA * Math.log(tEq / tA) + cB * Math.log(tEq / tB);
}

/** ΔS = N k_B ln(V_2 / V_1) for free expansion of an ideal gas [J/K]. */
export function freeExpansionEntropy(nParticles: number, v1: number, v2: number): number {
  if (!(nParticles > 0) || !(v1 > 0) || !(v2 > 0)) {
    throw new RangeError('nParticles, v1, and v2 must be positive');
  }
  return nParticles * K_B * Math.log(v2 / v1);
}

export interface EntropyLedgerResult {
  initial: TwoBodyState;
  quantumOverKb: number;
  tEq: number;
  tA: Float64Array;
  tB: Float64Array;
  /** Exact combinatorial ΔS(t) / k_B minus initial exact S(0) / k_B, length nSteps + 1 (index 0 = start). */
  deltaSOverKb: Float64Array;
  /** Maximum possible exact ΔS / k_B over all integer partitions of Q. */
  maxExactDeltaSOverKb: number;
  /** Final exact ΔS / k_B at step nSteps. */
  finalExactDeltaSOverKb: number;
  /** Stirling-form surface ΔS / k_B between initial partition and equal-slope partition. */
  stirlingDeltaSOverKb: number;
  /** Constant-heat-capacity contact formula ΔS / k_B with C_A = n_A k_B, C_B = n_B k_B. */
  contactDeltaSOverKb: number;
  /** Fraction of individual steps where exact S strictly decreased. */
  downStepFraction: number;
  /** Largest single-step decrease in exact S / k_B (positive magnitude). */
  maxSingleStepDrop: number;
  /** Largest drop below the running maximum so far, in k_B (positive magnitude). */
  maxDrawdown: number;
}

/**
 * Run module 01's quantum-exchange simulation on two Einstein solids and track their exact
 * combinatorial total entropy S_A + S_B = k_B [ln C(q_A + n_A - 1, q_A) + ln C(q_B + n_B - 1, q_B)]
 * alongside the Stirling-surface and constant-heat-capacity contact predictions.
 */
export function runEntropyLedger(
  nA: number,
  nB: number,
  tA0K: number,
  tB0K: number,
  quantumOverKb: number,
  nSteps: number,
  seed: number,
): EntropyLedgerResult {
  if (!(quantumOverKb > 0)) throw new RangeError('quantumOverKb must be positive');
  const initial = fromTemperatures(nA, nB, tA0K / quantumOverKb, tB0K / quantumOverKb);
  const Q = totalQuanta(initial);
  const sim = simulateEnergyExchange(initial, nSteps, uniform(seed));
  const series = temperatureSeries(sim);

  // Convert temperatures to kelvin
  const tA = new Float64Array(nSteps + 1);
  const tB = new Float64Array(nSteps + 1);
  tA[0] = (initial.qA / nA) * quantumOverKb;
  tB[0] = (initial.qB / nB) * quantumOverKb;
  for (let i = 0; i < nSteps; i++) {
    tA[i + 1] = series.tA[i] * quantumOverKb;
    tB[i + 1] = series.tB[i] * quantumOverKb;
  }

  const sExact = (qa: number): number =>
    exactEinsteinLogMultiplicity(qa, nA) + exactEinsteinLogMultiplicity(Q - qa, nB);
  const s0 = sExact(initial.qA);

  const deltaSOverKb = new Float64Array(nSteps + 1);
  deltaSOverKb[0] = 0;
  let downCount = 0;
  let maxSingleStepDrop = 0;
  let runningMax = 0;
  let maxDrawdown = 0;
  let prev = 0;

  for (let i = 0; i < nSteps; i++) {
    const cur = sExact(sim.qA[i]) - s0;
    deltaSOverKb[i + 1] = cur;
    const stepDiff = cur - prev;
    if (stepDiff < -1e-12) {
      downCount += 1;
      if (-stepDiff > maxSingleStepDrop) maxSingleStepDrop = -stepDiff;
    }
    if (cur > runningMax) runningMax = cur;
    const dd = runningMax - cur;
    if (dd > maxDrawdown) maxDrawdown = dd;
    prev = cur;
  }

  // Exact maximum over integer partitions near q_peak = ((nA - 1)*Q - (nB - 1)) / (nA + nB - 2)
  const qPeakCenter =
    nA + nB > 2 ? Math.round(((nA - 1) * Q - (nB - 1)) / (nA + nB - 2)) : Math.round(Q / 2);
  let maxExactS = -Infinity;
  for (let qa = Math.max(0, qPeakCenter - 5); qa <= Math.min(Q, qPeakCenter + 5); qa++) {
    const v = sExact(qa);
    if (v > maxExactS) maxExactS = v;
  }

  // Stirling-form ΔS / k_B between initial partition and exact equal-slope partition
  const q = quantumOverKb * K_B;
  const uA0 = initial.qA * q;
  const uB0 = initial.qB * q;
  const uTot = uA0 + uB0;
  const uAeq = (uTot * nA) / (nA + nB);
  const uBeq = uTot - uAeq;
  const stirlingDeltaSOverKb =
    (einsteinSolidEntropy(uAeq, nA, q) +
      einsteinSolidEntropy(uBeq, nB, q) -
      einsteinSolidEntropy(uA0, nA, q) -
      einsteinSolidEntropy(uB0, nB, q)) /
    K_B;

  const tA0Actual = (initial.qA / nA) * quantumOverKb;
  const tB0Actual = (initial.qB / nB) * quantumOverKb;
  const contactDeltaSOverKb = contactEntropyProduction(nA, tA0Actual, nB, tB0Actual);
  const tEq = (nA * tA0Actual + nB * tB0Actual) / (nA + nB);

  return {
    initial,
    quantumOverKb,
    tEq,
    tA,
    tB,
    deltaSOverKb,
    maxExactDeltaSOverKb: maxExactS - s0,
    finalExactDeltaSOverKb: deltaSOverKb[nSteps],
    stirlingDeltaSOverKb,
    contactDeltaSOverKb,
    downStepFraction: downCount / nSteps,
    maxSingleStepDrop,
    maxDrawdown,
  };
}
