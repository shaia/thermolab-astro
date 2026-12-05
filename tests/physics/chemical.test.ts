import { describe, expect, it } from 'vitest';
import {
  ARGON_MASS,
  K_B,
  N_A,
  NITROGEN_MASS,
  WATER_MOLECULAR_VOLUME,
  barometricProfile,
  column,
  densityAtMu,
  equilibriumSplit,
  exactCountDistribution,
  idealGasGibbs,
  idealGasMu,
  langmuirCoverage,
  langmuirP0,
  latticeGasEntropy,
  latticeGasMu,
  latticeOsmoticPressure,
  massActionRatio,
  muFromEntropy,
  muFromGibbs,
  occupationEquilibrium,
  osmosisReadings,
  osmoticPressure,
  particleExchangeSim,
  quantumConcentration,
  relaxationSteps,
  sackurTetrodeEntropy,
  siteOccupation,
  twoBoxes,
} from '../../src/physics/chemical';
import { uniform } from '../../src/physics/kinetics';

describe('chemical potential from entropy, Gibbs, and ideal gas', () => {
  it('agrees across all three routes for argon at 300 K and 1 bar, with O(h^2) convergence', () => {
    const T = 300;
    const P = 1e5;
    const N = 1e22;
    const V = (N * K_B * T) / P;
    const U = 1.5 * N * K_B * T;
    const n = N / V;
    const kt = K_B * T;

    const st = (u: number, v: number, num: number) => sackurTetrodeEntropy(u, v, num, ARGON_MASS);
    const g = (temp: number, press: number, num: number) => idealGasGibbs(temp, press, num, ARGON_MASS);

    const muExact = idealGasMu(n, T, ARGON_MASS);
    const muS = muFromEntropy(st, U, V, N);
    const muG = muFromGibbs(g, T, P, N);
    const gPerN = g(T, P, N) / N;

    expect(muExact / kt).toBeCloseTo(-16.139, 2);
    expect(Math.abs(muS - muExact) / Math.abs(muExact)).toBeLessThan(1e-7);
    expect(Math.abs(muG - muExact) / Math.abs(muExact)).toBeLessThan(1e-11);
    expect(Math.abs(gPerN - muExact) / Math.abs(muExact)).toBeLessThan(1e-14);

    // Check second-order convergence when halving dn
    const err1 = Math.abs(muFromEntropy(st, U, V, N, 1e-2 * N) - muExact);
    const err2 = Math.abs(muFromEntropy(st, U, V, N, 5e-3 * N) - muExact);
    expect(err1 / err2).toBeCloseTo(4, 1);

    // Round-trip densityAtMu
    expect(densityAtMu(muExact, T, ARGON_MASS)).toBeCloseTo(n, -15);
  });

  it('gives nitrogen n_Q and barometric profile matching the lesson worked examples', () => {
    const T = 300;
    const nq = quantumConcentration(T, NITROGEN_MASS);
    expect(nq).toBeCloseTo(1.45e32, -30);

    const P = 1e5;
    const n = P / (K_B * T);
    const muOverKt = idealGasMu(n, T, NITROGEN_MASS) / (K_B * T);
    expect(muOverKt).toBeCloseTo(-15.6, 1);

    // Barometric mountain: 5 km at 288 K
    const prof = barometricProfile([0, 3000, 5000], 288, NITROGEN_MASS, 1);
    expect(prof[0]).toBeCloseTo(1, 12);
    expect(prof[1]).toBeCloseTo(0.709, 2);
    expect(prof[2]).toBeCloseTo(0.564, 3);
  });
});

describe('lattice-gas exchange simulation and exact distribution', () => {
  it('reproduces the puzzle: unequal densities (~7.3:1) and equal chemical potentials', () => {
    const T = 300;
    const kt = K_B * T;
    const boxes = twoBoxes(100_000, 100_000, 0, 2 * kt);
    const nTotal = 2000;

    const exact = exactCountDistribution(boxes, nTotal, T);
    const dilute = equilibriumSplit(boxes, nTotal, T);
    const occ = occupationEquilibrium(boxes, nTotal, T);
    const tau = relaxationSteps(boxes, nTotal, T);

    expect(exact.mean).toBeCloseTo(1758.4, 0);
    expect(dilute[0]).toBeCloseTo(1761.6, 0);
    expect(occ.counts[0]).toBeCloseTo(1758.4, 0);
    expect(tau).toBeCloseTo(3523, -2);

    // Run 4 independent seeds for 20*tau and verify equilibrium average matches exact mean
    const nSteps = Math.round(20 * tau);
    let meanNA = 0;
    for (let s = 1; s <= 4; s++) {
      const trace = particleExchangeSim(boxes, [0, nTotal], T, nSteps, uniform(s * 131), 200);
      const tail = trace.tail(0.5);
      const avg = tail.reduce((acc, row) => acc + row[0], 0) / tail.length;
      meanNA += avg / 4;
    }
    expect(Math.abs(meanNA - exact.mean)).toBeLessThan(15);

    // Against concentration: equal initial densities 1000/1000 flow from B to A
    const traceEqDens = particleExchangeSim(boxes, [1000, 1000], T, nSteps, uniform(42), 500);
    const tailEqDens = traceEqDens.tail(0.5);
    const avgEqDens = tailEqDens.reduce((acc, row) => acc + row[0], 0) / tailEqDens.length;
    expect(avgEqDens).toBeGreaterThan(1720);

    // Against energy per particle: equal zero floors, unequal box sizes (10^4 vs 10^5), equal initial counts
    const boxesSizes = twoBoxes(10_000, 100_000, 0, 0);
    const exactSizes = exactCountDistribution(boxesSizes, 2000, T);
    expect(exactSizes.mean).toBeCloseTo(181.8, 0);
    const traceSizes = particleExchangeSim(boxesSizes, [1000, 1000], T, 40_000, uniform(77), 500);
    const avgSizes = traceSizes.tail(0.5).reduce((acc, row) => acc + row[0], 0) / traceSizes.tail(0.5).length;
    expect(Math.abs(avgSizes - exactSizes.mean)).toBeLessThan(20);
  });

  it('sharpens mu_A - mu_B fluctuations as N^(-1/2)', () => {
    const T = 300;
    const kt = K_B * T;
    const s100 = exactCountDistribution(twoBoxes(10_000, 10_000, 0, 2 * kt), 100, T).muDifferenceStd() / kt;
    const s1000 = exactCountDistribution(twoBoxes(100_000, 100_000, 0, 2 * kt), 1000, T).muDifferenceStd() / kt;
    expect(s100).toBeCloseTo(0.31, 1);
    expect(s1000).toBeCloseTo(0.098, 2);
    expect(s100 / s1000).toBeCloseTo(Math.sqrt(10), 1);
  });

  it('settles a 12-layer column into an exponential barometric profile with flat mu', () => {
    const T = 300;
    const kt = K_B * T;
    const col = column(12, 50_000, 0.4 * kt);
    const init = [2000, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    const trace = particleExchangeSim(col, init, T, 120_000, uniform(99), 1000);
    const tail = trace.tail(0.5);
    const avg = Array.from({ length: 12 }, (_, k) => tail.reduce((s, r) => s + r[k], 0) / tail.length);
    const expected = equilibriumSplit(col, 2000, T);
    // Top-half and bottom layers follow exponential decay
    expect(Math.abs(avg[0] - expected[0]) / expected[0]).toBeLessThan(0.06);
    expect(Math.abs(avg[2] - expected[2]) / expected[2]).toBeLessThan(0.08);
    expect(avg[0]).toBeGreaterThan(avg[5] * 4);
    expect(latticeGasEntropy(10, 100)).toBeGreaterThan(0);
    expect(latticeGasMu(0, 100, 0, T)).toBeLessThan(0);
  });
});

describe('grand-canonical adsorption, mass action, and osmosis', () => {
  it('matches exact surface coverage against one-site occupation and Langmuir isotherm', () => {
    const T = 300;
    const kt = K_B * T;
    const boxes = twoBoxes(200, 20_000, -3 * kt, 0);
    const cases: [number, number][] = [
      [20, 0.0165],
      [150, 0.114],
      [600, 0.3533],
      [1000, 0.4871],
      [2400, 0.7187],
    ];
    for (const [nTot, expectedTheta] of cases) {
      const exact = exactCountDistribution(boxes, nTot, T);
      const { mu } = occupationEquilibrium(boxes, nTot, T);
      const exactTheta = exact.mean / 200;
      const grandTheta = siteOccupation(mu, T, -3 * kt);
      expect(exactTheta).toBeCloseTo(expectedTheta, 3);
      expect(Math.abs(grandTheta - exactTheta)).toBeLessThan(5e-4);
    }

    // Half-filling symmetry and Langmuir isotherm
    expect(siteOccupation(-3 * kt, T, -3 * kt)).toBeCloseTo(0.5, 12);
    const p0 = langmuirP0(T, NITROGEN_MASS, -0.25 * 1.602176634e-19);
    expect(langmuirCoverage(p0, p0)).toBeCloseTo(0.5, 12);
    expect(langmuirCoverage(3 * p0, p0)).toBeCloseTo(0.75, 12);
  });

  it('computes mass action ratios and osmotic pressures accurately', () => {
    const T = 298;
    const kt = K_B * T;

    expect(massActionRatio(2 * kt, T, 1)).toBeCloseTo(Math.exp(-2), 12);
    expect(massActionRatio(1 * kt, T, 2)).toBeCloseTo(2 * Math.exp(-1), 12);

    // Sucrose at 0.1 mol/L and 1.0 mol/L at 298 K
    const c01 = 0.1 * 1e3 * N_A;
    const x01 = c01 * WATER_MOLECULAR_VOLUME;
    const piVH01 = osmoticPressure(c01, T);
    const piLat01 = latticeOsmoticPressure(x01, WATER_MOLECULAR_VOLUME, T);
    expect(piVH01 / 1e6).toBeCloseTo(0.2478, 3);
    expect((piLat01 - piVH01) / piVH01).toBeCloseTo(0.0009, 3);

    const c10 = 1.0 * 1e3 * N_A;
    const x10 = c10 * WATER_MOLECULAR_VOLUME;
    const piVH10 = osmoticPressure(c10, T);
    const piLat10 = latticeOsmoticPressure(x10, WATER_MOLECULAR_VOLUME, T);
    expect(piVH10 / 1e6).toBeCloseTo(2.478, 2);
    expect(piLat10 / 1e6).toBeCloseTo(2.5004, 3);
    expect((piLat10 - piVH10) / piVH10).toBeCloseTo(0.0091, 3);

    const readings = osmosisReadings([0.1, 0.2, 0.5], T, 0.03, uniform(13));
    expect(readings).toHaveLength(3);
    expect(readings[0]).toBeGreaterThan(0.2e6);
    expect(readings[2]).toBeGreaterThan(1.0e6);
  });

  it('guards against invalid physical inputs', () => {
    expect(() => quantumConcentration(0, ARGON_MASS)).toThrow(RangeError);
    expect(() => idealGasMu(-1, 300, ARGON_MASS)).toThrow(RangeError);
    expect(() => latticeGasMu(101, 100, 0, 300)).toThrow(RangeError);
    expect(() => latticeOsmoticPressure(1, WATER_MOLECULAR_VOLUME, 298)).toThrow(RangeError);
    expect(() => osmoticPressure(-1, 298)).toThrow(RangeError);
    expect(() => massActionRatio(0, 300, 0)).toThrow(RangeError);
  });
});
