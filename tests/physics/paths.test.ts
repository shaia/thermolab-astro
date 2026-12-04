import { describe, expect, it } from 'vitest';
import * as gases from '~/physics/gases';
import {
  adiabaticPath,
  adiabaticPressure,
  adiabaticWorkOnGas,
  idealGasPressure,
  idealGasTemperature,
  isobaricPath,
  isobaricWorkOnGas,
  isochoricPath,
  isothermalPath,
  isothermalPressure,
  isothermalWorkOnGas,
  joinPaths,
  K_B,
  N_A,
  PvPath,
  quadratureConvergence,
  R_GAS,
  rectangularCycle,
  relativeError,
  suddenAdiabaticCompression,
  workAlong,
  workBySystem,
} from '~/physics/paths';

describe('thermodynamic paths: closed forms, path dependence, cycles, sudden load and convergence', () => {
  it('re-exports idealGasPressure and idealGasTemperature from gases by identity', () => {
    expect(idealGasPressure).toBe(gases.idealGasPressure);
    expect(idealGasTemperature).toBe(gases.idealGasTemperature);
  });

  it('reproduces the isothermal and adiabatic closed forms to better than 1e-6 at 4097 points', () => {
    const n = 1000;
    const T = 300;
    const v1 = 1e-3;
    const v2 = 2e-3;
    const p1 = idealGasPressure(n, T, v1);
    const gamma = 5 / 3;

    const exactIso = isothermalWorkOnGas(n, T, v1, v2);
    const numIso = workAlong((v) => isothermalPressure(v, n, T), v1, v2, 4097);
    expect(exactIso).toBeLessThan(0);
    expect(relativeError(numIso, exactIso)).toBeLessThan(1e-8);

    const p2Ad = adiabaticPressure(v2, p1, v1, gamma);
    const exactAd = adiabaticWorkOnGas(p1, v1, p2Ad, v2, gamma);
    const numAd = workAlong((v) => adiabaticPressure(v, p1, v1, gamma), v1, v2, 4097);
    expect(exactAd).toBeLessThan(0);
    expect(relativeError(numAd, exactAd)).toBeLessThan(1e-7);

    // At 257 points (default drawing grid): relative errors are 1.38e-6 (isotherm) and 3.22e-6 (adiabat)
    const iso257 = isothermalPath(n, T, v1, v2, 257);
    const ad257 = adiabaticPath(p1, v1, v2, gamma, 257);
    expect(relativeError(iso257.workOnGas(), exactIso)).toBeCloseTo(1.376e-6, 8);
    expect(relativeError(ad257.workOnGas(), exactAd)).toBeCloseTo(3.217e-6, 8);
  });

  it('computes isobaric work exactly at 2 points and gives zero work on an isochore', () => {
    const coarse = isobaricPath(1e5, 1e-3, 2e-3, 2).workOnGas();
    const fine = isobaricPath(1e5, 1e-3, 2e-3, 1001).workOnGas();
    expect(coarse).toBeCloseTo(isobaricWorkOnGas(1e5, 1e-3, 2e-3), 12);
    expect(coarse).toBeCloseTo(fine, 12);
    expect(isochoricPath(1e-3, 1e5, 2e5).workOnGas()).toBe(0);
    expect(workBySystem([1e-3, 2e-3], [1e5, 1e5])).toBe(-coarse);
  });

  it('matches the lesson three-route numbers for 1 mol from (10 L, 200 kPa) to (20 L, 100 kPa)', () => {
    const v1 = 0.01;
    const v2 = 0.02;
    const p1 = 2e5;
    const p2 = 1e5;
    const T = (p1 * v1) / R_GAS;
    expect(T).toBeCloseTo(240.545, 2);

    const iso = isothermalPath(N_A, T, v1, v2, 1025, 'isotherm');
    const isobarFirst = joinPaths([isobaricPath(p1, v1, v2), isochoricPath(v2, p1, p2)], 'isobar-first');
    const isochoreFirst = joinPaths([isochoricPath(v1, p1, p2), isobaricPath(p2, v1, v2)], 'isochore-first');

    expect(iso.workOnGas()).toBeCloseTo(-2000 * Math.LN2, 3); // −1386.29 J
    expect(isobarFirst.workOnGas()).toBeCloseTo(-2000, 9);
    expect(isochoreFirst.workOnGas()).toBeCloseTo(-1000, 9);
    expect(isobarFirst.workOnGas() / iso.workOnGas()).toBeCloseTo(1 / Math.LN2, 4); // 1.4427 (+44.3%)

    // Same endpoints on one isotherm => ΔU = 0 identically; Q = −W_on
    for (const route of [iso, isobarFirst, isochoreFirst]) {
      expect(Math.abs(route.internalEnergyChange(3))).toBeLessThan(1e-11);
      expect(route.heatIntoGas(3) + route.workOnGas()).toBeCloseTo(route.internalEnergyChange(3), 10);
    }
    expect(iso.heatIntoGas(3)).toBeCloseTo(1386.294, 2);
    expect(isobarFirst.heatIntoGas(3)).toBeCloseTo(2000, 9);
    expect(isochoreFirst.heatIntoGas(3)).toBeCloseTo(1000, 9);
  });

  it('compares isotherm and adiabat from (10 L, 200 kPa) to 20 L for a monatomic gas', () => {
    const v1 = 0.01;
    const v2 = 0.02;
    const p1 = 2e5;
    const T1 = (p1 * v1) / R_GAS;
    const gamma = 5 / 3;

    const adi = adiabaticPath(p1, v1, v2, gamma, 1025);
    const pEnd = adi.end[1];
    const TEnd = (pEnd * v2) / R_GAS;
    expect(pEnd).toBeCloseTo(2e5 * 2 ** (-5 / 3), 2); // 62.996 kPa
    expect(TEnd).toBeCloseTo(T1 * 2 ** (-2 / 3), 2); // 151.53 K

    const exactW = adiabaticWorkOnGas(p1, v1, pEnd, v2, gamma);
    expect(exactW).toBeCloseTo(-1110.12, 1);
    expect(relativeError(adi.workOnGas(), exactW)).toBeLessThan(1e-6);
    expect(relativeError(adi.internalEnergyChange(3), exactW)).toBeLessThan(1e-12);
    expect(Math.abs(adi.heatIntoGas(3)) / Math.abs(exactW)).toBeLessThan(1e-6);
  });

  it('shows path dependence fractionally even at 1e-18 J (the absolute-tolerance trap)', () => {
    const n = 1000;
    const T = 300;
    const v1 = 1e-3;
    const v2 = 2e-3;
    const p1 = idealGasPressure(n, T, v1);
    const p2 = idealGasPressure(n, T, v2);

    const iso = isothermalPath(n, T, v1, v2);
    const twoLeg = joinPaths([isobaricPath(p1, v1, v2), isochoricPath(v2, p1, p2)]);
    const lowerLeg = joinPaths([isochoricPath(v1, p1, p2), isobaricPath(p2, v1, v2)]);

    expect(Math.abs(iso.workOnGas())).toBeCloseTo(2.87098e-18, 22);
    expect(Math.abs(twoLeg.workOnGas() - iso.workOnGas())).toBeLessThan(1e-12); // the trap!
    expect(relativeError(iso.workOnGas(), twoLeg.workOnGas())).toBeGreaterThan(0.25);

    const works = [iso.workOnGas(), twoLeg.workOnGas(), lowerLeg.workOnGas()];
    const meanAbs = Math.abs((works[0] + works[1] + works[2]) / 3);
    const fracSpread = (Math.max(...works) - Math.min(...works)) / meanAbs;
    expect(fracSpread).toBeCloseTo(1.5 / (1.5 + Math.LN2), 4); // 0.68395

    expect(Math.abs(iso.internalEnergyChange() - twoLeg.internalEnergyChange())).toBeLessThan(1e-30);
    expect(Math.abs(iso.internalEnergyChange())).toBeLessThan(1e-30);
  });

  it('closes the first law around rectangular cycles and matches the enclosed area with sign', () => {
    const v1 = 0.01;
    const v2 = 0.02;
    const p1 = 2e5;
    const p2 = 1e5;
    const area = (p1 - p2) * (v2 - v1); // 1000 J

    const cw = rectangularCycle(v1, v2, p1, p2, 'cw');
    const ccw = rectangularCycle(v1, v2, p1, p2, 'ccw');

    expect(cw.isClosed).toBe(true);
    expect(ccw.isClosed).toBe(true);
    expect(cw.workOnGas()).toBeCloseTo(-area, 8);
    expect(cw.internalEnergyChange(3)).toBeCloseTo(0, 10);
    expect(cw.heatIntoGas(3)).toBeCloseTo(area, 8);

    expect(ccw.workOnGas()).toBeCloseTo(area, 8);
    expect(ccw.internalEnergyChange(3)).toBeCloseTo(0, 10);
    expect(ccw.heatIntoGas(3)).toBeCloseTo(-area, 8);
  });

  it('computes sudden insulated compression under constant external pressure and its extra dissipated work', () => {
    const p1 = 2e5;
    const v1 = 0.01;
    const comp = suddenAdiabaticCompression(p1, v1, 3 * p1, 3);

    // Equilibrium stopping volume: V_f = (3/5) V_1 = 6 L; T_f = 1.8 T_1; W_on = 1.20 P1 V1 = 2400 J
    expect(comp.vFinal).toBeCloseTo(0.6 * v1, 12);
    expect(comp.tRatioSudden).toBeCloseTo(1.8, 12);
    expect(comp.workSudden).toBeCloseTo(1.2 * p1 * v1, 8);

    // Quasistatic adiabat to the same V_f = 0.6 V_1: T_ad/T_1 = (5/3)^(2/3) = 1.40572, W_ad = 0.60858 P1 V1 = 1217.2 J
    expect(comp.tRatioAdiabatic).toBeCloseTo((5 / 3) ** (2 / 3), 10);
    expect(comp.workAdiabatic).toBeCloseTo(1.5 * p1 * v1 * ((5 / 3) ** (2 / 3) - 1), 8);
    expect(comp.extraWork).toBeGreaterThan(0);
    expect(comp.extraWork / (p1 * v1)).toBeCloseTo(0.59142, 4);

    // Limit P_ext -> P_1: no compression, no extra work
    const gentle = suddenAdiabaticCompression(p1, v1, p1 * 1.0001, 3);
    expect(gentle.vFinal / v1).toBeCloseTo(1, 3);
    expect(Math.abs(gentle.extraWork) / (p1 * v1)).toBeLessThan(1e-7);

    // Limit P_ext -> infinity: V_f -> 2/(f+2) V_1 = 0.4 V_1 for monatomic ideal gas
    const huge = suddenAdiabaticCompression(p1, v1, 1e9 * p1, 3);
    expect(huge.vFinal / v1).toBeCloseTo(0.4, 6);
  });

  it('verifies second-order O(h^2) convergence of trapezoid quadrature on isotherms and adiabats', () => {
    const n = 1000;
    const T = 300;
    const v1 = 1e-3;
    const v2 = 2e-3;
    const exactIso = isothermalWorkOnGas(n, T, v1, v2);
    const isoStudy = quadratureConvergence((v) => isothermalPressure(v, n, T), v1, v2, exactIso);
    expect(isoStudy.orderByIntervals).toBeCloseTo(2.0, 2);
    expect(isoStudy.orderByPoints).toBeCloseTo(2.04, 2);
    expect(isoStudy.errors[0]).toBeCloseTo(3.5205e-4, 7);
    expect(isoStudy.errors[4]).toBeCloseTo(1.3759e-6, 9);
    // Trapezoid rule overestimates |W_on| on a convex 1/V curve, so W_on is slightly more negative
    expect(workAlong((v) => isothermalPressure(v, n, T), v1, v2, 17)).toBeLessThan(exactIso);

    const p1 = 1e5;
    const gamma = 5 / 3;
    const p2 = adiabaticPressure(3e-3, p1, 1e-3, gamma);
    const exactAd = adiabaticWorkOnGas(p1, 1e-3, p2, 3e-3, gamma);
    const adStudy = quadratureConvergence((v) => adiabaticPressure(v, p1, 1e-3, gamma), 1e-3, 3e-3, exactAd);
    expect(adStudy.orderByIntervals).toBeCloseTo(2.0, 1);
    expect(adStudy.errors[4]).toBeLessThan(adStudy.errors[0]);
  });

  it('validates bad inputs and mismatched path junctions loudly', () => {
    expect(() => new PvPath([1], [1])).toThrow(RangeError);
    expect(() => adiabaticWorkOnGas(1, 1, 1, 2, 1)).toThrow(RangeError);
    expect(() => joinPaths([isobaricPath(2e5, 0.01, 0.02), isobaricPath(1e5, 0.02, 0.03)])).toThrow(RangeError);
    // Microscopic pressures (~1e-15 Pa) must still reject disconnected junctions (no 1e-12 absolute floor trap)
    expect(() => joinPaths([isobaricPath(4.14e-15, 1e-3, 2e-3), isobaricPath(2.07e-15, 2e-3, 3e-3)])).toThrow(RangeError);
    expect(K_B).toBe(1.380649e-23);
  });
});
