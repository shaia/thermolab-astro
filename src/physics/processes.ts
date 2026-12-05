/**
 * Named thermodynamic processes: the four quasistatic families, polytropes, and the irreversible
 * ones. A TypeScript port of `thermolab.processes`, plus spontaneous and explicit-Euler adiabatic
 * staircases for lesson 6.1's live figures and convergence verification.
 * Tests: tests/physics/processes.test.ts.
 *
 * SIGN CONVENTION (project-wide): dU = δQ + δW_on. Work done ON the gas is positive, so an
 * expansion carries negative work. Every function here returns work done on the system.
 *
 * MODEL SPECIFICATION
 *   System:        a fixed amount of ideal gas, N particles, with f quadratic degrees of freedom
 *                  each (f = 3 monatomic, f = 5 diatomic at room temperature)
 *   Dynamics:      two regimes — quasistatic, where the gas holds a single (P, V, T) throughout
 *                  and traces a curve in the P–V plane; and irreversible, where only the endpoints
 *                  are equilibrium states and work follows the external pressure at the boundary
 *   Boundary:      a frictionless piston in a wall that is either diathermal (heat may cross) or
 *                  adiabatic (it may not)
 *   Ensemble:      not applicable to the macroscopic thermodynamics; the microscopic free expansion
 *                  in `freeExpansionMicrostate` is microcanonical, conserving kinetic energy exactly
 *   Ignored:       friction, piston mass and inertia, gas non-ideality, heat leaking through an
 *                  adiabatic wall, and the time the gas takes to re-equilibrate after each step
 *   Valid when:    quasistatic results — the process is slow compared with the gas's relaxation
 *                  time; irreversible results — the external pressure is known and uniform at the
 *                  moving boundary
 *   Failure modes: real gases, whose internal energy depends on volume so free expansion changes T;
 *                  compressions fast enough that even P_ext is not uniform; a wall that leaks
 */

import { cloneGas, type Gas } from './kinetics';
import {
  adiabaticPath,
  adiabaticWorkOnGas,
  isobaricPath,
  isobaricWorkOnGas,
  isochoricPath,
  isothermalPath,
  isothermalWorkOnGas,
  K_B,
  linspace,
  N_A,
  PvPath,
  R_GAS,
  workOnGas,
} from './paths';

export { K_B, N_A, R_GAS };

/* ------------------------------------------------------------------ heat capacities */

/** C_V = (f/2) N k_B, from U = (f/2) N k_B T and C_V = (∂U/∂T)_V. */
export function heatCapacityConstantVolume(nParticles: number, degreesOfFreedom = 3): number {
  if (!(nParticles > 0)) throw new RangeError('nParticles must be positive');
  if (!(degreesOfFreedom >= 1)) throw new RangeError('a particle needs at least one quadratic degree of freedom');
  return 0.5 * degreesOfFreedom * nParticles * K_B;
}

/**
 * C_P = C_V + N k_B — Mayer's relation.
 *
 * The extra N k_B is not a property of the gas alone but of the bookkeeping: heating at constant
 * pressure also pays for the expansion work the gas does on its way, which for an ideal gas is
 * exactly N k_B per kelvin.
 */
export function heatCapacityConstantPressure(nParticles: number, degreesOfFreedom = 3): number {
  return heatCapacityConstantVolume(nParticles, degreesOfFreedom) + nParticles * K_B;
}

/** gamma = C_P / C_V = (f + 2) / f: 5/3 monatomic, 7/5 diatomic at room temperature. */
export function gammaFromDof(degreesOfFreedom = 3): number {
  if (!(degreesOfFreedom >= 1)) throw new RangeError('a particle needs at least one quadratic degree of freedom');
  return (degreesOfFreedom + 2) / degreesOfFreedom;
}

/** Invert `gammaFromDof`: f = 2 / (gamma − 1). Not required to be an integer. */
export function dofFromGamma(gamma: number): number {
  if (!(gamma > 1)) throw new RangeError('gamma must exceed 1 for an ideal gas');
  return 2 / (gamma - 1);
}

/* ------------------------------------------------------------------ equilibrium states & results */

/**
 * An ideal gas sitting still: the only kind of state a process may start or end in.
 *
 * A process may pass through states that are not of this kind — that is precisely what makes it
 * irreversible, and why `ProcessResult.path` is `null` for those.
 */
export class EquilibriumState {
  readonly nParticles: number;
  readonly pressure: number;
  readonly volume: number;
  readonly degreesOfFreedom: number;

  constructor(nParticles: number, pressure: number, volume: number, degreesOfFreedom = 3) {
    if (!(nParticles >= 1) || !(pressure > 0) || !(volume > 0)) {
      throw new RangeError('an equilibrium state needs N >= 1 and positive P and V');
    }
    if (!(degreesOfFreedom >= 1)) {
      throw new RangeError('a particle needs at least one quadratic degree of freedom');
    }
    this.nParticles = nParticles;
    this.pressure = pressure;
    this.volume = volume;
    this.degreesOfFreedom = degreesOfFreedom;
  }

  static fromTemperature(nParticles: number, temperature: number, volume: number, degreesOfFreedom = 3): EquilibriumState {
    if (!(temperature > 0) || !(volume > 0)) {
      throw new RangeError('temperature and volume must be positive');
    }
    return new EquilibriumState(nParticles, (nParticles * K_B * temperature) / volume, volume, degreesOfFreedom);
  }

  /** T = P V / (N k_B). */
  get temperature(): number {
    return (this.pressure * this.volume) / (this.nParticles * K_B);
  }

  /** U = (f/2) N k_B T = (f/2) P V — a function of the state and nothing else. */
  get internalEnergy(): number {
    return 0.5 * this.degreesOfFreedom * this.pressure * this.volume;
  }

  get gamma(): number {
    return gammaFromDof(this.degreesOfFreedom);
  }
}

export interface ProcessResultInit {
  label: string;
  start: EquilibriumState;
  end: EquilibriumState;
  workOnGas: number;
  heat: number;
  quasistatic: boolean;
  path?: PvPath | null;
}

/**
 * One process, start to finish: where it began, where it ended, and what crossed the boundary.
 *
 * `quasistatic` is the field that matters most. When it is false the gas had no single pressure
 * while the process ran, `path` is `null`, and no area in the P–V plane is the work.
 */
export class ProcessResult {
  readonly label: string;
  readonly start: EquilibriumState;
  readonly end: EquilibriumState;
  readonly workOnGas: number;
  readonly heat: number;
  readonly quasistatic: boolean;
  readonly path: PvPath | null;

  constructor(init: ProcessResultInit) {
    this.label = init.label;
    this.start = init.start;
    this.end = init.end;
    this.workOnGas = init.workOnGas;
    this.heat = init.heat;
    this.quasistatic = init.quasistatic;
    this.path = init.path ?? null;
  }

  get internalEnergyChange(): number {
    return this.end.internalEnergy - this.start.internalEnergy;
  }

  get temperatureChange(): number {
    return this.end.temperature - this.start.temperature;
  }

  /**
   * The curve this process traces in the P–V plane.
   *
   * Throws for an irreversible process rather than returning `null` quietly: reaching for the path
   * of a process that has none is this module's central conceptual error committed in code.
   */
  get quasistaticPath(): PvPath {
    if (this.path === null) {
      throw new Error(
        `'${this.label}' is not quasistatic: it has no curve in the P-V plane, because the gas has no single pressure while it runs`,
      );
    }
    return this.path;
  }

  /**
   * Work accumulated along the first `fraction` of the path, for `fraction` in [0, 1].
   *
   * Meaningful only for a quasistatic process, and routed through `quasistaticPath`. A fraction
   * outside [0, 1] throws rather than clamping.
   */
  partialWorkOnGas(fraction: number): number {
    if (!(fraction >= 0 && fraction <= 1)) {
      throw new RangeError(`fraction must lie in [0, 1], got ${fraction}`);
    }
    const path = this.quasistaticPath;
    if (fraction === 0) return 0;
    const cut = Math.max(2, Math.floor(fraction * path.volumes.length));
    return workOnGas(path.volumes.subarray(0, cut), path.pressures.subarray(0, cut));
  }

  /**
   * Q + W_on − ΔU, which must vanish.
   *
   * For isobaric, isothermal, adiabatic, and constant-pressure equilibrium processes, heat and work
   * are evaluated from independent closed forms and endpoints from the equation of state, so this
   * residual is a live check of the first law (and Mayer's relation) rather than a tautology.
   */
  get firstLawResidual(): number {
    return this.heat + this.workOnGas - this.internalEnergyChange;
  }
}

/* ------------------------------------------------------------------ the four quasistatic families */

/** Heat or cool at fixed volume: W_on = 0 exactly, so Q = ΔU = C_V ΔT. */
export function isochoric(state: EquilibriumState, pEnd: number, nPoints = 2): ProcessResult {
  const end = new EquilibriumState(state.nParticles, pEnd, state.volume, state.degreesOfFreedom);
  const capacity = heatCapacityConstantVolume(state.nParticles, state.degreesOfFreedom);
  return new ProcessResult({
    label: 'isochoric',
    start: state,
    end,
    workOnGas: 0,
    heat: capacity * (end.temperature - state.temperature),
    quasistatic: true,
    path: isochoricPath(state.volume, state.pressure, pEnd, nPoints),
  });
}

/**
 * Expand or compress at fixed pressure: W_on = −P ΔV and Q = C_P ΔT.
 *
 * The two are computed independently, so `firstLawResidual` is a live check of Mayer's relation.
 */
export function isobaric(state: EquilibriumState, vEnd: number, nPoints = 2): ProcessResult {
  const end = new EquilibriumState(state.nParticles, state.pressure, vEnd, state.degreesOfFreedom);
  const capacity = heatCapacityConstantPressure(state.nParticles, state.degreesOfFreedom);
  return new ProcessResult({
    label: 'isobaric',
    start: state,
    end,
    workOnGas: isobaricWorkOnGas(state.pressure, state.volume, vEnd),
    heat: capacity * (end.temperature - state.temperature),
    quasistatic: true,
    path: isobaricPath(state.pressure, state.volume, vEnd, nPoints),
  });
}

/** Expand or compress in contact with a reservoir: ΔU = 0, so Q = −W_on = N k_B T ln(V2 / V1). */
export function isothermal(state: EquilibriumState, vEnd: number, nPoints = 257): ProcessResult {
  const temperature = state.temperature;
  const end = EquilibriumState.fromTemperature(state.nParticles, temperature, vEnd, state.degreesOfFreedom);
  const work = isothermalWorkOnGas(state.nParticles, temperature, state.volume, vEnd);
  return new ProcessResult({
    label: 'isothermal',
    start: state,
    end,
    workOnGas: work,
    heat: state.nParticles * K_B * temperature * Math.log(vEnd / state.volume),
    quasistatic: true,
    path: isothermalPath(state.nParticles, temperature, state.volume, vEnd, nPoints),
  });
}

/** P_2 from P V^gamma = constant. */
export function adiabaticFinalPressure(pStart: number, vStart: number, vEnd: number, gamma: number): number {
  if (!(vStart > 0) || !(vEnd > 0)) throw new RangeError('volumes must be positive');
  return pStart * (vStart / vEnd) ** gamma;
}

/** T_2 from T V^(gamma − 1) = constant — the same law with the equation of state folded in. */
export function adiabaticFinalTemperature(tStart: number, vStart: number, vEnd: number, gamma: number): number {
  if (!(vStart > 0) || !(vEnd > 0)) throw new RangeError('volumes must be positive');
  return tStart * (vStart / vEnd) ** (gamma - 1);
}

/**
 * Expand or compress with the heat shut off, slowly: Q = 0 and P V^gamma stays constant.
 *
 * The gas pays for the work out of its own internal energy, so it cools as it expands — that is
 * why the adiabat is steeper than the isotherm.
 */
export function adiabatic(state: EquilibriumState, vEnd: number, nPoints = 257): ProcessResult {
  const gamma = state.gamma;
  const pEnd = adiabaticFinalPressure(state.pressure, state.volume, vEnd, gamma);
  const end = new EquilibriumState(state.nParticles, pEnd, vEnd, state.degreesOfFreedom);
  return new ProcessResult({
    label: 'adiabatic',
    start: state,
    end,
    workOnGas: adiabaticWorkOnGas(state.pressure, state.volume, pEnd, vEnd, gamma),
    heat: 0,
    quasistatic: true,
    path: adiabaticPath(state.pressure, state.volume, vEnd, gamma, nPoints),
  });
}

/* ------------------------------------------------------------------ polytropes */

/** P(V) along P V^n = constant. n = 0, 1, gamma, infinity give the four named families. */
export function polytropicPressure(volume: number, pRef: number, vRef: number, index: number): number {
  if (!(volume > 0) || !(vRef > 0)) throw new RangeError('volumes must be positive');
  return pRef * (vRef / volume) ** index;
}

/** Array form of `polytropicPressure`. */
export function polytropicPressureGrid(volumes: ArrayLike<number>, pRef: number, vRef: number, index: number): Float64Array {
  return Float64Array.from(volumes, (v) => polytropicPressure(v, pRef, vRef, index));
}

/**
 * Cutoff in |(n − 1) ln(V_2 / V_1)| where the rational polytropic work form loses more relative
 * accuracy to cancellation (~eps_machine / |(n − 1) ln(V_2/V_1)|) than the n -> 1 logarithmic
 * limit (~0.5 |(n − 1) ln(V_2/V_1)|). The two cross near sqrt(2 eps) ≈ 2e-8.
 */
export const POLYTROPE_LOG_CUTOFF = 1.0e-8;

/**
 * W_on = (P_2 V_2 − P_1 V_1) / (n − 1), with the n = 1 isotherm handled by its exact logarithm.
 *
 * The branch is on |(n − 1) ln(V_2 / V_1)| rather than on n alone, so near-isothermal polytropes
 * like n = 1 + 1e-5 keep the rational formula (accurate to ~5e-12) instead of falling back to the
 * isotherm (accurate only to ~5e-6).
 */
export function polytropicWorkOnGas(pStart: number, vStart: number, vEnd: number, index: number): number {
  if (!(vStart > 0) || !(vEnd > 0)) throw new RangeError('volumes must be positive');
  const logRatio = Math.log(vEnd / vStart);
  if (Math.abs((index - 1) * logRatio) < POLYTROPE_LOG_CUTOFF) {
    return -pStart * vStart * logRatio;
  }
  const pEnd = polytropicPressure(vEnd, pStart, vStart, index);
  return (pEnd * vEnd - pStart * vStart) / (index - 1);
}

/** Quasistatic polytropic process along P V^n = constant, returning a full `ProcessResult`. */
export function polytropic(state: EquilibriumState, vEnd: number, index: number, nPoints = 257): ProcessResult {
  const pEnd = polytropicPressure(vEnd, state.pressure, state.volume, index);
  const end = new EquilibriumState(state.nParticles, pEnd, vEnd, state.degreesOfFreedom);
  const work = polytropicWorkOnGas(state.pressure, state.volume, vEnd, index);
  const dU = end.internalEnergy - state.internalEnergy;
  const volumes = linspace(state.volume, vEnd, nPoints);
  const pressures = polytropicPressureGrid(volumes, state.pressure, state.volume, index);
  return new ProcessResult({
    label: 'polytropic',
    start: state,
    end,
    workOnGas: work,
    heat: dU - work,
    quasistatic: true,
    path: new PvPath(volumes, pressures, `polytropic (n = ${index})`),
  });
}

/* ------------------------------------------------------------------ irreversible processes */

/**
 * Pull the partition: the gas expands into vacuum inside an insulated box.
 *
 * W_on = 0 and Q = 0, so ΔU = 0 and, for an ideal gas, ΔT = 0. The final pressure is P_1 V_1 / V_2
 * — the isothermal value — reached adiabatically without following P V^gamma = constant.
 */
export function freeExpansion(state: EquilibriumState, vEnd: number): ProcessResult {
  if (!(vEnd > state.volume)) {
    throw new RangeError('a free expansion must increase the volume');
  }
  const end = EquilibriumState.fromTemperature(state.nParticles, state.temperature, vEnd, state.degreesOfFreedom);
  return new ProcessResult({
    label: 'free expansion',
    start: state,
    end,
    workOnGas: 0,
    heat: 0,
    quasistatic: false,
    path: null,
  });
}

/**
 * Adiabatic change of volume against a fixed external pressure: W_on = −P_ext ΔV, with final volume
 * prescribed (e.g. a stop at `vEnd`). The end temperature follows from ΔU = W_on.
 */
export function againstConstantExternalPressure(state: EquilibriumState, pExternal: number, vEnd: number): ProcessResult {
  if (!(pExternal >= 0)) throw new RangeError('external pressure cannot be negative');
  if (!(vEnd > 0)) throw new RangeError('final volume must be positive');
  const work = -pExternal * (vEnd - state.volume);
  const capacity = heatCapacityConstantVolume(state.nParticles, state.degreesOfFreedom);
  const tEnd = state.temperature + work / capacity;
  if (!(tEnd > 0)) {
    throw new RangeError('the gas would have to give up more energy than it has — check pExternal');
  }
  const end = EquilibriumState.fromTemperature(state.nParticles, tEnd, vEnd, state.degreesOfFreedom);
  return new ProcessResult({
    label: 'against constant external pressure',
    start: state,
    end,
    workOnGas: work,
    heat: 0,
    quasistatic: false,
    path: null,
  });
}

/**
 * Release the piston against a constant external load `pExternal` and let it come to mechanical
 * equilibrium (P_2 = P_ext):
 *
 *     T_2 = (C_V T_1 + P_ext V_1) / C_P,      V_2 = N k_B T_2 / P_ext.
 *
 * Work is then evaluated independently from −P_ext (V_2 − V_1), so `firstLawResidual` checks
 * consistency between the closed form and the first law.
 */
export function adiabaticAgainstConstantPressure(state: EquilibriumState, pExternal: number): ProcessResult {
  if (!(pExternal > 0)) {
    throw new RangeError('the piston needs something to push against: pExternal must be > 0');
  }
  const cV = heatCapacityConstantVolume(state.nParticles, state.degreesOfFreedom);
  const cP = heatCapacityConstantPressure(state.nParticles, state.degreesOfFreedom);
  const tEnd = (cV * state.temperature + pExternal * state.volume) / cP;
  const vEnd = (state.nParticles * K_B * tEnd) / pExternal;
  const end = new EquilibriumState(state.nParticles, pExternal, vEnd, state.degreesOfFreedom);
  return new ProcessResult({
    label: 'against constant external pressure',
    start: state,
    end,
    workOnGas: -pExternal * (vEnd - state.volume),
    heat: 0,
    quasistatic: false,
    path: null,
  });
}

/**
 * Constant external pressure `P_ext` that brings an adiabatic expansion or compression to mechanical
 * equilibrium at `volumeRatio = V_2 / V_1`:
 *
 *     P_ext / P_1 = C_V / (r C_P − N k_B).
 */
export function externalPressureForEquilibriumAt(state: EquilibriumState, volumeRatio: number): number {
  if (!(volumeRatio > 0)) throw new RangeError('volumeRatio must be positive');
  const f = state.degreesOfFreedom;
  const denominator = volumeRatio * (f + 2) - 2;
  if (!(denominator > 0)) {
    throw new RangeError('no positive external pressure stops the gas at that volume ratio');
  }
  return (state.pressure * f) / denominator;
}

/* ------------------------------------------------------------------ adiabatic staircases */

export interface StaircaseResult {
  steps: ProcessResult[];
  end: EquilibriumState;
  totalWorkOnGas: number;
  externalPressures: number[];
}

/**
 * `nSteps` genuine spontaneous irreversible adiabatic steps from `start.volume` to `vEnd`, where
 * step k moves from V_{k-1} to V_k (linearly spaced) against the constant external pressure
 * `externalPressureForEquilibriumAt(cur, V_k / V_{k-1})` so the piston comes to rest in mechanical
 * equilibrium at V_k.
 *
 * For an expansion, each step pushes against the lower final pressure of that step (doing less work
 * than the quasistatic adiabat), so T_end approaches T_ad from ABOVE at O(1 / nSteps).
 */
export function adiabaticStaircase(start: EquilibriumState, vEnd: number, nSteps: number): StaircaseResult {
  if (!Number.isInteger(nSteps) || nSteps < 1) throw new RangeError('nSteps must be a positive integer');
  if (!(vEnd > 0)) throw new RangeError('final volume must be positive');
  const volumes = linspace(start.volume, vEnd, nSteps + 1);
  const steps: ProcessResult[] = [];
  const externalPressures: number[] = [];
  let totalWorkOnGas = 0;
  let cur = start;
  for (let k = 1; k <= nSteps; k++) {
    const vNext = volumes[k];
    const pExt = externalPressureForEquilibriumAt(cur, vNext / cur.volume);
    const res = adiabaticAgainstConstantPressure(cur, pExt);
    steps.push(res);
    externalPressures.push(pExt);
    totalWorkOnGas += res.workOnGas;
    cur = res.end;
  }
  return { steps, end: cur, totalWorkOnGas, externalPressures };
}

/**
 * Explicit-Euler staircase matching ThermoLab's `test_convergence.py`: each step uses
 * `againstConstantExternalPressure(cur, cur.pressure, V_k)` — fixing P_ext to the gas's pressure at
 * the START of the step rather than the equilibrium pressure at the end.
 *
 * For an expansion this over-extracts work (P_ext = P_{k-1} > P_ad(V)), so T_end approaches T_ad
 * from BELOW at O(1 / nSteps) (e.g. 100 K at n = 1 for doubling a 300 K monatomic gas).
 */
export function eulerAdiabaticStaircase(start: EquilibriumState, vEnd: number, nSteps: number): StaircaseResult {
  if (!Number.isInteger(nSteps) || nSteps < 1) throw new RangeError('nSteps must be a positive integer');
  if (!(vEnd > 0)) throw new RangeError('final volume must be positive');
  const volumes = linspace(start.volume, vEnd, nSteps + 1);
  const steps: ProcessResult[] = [];
  const externalPressures: number[] = [];
  let totalWorkOnGas = 0;
  let cur = start;
  for (let k = 1; k <= nSteps; k++) {
    const vNext = volumes[k];
    const pExt = cur.pressure;
    const res = againstConstantExternalPressure(cur, pExt, vNext);
    steps.push(res);
    externalPressures.push(pExt);
    totalWorkOnGas += res.workOnGas;
    cur = res.end;
  }
  return { steps, end: cur, totalWorkOnGas, externalPressures };
}

/* ------------------------------------------------------------------ microscopic free expansion */

/**
 * Free expansion one level down: widen the 2D box along `axis` by `factor` (> 1) and touch nothing
 * else. Every particle position and velocity is copied untouched, so the kinetic energy — hence the
 * kinetic temperature — is identically unchanged while the gas spreads into the widened box under
 * `kinetics.simulate`.
 */
export function freeExpansionMicrostate(gas: Gas, factor: number, axis: 'x' | 'y' = 'x'): Gas {
  if (!(factor > 1)) throw new RangeError('a free expansion must enlarge the box');
  if (axis !== 'x' && axis !== 'y') throw new RangeError("axis must be 'x' or 'y'");
  const out = cloneGas(gas);
  if (axis === 'x') {
    out.lx *= factor;
  } else {
    out.ly *= factor;
  }
  return out;
}
