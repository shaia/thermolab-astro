/**
 * Heat engines, refrigerators, and the bound the second law puts on both. A self-contained
 * TypeScript port of `thermolab.engines` (with its own ideal-gas state and stroke primitives,
 * depending only on `./paths` and `./kinetics`), plus irreversible single-reservoir Clausius
 * loops and entropy-generation helpers for Module 07.
 * Tests: tests/physics/engines.test.ts.
 *
 * WHERE THE WORK CONVENTION FLIPS — AND THE ONLY PLACE IT DOES
 *   The project convention is dU = δQ + δW_on: work done ON the gas is positive, so a gas that
 *   expands does negative work. Engines are rated by the work they *deliver*, and an efficiency
 *   with a negative numerator would be unreadable. This module converts only by negating once, in
 *   `CycleResult.workOutput` — and, for the sampled loop area, through `paths.workBySystem`. Every
 *   other number here, including every `StrokeProcess` in `strokes` and every heat, carries the
 *   project sign. Read an efficiency off `workOutput`; read physics off the strokes.
 *
 * MODEL SPECIFICATION
 *   System:        a fixed amount of ideal gas (N particles, f quadratic degrees of freedom) taken
 *                  around a closed loop between heat reservoirs at fixed temperatures
 *   Dynamics:      quasistatic strokes (isothermal, adiabatic, isochoric) joined into a closed
 *                  curve in the P–V plane, plus irreversible strokes known only by their endpoints
 *                  (free expansion); the reservoir a stroke exchanges heat with is recorded
 *                  separately from the gas's own temperature, which lets the two differ
 *   Boundary:      a frictionless piston, and a wall switched between diathermal (touching one
 *                  named reservoir) and adiabatic
 *   Ensemble:      not applicable (macroscopic thermodynamics)
 *   Ignored:       friction, piston mass, gas non-ideality, heat leaking through adiabatic strokes,
 *                  stroke duration, and work spent switching reservoirs
 *   Valid when:    every quasistatic stroke is slow compared with the gas's relaxation time, every
 *                  irreversible stroke starts and ends in equilibrium, and each reservoir is large
 *                  enough that exchanging heat leaves its temperature unchanged
 *   Failure modes: finite-rate operation (approaches Curzon–Ahlborn); regenerators (Stirling with
 *                  internal heat storage); working substances near condensation
 */

import {
  adiabaticPath,
  adiabaticPressure,
  adiabaticWorkOnGas,
  isochoricPath,
  isothermalPath,
  isothermalWorkOnGas,
  K_B,
  N_A,
  PvPath,
  R_GAS,
  workBySystem,
} from './paths';

export { K_B, N_A, R_GAS };

/**
 * Relative closure tolerance for `CycleResult`. Cycles are built by composing closed forms, so the
 * loop must return to its starting state (both internal energy AND volume) to within rounding of
 * those forms. A fractional bound avoids the absolute-tolerance trap at microscopic (~1e-18 J)
 * energies.
 */
export const CLOSURE_TOLERANCE = 1e-9;

/* ------------------------------------------------------------------ heat capacities & closed-form bounds */

function checkReservoirs(tHot: number, tCold: number): void {
  if (!(tCold > 0) || !Number.isFinite(tCold)) {
    throw new RangeError('a reservoir temperature must be positive (absolute scale)');
  }
  if (!(tHot > tCold) || !Number.isFinite(tHot)) {
    throw new RangeError(`need tHot > tCold, got tHot=${tHot}, tCold=${tCold}`);
  }
}

/** Heat capacity ratio γ = C_P / C_V = (f + 2) / f: 5/3 monatomic, 7/5 diatomic. */
export function gammaFromDof(degreesOfFreedom = 3): number {
  if (!(degreesOfFreedom >= 1) || !Number.isFinite(degreesOfFreedom)) {
    throw new RangeError('a particle needs at least one quadratic degree of freedom');
  }
  return (degreesOfFreedom + 2) / degreesOfFreedom;
}

/** Constant-volume heat capacity C_V = (f/2) N k_B. */
export function heatCapacityConstantVolume(nParticles: number, degreesOfFreedom = 3): number {
  if (!(nParticles >= 1) || !Number.isFinite(nParticles)) {
    throw new RangeError('nParticles must be at least 1');
  }
  if (!(degreesOfFreedom >= 1) || !Number.isFinite(degreesOfFreedom)) {
    throw new RangeError('a particle needs at least one quadratic degree of freedom');
  }
  return 0.5 * degreesOfFreedom * nParticles * K_B;
}

/**
 * η_C = 1 − T_c / T_h: the maximum work any heat engine between two reservoirs can deliver per
 * unit of heat absorbed. Reached only by a reversible engine (zero power).
 */
export function carnotEfficiency(tHot: number, tCold: number): number {
  checkReservoirs(tHot, tCold);
  return 1 - tCold / tHot;
}

/** Best possible refrigerator COP: heat removed from the cold side per unit work in, T_c / (T_h − T_c). */
export function copRefrigerator(tHot: number, tCold: number): number {
  checkReservoirs(tHot, tCold);
  return tCold / (tHot - tCold);
}

/** Best possible heat-pump COP: heat delivered to the hot side per unit work in, T_h / (T_h − T_c) = COP_fridge + 1. */
export function copHeatPump(tHot: number, tCold: number): number {
  checkReservoirs(tHot, tCold);
  return tHot / (tHot - tCold);
}

/** η_CA = 1 − √(T_c / T_h): efficiency of an endoreversible engine operated at maximum power. */
export function curzonAhlbornEfficiency(tHot: number, tCold: number): number {
  checkReservoirs(tHot, tCold);
  return 1 - Math.sqrt(tCold / tHot);
}

/** η_Otto = 1 − r^(1 − γ) for the idealised air-standard Otto cycle. */
export function ottoEfficiency(compressionRatio: number, gamma: number): number {
  if (!(compressionRatio > 1) || !Number.isFinite(compressionRatio)) {
    throw new RangeError('compression ratio must exceed 1');
  }
  if (!(gamma > 1) || !Number.isFinite(gamma)) {
    throw new RangeError('gamma must exceed 1');
  }
  return 1 - compressionRatio ** (1 - gamma);
}

/** Logarithmic mean temperature (T_2 − T_1) / ln(T_2 / T_1), reducing to T_1 when T_1 = T_2. */
export function logMeanTemperature(tStart: number, tEnd: number): number {
  if (!(tStart > 0) || !(tEnd > 0) || !Number.isFinite(tStart) || !Number.isFinite(tEnd)) {
    throw new RangeError('temperatures must be positive');
  }
  if (Math.abs(tEnd - tStart) <= 1e-12 * Math.max(tStart, tEnd)) {
    return 0.5 * (tStart + tEnd);
  }
  return (tEnd - tStart) / Math.log(tEnd / tStart);
}

/* ------------------------------------------------------------------ ideal-gas states & strokes */

/**
 * An equilibrium state of an ideal gas: the only kind of state a thermodynamic stroke may start or
 * end in. Irreversible strokes connect two `EngineState`s without passing through equilibrium
 * states in between.
 */
export class EngineState {
  readonly nParticles: number;
  readonly pressure: number;
  readonly volume: number;
  readonly degreesOfFreedom: number;

  constructor(nParticles: number, pressure: number, volume: number, degreesOfFreedom = 3) {
    if (!(nParticles >= 1) || !(pressure > 0) || !(volume > 0)) {
      throw new RangeError('an equilibrium state needs N >= 1 and positive P and V');
    }
    if (!(degreesOfFreedom >= 1) || !Number.isFinite(degreesOfFreedom)) {
      throw new RangeError('a particle needs at least one quadratic degree of freedom');
    }
    this.nParticles = nParticles;
    this.pressure = pressure;
    this.volume = volume;
    this.degreesOfFreedom = degreesOfFreedom;
  }

  static fromTemperature(
    nParticles: number,
    temperature: number,
    volume: number,
    degreesOfFreedom = 3,
  ): EngineState {
    if (!(temperature > 0) || !Number.isFinite(temperature)) {
      throw new RangeError('temperature must be positive');
    }
    if (!(volume > 0) || !Number.isFinite(volume)) {
      throw new RangeError('volume must be positive');
    }
    return new EngineState(
      nParticles,
      (nParticles * K_B * temperature) / volume,
      volume,
      degreesOfFreedom,
    );
  }

  /** T = P V / (N k_B). */
  get temperature(): number {
    return (this.pressure * this.volume) / (this.nParticles * K_B);
  }

  /** U = (f/2) N k_B T = (f/2) P V — a function of the state alone. */
  get internalEnergy(): number {
    return 0.5 * this.degreesOfFreedom * this.pressure * this.volume;
  }

  /** γ = (f + 2) / f. */
  get gamma(): number {
    return gammaFromDof(this.degreesOfFreedom);
  }
}

/**
 * One thermodynamic process, start to finish: endpoints, work done ON the gas, heat INTO the gas,
 * whether it was quasistatic, and (if quasistatic) its sampled curve in the P–V plane.
 */
export class StrokeProcess {
  readonly label: string;
  readonly start: EngineState;
  readonly end: EngineState;
  readonly workOnGas: number;
  readonly heat: number;
  readonly quasistatic: boolean;
  readonly path: PvPath | null;

  constructor(
    label: string,
    start: EngineState,
    end: EngineState,
    workOnGas: number,
    heat: number,
    quasistatic: boolean,
    path: PvPath | null = null,
  ) {
    this.label = label;
    this.start = start;
    this.end = end;
    this.workOnGas = workOnGas;
    this.heat = heat;
    this.quasistatic = quasistatic;
    this.path = path;
  }

  get internalEnergyChange(): number {
    return this.end.internalEnergy - this.start.internalEnergy;
  }

  get temperatureChange(): number {
    return this.end.temperature - this.start.temperature;
  }

  /** Q + W_on − ΔU, which vanishes to machine precision when the first law is satisfied. */
  get firstLawResidual(): number {
    return this.heat + this.workOnGas - this.internalEnergyChange;
  }

  /**
   * The sampled P–V curve for a quasistatic stroke. Throws for an irreversible stroke rather than
   * quietly returning `null`, because an irreversible process has no curve in the P–V plane.
   */
  get quasistaticPath(): PvPath {
    if (this.path === null) {
      throw new RangeError(
        `${JSON.stringify(this.label)} is not quasistatic: it has no curve in the P-V plane, because the gas has no single pressure while it runs`,
      );
    }
    return this.path;
  }
}

/** Quasistatic isothermal stroke: ΔU = 0, W_on = −N k_B T ln(V_2/V_1), Q = −W_on. */
export function isothermalStroke(state: EngineState, vEnd: number, nPoints = 257): StrokeProcess {
  const temperature = state.temperature;
  const end = EngineState.fromTemperature(
    state.nParticles,
    temperature,
    vEnd,
    state.degreesOfFreedom,
  );
  const work = isothermalWorkOnGas(state.nParticles, temperature, state.volume, vEnd);
  const heat = state.nParticles * K_B * temperature * Math.log(vEnd / state.volume);
  const path = isothermalPath(state.nParticles, temperature, state.volume, vEnd, nPoints, 'isothermal');
  return new StrokeProcess('isothermal', state, end, work, heat, true, path);
}

/** Quasistatic adiabatic stroke: Q = 0, P V^γ = const, W_on = (P_2 V_2 − P_1 V_1) / (γ − 1). */
export function adiabaticStroke(state: EngineState, vEnd: number, nPoints = 257): StrokeProcess {
  const gamma = state.gamma;
  const pEnd = adiabaticPressure(vEnd, state.pressure, state.volume, gamma);
  const end = new EngineState(state.nParticles, pEnd, vEnd, state.degreesOfFreedom);
  const work = adiabaticWorkOnGas(state.pressure, state.volume, pEnd, vEnd, gamma);
  const path = adiabaticPath(state.pressure, state.volume, vEnd, gamma, nPoints, 'adiabatic');
  return new StrokeProcess('adiabatic', state, end, work, 0, true, path);
}

/** Quasistatic isochoric stroke: W_on = 0, Q = ΔU = C_V ΔT. */
export function isochoricStroke(state: EngineState, pEnd: number, nPoints = 2): StrokeProcess {
  const end = new EngineState(state.nParticles, pEnd, state.volume, state.degreesOfFreedom);
  const capacity = heatCapacityConstantVolume(state.nParticles, state.degreesOfFreedom);
  const heat = capacity * (end.temperature - state.temperature);
  const path = isochoricPath(state.volume, state.pressure, pEnd, nPoints, 'isochoric');
  return new StrokeProcess('isochoric', state, end, 0, heat, true, path);
}

/** Irreversible free expansion into vacuum: Q = 0, W_on = 0, ΔT = 0, no P–V path. */
export function freeExpansionStroke(state: EngineState, vEnd: number): StrokeProcess {
  if (!(vEnd > state.volume) || !Number.isFinite(vEnd)) {
    throw new RangeError('a free expansion must increase the volume');
  }
  const end = EngineState.fromTemperature(
    state.nParticles,
    state.temperature,
    vEnd,
    state.degreesOfFreedom,
  );
  return new StrokeProcess('free expansion', state, end, 0, 0, false, null);
}

/** Run one quasistatic stroke backwards: swap endpoints, negate heat and work, reverse the path. */
export function reverseStrokeProcess(process: StrokeProcess): StrokeProcess {
  if (!process.quasistatic) {
    throw new RangeError(
      `${JSON.stringify(process.label)} is not quasistatic, so it cannot be run backwards: it has no intermediate states to retrace`,
    );
  }
  const path = process.quasistaticPath;
  const revVolumes = Float64Array.from(path.volumes).reverse();
  const revPressures = Float64Array.from(path.pressures).reverse();
  return new StrokeProcess(
    `${process.label} (reversed)`,
    process.end,
    process.start,
    process.workOnGas === 0 ? 0 : -process.workOnGas,
    process.heat === 0 ? 0 : -process.heat,
    true,
    new PvPath(revVolumes, revPressures, `${path.label} (reversed)`),
  );
}

/**
 * ΔS of the ideal gas across one stroke: N k_B ln(V_2/V_1) + C_V ln(T_2/T_1).
 * A state function, so valid for any stroke whose endpoints are equilibrium states — irreversible
 * strokes included.
 */
export function entropyChangeOfGas(process: StrokeProcess): number {
  const { start, end } = process;
  const capacity = heatCapacityConstantVolume(start.nParticles, start.degreesOfFreedom);
  return (
    start.nParticles * K_B * Math.log(end.volume / start.volume) +
    capacity * Math.log(end.temperature / start.temperature)
  );
}

/* ------------------------------------------------------------------ cycles: strokes + reservoirs */

/**
 * One stroke paired with the temperature of the reservoir it exchanged heat with.
 * `reservoirTemperature === null` means no single reservoir temperature applies (either an
 * adiabatic stroke with Q = 0, or a stroke like isochoric heating where the gas's temperature
 * changes continuously while absorbing heat).
 */
export class Stroke {
  readonly process: StrokeProcess;
  readonly reservoirTemperature: number | null;

  constructor(process: StrokeProcess, reservoirTemperature: number | null = null) {
    if (
      reservoirTemperature !== null &&
      (!(reservoirTemperature > 0) || !Number.isFinite(reservoirTemperature))
    ) {
      throw new RangeError('a reservoir temperature must be positive (absolute scale)');
    }
    this.process = process;
    this.reservoirTemperature = reservoirTemperature;
  }
}

function statesMatch(a: EngineState, b: EngineState): boolean {
  if (a.nParticles !== b.nParticles || a.degreesOfFreedom !== b.degreesOfFreedom) {
    return false;
  }
  const uScale = Math.abs(a.internalEnergy);
  const vScale = Math.abs(a.volume);
  const uOk = Math.abs(b.internalEnergy - a.internalEnergy) <= CLOSURE_TOLERANCE * uScale;
  const vOk = Math.abs(b.volume - a.volume) <= CLOSURE_TOLERANCE * vScale;
  return uOk && vOk;
}

/**
 * A closed loop of strokes between two temperatures `tHot > tCold`: an engine if it delivers work
 * (`workOutput > 0`), a refrigerator or heat pump if it consumes work (`workOutput < 0`).
 *
 * Refuses any sequence whose endpoints do not close on BOTH `internalEnergy` AND `volume` within
 * relative tolerance `CLOSURE_TOLERANCE`, as well as any broken intermediate junction.
 */
export class CycleResult {
  readonly label: string;
  readonly strokes: readonly Stroke[];
  readonly tHot: number;
  readonly tCold: number;

  constructor(label: string, strokes: readonly Stroke[], tHot: number, tCold: number) {
    if (strokes.length < 2) {
      throw new RangeError('a cycle needs at least two strokes');
    }
    checkReservoirs(tHot, tCold);

    for (let i = 0; i < strokes.length - 1; i++) {
      const prevEnd = strokes[i].process.end;
      const nextStart = strokes[i + 1].process.start;
      if (!statesMatch(prevEnd, nextStart)) {
        throw new RangeError(
          `${JSON.stringify(label)} has disconnected strokes between index ${i} and ${i + 1}: ` +
            `(T=${prevEnd.temperature.toPrecision(6)} K, V=${prevEnd.volume.toPrecision(6)} m^3) vs ` +
            `(T=${nextStart.temperature.toPrecision(6)} K, V=${nextStart.volume.toPrecision(6)} m^3)`,
        );
      }
    }

    const start = strokes[0].process.start;
    const end = strokes[strokes.length - 1].process.end;
    if (!statesMatch(start, end)) {
      throw new RangeError(
        `${JSON.stringify(label)} does not close: it ends at T=${end.temperature.toPrecision(6)} K, ` +
          `V=${end.volume.toPrecision(6)} m^3, having started at T=${start.temperature.toPrecision(6)} K, ` +
          `V=${start.volume.toPrecision(6)} m^3`,
      );
    }

    this.label = label;
    this.strokes = Object.freeze([...strokes]);
    this.tHot = tHot;
    this.tCold = tCold;
  }

  /** Sum of δW_on around the loop, in the project convention. Negative for an engine. */
  get netWorkOnGas(): number {
    let total = 0;
    for (const stroke of this.strokes) total += stroke.process.workOnGas;
    return total;
  }

  /**
   * The work the machine DELIVERS: −netWorkOnGas.
   * This single negation is the conversion from the project's W_on convention to engine work
   * output. Positive for an engine, negative for a driven refrigerator / heat pump.
   */
  get workOutput(): number {
    const w = this.netWorkOnGas;
    return w === 0 ? 0 : -w;
  }

  /** Total heat taken IN from the reservoirs (sum of positive-heat strokes). */
  get heatAbsorbed(): number {
    let total = 0;
    for (const stroke of this.strokes) {
      if (stroke.process.heat > 0) total += stroke.process.heat;
    }
    return total;
  }

  /** Total heat rejected to the reservoirs, as a positive magnitude. */
  get heatRejected(): number {
    let total = 0;
    for (const stroke of this.strokes) {
      if (stroke.process.heat < 0) total -= stroke.process.heat;
    }
    return total;
  }

  /** Work delivered per unit heat absorbed. Meaningful only when `workOutput > 0`. */
  get efficiency(): number {
    if (this.workOutput <= 0) {
      throw new RangeError(
        `${JSON.stringify(this.label)} consumes work rather than delivering it — it is a refrigerator or heat pump; ask for a coefficient of performance instead`,
      );
    }
    return this.workOutput / this.heatAbsorbed;
  }

  /** Heat lifted from the cold side per unit work put in. Meaningful only when `workOutput < 0`. */
  get coefficientOfPerformance(): number {
    if (this.workOutput >= 0) {
      throw new RangeError(
        `${JSON.stringify(this.label)} delivers work rather than consuming it — it is an engine; ask for an efficiency instead`,
      );
    }
    return this.heatAbsorbed / -this.workOutput;
  }

  /**
   * The Clausius loop sum ∮ δQ / T_reservoir. Zero if reversible, negative if irreversible.
   * Throws if any stroke with non-zero heat has `reservoirTemperature === null`.
   */
  get clausiusSum(): number {
    let total = 0;
    for (const stroke of this.strokes) {
      if (stroke.process.heat === 0) continue;
      if (stroke.reservoirTemperature === null) {
        throw new RangeError(
          `stroke ${JSON.stringify(stroke.process.label)} names no reservoir, so the loop integral of δQ/T is not defined for ${JSON.stringify(this.label)}`,
        );
      }
      total += stroke.process.heat / stroke.reservoirTemperature;
    }
    return total;
  }

  /** ΔS of the universe over one cycle: S_gen = −∮ δQ / T_reservoir ≥ 0. */
  get entropyProduced(): number {
    const c = this.clausiusSum;
    return c === 0 ? 0 : -c;
  }

  /**
   * Reference entropy scale Q_absorbed / T_hot for judging numerical residuals in `entropyProduced`.
   * Note: for a driven reversed cycle `heatAbsorbed` is Q_c rather than Q_h, making this an
   * order-of-magnitude tolerance scale.
   */
  get entropyScale(): number {
    return this.heatAbsorbed / this.tHot;
  }

  /** The Carnot efficiency bound permitted by this cycle's reservoirs, 1 − T_c / T_h. */
  get carnotBound(): number {
    return carnotEfficiency(this.tHot, this.tCold);
  }

  /**
   * Enclosed area in the P–V plane integrated from the sampled strokes via trapezoid quadrature
   * (`workBySystem`). Converges to `workOutput` at O(h²) as `nPoints` increases; throws if any
   * stroke is irreversible.
   */
  get enclosedArea(): number {
    let total = 0;
    for (const stroke of this.strokes) {
      const path = stroke.process.quasistaticPath;
      total += workBySystem(path.volumes, path.pressures);
    }
    return total;
  }

  /** ΔU around the loop (from start of first stroke to end of last stroke), which must vanish. */
  get internalEnergyDrift(): number {
    return (
      this.strokes[this.strokes.length - 1].process.end.internalEnergy -
      this.strokes[0].process.start.internalEnergy
    );
  }

  /** Q_net + W_on,net − ΔU around the loop: zero to machine precision when bookkeeping is sound. */
  get firstLawResidual(): number {
    let heat = 0;
    for (const stroke of this.strokes) heat += stroke.process.heat;
    return heat + this.netWorkOnGas - this.internalEnergyDrift;
  }

  /**
   * Lost work relative to a reversible engine taking the same heat Q_h between T_h and T_c:
   * W_lost = Q_h η_C − W_out. By the Gouy–Stodola theorem, W_lost = T_c S_gen for every
   * two-reservoir heat engine. Meaningful only when `workOutput > 0` and every heat-exchanging
   * stroke names a reservoir.
   */
  get lostWork(): number {
    if (this.workOutput <= 0) {
      throw new RangeError(
        `${JSON.stringify(this.label)} consumes work rather than delivering it — it is a refrigerator or heat pump; lostWork applies to heat engines`,
      );
    }
    // Refuses cycles such as Otto whose non-zero heat strokes have no single reservoir temperature.
    void this.clausiusSum;
    return this.heatAbsorbed * this.carnotBound - this.workOutput;
  }
}

/* ------------------------------------------------------------------ cycle constructors */

/**
 * The reversible two-reservoir Carnot engine: hot isotherm, adiabatic expansion, cold isotherm,
 * adiabatic compression. Both adiabats stretch volume by (T_h / T_c)^(1 / (γ − 1)), forcing both
 * isotherms to share the same volume ratio so the logarithms cancel in Q_c / Q_h = T_c / T_h.
 */
export function carnotCycle(
  nParticles: number,
  tHot: number,
  tCold: number,
  vStart: number,
  expansionRatio: number,
  degreesOfFreedom = 3,
  nPoints = 257,
): CycleResult {
  checkReservoirs(tHot, tCold);
  if (!(expansionRatio > 1) || !Number.isFinite(expansionRatio)) {
    throw new RangeError('the hot isotherm must expand: expansionRatio > 1');
  }
  const gamma = gammaFromDof(degreesOfFreedom);
  const state1 = EngineState.fromTemperature(nParticles, tHot, vStart, degreesOfFreedom);
  const v2 = vStart * expansionRatio;
  const stretch = (tHot / tCold) ** (1 / (gamma - 1));

  const hotIsotherm = isothermalStroke(state1, v2, nPoints);
  const expansion = adiabaticStroke(hotIsotherm.end, v2 * stretch, nPoints);
  const coldIsotherm = isothermalStroke(expansion.end, vStart * stretch, nPoints);
  const compression = adiabaticStroke(coldIsotherm.end, vStart, nPoints);

  return new CycleResult(
    'Carnot',
    [
      new Stroke(hotIsotherm, tHot),
      new Stroke(expansion),
      new Stroke(coldIsotherm, tCold),
      new Stroke(compression),
    ],
    tHot,
    tCold,
  );
}

/**
 * Endoreversible engine: an internally reversible Carnot gas operating between `tHot − hotGap`
 * and `tCold + coldGap`, exchanging heat with outer reservoirs at `tHot` and `tCold`. All
 * irreversibility sits in the two finite-temperature-difference heat transfers.
 */
export function endoreversibleCycle(
  nParticles: number,
  tHot: number,
  tCold: number,
  vStart: number,
  expansionRatio: number,
  hotGap: number,
  coldGap: number,
  degreesOfFreedom = 3,
  nPoints = 257,
): CycleResult {
  checkReservoirs(tHot, tCold);
  if (!(hotGap >= 0) || !(coldGap >= 0) || !Number.isFinite(hotGap) || !Number.isFinite(coldGap)) {
    throw new RangeError('temperature gaps cannot be negative');
  }
  const workingHot = tHot - hotGap;
  const workingCold = tCold + coldGap;
  if (!(workingHot > workingCold)) {
    throw new RangeError(
      `the gaps have closed the span: the gas would run between ${workingHot.toPrecision(6)} K and ${workingCold.toPrecision(6)} K, which is no engine at all`,
    );
  }

  const inner = carnotCycle(
    nParticles,
    workingHot,
    workingCold,
    vStart,
    expansionRatio,
    degreesOfFreedom,
    nPoints,
  );
  const [hotIsotherm, expansion, coldIsotherm, compression] = inner.strokes;
  return new CycleResult(
    'endoreversible',
    [
      new Stroke(hotIsotherm.process, tHot),
      new Stroke(expansion.process),
      new Stroke(coldIsotherm.process, tCold),
      new Stroke(compression.process),
    ],
    tHot,
    tCold,
  );
}

/**
 * Idealised Otto cycle: adiabatic compression, isochoric ignition, adiabatic power stroke,
 * isochoric exhaust. Defaults to f = 5 (diatomic air, γ = 7/5). Because the two heat-transfer
 * strokes occur while the gas temperature changes, no single reservoir temperature applies and
 * `clausiusSum` intentionally throws.
 */
export function ottoCycle(
  nParticles: number,
  tIntake: number,
  vMax: number,
  compressionRatio: number,
  heatInput: number,
  degreesOfFreedom = 5,
  nPoints = 257,
): CycleResult {
  if (!(compressionRatio > 1) || !Number.isFinite(compressionRatio)) {
    throw new RangeError('compression ratio must exceed 1');
  }
  if (!(heatInput > 0) || !Number.isFinite(heatInput)) {
    throw new RangeError('an engine needs heat put in: heatInput > 0');
  }

  const state1 = EngineState.fromTemperature(nParticles, tIntake, vMax, degreesOfFreedom);
  const vMin = vMax / compressionRatio;
  const capacity = heatCapacityConstantVolume(nParticles, degreesOfFreedom);

  const compression = adiabaticStroke(state1, vMin, nPoints);
  const ignitedTemperature = compression.end.temperature + heatInput / capacity;
  const ignition = isochoricStroke(
    compression.end,
    (nParticles * K_B * ignitedTemperature) / vMin,
    nPoints,
  );
  const power = adiabaticStroke(ignition.end, vMax, nPoints);
  const exhaust = isochoricStroke(power.end, state1.pressure, nPoints);

  return new CycleResult(
    'Otto',
    [
      new Stroke(compression),
      new Stroke(ignition),
      new Stroke(power),
      new Stroke(exhaust),
    ],
    ignition.end.temperature,
    state1.temperature,
  );
}

/**
 * Reversed Carnot cycle (ideal refrigerator / heat pump): every stroke of `carnotCycle` run in
 * reverse, lifting heat from `tCold` to `tHot` at the cost of work input.
 */
export function reversedCarnotCycle(
  nParticles: number,
  tHot: number,
  tCold: number,
  vStart: number,
  expansionRatio: number,
  degreesOfFreedom = 3,
  nPoints = 257,
): CycleResult {
  const forward = carnotCycle(
    nParticles,
    tHot,
    tCold,
    vStart,
    expansionRatio,
    degreesOfFreedom,
    nPoints,
  );
  const reversedStrokes = [...forward.strokes]
    .reverse()
    .map((stroke) => new Stroke(reverseStrokeProcess(stroke.process), stroke.reservoirTemperature));

  return new CycleResult('reversed Carnot', reversedStrokes, tHot, tCold);
}

export interface FreeExpansionReturnCycle {
  readonly label: string;
  readonly temperature: number;
  readonly strokes: readonly [Stroke, Stroke];
  /** ΔS_gas across the irreversible free expansion: +N k_B ln(r) */
  readonly gasEntropyFree: number;
  /** ΔS_gas across the reversible isothermal return: −N k_B ln(r) */
  readonly gasEntropyReturn: number;
  /** Total ΔS_gas around the closed loop (vanishes to machine precision) */
  readonly gasEntropyLoop: number;
  /** Clausius loop sum ∮ δQ / T_res = −N k_B ln(r) < 0 */
  readonly clausiusSum: number;
  /** Universe entropy produced S_gen = −∮ δQ / T_res = +N k_B ln(r) > 0 */
  readonly entropyProduced: number;
  /** Gouy–Stodola lost work W_lost = T S_gen = +N k_B T ln(r) */
  readonly lostWork: number;
  /** Net work done ON the gas around the loop: +N k_B T ln(r) > 0 */
  readonly workOnGasNet: number;
  /** Net heat absorbed by the gas around the loop: −N k_B T ln(r) < 0 */
  readonly heatNet: number;
  /** Q_net + W_on,net − ΔU around the loop (vanishes to machine precision) */
  readonly firstLawResidual: number;
}

/**
 * Single-reservoir irreversible Clausius cycle: an insulated free expansion V_1 → r V_1
 * (Q = 0, W_on = 0, irreversible, no P–V path) followed by a reversible isothermal compression
 * back to V_1 in contact with a reservoir at temperature T (Q = −N k_B T ln r).
 *
 * Kept separate from `CycleResult` so `CycleResult` preserves the strict two-reservoir invariant
 * `tHot > tCold`.
 */
export function freeExpansionReturnCycle(
  nParticles: number,
  temperature: number,
  vStart: number,
  expansionRatio: number,
  degreesOfFreedom = 3,
  nPoints = 257,
): FreeExpansionReturnCycle {
  if (!(temperature > 0) || !Number.isFinite(temperature)) {
    throw new RangeError('reservoir temperature must be positive (absolute scale)');
  }
  if (!(expansionRatio > 1) || !Number.isFinite(expansionRatio)) {
    throw new RangeError('expansionRatio must exceed 1');
  }

  const state1 = EngineState.fromTemperature(nParticles, temperature, vStart, degreesOfFreedom);
  const v2 = vStart * expansionRatio;

  const freeExp = freeExpansionStroke(state1, v2);
  const isoReturn = isothermalStroke(freeExp.end, vStart, nPoints);

  const strokes: readonly [Stroke, Stroke] = Object.freeze([
    new Stroke(freeExp, null),
    new Stroke(isoReturn, temperature),
  ]);

  const gasEntropyFree = entropyChangeOfGas(freeExp);
  const gasEntropyReturn = entropyChangeOfGas(isoReturn);
  const gasEntropyLoop = gasEntropyFree + gasEntropyReturn;
  const clausiusSum = isoReturn.heat / temperature;
  const entropyProduced = clausiusSum === 0 ? 0 : -clausiusSum;
  const workOnGasNet = freeExp.workOnGas + isoReturn.workOnGas;
  const heatNet = freeExp.heat + isoReturn.heat;
  // Single reservoir at T: Kelvin–Planck gives reversible max work output = 0, so
  // W_lost = 0 − W_out = W_on,net = T S_gen.
  const lostWork = workOnGasNet;
  const deltaU = isoReturn.end.internalEnergy - state1.internalEnergy;
  const firstLawResidual = heatNet + workOnGasNet - deltaU;

  return {
    label: 'free expansion + isothermal return',
    temperature,
    strokes,
    gasEntropyFree,
    gasEntropyReturn,
    gasEntropyLoop,
    clausiusSum,
    entropyProduced,
    lostWork,
    workOnGasNet,
    heatNet,
    firstLawResidual,
  };
}

/**
 * Randomly proportioned two-reservoir endoreversible engine drawn using a uniform [0, 1) source
 * (such as `uniform(seed)` from `./kinetics`). Used to verify the Carnot bound and Clausius
 * inequality empirically across an ensemble of engines.
 */
export function randomTwoReservoirEngine(
  rand: () => number,
  tHot: number,
  tCold: number,
  nParticles = 1000,
  degreesOfFreedom = 3,
): CycleResult {
  checkReservoirs(tHot, tCold);
  const span = tHot - tCold;
  const draw = (lo: number, hi: number) => lo + (hi - lo) * rand();
  return endoreversibleCycle(
    nParticles,
    tHot,
    tCold,
    draw(0.5e-3, 2.0e-3),
    draw(1.2, 4.0),
    draw(0.0, 0.3 * span),
    draw(0.0, 0.3 * span),
    degreesOfFreedom,
  );
}

/* ------------------------------------------------------------------ entropy & worked-example helpers */

export interface CoffeeCoolingStats {
  /** Heat transferred from the body to the room: C (T_start − T_room) */
  readonly heatToRoom: number;
  /** ΔS of the body: C ln(T_room / T_start) */
  readonly deltaSBody: number;
  /** ΔS of the constant-temperature room: C (T_start − T_room) / T_room */
  readonly deltaSRoom: number;
  /** Total entropy generated in the universe: ΔS_body + ΔS_room ≥ 0 */
  readonly entropyProduced: number;
  /** Gouy–Stodola lost work: T_room S_gen (maximum work a reversible engine could have extracted) */
  readonly lostWork: number;
}

/**
 * Entropy bookkeeping for a body of constant heat capacity C relaxing from `tStart` to a large
 * reservoir at `tRoom` (e.g. a cup of coffee cooling to room temperature).
 */
export function coffeeCoolingStats(
  heatCapacity: number,
  tStart: number,
  tRoom: number,
): CoffeeCoolingStats {
  if (!(heatCapacity > 0) || !Number.isFinite(heatCapacity)) {
    throw new RangeError('heatCapacity must be positive');
  }
  if (!(tStart > 0) || !(tRoom > 0) || !Number.isFinite(tStart) || !Number.isFinite(tRoom)) {
    throw new RangeError('temperatures must be positive');
  }
  const heatToRoom = heatCapacity * (tStart - tRoom);
  const deltaSBody = heatCapacity * Math.log(tRoom / tStart);
  const deltaSRoom = heatToRoom / tRoom;
  const entropyProduced = deltaSBody + deltaSRoom;
  const lostWork = tRoom * entropyProduced;
  return { heatToRoom, deltaSBody, deltaSRoom, entropyProduced, lostWork };
}

export interface TwoBodyEntropyResult {
  /** Equilibrium temperature after irreversible thermal contact: (C_1 T_1 + C_2 T_2) / (C_1 + C_2) */
  readonly tFinal: number;
  /** ΔS of body 1: C_1 ln(T_f / T_1) */
  readonly deltaS1: number;
  /** ΔS of body 2: C_2 ln(T_f / T_2) */
  readonly deltaS2: number;
  /** Total entropy generated: ΔS_1 + ΔS_2 ≥ 0 */
  readonly entropyProduced: number;
  /** Final temperature under reversible equilibration: T_1^{w_1} T_2^{w_2} */
  readonly tFinalReversible: number;
  /** Maximum work extractable by reversible equilibration: (C_1 + C_2)(T_f − T_{f,rev}) */
  readonly maxWork: number;
}

/**
 * Entropy produced when two isolated bodies of constant heat capacities (C_1, C_2) and initial
 * temperatures (T_1, T_2) equilibrate by direct thermal contact, alongside the reversible
 * geometric-mean final temperature and maximum extractable work.
 */
export function twoBodyEntropy(c1: number, t1: number, c2: number, t2: number): TwoBodyEntropyResult {
  if (!(c1 > 0) || !(c2 > 0) || !Number.isFinite(c1) || !Number.isFinite(c2)) {
    throw new RangeError('heat capacities must be positive');
  }
  if (!(t1 > 0) || !(t2 > 0) || !Number.isFinite(t1) || !Number.isFinite(t2)) {
    throw new RangeError('temperatures must be positive');
  }
  const cTotal = c1 + c2;
  const tFinal = (c1 * t1 + c2 * t2) / cTotal;
  const deltaS1 = c1 * Math.log(tFinal / t1);
  const deltaS2 = c2 * Math.log(tFinal / t2);
  const entropyProduced = deltaS1 + deltaS2;
  const tFinalReversible = t1 ** (c1 / cTotal) * t2 ** (c2 / cTotal);
  const maxWork = cTotal * (tFinal - tFinalReversible);
  return { tFinal, deltaS1, deltaS2, entropyProduced, tFinalReversible, maxWork };
}

export interface HeatLeakEntropyResult {
  /** ΔS of the hot reservoir: −Q / T_hot */
  readonly deltaSHot: number;
  /** ΔS of the cold reservoir: +Q / T_cold */
  readonly deltaSCold: number;
  /** Entropy generated by the direct leak: Q (1/T_cold − 1/T_hot) > 0 */
  readonly entropyProduced: number;
  /** Gouy–Stodola lost work: T_cold S_gen = Q (1 − T_cold / T_hot) */
  readonly lostWork: number;
}

/**
 * Entropy produced and work lost when heat Q > 0 leaks directly from a reservoir at `tHot` to a
 * reservoir at `tCold` without driving an engine.
 */
export function heatLeakEntropy(heat: number, tHot: number, tCold: number): HeatLeakEntropyResult {
  checkReservoirs(tHot, tCold);
  if (!(heat > 0) || !Number.isFinite(heat)) {
    throw new RangeError('leaked heat must be positive');
  }
  const deltaSHot = -heat / tHot;
  const deltaSCold = heat / tCold;
  const entropyProduced = deltaSHot + deltaSCold;
  const lostWork = tCold * entropyProduced;
  return { deltaSHot, deltaSCold, entropyProduced, lostWork };
}
