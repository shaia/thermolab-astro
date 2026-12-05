import { describe, expect, it } from 'vitest';
import {
  ARGON_MASS,
  initialiseGas,
  kineticTemperature,
  maxStableDt,
  measuredPressure,
  simulate,
  uniform,
  wallLength,
} from '~/physics/kinetics';
import * as paths from '~/physics/paths';
import { quadratureConvergence, relativeError } from '~/physics/paths';
import {
  adiabatic,
  adiabaticAgainstConstantPressure,
  adiabaticFinalPressure,
  adiabaticFinalTemperature,
  adiabaticStaircase,
  againstConstantExternalPressure,
  dofFromGamma,
  EquilibriumState,
  eulerAdiabaticStaircase,
  externalPressureForEquilibriumAt,
  freeExpansion,
  freeExpansionMicrostate,
  gammaFromDof,
  heatCapacityConstantPressure,
  heatCapacityConstantVolume,
  isobaric,
  isochoric,
  isothermal,
  K_B,
  N_A,
  POLYTROPE_LOG_CUTOFF,
  polytropic,
  polytropicPressure,
  polytropicWorkOnGas,
  R_GAS,
} from '~/physics/processes';

function fitLogSlope(ns: number[], errors: number[]): number {
  const xs = ns.map((n) => Math.log(n));
  const ys = errors.map((e) => Math.log(e));
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length;
  const my = ys.reduce((a, b) => a + b, 0) / ys.length;
  let num = 0;
  let den = 0;
  for (let i = 0; i < xs.length; i++) {
    num += (xs[i] - mx) * (ys[i] - my);
    den += (xs[i] - mx) ** 2;
  }
  return -num / den;
}

describe('thermodynamic processes: heat capacities, quasistatic families, polytropes, and irreversibility', () => {
  it('re-exports K_B, N_A, and R_GAS from paths', () => {
    expect(K_B).toBe(paths.K_B);
    expect(N_A).toBe(paths.N_A);
    expect(R_GAS).toBe(paths.R_GAS);
  });

  it('satisfies heat-capacity identities, Mayer relation, gamma values, and input validation', () => {
    const cases: Array<[number, number]> = [
      [3, 5 / 3],
      [5, 7 / 5],
      [6, 4 / 3],
      [7, 9 / 7],
    ];
    for (const [f, expectedGamma] of cases) {
      const cV = heatCapacityConstantVolume(N_A, f);
      const cP = heatCapacityConstantPressure(N_A, f);
      expect(cV).toBeCloseTo(0.5 * f * R_GAS, 10);
      expect(cP - cV).toBeCloseTo(R_GAS, 10); // Mayer's relation
      expect(cP / cV).toBeCloseTo(expectedGamma, 12);
      expect(gammaFromDof(f)).toBeCloseTo(expectedGamma, 12);
      expect(dofFromGamma(expectedGamma)).toBeCloseTo(f, 12);
    }

    // Non-integer dof from empirical gamma
    expect(dofFromGamma(1.3)).toBeCloseTo(2 / 0.3, 12);
    expect(gammaFromDof(dofFromGamma(1.3))).toBeCloseTo(1.3, 12);

    // Invalid inputs
    expect(() => gammaFromDof(0)).toThrow(RangeError);
    expect(() => gammaFromDof(-3)).toThrow(RangeError);
    expect(() => gammaFromDof(Number.NaN)).toThrow(RangeError);
    expect(() => dofFromGamma(1)).toThrow(RangeError);
    expect(() => dofFromGamma(0.5)).toThrow(RangeError);
    expect(() => heatCapacityConstantVolume(0, 3)).toThrow(RangeError);
    expect(() => heatCapacityConstantVolume(-10, 3)).toThrow(RangeError);
    expect(() => heatCapacityConstantVolume(100, 0)).toThrow(RangeError);
    expect(() => heatCapacityConstantPressure(0, 3)).toThrow(RangeError);
    expect(() => new EquilibriumState(0, 1e5, 1e-3)).toThrow(RangeError);
    expect(() => new EquilibriumState(100, -1, 1e-3)).toThrow(RangeError);
    expect(() => new EquilibriumState(100, 1e5, 0)).toThrow(RangeError);
    expect(() => new EquilibriumState(100, 1e5, 1e-3, 0)).toThrow(RangeError);
    expect(() => EquilibriumState.fromTemperature(100, 0, 1e-3)).toThrow(RangeError);
  });

  it('closes the first law and reproduces closed forms vs trapezoid quadrature on all four quasistatic families', () => {
    const start = EquilibriumState.fromTemperature(1000, 300, 1e-3, 3);
    const vEnd = 2e-3;

    // 1. Isochoric
    const isoV = isochoric(start, 2 * start.pressure);
    expect(isoV.quasistatic).toBe(true);
    expect(isoV.workOnGas).toBe(0);
    expect(isoV.quasistaticPath.workOnGas()).toBe(0);
    expect(isoV.end.temperature).toBeCloseTo(600, 10);
    expect(Math.abs(isoV.firstLawResidual) / Math.abs(isoV.internalEnergyChange)).toBeLessThan(1e-14);

    // 2. Isobaric: independent W_on = -P dV and Q = C_P dT test Mayer's relation live
    for (const f of [3, 5, 6, 7]) {
      const s = EquilibriumState.fromTemperature(1000, 300, 1e-3, f);
      const isoP = isobaric(s, vEnd);
      expect(isoP.quasistatic).toBe(true);
      expect(isoP.workOnGas).toBeCloseTo(-s.pressure * (vEnd - s.volume), 12);
      expect(relativeError(isoP.quasistaticPath.workOnGas(), isoP.workOnGas)).toBeLessThan(1e-14);
      expect(Math.abs(isoP.firstLawResidual) / Math.abs(isoP.workOnGas)).toBeLessThan(1e-14);
    }

    // 3. Isothermal: closed form vs 4097-pt quadrature and O(h^2) convergence
    const isoT = isothermal(start, vEnd, 4097);
    expect(isoT.quasistatic).toBe(true);
    expect(Math.abs(isoT.temperatureChange)).toBeLessThan(1e-12);
    expect(Math.abs(isoT.internalEnergyChange) / start.internalEnergy).toBeLessThan(1e-14);
    expect(Math.abs(isoT.firstLawResidual) / Math.abs(isoT.workOnGas)).toBeLessThan(1e-14);
    expect(relativeError(isoT.quasistaticPath.workOnGas(), isoT.workOnGas)).toBeLessThan(1e-6);

    const isoConv = quadratureConvergence(
      (v) => (start.nParticles * K_B * start.temperature) / v,
      start.volume,
      vEnd,
      isoT.workOnGas,
    );
    expect(isoConv.orderByIntervals).toBeCloseTo(2.0, 2);

    // 4. Adiabatic: closed form vs 4097-pt quadrature, O(h^2) convergence, and PV^gamma / TV^(gamma-1) invariants
    const ad = adiabatic(start, vEnd, 4097);
    expect(ad.quasistatic).toBe(true);
    expect(ad.heat).toBe(0);
    expect(Math.abs(ad.firstLawResidual) / Math.abs(ad.workOnGas)).toBeLessThan(1e-14);
    expect(relativeError(ad.quasistaticPath.workOnGas(), ad.workOnGas)).toBeLessThan(1e-6);

    const gamma = start.gamma;
    expect(ad.end.pressure).toBeCloseTo(adiabaticFinalPressure(start.pressure, start.volume, vEnd, gamma), 12);
    expect(ad.end.temperature).toBeCloseTo(adiabaticFinalTemperature(start.temperature, start.volume, vEnd, gamma), 10);

    // Invariants PV^gamma and TV^(gamma - 1) hold at every sampled point along the adiabat
    const pvGamma0 = start.pressure * start.volume ** gamma;
    const tvGm10 = start.temperature * start.volume ** (gamma - 1);
    const adPath = ad.quasistaticPath;
    for (let i = 0; i < adPath.volumes.length; i += 256) {
      const v = adPath.volumes[i];
      const p = adPath.pressures[i];
      const t = (p * v) / (start.nParticles * K_B);
      expect(relativeError(p * v ** gamma, pvGamma0)).toBeLessThan(1e-12);
      expect(relativeError(t * v ** (gamma - 1), tvGm10)).toBeLessThan(1e-12);
    }

    const adConv = quadratureConvergence(
      (v) => adiabaticFinalPressure(start.pressure, start.volume, v, gamma),
      start.volume,
      vEnd,
      ad.workOnGas,
    );
    expect(adConv.orderByIntervals).toBeCloseTo(2.0, 1);
  });

  it('handles polytropes across special cases, the n -> 1 cutoff boundary, fractional n = 1.27, and O(h^2) convergence', () => {
    const start = EquilibriumState.fromTemperature(N_A, 300, 0.01, 3);
    const vEnd = 0.02;

    // n = 0 -> isobaric
    const p0 = polytropic(start, vEnd, 0);
    const isoP = isobaric(start, vEnd);
    expect(relativeError(p0.end.pressure, isoP.end.pressure)).toBeLessThan(1e-14);
    expect(relativeError(p0.workOnGas, isoP.workOnGas)).toBeLessThan(1e-14);
    expect(relativeError(p0.heat, isoP.heat)).toBeLessThan(1e-14);

    // n = 1 -> isothermal
    const p1 = polytropic(start, vEnd, 1);
    const isoT = isothermal(start, vEnd);
    expect(relativeError(p1.end.pressure, isoT.end.pressure)).toBeLessThan(1e-14);
    expect(relativeError(p1.workOnGas, isoT.workOnGas)).toBeLessThan(1e-14);
    expect(relativeError(p1.heat, isoT.heat)).toBeLessThan(1e-14);

    // n = gamma -> adiabatic
    const pGamma = polytropic(start, vEnd, start.gamma);
    const ad = adiabatic(start, vEnd);
    expect(relativeError(pGamma.end.pressure, ad.end.pressure)).toBeLessThan(1e-14);
    expect(relativeError(pGamma.workOnGas, ad.workOnGas)).toBeLessThan(1e-14);
    expect(Math.abs(pGamma.heat) / Math.abs(ad.workOnGas)).toBeLessThan(1e-14);

    // n = 1 + 1e-10: |(n - 1) ln(2)| ~ 6.93e-11 < POLYTROPE_LOG_CUTOFF -> logarithm branch avoids cancellation
    const epsTiny = 1e-10;
    expect(Math.abs(epsTiny * Math.log(2))).toBeLessThan(POLYTROPE_LOG_CUTOFF);
    const wTiny = polytropicWorkOnGas(start.pressure, start.volume, vEnd, 1 + epsTiny);
    expect(relativeError(wTiny, isoT.workOnGas)).toBeLessThan(1e-14);

    // n = 1 + 1e-5: |(n - 1) ln(2)| ~ 6.93e-6 > POLYTROPE_LOG_CUTOFF -> rational branch preserves polytrope shift
    const epsSmall = 1e-5;
    const x = epsSmall * Math.log(2);
    expect(Math.abs(x)).toBeGreaterThan(POLYTROPE_LOG_CUTOFF);
    const wSmall = polytropicWorkOnGas(start.pressure, start.volume, vEnd, 1 + epsSmall);
    // Exact Taylor expansion of (r^(1-n) - 1)/(n-1) = -ln(r) * (1 - x/2 + x^2/6 - x^3/24)
    const wSeries = -start.pressure * start.volume * Math.log(2) * (1 - x / 2 + (x * x) / 6 - (x * x * x) / 24);
    expect(relativeError(wSmall, wSeries)).toBeLessThan(1e-10);
    // Notice the isotherm would be off by ~x/2 ~ 3.47e-6
    expect(relativeError(wSmall, isoT.workOnGas)).toBeGreaterThan(3e-6);

    // Fractional index n = 1.27: first law closes and quadrature converges at O(h^2)
    const p127 = polytropic(start, 0.025, 1.27, 4097);
    expect(p127.quasistatic).toBe(true);
    expect(Math.abs(p127.firstLawResidual) / Math.abs(p127.workOnGas)).toBeLessThan(1e-14);
    expect(relativeError(p127.quasistaticPath.workOnGas(), p127.workOnGas)).toBeLessThan(1e-6);

    const polyConv = quadratureConvergence(
      (v) => polytropicPressure(v, start.pressure, start.volume, 1.27),
      start.volume,
      0.025,
      p127.workOnGas,
    );
    expect(polyConv.orderByIntervals).toBeCloseTo(2.0, 2);
  });

  it('computes the three adiabatic expansions to 2 V_1 and two adiabatic compressions to V_1/2 from 300 K', () => {
    const start = EquilibriumState.fromTemperature(N_A, 300, 0.01, 3);
    const p1v1 = start.pressure * start.volume; // R * 300 = 2494.3387854... J

    // Three adiabatic expansions to 2 V_1
    const expAd = adiabatic(start, 2 * start.volume);
    const pExtExp = externalPressureForEquilibriumAt(start, 2);
    const expConstP = adiabaticAgainstConstantPressure(start, pExtExp);
    const expFree = freeExpansion(start, 2 * start.volume);

    expect(pExtExp / start.pressure).toBeCloseTo(0.375, 12);

    // 1) Quasistatic adiabatic expansion
    expect(expAd.end.temperature).toBeCloseTo(188.98815748, 5);
    expect(expAd.workOnGas / p1v1).toBeCloseTo(-0.55505921, 5);
    expect(expAd.heat).toBe(0);

    // 2) Spontaneous expansion against constant P_ext = 0.375 P_1
    expect(relativeError(expConstP.end.volume, 2 * start.volume)).toBeLessThan(1e-14);
    expect(relativeError(expConstP.end.pressure, pExtExp)).toBeLessThan(1e-14);
    expect(expConstP.end.temperature).toBeCloseTo(225.0, 10);
    expect(expConstP.workOnGas / p1v1).toBeCloseTo(-0.375, 12);
    expect(expConstP.heat).toBe(0);
    expect(Math.abs(expConstP.firstLawResidual) / p1v1).toBeLessThan(1e-14);

    // 3) Free expansion
    expect(relativeError(expFree.end.volume, 2 * start.volume)).toBeLessThan(1e-14);
    expect(relativeError(expFree.end.pressure, 0.5 * start.pressure)).toBeLessThan(1e-14);
    expect(expFree.end.temperature).toBeCloseTo(300.0, 12);
    expect(expFree.workOnGas).toBe(0);
    expect(expFree.heat).toBe(0);

    // Ordering: quasistatic does the most work (most negative) and cools the most
    expect(expAd.end.temperature).toBeLessThan(expConstP.end.temperature);
    expect(expConstP.end.temperature).toBeLessThan(expFree.end.temperature);
    expect(expAd.workOnGas).toBeLessThan(expConstP.workOnGas);
    expect(expConstP.workOnGas).toBeLessThan(expFree.workOnGas);

    // Two adiabatic compressions to V_1 / 2
    const compAd = adiabatic(start, 0.5 * start.volume);
    const pExtComp = externalPressureForEquilibriumAt(start, 0.5);
    const compConstP = adiabaticAgainstConstantPressure(start, pExtComp);

    expect(pExtComp / start.pressure).toBeCloseTo(6.0, 12);

    // 1) Quasistatic adiabatic compression
    expect(compAd.end.temperature).toBeCloseTo(476.22031559, 5);
    expect(compAd.workOnGas / p1v1).toBeCloseTo(0.88110158, 5);

    // 2) Sudden adiabatic compression against P_ext = 6 P_1
    expect(relativeError(compConstP.end.volume, 0.5 * start.volume)).toBeLessThan(1e-14);
    expect(relativeError(compConstP.end.pressure, 6 * start.pressure)).toBeLessThan(1e-14);
    expect(compConstP.end.temperature).toBeCloseTo(900.0, 10);
    expect(compConstP.workOnGas / p1v1).toBeCloseTo(3.0, 12);
    expect(Math.abs(compConstP.firstLawResidual) / p1v1).toBeLessThan(1e-14);

    // Irreversible compression requires strictly MORE work and heats MORE
    expect(compConstP.end.temperature).toBeGreaterThan(compAd.end.temperature);
    expect(compConstP.workOnGas).toBeGreaterThan(compAd.workOnGas);

    // Impossible single-step compression beyond V_min = 2/(f+2) V_1 = 0.4 V_1
    expect(() => externalPressureForEquilibriumAt(start, 0.4)).toThrow(RangeError);
    expect(() => externalPressureForEquilibriumAt(start, 0.3)).toThrow(RangeError);
    expect(() => freeExpansion(start, start.volume)).toThrow(RangeError);
    expect(() => freeExpansion(start, 0.5 * start.volume)).toThrow(RangeError);
    expect(() => adiabaticAgainstConstantPressure(start, 0)).toThrow(RangeError);
    expect(() => againstConstantExternalPressure(start, -1, 2 * start.volume)).toThrow(RangeError);
    expect(() => againstConstantExternalPressure(start, 2 * start.pressure, 2 * start.volume)).toThrow(RangeError);
  });

  it('converges adiabaticStaircase from ABOVE and eulerAdiabaticStaircase from BELOW at O(1/n)', () => {
    const start = EquilibriumState.fromTemperature(1000, 300, 1e-3, 3);
    const vEnd = 2e-3;
    const p1v1 = start.pressure * start.volume;
    const exactAd = adiabatic(start, vEnd);
    const tExact = exactAd.end.temperature; // 188.988157... K

    // Spontaneous equilibrium staircase: n = 1 -> 225.0 K, approaches T_ad from ABOVE at O(1/n)
    const s1 = adiabaticStaircase(start, vEnd, 1);
    const s16 = adiabaticStaircase(start, vEnd, 16);
    const s256 = adiabaticStaircase(start, vEnd, 256);

    expect(s1.steps).toHaveLength(1);
    expect(s1.steps[0].quasistatic).toBe(false);
    expect(s1.steps[0].path).toBeNull();
    expect(s1.end.temperature).toBeCloseTo(225.0, 10);
    expect(s1.totalWorkOnGas / p1v1).toBeCloseTo(-0.375, 12);

    expect(s16.end.temperature).toBeGreaterThan(tExact);
    expect(s256.end.temperature).toBeGreaterThan(tExact);
    expect(s256.end.temperature).toBeLessThan(s16.end.temperature);
    expect(relativeError(s256.end.temperature, tExact)).toBeLessThan(2e-3);
    expect(relativeError(s256.end.volume, vEnd)).toBeLessThan(1e-12);
    expect(relativeError(s256.totalWorkOnGas, s256.end.internalEnergy - start.internalEnergy)).toBeLessThan(1e-12);

    const ns = [16, 32, 64, 128, 256];
    const spontErrors = ns.map((n) => relativeError(adiabaticStaircase(start, vEnd, n).end.temperature, tExact));
    const spontOrder = fitLogSlope(ns, spontErrors);
    expect(spontOrder).toBeCloseTo(1.0, 1);
    expect(Math.abs(spontOrder - 1.0)).toBeLessThan(0.05);

    // Compression staircase also approaches T_ad from ABOVE (dissipated work heats the gas)
    const compExact = adiabatic(start, 0.5 * start.volume).end.temperature;
    const c1 = adiabaticStaircase(start, 0.5 * start.volume, 1);
    const c64 = adiabaticStaircase(start, 0.5 * start.volume, 64);
    expect(c1.end.temperature).toBeCloseTo(900.0, 10);
    expect(c64.end.temperature).toBeGreaterThan(compExact);
    expect(c64.end.temperature).toBeLessThan(c1.end.temperature);

    // Explicit-Euler staircase (matching ThermoLab's test_convergence.py): n = 1 -> 100 K, approaches from BELOW
    const e1 = eulerAdiabaticStaircase(start, vEnd, 1);
    const e16 = eulerAdiabaticStaircase(start, vEnd, 16);
    const e256 = eulerAdiabaticStaircase(start, vEnd, 256);

    expect(e1.end.temperature).toBeCloseTo(100.0, 10);
    expect(e16.end.temperature).toBeCloseTo(185.6, 0);
    expect(e16.end.temperature).toBeLessThan(tExact);
    expect(e256.end.temperature).toBeLessThan(tExact);
    expect(relativeError(e256.end.temperature, tExact)).toBeLessThan(1.1e-3);

    const eulerErrors = ns.map((n) => relativeError(eulerAdiabaticStaircase(start, vEnd, n).end.temperature, tExact));
    const eulerOrder = fitLogSlope(ns, eulerErrors);
    expect(Math.abs(eulerOrder - 1.0)).toBeLessThan(0.05);
  });

  it('preserves kinetic temperature exactly and halves measured pressure in freeExpansionMicrostate across 8 seeds', () => {
    const nParticles = 250;
    const sides: [number, number] = [1e-6, 1e-6];
    const t0 = 300;
    const seeds = [11, 22, 33, 44, 55, 66, 77, 88];
    const tRatios: number[] = [];
    const pRatios: number[] = [];

    for (const seed of seeds) {
      const gas = initialiseGas(nParticles, sides, t0, ARGON_MASS, uniform(seed));
      const dt = maxStableDt(gas);
      const runBefore = simulate(gas, dt, 2400);
      const tBefore = kineticTemperature(runBefore.gas);
      const pBefore = measuredPressure(runBefore, wallLength(gas), 0.2);

      const widened = freeExpansionMicrostate(gas, 2, 'x');
      expect(widened.lx).toBeCloseTo(2 * sides[0], 15);
      expect(widened.ly).toBe(sides[1]);
      expect(widened.vx).toEqual(gas.vx);
      expect(widened.vy).toEqual(gas.vy);
      expect(widened.x).toEqual(gas.x);
      expect(widened.y).toEqual(gas.y);
      expect(widened.vx).not.toBe(gas.vx); // copied, not aliased

      const runAfter = simulate(widened, dt, 2400);
      const tAfter = kineticTemperature(runAfter.gas);
      const pAfter = measuredPressure(runAfter, wallLength(widened), 0.25);

      tRatios.push(tAfter / tBefore);
      pRatios.push(pAfter / pBefore);
    }

    // Exact temperature conservation across every seed with zero spread
    for (const r of tRatios) {
      expect(Math.abs(r - 1)).toBeLessThan(1e-14);
    }
    const tSpread = Math.max(...tRatios) - Math.min(...tRatios);
    expect(tSpread).toBeLessThan(1e-14);

    // Measured pressure halves within statistical error
    const pMean = pRatios.reduce((a, b) => a + b, 0) / pRatios.length;
    const pVar = pRatios.reduce((a, b) => a + (b - pMean) ** 2, 0) / (pRatios.length - 1);
    const pSe = Math.sqrt(pVar / pRatios.length);
    expect(Math.abs(pMean - 0.5)).toBeLessThan(Math.max(3 * pSe, 0.02));
    expect(pSe).toBeLessThan(0.02);

    // Also test y-axis widening and bad factor validation
    const sampleGas = initialiseGas(20, [1e-6, 2e-6], 300, ARGON_MASS, uniform(1));
    const widenedY = freeExpansionMicrostate(sampleGas, 3, 'y');
    expect(widenedY.lx).toBe(1e-6);
    expect(widenedY.ly).toBeCloseTo(6e-6, 15);
    expect(() => freeExpansionMicrostate(sampleGas, 1)).toThrow(RangeError);
    expect(() => freeExpansionMicrostate(sampleGas, 0.5)).toThrow(RangeError);
  });

  it('guards quasistaticPath on irreversible processes and validates partialWorkOnGas', () => {
    const start = EquilibriumState.fromTemperature(1000, 300, 1e-3, 3);

    const irrev = [
      freeExpansion(start, 2e-3),
      againstConstantExternalPressure(start, 0.375 * start.pressure, 2e-3),
      adiabaticAgainstConstantPressure(start, 0.375 * start.pressure),
    ];
    for (const proc of irrev) {
      expect(proc.quasistatic).toBe(false);
      expect(proc.path).toBeNull();
      expect(() => proc.quasistaticPath).toThrow(/not quasistatic/);
      expect(() => proc.partialWorkOnGas(0.5)).toThrow(/not quasistatic/);
      expect(() => proc.partialWorkOnGas(0)).toThrow(/not quasistatic/);
    }

    const ad = adiabatic(start, 2e-3, 257);
    expect(ad.partialWorkOnGas(0)).toBe(0);
    expect(ad.partialWorkOnGas(1)).toBeCloseTo(ad.quasistaticPath.workOnGas(), 15);
    const half = ad.partialWorkOnGas(0.5);
    expect(half).toBeLessThan(0);
    expect(half).toBeGreaterThan(ad.partialWorkOnGas(1));
    // Very small positive fraction integrates the first interval
    expect(ad.partialWorkOnGas(1e-6)).toBeLessThan(0);
    expect(ad.partialWorkOnGas(1e-6)).toBeGreaterThan(half);

    expect(() => ad.partialWorkOnGas(-0.01)).toThrow(RangeError);
    expect(() => ad.partialWorkOnGas(1.01)).toThrow(RangeError);
    expect(() => ad.partialWorkOnGas(Number.NaN)).toThrow(RangeError);
  });
});
