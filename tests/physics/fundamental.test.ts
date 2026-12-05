import { describe, expect, it } from 'vitest';
import {
  K_B,
  M_ARGON,
  M_HELIUM,
  N_A,
  PLANCK_H,
  R_GAS,
  chemicalPotentialOf,
  compositeEntropyA,
  compositeEntropyB,
  compositeSlopesA,
  compositeSlopesB,
  compositeTotalEntropy,
  contactEntropyProduction,
  einsteinSolid,
  einsteinSolidEntropy,
  einsteinSolidTemperature,
  energyScan,
  entropyCurvature,
  entropySlopes,
  eulerResidual,
  exactEinsteinLogMultiplicity,
  freeExpansionEntropy,
  gibbsDuhemResidual,
  heatCapacityOf,
  isStable,
  isothermalCompressibilityOf,
  logGamma,
  monatomicIdealGas,
  pressureOf,
  releaseComposite,
  runEntropyLedger,
  sackurTetrodeEntropy,
  selfGravitatingEntropy,
  selfGravitatingGas,
  temperatureOf,
  thermalWavelength,
  type Composite,
} from '../../src/physics/fundamental';

describe('fundamental relations and exact combinatorics', () => {
  it('computes logGamma and exact Einstein combinatorial entropy accurately', () => {
    // Γ(1)=1, Γ(5)=24, Γ(10)=362880
    expect(logGamma(1)).toBeCloseTo(0, 12);
    expect(logGamma(5)).toBeCloseTo(Math.log(24), 12);
    expect(logGamma(10)).toBeCloseTo(Math.log(362880), 12);
    expect(logGamma(0.5)).toBeCloseTo(0.5 * Math.log(Math.PI), 12);

    // Exact Ω(q, n) = C(q + n - 1, q): Ω(3, 4) = C(6, 3) = 20
    expect(Math.exp(exactEinsteinLogMultiplicity(3, 4))).toBeCloseTo(20, 10);
    expect(exactEinsteinLogMultiplicity(0, 100)).toBe(0);
  });

  it('reproduces standard Sackur-Tetrode molar entropy for argon and helium at 298.15 K, 1 bar', () => {
    const T = 298.15;
    const P = 1e5; // 1 bar
    const U = 1.5 * R_GAS * T;
    const V = (R_GAS * T) / P;

    const sAr = sackurTetrodeEntropy(U, V, N_A, M_ARGON);
    const sHe = sackurTetrodeEntropy(U, V, N_A, M_HELIUM);
    // NIST standard molar entropies at 298.15 K, 1 bar: Ar = 154.845 J/(mol K), He = 126.153 J/(mol K)
    expect(sAr).toBeCloseTo(154.845, 2);
    expect(sHe).toBeCloseTo(126.153, 2);

    // Argon thermal wavelength at 298.15 K is ~16.00 pm
    const lamAr = thermalWavelength(M_ARGON, T);
    expect(lamAr * 1e12).toBeCloseTo(16.0, 2);

    // Extensivity of Sackur-Tetrode: doubling (U, V, N) doubles S exactly
    const sAr2 = sackurTetrodeEntropy(2 * U, 2 * V, 2 * N_A, M_ARGON);
    expect(sAr2 / sAr).toBeCloseTo(2, 12);
  });

  it('matches analytic slopes T, P, mu for Sackur-Tetrode and Einstein solid', () => {
    const T0 = 300;
    const P0 = 1e5;
    const N = N_A;
    const U0 = 1.5 * N * K_B * T0;
    const V0 = (N * K_B * T0) / P0;
    const gas = monatomicIdealGas(M_ARGON);

    const sl = entropySlopes(gas, U0, V0, N);
    expect(sl.temperature).toBeCloseTo(T0, 4);
    expect(sl.pressure / P0).toBeCloseTo(1, 6);

    const lam = thermalWavelength(M_ARGON, T0);
    const muAnalytic = K_B * T0 * Math.log((N * lam * lam * lam) / V0);
    expect(sl.chemicalPotential / muAnalytic).toBeCloseTo(1, 6);
    expect(sl.chemicalPotential).toBeLessThan(0);

    // Individual slope helpers agree
    expect(temperatureOf(gas, U0, V0, N)).toBeCloseTo(sl.temperature, 10);
    expect(pressureOf(gas, U0, V0, N)).toBeCloseTo(sl.pressure, 6);
    expect(chemicalPotentialOf(gas, U0, V0, N)).toBeCloseTo(sl.chemicalPotential, 12);

    // Einstein solid: exact analytic T(U, n) vs numerical 1/(dS/dU)
    const eps = 5 * K_B;
    const solid = einsteinSolid(eps);
    const u = 1000 * eps;
    const n = 200;
    const tAnalytic = einsteinSolidTemperature(u, n, eps);
    const tNum = temperatureOf(solid, u, 1, n);
    expect(tNum / tAnalytic).toBeCloseTo(1, 6);
    // High-T equipartition + half-quantum correction: T ≈ (q/n + 1/2) * (eps/k_B)
    expect(tAnalytic / 5).toBeCloseTo(5.485, 2);

    // Extensivity of Stirling-form Einstein solid
    expect(einsteinSolidEntropy(2 * u, 2 * n, eps) / einsteinSolidEntropy(u, n, eps)).toBeCloseTo(2, 12);
  });

  it('verifies Euler and Gibbs-Duhem residuals for extensive systems and Euler failure for gravity', () => {
    const T0 = 300;
    const P0 = 1e5;
    const U0 = 1.5 * R_GAS * T0;
    const V0 = (R_GAS * T0) / P0;
    const gas = monatomicIdealGas(M_ARGON);

    expect(eulerResidual(gas, U0, V0, N_A)).toBeLessThan(1e-7);

    const eps = 5 * K_B;
    const solid = einsteinSolid(eps);
    expect(eulerResidual(solid, 1000 * eps, 1, 200)).toBeLessThan(1e-7);

    // Gibbs-Duhem residual shrinks by ~4x when displacement step is halved (O(delta^2) midpoint error)
    const rBig = gibbsDuhemResidual(gas, U0, V0, N_A, 0.02 * U0, 0.01 * V0, 0, 1e-5);
    const rSmall = gibbsDuhemResidual(gas, U0, V0, N_A, 0.01 * U0, 0.005 * V0, 0, 1e-5);
    expect(rBig).toBeLessThan(1e-5);
    expect(rBig / rSmall).toBeGreaterThan(3.9);
    expect(rBig / rSmall).toBeLessThan(4.1);

    // Self-gravitating gas fails Euler homogeneity (degree != 1): |U - TS - mu N| / |U| = 2.0
    const star = selfGravitatingGas(1.0);
    expect(eulerResidual(star, -100, 1, 10)).toBeCloseTo(2.0, 5);
  });

  it('extracts heat capacity, compressibility, and stability from the curvature of S', () => {
    const T0 = 300;
    const P0 = 1e5;
    const U0 = 1.5 * R_GAS * T0;
    const V0 = (R_GAS * T0) / P0;
    const gas = monatomicIdealGas(M_ARGON);

    expect(entropyCurvature(gas, U0, V0, N_A)).toBeLessThan(0);
    expect(heatCapacityOf(gas, U0, V0, N_A) / (1.5 * R_GAS)).toBeCloseTo(1, 4);
    expect(isothermalCompressibilityOf(gas, U0, V0, N_A) * P0).toBeCloseTo(1, 4);
    expect(isStable(gas, U0, V0, N_A)).toBe(true);

    const eps = 5 * K_B;
    const solid = einsteinSolid(eps);
    expect(isStable(solid, 1000 * eps, 1, 200)).toBe(true);
    expect(heatCapacityOf(solid, 10000 * eps, 1, 200) / (200 * K_B)).toBeCloseTo(1, 2);

    // Self-gravitating gas: positive d^2S/dU^2 -> negative heat capacity C = -(3/2) N k_B and unstable
    const star = selfGravitatingGas(1.0);
    const nStar = 10;
    expect(selfGravitatingEntropy(-100, nStar, 1.0)).toBeGreaterThan(0);
    expect(entropyCurvature(star, -100, 1, nStar)).toBeGreaterThan(0);
    expect(heatCapacityOf(star, -100, 1, nStar) / (-1.5 * nStar * K_B)).toBeCloseTo(1, 4);
    expect(isStable(star, -100, 1, nStar)).toBe(false);
  });

  it('maximises total entropy under constraint release for Einstein solids and divided argon box', () => {
    // 1:10 Einstein solid split: peak at U_A / U_tot = 1 / 11
    const eps = 5 * K_B;
    const solid = einsteinSolid(eps);
    const pair: Composite = {
      relationA: solid,
      relationB: solid,
      a: { energy: 800 * eps, volume: 1, number: 100 },
      b: { energy: 300 * eps, volume: 1, number: 1000 },
    };
    const eqPair = releaseComposite(pair, ['energy']);
    expect(eqPair.a.energy / (1100 * eps)).toBeCloseTo(1 / 11, 6);
    expect(compositeSlopesA(eqPair).temperature / compositeSlopesB(eqPair).temperature).toBeCloseTo(1, 6);
    expect(compositeTotalEntropy(eqPair)).toBeGreaterThan(compositeTotalEntropy(pair));

    // Energy scan peak agrees with releaseComposite
    const scan = energyScan(pair, 401);
    let bestIdx = 0;
    for (let i = 1; i < scan.sTot.length; i++) {
      if (scan.sTot[i] > scan.sTot[bestIdx]) bestIdx = i;
    }
    expect(scan.uA[bestIdx] / (1100 * eps)).toBeCloseTo(1 / 11, 2);

    // Divided monatomic argon gas box (Problem 5 / Figure 2):
    // Side A: 1 mol at 300 K, V_A = 0.01 m^3; Side B: 1 mol at 600 K, V_B = 0.03 m^3
    const gas = monatomicIdealGas(M_ARGON);
    const box: Composite = {
      relationA: gas,
      relationB: gas,
      a: { energy: 1.5 * R_GAS * 300, volume: 0.01, number: N_A },
      b: { energy: 1.5 * R_GAS * 600, volume: 0.03, number: N_A },
    };

    // Stage 1: diathermal rigid wall -> equal T = 450 K, pressures still unequal
    const thermal = releaseComposite(box, ['energy']);
    const slTA = compositeSlopesA(thermal);
    const slTB = compositeSlopesB(thermal);
    expect(slTA.temperature).toBeCloseTo(450, 3);
    expect(slTB.temperature).toBeCloseTo(450, 3);
    expect(slTA.pressure / slTB.pressure).toBeCloseTo(3, 5);
    expect(compositeTotalEntropy(thermal)).toBeGreaterThan(compositeTotalEntropy(box));

    // Stage 2: diathermal movable wall -> equal T = 450 K AND equal P (V_A = V_B = 0.02 m^3),
    // and by Gibbs-Duhem / identical species, chemical potentials also match!
    const thermMech = releaseComposite(box, ['energy', 'volume']);
    const slMA = compositeSlopesA(thermMech);
    const slMB = compositeSlopesB(thermMech);
    expect(slMA.temperature).toBeCloseTo(450, 3);
    expect(slMB.temperature).toBeCloseTo(450, 3);
    expect(slMA.pressure / slMB.pressure).toBeCloseTo(1, 5);
    expect(thermMech.a.volume).toBeCloseTo(0.02, 6);
    expect(slMA.chemicalPotential / slMB.chemicalPotential).toBeCloseTo(1, 5);
    expect(compositeTotalEntropy(thermMech)).toBeGreaterThan(compositeTotalEntropy(thermal));

    // Releasing energy + particles on a fixed partition equalizes T and mu (and therefore P)
    const chemEq = releaseComposite(box, ['energy', 'particles']);
    expect(compositeSlopesA(chemEq).temperature).toBeCloseTo(450, 3);
    expect(compositeSlopesA(chemEq).chemicalPotential / compositeSlopesB(chemEq).chemicalPotential).toBeCloseTo(1, 5);
    expect(chemEq.a.number / (2 * N_A)).toBeCloseTo(0.25, 5);

    // Refuses ill-posed adiabatic piston and wall removal
    expect(() => releaseComposite(box, ['volume'])).toThrow(/energy/);
    expect(() => releaseComposite(box, ['particles'])).toThrow(/energy/);
    expect(() => releaseComposite(box, ['energy', 'volume', 'particles'])).toThrow(/wall/);

    // Sanity check subsystem entropy helpers
    expect(compositeEntropyA(box) + compositeEntropyB(box)).toBeCloseTo(compositeTotalEntropy(box), 10);
  });

  it('computes contact entropy production and free expansion entropy accurately', () => {
    // Mixing 1 kg of water at 300 K with 1 kg at 360 K (C = 4184 J/K each)
    const dsWater = contactEntropyProduction(4184, 300, 4184, 360);
    // Exact: 4184 * ln(330^2 / (300*360)) = 4184 * ln(108900 / 108000) ≈ 34.723 J/K
    expect(dsWater).toBeCloseTo(34.723, 2);
    expect(contactEntropyProduction(4184, 300, 4184, 300)).toBe(0);

    // Free expansion of 1 mol ideal gas doubling volume: R ln 2 ≈ 5.763 J/K
    expect(freeExpansionEntropy(N_A, 0.01, 0.02)).toBeCloseTo(R_GAS * Math.log(2), 6);
    expect(freeExpansionEntropy(N_A, 0.01, 0.02)).toBeCloseTo(5.763, 2);

    // Agree with direct Sackur-Tetrode difference at constant U, N
    const gas = monatomicIdealGas(M_ARGON);
    const u = 1.5 * R_GAS * 300;
    expect(gas(u, 0.02, N_A) - gas(u, 0.01, N_A)).toBeCloseTo(freeExpansionEntropy(N_A, 0.01, 0.02), 8);
  });

  it('tracks the exact Einstein entropy ledger on module 01 quantum exchange', () => {
    // Canonical parameters from lesson 09: nA=300 at 500 K, nB=100 at 250 K, eps/kB = 5 K, 300_000 steps
    const ledger = runEntropyLedger(300, 100, 500, 250, 5, 300000, 0);
    expect(ledger.tEq).toBeCloseTo(437.5, 6);
    expect(ledger.tA.length).toBe(300001);
    expect(ledger.deltaSOverKb.length).toBe(300001);
    expect(ledger.deltaSOverKb[0]).toBe(0);

    // Three predictions hierarchy: exact (15.27) < Stirling (15.69) < constant-C contact (15.90)
    expect(ledger.maxExactDeltaSOverKb).toBeCloseTo(15.27, 2);
    expect(ledger.stirlingDeltaSOverKb).toBeCloseTo(15.69, 2);
    expect(ledger.contactDeltaSOverKb).toBeCloseTo(15.90, 2);
    expect(ledger.stirlingDeltaSOverKb).toBeGreaterThan(ledger.maxExactDeltaSOverKb);
    expect(ledger.contactDeltaSOverKb).toBeGreaterThan(ledger.stirlingDeltaSOverKb);

    // The microscopic trajectory reaches near the ceiling without ever exceeding it, and exhibits small downward dips
    let trajMax = -Infinity;
    for (let i = 0; i < ledger.deltaSOverKb.length; i++) {
      if (ledger.deltaSOverKb[i] > trajMax) trajMax = ledger.deltaSOverKb[i];
    }
    expect(trajMax).toBeLessThanOrEqual(ledger.maxExactDeltaSOverKb + 1e-12);
    expect(ledger.finalExactDeltaSOverKb).toBeGreaterThan(ledger.maxExactDeltaSOverKb - 0.5);
    expect(ledger.downStepFraction).toBeGreaterThan(0.15);
    expect(ledger.downStepFraction).toBeLessThan(0.22);
    expect(ledger.maxSingleStepDrop).toBeGreaterThan(0.005);
    expect(ledger.maxSingleStepDrop).toBeLessThan(0.02);
    expect(ledger.maxDrawdown).toBeGreaterThan(0.05);
    expect(ledger.maxDrawdown).toBeLessThan(0.25);

    // Deterministic for the same seed
    const again = runEntropyLedger(300, 100, 500, 250, 5, 1000, 0);
    const again2 = runEntropyLedger(300, 100, 500, 250, 5, 1000, 0);
    expect(again.finalExactDeltaSOverKb).toBe(again2.finalExactDeltaSOverKb);
    expect(PLANCK_H).toBeCloseTo(6.62607015e-34, 42);
  });
});
