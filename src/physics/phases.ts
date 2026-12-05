/**
 * Phase equilibrium of a van der Waals fluid: where the flat line goes, and why.
 * A TypeScript port of `thermolab.phases` (plus the reference CO2 and water saturation datasets),
 * standalone on top of `master`. Tests: tests/physics/phases.test.ts.
 *
 * MODEL SPECIFICATION
 *   System:        one van der Waals fluid -- fixed N, constants a and b per particle --
 *                  described by (P, v, T), which below T_c splits into two homogeneous
 *                  phases, liquid and gas, that share T, P and the chemical potential mu
 *   Dynamics:      none -- every function solves equilibrium conditions
 *   Boundary:      closed to matter; T (and, where asked, the total v or the pressure) is set
 *                  from outside, and the saturation pressure and the two coexisting volumes
 *                  are solved for
 *   Ensemble:      not applicable -- macroscopic thermodynamics on a mean-field equation of state
 *   Ignored:       interfaces and surface tension (the two phases meet at no cost),
 *                  nucleation kinetics (how long a metastable state survives), any solid
 *                  phase, and fluctuations near the critical point
 *   Valid when:    0 < T < T_c for the construction routines, tested over [T_RATIO_MIN, T_RATIO_MAX] * T_c;
 *                  metastable branches are statements of existence, not of lifetime
 *   Failure modes: T -> T_c, where the three roots coalesce and the equal-area residual loses
 *                  contrast; T >= T_c, where there is no coexistence; mean-field exponents near
 *                  T_c (module 15); and no solid phase / triple point
 */

import {
  K_B,
  N_A,
  R_GAS,
  vdwConstantsFromCritical,
  vdwCriticalPoint,
  vdwPressure,
  vdwPressureReduced,
} from './gases';

export { K_B, N_A, R_GAS, vdwConstantsFromCritical, vdwCriticalPoint, vdwPressure, vdwPressureReduced };

/** Solver's documented upper reduced-temperature limit, T / T_c. */
export const T_RATIO_MAX = 0.99999;

/** Solver's documented lower reduced-temperature limit, T / T_c (P_sat/P_c ~ 3.2e-4 at 0.3). */
export const T_RATIO_MIN = 0.3;

const BISECT_MAX_ITER = 300;
const VOLUME_MAX_ITER = 120;
const BISECT_RTOL = 4 * Number.EPSILON;
const P_FLOOR = 1e-14;
const V_FLOOR = (1 / 3) * (1 + 1e-9);

/* ------------------------------------------------------------------ reference constants & published datasets */

export const CO2_CRITICAL = { tC: 304.1282, pC: 7.3773e6 } as const;
export const WATER_CRITICAL = { tC: 647.096, pC: 22.064e6 } as const;
export const NITROGEN_CRITICAL = { tC: 126.19, pC: 3.3958e6 } as const;

export const CO2_VDW = vdwConstantsFromCritical(CO2_CRITICAL.tC, CO2_CRITICAL.pC);
export const WATER_VDW = vdwConstantsFromCritical(WATER_CRITICAL.tC, WATER_CRITICAL.pC);
export const NITROGEN_VDW = vdwConstantsFromCritical(NITROGEN_CRITICAL.tC, NITROGEN_CRITICAL.pC);

export interface TPPoint {
  readonly t: number;
  readonly p: number;
}

/** Span & Wagner (1996) CO2 vapour-pressure correlation from triple point (216.592 K) to T_c (304.1282 K). */
export const CO2_SATURATION_DATA: readonly TPPoint[] = [
  { t: 216.592, p: 517962 },
  { t: 220.0, p: 599128 },
  { t: 224.0, p: 706212 },
  { t: 228.0, p: 827034 },
  { t: 232.0, p: 962640 },
  { t: 236.0, p: 1.1141e6 },
  { t: 240.0, p: 1.2825e6 },
  { t: 244.0, p: 1.46897e6 },
  { t: 248.0, p: 1.67463e6 },
  { t: 252.0, p: 1.90067e6 },
  { t: 256.0, p: 2.14828e6 },
  { t: 260.0, p: 2.41871e6 },
  { t: 264.0, p: 2.71324e6 },
  { t: 268.0, p: 3.03324e6 },
  { t: 272.0, p: 3.38012e6 },
  { t: 276.0, p: 3.75539e6 },
  { t: 280.0, p: 4.1607e6 },
  { t: 284.0, p: 4.59785e6 },
  { t: 288.0, p: 5.06889e6 },
  { t: 292.0, p: 5.57622e6 },
  { t: 296.0, p: 6.12286e6 },
  { t: 300.0, p: 6.71307e6 },
  { t: 304.1282, p: 7.3773e6 },
];

/** IAPWS-95 (Wagner & Pruss 2002) water saturation-pressure table, 275 K to 425 K in 5 K steps. */
export const WATER_SATURATION_DATA: readonly TPPoint[] = [
  { t: 275.0, p: 698.436 },
  { t: 280.0, p: 991.759 },
  { t: 285.0, p: 1388.93 },
  { t: 290.0, p: 1919.88 },
  { t: 295.0, p: 2621.11 },
  { t: 300.0, p: 3536.72 },
  { t: 305.0, p: 4719.33 },
  { t: 310.0, p: 6231.2 },
  { t: 315.0, p: 8145.31 },
  { t: 320.0, p: 10546.4 },
  { t: 325.0, p: 13532.1 },
  { t: 330.0, p: 17214 },
  { t: 335.0, p: 21718.7 },
  { t: 340.0, p: 27189 },
  { t: 345.0, p: 33784.6 },
  { t: 350.0, p: 41683.1 },
  { t: 355.0, p: 51081.1 },
  { t: 360.0, p: 62194.7 },
  { t: 365.0, p: 75260.3 },
  { t: 370.0, p: 90535.5 },
  { t: 375.0, p: 108299 },
  { t: 380.0, p: 128852 },
  { t: 385.0, p: 152518 },
  { t: 390.0, p: 179642 },
  { t: 395.0, p: 210594 },
  { t: 400.0, p: 245765 },
  { t: 405.0, p: 285571 },
  { t: 410.0, p: 330449 },
  { t: 415.0, p: 380861 },
  { t: 420.0, p: 437291 },
  { t: 425.0, p: 500245 },
];

/** IAPWS (2011 / 2002) three phase boundaries of water meeting at the triple point (273.16 K, 611.657 Pa). */
export const WATER_PHASE_BOUNDARIES: {
  readonly sublimation: readonly TPPoint[];
  readonly melting: readonly TPPoint[];
  readonly vaporization: readonly TPPoint[];
} = {
  sublimation: [
    { t: 200.0, p: 0.162604 },
    { t: 205.0, p: 0.343815 },
    { t: 210.0, p: 0.701727 },
    { t: 215.0, p: 1.38584 },
    { t: 220.0, p: 2.65407 },
    { t: 225.0, p: 4.93902 },
    { t: 230.0, p: 8.94735 },
    { t: 235.0, p: 15.8053 },
    { t: 240.0, p: 27.2668 },
    { t: 245.0, p: 46.0052 },
    { t: 250.0, p: 76.0127 },
    { t: 255.0, p: 123.139 },
    { t: 260.0, p: 195.802 },
    { t: 265.0, p: 305.913 },
    { t: 270.0, p: 470.062 },
    { t: 273.16, p: 611.657 },
  ],
  melting: [
    { t: 251.165, p: 2.08567e8 },
    { t: 252.0, p: 2.02371e8 },
    { t: 254.0, p: 1.87194e8 },
    { t: 256.0, p: 1.71496e8 },
    { t: 258.0, p: 1.55213e8 },
    { t: 260.0, p: 1.38268e8 },
    { t: 262.0, p: 1.20567e8 },
    { t: 264.0, p: 1.01994e8 },
    { t: 266.0, p: 8.24029e7 },
    { t: 268.0, p: 6.15994e7 },
    { t: 270.0, p: 3.9313e7 },
    { t: 271.0, p: 2.74942e7 },
    { t: 272.0, p: 1.51357e7 },
    { t: 273.15, p: 135229 },
    { t: 273.16, p: 611.657 },
  ],
  vaporization: [
    { t: 273.16, p: 611.657 },
    { t: 280.0, p: 991.759 },
    { t: 290.0, p: 1919.88 },
    { t: 300.0, p: 3536.72 },
    { t: 310.0, p: 6231.2 },
    { t: 320.0, p: 10546.4 },
    { t: 330.0, p: 17214 },
    { t: 340.0, p: 27189 },
    { t: 350.0, p: 41683.1 },
    { t: 360.0, p: 62194.7 },
    { t: 370.0, p: 90535.5 },
    { t: 380.0, p: 128852 },
    { t: 390.0, p: 179642 },
    { t: 400.0, p: 245765 },
    { t: 410.0, p: 330449 },
    { t: 420.0, p: 437291 },
    { t: 430.0, p: 570254 },
    { t: 440.0, p: 733666 },
    { t: 450.0, p: 932203 },
    { t: 460.0, p: 1.17089e6 },
    { t: 470.0, p: 1.45509e6 },
    { t: 480.0, p: 1.79049e6 },
    { t: 490.0, p: 2.18309e6 },
    { t: 500.0, p: 2.63922e6 },
    { t: 510.0, p: 3.16553e6 },
    { t: 520.0, p: 3.76898e6 },
    { t: 530.0, p: 4.45689e6 },
    { t: 540.0, p: 5.23692e6 },
    { t: 550.0, p: 6.11718e6 },
    { t: 560.0, p: 7.10623e6 },
    { t: 570.0, p: 8.2132e6 },
    { t: 580.0, p: 9.44793e6 },
    { t: 590.0, p: 1.08212e7 },
    { t: 600.0, p: 1.23448e7 },
    { t: 610.0, p: 1.40326e7 },
    { t: 620.0, p: 1.59006e7 },
    { t: 630.0, p: 1.79689e7 },
    { t: 640.0, p: 2.02658e7 },
    { t: 647.096, p: 2.2064e7 },
  ],
};

/* ------------------------------------------------------------------ reduced equation of state & roots */

function antiderivativeR(vR: number, tR: number): number {
  return ((8 * tR) / 3) * Math.log(3 * vR - 1) + 3 / vR;
}

/** Reduced chemical potential mu / (P_c v_c) up to an additive function of T_r alone. */
export function vdwChemicalPotentialReduced(vR: number, tR: number): number {
  if (!(vR > 1 / 3)) throw new RangeError('reduced volume must exceed 1/3');
  if (!(tR > 0)) throw new RangeError('reduced temperature must be positive');
  return -((8 * tR) / 3) * Math.log(3 * vR - 1) + (8 * tR) / (3 * (3 * vR - 1)) - 6 / vR;
}

/** Real roots of x^3 + a2 x^2 + a1 x + a0 = 0, sorted ascending [low, mid, high]; mid/high NaN if 1 real root. */
function realCubicRoots(a2: number, a1: number, a0: number): [number, number, number] {
  const p = a1 - (a2 * a2) / 3;
  const q = (2 * a2 * a2 * a2) / 27 - (a2 * a1) / 3 + a0;
  const shift = -a2 / 3;
  const disc = -(4 * p * p * p + 27 * q * q);

  if (disc >= 0 && p < 0) {
    const amp = 2 * Math.sqrt(-p / 3);
    const cosArg = Math.max(-1, Math.min(1, ((1.5 * q) / p) * Math.sqrt(-3 / p)));
    const theta = Math.acos(cosArg) / 3;
    const rHigh = amp * Math.cos(theta) + shift;
    const rMid = amp * Math.cos(theta - (2 * Math.PI) / 3) + shift;
    const rLow = amp * Math.cos(theta - (4 * Math.PI) / 3) + shift;
    return [rLow, rMid, rHigh];
  }

  let rOne: number;
  if (p < 0) {
    const coshArg = Math.max(1, ((-1.5 * Math.abs(q)) / p) * Math.sqrt(-3 / p));
    rOne = -2 * Math.sign(q) * Math.sqrt(-p / 3) * Math.cosh(Math.acosh(coshArg) / 3);
  } else if (p > 0) {
    const sinhArg = ((1.5 * q) / p) * Math.sqrt(3 / p);
    rOne = -2 * Math.sqrt(p / 3) * Math.sinh(Math.asinh(sinhArg) / 3);
  } else {
    rOne = -Math.cbrt(q);
  }
  return [rOne + shift, NaN, NaN];
}

/** Reduced spinodal volumes (v_min at loop minimum, v_max at loop maximum) for 0 < tR < 1. */
export function spinodalVolumesReduced(tR: number): { vMin: number; vMax: number } {
  if (!(tR > 0) || !(tR < 1)) {
    throw new RangeError('spinodal volumes exist only for 0 < T_r < 1');
  }
  const [, vMin, vMax] = realCubicRoots(-9 / (4 * tR), 6 / (4 * tR), -1 / (4 * tR));
  return { vMin, vMax };
}

/** Log-bisection for v_r where P_r(v_r, tR) = pR on [lo, hi] where P_r is monotone. */
function bisectVolume(pR: number, tR: number, loInit: number, hiInit: number, increasing: boolean): number {
  let lo = loInit;
  let hi = hiInit;
  for (let i = 0; i < VOLUME_MAX_ITER; i++) {
    const mid = Math.sqrt(lo * hi);
    const f = vdwPressureReduced(mid, tR) - pR;
    const rootAbove = increasing ? f < 0 : f > 0;
    if (rootAbove) lo = mid;
    else hi = mid;
    if (hi - lo <= BISECT_RTOL * hi) break;
  }
  return 0.5 * (lo + hi);
}

/** Reduced isotherm roots (vLow, vMid, vHigh) for P_r(v_r, tR) = pR; vMid/vHigh are NaN if single crossing. */
export function isothermVolumesReduced(pR: number, tR: number): [number, number, number] {
  if (!(pR > 0) || !(tR > 0)) {
    throw new RangeError('reduced pressure and temperature must be positive');
  }
  const vTop = ((8 * tR) / pR + 1) / 3;
  if (tR >= 1) {
    return [bisectVolume(pR, tR, V_FLOOR, vTop, false), NaN, NaN];
  }
  const { vMin, vMax } = spinodalVolumesReduced(tR);
  const pMin = vdwPressureReduced(vMin, tR);
  const pMax = vdwPressureReduced(vMax, tR);
  if (pR > pMin && pR < pMax) {
    const low = bisectVolume(pR, tR, V_FLOOR, vMin, false);
    const mid = bisectVolume(pR, tR, vMin, vMax, true);
    const high = bisectVolume(pR, tR, vMax, vTop, false);
    return [low, mid, high];
  }
  if (pR >= pMax) {
    return [bisectVolume(pR, tR, V_FLOOR, vTop, false), NaN, NaN];
  }
  return [bisectVolume(pR, tR, vMax, vTop, false), NaN, NaN];
}

function equalAreaResidualR(pR: number, tR: number): number {
  const [vL, , vG] = isothermVolumesReduced(pR, tR);
  return antiderivativeR(vG, tR) - antiderivativeR(vL, tR) - pR * (vG - vL);
}

function equalMuResidualR(pR: number, tR: number): number {
  const [vL, , vG] = isothermVolumesReduced(pR, tR);
  return vdwChemicalPotentialReduced(vL, tR) - vdwChemicalPotentialReduced(vG, tR);
}

function bisectPressureR(tR: number, residual: (pR: number, tR: number) => number): number {
  const { vMin, vMax } = spinodalVolumesReduced(tR);
  let hi = vdwPressureReduced(vMax, tR);
  let lo = Math.max(vdwPressureReduced(vMin, tR), P_FLOOR * hi);
  for (let i = 0; i < BISECT_MAX_ITER; i++) {
    const mid = Math.sqrt(lo * hi);
    if (residual(mid, tR) > 0) lo = mid;
    else hi = mid;
    if (hi - lo <= BISECT_RTOL * hi) break;
  }
  return 0.5 * (lo + hi);
}

export interface ReducedCoexistence {
  readonly pSat: number;
  readonly vLiq: number;
  readonly vGas: number;
}

function checkReducedT(tR: number): void {
  if (!(tR > 0) || !Number.isFinite(tR)) throw new RangeError('temperature must be positive');
  if (tR >= 1) throw new RangeError('no coexistence at or above the critical temperature');
  if (tR > T_RATIO_MAX) {
    throw new RangeError(`construction is only trusted up to T = ${T_RATIO_MAX} T_c`);
  }
  if (tR < T_RATIO_MIN) {
    throw new RangeError(`construction requires T >= ${T_RATIO_MIN} T_c`);
  }
}

/** Reduced Maxwell construction (pSat, vLiq, vGas) at T_r in [T_RATIO_MIN, T_RATIO_MAX]. */
export function maxwellConstructionReduced(tR: number): ReducedCoexistence {
  checkReducedT(tR);
  const pSat = bisectPressureR(tR, equalAreaResidualR);
  const [vLiq, , vGas] = isothermVolumesReduced(pSat, tR);
  return { pSat, vLiq, vGas };
}

/** Reduced lobe areas (lowerLobe, upperLobe) cut by any horizontal line pR inside the loop. */
export function lobeAreasReduced(pR: number, tR: number): { lower: number; upper: number; vLiq: number; vMid: number; vGas: number } {
  const [vLiq, vMid, vGas] = isothermVolumesReduced(pR, tR);
  if (!Number.isFinite(vMid) || !Number.isFinite(vGas)) {
    throw new RangeError('pressure does not cut the sub-critical loop three times');
  }
  // Lower lobe sits on [vLiq, vMid] where P < pR; upper lobe sits on [vMid, vGas] where P > pR.
  const lower = pR * (vMid - vLiq) - (antiderivativeR(vMid, tR) - antiderivativeR(vLiq, tR));
  const upper = antiderivativeR(vGas, tR) - antiderivativeR(vMid, tR) - pR * (vGas - vMid);
  return { lower, upper, vLiq, vMid, vGas };
}

/* ------------------------------------------------------------------ public SI functions */

/**
 * mu(v, T) [J] of a van der Waals fluid, up to an additive function of T alone:
 * mu = -k_B T ln((v - b)/b) + k_B T b/(v - b) - 2a/v.
 */
export function vdwChemicalPotential(v: number, temperature: number, a: number, b: number): number {
  if (!(a > 0) || !(b > 0)) throw new RangeError('a and b must be positive');
  if (!(temperature > 0)) throw new RangeError('temperature must be positive');
  if (!(v > b)) throw new RangeError(`per-particle volume must exceed excluded volume b = ${b.toExponential(6)} m^3`);
  const kt = K_B * temperature;
  return -kt * Math.log((v - b) / b) + (kt * b) / (v - b) - (2 * a) / v;
}

/** Spinodal volumes (vMin at loop minimum, vMax at loop maximum) [m^3] at temperature T < T_c. */
export function spinodalVolumes(temperature: number, a: number, b: number): { vMin: number; vMax: number } {
  const { vC, tC } = vdwCriticalPoint(a, b);
  const tR = temperature / tC;
  if (!(tR > 0) || !(tR < 1)) {
    throw new RangeError(`reduced temperature T/T_c = ${tR.toPrecision(6)} must lie in (0, 1)`);
  }
  const { vMin, vMax } = spinodalVolumesReduced(tR);
  return { vMin: vC * vMin, vMax: vC * vMax };
}

/** Spinodal curve (liquid branch up to T_c, gas branch back down) in SI units. */
export function spinodalCurve(
  a: number,
  b: number,
  nPoints = 200,
  tMin = 0.5,
): { temperature: number[]; v: number[]; pressure: number[] } {
  if (nPoints < 2) throw new RangeError('nPoints must be at least 2');
  if (!(tMin > 0) || !(tMin < 1)) throw new RangeError('tMin must lie in (0, 1)');
  const { vC, tC, pC } = vdwCriticalPoint(a, b);
  const tRs: number[] = [];
  const vMins: number[] = [];
  const vMaxs: number[] = [];
  for (let i = 0; i < nPoints; i++) {
    const tR = tMin + ((1 - tMin) * i) / (nPoints - 1);
    tRs.push(tR);
    if (i === nPoints - 1) {
      vMins.push(1);
      vMaxs.push(1);
    } else {
      const { vMin, vMax } = spinodalVolumesReduced(tR);
      vMins.push(vMin);
      vMaxs.push(vMax);
    }
  }
  const temperature: number[] = [];
  const v: number[] = [];
  const pressure: number[] = [];
  for (let i = 0; i < nPoints; i++) {
    temperature.push(tC * tRs[i]);
    v.push(vC * vMins[i]);
    pressure.push(pC * vdwPressureReduced(vMins[i], tRs[i]));
  }
  for (let i = nPoints - 1; i >= 0; i--) {
    temperature.push(tC * tRs[i]);
    v.push(vC * vMaxs[i]);
    pressure.push(pC * vdwPressureReduced(vMaxs[i], tRs[i]));
  }
  return { temperature, v, pressure };
}

/** All per-particle volumes [m^3] where P(v, T) = pressure: [vLow, vMid, vHigh]. */
export function isothermVolumes(pressure: number, temperature: number, a: number, b: number): [number, number, number] {
  const { vC, tC, pC } = vdwCriticalPoint(a, b);
  const [low, mid, high] = isothermVolumesReduced(pressure / pC, temperature / tC);
  return [vC * low, vC * mid, vC * high];
}

export interface CoexistenceState {
  readonly pSat: number;
  readonly vLiq: number;
  readonly vGas: number;
}

/** (pSat, vLiq, vGas) [Pa, m^3, m^3] by bisecting the Maxwell equal-area condition. */
export function maxwellConstruction(temperature: number, a: number, b: number): CoexistenceState {
  const { vC, tC, pC } = vdwCriticalPoint(a, b);
  const tR = temperature / tC;
  checkReducedT(tR);
  const pSatR = bisectPressureR(tR, equalAreaResidualR);
  const [vLR, , vGR] = isothermVolumesReduced(pSatR, tR);
  return { pSat: pC * pSatR, vLiq: vC * vLR, vGas: vC * vGR };
}

/** (pSat, vLiq, vGas) [Pa, m^3, m^3] by bisecting mu_liq(P) = mu_gas(P) directly. */
export function coexistenceFromMu(temperature: number, a: number, b: number): CoexistenceState {
  const { vC, tC, pC } = vdwCriticalPoint(a, b);
  const tR = temperature / tC;
  checkReducedT(tR);
  const pSatR = bisectPressureR(tR, equalMuResidualR);
  const [vLR, , vGR] = isothermVolumesReduced(pSatR, tR);
  return { pSat: pC * pSatR, vLiq: vC * vLR, vGas: vC * vGR };
}

/** Coexistence arrays over a grid of temperatures; entries outside [T_RATIO_MIN, T_RATIO_MAX] are NaN except T === T_c. */
export function coexistenceCurve(
  temperatures: readonly number[],
  a: number,
  b: number,
): { pSat: number[]; vLiq: number[]; vGas: number[] } {
  const { vC, tC, pC } = vdwCriticalPoint(a, b);
  const pSat = new Array<number>(temperatures.length);
  const vLiq = new Array<number>(temperatures.length);
  const vGas = new Array<number>(temperatures.length);
  for (let i = 0; i < temperatures.length; i++) {
    const tR = temperatures[i] / tC;
    if (Math.abs(tR - 1) <= 1e-12) {
      pSat[i] = pC;
      vLiq[i] = vC;
      vGas[i] = vC;
    } else if (tR >= T_RATIO_MIN && tR <= T_RATIO_MAX) {
      const pR = bisectPressureR(tR, equalAreaResidualR);
      const [vLR, , vGR] = isothermVolumesReduced(pR, tR);
      pSat[i] = pC * pR;
      vLiq[i] = vC * vLR;
      vGas[i] = vC * vGR;
    } else {
      pSat[i] = NaN;
      vLiq[i] = NaN;
      vGas[i] = NaN;
    }
  }
  return { pSat, vLiq, vGas };
}

/** Stable equilibrium volume per particle [m^3] at (P, T): whichever phase has the lower mu. */
export function equilibriumVolume(pressure: number, temperature: number, a: number, b: number): number {
  const { vC, tC, pC } = vdwCriticalPoint(a, b);
  const pR = pressure / pC;
  const tR = temperature / tC;
  if (!(pR > 0) || !(tR > 0)) throw new RangeError('pressure and temperature must be positive');
  const [low, , high] = isothermVolumesReduced(pR, tR);
  if (!Number.isFinite(high)) return vC * low;
  const gasWins = vdwChemicalPotentialReduced(high, tR) < vdwChemicalPotentialReduced(low, tR);
  return vC * (gasWins ? high : low);
}

/** Lever rule: phase fractions (xLiq, xGas) for a mixed state with average volume v in [vLiq, vGas]. */
export function leverRule(v: number, vLiq: number, vGas: number): { xLiq: number; xGas: number } {
  if (!(vGas > vLiq)) throw new RangeError('vGas must exceed vLiq');
  if (v < vLiq || v > vGas) throw new RangeError('v must lie in [vLiq, vGas]');
  const xGas = (v - vLiq) / (vGas - vLiq);
  return { xLiq: 1 - xGas, xGas };
}

/* ------------------------------------------------------------------ latent heat & Clausius-Clapeyron */

/** Latent heat L = T (s_gas - s_liq) = k_B T ln((v_gas - b)/(v_liq - b)) [J per particle]. */
export function latentHeat(temperature: number, a: number, b: number): number {
  const { vLiq, vGas } = maxwellConstruction(temperature, a, b);
  return K_B * temperature * Math.log((vGas - b) / (vLiq - b));
}

/** Latent heat from first law: L = Delta u + P_sat Delta v [J per particle]. */
export function latentHeatFromFirstLaw(temperature: number, a: number, b: number): number {
  const { pSat, vLiq, vGas } = maxwellConstruction(temperature, a, b);
  const deltaU = a * (1 / vLiq - 1 / vGas);
  return deltaU + pSat * (vGas - vLiq);
}

/** Compare numerical dP_sat/dT (central difference, half-step dt) against Clausius-Clapeyron L / (T Delta v) [Pa/K]. */
export function clausiusClapeyronCheck(
  temperature: number,
  a: number,
  b: number,
  dt = 1e-3,
): { numeric: number; predicted: number } {
  if (!(dt > 0)) throw new RangeError('dt must be positive');
  const up = maxwellConstruction(temperature + dt, a, b).pSat;
  const down = maxwellConstruction(temperature - dt, a, b).pSat;
  const numeric = (up - down) / (2 * dt);
  const { vLiq, vGas } = maxwellConstruction(temperature, a, b);
  const predicted = latentHeat(temperature, a, b) / (temperature * (vGas - vLiq));
  return { numeric, predicted };
}

export interface SaturationFit {
  /** Fitted latent heat per particle [J]. */
  readonly latentHeat: number;
  /** Standard error of fitted latent heat per particle [J]. */
  readonly latentHeatError: number;
  readonly logPrefactor: number;
  readonly logPrefactorError: number;
  readonly residuals: number[];
  pressure(temperature: number): number;
  boilingTemperature(pressure: number): number;
}

/**
 * Ordinary least-squares fit of ln(P_sat) = A - L / (k_B T) against 1/T.
 * Standard errors come from the unweighted OLS covariance matrix (assuming homoscedastic noise in ln P).
 */
export function clausiusClapeyronFit(
  temperatures: readonly number[],
  pressures: readonly number[],
): SaturationFit {
  const n = temperatures.length;
  if (n !== pressures.length || n < 3) {
    throw new RangeError('temperatures and pressures must have matching length >= 3');
  }
  const xs = new Array<number>(n);
  const ys = new Array<number>(n);
  let meanX = 0;
  let meanY = 0;
  for (let i = 0; i < n; i++) {
    if (!(temperatures[i] > 0) || !(pressures[i] > 0)) {
      throw new RangeError('temperatures and pressures must be positive');
    }
    xs[i] = 1 / temperatures[i];
    ys[i] = Math.log(pressures[i]);
    meanX += xs[i];
    meanY += ys[i];
  }
  meanX /= n;
  meanY /= n;

  let sxx = 0;
  let sxy = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - meanX;
    sxx += dx * dx;
    sxy += dx * (ys[i] - meanY);
  }
  if (!(sxx > 0)) throw new RangeError('temperatures must span at least two distinct values');
  const slope = sxy / sxx;
  const intercept = meanY - slope * meanX;

  const residuals = new Array<number>(n);
  let rss = 0;
  for (let i = 0; i < n; i++) {
    const r = ys[i] - (intercept + slope * xs[i]);
    residuals[i] = r;
    rss += r * r;
  }
  const s2 = rss / (n - 2);
  const seSlope = Math.sqrt(s2 / sxx);
  const seIntercept = Math.sqrt(s2 * (1 / n + (meanX * meanX) / sxx));

  const latentHeatVal = -slope * K_B;
  const latentHeatError = seSlope * K_B;

  return {
    latentHeat: latentHeatVal,
    latentHeatError,
    logPrefactor: intercept,
    logPrefactorError: seIntercept,
    residuals,
    pressure(temperature: number): number {
      if (!(temperature > 0)) throw new RangeError('temperature must be positive');
      return Math.exp(intercept - latentHeatVal / (K_B * temperature));
    },
    boilingTemperature(pressure: number): number {
      if (!(pressure > 0)) throw new RangeError('pressure must be positive');
      const denom = intercept - Math.log(pressure);
      if (!(denom > 0)) {
        throw new RangeError(`pressure ${pressure.toPrecision(6)} Pa exceeds the Clausius-Clapeyron high-T asymptote`);
      }
      return latentHeatVal / (K_B * denom);
    },
  };
}

/** Gibbs phase rule: F = C - P + 2 intensive degrees of freedom. */
export function phaseRule(components: number, phases: number): number {
  if (!Number.isInteger(components) || !Number.isInteger(phases) || components < 1 || phases < 1) {
    throw new RangeError('components and phases must be positive integers');
  }
  const f = components - phases + 2;
  if (f < 0) throw new RangeError(`${phases} phases of ${components} component(s) cannot coexist`);
  return f;
}
