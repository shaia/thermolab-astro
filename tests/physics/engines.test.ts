import { describe, expect, it } from 'vitest';
import {
  adiabaticStroke,
  carnotCycle,
  carnotEfficiency,
  CLOSURE_TOLERANCE,
  coffeeCoolingStats,
  copHeatPump,
  copRefrigerator,
  curzonAhlbornEfficiency,
  CycleResult,
  endoreversibleCycle,
  EngineState,
  entropyChangeOfGas,
  freeExpansionReturnCycle,
  freeExpansionStroke,
  gammaFromDof,
  heatCapacityConstantVolume,
  heatLeakEntropy,
  isochoricStroke,
  isothermalStroke,
  K_B,
  logMeanTemperature,
  N_A,
  ottoCycle,
  ottoEfficiency,
  R_GAS,
  randomTwoReservoirEngine,
  reversedCarnotCycle,
  reverseStrokeProcess,
  Stroke,
  twoBodyEntropy,
} from '~/physics/engines';
import { uniform } from '~/physics/kinetics';
import * as paths from '~/physics/paths';

function fitSlope(xs: number[], ys: number[]): number {
  const n = xs.length;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    num += (xs[i] - mx) * (ys[i] - my);
    den += (xs[i] - mx) ** 2;
  }
  return num / den;
}

describe('heat engines, refrigerators, Clausius inequality, and entropy production', () => {
  it('re-exports K_B, N_A, R_GAS from paths and sets CLOSURE_TOLERANCE = 1e-9', () => {
    expect(K_B).toBe(paths.K_B);
    expect(N_A).toBe(paths.N_A);
    expect(R_GAS).toBe(paths.R_GAS);
    expect(CLOSURE_TOLERANCE).toBe(1e-9);
  });

  it('enforces closure on BOTH internalEnergy AND volume, refusing open isothermal loops', () => {
    const s1 = EngineState.fromTemperature(1000, 600, 1e-3, 3);
    const iso1 = isothermalStroke(s1, 2e-3);
    const iso2 = isothermalStroke(iso1.end, 3e-3);

    // Same internal energy (isothermal!), different volume: ThermoLab's U-only check missed this!
    expect(Math.abs(iso2.end.internalEnergy - s1.internalEnergy)).toBeLessThan(
      1e-14 * s1.internalEnergy,
    );
    expect(() => new CycleResult('open isotherm', [new Stroke(iso1, 600), new Stroke(iso2, 600)], 600, 300)).toThrow(
      RangeError,
    );

    // Same volume, different internal energy (open isochore): also refused
    const ch1 = isochoricStroke(s1, 1.5 * s1.pressure);
    const ch2 = isochoricStroke(ch1.end, 2.0 * s1.pressure);
    expect(() => new CycleResult('open isochore', [new Stroke(ch1), new Stroke(ch2)], 1200, 600)).toThrow(
      RangeError,
    );

    // Disconnected intermediate junction: refused
    const sOther = EngineState.fromTemperature(1000, 600, 2.5e-3, 3);
    const back = isothermalStroke(sOther, 1e-3);
    expect(() => new CycleResult('disconnected', [new Stroke(iso1, 600), new Stroke(back, 600)], 600, 300)).toThrow(
      RangeError,
    );

    // Fewer than 2 strokes or bad reservoirs: refused
    expect(() => new CycleResult('one stroke', [new Stroke(iso1, 600)], 600, 300)).toThrow(RangeError);
    expect(() => carnotCycle(1000, 300, 300, 1e-3, 2)).toThrow(RangeError);
    expect(() => carnotCycle(1000, 300, 600, 1e-3, 2)).toThrow(RangeError);
    expect(() => carnotCycle(1000, 600, 0, 1e-3, 2)).toThrow(RangeError);
    expect(() => carnotCycle(1000, 600, 300, 1e-3, 1)).toThrow(RangeError);

    // Properly closed two-stroke reversible loop (expand & compress along same isotherm) is accepted
    const revIso = isothermalStroke(iso1.end, 1e-3);
    const closedLoop = new CycleResult(
      'zero-area loop',
      [new Stroke(iso1, 600), new Stroke(revIso, 600)],
      600,
      300,
    );
    expect(Math.abs(closedLoop.workOutput)).toBeLessThan(1e-30);
    expect(Math.abs(closedLoop.internalEnergyDrift)).toBeLessThan(1e-30);
  });

  it('closes the first law (firstLawResidual ≈ 0) and energy loop on Carnot, reversed Carnot, endoreversible, and Otto cycles', () => {
    const carnot = carnotCycle(1000, 600, 300, 1e-3, 2.5, 3);
    const revCarnot = reversedCarnotCycle(1000, 600, 300, 1e-3, 2.5, 3);
    const endo = endoreversibleCycle(1000, 600, 300, 1e-3, 2.5, 25, 15, 3);
    const otto = ottoCycle(1000, 300, 1e-3, 8, 5e-18, 5);

    for (const cycle of [carnot, revCarnot, endo, otto]) {
      const energyScale = cycle.heatAbsorbed;
      expect(energyScale).toBeGreaterThan(0);
      expect(Math.abs(cycle.internalEnergyDrift)).toBeLessThan(1e-12 * energyScale);
      expect(Math.abs(cycle.firstLawResidual)).toBeLessThan(1e-12 * energyScale);
      expect(Math.abs(cycle.workOutput - (cycle.heatAbsorbed - cycle.heatRejected))).toBeLessThan(
        1e-12 * energyScale,
      );

      // Total ideal-gas entropy change around every closed loop vanishes
      const gasLoopEntropy = cycle.strokes.reduce(
        (sum, s) => sum + entropyChangeOfGas(s.process),
        0,
      );
      expect(Math.abs(gasLoopEntropy)).toBeLessThan(1e-12 * cycle.entropyScale);
    }
  });

  it('proves Carnot efficiency invariance across f ∈ {3, 5, 6}, expansionRatio ∈ [1.2, 8], N ∈ [10, 1e5] to 12 figures', () => {
    const tHot = 600;
    const tCold = 300;
    const exactBound = carnotEfficiency(tHot, tCold);
    expect(exactBound).toBe(0.5);

    for (const f of [3, 5, 6]) {
      for (const r of [1.2, 2.0, 4.5, 8.0]) {
        for (const n of [10, 1000, 1e5]) {
          const cycle = carnotCycle(n, tHot, tCold, 1e-3, r, f);
          expect(cycle.efficiency).toBeCloseTo(0.5, 12);
          expect(cycle.carnotBound).toBe(0.5);
          expect(Math.abs(cycle.entropyProduced)).toBeLessThan(1e-12 * cycle.entropyScale);
          expect(Math.abs(cycle.lostWork)).toBeLessThan(1e-12 * cycle.heatAbsorbed);
        }
      }
    }
  });

  it('converges enclosed P–V loop area to workOutput at O(h^2) while workOutput is invariant to nPoints', () => {
    const refinements = [17, 33, 65, 129, 257];
    const intervals = refinements.map((n) => n - 1);
    const cycles = refinements.map((n) => carnotCycle(1000, 600, 300, 1e-3, 3.0, 3, n));

    const referenceWork = cycles[0].workOutput;
    expect(referenceWork).toBeGreaterThan(0);

    // Closed-form workOutput must not move at all with nPoints
    for (const c of cycles) {
      expect(c.workOutput).toBe(referenceWork);
    }

    const errors = cycles.map((c) => paths.relativeError(c.enclosedArea, c.workOutput));
    // Strictly decreasing errors
    for (let i = 1; i < errors.length; i++) {
      expect(errors[i]).toBeLessThan(errors[i - 1]);
    }
    expect(errors[errors.length - 1]).toBeLessThan(2e-5);

    const slope = -fitSlope(
      intervals.map((m) => Math.log(m)),
      errors.map((e) => Math.log(e)),
    );
    expect(slope).toBeCloseTo(2.0, 2);
  });

  it('verifies reversed Carnot COP identity copHeatPump === copRefrigerator + 1 and exact T_c/(T_h − T_c)', () => {
    for (const [tHot, tCold] of [
      [600, 300],
      [500, 300],
      [300, 270],
      [310, 250],
    ]) {
      const copR = copRefrigerator(tHot, tCold);
      const copHP = copHeatPump(tHot, tCold);
      expect(copR).toBeCloseTo(tCold / (tHot - tCold), 14);
      expect(copHP).toBeCloseTo(copR + 1, 14);

      const fridge = reversedCarnotCycle(1000, tHot, tCold, 1e-3, 2.5, 3);
      expect(fridge.workOutput).toBeLessThan(0);
      expect(fridge.coefficientOfPerformance).toBeCloseTo(copR, 12);
      expect(fridge.heatRejected / -fridge.workOutput).toBeCloseTo(copHP, 12);
      expect(Math.abs(fridge.entropyProduced)).toBeLessThan(1e-12 * fridge.entropyScale);

      // Efficiency and lostWork getters refuse a refrigerator; COP getter refuses an engine
      expect(() => fridge.efficiency).toThrow(RangeError);
      expect(() => fridge.lostWork).toThrow(RangeError);
      const engine = carnotCycle(1000, tHot, tCold, 1e-3, 2.5, 3);
      expect(() => engine.coefficientOfPerformance).toThrow(RangeError);
    }
  });

  it('verifies endoreversible engine gaps, linear O(ΔT) small-gap S_gen scaling, and exact Gouy–Stodola W_lost = T_c S_gen', () => {
    const tHot = 600;
    const tCold = 300;

    // ΔT = 10 K -> η = 1 − 310/590 = 28/59 = 0.474576271186...
    const g10 = endoreversibleCycle(1000, tHot, tCold, 1e-3, 2.5, 10, 10, 3);
    expect(g10.efficiency).toBeCloseTo(28 / 59, 12);
    expect(g10.efficiency).toBeCloseTo(0.4746, 4);

    // ΔT = 100 K -> η = 1 − 400/500 = 0.2000, S_gen / (Q_h / T_h) = 0.6000
    const g100 = endoreversibleCycle(1000, tHot, tCold, 1e-3, 2.5, 100, 100, 3);
    expect(g100.efficiency).toBeCloseTo(0.2, 12);
    expect(g100.entropyProduced / g100.entropyScale).toBeCloseTo(0.6, 12);

    // Small-gap scaling: S_gen scales linearly as O(ΔT), with analytical coefficient (T_h + T_c)/(T_h T_c) = 0.005 / K
    const smallGaps = [0.2, 0.1, 0.05, 0.025, 0.0125];
    const scaledEntropy = smallGaps.map((dt) => {
      const c = endoreversibleCycle(1000, tHot, tCold, 1e-3, 2.5, dt, dt, 3);
      return c.entropyProduced / c.entropyScale;
    });
    const order = fitSlope(
      smallGaps.map((dt) => Math.log(dt)),
      scaledEntropy.map((s) => Math.log(s)),
    );
    expect(order).toBeCloseTo(1.0, 3);
    expect(scaledEntropy[scaledEntropy.length - 1] / smallGaps[smallGaps.length - 1]).toBeCloseTo(
      (tHot + tCold) / (tHot * tCold),
      5,
    );

    // Gouy–Stodola theorem W_lost = T_c S_gen holds to machine precision at every gap (symmetric and asymmetric)
    for (const [dh, dc] of [
      [0, 0],
      [0.1, 0.1],
      [10, 10],
      [40, 15],
      [15, 70],
      [100, 100],
      [140, 140],
    ]) {
      const c = endoreversibleCycle(1000, tHot, tCold, 1e-3, 2.5, dh, dc, 3);
      expect(Math.abs(c.lostWork - tCold * c.entropyProduced)).toBeLessThan(1e-13 * c.heatAbsorbed);
      expect(c.efficiency).toBeLessThanOrEqual(c.carnotBound + 1e-15);
    }

    // Rejects negative gaps or gaps that close the temperature span
    expect(() => endoreversibleCycle(1000, 600, 300, 1e-3, 2, -1, 10)).toThrow(RangeError);
    expect(() => endoreversibleCycle(1000, 600, 300, 1e-3, 2, 150, 150)).toThrow(RangeError);
  });

  it('verifies 32 seeded random two-reservoir engines all obey η ≤ 1 − T_c/T_h, S_gen ≥ 0, and Gouy–Stodola', () => {
    const tHot = 700;
    const tCold = 300;
    const bound = carnotEfficiency(tHot, tCold);
    const rand = uniform(202607);

    let maxEta = 0;
    let minSgen = Infinity;
    for (let i = 0; i < 32; i++) {
      const engine = randomTwoReservoirEngine(rand, tHot, tCold, 1000, i % 2 === 0 ? 3 : 5);
      expect(engine.efficiency).toBeGreaterThan(0);
      expect(engine.efficiency).toBeLessThanOrEqual(bound + 1e-15);
      expect(engine.entropyProduced).toBeGreaterThanOrEqual(-1e-12 * engine.entropyScale);
      expect(Math.abs(engine.lostWork - tCold * engine.entropyProduced)).toBeLessThan(
        1e-13 * engine.heatAbsorbed,
      );
      expect(Math.abs(engine.firstLawResidual)).toBeLessThan(1e-12 * engine.heatAbsorbed);
      maxEta = Math.max(maxEta, engine.efficiency);
      minSgen = Math.min(minSgen, engine.entropyProduced);
    }
    expect(maxEta).toBeLessThan(bound);
    expect(minSgen).toBeGreaterThan(0);
  });

  it('verifies Otto cycle matches 1 − r^(1−γ) to 12 figures, lies below Carnot, matches log-mean temperatures, and refuses clausiusSum', () => {
    for (const [f, r, qIn] of [
      [5, 8, 2e-17],
      [5, 8, 8e-17], // independence from heatInput
      [5, 10, 4e-17],
      [3, 8, 3e-17],
    ]) {
      const gamma = gammaFromDof(f);
      const cycle = ottoCycle(1000, 300, 1e-3, r, qIn, f, 257);
      const exactEta = ottoEfficiency(r, gamma);

      expect(cycle.efficiency).toBeCloseTo(exactEta, 12);
      expect(cycle.efficiency).toBeLessThan(cycle.carnotBound);
      expect(cycle.tCold).toBeCloseTo(300, 12);
      expect(cycle.tHot).toBeGreaterThan(cycle.tCold);

      // Log-mean temperatures of ignition (T2 -> T3) and exhaust (T4 -> T1) reproduce η_Otto exactly
      const [, ignition, , exhaust] = cycle.strokes;
      const tMeanIn = logMeanTemperature(ignition.process.start.temperature, ignition.process.end.temperature);
      const tMeanOut = logMeanTemperature(exhaust.process.end.temperature, exhaust.process.start.temperature);
      expect(1 - tMeanOut / tMeanIn).toBeCloseTo(exactEta, 12);

      // No single reservoir temperature on the isochoric strokes -> clausiusSum, entropyProduced, and lostWork throw
      expect(() => cycle.clausiusSum).toThrow(RangeError);
      expect(() => cycle.entropyProduced).toThrow(RangeError);
      expect(() => cycle.lostWork).toThrow(RangeError);

      // Sampled enclosed P–V area agrees closely with exact workOutput
      expect(paths.relativeError(cycle.enclosedArea, cycle.workOutput)).toBeLessThan(1e-4);
    }
  });

  it('verifies freeExpansionReturnCycle: ΔS_free = +N k_B ln r, ∮ δQ/T_res = −N k_B ln r, W_lost = T S_gen', () => {
    const n = 2000;
    const T = 300;
    const v1 = 1e-3;
    const r = 3.5;

    const loop = freeExpansionReturnCycle(n, T, v1, r, 3, 257);
    const expectedS = n * K_B * Math.log(r);
    const expectedW = n * K_B * T * Math.log(r);

    expect(loop.gasEntropyFree).toBeCloseTo(expectedS, 28);
    expect(loop.gasEntropyReturn).toBeCloseTo(-expectedS, 28);
    expect(Math.abs(loop.gasEntropyLoop)).toBeLessThan(1e-14 * expectedS);

    expect(loop.clausiusSum).toBeCloseTo(-expectedS, 28);
    expect(loop.entropyProduced).toBeCloseTo(expectedS, 28);
    expect(loop.workOnGasNet).toBeCloseTo(expectedW, 28);
    expect(loop.heatNet).toBeCloseTo(-expectedW, 28);
    expect(loop.lostWork).toBeCloseTo(T * loop.entropyProduced, 28);
    expect(Math.abs(loop.firstLawResidual)).toBeLessThan(1e-14 * expectedW);

    // Irreversible stroke properties
    const [freeStroke, returnStroke] = loop.strokes;
    expect(freeStroke.process.quasistatic).toBe(false);
    expect(freeStroke.process.path).toBeNull();
    expect(freeStroke.process.workOnGas).toBe(0);
    expect(freeStroke.process.heat).toBe(0);
    expect(freeStroke.reservoirTemperature).toBeNull();
    expect(() => freeStroke.process.quasistaticPath).toThrow(RangeError);
    expect(() => reverseStrokeProcess(freeStroke.process)).toThrow(RangeError);

    expect(returnStroke.process.quasistatic).toBe(true);
    expect(returnStroke.reservoirTemperature).toBe(T);
    expect(returnStroke.process.quasistaticPath.volumes.length).toBe(257);

    // Free expansion helper rejects contraction
    const s1 = EngineState.fromTemperature(n, T, v1, 3);
    expect(() => freeExpansionStroke(s1, v1)).toThrow(RangeError);
  });

  it('verifies all Module 07 worked-example numbers and entropy helpers', () => {
    // 1. Geothermal plant: 150 °C (423.15 K) / 25 °C (298.15 K)
    const geoCarnot = carnotEfficiency(423.15, 298.15);
    const geoCA = curzonAhlbornEfficiency(423.15, 298.15);
    expect(geoCarnot).toBeCloseTo(125 / 423.15, 12); // 0.29540352 (29.54%)
    expect(geoCarnot).toBeCloseTo(0.2954, 4);
    expect(geoCA).toBeCloseTo(0.160597, 5); // 16.06%

    // 2. Carnot 500 K / 300 K
    expect(carnotEfficiency(500, 300)).toBeCloseTo(0.4, 12); // 40.0%
    expect(copRefrigerator(500, 300)).toBeCloseTo(1.5, 12);
    expect(copHeatPump(500, 300)).toBeCloseTo(2.5, 12);
    expect(curzonAhlbornEfficiency(500, 300)).toBeCloseTo(1 - Math.sqrt(0.6), 12); // 0.225403 (22.54%)

    // 3. Heat leak 900 K -> 300 K
    const leak900 = heatLeakEntropy(900, 900, 300);
    expect(leak900.deltaSHot).toBeCloseTo(-1.0, 12);
    expect(leak900.deltaSCold).toBeCloseTo(3.0, 12);
    expect(leak900.entropyProduced).toBeCloseTo(2.0, 12);
    expect(leak900.lostWork).toBeCloseTo(600.0, 12); // (2/3) * 900 J
    expect(leak900.lostWork).toBeCloseTo(900 * carnotEfficiency(900, 300), 12);

    const leak1000 = heatLeakEntropy(1000, 900, 300);
    expect(leak1000.entropyProduced).toBeCloseTo(20 / 9, 12); // 2.2222 J/K
    expect(leak1000.lostWork).toBeCloseTo(2000 / 3, 12); // 666.67 J

    // 4. Cooling coffee: 353 K (80 °C) -> 293 K (20 °C)
    // Per unit heat capacity and for a 250 mL cup (C = 0.25 kg × 4184 J/(kg·K) = 1046 J/K)
    const unitCoffee = coffeeCoolingStats(1, 353, 293);
    expect(unitCoffee.heatToRoom).toBe(60);
    expect(unitCoffee.deltaSBody).toBeCloseTo(Math.log(293 / 353), 12); // -0.18629545
    expect(unitCoffee.deltaSRoom).toBeCloseTo(60 / 293, 12); // +0.20477816
    expect(unitCoffee.entropyProduced).toBeCloseTo(60 / 293 + Math.log(293 / 353), 12); // +0.01848271
    expect(unitCoffee.entropyProduced).toBeCloseTo(0.01848271, 7);
    expect(unitCoffee.lostWork).toBeCloseTo(293 * unitCoffee.entropyProduced, 12); // 5.415434 J/(J/K)

    const cupCoffee = coffeeCoolingStats(1046, 353, 293);
    expect(cupCoffee.heatToRoom).toBeCloseTo(62760, 10);
    expect(cupCoffee.deltaSBody).toBeCloseTo(-194.865, 3);
    expect(cupCoffee.deltaSRoom).toBeCloseTo(214.198, 3);
    expect(cupCoffee.entropyProduced).toBeCloseTo(19.3329, 3);
    expect(cupCoffee.lostWork).toBeCloseTo(5664.54, 2);

    // Zero temperature difference -> zero entropy production
    expect(coffeeCoolingStats(1000, 293, 293).entropyProduced).toBe(0);

    // Two-body equilibration helper (equal and unequal heat capacities)
    const equalBodies = twoBodyEntropy(1000, 400, 1000, 300);
    expect(equalBodies.tFinal).toBe(350);
    expect(equalBodies.tFinalReversible).toBeCloseTo(Math.sqrt(400 * 300), 12); // 346.4102 K
    expect(equalBodies.entropyProduced).toBeCloseTo(2000 * Math.log(350 / Math.sqrt(120000)), 10); // 20.619 J/K
    expect(equalBodies.maxWork).toBeCloseTo(1000 * (Math.sqrt(400) - Math.sqrt(300)) ** 2, 9); // 7179.68 J
    expect(equalBodies.entropyProduced).toBeGreaterThan(0);

    const unequalBodies = twoBodyEntropy(500, 500, 1500, 300);
    expect(unequalBodies.tFinal).toBe(350);
    expect(unequalBodies.entropyProduced).toBeGreaterThan(0);
    expect(unequalBodies.tFinalReversible).toBeLessThan(unequalBodies.tFinal);
    expect(unequalBodies.maxWork).toBeGreaterThan(0);

    // 5. Otto cycle r = 8 (air, f = 5, γ = 7/5 = 1.4)
    const ottoR8 = ottoEfficiency(8, 1.4);
    expect(ottoR8).toBeCloseTo(1 - 8 ** -0.4, 14); // 0.56472472 (56.47%)
    expect(ottoR8).toBeCloseTo(0.5647, 4);
    expect(ottoCycle(N_A, 300, 0.024, 8, 15000, 5).efficiency).toBeCloseTo(ottoR8, 12);

    // 6. Power station: 811 K (538 °C) / 311 K (38 °C)
    const plantCarnot = carnotEfficiency(811, 311);
    const plantCA = curzonAhlbornEfficiency(811, 311);
    expect(plantCarnot).toBeCloseTo(500 / 811, 12); // 0.61652281 (61.65%)
    expect(plantCarnot).toBeCloseTo(0.6165, 4);
    expect(plantCA).toBeCloseTo(1 - Math.sqrt(311 / 811), 12); // 0.38074587 (38.07%)
    expect(plantCA).toBeCloseTo(0.3807, 4);
  });

  it('validates heat-capacity, stroke, and helper error cases', () => {
    expect(gammaFromDof(3)).toBeCloseTo(5 / 3, 15);
    expect(gammaFromDof(5)).toBeCloseTo(7 / 5, 15);
    expect(heatCapacityConstantVolume(N_A, 3)).toBeCloseTo(1.5 * R_GAS, 12);
    expect(logMeanTemperature(300, 300)).toBe(300);
    expect(() => gammaFromDof(0)).toThrow(RangeError);
    expect(() => ottoEfficiency(1, 1.4)).toThrow(RangeError);
    expect(() => ottoEfficiency(8, 1)).toThrow(RangeError);
    expect(() => new EngineState(0, 1e5, 1e-3)).toThrow(RangeError);
    expect(() => new Stroke(adiabaticStroke(EngineState.fromTemperature(100, 300, 1e-3), 2e-3), 0)).toThrow(
      RangeError,
    );
    expect(() => coffeeCoolingStats(0, 353, 293)).toThrow(RangeError);
    expect(() => twoBodyEntropy(100, 0, 100, 300)).toThrow(RangeError);
    expect(() => heatLeakEntropy(-10, 900, 300)).toThrow(RangeError);
  });
});
