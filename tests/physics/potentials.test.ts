import { describe, expect, it } from 'vitest';
import {
  ARGON_VDW_A,
  ARGON_VDW_B,
  K_B,
  M_ARGON,
  N_A,
  R_GAS,
  einsteinSolid,
  einsteinSolidFreeEnergy,
  energyAtEntropy,
  enthalpyFrom,
  entropyAt,
  entropyFromGauge,
  freeEnergyMinimization,
  gaugeReadings,
  gibbsFrom,
  helmholtzForm,
  helmholtzFrom,
  idealGasFreeEnergy,
  ledgerAt,
  legendreTransform,
  maxwellCheck,
  monatomicIdealGas,
  pressureAt,
  rubberBandFit,
  tangentIntercepts,
  throttle,
  vanDerWaalsGas,
  vdwCriticalPoint,
  vdwFreeEnergy,
} from '../../src/physics/potentials';

describe('thermodynamic potentials from fundamental relations', () => {
  const idealAr = monatomicIdealGas(M_ARGON);
  const vdwAr = vanDerWaalsGas(M_ARGON, ARGON_VDW_A, ARGON_VDW_B);

  it('locates states and matches closed forms for U, H, F, G and G = mu N', () => {
    const T = 300;
    const P = 1e5;
    const V = (R_GAS * T) / P;

    const fNum = helmholtzFrom(idealAr, T, V, N_A);
    const fClosed = idealGasFreeEnergy(T, V, N_A, M_ARGON);
    expect(Math.abs(fNum - fClosed) / Math.abs(fClosed)).toBeLessThan(1e-9);

    const gNum = gibbsFrom(idealAr, T, P, N_A);
    const led = ledgerAt(idealAr, T, V, N_A);
    expect(Math.abs(gNum - led.gibbs) / Math.abs(gNum)).toBeLessThan(1e-8);
    expect(Math.abs(led.gibbs - led.chemicalPotential * N_A) / Math.abs(led.gibbs)).toBeLessThan(1e-6);

    const hNum = enthalpyFrom(idealAr, led.entropy, P, N_A);
    expect(Math.abs(hNum - 2.5 * R_GAS * T) / (2.5 * R_GAS * T)).toBeLessThan(1e-7);

    // Einstein solid closed form F = n k_B T ln(1 - exp(-eps / (k_B T)))
    const eps = 200 * K_B;
    const solid = einsteinSolid(eps);
    const fEin = helmholtzFrom(solid, 300, 1, 100);
    const fEinClosed = einsteinSolidFreeEnergy(300, 100, eps);
    expect(Math.abs(fEin - fEinClosed) / Math.abs(fEinClosed)).toBeLessThan(1e-8);
  });

  it('Legendre-transforms U(S) to F(T) with 2nd-order points and 4th-order curve accuracy, and refuses dents', () => {
    const eps = 100 * K_B;
    const solid = einsteinSolid(eps);
    const n = 1;
    // Grid of S values corresponding to T from ~40 K to ~1000 K
    const sMin = entropyAt(solid, 40, 1, n);
    const sMax = entropyAt(solid, 1000, 1, n);

    const maxCurveErr = (m: number): number => {
      const sGrid = new Float64Array(m);
      const uGrid = new Float64Array(m);
      for (let i = 0; i < m; i++) {
        sGrid[i] = sMin + ((sMax - sMin) * i) / (m - 1);
        uGrid[i] = energyAtEntropy(solid, sGrid[i], 1, n);
      }
      const { slope, intercept } = legendreTransform(uGrid, sGrid);
      let worst = 0;
      for (let i = 2; i < m - 2; i++) {
        const fTrue = einsteinSolidFreeEnergy(slope[i], n, eps);
        const rel = Math.abs(intercept[i] - fTrue) / Math.abs(fTrue);
        if (rel > worst) worst = rel;
      }
      return worst;
    };

    const e25 = maxCurveErr(25);
    const e50 = maxCurveErr(50);
    const e100 = maxCurveErr(100);
    // 4th-order curve accuracy (stationary tangent intercept): doubling grid cuts error by ~16x
    expect(e25).toBeLessThan(1e-5);
    expect(e25 / e50).toBeGreaterThan(10);
    expect(e50 / e100).toBeGreaterThan(10);

    // Below T_c (~150.9 K for vdW argon), F(V) has a non-convex dent:
    // tangentIntercepts traces the swallowtail fold, while legendreTransform refuses it.
    const { tC, vC } = vdwCriticalPoint(ARGON_VDW_A, ARGON_VDW_B);
    expect(tC).toBeCloseTo(150.85, 1);
    const tSub = 0.85 * tC;
    const vGrid = new Float64Array(200);
    const fGrid = new Float64Array(200);
    for (let i = 0; i < 200; i++) {
      const v = (0.48 * vC + ((4.5 * vC - 0.48 * vC) * i) / 199) * N_A;
      vGrid[i] = v;
      fGrid[i] = vdwFreeEnergy(tSub, v, N_A, M_ARGON, ARGON_VDW_A, ARGON_VDW_B);
    }
    const raw = tangentIntercepts(fGrid, vGrid);
    expect(raw.slope.length).toBe(200);
    expect(() => legendreTransform(fGrid, vGrid)).toThrow(/strictly monotone/);
  });

  it('verifies Maxwell cross-derivative gap shrinks at O(h^2) for genuine vdW and stalls for mismatched pair', () => {
    const [mVdw, nVdw] = helmholtzForm(vdwAr, N_A);
    const T = 300;
    const V = 1.5e-4; // 0.15 L for 1 mol

    const g1 = Math.abs(maxwellCheck(mVdw, nVdw, T, V, 0.04));
    const g2 = Math.abs(maxwellCheck(mVdw, nVdw, T, V, 0.02));
    const g3 = Math.abs(maxwellCheck(mVdw, nVdw, T, V, 0.01));
    expect(g1).toBeLessThan(1e-3);
    expect(g1 / g2).toBeGreaterThan(3.5);
    expect(g2 / g3).toBeGreaterThan(3.5);

    // Mismatched pair: ideal entropy + van der Waals pressure -> gap ≈ Nb / (2V - Nb)
    const [mIdeal] = helmholtzForm(idealAr, N_A);
    const expectedGap = (N_A * ARGON_VDW_B) / (2 * V - N_A * ARGON_VDW_B);
    expect(expectedGap).toBeCloseTo(0.1194, 3);
    const mmBig = Math.abs(maxwellCheck(mIdeal, nVdw, T, V, 0.02));
    const mmSmall = Math.abs(maxwellCheck(mIdeal, nVdw, T, V, 0.002));
    expect(mmBig).toBeCloseTo(expectedGap, 2);
    expect(mmSmall).toBeCloseTo(expectedGap, 3);
  });

  it('demonstrates F falling while U rises for van der Waals argon against a 300 K bath', () => {
    const trace = freeEnergyMinimization(vdwAr, 300, 4e-3, 2 * N_A, N_A, 0.25, 101);
    const last = trace.share.length - 1;

    // Piston stops at equal densities: V_A / V = 2 / 3
    expect(trace.share[last]).toBeCloseTo(2 / 3, 5);
    expect(trace.pressureA[last] / 1e5).toBeCloseTo(18.41, 1);
    expect(trace.pressureB[last] / 1e5).toBeCloseTo(18.41, 1);

    const dU = trace.energy[last] - trace.energy[0];
    const dF = trace.freeEnergy[last] - trace.freeEnergy[0];
    const tDsSys = 300 * trace.systemEntropyChange[last];
    const tDsBath = 300 * trace.bathEntropyChange[last];
    const dSTot = trace.totalEntropyChange[last];

    expect(dU).toBeCloseTo(282.3, 0);
    expect(dF).toBeCloseTo(-2763.0, 0);
    expect(tDsSys).toBeCloseTo(3045.3, 0);
    expect(tDsBath).toBeCloseTo(-282.3, 0);
    expect(dSTot).toBeCloseTo(9.21, 2);
    expect(dSTot).toBeCloseTo(-dF / 300, 8);

    // F strictly decreases and S_tot strictly increases at every step
    for (let i = 1; i <= last; i++) {
      expect(trace.freeEnergy[i]).toBeLessThanOrEqual(trace.freeEnergy[i - 1] + 1e-9);
      expect(trace.totalEntropyChange[i]).toBeGreaterThanOrEqual(trace.totalEntropyChange[i - 1] - 1e-12);
    }

    // Ideal argon: Delta U = 0, Delta F ≈ -2870 J
    const idealTrace = freeEnergyMinimization(idealAr, 300, 4e-3, 2 * N_A, N_A, 0.25, 21);
    const iLast = idealTrace.share.length - 1;
    expect(Math.abs(idealTrace.energy[iLast] - idealTrace.energy[0])).toBeLessThan(1e-6);
    expect(idealTrace.freeEnergy[iLast] - idealTrace.freeEnergy[0]).toBeCloseTo(-2870.3, 0);
  });

  it('conserves enthalpy in Joule-Thomson throttling and cools van der Waals argon', () => {
    const thIdeal = throttle(idealAr, N_A, 300, 50e5, 1e5);
    expect(thIdeal.temperatureOut).toBeCloseTo(300.0, 4);
    expect(Math.abs(thIdeal.enthalpyOut - thIdeal.enthalpyIn) / thIdeal.enthalpyIn).toBeLessThan(1e-12);

    const thVdw = throttle(vdwAr, N_A, 300, 50e5, 1e5);
    expect(thVdw.temperatureOut).toBeCloseTo(281.74, 1);
    expect(thVdw.temperatureChange).toBeCloseTo(-18.26, 1);
    expect(thVdw.energyOut - thVdw.energyIn).toBeCloseTo(50, -1); // ~+50 J/mol
    expect(Math.abs(thVdw.enthalpyOut - thVdw.enthalpyIn) / thVdw.enthalpyIn).toBeLessThan(1e-12);

    // Small pressure drop near 1 bar: Joule-Thomson coefficient ≈ 0.3684 K/bar (dilute limit 0.3687 K/bar)
    const thSmall = throttle(vdwAr, N_A, 300, 1.1e5, 0.9e5);
    const muJTPerBar = (thSmall.temperatureIn - thSmall.temperatureOut) / 0.2;
    expect(muJTPerBar).toBeCloseTo(0.3684, 3);
  });

  it('reconstructs entropy from noisy pressure-gauge readings and fits the rubber-band dataset', () => {
    // Noiseless vdW argon doubling from 0.2 to 0.4 L: Delta S = R ln((0.4 - b_m)/(0.2 - b_m)) ≈ 6.520 J/K
    const temps = [280, 290, 300, 310, 320];
    const vols = Float64Array.from({ length: 17 }, (_, i) => 0.2e-3 * Math.pow(2, i / 16));
    const exactPress = Array.from(vols, (v) => Float64Array.from(temps, (t) => pressureAt(vdwAr, t, v, N_A)));
    const recon = entropyFromGauge(temps, vols, exactPress);
    const expectedVdwDS = R_GAS * Math.log((0.4e-3 - N_A * ARGON_VDW_B) / (0.2e-3 - N_A * ARGON_VDW_B));
    expect(expectedVdwDS).toBeCloseTo(6.520, 2);
    expect(recon.entropyChange[recon.entropyChange.length - 1]).toBeCloseTo(expectedVdwDS, 3);

    // Noisy ideal gas gauge (0.2% noise, 9 temps x 9 vols from 1 to 2 L, 1e21 atoms)
    const t9 = Float64Array.from({ length: 9 }, (_, i) => 280 + 5 * i);
    const v9 = Float64Array.from({ length: 9 }, (_, i) => 1e-3 * Math.pow(2, i / 8));
    const noisyP = gaugeReadings(idealAr, 1e21, t9, v9, 0.002, 42);
    const noisyRecon = entropyFromGauge(t9, v9, noisyP);
    const trueDS = 1e21 * K_B * Math.log(2);
    const measured = noisyRecon.entropyChange[8];
    const err = noisyRecon.entropyError[8];
    expect(Math.abs(measured - trueDS)).toBeLessThan(4 * err);
    expect(err / trueDS).toBeLessThan(0.02);

    // Rubber-band fit: (df/dT)_L ≈ 5.79 ± 0.17 mN/K
    const fit = rubberBandFit();
    expect(fit.slope * 1e3).toBeCloseTo(5.79, 1);
    expect(fit.slopeError * 1e3).toBeCloseTo(0.17, 1);
  });
});
