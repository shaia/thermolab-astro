import { describe, expect, it } from 'vitest';
import {
  C_LIGHT,
  ELECTRON_VOLT,
  K_B,
  M_ELECTRON,
  M_HELIUM4,
  N_A,
  PLANCK_H,
  R_GAS,
  SILVER_CP_DATA,
  SILVER_DENSITY,
  SILVER_MOLAR_MASS,
  SOLAR_MASS,
  ZETA_3_2,
  ZETA_5_2,
  becTc,
  boseEinstein,
  condensateFraction,
  countBoxStates,
  countStates,
  degeneracyParameter,
  electronicHeatCapacity,
  erfc,
  explicitOccupation,
  fermiDirac,
  fermiEnergy,
  fermiGasAtReducedT,
  fermiGasEnergy,
  fermiGasPressure,
  fermiTemperature,
  fermiVelocity,
  finiteBoxCondensateFraction,
  fitMetalHeatCapacity,
  freeElectronGamma,
  idealQuantumGas,
  maxwellBoltzmann,
  occupationIntegral,
  occupationVariance,
  sampleOccupation,
  silverMolarCp,
  smoothStateCount,
  solveEta,
  solveMu,
  syntheticMetalHeatCapacity,
  thermalWavelength,
  whiteDwarf,
} from '../../src/physics/quantum';

describe('quantum statistics: counting, occupations, box states, and occupation integrals', () => {
  it('reproduces two-particle counting (4/3/1), explicit grand sums, sampling, and the classical corner', () => {
    // Two particles in two states: 4 / 3 / 1; three in three: 27 / 10 / 1
    expect(countStates(2, 2, 'mb')).toBe(4);
    expect(countStates(2, 2, 'be')).toBe(3);
    expect(countStates(2, 2, 'fd')).toBe(1);
    expect(countStates(3, 3, 'mb')).toBe(27);
    expect(countStates(3, 3, 'be')).toBe(10);
    expect(countStates(3, 3, 'fd')).toBe(1);

    // Explicit grand-canonical sum reproduces closed forms and variances to machine precision
    const T = 300;
    for (const x of [0.05, 0.5, 2.0, 10.0]) {
      const eps = x * K_B * T;
      for (const stats of ['be', 'fd', 'mb'] as const) {
        const exp = explicitOccupation(eps, 0, T, stats);
        const closed =
          stats === 'be'
            ? boseEinstein(eps, 0, T)
            : stats === 'fd'
              ? fermiDirac(eps, 0, T)
              : maxwellBoltzmann(eps, 0, T);
        const closedVar = occupationVariance(eps, 0, T, stats);
        expect(Math.abs(exp.mean - closed)).toBeLessThan(1e-12 * Math.max(1, closed));
        expect(Math.abs(exp.variance - closedVar)).toBeLessThan(1e-12 * Math.max(1, closedVar));
      }
      // Ordering n_BE > n_MB > n_FD everywhere
      expect(boseEinstein(eps, 0, T)).toBeGreaterThan(maxwellBoltzmann(eps, 0, T));
      expect(maxwellBoltzmann(eps, 0, T)).toBeGreaterThan(fermiDirac(eps, 0, T));
    }

    // Random occupation sampling at x = 0.5 matches analytic BE mean & variance
    const draws = sampleOccupation(0.5 * K_B * T, 0, T, 'be', 50_000, 17);
    let sum = 0;
    for (let i = 0; i < draws.length; i++) sum += draws[i];
    const mean = sum / draws.length;
    let ss = 0;
    for (let i = 0; i < draws.length; i++) ss += (draws[i] - mean) ** 2;
    const variance = ss / draws.length;
    const exactMean = boseEinstein(0.5 * K_B * T, 0, T);
    const exactVar = occupationVariance(0.5 * K_B * T, 0, T, 'be');
    expect(Math.abs(mean - exactMean) / exactMean).toBeLessThan(0.02);
    expect(Math.abs(variance - exactVar) / exactVar).toBeLessThan(0.04);

    // Classical corner: at e^x = 100 (x = ln 100), BE and FD agree with MB within ~1%
    const xDilute = Math.log(100);
    const nMb = maxwellBoltzmann(xDilute * K_B * T, 0, T);
    expect(boseEinstein(xDilute * K_B * T, 0, T) / nMb).toBeCloseTo(100 / 99, 12);
    expect(fermiDirac(xDilute * K_B * T, 0, T) / nMb).toBeCloseTo(100 / 101, 12);
  });

  it('counts discrete box states vs smooth octant and evaluates F_s(eta) and zeta values accurately', () => {
    // High-precision erfc check
    expect(erfc(0)).toBe(1);
    expect(erfc(1)).toBeCloseTo(0.15729920705028513, 14);
    expect(erfc(3)).toBeCloseTo(2.209049699858544e-5, 16);

    // Discrete box count falls short of smooth octant by ~(9/4)/|n|
    const side = 0.01;
    const eps1 = (PLANCK_H / (2 * side)) ** 2 / (2 * M_HELIUM4);
    for (const r of [20, 80, 320]) {
      const exact = countBoxStates(side, M_HELIUM4, eps1 * r * r, 1);
      const smooth = smoothStateCount(side, M_HELIUM4, eps1 * r * r, 1);
      const shortfall = (smooth - exact) / smooth;
      expect(shortfall * r).toBeCloseTo(2.25, 1);
    }

    // Quadrature reproduces zeta(3/2) and zeta(5/2) to > 12 digits with no zeta input
    expect(occupationIntegral(0, 'be', 1.5, 256)).toBeCloseTo(ZETA_3_2, 12);
    expect(occupationIntegral(0, 'be', 2.5, 256)).toBeCloseTo(ZETA_5_2, 12);
    // Classical integral F_s(eta) = e^eta
    expect(occupationIntegral(-2.3, 'mb', 1.5, 256)).toBeCloseTo(Math.exp(-2.3), 13);

    // Solver matches module 13 classical mu = k_B T ln(n lambda^3 / g_s) and table values
    expect(solveEta(0.01, 'mb', 256)).toBeCloseTo(Math.log(0.01), 12);
    expect(solveEta(1.0, 'be', 256)).toBeCloseTo(-0.35866, 4);
    expect(solveEta(1.0, 'fd', 256)).toBeCloseTo(0.34875, 4);
    expect(solveEta(10.0, 'be', 256)).toBe(0);
    expect(solveEta(10.0, 'fd', 512)).toBeCloseTo(5.456, 2);

    // Planck spectrum is the mu = 0 Bose-Einstein occupation times photon mode density
    const tSun = 5772;
    const nu = 3e14;
    const uNuViaBe = ((8 * Math.PI * nu * nu) / C_LIGHT ** 3) * PLANCK_H * nu * boseEinstein(PLANCK_H * nu, 0, tSun);
    const uNuDirect = ((8 * Math.PI * PLANCK_H * nu ** 3) / C_LIGHT ** 3) / Math.expm1((PLANCK_H * nu) / (K_B * tSun));
    expect(Math.abs(uNuViaBe - uNuDirect) / uNuDirect).toBeLessThan(1e-14);
  });
});

describe('Bose–Einstein condensation, Fermi sea, NIST silver electrons, and white dwarfs', () => {
  it('computes BEC T_c, condensate fraction, pressure below T_c, and finite-box rounding', () => {
    // Liquid He-4 ideal-gas T_c = 3.15 K (vs measured lambda point 2.177 K)
    const nHe = 146.1 / M_HELIUM4;
    const tcHe = becTc(nHe, M_HELIUM4, 1);
    expect(tcHe).toBeCloseTo(3.15, 2);

    // Rubidium-87 at n = 1e20 m^-3: T_c ≈ 398 nK; Sodium-23 at 1e20 m^-3: T_c ≈ 1.505 uK
    expect(becTc(1e20, 1.443e-25, 1) * 1e9).toBeCloseTo(398.4, 0);
    expect(becTc(1e20, 3.82e-26, 1) * 1e6).toBeCloseTo(1.505, 2);

    // Below T_c: condensate fraction = 1 - (T/T_c)^(3/2), P = zeta(5/2) k_B T / lambda^3
    const halfGas = idealQuantumGas(nHe, tcHe / 2, M_HELIUM4, 'be', 1, 512);
    expect(halfGas.condensateFraction).toBeCloseTo(condensateFraction(tcHe / 2, tcHe), 6);
    expect(halfGas.condensateFraction).toBeCloseTo(1 - 0.5 ** 1.5, 6);
    const lamHalf = thermalWavelength(tcHe / 2, M_HELIUM4);
    expect(halfGas.pressure).toBeCloseTo((ZETA_5_2 * K_B * (tcHe / 2)) / lamHalf ** 3, -2);
    // At T_c, P / (n k_B T_c) = zeta(5/2) / zeta(3/2) ≈ 0.5135
    const atTc = idealQuantumGas(nHe, tcHe, M_HELIUM4, 'be', 1, 512);
    expect(atTc.pressure / atTc.classicalPressure).toBeCloseTo(ZETA_5_2 / ZETA_3_2, 4);

    // Finite hard-walled box condenses earlier and smoothly approaches ideal curve as N grows
    const [f1k, f1kTc] = finiteBoxCondensateFraction(1000, [0.5, 1.0]);
    const [f10k, f10kTc] = finiteBoxCondensateFraction(10_000, [0.5, 1.0]);
    expect(f1k).toBeCloseTo(0.782, 2);
    expect(f1kTc).toBeCloseTo(0.3225, 3);
    expect(f10k).toBeCloseTo(0.732, 2);
    expect(f10kTc).toBeCloseTo(0.198, 2);
    expect(f1k).toBeGreaterThan(f10k);
    expect(f10k).toBeGreaterThan(1 - 0.5 ** 1.5);
  });

  it('computes copper Fermi sea, Sommerfeld heat capacity, NIST silver gamma fit, and white dwarf radius', () => {
    // Copper conduction electrons (n = 8.49e28 m^-3, g_s = 2)
    const nCu = 8.49e28;
    expect(degeneracyParameter(nCu, 300, M_ELECTRON)).toBeCloseTo(6800, -2);
    expect(fermiEnergy(nCu, M_ELECTRON, 2) / ELECTRON_VOLT).toBeCloseTo(7.04, 2);
    expect(fermiTemperature(nCu, M_ELECTRON, 2)).toBeCloseTo(81_700, -2);
    expect(fermiVelocity(nCu, M_ELECTRON, 2) / 1e6).toBeCloseTo(1.57, 2);
    expect(fermiGasEnergy(nCu, M_ELECTRON, 2) / ELECTRON_VOLT).toBeCloseTo(4.226, 2);
    expect(fermiGasPressure(nCu, M_ELECTRON, 2) / 1e10).toBeCloseTo(3.83, 2);

    // Electronic heat capacity at 300 K is ~0.151 J/(mol K) (0.6% of Dulong-Petit 3R)
    const tfCu = fermiTemperature(nCu, M_ELECTRON, 2);
    const cElCu = electronicHeatCapacity(300, tfCu, N_A);
    expect(cElCu).toBeCloseTo(0.151, 3);
    expect(cElCu / (3 * R_GAS)).toBeCloseTo(0.00604, 4);

    // Fermi gas numerical curve matches Sommerfeld low-T and classical 3/2 high-T
    const lowF = fermiGasAtReducedT(0.02);
    expect(lowF.muOverEf).toBeCloseTo(1 - (Math.PI * Math.PI * 0.02 * 0.02) / 12, 4);
    expect(lowF.cvOverNkB / (0.5 * Math.PI * Math.PI * 0.02)).toBeCloseTo(1, 2);
    const highF = fermiGasAtReducedT(5.0);
    expect(highF.cvOverNkB).toBeCloseTo(1.5, 1);

    // Silver NIST low-T (1-6 K) C/T vs T^2 fit recovers gamma = 0.651 mJ/(mol K^2) vs free-electron 0.643
    const lowAg = SILVER_CP_DATA.filter((p) => p.t <= 6);
    const fitAg = fitMetalHeatCapacity(
      lowAg.map((p) => p.t),
      lowAg.map((p) => silverMolarCp(p.cpJKgK)),
      N_A,
    );
    expect(fitAg.gamma * 1000).toBeCloseTo(0.651, 3);
    expect(fitAg.debyeTemperature).toBeCloseTo(226.0, 0);

    const nAg = (SILVER_DENSITY / SILVER_MOLAR_MASS) * N_A;
    const gammaFreeAg = freeElectronGamma(nAg, 1, M_ELECTRON);
    expect(gammaFreeAg * 1000).toBeCloseTo(0.643, 3);
    expect(fitAg.gamma / gammaFreeAg).toBeCloseTo(1.01, 2);

    // Seed-independent synthetic metal fit recovery
    const ts = [1, 2, 3, 4, 5, 6];
    for (const seed of [11, 29, 73]) {
      const cSynth = syntheticMetalHeatCapacity(ts, 0.65e-3, 226, seed, N_A, 0.01);
      const f = fitMetalHeatCapacity(ts, cSynth, N_A);
      expect(Math.abs(f.gamma * 1000 - 0.65)).toBeLessThan(0.05);
    }

    // Solve mu matches copper Fermi energy at low T
    const muCuLow = solveMu(nCu, 1000, M_ELECTRON, 'fd', 2, 512);
    expect(muCuLow / fermiEnergy(nCu, M_ELECTRON, 2)).toBeCloseTo(1, 3);

    // White dwarf of 1 solar mass: R ≈ 7200 km, p_F / (m_e c) ≈ 0.86
    const wd = whiteDwarf(SOLAR_MASS, 0.5);
    expect(wd.radius / 1000).toBeCloseTo(7200, -2);
    expect(wd.relativity).toBeCloseTo(0.86, 2);
  });
});
