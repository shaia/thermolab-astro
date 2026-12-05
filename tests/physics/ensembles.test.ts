import { describe, expect, it } from 'vitest';
import {
  EPSILON_REF,
  K_B,
  STANDARD_ATMOSPHERE_DATA,
  bathBetaExact,
  bathCurvatureExact,
  bathSizeSweep,
  bathTemperature,
  betaOfBath,
  boltzmannDistribution,
  einsteinLevels,
  einsteinLogMultiplicity,
  energyMoments,
  enumerateJoint,
  explicitJointMicrostates,
  fitStratosphere,
  marginalOccupation,
  measuredLogCorrection,
  predictedLogCorrection,
  scalingExponent,
  twoLevel,
  twoLevelCanon,
} from '../../src/physics/ensembles';

describe('ensembles: exact counting & canonical limit (Module 11)', () => {
  it('reproduces the hand count for a 2-level system on a 3-oscillator bath (q = 3 and q = 4)', () => {
    const sys = twoLevel(1, EPSILON_REF);
    const j3 = enumerateJoint(sys, 3, 3);
    const states3 = explicitJointMicrostates(sys, 3, 3);
    expect(states3.length).toBe(16);
    expect(Math.round(Math.exp(j3.logTotalMultiplicity))).toBe(16);
    expect(j3.jointMicrostateProbability).toBeCloseTo(1 / 16, 12);
    const p3 = marginalOccupation(j3);
    expect(p3[0]).toBeCloseTo(10 / 16, 12);
    expect(p3[1]).toBeCloseTo(6 / 16, 12);
    const excitedCount = states3.filter((s) => s.levelIndex === 1).length;
    expect(excitedCount).toBe(6);

    // Worked example 1: q = 4, N = 3 -> 15 + 10 = 25, p1 = 0.400
    const j4 = enumerateJoint(sys, 3, 4);
    const p4 = marginalOccupation(j4);
    expect(Math.round(Math.exp(j4.logTotalMultiplicity))).toBe(25);
    expect(p4[1]).toBeCloseTo(0.4, 12);
  });

  it('produces flat joint (1/714) and curved marginal (462/714, 252/714) for N = 6, q = 6, and approaches 1/3 at N = 1000', () => {
    const sys = twoLevel(1, EPSILON_REF);
    const j6 = enumerateJoint(sys, 6, 6);
    expect(Math.round(Math.exp(j6.logTotalMultiplicity))).toBe(714);
    const p6 = marginalOccupation(j6);
    expect(p6[0]).toBeCloseTo(462 / 714, 12);
    expect(p6[1]).toBeCloseTo(252 / 714, 12);

    const j1000 = enumerateJoint(sys, 1000, 1000);
    const p1000 = marginalOccupation(j1000);
    expect(p1000[1]).toBeCloseTo(1000 / (1000 + 1999), 11);
    expect(p1000[1]).toBeCloseTo(0.333444, 5);
    expect(p1000[1] / p1000[0]).toBeCloseTo(1000 / 1999, 11);
  });

  it('converges to Boltzmann at 1/N_bath (fitted exponent -1.004 and -1.002) at q/N = 1', () => {
    const sizes = [20, 40, 80, 160, 320, 640];
    const sw2 = bathSizeSweep(twoLevel(1, EPSILON_REF), sizes, 1.0);
    expect(sw2.temperature).toBeCloseTo(EPSILON_REF / (K_B * Math.log(2)), 6);
    expect(sw2.temperature).toBeCloseTo(104.5, 0);
    expect(sw2.distances[0]).toBeCloseTo(5.65e-3, 4);
    expect(sw2.distances[5]).toBeCloseTo(1.74e-4, 5);
    const alpha2 = scalingExponent(sw2.nBath, sw2.distances);
    expect(alpha2).toBeCloseTo(-1.004, 2);

    const solid = einsteinLevels(3, 40, EPSILON_REF);
    const sw3 = bathSizeSweep(solid, sizes, 1.0);
    expect(sw3.distances[0]).toBeCloseTo(1.89e-2, 3);
    expect(sw3.distances[5]).toBeCloseTo(5.86e-4, 5);
    const alpha3 = scalingExponent(sw3.nBath, sw3.distances);
    expect(alpha3).toBeCloseTo(-1.002, 2);
  });

  it('matches the measured finite-bath log correction against the second-order curvature prediction', () => {
    const solid = einsteinLevels(3, 15, EPSILON_REF);
    const j100 = enumerateJoint(solid, 100, 100);
    const meas100 = measuredLogCorrection(j100);
    const pred100 = predictedLogCorrection(j100);
    expect(meas100[0]).toBeCloseTo(0, 12);
    expect(pred100[0]).toBeCloseTo(0, 12);
    expect(meas100[1]).toBeCloseTo(-0.00248, 4);
    expect(pred100[1]).toBeCloseTo(-0.00247, 4);
    expect(meas100[4]).toBeCloseTo(-0.0403, 3);
    expect(pred100[4]).toBeCloseTo(-0.0395, 3);

    const j1000 = enumerateJoint(solid, 1000, 1000);
    const meas1000 = measuredLogCorrection(j1000);
    const pred1000 = predictedLogCorrection(j1000);
    expect(Math.abs(meas1000[4] - pred1000[4]) / Math.abs(pred1000[4])).toBeLessThan(0.003);
  });

  it('reads bath beta via central difference at O(1/N^2) accuracy and exact beta approaches ln(2)/eps at O(1/N)', () => {
    const sizes = [10, 40, 160, 640];
    const relErrors = sizes.map((n) => {
      const exact = bathBetaExact(n, n, EPSILON_REF);
      const fd = betaOfBath(n, n, EPSILON_REF);
      return Math.abs(fd - exact) / exact;
    });
    expect(relErrors[0]).toBeCloseTo(1.7e-3, 3);
    expect(relErrors[1]).toBeCloseTo(1.1e-4, 4);
    expect(relErrors[2]).toBeCloseTo(7.0e-6, 6);
    expect(relErrors[3]).toBeCloseTo(4.4e-7, 7);
    // 4x size -> ~16x error reduction
    expect(relErrors[0] / relErrors[1]).toBeGreaterThan(14);
    expect(relErrors[2] / relErrors[3]).toBeGreaterThan(15);

    // Single-oscillator bath has empty sum => beta = 0, curvature = 0
    expect(bathBetaExact(1, 5, EPSILON_REF)).toBe(0);
    expect(bathCurvatureExact(1, 5, EPSILON_REF)).toBe(0);
  });

  it('falsifies energy-determines-occupation: three Q=100 baths of size 25, 100, 400 give 0.446, 0.334, 0.167', () => {
    const sys = twoLevel(1, EPSILON_REF);
    const cases: [number, number][] = [
      [25, 0.446],
      [100, 0.334],
      [400, 0.167],
    ];
    for (const [nBath, expectedP1] of cases) {
      const p = marginalOccupation(enumerateJoint(sys, nBath, 100));
      expect(p[1]).toBeCloseTo(expectedP1, 2);
      const tBath = 1 / (K_B * bathBetaExact(nBath, 100, EPSILON_REF));
      const pBoltz = boltzmannDistribution(sys, tBath);
      expect(Math.abs(p[1] - pBoltz[1])).toBeLessThan(0.005);
    }
  });

  it('verifies universality of beta (two systems on N=5000 bath) and two-level limits + ensemble equivalence n^(-1/2)', () => {
    const tInf = bathTemperature(1.0, EPSILON_REF);
    const jTwo = enumerateJoint(twoLevel(2, EPSILON_REF), 5000, 5000);
    const pTwo = marginalOccupation(jTwo);
    const betaTwo = -0.5 * Math.log(pTwo[1] / pTwo[0]);
    expect(betaTwo).toBeCloseTo(Math.log(2), 3);

    // Two-level closed-form limits
    const cold = twoLevelCanon(EPSILON_REF, 0.01 * EPSILON_REF / K_B);
    expect(cold.p1).toBeLessThan(1e-40);
    expect(cold.p0).toBeCloseTo(1, 12);

    const hot = twoLevelCanon(EPSILON_REF, 1e4 * EPSILON_REF / K_B);
    expect(hot.p1).toBeLessThan(0.5);
    expect(hot.p1).toBeCloseTo(0.5, 4);
    expect(hot.meanEnergy / EPSILON_REF).toBeCloseTo(0.5, 4);

    // Ensemble equivalence: Einstein solid energy spread sigma_E / <E> = sqrt(2/n) at x = 1
    for (const n of [10, 40, 160]) {
      const levels = einsteinLevels(n, Math.round(n + 10 * Math.sqrt(2 * n)), EPSILON_REF);
      const { relSpread } = energyMoments(levels, tInf);
      expect(relSpread).toBeCloseTo(Math.sqrt(2 / n), 2);
    }
  });

  it('fits the ISO 2533 stratosphere (11–20 km) to recover scale height 6342 m and molar mass 28.96 g/mol', () => {
    expect(STANDARD_ATMOSPHERE_DATA.length).toBe(41);
    const fit = fitStratosphere();
    expect(fit.scaleHeight).toBeCloseTo(6341.6, 0);
    expect(fit.molarMassKgPerMol * 1000).toBeCloseTo(28.964, 2);
    expect(fit.maxResidual).toBeLessThan(1e-4);
    // Sanity check einsteinLogMultiplicity exact values
    expect(Math.exp(einsteinLogMultiplicity(3, 3))).toBeCloseTo(10, 10);
    expect(Math.exp(einsteinLogMultiplicity(2, 3))).toBeCloseTo(6, 10);
  });
});
