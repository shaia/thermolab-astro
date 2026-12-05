import { describe, expect, it } from 'vitest';
import {
  CMB_FIRAS_DATA,
  C_LIGHT,
  DUAL_PEAK_RATIO,
  K_B,
  MJY_SR_TO_SI,
  N_A,
  PLANCK_H,
  RADIATION_CONSTANT,
  R_GAS,
  SILVER_CP_DATA,
  STEFAN_BOLTZMANN,
  WIEN_B,
  WIEN_X_LAMBDA,
  WIEN_X_NU,
  bandFraction,
  countCavityModes,
  debyeHeatCapacity,
  debyeLowT,
  debyeTemperature,
  einsteinHeatCapacity,
  energyDensity,
  fitBlackbodyTemperature,
  fitDebyeTemperature,
  fitEinsteinTemperature,
  greenhouseSurfaceTemperature,
  integrateULambda,
  meanModeEnergy,
  modeCountSmooth,
  modeOccupation,
  photonGas,
  photonNumberDensity,
  planckULambda,
  planckUNu,
  radiatedFlux,
  rayleighJeansUNu,
  silverLatticeCp,
  silverMolarCp,
  stefanBoltzmannCheck,
  syntheticHeatCapacity,
  wavenumberCmToHz,
  wienPeakLambda,
  wienPeakNu,
} from '../../src/physics/radiation';

describe('thermal radiation: mode occupation, cavity modes, Planck spectrum, and Wien peaks', () => {
  it('matches classical and quantum limits for one mode and reproduces cavity mode counting', () => {
    const T = 300;
    // Cheap quantum h nu << k_B T -> k_B T
    const nuLow = (1e-4 * K_B * T) / PLANCK_H;
    expect(meanModeEnergy(nuLow, T) / (K_B * T)).toBeCloseTo(1, 3);
    expect(meanModeEnergy(0, T)).toBeCloseTo(K_B * T, 15);
    // Expensive quantum h nu = 3 k_B T -> 3 / (e^3 - 1)
    expect(modeOccupation(3 * K_B * T, T)).toBeCloseTo(1 / (Math.exp(3) - 1), 12);
    expect(meanModeEnergy((3 * K_B * T) / PLANCK_H, T) / (K_B * T)).toBeCloseTo(
      3 / (Math.exp(3) - 1),
      12,
    );
    // Rayleigh-Jeans agrees at low nu and blows up above Planck at high nu
    expect(rayleighJeansUNu(nuLow, T) / planckUNu(nuLow, T)).toBeCloseTo(1, 3);
    const nuHigh = (5 * K_B * T) / PLANCK_H;
    expect(rayleighJeansUNu(nuHigh, T)).toBeGreaterThan(20 * planckUNu(nuHigh, T));

    // Exact cavity lattice count vs smooth continuum count N(nu) = (8 pi V / 3 c^3) nu^3
    const side = 0.01;
    const nuCut = (200 * C_LIGHT) / (2 * side);
    const exact = countCavityModes(side, nuCut);
    const smooth = modeCountSmooth(side, nuCut);
    const relErr = Math.abs(exact - smooth) / smooth;
    expect(relErr).toBeLessThan(0.02);
    expect(exact).toBeLessThan(smooth);
  });

  it('computes Wien dual peaks, Stefan-Boltzmann quadrature in both variables, and visible fractions', () => {
    expect(WIEN_X_NU).toBeCloseTo(2.82143937, 6);
    expect(WIEN_X_LAMBDA).toBeCloseTo(4.96511423, 6);
    expect(WIEN_B).toBeCloseTo(2.897772e-3, 8);
    expect(DUAL_PEAK_RATIO).toBeCloseTo(0.56825, 4);
    expect(STEFAN_BOLTZMANN).toBeCloseTo(5.670374419e-8, 14);
    expect(RADIATION_CONSTANT).toBeCloseTo(7.56573325e-16, 22);

    // Sun at 5772 K: dual peaks are different photons (502 nm vs 883 nm -> 339 THz)
    const tSun = 5772;
    const lamPeak = wienPeakLambda(tSun);
    const nuPeak = wienPeakNu(tSun);
    expect(lamPeak * 1e9).toBeCloseTo(502.04, 1);
    expect(nuPeak * 1e-12).toBeCloseTo(339.3, 0);
    expect((C_LIGHT / nuPeak) * 1e9).toBeCloseTo(883.5, 0);
    expect((nuPeak * lamPeak) / C_LIGHT).toBeCloseTo(DUAL_PEAK_RATIO, 12);

    // Both spectra integrate to a T^4 to ~1e-10
    const { numeric: intNu, exact } = stefanBoltzmannCheck(tSun);
    const intLam = integrateULambda(tSun);
    expect(Math.abs(intNu - exact) / exact).toBeLessThan(1e-10);
    expect(Math.abs(intLam - exact) / exact).toBeLessThan(1e-9);

    // Doubling T multiplies energy density and flux by 16, photon number by 8
    expect(energyDensity(600) / energyDensity(300)).toBeCloseTo(16, 12);
    expect(radiatedFlux(600) / radiatedFlux(300)).toBeCloseTo(16, 12);
    expect(photonNumberDensity(600) / photonNumberDensity(300)).toBeCloseTo(8, 12);

    // Visible band (380-750 nm): ~44% for Sun (5772 K), ~8% for tungsten (2800 K)
    expect(bandFraction(5772, 380e-9, 750e-9)).toBeCloseTo(0.438, 2);
    expect(bandFraction(2800, 380e-9, 750e-9)).toBeCloseTo(0.0824, 3);

    // Verify u_lambda and u_nu maxima locally
    expect(planckULambda(lamPeak, tSun)).toBeGreaterThan(planckULambda(lamPeak * 0.99, tSun));
    expect(planckULambda(lamPeak, tSun)).toBeGreaterThan(planckULambda(lamPeak * 1.01, tSun));
    expect(planckUNu(nuPeak, tSun)).toBeGreaterThan(planckUNu(nuPeak * 0.99, tSun));
    expect(planckUNu(nuPeak, tSun)).toBeGreaterThan(planckUNu(nuPeak * 1.01, tSun));
  });

  it('verifies photon gas thermodynamics, Euler relation with mu = 0, and COBE/FIRAS CMB fit', () => {
    const cmb = photonGas(2.725);
    expect(cmb.pressure).toBeCloseTo(cmb.energyDensity / 3, 25);
    expect(cmb.freeEnergyDensity).toBeCloseTo(-cmb.pressure, 25);
    // Euler relation u = T s - P (since mu = 0)
    expect(cmb.energyDensity).toBeCloseTo(cmb.temperature * cmb.entropyDensity - cmb.pressure, 25);
    expect(cmb.numberDensity * 1e-6).toBeCloseTo(410.5, 0); // photons per cm^3
    expect(cmb.energyPerPhoton / (K_B * 2.725)).toBeCloseTo(2.701178, 5);

    // Room temperature photon density ~ 5.48e8 per cm^3
    expect(photonNumberDensity(300) * 1e-6).toBeCloseTo(5.477e8, -6);

    // COBE/FIRAS 43-point monopole fit recovers T = 2.725 K with chi^2/dof ~ 1
    expect(CMB_FIRAS_DATA.length).toBe(43);
    const nus = CMB_FIRAS_DATA.map((p) => wavenumberCmToHz(p.wavenumberCm));
    const rad = CMB_FIRAS_DATA.map((p) => p.intensityMJySr * MJY_SR_TO_SI);
    const sig = CMB_FIRAS_DATA.map((p) => p.sigmaKJySr * 1e-3 * MJY_SR_TO_SI);
    const fit = fitBlackbodyTemperature(nus, rad, sig, [1.0, 10.0]);
    expect(fit.value).toBeCloseTo(2.725, 3);
    expect(fit.sigma).toBeLessThan(1e-4);
    expect(fit.chiSquared / fit.degreesOfFreedom).toBeGreaterThan(0.5);
    expect(fit.chiSquared / fit.degreesOfFreedom).toBeLessThan(1.5);
  });
});

describe('solids heat capacity: Einstein, Debye, NIST silver data, sound speed, and greenhouse toy', () => {
  it('reproduces Einstein and Debye limits, low-T T^3 scaling, and speed-of-sound theta_D', () => {
    const dp = 3 * R_GAS;
    // Einstein at T = theta_E/2, theta_E, 5*theta_E
    expect(einsteinHeatCapacity(100, 200, N_A) / dp).toBeCloseTo(0.72406, 4);
    expect(einsteinHeatCapacity(200, 200, N_A) / dp).toBeCloseTo(0.92067, 4);
    expect(einsteinHeatCapacity(1000, 200, N_A) / dp).toBeCloseTo(0.99667, 4);

    // Debye high-T approaches Dulong-Petit (1 - x_D^2 / 20)
    expect(debyeHeatCapacity(1000, 200, N_A) / dp).toBeCloseTo(1 - 0.04 / 20, 4);

    // Debye low-T matches (12 pi^4 / 5) R (T/theta_D)^3
    const cDebyeLow = debyeHeatCapacity(2, 226, N_A);
    const cAsymp = debyeLowT(2, 226, N_A);
    expect(Math.abs(cDebyeLow - cAsymp) / cAsymp).toBeLessThan(1e-10);

    // Silver at 4 K: Debye (226 K) + gamma T matches NIST 0.01340 J/(mol K)
    const cAg4 = debyeLowT(4, 226, N_A) + 0.6409e-3 * 4;
    const nist4 = silverMolarCp(SILVER_CP_DATA.find((p) => p.t === 4.0)!.cpJKgK);
    expect(cAg4).toBeCloseTo(nist4, 3);

    // Speed-of-sound Debye temperature for diamond (rho=3515, M=12.011 g/mol, v_L=18.0, v_T=12.4 km/s)
    const nDiamond = (3515 / 0.012011) * N_A;
    const csDiamond = (3 / (1 / 18000 ** 3 + 2 / 12400 ** 3)) ** (1 / 3);
    expect(debyeTemperature(nDiamond, 1, csDiamond)).toBeCloseTo(2220, -2);
  });

  it('fits NIST silver (4-100 K) far better with Debye than Einstein and recovers synthetic theta_D', () => {
    expect(SILVER_CP_DATA.length).toBe(78);
    const slice = SILVER_CP_DATA.filter((p) => p.t >= 4 && p.t <= 100);
    const ts = slice.map((p) => p.t);
    const cLat = slice.map((p) => silverLatticeCp(p.t, p.cpJKgK));

    const fitD = fitDebyeTemperature(ts, cLat, N_A);
    const fitE = fitEinsteinTemperature(ts, cLat, N_A);
    expect(fitD.value).toBeGreaterThan(205);
    expect(fitD.value).toBeLessThan(230);
    expect(fitD.rmsResidual).toBeLessThan(0.08);
    expect(fitE.rmsResidual).toBeGreaterThan(0.25);

    // Seed-independent synthetic Debye recovery
    const synthT = [5, 10, 20, 40, 80, 150, 300];
    for (const seed of [11, 29, 73]) {
      const y = syntheticHeatCapacity(synthT, 340, N_A, seed, 0.01);
      const fit = fitDebyeTemperature(synthT, y, N_A);
      expect(Math.abs(fit.value - 340)).toBeLessThan(15);
    }

    // Greenhouse toy: bare Earth 254.6 K, 1 layer 302.8 K
    expect(greenhouseSurfaceTemperature(0)).toBeCloseTo(254.58, 1);
    expect(greenhouseSurfaceTemperature(1)).toBeCloseTo(302.75, 1);
  });
});
