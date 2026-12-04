/**
 * Thermodynamic paths in the P–V plane, and the work done along them. A TypeScript port of
 * `thermolab.paths`, plus cumulative path traces, sudden constant-load compression, and
 * trapezoid quadrature convergence for lesson 5.1's live figures.
 * Tests: tests/physics/paths.test.ts.
 *
 * SIGN CONVENTION (project-wide): dU = δQ + δW_on. For a quasistatic change of volume the work
 * done ON the gas is
 *
 *     δW_on = −P dV        so        W_on = −∫ P dV,
 *
 * negative when the gas expands and positive when it is compressed.
 *
 * MODEL SPECIFICATION
 *   System:        a fixed amount of ideal gas, N particles, in a cylinder closed by a piston
 *   Dynamics:      quasistatic — the gas is in equilibrium at every point of the path, so a
 *                  single (P, V) pair describes it and P dV is meaningful
 *   Boundary:      a frictionless piston; heat may cross unless the process is adiabatic
 *   Ensemble:      not applicable (macroscopic thermodynamics)
 *   Ignored:       friction, turbulence, finite-rate effects, gas non-ideality, piston mass
 *   Valid when:    the process is slow compared to the gas's internal relaxation time
 *   Failure modes: fast (irreversible) processes, where the gas has no single pressure and
 *                  the area under a drawn curve is not the work
 */

import { idealGasPressure, idealGasTemperature, K_B, N_A, R_GAS } from './gases';

export { idealGasPressure, idealGasTemperature, K_B, N_A, R_GAS };

/** P(V) along an isotherm: P = N k_B T / V. */
export function isothermalPressure(volume: number, nParticles: number, temperature: number): number {
  return idealGasPressure(nParticles, temperature, volume);
}

/** Array form of `isothermalPressure`. */
export function isothermalPressureGrid(volumes: ArrayLike<number>, nParticles: number, temperature: number): Float64Array {
  return Float64Array.from(volumes, (v) => isothermalPressure(v, nParticles, temperature));
}

/** P(V) along a quasistatic adiabat: P V^gamma = const. */
export function adiabaticPressure(volume: number, pRef: number, vRef: number, gamma: number): number {
  if (!(volume > 0) || !(vRef > 0)) throw new RangeError('volumes must be positive');
  return pRef * (vRef / volume) ** gamma;
}

/** Array form of `adiabaticPressure`. */
export function adiabaticPressureGrid(volumes: ArrayLike<number>, pRef: number, vRef: number, gamma: number): Float64Array {
  return Float64Array.from(volumes, (v) => adiabaticPressure(v, pRef, vRef, gamma));
}

/** Cumulative work done ON the gas up to each sampled point, W_on = −∫ P dV by the trapezoid rule. */
export function cumulativeWorkOnGas(volumes: ArrayLike<number>, pressures: ArrayLike<number>): Float64Array {
  if (volumes.length !== pressures.length || volumes.length < 2) {
    throw new RangeError('volumes and pressures must have the same length and at least 2 points');
  }
  const out = new Float64Array(volumes.length);
  for (let i = 1; i < volumes.length; i++) {
    out[i] = out[i - 1] - 0.5 * (pressures[i - 1] + pressures[i]) * (volumes[i] - volumes[i - 1]);
  }
  return out;
}

/** Work done ON the gas along a sampled path: W_on = −∫ P dV, by the trapezoid rule. */
export function workOnGas(volumes: ArrayLike<number>, pressures: ArrayLike<number>): number {
  const c = cumulativeWorkOnGas(volumes, pressures);
  return c[c.length - 1];
}

/** Work done BY the gas, +∫ P dV — the negation of `workOnGas`. */
export function workBySystem(volumes: ArrayLike<number>, pressures: ArrayLike<number>): number {
  return -workOnGas(volumes, pressures);
}

/** Linearly spaced grid from `start` to `end` with `nPoints` samples (≥ 2). */
export function linspace(start: number, end: number, nPoints: number): Float64Array {
  if (!Number.isInteger(nPoints) || nPoints < 2) throw new RangeError('nPoints must be an integer >= 2');
  const out = new Float64Array(nPoints);
  const step = (end - start) / (nPoints - 1);
  for (let i = 0; i < nPoints; i++) out[i] = i === nPoints - 1 ? end : start + i * step;
  return out;
}

/** Work done ON the gas for a path given as P(V), sampled on `nPoints`. */
export function workAlong(pressureOfVolume: (v: number) => number, vStart: number, vEnd: number, nPoints = 513): number {
  const volumes = linspace(vStart, vEnd, nPoints);
  const pressures = Float64Array.from(volumes, (v) => pressureOfVolume(v));
  return workOnGas(volumes, pressures);
}

/** Exact isothermal work done ON the gas: W_on = −N k_B T ln(V_end / V_start). */
export function isothermalWorkOnGas(nParticles: number, temperature: number, vStart: number, vEnd: number): number {
  if (!(vStart > 0) || !(vEnd > 0)) throw new RangeError('volumes must be positive');
  return -nParticles * K_B * temperature * Math.log(vEnd / vStart);
}

/** Exact quasistatic adiabatic work done ON the gas: W_on = (P_end V_end − P_start V_start)/(gamma − 1). */
export function adiabaticWorkOnGas(pStart: number, vStart: number, pEnd: number, vEnd: number, gamma: number): number {
  if (gamma === 1) throw new RangeError('gamma = 1 is isothermal, not adiabatic');
  return (pEnd * vEnd - pStart * vStart) / (gamma - 1);
}

/** Exact isobaric work done ON the gas: W_on = −P (V_end − V_start). */
export function isobaricWorkOnGas(pressure: number, vStart: number, vEnd: number): number {
  return -pressure * (vEnd - vStart);
}

/** Relative difference |a − b| / |b| (the fractional comparison that avoids absolute-tolerance traps at 1e-18 J). */
export function relativeError(measured: number, reference: number): number {
  if (reference === 0) return Math.abs(measured);
  return Math.abs(measured - reference) / Math.abs(reference);
}

const isClose = (a: number, b: number, rtol = 1e-5, atol = 1e-8) => Math.abs(a - b) <= atol + rtol * Math.abs(b);

/**
 * A quasistatic path in the P–V plane, stored as the sampled (V, P) points that define it.
 * `internalEnergyChange` depends only on the endpoints (a state function); `workOnGas` and
 * `heatIntoGas` depend on the whole path.
 */
export class PvPath {
  readonly volumes: Float64Array;
  readonly pressures: Float64Array;
  readonly label: string;

  constructor(volumes: ArrayLike<number>, pressures: ArrayLike<number>, label = '') {
    if (volumes.length !== pressures.length || volumes.length < 2) {
      throw new RangeError('a path needs matching volume and pressure arrays of length >= 2');
    }
    this.volumes = Float64Array.from(volumes);
    this.pressures = Float64Array.from(pressures);
    this.label = label;
  }

  get start(): [number, number] {
    return [this.volumes[0], this.pressures[0]];
  }

  get end(): [number, number] {
    const last = this.volumes.length - 1;
    return [this.volumes[last], this.pressures[last]];
  }

  get isClosed(): boolean {
    const [v0, p0] = this.start;
    const [v1, p1] = this.end;
    const vScale = Math.max(Math.abs(v0), Math.abs(v1), 1e-30);
    const pScale = Math.max(Math.abs(p0), Math.abs(p1), 1e-30);
    return Math.abs(v0 - v1) <= 1e-6 * vScale && Math.abs(p0 - p1) <= 1e-6 * pScale;
  }

  workOnGas(): number {
    return workOnGas(this.volumes, this.pressures);
  }

  cumulativeWorkOnGas(): Float64Array {
    return cumulativeWorkOnGas(this.volumes, this.pressures);
  }

  /** ΔU = (f/2)(P_end V_end − P_start V_start) for an ideal gas: a state function, independent of the path. */
  internalEnergyChange(degreesOfFreedom = 3): number {
    const [v0, p0] = this.start;
    const [v1, p1] = this.end;
    return 0.5 * degreesOfFreedom * (p1 * v1 - p0 * v0);
  }

  /** Cumulative ΔU(i) = (f/2)(P_i V_i − P_0 V_0) along the sampled path. */
  cumulativeInternalEnergyChange(degreesOfFreedom = 3): Float64Array {
    const u0 = 0.5 * degreesOfFreedom * this.pressures[0] * this.volumes[0];
    const out = new Float64Array(this.volumes.length);
    for (let i = 1; i < this.volumes.length; i++) {
      out[i] = 0.5 * degreesOfFreedom * this.pressures[i] * this.volumes[i] - u0;
    }
    return out;
  }

  /** Q = ΔU − W_on from the first law. */
  heatIntoGas(degreesOfFreedom = 3): number {
    return this.internalEnergyChange(degreesOfFreedom) - this.workOnGas();
  }

  /** Cumulative Q(i) = ΔU(i) − W_on(i) along the sampled path. */
  cumulativeHeatIntoGas(degreesOfFreedom = 3): Float64Array {
    const dU = this.cumulativeInternalEnergyChange(degreesOfFreedom);
    const w = this.cumulativeWorkOnGas();
    const out = new Float64Array(dU.length);
    for (let i = 0; i < dU.length; i++) out[i] = dU[i] - w[i];
    return out;
  }
}

export function isothermalPath(nParticles: number, temperature: number, vStart: number, vEnd: number, nPoints = 257, label = 'isothermal'): PvPath {
  const volumes = linspace(vStart, vEnd, nPoints);
  return new PvPath(volumes, isothermalPressureGrid(volumes, nParticles, temperature), label);
}

export function adiabaticPath(pStart: number, vStart: number, vEnd: number, gamma: number, nPoints = 257, label = 'adiabatic'): PvPath {
  const volumes = linspace(vStart, vEnd, nPoints);
  return new PvPath(volumes, adiabaticPressureGrid(volumes, pStart, vStart, gamma), label);
}

export function isobaricPath(pressure: number, vStart: number, vEnd: number, nPoints = 2, label = 'isobaric'): PvPath {
  const volumes = linspace(vStart, vEnd, nPoints);
  const pressures = new Float64Array(nPoints).fill(pressure);
  return new PvPath(volumes, pressures, label);
}

export function isochoricPath(volume: number, pStart: number, pEnd: number, nPoints = 2, label = 'isochoric'): PvPath {
  const pressures = linspace(pStart, pEnd, nPoints);
  const volumes = new Float64Array(nPoints).fill(volume);
  return new PvPath(volumes, pressures, label);
}

export function linearPath(vStart: number, pStart: number, vEnd: number, pEnd: number, nPoints = 65, label = 'linear'): PvPath {
  return new PvPath(linspace(vStart, vEnd, nPoints), linspace(pStart, pEnd, nPoints), label);
}

/** Concatenate paths end to end, dropping duplicated junction points. */
export function joinPaths(paths: PvPath[], label = 'composite'): PvPath {
  if (paths.length === 0) throw new RangeError('joinPaths needs at least one path');
  let totalLen = paths[0].volumes.length;
  for (let i = 1; i < paths.length; i++) {
    const prev = paths[i - 1].end;
    const next = paths[i].start;
    const vOk = isClose(prev[0], next[0], 1e-5, 1e-12 * Math.max(Math.abs(prev[0]), Math.abs(next[0]), 1e-30));
    const pOk = isClose(prev[1], next[1], 1e-5, 1e-12 * Math.max(Math.abs(prev[1]), Math.abs(next[1]), 1e-30));
    if (!vOk || !pOk) throw new RangeError(`paths do not meet: (${prev[0]}, ${prev[1]}) then (${next[0]}, ${next[1]})`);
    totalLen += paths[i].volumes.length - 1;
  }
  const volumes = new Float64Array(totalLen);
  const pressures = new Float64Array(totalLen);
  volumes.set(paths[0].volumes, 0);
  pressures.set(paths[0].pressures, 0);
  let offset = paths[0].volumes.length;
  for (let i = 1; i < paths.length; i++) {
    const pv = paths[i].volumes.subarray(1);
    const pp = paths[i].pressures.subarray(1);
    volumes.set(pv, offset);
    pressures.set(pp, offset);
    offset += pv.length;
  }
  return new PvPath(volumes, pressures, label);
}

/**
 * Rectangular cycle with corners (v1, p1), (v2, p1), (v2, p2), (v1, p2) where p1 > p2 and v2 > v1.
 * Clockwise ('cw') expands at the higher pressure p1 and compresses at p2 (W_on < 0, an engine);
 * counter-clockwise ('ccw') reverses the loop (W_on > 0, a refrigerator).
 */
export function rectangularCycle(v1: number, v2: number, p1: number, p2: number, direction: 'cw' | 'ccw' = 'cw', perLeg = 65): PvPath {
  if (direction === 'cw') {
    return joinPaths(
      [isobaricPath(p1, v1, v2, perLeg), isochoricPath(v2, p1, p2, perLeg), isobaricPath(p2, v2, v1, perLeg), isochoricPath(v1, p2, p1, perLeg)],
      'clockwise cycle',
    );
  }
  return joinPaths(
    [isochoricPath(v1, p1, p2, perLeg), isobaricPath(p2, v1, v2, perLeg), isochoricPath(v2, p2, p1, perLeg), isobaricPath(p1, v2, v1, perLeg)],
    'counter-clockwise cycle',
  );
}

export interface SuddenCompressionComparison {
  /** final equilibrium volume reached under constant external pressure pExt */
  vFinal: number;
  /** final equilibrium pressure (= pExt) */
  pFinal: number;
  /** ratio T_final / T_1 for the sudden insulated compression */
  tRatioSudden: number;
  /** work done ON the gas by the constant external pressure: −pExt (vFinal − v1) */
  workSudden: number;
  /** final pressure of a quasistatic adiabat to the same vFinal */
  pAdiabatic: number;
  /** ratio T_ad / T_1 of a quasistatic adiabat to the same vFinal */
  tRatioAdiabatic: number;
  /** work done ON the gas along the quasistatic adiabat to the same vFinal */
  workAdiabatic: number;
  /** extra dissipated energy left in the gas: workSudden − workAdiabatic */
  extraWork: number;
}

/**
 * Thermally insulated (adiabatic) sudden compression of an ideal gas from (v1, p1) by a constant
 * external pressure pExt > p1 until mechanical equilibrium (P_final = pExt), compared with a
 * quasistatic adiabatic compression to the same final volume.
 *
 * First law with Q = 0: (f/2)(pExt vFinal − p1 v1) = −pExt (vFinal − v1)
 *   => vFinal / v1 = ((f/2) p1 + pExt) / ((f/2 + 1) pExt).
 */
export function suddenAdiabaticCompression(p1: number, v1: number, pExt: number, degreesOfFreedom = 3): SuddenCompressionComparison {
  if (!(p1 > 0) || !(v1 > 0) || !(pExt > 0)) throw new RangeError('pressures and volume must be positive');
  const halfF = 0.5 * degreesOfFreedom;
  const gamma = 1 + 2 / degreesOfFreedom;
  const vFinal = (v1 * (halfF * p1 + pExt)) / ((halfF + 1) * pExt);
  const tRatioSudden = (pExt * vFinal) / (p1 * v1);
  const workSudden = -pExt * (vFinal - v1);
  const pAdiabatic = adiabaticPressure(vFinal, p1, v1, gamma);
  const tRatioAdiabatic = (v1 / vFinal) ** (gamma - 1);
  const workAdiabatic = adiabaticWorkOnGas(p1, v1, pAdiabatic, vFinal, gamma);
  return {
    vFinal,
    pFinal: pExt,
    tRatioSudden,
    workSudden,
    pAdiabatic,
    tRatioAdiabatic,
    workAdiabatic,
    extraWork: workSudden - workAdiabatic,
  };
}

export interface ConvergenceResult {
  refinements: number[];
  intervals: number[];
  errors: number[];
  /** slope of −ln(error) against ln(n_points − 1), i.e. ln(1/h): exact O(h²) gives 2.00 */
  orderByIntervals: number;
  /** slope of −ln(error) against ln(n_points), matching ThermoLab's `convergence_study` */
  orderByPoints: number;
}

function fitSlope(xs: number[], ys: number[]): number {
  const n = xs.length;
  let sx = 0;
  let sy = 0;
  for (let i = 0; i < n; i++) {
    sx += xs[i];
    sy += ys[i];
  }
  const mx = sx / n;
  const my = sy / n;
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    num += (xs[i] - mx) * (ys[i] - my);
    den += (xs[i] - mx) ** 2;
  }
  return num / den;
}

/** Measure how the trapezoid-rule relative error shrinks as the path sampling refines. */
export function quadratureConvergence(
  pressureOfVolume: (v: number) => number,
  vStart: number,
  vEnd: number,
  exact: number,
  refinements: number[] = [17, 33, 65, 129, 257],
): ConvergenceResult {
  const intervals = refinements.map((n) => n - 1);
  const errors = refinements.map((n) => relativeError(workAlong(pressureOfVolume, vStart, vEnd, n), exact));
  const logErr = errors.map((e) => Math.log(e));
  return {
    refinements,
    intervals,
    errors,
    orderByIntervals: -fitSlope(intervals.map((m) => Math.log(m)), logErr),
    orderByPoints: -fitSlope(refinements.map((n) => Math.log(n)), logErr),
  };
}
