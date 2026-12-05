/**
 * Thermal radiation and the heat capacity of solids: one quantum rule, two rescues.
 *
 * Faithful TypeScript port of ThermoLab's `thermolab.radiation` (module 16), standalone on top of
 * `master` (imports only from `./gases` and `./kinetics`). Includes the full published COBE/FIRAS
 * cosmic microwave background monopole table (Fixsen et al., ApJ 473, 576 (1996)) and NIST silver
 * heat-capacity table (Smith & Fickett, J. Res. NIST 100, 119 (1995)).
 */

import { K_B, N_A, R_GAS } from './gases';
import { normal, uniform } from './kinetics';

export { K_B, N_A, R_GAS };

/** Planck constant [J s] (exact, 2019 SI). */
export const PLANCK_H = 6.62607015e-34;

/** Reduced Planck constant hbar = h / (2 pi) [J s]. */
export const H_BAR = PLANCK_H / (2 * Math.PI);

/** Speed of light in vacuum [m/s] (exact, SI). */
export const C_LIGHT = 299_792_458;

/** Apery's constant zeta(3) = sum 1/n^3, setting the photon number density. */
export const ZETA_3 = 1.2020569031595942;

/** Upper dimensionless limit x = h nu / (k_B T) for spectral quadrature (tail ~ 4e-18). */
export const SPECTRUM_X_MAX = 50.0;

/** Upper dimensionless limit x = hbar omega / (k_B T) for Debye quadrature (tail < 1e-19). */
export const DEBYE_X_MAX = 60.0;

/** Silver molar mass [kg/mol] (NIST, Smith & Fickett 1995). */
export const SILVER_MOLAR_MASS = 0.1078682;

/** Silver electronic Sommerfeld coefficient gamma [J mol^-1 K^-2] (Smith & Fickett 1995). */
export const SILVER_GAMMA = 0.6409e-3;

/** Conversion factor from MJy/sr to SI spectral radiance [W m^-2 Hz^-1 sr^-1]. */
export const MJY_SR_TO_SI = 1e-20;

/**
 * Positive root of x = power * (1 - exp(-x)) via Newton's method.
 * power = 3 gives the peak of u_nu (2.8214...); power = 5 gives the peak of u_lambda (4.9651...).
 */
export function wienRoot(power: number): number {
  if (!(power > 1)) throw new RangeError('power must exceed 1 for a positive root to exist');
  let x = power;
  for (let i = 0; i < 50; i++) {
    const ex = Math.exp(-x);
    const step = (x - power * (1 - ex)) / (1 - power * ex);
    x -= step;
    if (Math.abs(step) < 1e-15 * x) return x;
  }
  throw new Error('Newton iteration did not converge in wienRoot');
}

/** x at the peak of u_nu: nu_max = WIEN_X_NU * k_B T / h (2.821439...). */
export const WIEN_X_NU = wienRoot(3);

/** x at the peak of u_lambda: lambda_max = h c / (WIEN_X_LAMBDA * k_B T) (4.965114...). */
export const WIEN_X_LAMBDA = wienRoot(5);

/** Wien displacement constant b = lambda_max * T [m K] (2.897771955e-3 m K). */
export const WIEN_B = (PLANCK_H * C_LIGHT) / (WIEN_X_LAMBDA * K_B);

/** Universal ratio nu_max * lambda_max / c = WIEN_X_NU / WIEN_X_LAMBDA (0.56825...). */
export const DUAL_PEAK_RATIO = WIEN_X_NU / WIEN_X_LAMBDA;

/** Radiation constant a in u = a T^4 [J m^-3 K^-4]: 8 pi^5 k_B^4 / (15 h^3 c^3). */
export const RADIATION_CONSTANT =
  (8 * Math.PI ** 5 * K_B ** 4) / (15 * PLANCK_H ** 3 * C_LIGHT ** 3);

/** Stefan-Boltzmann constant sigma = a c / 4 [W m^-2 K^-4]. */
export const STEFAN_BOLTZMANN = (RADIATION_CONSTANT * C_LIGHT) / 4;

/* ------------------------------------------------------------------ quadrature helpers */

/** Composite Simpson integral of `values` sampled on a uniform `grid` (odd number of points >= 3). */
export function simpson(values: readonly number[], grid: readonly number[]): number {
  const n = values.length;
  if (n !== grid.length) throw new RangeError('values and grid must have equal length');
  if (n < 3 || n % 2 === 0) throw new RangeError('Simpson rule requires an odd number of points >= 3');
  const h = (grid[n - 1] - grid[0]) / (n - 1);
  let oddSum = 0;
  let evenSum = 0;
  for (let i = 1; i < n - 1; i += 2) oddSum += values[i];
  for (let i = 2; i < n - 1; i += 2) evenSum += values[i];
  return (h / 3) * (values[0] + values[n - 1] + 4 * oddSum + 2 * evenSum);
}

const glCache = new Map<number, { nodes: Float64Array; weights: Float64Array }>();

/** Gauss-Legendre quadrature nodes and weights on [-1, 1] via Newton-Raphson on P_n(x). */
export function gaussLegendre(n: number): { nodes: Float64Array; weights: Float64Array } {
  if (!Number.isInteger(n) || n < 1) throw new RangeError('n must be a positive integer');
  const cached = glCache.get(n);
  if (cached) return cached;

  const nodes = new Float64Array(n);
  const weights = new Float64Array(n);
  const m = (n + 1) >> 1;

  for (let i = 0; i < m; i++) {
    let x = Math.cos((Math.PI * (i + 0.75)) / (n + 0.5));
    let dp = 0;
    for (let iter = 0; iter < 50; iter++) {
      let p0 = 1;
      let p1 = x;
      for (let k = 2; k <= n; k++) {
        const pk = ((2 * k - 1) * x * p1 - (k - 1) * p0) / k;
        p0 = p1;
        p1 = pk;
      }
      dp = (n * (x * p1 - p0)) / (x * x - 1);
      const dx = p1 / dp;
      x -= dx;
      if (Math.abs(dx) < 1e-15) break;
    }
    const w = 2 / ((1 - x * x) * dp * dp);
    nodes[i] = -x;
    nodes[n - 1 - i] = x;
    weights[i] = w;
    weights[n - 1 - i] = w;
  }

  const entry = { nodes, weights };
  glCache.set(n, entry);
  return entry;
}

/* ------------------------------------------------------------------ one mode */

/** Mean number of quanta in one harmonic mode: <n> = 1 / (exp(quantum / (k_B T)) - 1). */
export function modeOccupation(quantum: number, temperature: number): number {
  if (!(quantum > 0) || !(temperature > 0)) {
    throw new RangeError('quantum and temperature must be positive');
  }
  const x = quantum / (K_B * temperature);
  return Math.exp(-x) / -Math.expm1(-x);
}

/** Mean energy above the ground state of one mode of frequency nu: h nu / (exp(h nu / k_B T) - 1) [J]. */
export function meanModeEnergy(nu: number, temperature: number): number {
  if (!(nu >= 0) || !(temperature > 0)) {
    throw new RangeError('nu must be non-negative and temperature must be positive');
  }
  if (nu === 0) return K_B * temperature;
  const quantum = PLANCK_H * nu;
  const x = quantum / (K_B * temperature);
  if (x === 0) return K_B * temperature;
  return (quantum * Math.exp(-x)) / -Math.expm1(-x);
}

/* ------------------------------------------------------------------ cavity mode counting */

/** Electromagnetic mode density g(nu) = 8 pi V nu^2 / c^3 [1/Hz] (default V = 1 m^3). */
export function modeDensity(nu: number, volume = 1): number {
  if (!(nu >= 0) || !(volume > 0)) {
    throw new RangeError('nu must be non-negative and volume must be positive');
  }
  return (8 * Math.PI * volume * nu * nu) / C_LIGHT ** 3;
}

/**
 * Exact lattice count of standing waves in a cube of side L with frequency <= nuMax.
 * Counts positive-integer triples (n_x, n_y, n_z) with c |n| / (2 L) <= nuMax, times 2 polarizations.
 */
export function countCavityModes(side: number, nuMax: number): number {
  if (!(side > 0) || !(nuMax > 0)) throw new RangeError('side and nuMax must be positive');
  const radius = (2 * side * nuMax) / C_LIGHT;
  const nTop = Math.floor(radius);
  if (nTop > 4000) throw new RangeError('cutoff too high to enumerate explicitly');
  if (nTop < 1) return 0;
  const r2 = radius * radius;
  let sum = 0;
  for (let nx = 1; nx <= nTop; nx++) {
    const remX = r2 - nx * nx;
    if (remX < 2) break;
    const nyMax = Math.floor(Math.sqrt(remX - 1));
    for (let ny = 1; ny <= nyMax; ny++) {
      const rem = remX - ny * ny;
      if (rem >= 1) sum += Math.floor(Math.sqrt(rem));
    }
  }
  return 2 * sum;
}

/** Continuum cavity mode count N(nu) = (8 pi V / (3 c^3)) nu^3. */
export function modeCountSmooth(side: number, nuMax: number): number {
  if (!(side > 0) || !(nuMax > 0)) throw new RangeError('side and nuMax must be positive');
  return (8 * Math.PI * side ** 3 * nuMax ** 3) / (3 * C_LIGHT ** 3);
}

/* ------------------------------------------------------------------ blackbody spectra */

/** Planck spectral energy density per unit frequency u_nu = g(nu) * <E(nu, T)> [J s m^-3]. */
export function planckUNu(nu: number, temperature: number): number {
  return modeDensity(nu, 1) * meanModeEnergy(nu, temperature);
}

/** Classical Rayleigh-Jeans spectral energy density per unit frequency 8 pi nu^2 k_B T / c^3 [J s m^-3]. */
export function rayleighJeansUNu(nu: number, temperature: number): number {
  if (!(temperature > 0)) throw new RangeError('temperature must be positive');
  return modeDensity(nu, 1) * K_B * temperature;
}

/** Planck spectral energy density per unit wavelength u_lambda = u_nu * (c / lambda^2) [J m^-4]. */
export function planckULambda(lam: number, temperature: number): number {
  if (!(lam > 0)) throw new RangeError('wavelength must be positive');
  const nu = C_LIGHT / lam;
  return (planckUNu(nu, temperature) * C_LIGHT) / (lam * lam);
}

/** Classical Rayleigh-Jeans spectral energy density per unit wavelength 8 pi k_B T / lambda^4 [J m^-4]. */
export function rayleighJeansULambda(lam: number, temperature: number): number {
  if (!(lam > 0) || !(temperature > 0)) {
    throw new RangeError('wavelength and temperature must be positive');
  }
  return (8 * Math.PI * K_B * temperature) / lam ** 4;
}

/** Spectral radiance B_nu = (c / (4 pi)) u_nu [W m^-2 Hz^-1 sr^-1]. */
export function planckRadianceNu(nu: number, temperature: number): number {
  return (C_LIGHT / (4 * Math.PI)) * planckUNu(nu, temperature);
}

/** Peak frequency nu_max of u_nu [Hz]: 2.821 k_B T / h. */
export function wienPeakNu(temperature: number): number {
  if (!(temperature > 0)) throw new RangeError('temperature must be positive');
  return (WIEN_X_NU * K_B * temperature) / PLANCK_H;
}

/** Peak wavelength lambda_max of u_lambda [m]: b / T. */
export function wienPeakLambda(temperature: number): number {
  if (!(temperature > 0)) throw new RangeError('temperature must be positive');
  return WIEN_B / temperature;
}

/** Total equilibrium radiation energy density u = a T^4 [J/m^3]. */
export function energyDensity(temperature: number): number {
  if (!(temperature > 0)) throw new RangeError('temperature must be positive');
  return RADIATION_CONSTANT * temperature ** 4;
}

/** Blackbody radiated flux (power per unit area) sigma T^4 [W/m^2]. */
export function radiatedFlux(temperature: number): number {
  if (!(temperature > 0)) throw new RangeError('temperature must be positive');
  return STEFAN_BOLTZMANN * temperature ** 4;
}

/** Numerical integral of planckUNu over [0, 50 k_B T / h] by composite Simpson rule [J/m^3]. */
export function integrateUNu(temperature: number, nPoints = 4096): number {
  if (!(temperature > 0)) throw new RangeError('temperature must be positive');
  if (!Number.isInteger(nPoints) || nPoints < 2 || nPoints % 2 !== 0) {
    throw new RangeError('nPoints must be an even integer >= 2');
  }
  const nuMax = (SPECTRUM_X_MAX * K_B * temperature) / PLANCK_H;
  const grid = new Array<number>(nPoints + 1);
  const vals = new Array<number>(nPoints + 1);
  for (let i = 0; i <= nPoints; i++) {
    const nu = (nuMax * i) / nPoints;
    grid[i] = nu;
    vals[i] = planckUNu(nu, temperature);
  }
  return simpson(vals, grid);
}

/** Numerical integral of planckULambda in ln(lambda) by composite Simpson rule [J/m^3]. */
export function integrateULambda(temperature: number, nPoints = 4096): number {
  if (!(temperature > 0)) throw new RangeError('temperature must be positive');
  if (!Number.isInteger(nPoints) || nPoints < 2 || nPoints % 2 !== 0) {
    throw new RangeError('nPoints must be an even integer >= 2');
  }
  const scale = (PLANCK_H * C_LIGHT) / (K_B * temperature);
  const lo = Math.log(scale / SPECTRUM_X_MAX);
  const hi = Math.log(scale * 1e6);
  const grid = new Array<number>(nPoints + 1);
  const vals = new Array<number>(nPoints + 1);
  for (let i = 0; i <= nPoints; i++) {
    const lnLam = lo + ((hi - lo) * i) / nPoints;
    const lam = Math.exp(lnLam);
    grid[i] = lnLam;
    vals[i] = planckULambda(lam, temperature) * lam;
  }
  return simpson(vals, grid);
}

/** Compare numerical integral of u_nu with the closed-form Stefan-Boltzmann energy density a T^4. */
export function stefanBoltzmannCheck(
  temperature: number,
  nPoints = 4096,
): { numeric: number; exact: number } {
  return { numeric: integrateUNu(temperature, nPoints), exact: energyDensity(temperature) };
}

/** Fraction of blackbody energy between wavelengths lamShort and lamLong (SI metres). */
export function bandFraction(
  temperature: number,
  lamShort: number,
  lamLong: number,
  nPoints = 2048,
): number {
  if (!(temperature > 0)) throw new RangeError('temperature must be positive');
  if (!(lamShort > 0) || !(lamLong > lamShort)) {
    throw new RangeError('need 0 < lamShort < lamLong');
  }
  if (!Number.isInteger(nPoints) || nPoints < 2 || nPoints % 2 !== 0) {
    throw new RangeError('nPoints must be an even integer >= 2');
  }
  const grid = new Array<number>(nPoints + 1);
  const vals = new Array<number>(nPoints + 1);
  for (let i = 0; i <= nPoints; i++) {
    const lam = lamShort + ((lamLong - lamShort) * i) / nPoints;
    grid[i] = lam;
    vals[i] = planckULambda(lam, temperature);
  }
  return simpson(vals, grid) / energyDensity(temperature);
}

/* ------------------------------------------------------------------ photon gas */

/** Equilibrium photon number density n = 16 pi zeta(3) (k_B T / (h c))^3 [1/m^3]. */
export function photonNumberDensity(temperature: number): number {
  if (!(temperature > 0)) throw new RangeError('temperature must be positive');
  return 16 * Math.PI * ZETA_3 * ((K_B * temperature) / (PLANCK_H * C_LIGHT)) ** 3;
}

export interface PhotonGas {
  readonly temperature: number;
  /** Energy density u = a T^4 [J/m^3]. */
  readonly energyDensity: number;
  /** Radiation pressure P = u / 3 [Pa]. */
  readonly pressure: number;
  /** Entropy density s = (4/3) a T^3 [J K^-1 m^-3]. */
  readonly entropyDensity: number;
  /** Photon number density n [1/m^3]. */
  readonly numberDensity: number;
  /** Helmholtz free energy density f = u - T s = -P [J/m^3]. */
  readonly freeEnergyDensity: number;
  /** Mean energy per photon u / n = (pi^4 / (30 zeta(3))) k_B T = 2.701 k_B T [J]. */
  readonly energyPerPhoton: number;
}

/** Equilibrium photon gas properties per unit volume at temperature T (SI units). */
export function photonGas(temperature: number): PhotonGas {
  if (!(temperature > 0)) throw new RangeError('temperature must be positive');
  const u = RADIATION_CONSTANT * temperature ** 4;
  const pressure = u / 3;
  const s = (4 * RADIATION_CONSTANT * temperature ** 3) / 3;
  const n = photonNumberDensity(temperature);
  return {
    temperature,
    energyDensity: u,
    pressure,
    entropyDensity: s,
    numberDensity: n,
    freeEnergyDensity: u - temperature * s,
    energyPerPhoton: u / n,
  };
}

/* ------------------------------------------------------------------ solids: Einstein and Debye */

/** Heat capacity of one quantum harmonic oscillator of level spacing `quantum` [J/K]. */
export function harmonicHeatCapacity(quantum: number, temperature: number): number {
  if (!(quantum > 0) || !(temperature > 0)) {
    throw new RangeError('quantum and temperature must be positive');
  }
  const x = quantum / (K_B * temperature);
  if (x > 700) return 0;
  const s = Math.sinh(0.5 * x);
  const ratio = x / (2 * s);
  return K_B * ratio * ratio;
}

/** Einstein solid heat capacity C = 3 N k_B x^2 e^x / (e^x - 1)^2 [J/K] (default n = N_A, per mole). */
export function einsteinHeatCapacity(temperature: number, thetaE: number, n = N_A): number {
  if (!(temperature > 0) || !(thetaE > 0) || !(n > 0)) {
    throw new RangeError('temperature, thetaE, and n must be positive');
  }
  return 3 * n * harmonicHeatCapacity(K_B * thetaE, temperature);
}

/** Debye integrand x^4 e^x / (e^x - 1)^2 = x^4 / (4 sinh^2(x/2)); vanishes smoothly at 0 and infinity. */
export function debyeIntegrand(x: number): number {
  if (!(x > 0) || x > 1400) return 0;
  const s = Math.sinh(0.5 * x);
  return (x ** 4) / (4 * s * s);
}

/**
 * Debye solid heat capacity C = 9 N k_B (T/theta_D)^3 integral_0^(theta_D/T) x^4 e^x/(e^x - 1)^2 dx [J/K].
 * Uses nQuad-point Gauss-Legendre quadrature on [0, min(theta_D/T, 60)] (default n = N_A, nQuad = 64).
 */
export function debyeHeatCapacity(temperature: number, thetaD: number, n = N_A, nQuad = 64): number {
  if (!(temperature > 0) || !(thetaD > 0) || !(n > 0)) {
    throw new RangeError('temperature, thetaD, and n must be positive');
  }
  const xD = thetaD / temperature;
  const upper = Math.min(xD, DEBYE_X_MAX);
  const { nodes, weights } = gaussLegendre(nQuad);
  const half = 0.5 * upper;
  let sum = 0;
  for (let i = 0; i < nQuad; i++) {
    sum += weights[i] * debyeIntegrand(half * (nodes[i] + 1));
  }
  return (9 * n * K_B * (half * sum)) / xD ** 3;
}

/** Low-temperature Debye T^3 asymptote: C = (12 pi^4 / 5) N k_B (T / theta_D)^3 [J/K]. */
export function debyeLowT(temperature: number, thetaD: number, n = N_A): number {
  if (!(temperature > 0) || !(thetaD > 0) || !(n > 0)) {
    throw new RangeError('temperature, thetaD, and n must be positive');
  }
  return ((12 * Math.PI ** 4) / 5) * n * K_B * (temperature / thetaD) ** 3;
}

/** Debye cutoff angular frequency omega_D = (6 pi^2 N / V)^(1/3) c_s [rad/s]. */
export function debyeFrequencyCutoff(n: number, volume: number, soundSpeed: number): number {
  if (!(n > 0) || !(volume > 0) || !(soundSpeed > 0)) {
    throw new RangeError('n, volume, and soundSpeed must be positive');
  }
  return ((6 * Math.PI ** 2 * n) / volume) ** (1 / 3) * soundSpeed;
}

/** Debye temperature theta_D = hbar omega_D / k_B from atomic density and effective sound speed [K]. */
export function debyeTemperature(n: number, volume: number, soundSpeed: number): number {
  return (H_BAR * debyeFrequencyCutoff(n, volume, soundSpeed)) / K_B;
}

/** Synthetic Debye heat capacity with independent relative Gaussian noise (seeded via sfc32). */
export function syntheticHeatCapacity(
  temperatures: readonly number[],
  thetaD: number,
  n: number,
  seed: number,
  noise = 0.02,
): number[] {
  if (!(noise >= 0)) throw new RangeError('noise must be non-negative');
  const drawNormal = normal(uniform(seed));
  return temperatures.map((t) => debyeHeatCapacity(t, thetaD, n) * (1 + noise * drawNormal()));
}

/* ------------------------------------------------------------------ one-parameter least-squares fitting */

export interface OneParameterFit {
  readonly value: number;
  readonly sigma: number;
  readonly residuals: readonly number[];
  readonly chiSquared: number;
  readonly degreesOfFreedom: number;
  readonly rmsResidual: number;
}

function fitOneParameter(
  residualsOf: (p: number) => number[],
  low: number,
  high: number,
  scaleByScatter: boolean,
): OneParameterFit {
  if (!(low > 0) || !(high > low)) throw new RangeError('need 0 < low < high');
  const cost = (p: number): number => {
    const r = residualsOf(p);
    let s = 0;
    for (let i = 0; i < r.length; i++) s += r[i] * r[i];
    return s;
  };

  const nGrid = 241;
  const logLow = Math.log(low);
  const logHigh = Math.log(high);
  let bestIdx = 0;
  let bestCost = Infinity;
  const grid = new Float64Array(nGrid);
  for (let i = 0; i < nGrid; i++) {
    const p = Math.exp(logLow + ((logHigh - logLow) * i) / (nGrid - 1));
    grid[i] = p;
    const c = cost(p);
    if (c < bestCost) {
      bestCost = c;
      bestIdx = i;
    }
  }

  let a = grid[Math.max(bestIdx - 1, 0)];
  let b = grid[Math.min(bestIdx + 1, nGrid - 1)];
  const ratio = (Math.sqrt(5) - 1) / 2;
  let c = b - ratio * (b - a);
  let d = a + ratio * (b - a);
  let fc = cost(c);
  let fd = cost(d);

  for (let i = 0; i < 200; i++) {
    if (Math.abs(b - a) < 1e-12 * Math.abs(b)) break;
    if (fc < fd) {
      b = d;
      d = c;
      fd = fc;
      c = b - ratio * (b - a);
      fc = cost(c);
    } else {
      a = c;
      c = d;
      fc = fd;
      d = a + ratio * (b - a);
      fd = cost(d);
    }
  }

  const best = 0.5 * (a + b);
  const residuals = residualsOf(best);
  const step = 1e-6 * best;
  const rPlus = residualsOf(best + step);
  const rMinus = residualsOf(best - step);
  let j2 = 0;
  for (let i = 0; i < residuals.length; i++) {
    const j = (rPlus[i] - rMinus[i]) / (2 * step);
    j2 += j * j;
  }
  let chi2 = 0;
  for (let i = 0; i < residuals.length; i++) chi2 += residuals[i] * residuals[i];
  const dof = Math.max(residuals.length - 1, 1);
  let variance = 1 / j2;
  if (scaleByScatter) variance *= chi2 / dof;

  return {
    value: best,
    sigma: Math.sqrt(variance),
    residuals,
    chiSquared: chi2,
    degreesOfFreedom: residuals.length - 1,
    rmsResidual: Math.sqrt(chi2 / residuals.length),
  };
}

/** Fit Einstein temperature theta_E [K] to measured C(T) by minimizing squared fractional residuals. */
export function fitEinsteinTemperature(
  temperatures: readonly number[],
  heatCapacities: readonly number[],
  n = N_A,
  thetaRange: readonly [number, number] = [10, 10_000],
): OneParameterFit {
  if (temperatures.length !== heatCapacities.length || temperatures.length < 2) {
    throw new RangeError('need matching arrays of at least two temperatures and heat capacities');
  }
  if (!heatCapacities.every((c) => c > 0)) {
    throw new RangeError('heatCapacities must be positive');
  }
  return fitOneParameter(
    (theta) => temperatures.map((t, i) => einsteinHeatCapacity(t, theta, n) / heatCapacities[i] - 1),
    thetaRange[0],
    thetaRange[1],
    true,
  );
}

/** Fit Debye temperature theta_D [K] to measured C(T) by minimizing squared fractional residuals. */
export function fitDebyeTemperature(
  temperatures: readonly number[],
  heatCapacities: readonly number[],
  n = N_A,
  thetaRange: readonly [number, number] = [10, 10_000],
): OneParameterFit {
  if (temperatures.length !== heatCapacities.length || temperatures.length < 2) {
    throw new RangeError('need matching arrays of at least two temperatures and heat capacities');
  }
  if (!heatCapacities.every((c) => c > 0)) {
    throw new RangeError('heatCapacities must be positive');
  }
  return fitOneParameter(
    (theta) => temperatures.map((t, i) => debyeHeatCapacity(t, theta, n) / heatCapacities[i] - 1),
    thetaRange[0],
    thetaRange[1],
    true,
  );
}

/** Fit blackbody temperature T [K] to spectral radiance B_nu [W m^-2 Hz^-1 sr^-1] with 1-sigma errors. */
export function fitBlackbodyTemperature(
  nu: readonly number[],
  radiance: readonly number[],
  sigma: readonly number[],
  tRange: readonly [number, number] = [0.1, 1e5],
): OneParameterFit {
  if (nu.length !== radiance.length || nu.length !== sigma.length || nu.length < 2) {
    throw new RangeError('nu, radiance, and sigma must have matching lengths >= 2');
  }
  if (!sigma.every((s) => s > 0)) {
    throw new RangeError('sigma must be positive');
  }
  return fitOneParameter(
    (t) => nu.map((f, i) => (planckRadianceNu(f, t) - radiance[i]) / sigma[i]),
    tRange[0],
    tRange[1],
    false,
  );
}

/* ------------------------------------------------------------------ planetary greenhouse toy */

/** Surface temperature [K] under `nLayers` infrared-black, sunlight-transparent atmospheric layers. */
export function greenhouseSurfaceTemperature(nLayers = 0, solarConstant = 1361, albedo = 0.3): number {
  if (!Number.isInteger(nLayers) || nLayers < 0) {
    throw new RangeError('nLayers must be a non-negative integer');
  }
  if (!(solarConstant > 0) || !(albedo >= 0 && albedo < 1)) {
    throw new RangeError('solarConstant must be positive and albedo in [0, 1)');
  }
  const tEff = (((1 - albedo) * solarConstant) / (4 * STEFAN_BOLTZMANN)) ** 0.25;
  return tEff * (nLayers + 1) ** 0.25;
}

/* ------------------------------------------------------------------ published datasets */

export interface CmbFirasPoint {
  /** Wavenumber in cm^-1 (nu = 100 * c * wavenumberCm [Hz]). */
  readonly wavenumberCm: number;
  /** Monopole spectral radiance B_nu in MJy/sr (1 MJy/sr = 1e-20 W m^-2 Hz^-1 sr^-1). */
  readonly intensityMJySr: number;
  /** Measured residual from 2.725 K Planck curve, in kJy/sr. */
  readonly residualKJySr: number;
  /** 1-sigma uncertainty in kJy/sr. */
  readonly sigmaKJySr: number;
  /** Subtracted polar galaxy model in kJy/sr. */
  readonly galaxyKJySr: number;
}

/** Convert wavenumber [cm^-1] to frequency [Hz]. */
export function wavenumberCmToHz(wavenumberCm: number): number {
  return 100 * C_LIGHT * wavenumberCm;
}

/**
 * COBE/FIRAS cosmic microwave background monopole spectrum (43 frequencies).
 * Source: NASA LAMBDA archive `firas_monopole_spec_v1.txt`, reproducing Table 4 of
 * D. J. Fixsen et al., Astrophys. J. 473, 576 (1996).
 */
export const CMB_FIRAS_DATA: readonly CmbFirasPoint[] = [
  { wavenumberCm: 2.27, intensityMJySr: 200.723, residualKJySr: 5, sigmaKJySr: 14, galaxyKJySr: 4 },
  { wavenumberCm: 2.72, intensityMJySr: 249.508, residualKJySr: 9, sigmaKJySr: 19, galaxyKJySr: 3 },
  { wavenumberCm: 3.18, intensityMJySr: 293.024, residualKJySr: 15, sigmaKJySr: 25, galaxyKJySr: -1 },
  { wavenumberCm: 3.63, intensityMJySr: 327.770, residualKJySr: 4, sigmaKJySr: 23, galaxyKJySr: -1 },
  { wavenumberCm: 4.08, intensityMJySr: 354.081, residualKJySr: 19, sigmaKJySr: 22, galaxyKJySr: 3 },
  { wavenumberCm: 4.54, intensityMJySr: 372.079, residualKJySr: -30, sigmaKJySr: 21, galaxyKJySr: 6 },
  { wavenumberCm: 4.99, intensityMJySr: 381.493, residualKJySr: -30, sigmaKJySr: 18, galaxyKJySr: 8 },
  { wavenumberCm: 5.45, intensityMJySr: 383.478, residualKJySr: -10, sigmaKJySr: 18, galaxyKJySr: 8 },
  { wavenumberCm: 5.90, intensityMJySr: 378.901, residualKJySr: 32, sigmaKJySr: 16, galaxyKJySr: 10 },
  { wavenumberCm: 6.35, intensityMJySr: 368.833, residualKJySr: 4, sigmaKJySr: 14, galaxyKJySr: 10 },
  { wavenumberCm: 6.81, intensityMJySr: 354.063, residualKJySr: -2, sigmaKJySr: 13, galaxyKJySr: 12 },
  { wavenumberCm: 7.26, intensityMJySr: 336.278, residualKJySr: 13, sigmaKJySr: 12, galaxyKJySr: 20 },
  { wavenumberCm: 7.71, intensityMJySr: 316.076, residualKJySr: -22, sigmaKJySr: 11, galaxyKJySr: 25 },
  { wavenumberCm: 8.17, intensityMJySr: 293.924, residualKJySr: 8, sigmaKJySr: 10, galaxyKJySr: 30 },
  { wavenumberCm: 8.62, intensityMJySr: 271.432, residualKJySr: 8, sigmaKJySr: 11, galaxyKJySr: 36 },
  { wavenumberCm: 9.08, intensityMJySr: 248.239, residualKJySr: -21, sigmaKJySr: 12, galaxyKJySr: 41 },
  { wavenumberCm: 9.53, intensityMJySr: 225.940, residualKJySr: 9, sigmaKJySr: 14, galaxyKJySr: 46 },
  { wavenumberCm: 9.98, intensityMJySr: 204.327, residualKJySr: 12, sigmaKJySr: 16, galaxyKJySr: 57 },
  { wavenumberCm: 10.44, intensityMJySr: 183.262, residualKJySr: 11, sigmaKJySr: 18, galaxyKJySr: 65 },
  { wavenumberCm: 10.89, intensityMJySr: 163.830, residualKJySr: -29, sigmaKJySr: 22, galaxyKJySr: 73 },
  { wavenumberCm: 11.34, intensityMJySr: 145.750, residualKJySr: -46, sigmaKJySr: 22, galaxyKJySr: 93 },
  { wavenumberCm: 11.80, intensityMJySr: 128.835, residualKJySr: 58, sigmaKJySr: 23, galaxyKJySr: 98 },
  { wavenumberCm: 12.25, intensityMJySr: 113.568, residualKJySr: 6, sigmaKJySr: 23, galaxyKJySr: 105 },
  { wavenumberCm: 12.71, intensityMJySr: 99.451, residualKJySr: -6, sigmaKJySr: 23, galaxyKJySr: 121 },
  { wavenumberCm: 13.16, intensityMJySr: 87.036, residualKJySr: 6, sigmaKJySr: 22, galaxyKJySr: 135 },
  { wavenumberCm: 13.61, intensityMJySr: 75.876, residualKJySr: -17, sigmaKJySr: 21, galaxyKJySr: 147 },
  { wavenumberCm: 14.07, intensityMJySr: 65.766, residualKJySr: 6, sigmaKJySr: 20, galaxyKJySr: 160 },
  { wavenumberCm: 14.52, intensityMJySr: 57.008, residualKJySr: 26, sigmaKJySr: 19, galaxyKJySr: 178 },
  { wavenumberCm: 14.97, intensityMJySr: 49.223, residualKJySr: -12, sigmaKJySr: 19, galaxyKJySr: 199 },
  { wavenumberCm: 15.43, intensityMJySr: 42.267, residualKJySr: -19, sigmaKJySr: 19, galaxyKJySr: 221 },
  { wavenumberCm: 15.88, intensityMJySr: 36.352, residualKJySr: 8, sigmaKJySr: 21, galaxyKJySr: 227 },
  { wavenumberCm: 16.34, intensityMJySr: 31.062, residualKJySr: 7, sigmaKJySr: 23, galaxyKJySr: 250 },
  { wavenumberCm: 16.79, intensityMJySr: 26.580, residualKJySr: 14, sigmaKJySr: 26, galaxyKJySr: 275 },
  { wavenumberCm: 17.24, intensityMJySr: 22.644, residualKJySr: -33, sigmaKJySr: 28, galaxyKJySr: 295 },
  { wavenumberCm: 17.70, intensityMJySr: 19.255, residualKJySr: 6, sigmaKJySr: 30, galaxyKJySr: 312 },
  { wavenumberCm: 18.15, intensityMJySr: 16.391, residualKJySr: 26, sigmaKJySr: 32, galaxyKJySr: 336 },
  { wavenumberCm: 18.61, intensityMJySr: 13.811, residualKJySr: -26, sigmaKJySr: 33, galaxyKJySr: 363 },
  { wavenumberCm: 19.06, intensityMJySr: 11.716, residualKJySr: -6, sigmaKJySr: 35, galaxyKJySr: 405 },
  { wavenumberCm: 19.51, intensityMJySr: 9.921, residualKJySr: 8, sigmaKJySr: 41, galaxyKJySr: 421 },
  { wavenumberCm: 19.97, intensityMJySr: 8.364, residualKJySr: 26, sigmaKJySr: 55, galaxyKJySr: 435 },
  { wavenumberCm: 20.42, intensityMJySr: 7.087, residualKJySr: 57, sigmaKJySr: 88, galaxyKJySr: 477 },
  { wavenumberCm: 20.87, intensityMJySr: 5.801, residualKJySr: -116, sigmaKJySr: 155, galaxyKJySr: 519 },
  { wavenumberCm: 21.33, intensityMJySr: 4.523, residualKJySr: -432, sigmaKJySr: 282, galaxyKJySr: 573 },
];

export interface SilverCpPoint {
  /** Temperature [K]. */
  readonly t: number;
  /** Specific heat at constant pressure c_p [J kg^-1 K^-1]. */
  readonly cpJKgK: number;
}

/** Convert silver specific heat [J kg^-1 K^-1] to molar heat capacity [J mol^-1 K^-1]. */
export function silverMolarCp(cpJKgK: number): number {
  return cpJKgK * SILVER_MOLAR_MASS;
}

/** Lattice molar heat capacity of silver after subtracting conduction electrons gamma * T [J mol^-1 K^-1]. */
export function silverLatticeCp(t: number, cpJKgK: number): number {
  return silverMolarCp(cpJKgK) - SILVER_GAMMA * t;
}

/**
 * Specific heat at constant pressure of pure silver from 1 K to 300 K (78 temperatures).
 * Source: Table 8 of D. R. Smith and F. R. Fickett, "Low-Temperature Properties of Silver",
 * J. Res. Natl. Inst. Stand. Technol. 100, 119-171 (1995).
 */
export const SILVER_CP_DATA: readonly SilverCpPoint[] = [
  { t: 1.0, cpJKgK: 0.00758 },
  { t: 2.0, cpJKgK: 0.02457 },
  { t: 3.0, cpJKgK: 0.06026 },
  { t: 4.0, cpJKgK: 0.1242 },
  { t: 5.0, cpJKgK: 0.2253 },
  { t: 6.0, cpJKgK: 0.3736 },
  { t: 7.0, cpJKgK: 0.5803 },
  { t: 8.0, cpJKgK: 0.8594 },
  { t: 9.0, cpJKgK: 1.224 },
  { t: 10.0, cpJKgK: 1.696 },
  { t: 11.0, cpJKgK: 2.290 },
  { t: 12.0, cpJKgK: 3.013 },
  { t: 13.0, cpJKgK: 3.903 },
  { t: 14.0, cpJKgK: 4.960 },
  { t: 15.0, cpJKgK: 6.211 },
  { t: 16.0, cpJKgK: 7.657 },
  { t: 17.0, cpJKgK: 9.289 },
  { t: 18.0, cpJKgK: 11.115 },
  { t: 19.0, cpJKgK: 13.108 },
  { t: 20.0, cpJKgK: 15.268 },
  { t: 25.0, cpJKgK: 28.423 },
  { t: 30.0, cpJKgK: 44.257 },
  { t: 35.0, cpJKgK: 61.296 },
  { t: 40.0, cpJKgK: 78.048 },
  { t: 45.0, cpJKgK: 93.724 },
  { t: 50.0, cpJKgK: 108.09 },
  { t: 55.0, cpJKgK: 120.89 },
  { t: 60.0, cpJKgK: 132.29 },
  { t: 65.0, cpJKgK: 142.30 },
  { t: 70.0, cpJKgK: 151.11 },
  { t: 75.0, cpJKgK: 158.89 },
  { t: 80.0, cpJKgK: 165.66 },
  { t: 85.0, cpJKgK: 171.78 },
  { t: 90.0, cpJKgK: 177.16 },
  { t: 95.0, cpJKgK: 181.98 },
  { t: 100.0, cpJKgK: 186.34 },
  { t: 105.0, cpJKgK: 190.23 },
  { t: 110.0, cpJKgK: 193.66 },
  { t: 115.0, cpJKgK: 196.81 },
  { t: 120.0, cpJKgK: 199.68 },
  { t: 125.0, cpJKgK: 202.28 },
  { t: 130.0, cpJKgK: 204.60 },
  { t: 135.0, cpJKgK: 206.82 },
  { t: 140.0, cpJKgK: 208.77 },
  { t: 145.0, cpJKgK: 210.62 },
  { t: 150.0, cpJKgK: 212.29 },
  { t: 155.0, cpJKgK: 213.87 },
  { t: 160.0, cpJKgK: 215.26 },
  { t: 165.0, cpJKgK: 216.65 },
  { t: 170.0, cpJKgK: 217.85 },
  { t: 175.0, cpJKgK: 219.06 },
  { t: 180.0, cpJKgK: 220.17 },
  { t: 185.0, cpJKgK: 221.19 },
  { t: 190.0, cpJKgK: 222.12 },
  { t: 195.0, cpJKgK: 223.05 },
  { t: 200.0, cpJKgK: 223.97 },
  { t: 205.0, cpJKgK: 224.71 },
  { t: 210.0, cpJKgK: 225.55 },
  { t: 215.0, cpJKgK: 226.29 },
  { t: 220.0, cpJKgK: 227.03 },
  { t: 225.0, cpJKgK: 227.68 },
  { t: 230.0, cpJKgK: 228.33 },
  { t: 235.0, cpJKgK: 228.89 },
  { t: 240.0, cpJKgK: 229.54 },
  { t: 245.0, cpJKgK: 230.09 },
  { t: 250.0, cpJKgK: 230.65 },
  { t: 255.0, cpJKgK: 231.11 },
  { t: 260.0, cpJKgK: 231.67 },
  { t: 265.0, cpJKgK: 232.13 },
  { t: 270.0, cpJKgK: 232.59 },
  { t: 273.2, cpJKgK: 232.87 },
  { t: 275.0, cpJKgK: 233.06 },
  { t: 280.0, cpJKgK: 233.52 },
  { t: 285.0, cpJKgK: 233.99 },
  { t: 290.0, cpJKgK: 234.36 },
  { t: 295.0, cpJKgK: 234.73 },
  { t: 298.2, cpJKgK: 235.01 },
  { t: 300.0, cpJKgK: 235.19 },
];
