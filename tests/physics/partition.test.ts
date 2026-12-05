import { describe, expect, it } from 'vitest';
import {
  ARGON_MASS,
  EPSILON_REF,
  K_B,
  MU_B,
  curieMagnetization,
  harmonicCutoff,
  harmonicEnergy,
  harmonicEntropy,
  harmonicHeatCapacity,
  harmonicTemperature,
  levelSums,
  logLogSlope,
  logZHarmonic,
  logZIdealGas,
  logZParamagnet,
  logZTwoLevel,
  paramagnetEnergy,
  paramagnetEntropy,
  paramagnetHeatCapacity,
  paramagnetMagnetization,
  sackurTetrodeEntropy,
  spinEntropyOfEnergy,
  spinSolidContact,
  thermalWavelength,
  thermoFromZ,
  thermoFromZPoint,
  twoLevelEnergy,
  twoLevelEntropy,
  twoLevelHeatCapacity,
} from '../../src/physics/partition';

describe('partition functions (module 12)', () => {
  it('reconstructs U, S, F, and C from ln Z alone across 0.1 to 10 times the gap', () => {
    const tGap = EPSILON_REF / K_B; // 72.43 K
    const temps: number[] = [];
    for (let i = 0; i < 200; i++) {
      const f = Math.pow(10, -1 + (2 * i) / 199); // 0.1 to 10
      temps.push(f * tGap);
    }

    // Two-level system
    const tl = thermoFromZ((T) => logZTwoLevel(EPSILON_REF, T), temps);
    let maxUErrTL = 0;
    let maxSErrTL = 0;
    let maxCErrTL = 0;
    for (const p of tl) {
      const uEx = twoLevelEnergy(EPSILON_REF, p.temperature);
      const sEx = twoLevelEntropy(EPSILON_REF, p.temperature);
      const cEx = twoLevelHeatCapacity(EPSILON_REF, p.temperature);
      maxUErrTL = Math.max(maxUErrTL, Math.abs(p.energy - uEx) / uEx);
      maxSErrTL = Math.max(maxSErrTL, Math.abs(p.entropy - sEx) / sEx);
      if (p.temperature >= 0.2 * tGap && p.temperature <= 5 * tGap) {
        maxCErrTL = Math.max(maxCErrTL, Math.abs(p.heatCapacity - cEx) / cEx);
      }
    }
    expect(maxUErrTL).toBeLessThan(1e-8);
    expect(maxSErrTL).toBeLessThan(1e-6);
    expect(maxCErrTL).toBeLessThan(5e-6);

    // Harmonic oscillator
    const ho = thermoFromZ((T) => logZHarmonic(EPSILON_REF, T), temps);
    let maxUErrHO = 0;
    let maxSErrHO = 0;
    for (const p of ho) {
      const uEx = harmonicEnergy(EPSILON_REF, p.temperature);
      const sEx = harmonicEntropy(EPSILON_REF, p.temperature);
      maxUErrHO = Math.max(maxUErrHO, Math.abs(p.energy - uEx) / uEx);
      maxSErrHO = Math.max(maxSErrHO, Math.abs(p.entropy - sEx) / sEx);
    }
    expect(maxUErrHO).toBeLessThan(1e-9);
    expect(maxSErrHO).toBeLessThan(1e-6);

    // Paramagnet of N = 10^4 moments in B = 1 T
    const tMag = (MU_B * 1) / K_B; // 0.6717 K
    const magTemps = [0.2 * tMag, 0.5 * tMag, tMag, 2 * tMag, 5 * tMag, 10 * tMag];
    const pm = thermoFromZ((T) => logZParamagnet(10_000, MU_B, 1, T), magTemps);
    for (const p of pm) {
      const uEx = paramagnetEnergy(10_000, MU_B, 1, p.temperature);
      const sEx = paramagnetEntropy(10_000, MU_B, 1, p.temperature);
      const cEx = paramagnetHeatCapacity(10_000, MU_B, 1, p.temperature);
      expect(Math.abs(p.energy - uEx) / Math.abs(uEx)).toBeLessThan(1e-7);
      expect(Math.abs(p.entropy - sEx) / sEx).toBeLessThan(1e-6);
      expect(Math.abs(p.heatCapacity - cEx) / cEx).toBeLessThan(1e-5);
    }
  });

  it('exhibits O(h^2) truncation convergence followed by a roundoff wall', () => {
    const t0 = EPSILON_REF / K_B;
    const uExact = harmonicEnergy(EPSILON_REF, t0);
    const cExact = harmonicHeatCapacity(EPSILON_REF, t0);

    // Halving h from beta/10 to beta/160 divides error by ~4 each time
    const steps = [0.1, 0.05, 0.025, 0.0125, 0.00625];
    const uErrs = steps.map((h) => Math.abs(thermoFromZPoint((T) => logZHarmonic(EPSILON_REF, T), t0, h).energy - uExact) / uExact);
    const cErrs = steps.map((h) => Math.abs(thermoFromZPoint((T) => logZHarmonic(EPSILON_REF, T), t0, h).heatCapacity - cExact) / cExact);
    expect(logLogSlope(steps, uErrs)).toBeCloseTo(2.0, 1);
    expect(logLogSlope(steps, cErrs)).toBeCloseTo(2.0, 1);

    // Roundoff wall: C error at 1e-8 is catastrophic compared with 1e-4
    const cErrOpt = Math.abs(thermoFromZPoint((T) => logZHarmonic(EPSILON_REF, T), t0, 1e-4).heatCapacity - cExact) / cExact;
    const cErrTiny = Math.abs(thermoFromZPoint((T) => logZHarmonic(EPSILON_REF, T), t0, 1e-8).heatCapacity - cExact) / cExact;
    expect(cErrOpt).toBeLessThan(1e-7);
    expect(cErrTiny).toBeGreaterThan(0.1);
  });

  it('matches F = -k_B T ln Z with direct U - T S_Gibbs to machine precision', () => {
    for (const T of [20, 72.43, 300]) {
      const nMax = harmonicCutoff(EPSILON_REF, T);
      const energies = Array.from({ length: nMax + 1 }, (_, n) => EPSILON_REF * (n + 0.5));
      const ls = levelSums(energies, T);
      const rel = Math.abs(ls.freeEnergyDirect - ls.freeEnergyFromZ) / Math.abs(ls.freeEnergyFromZ);
      expect(rel).toBeLessThan(1e-13);
      // Explicit truncated sum matches closed-form geometric series
      expect(logZHarmonic(EPSILON_REF, T, nMax)).toBeCloseTo(logZHarmonic(EPSILON_REF, T), 11);
    }
  });

  it('reproduces the paramagnet magnetization table, Curie limit, saturation, and N^(-1/2) fluctuations', () => {
    const N = 10_000;
    const B = 1.0;
    const mFrac = (T: number) => paramagnetMagnetization(N, MU_B, B, T) / (N * MU_B);
    const cFrac = (T: number) => curieMagnetization(N, MU_B, B, T) / (N * MU_B);

    expect(mFrac(300)).toBeCloseTo(0.002239, 5);
    expect(mFrac(150) / mFrac(300)).toBeCloseTo(2.0, 4);
    expect(mFrac(1)).toBeCloseTo(0.5861, 3);
    expect(cFrac(1)).toBeCloseTo(0.6717, 3);
    expect(mFrac(0.1)).toBeCloseTo(1.0, 5);

    // Fluctuations scale as N^(-1/2)
    const ns = [10, 1000, 1_000_000];
    const relFlucts = ns.map((n) => {
      const p = thermoFromZPoint((T) => logZParamagnet(n, MU_B, B, T), 1.0);
      return Math.sqrt(p.energyVariance) / Math.abs(p.energy);
    });
    expect(relFlucts[0]).toBeCloseTo(0.437, 2);
    expect(relFlucts[1]).toBeCloseTo(0.0437, 3);
    expect(relFlucts[2]).toBeCloseTo(0.001382, 5);
    expect(logLogSlope(ns, relFlucts)).toBeCloseTo(-0.5, 5);
  });

  it('builds the N = 100 entropy dome and shows inverted spins heat any positive-T Einstein solid', () => {
    const dome = spinEntropyOfEnergy(100, MU_B, 1.0);
    expect(dome.entropy[0]).toBe(0);
    expect(dome.entropy[100]).toBe(0);
    expect(dome.entropy[50] / K_B).toBeCloseTo(66.783, 2);

    // Temperatures around the peak (T = 1/(k_B beta))
    const tAt = (n: number) => 1 / (K_B * dome.beta[n]);
    expect(tAt(10)).toBeCloseTo(0.62, 1);
    expect(tAt(30)).toBeCloseTo(1.60, 1);
    expect(tAt(49)).toBeCloseTo(33.9, 0);
    expect(dome.beta[50]).toBeCloseTo(0, 10);
    expect(tAt(51)).toBeCloseTo(-33.9, 0);
    expect(tAt(70)).toBeCloseTo(-1.60, 1);
    expect(tAt(85)).toBeCloseTo(-0.79, 1);

    // Contact with 200-oscillator Einstein solid at 4 positive temperatures (quantum = 2 mu B)
    const quantum = 2 * MU_B * 1.0;
    const cases: [number, number, number][] = [
      [20, 0.56, 22],      // solid at 0.56 K -> 22 flipped remain
      [200, 1.94, 36],     // solid at 1.94 K -> 36 flipped remain
      [2000, 14.1, 48],    // solid at 14.1 K -> 48 flipped remain
      [200000, 1344, 50],  // solid at 1344 K -> 50 flipped remain
    ];
    for (const [qSolid, expectedTSolid, expectedKStar] of cases) {
      expect(harmonicTemperature((qSolid / 200) * quantum, quantum)).toBeCloseTo(expectedTSolid, expectedTSolid > 100 ? 0 : 1);
      const contact = spinSolidContact(100, 85, 200, qSolid);
      expect(contact.mostProbableFlipped).toBe(expectedKStar);
      expect(contact.energyToSolid).toBe(85 - expectedKStar);
      expect(contact.energyToSolid).toBeGreaterThan(0);
      expect(contact.logOmegaStepOut).toBeGreaterThan(1.5);
      expect(contact.logOmegaStepIn).toBeLessThan(-1.5);
    }
  });

  it('recovers harmonic equipartition at high T, freeze-out at low T, and N2 vibrational C_V', () => {
    const tGap = EPSILON_REF / K_B;
    // Above ground state
    expect(harmonicEnergy(EPSILON_REF, 100 * tGap, false) / (100 * EPSILON_REF)).toBeCloseTo(0.9950, 3);
    expect(harmonicEnergy(EPSILON_REF, 10 * tGap, false) / (10 * EPSILON_REF)).toBeCloseTo(0.9508, 3);
    expect(harmonicEnergy(EPSILON_REF, tGap, false) / EPSILON_REF).toBeCloseTo(0.5820, 3);
    expect(harmonicEnergy(EPSILON_REF, 0.1 * tGap, false) / (0.1 * EPSILON_REF)).toBeCloseTo(0.000454, 4);

    // Heat capacity freeze-out
    expect(harmonicHeatCapacity(EPSILON_REF, 10 * tGap) / K_B).toBeCloseTo(0.9992, 4);
    expect(harmonicHeatCapacity(EPSILON_REF, tGap) / K_B).toBeCloseTo(0.9207, 4);
    expect(harmonicHeatCapacity(EPSILON_REF, 0.2 * tGap) / K_B).toBeCloseTo(0.1707, 3);
    expect(harmonicHeatCapacity(EPSILON_REF, 0.1 * tGap) / K_B).toBeCloseTo(0.00454, 4);

    // Nitrogen vibration (hbar omega / k_B = 3353 K)
    const n2Gap = 3353 * K_B;
    expect(harmonicHeatCapacity(n2Gap, 300) / K_B).toBeCloseTo(0.0017, 4);
    expect(harmonicHeatCapacity(n2Gap, 1000) / K_B).toBeCloseTo(0.422, 2);
    expect(harmonicHeatCapacity(n2Gap, 3000) / K_B).toBeCloseTo(0.902, 2);

    // Exact vs equipartition thermometer for Module 01's Einstein solid
    expect(harmonicTemperature(8 * EPSILON_REF, EPSILON_REF)).toBeCloseTo(615.0, 0);
    expect(harmonicTemperature(0.1 * EPSILON_REF, EPSILON_REF)).toBeCloseTo(30.2, 1);
  });

  it('reproduces Sackur-Tetrode with Gibbs 1/N! and detects 2 N k_B ln 2 extensivity failure without it', () => {
    const N = 1000;
    const T = 300;
    const P = 1e5; // 1 bar
    const V = (N * K_B * T) / P;
    const lam = thermalWavelength(T, ARGON_MASS);
    expect(lam).toBeCloseTo(1.595e-11, 13);
    expect(V / (N * lam ** 3)).toBeCloseTo(1.02e7, -5);

    // With Gibbs correction: matches Sackur-Tetrode and is extensive
    const p1 = thermoFromZPoint((temp) => logZIdealGas(N, V, temp, ARGON_MASS, true), T);
    const p2 = thermoFromZPoint((temp) => logZIdealGas(2 * N, 2 * V, temp, ARGON_MASS, true), T);
    const st = sackurTetrodeEntropy(N, V, T, ARGON_MASS);
    expect(p1.energy / (N * K_B * T)).toBeCloseTo(1.5, 6);
    expect(p1.entropy / (N * K_B)).toBeCloseTo(18.6, 1);
    expect(Math.abs(p1.entropy - st) / st).toBeLessThan(1e-3);
    // Exact extensivity up to O(ln N / N) Stirling subleading term
    expect(Math.abs(p2.entropy - 2 * p1.entropy) / (N * K_B)).toBeLessThan(0.01);

    // Without Gibbs correction: S(2N, 2V) - 2 S(N, V) = 2 N k_B ln 2 exactly
    const noG1 = thermoFromZPoint((temp) => logZIdealGas(N, V, temp, ARGON_MASS, false), T);
    const noG2 = thermoFromZPoint((temp) => logZIdealGas(2 * N, 2 * V, temp, ARGON_MASS, false), T);
    expect((noG2.entropy - 2 * noG1.entropy) / (N * K_B)).toBeCloseTo(2 * Math.LN2, 6);
  });
});
