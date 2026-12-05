import { describe, expect, it } from 'vitest';
import { initialiseGas, uniform } from '../../src/physics/kinetics';
import { scalingExponent } from '../../src/physics/sampling';
import {
  agreesWith,
  ARGON_MASS,
  avogadroFromDiffusion,
  binnedVarianceEstimate,
  boxGasTrace,
  chapmanEnskogEstimates,
  consistentWith,
  dFromHistogram,
  dFromMsd,
  dFromVacf,
  diffusionGreensFunction,
  einsteinDiffusion,
  energyFluctuationCv,
  erf,
  erfc,
  fitBinnedGaussianVariance,
  GAS_SPECIES,
  GAS_TRANSPORT_DATA,
  gasEnergySamples,
  greenKuboRunning,
  hardSphereCrossSection,
  K_B,
  kineticEstimates,
  knudsenNumber,
  meanFreePath,
  meanSpeed3d,
  msd,
  N_A,
  PERRIN_PROJECTIONS_DATA,
  persistentWalkD,
  persistentWalkMsd,
  stepProfile,
  stokesFriction,
  twoLevelEnergySamples,
  twoLevelHeatCapacity,
  twoLevelMeanEnergy,
  twoLevelRelativeFluctuation,
  velocityAutocorrelation,
  walkerTrajectories,
  walkerVelocities,
} from '../../src/physics/transport';

describe('fluctuation–response heat capacity and N^(-1/2) law', () => {
  it('measures ideal-gas and two-level C_V from canonical energy noise alone, fails microcanonically, and obeys N^(-1/2)', () => {
    const rand = uniform(1801);

    // 100 argon atoms drawn canonically in 3D: C_V ≈ 1.5 N k_B
    const eGas = gasEnergySamples(100, 300, ARGON_MASS, 4000, rand, 3, false, false);
    const cvGas = energyFluctuationCv(eGas, 300);
    expect(agreesWith({ value: cvGas.value / (100 * K_B), error: cvGas.error / (100 * K_B) }, 1.5, 3)).toBe(true);

    // 4 atoms with net momentum removed: C_V = (3/2)(N - 1) k_B = 1.125 N k_B
    const eDrift = gasEnergySamples(4, 300, ARGON_MASS, 8000, rand, 3, false, true);
    const cvDrift = energyFluctuationCv(eDrift, 300);
    expect(agreesWith({ value: cvDrift.value / (4 * K_B), error: cvDrift.error / (4 * K_B) }, 1.125, 3)).toBe(true);

    // Microcanonical draw has zero energy variance
    const eMicro = gasEnergySamples(100, 300, ARGON_MASS, 200, rand, 3, true, false);
    const cvMicro = energyFluctuationCv(eMicro, 300);
    expect(cvMicro.value).toBeLessThan(1e-25);

    // 1000 two-level systems near the Schottky peak (k_B T / Delta = 0.42)
    const gap = 1e-21;
    const temp = (0.42 * gap) / K_B;
    const eTwo = twoLevelEnergySamples(1000, gap, temp, 4000, rand);
    const cvTwo = energyFluctuationCv(eTwo, temp);
    const exactCv = twoLevelHeatCapacity(1000, gap, temp);
    expect(exactCv / (1000 * K_B)).toBeCloseTo(0.439, 3);
    expect(agreesWith(cvTwo, exactCv, 3)).toBe(true);

    // Relative fluctuation scales as N^(-1/2)
    const ns = [16, 64, 256, 1024, 4096];
    const rels = ns.map((n) => twoLevelRelativeFluctuation(n, gap, gap / K_B));
    expect(scalingExponent(ns, rels)).toBeCloseTo(-0.5, 10);
    expect(rels[0]).toBeCloseTo(0.412, 2);
    expect(rels[4]).toBeCloseTo(0.0258, 3);
    expect(twoLevelMeanEnergy(1000, gap, gap / K_B) / (1000 * gap)).toBeCloseTo(1 / (Math.E + 1), 12);
    // Low-T overflow/termination guards
    expect(twoLevelHeatCapacity(1000, gap, gap / (1000 * K_B))).toBe(0);
    const eFrozen = twoLevelEnergySamples(1000, gap, gap / (100 * K_B), 10, rand);
    expect(eFrozen[0]).toBe(0);
  });
});

describe('random walk, diffusion equation, Green–Kubo, and collisionless box', () => {
  it('measures D three consistent ways for independent and persistent walkers and checks step profile & erf', () => {
    // High-precision erf / erfc and Green's function / step profile checks
    expect(erf(0)).toBe(0);
    expect(erfc(0)).toBe(1);
    expect(erfc(1)).toBeCloseTo(0.15729920705028513, 14);
    expect(erfc(3)).toBeCloseTo(2.209049699858544e-5, 15);
    expect(stepProfile(0, 1, 1)).toBeCloseTo(0.5, 14);
    // Quarter-strength contour at x = 0.95387255 sqrt(D t)
    expect(stepProfile(0.95387255, 1, 1)).toBeCloseTo(0.25, 6);
    expect(stepProfile(0.95387255 * 2, 4, 1)).toBeCloseTo(0.25, 6);
    expect(diffusionGreensFunction(0, 10, 0.5)).toBeCloseTo(1 / Math.sqrt(20 * Math.PI), 14);

    // Independent walkers: exact D = 0.5
    const nW = 2000;
    const nS = 400;
    const rand1 = uniform(1802);
    const traj = walkerTrajectories(nW, nS, 1, rand1, 0);
    const vel = walkerVelocities(traj, nW, 1);
    const dMsd = dFromMsd(traj, nW, 1, 0.1, 20);
    const dHist = dFromHistogram(traj, nW, 1, [0.25, 0.5, 0.75, 1.0], 40, 2.0, 20);
    const dVacf = dFromVacf(vel, nW, 1, 40, 20);
    expect(agreesWith(dMsd, 0.5, 3)).toBe(true);
    expect(agreesWith(dHist, 0.5, 3)).toBe(true);
    expect(agreesWith(dVacf, 0.5, 3)).toBe(true);
    expect(consistentWith(dMsd, dHist, 3)).toBe(true);
    expect(consistentWith(dMsd, dVacf, 3)).toBe(true);

    // Persistent walkers q = 0.9: exact D = 0.5 * 1.9 / 0.1 = 9.5
    const q = 0.9;
    expect(persistentWalkD(1, 1, q)).toBeCloseTo(9.5, 12);
    expect(persistentWalkMsd(1, 1, q)).toBeCloseTo(1, 12);
    expect(persistentWalkMsd(2, 1, q)).toBeCloseTo(3.8, 12);
    const rand2 = uniform(1803);
    const pTraj = walkerTrajectories(2000, 600, 1, rand2, q);
    const pVel = walkerVelocities(pTraj, 2000, 1);
    const vacfP = velocityAutocorrelation(pVel, 2000, 50);
    expect(vacfP[0]).toBeCloseTo(1, 12);
    expect(vacfP[1]).toBeCloseTo(q, 2);
    expect(vacfP[5]).toBeCloseTo(q ** 5, 2);
    const gkRun = greenKuboRunning(vacfP, 1);
    expect(gkRun[50]).toBeCloseTo(9.5, 0);
    const dVacfP = dFromVacf(pVel, 2000, 1, 60, 20);
    const dMsdP = dFromMsd(pTraj, 2000, 1, 0.2, 20);
    expect(agreesWith(dVacfP, 9.5, 3)).toBe(true);
    expect(agreesWith(dMsdP, 9.5, 3)).toBe(true);

    // Collisionless box gas saturates near L^2 / 6 with negative VACF bounce
    const rand3 = uniform(1804);
    const boxL = 1e-6;
    const gas = initialiseGas(120, [boxL, boxL], 300, ARGON_MASS, rand3, {
      fixTemperature: false,
      removeDrift: false,
    });
    const trace = boxGasTrace(gas, 2e-10, 400);
    const boxMsd = msd(trace.x, 120);
    const lateMsd = boxMsd[400] / ((boxL * boxL) / 6);
    expect(lateMsd).toBeGreaterThan(0.75);
    expect(lateMsd).toBeLessThan(1.25);
    const boxVacf = velocityAutocorrelation(trace.vx, 120, 40);
    let minNormVacf = 1;
    for (let k = 1; k <= 40; k++) {
      const ratio = boxVacf[k] / boxVacf[0];
      if (ratio < minNormVacf) minNormVacf = ratio;
    }
    expect(minNormVacf).toBeLessThan(-0.2);
  });
});

describe('Einstein relation, Perrin 1909 gamboge data, and NIST dilute-gas transport', () => {
  it('reproduces Perrin 1909 N_A and worked-example Stokes–Einstein numbers', () => {
    // Worked example 5: 0.50 um bead in water at 293 K, eta = 1e-3 Pa s
    const zeta = stokesFriction(1e-3, 0.5e-6);
    const dBead = einsteinDiffusion(293, zeta);
    expect(dBead * 1e13).toBeCloseTo(4.29, 1);
    expect(Math.sqrt(2 * dBead * 30) * 1e6).toBeCloseTo(5.07, 1);

    // Perrin 1909 Series 1 Gaussian fit: <x^2> ≈ 50.4 ± 6.7 um^2 -> N_A ≈ (6.5 ± 0.9) × 10^23
    const varUm2 = fitBinnedGaussianVariance(
      PERRIN_PROJECTIONS_DATA.edgesUm,
      PERRIN_PROJECTIONS_DATA.firstFound,
    );
    expect(varUm2).toBeCloseTo(50.4, 0);
    const estVar = binnedVarianceEstimate(
      PERRIN_PROJECTIONS_DATA.edgesUm,
      PERRIN_PROJECTIONS_DATA.firstFound,
      uniform(1805),
      200,
    );
    expect(estVar.value).toBeCloseTo(50.4, 0);
    expect(estVar.error).toBeGreaterThan(3);
    expect(estVar.error).toBeLessThan(12);

    const dPerrin = (varUm2 * 1e-12) / (2 * PERRIN_PROJECTIONS_DATA.dtS);
    const naPerrin = avogadroFromDiffusion(
      dPerrin,
      PERRIN_PROJECTIONS_DATA.firstTemperatureK,
      PERRIN_PROJECTIONS_DATA.firstViscosityPaS,
      PERRIN_PROJECTIONS_DATA.radiusM,
    );
    expect(naPerrin / 1e23).toBeCloseTo(6.5, 0);
    expect(Math.abs(naPerrin - N_A) / N_A).toBeLessThan(0.15);

    // Perrin Series 2 fits near 37 um^2
    const var2Um2 = fitBinnedGaussianVariance(
      PERRIN_PROJECTIONS_DATA.edgesUm,
      PERRIN_PROJECTIONS_DATA.secondFound,
    );
    expect(var2Um2).toBeCloseTo(37.4, 0);
  });

  it('reproduces dilute-gas mean free path, viscosity density independence, and NIST ratios', () => {
    // van der Waals diameters match module 18 table: He 0.266, N2 0.313, Ar 0.294 nm
    expect(GAS_SPECIES.He.vdwDiameterM * 1e9).toBeCloseTo(0.266, 3);
    expect(GAS_SPECIES.N2.vdwDiameterM * 1e9).toBeCloseTo(0.313, 3);
    expect(GAS_SPECIES.Ar.vdwDiameterM * 1e9).toBeCloseTo(0.294, 3);

    // Nitrogen at 0 C, 1 atm: lambda ≈ 85-87 nm, vbar ≈ 454 m/s, collision rate ≈ 5.3e9 s^-1
    const nStp = 101_325 / (K_B * 273.15);
    const sigmaN2 = hardSphereCrossSection(GAS_SPECIES.N2.vdwDiameterM);
    const kN2Stp = kineticEstimates(nStp, 273.15, GAS_SPECIES.N2.massKg, sigmaN2, 2.5 * K_B);
    expect(kN2Stp.meanFreePath * 1e9).toBeCloseTo(85.7, 0);
    expect(kN2Stp.meanSpeed).toBeCloseTo(454, 0);
    expect(kN2Stp.collisionRate / 1e9).toBeCloseTo(5.3, 1);

    // Density independence: doubling density leaves eta and kappa identical
    const kDouble = kineticEstimates(2 * nStp, 273.15, GAS_SPECIES.N2.massKg, sigmaN2, 2.5 * K_B);
    expect(kDouble.viscosity).toBeCloseTo(kN2Stp.viscosity, 14);
    expect(kDouble.thermalConductivity).toBeCloseTo(kN2Stp.thermalConductivity, 14);
    expect(kDouble.meanFreePath).toBeCloseTo(kN2Stp.meanFreePath / 2, 14);

    // Vacuum chamber Knudsen number (Worked Example 3: 300 K, 1e-4 Pa, d = 0.31 nm, L = 0.30 m)
    const nVac = 1e-4 / (K_B * 300);
    const lamVac = meanFreePath(nVac, hardSphereCrossSection(0.31e-9));
    expect(lamVac).toBeCloseTo(97, 0);
    expect(knudsenNumber(lamVac, 0.3)).toBeCloseTo(323, -1);

    // Compare 300 K, 0.1 MPa estimates against NIST data table
    for (const id of ['He', 'N2', 'Ar'] as const) {
      const sp = GAS_SPECIES[id];
      const rows = GAS_TRANSPORT_DATA[id];
      expect(rows.length).toBe(37);
      const p01 = rows.find((r) => r.pressureMPa === 0.1)!;
      const p10 = rows.find((r) => r.pressureMPa === 1.0)!;
      const n300 = p01.densityKgM3 / sp.massKg;
      const est = kineticEstimates(
        n300,
        300,
        sp.massKg,
        hardSphereCrossSection(sp.vdwDiameterM),
        sp.cvOverKb * K_B,
      );
      const ce = chapmanEnskogEstimates(n300, 300, sp.massKg, sp.vdwDiameterM, sp.cvOverKb * K_B);
      expect(ce.viscosity / est.viscosity).toBeCloseTo(1.473, 3);

      // Viscosity changes by < 1% across the decade 0.1 -> 1 MPa
      const fracChange = (p10.viscosityUPaS - p01.viscosityUPaS) / p01.viscosityUPaS;
      expect(fracChange).toBeLessThan(0.01);

      // Eucken ratio kappa / (eta c_v) is ~2.51 for monatomic He, Ar and ~1.95 for diatomic N2
      const eucken = p01.conductivityWMK / (p01.viscosityUPaS * 1e-6 * p01.cvJGK * 1000);
      if (id === 'N2') {
        expect(eucken).toBeCloseTo(1.95, 2);
      } else {
        expect(eucken).toBeCloseTo(2.51, 2);
      }
    }
    expect(meanSpeed3d(300, GAS_SPECIES.Ar.massKg)).toBeCloseTo(399, 0);
  });
});
