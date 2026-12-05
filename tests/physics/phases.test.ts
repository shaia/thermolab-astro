import { describe, expect, it } from 'vitest';
import {
  CO2_CRITICAL,
  CO2_SATURATION_DATA,
  CO2_VDW,
  K_B,
  N_A,
  NITROGEN_CRITICAL,
  NITROGEN_VDW,
  WATER_CRITICAL,
  WATER_SATURATION_DATA,
  WATER_VDW,
  clausiusClapeyronCheck,
  clausiusClapeyronFit,
  coexistenceCurve,
  coexistenceFromMu,
  equilibriumVolume,
  isothermVolumes,
  latentHeat,
  latentHeatFromFirstLaw,
  leverRule,
  lobeAreasReduced,
  maxwellConstruction,
  maxwellConstructionReduced,
  phaseRule,
  spinodalCurve,
  spinodalVolumes,
  vdwChemicalPotential,
  vdwPressure,
} from '../../src/physics/phases';

describe('van der Waals isotherm anatomy and Maxwell construction', () => {
  it('reproduces CO2 at 280 K: spinodals, P_sat, volumes, lobe areas, and equal mu', () => {
    const T = 280;
    const { a, b } = CO2_VDW;

    const { vMin, vMax } = spinodalVolumes(T, a, b);
    expect((vMin * N_A) * 1e3).toBeCloseTo(0.0955, 3); // L/mol
    expect((vMax * N_A) * 1e3).toBeCloseTo(0.1862, 3);
    expect(vdwPressure(vMin, T, a, b) / 1e6).toBeCloseTo(4.121, 2);
    expect(vdwPressure(vMax, T, a, b) / 1e6).toBeCloseTo(5.693, 2);

    const mc = maxwellConstruction(T, a, b);
    const byMu = coexistenceFromMu(T, a, b);

    expect(mc.pSat / 1e6).toBeCloseTo(5.255, 2);
    expect((mc.vLiq * N_A) * 1e3).toBeCloseTo(0.0811, 3);
    expect((mc.vGas * N_A) * 1e3).toBeCloseTo(0.2672, 3);
    expect(mc.vLiq).toBeLessThan(vMin);
    expect(mc.vGas).toBeGreaterThan(vMax);

    // Equal-area and equal-mu routes agree to machine rounding
    expect(Math.abs(mc.pSat - byMu.pSat) / mc.pSat).toBeLessThan(1e-12);
    expect(Math.abs(mc.vLiq - byMu.vLiq) / mc.vLiq).toBeLessThan(1e-12);
    expect(Math.abs(mc.vGas - byMu.vGas) / mc.vGas).toBeLessThan(1e-12);

    const muL = vdwChemicalPotential(mc.vLiq, T, a, b);
    const muG = vdwChemicalPotential(mc.vGas, T, a, b);
    expect(Math.abs(muL - muG) / (K_B * T)).toBeLessThan(1e-13);

    // Lobe areas match at P_sat
    const red = maxwellConstructionReduced(T / CO2_CRITICAL.tC);
    const lobes = lobeAreasReduced(red.pSat, T / CO2_CRITICAL.tC);
    expect(Math.abs(lobes.lower - lobes.upper) / lobes.lower).toBeLessThan(1e-10);
  });

  it('satisfies law of corresponding states across CO2, N2, and water, and vanishes as sqrt(1 - T_r)', () => {
    const trs = [0.75, 0.85, 0.95, 0.99, 0.999, 1.0];
    const co2 = coexistenceCurve(trs.map((r) => r * CO2_CRITICAL.tC), CO2_VDW.a, CO2_VDW.b);
    const n2 = coexistenceCurve(trs.map((r) => r * NITROGEN_CRITICAL.tC), NITROGEN_VDW.a, NITROGEN_VDW.b);
    const h2o = coexistenceCurve(trs.map((r) => r * WATER_CRITICAL.tC), WATER_VDW.a, WATER_VDW.b);

    for (let i = 0; i < trs.length; i++) {
      const p1 = co2.pSat[i] / CO2_CRITICAL.pC;
      const p2 = n2.pSat[i] / NITROGEN_CRITICAL.pC;
      const p3 = h2o.pSat[i] / WATER_CRITICAL.pC;
      expect(Math.abs(p1 - p2)).toBeLessThan(1e-12);
      expect(Math.abs(p1 - p3)).toBeLessThan(1e-12);
    }
    expect(co2.pSat[5]).toBeCloseTo(CO2_CRITICAL.pC, -2);
    expect(co2.vLiq[5]).toBeCloseTo(co2.vGas[5], 12);

    // Near T_c: P_r(0.85) ~ 0.504, P_r(0.95) ~ 0.812, dP_r/dT_r -> 4
    expect(co2.pSat[1] / CO2_CRITICAL.pC).toBeCloseTo(0.504, 2);
    expect(co2.pSat[2] / CO2_CRITICAL.pC).toBeCloseTo(0.812, 2);
    const slopeNearTc = (1 - co2.pSat[4] / CO2_CRITICAL.pC) / (1 - 0.999);
    expect(slopeNearTc).toBeCloseTo(4.0, 1);

    // Spinodal curve and equilibriumVolume jump at P_sat
    const spin = spinodalCurve(CO2_VDW.a, CO2_VDW.b, 40, 0.6);
    expect(spin.v).toHaveLength(80);
    const mc = maxwellConstruction(280, CO2_VDW.a, CO2_VDW.b);
    const vAbove = equilibriumVolume(mc.pSat * 1.01, 280, CO2_VDW.a, CO2_VDW.b);
    const vBelow = equilibriumVolume(mc.pSat * 0.99, 280, CO2_VDW.a, CO2_VDW.b);
    expect(vAbove).toBeLessThan(mc.vLiq);
    expect(vBelow).toBeGreaterThan(mc.vGas);
  });

  it('computes lever rule, both latent heat routes, and Clausius-Clapeyron to high accuracy', () => {
    const lr = leverRule(0.15, 0.08, 0.27);
    expect(lr.xGas).toBeCloseTo(0.3684, 3);
    expect(lr.xLiq).toBeCloseTo(0.6316, 3);

    const T = 280;
    const { a, b } = CO2_VDW;
    const lEnt = latentHeat(T, a, b);
    const lFirst = latentHeatFromFirstLaw(T, a, b);
    expect((lEnt * N_A) / 1e3).toBeCloseTo(4.116, 2); // kJ/mol
    expect(Math.abs(lEnt - lFirst) / lEnt).toBeLessThan(1e-12);

    const cc = clausiusClapeyronCheck(T, a, b, 1e-3);
    expect(cc.numeric / 1e3).toBeCloseTo(79.0146, 3); // kPa/K
    expect(Math.abs(cc.numeric - cc.predicted) / cc.predicted).toBeLessThan(1e-9);

    // Halving dt quarters discretization error
    const c1 = clausiusClapeyronCheck(T, a, b, 0.5);
    const c2 = clausiusClapeyronCheck(T, a, b, 0.25);
    const err1 = Math.abs(c1.numeric - c1.predicted);
    const err2 = Math.abs(c2.numeric - c2.predicted);
    expect(err1 / err2).toBeCloseTo(4, 1);
  });
});

describe('published water/CO2 data, Clausius-Clapeyron fit, and Gibbs phase rule', () => {
  it('fits water vapour pressure (full and narrow ranges) and predicts mountain/cooker boiling points', () => {
    const fullTs = WATER_SATURATION_DATA.map((d) => d.t);
    const fullPs = WATER_SATURATION_DATA.map((d) => d.p);
    const fullFit = clausiusClapeyronFit(fullTs, fullPs);

    expect((fullFit.latentHeat * N_A) / 1e3).toBeCloseTo(42.49, 1);
    expect((fullFit.latentHeatError * N_A) / 1e3).toBeCloseTo(0.13, 1);
    expect(fullFit.boilingTemperature(101325)).toBeCloseTo(373.6, 1);

    const narrow = WATER_SATURATION_DATA.filter((d) => d.t >= 345 && d.t <= 405);
    const narrowFit = clausiusClapeyronFit(narrow.map((d) => d.t), narrow.map((d) => d.p));
    expect((narrowFit.latentHeat * N_A) / 1e3).toBeCloseTo(41.32, 1);
    expect(narrowFit.boilingTemperature(101325)).toBeCloseTo(373.26, 1);
    expect(narrowFit.boilingTemperature(0.7 * 101325)).toBeCloseTo(363.5, 0);
    expect(narrowFit.boilingTemperature(0.33 * 101325)).toBeCloseTo(344.6, 0);
    expect(narrowFit.boilingTemperature(2.0 * 101325)).toBeCloseTo(393.8, 0);

    // CO2 280 K real vs vdW ratio ~ 1.26
    const co2Real280 = CO2_SATURATION_DATA.find((d) => d.t === 280)!;
    const co2Model280 = maxwellConstruction(280, CO2_VDW.a, CO2_VDW.b);
    expect(co2Model280.pSat / co2Real280.p).toBeCloseTo(1.263, 2);
  });

  it('enforces Gibbs phase rule and guards invalid inputs', () => {
    expect(phaseRule(1, 1)).toBe(2);
    expect(phaseRule(1, 2)).toBe(1);
    expect(phaseRule(1, 3)).toBe(0);
    expect(phaseRule(2, 2)).toBe(2);
    expect(() => phaseRule(1, 4)).toThrow(RangeError);
    expect(() => maxwellConstruction(310, CO2_VDW.a, CO2_VDW.b)).toThrow(RangeError);
    expect(() => leverRule(0.3, 0.08, 0.27)).toThrow(RangeError);
    expect(isothermVolumes(5.255e6, 280, CO2_VDW.a, CO2_VDW.b)[1]).toBeGreaterThan(0);
  });
});
