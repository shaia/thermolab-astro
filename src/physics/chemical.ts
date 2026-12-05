/**
 * Chemical potential: what particles flow down, and where they stop.
 * A TypeScript port of `thermolab.chemical` (the Python library behind the original course),
 * standalone on top of `master`, so the live figures run the same model the derivation describes.
 * Tests: tests/physics/chemical.test.ts.
 *
 * MODEL SPECIFICATION
 *   System:        N identical, non-interacting particles distributed over lattice-gas boxes;
 *                  box k has M_k sites, each holding at most one particle, all at site energy u_k
 *                  (two boxes for the centrepiece, a stack of layers for the barometric column,
 *                  a small box of binding sites beside a large one for adsorption)
 *   Dynamics:      one particle, chosen uniformly, proposes a hop to a site chosen uniformly
 *                  among *all* sites; a proposal into an occupied site or into the particle's
 *                  own box changes nothing, and a hop into another box is accepted with the
 *                  Metropolis probability min(1, exp(-(u_new - u_old) / (k_B T)))
 *   Boundary:      closed to particles as a whole (sum_k N_k is conserved exactly at every
 *                  step); an implicit bath at temperature T supplies or absorbs each hop's
 *                  energy difference
 *   Ensemble:      canonical for the whole set at fixed T and N; each box separately is
 *                  approximately grand canonical, with the other boxes as its particle
 *                  reservoir
 *   Ignored:       interactions between particles beyond single occupancy of a site, hop
 *                  *rates* (time is counted in proposals, not seconds), and any spatial
 *                  structure inside a box
 *   Valid when:    boxes are large enough for Stirling's approximation (M_k and N_k >> 1);
 *                  the dilute closed forms additionally need N_k << M_k, and the ideal-gas
 *                  forms need n << n_Q, the classical regime
 *   Failure modes: nearly full boxes (the dilute split fails; the exclusion form in
 *                  `occupationEquilibrium` still holds), interacting particles (module 15),
 *                  and the degenerate regime n >~ n_Q, where quantum statistics take over
 *                  (module 17)
 */

import { AMU, ARGON_MASS, K_B, normal } from './kinetics';

export { AMU, ARGON_MASS, K_B };

/** Planck constant [J·s], exact (SI 2019). */
export const PLANCK_H = 6.62607015e-34;

/** Avogadro constant [mol^-1], exact (SI 2019). */
export const N_A = 6.02214076e23;

/** Molar gas constant R = N_A k_B [J/(mol·K)]. */
export const GAS_R = N_A * K_B;

/** Standard gravitational acceleration [m/s^2], for the barometric column. */
export const STANDARD_GRAVITY = 9.80665;

/** Mass of one nitrogen molecule (N2, 28 u) [kg]. */
export const NITROGEN_MASS = 28 * AMU;

/** Volume of one water molecule in the liquid [m^3]: 18.015 g/mol at 997 kg/m^3. */
export const WATER_MOLECULAR_VOLUME = 18.015e-3 / 997.0 / N_A;

/** Default relative step for central differences on S(U, V, N) and G(T, P, N). */
export const DEFAULT_REL_STEP = 1e-4;

const BISECT_MAX_ITER = 200;

/* ------------------------------------------------------------------ math helpers */

const LANCZOS_G = 7;
const LANCZOS_C = [
  0.99999999999980993,
  676.5203681218851,
  -1259.1392167224028,
  771.32342877765313,
  -176.61502916214059,
  12.507343278686905,
  -0.13857109526572012,
  9.9843695780195716e-6,
  1.5056327351493116e-7,
];

/** Natural logarithm of the Gamma function, ln Gamma(z), for z > 0 (Lanczos approximation). */
export function logGamma(z: number): number {
  if (!(z > 0) || !Number.isFinite(z)) {
    throw new RangeError('logGamma requires a positive finite argument');
  }
  if (z < 0.5) {
    return Math.log(Math.PI / Math.sin(Math.PI * z)) - logGamma(1 - z);
  }
  const zm = z - 1;
  let x = LANCZOS_C[0];
  for (let i = 1; i < LANCZOS_C.length; i++) {
    x += LANCZOS_C[i] / (zm + i);
  }
  const t = zm + LANCZOS_G + 0.5;
  return 0.5 * Math.log(2 * Math.PI) + (zm + 0.5) * Math.log(t) - t + Math.log(x);
}

/** Natural logarithm of the binomial coefficient, ln C(m, n), for 0 <= n <= m. */
export function logBinomial(m: number, n: number): number {
  if (!(m >= 0) || !Number.isFinite(m) || n < 0 || n > m || !Number.isFinite(n)) {
    throw new RangeError('logBinomial requires 0 <= n <= m');
  }
  if (n === 0 || n === m) return 0;
  return logGamma(m + 1) - logGamma(n + 1) - logGamma(m - n + 1);
}

/** Overflow-safe ln(exp(a) + exp(b)). */
export function logAddExp(a: number, b: number): number {
  if (a === -Infinity) return b;
  if (b === -Infinity) return a;
  const hi = Math.max(a, b);
  const lo = Math.min(a, b);
  return hi + Math.log1p(Math.exp(lo - hi));
}

function betaOf(temperature: number): number {
  if (!(temperature > 0) || !Number.isFinite(temperature)) {
    throw new RangeError('temperature must be positive');
  }
  return 1 / (K_B * temperature);
}

function assertPositive(value: number, name: string): void {
  if (!(value > 0) || !Number.isFinite(value)) {
    throw new RangeError(`${name} must be positive`);
  }
}

/* ------------------------------------------------------------------ fundamental relations & ideal gas */

export type EntropyRelation = (energy: number, volume: number, nParticles: number) => number;
export type GibbsRelation = (temperature: number, pressure: number, nParticles: number) => number;

/** Thermal de Broglie wavelength lambda = h / sqrt(2 pi m k_B T) [m]. */
export function thermalWavelength(temperature: number, mass: number): number {
  assertPositive(temperature, 'temperature');
  assertPositive(mass, 'mass');
  return PLANCK_H / Math.sqrt(2 * Math.PI * mass * K_B * temperature);
}

/**
 * Quantum concentration n_Q = 1 / lambda^3 = (2 pi m k_B T / h^2)^(3/2) [1/m^3].
 * Nitrogen at 300 K has n_Q ~ 1.45e32 m^-3, about six million times the density of air.
 */
export function quantumConcentration(temperature: number, mass: number): number {
  const lam = thermalWavelength(temperature, mass);
  return 1 / (lam * lam * lam);
}

/**
 * Sackur-Tetrode entropy S(U, V, N) [J/K] for a classical monatomic ideal gas of mass `mass`.
 * S = N k_B [ ln( (V/N) * (4 pi m U / (3 N h^2))^(3/2) ) + 5/2 ].
 */
export function sackurTetrodeEntropy(
  energy: number,
  volume: number,
  nParticles: number,
  mass: number = ARGON_MASS,
): number {
  assertPositive(energy, 'energy');
  assertPositive(volume, 'volume');
  assertPositive(nParticles, 'nParticles');
  assertPositive(mass, 'mass');
  const term = (volume / nParticles) * Math.pow((4 * Math.PI * mass * energy) / (3 * nParticles * PLANCK_H * PLANCK_H), 1.5);
  return nParticles * K_B * (Math.log(term) + 2.5);
}

/**
 * Closed-form Gibbs free energy G(T, P, N) [J] of a monatomic ideal gas:
 * G = N k_B T ln( P / (n_Q(T) k_B T) ) = mu(T, P) * N.
 */
export function idealGasGibbs(
  temperature: number,
  pressure: number,
  nParticles: number,
  mass: number = ARGON_MASS,
): number {
  assertPositive(temperature, 'temperature');
  assertPositive(pressure, 'pressure');
  assertPositive(nParticles, 'nParticles');
  assertPositive(mass, 'mass');
  const nq = quantumConcentration(temperature, mass);
  return nParticles * K_B * temperature * Math.log(pressure / (nq * K_B * temperature));
}

/** Temperature T = 1 / (dS/dU)_{V,N} [K] by central difference on S(U, V, N). */
export function temperatureOf(
  relation: EntropyRelation,
  energy: number,
  volume: number,
  nParticles: number,
  du?: number,
): number {
  assertPositive(energy, 'energy');
  const step = du ?? DEFAULT_REL_STEP * energy;
  if (!(step > 0) || step >= energy) {
    throw new RangeError('du must be positive and smaller than energy');
  }
  const dsDu = (relation(energy + step, volume, nParticles) - relation(energy - step, volume, nParticles)) / (2 * step);
  return 1 / dsDu;
}

/**
 * mu = -T (dS/dN)_{U,V} [J], by a central difference in N on any fundamental relation S(U, V, N).
 * T itself is read off the same relation as 1 / (dS/dU)_{V,N}.
 */
export function muFromEntropy(
  relation: EntropyRelation,
  energy: number,
  volume: number,
  nParticles: number,
  dn?: number,
): number {
  assertPositive(nParticles, 'nParticles');
  const step = dn ?? DEFAULT_REL_STEP * nParticles;
  if (!(step > 0) || step >= nParticles) {
    throw new RangeError('dn must be positive and smaller than nParticles');
  }
  const dsDn = (relation(energy, volume, nParticles + step) - relation(energy, volume, nParticles - step)) / (2 * step);
  const t = temperatureOf(relation, energy, volume, nParticles);
  return -t * dsDn;
}

/** mu = (dG/dN)_{T,P} [J], by a central difference of G(T, P, N) in N. */
export function muFromGibbs(
  gibbsFn: GibbsRelation,
  temperature: number,
  pressure: number,
  nParticles: number,
  dn?: number,
): number {
  assertPositive(nParticles, 'nParticles');
  const step = dn ?? DEFAULT_REL_STEP * nParticles;
  if (!(step > 0) || step >= nParticles) {
    throw new RangeError('dn must be positive and smaller than nParticles');
  }
  const up = gibbsFn(temperature, pressure, nParticles + step);
  const down = gibbsFn(temperature, pressure, nParticles - step);
  return (up - down) / (2 * step);
}

/**
 * mu = k_B T ln(n / n_Q) + u_ext [J] for a classical monatomic ideal gas.
 * Negative whenever the gas is classical (n < n_Q) and u_ext = 0.
 */
export function idealGasMu(
  numberDensity: number,
  temperature: number,
  mass: number,
  uExt = 0,
): number {
  assertPositive(numberDensity, 'numberDensity');
  const nq = quantumConcentration(temperature, mass);
  return K_B * temperature * Math.log(numberDensity / nq) + uExt;
}

/** n = n_Q exp((mu - u_ext) / (k_B T)) [1/m^3]: `idealGasMu` inverted. */
export function densityAtMu(
  mu: number,
  temperature: number,
  mass: number,
  uExt = 0,
): number {
  const nq = quantumConcentration(temperature, mass);
  return nq * Math.exp((mu - uExt) * betaOf(temperature));
}

/**
 * n(z) from a constant chemical potential in an isothermal column [1/m^3].
 * Fixes mu at z = 0 where u_ext = 0 and n = densityAtZero, then solves for n(z) at u_ext = m g z.
 */
export function barometricProfile(
  heights: readonly number[],
  temperature: number,
  mass: number,
  densityAtZero: number,
  gravity = STANDARD_GRAVITY,
): number[] {
  const mu = idealGasMu(densityAtZero, temperature, mass);
  return heights.map((z) => densityAtMu(mu, temperature, mass, mass * gravity * z));
}

/* ------------------------------------------------------------------ lattice gas */

/** S = k_B ln C(M, N) [J/K], exactly, for N particles on M single-occupancy sites. */
export function latticeGasEntropy(count: number, sites: number): number {
  if (!(sites >= 1) || count < 0 || count > sites) {
    throw new RangeError('count must lie between 0 and the number of sites');
  }
  return K_B * logBinomial(sites, count);
}

/**
 * mu = u + k_B T ln((N + 1/2) / (M - N + 1/2)) [J].
 * Stirling's slope u + k_B T ln(N / (M - N)) with half-particle offsets that keep it finite
 * for an empty or full box, shifting mu by ~ k_B T / (2N).
 */
export function latticeGasMu(
  count: number,
  sites: number,
  siteEnergy: number,
  temperature: number,
): number {
  assertPositive(temperature, 'temperature');
  if (!(sites >= 1) || count < 0 || count > sites) {
    throw new RangeError('count must lie between 0 and the number of sites');
  }
  return siteEnergy + K_B * temperature * Math.log((count + 0.5) / (sites - count + 0.5));
}

export interface Boxes {
  readonly sites: readonly number[];
  readonly energies: readonly number[];
  readonly totalSites: number;
}

/** Validate and build a set of lattice-gas boxes. */
export function makeBoxes(sites: readonly number[], energies: readonly number[]): Boxes {
  if (sites.length !== energies.length || sites.length < 2) {
    throw new RangeError('particles need at least two boxes with matching sites and energies');
  }
  let totalSites = 0;
  for (let i = 0; i < sites.length; i++) {
    if (!Number.isInteger(sites[i]) || sites[i] < 1) {
      throw new RangeError('every box needs at least one integer site');
    }
    if (!Number.isFinite(energies[i])) {
      throw new RangeError('site energies must be finite');
    }
    totalSites += sites[i];
  }
  return { sites: [...sites], energies: [...energies], totalSites };
}

/** Box A and box B, the centrepiece. Raising `energyB` raises B's floor. */
export function twoBoxes(sitesA: number, sitesB: number, energyA = 0, energyB = 0): Boxes {
  return makeBoxes([sitesA, sitesB], [energyA, energyB]);
}

/** An isothermal column: layer k sits at energy k * layerEnergy (m g times its height). */
export function column(nLayers: number, sitesPerLayer: number, layerEnergy: number): Boxes {
  if (!Number.isInteger(nLayers) || nLayers < 2) {
    throw new RangeError('a column needs at least two layers');
  }
  const sites = Array.from({ length: nLayers }, () => sitesPerLayer);
  const energies = Array.from({ length: nLayers }, (_, k) => k * layerEnergy);
  return makeBoxes(sites, energies);
}

export interface ExchangeTrace {
  readonly steps: number[];
  readonly counts: number[][];
  readonly boxes: Boxes;
  readonly temperature: number;
  readonly nTotal: number;
  densities(): number[][];
  chemicalPotentials(): number[][];
  tail(fraction?: number): number[][];
}

/**
 * Metropolis particle hops between lattice-gas boxes.
 * Tracks only integer counts per box so each proposal is O(nBoxes).
 */
export function particleExchangeSim(
  boxes: Boxes,
  initialCounts: readonly number[],
  temperature: number,
  nSteps: number,
  rand: () => number,
  recordEvery = 1,
): ExchangeTrace {
  if (initialCounts.length !== boxes.sites.length) {
    throw new RangeError('initialCounts needs one entry per box');
  }
  const current = initialCounts.map((c, i) => {
    if (!Number.isInteger(c) || c < 0 || c > boxes.sites[i]) {
      throw new RangeError('each initial count must be an integer between 0 and the box sites');
    }
    return c;
  });
  const nTotal = current.reduce((a, b) => a + b, 0);
  if (nTotal < 1) throw new RangeError('there must be at least one particle');
  if (!Number.isInteger(nSteps) || nSteps < 1 || !Number.isInteger(recordEvery) || recordEvery < 1) {
    throw new RangeError('nSteps and recordEvery must be positive integers');
  }
  const beta = betaOf(temperature);
  const nBoxes = boxes.sites.length;

  // Cumulative site edges for uniform site selection over all boxes.
  const siteEdges = new Array<number>(nBoxes);
  let acc = 0;
  for (let i = 0; i < nBoxes; i++) {
    acc += boxes.sites[i];
    siteEdges[i] = acc;
  }

  const nRecords = Math.floor(nSteps / recordEvery);
  const steps = new Array<number>(nRecords);
  const counts = new Array<number[]>(nRecords);
  let recIdx = 0;

  for (let step = 0; step < nSteps; step++) {
    // Pick one particle uniformly among all nTotal particles.
    let pick = Math.floor(rand() * nTotal);
    let source = 0;
    while (pick >= current[source]) {
      pick -= current[source];
      source++;
    }
    // Pick one target site uniformly among all totalSites sites.
    const targetSite = Math.floor(rand() * boxes.totalSites);
    let dest = 0;
    while (targetSite >= siteEdges[dest]) dest++;

    // Check if destination site is empty (single occupancy) and in another box.
    if (dest !== source && rand() * boxes.sites[dest] >= current[dest]) {
      const delta = boxes.energies[dest] - boxes.energies[source];
      if (delta <= 0 || rand() < Math.exp(-beta * delta)) {
        current[source] -= 1;
        current[dest] += 1;
      }
    }

    if ((step + 1) % recordEvery === 0) {
      steps[recIdx] = step + 1;
      counts[recIdx] = [...current];
      recIdx++;
    }
  }

  return {
    steps,
    counts,
    boxes,
    temperature,
    nTotal,
    densities() {
      return counts.map((row) => row.map((c, k) => c / boxes.sites[k]));
    },
    chemicalPotentials() {
      return counts.map((row) =>
        row.map((c, k) => latticeGasMu(c, boxes.sites[k], boxes.energies[k], temperature)),
      );
    },
    tail(fraction = 0.5) {
      const start = Math.floor(counts.length * (1 - fraction));
      return counts.slice(start);
    },
  };
}

export interface CountDistribution {
  readonly nA: number[];
  readonly probability: number[];
  readonly boxes: Boxes;
  readonly nTotal: number;
  readonly temperature: number;
  readonly mean: number;
  readonly std: number;
  readonly mostProbable: number;
  muDifferenceStd(): number;
}

/**
 * Exact stationary distribution P(N_a) ~ C(M_a, N_a) C(M_b, N - N_a) exp(-beta (N_a u_a + N_b u_b))
 * for a two-box lattice-gas system.
 */
export function exactCountDistribution(
  boxes: Boxes,
  nTotal: number,
  temperature: number,
): CountDistribution {
  if (boxes.sites.length !== 2) {
    throw new RangeError('exactCountDistribution is defined for two boxes');
  }
  const [mA, mB] = boxes.sites;
  const [uA, uB] = boxes.energies;
  if (!Number.isInteger(nTotal) || nTotal <= 0 || nTotal > mA + mB) {
    throw new RangeError('nTotal must be a positive integer that fits in the sites');
  }
  const beta = betaOf(temperature);
  const lo = Math.max(0, nTotal - mB);
  const hi = Math.min(nTotal, mA);
  const len = hi - lo + 1;
  const nA = new Array<number>(len);
  const logW = new Array<number>(len);
  let maxLogW = -Infinity;

  for (let i = 0; i < len; i++) {
    const na = lo + i;
    const nb = nTotal - na;
    nA[i] = na;
    const lw = logBinomial(mA, na) + logBinomial(mB, nb) - beta * (na * uA + nb * uB);
    logW[i] = lw;
    if (lw > maxLogW) maxLogW = lw;
  }

  const probability = new Array<number>(len);
  let sumW = 0;
  for (let i = 0; i < len; i++) {
    const w = Math.exp(logW[i] - maxLogW);
    probability[i] = w;
    sumW += w;
  }

  let mean = 0;
  let bestIdx = 0;
  let bestP = -1;
  for (let i = 0; i < len; i++) {
    probability[i] /= sumW;
    mean += nA[i] * probability[i];
    if (probability[i] > bestP) {
      bestP = probability[i];
      bestIdx = i;
    }
  }

  let variance = 0;
  for (let i = 0; i < len; i++) {
    const d = nA[i] - mean;
    variance += d * d * probability[i];
  }
  const std = Math.sqrt(variance);
  const mostProbable = nA[bestIdx];

  return {
    nA,
    probability,
    boxes,
    nTotal,
    temperature,
    mean,
    std,
    mostProbable,
    muDifferenceStd() {
      const diffs = new Array<number>(len);
      let muMean = 0;
      for (let i = 0; i < len; i++) {
        const d =
          latticeGasMu(nA[i], mA, uA, temperature) -
          latticeGasMu(nTotal - nA[i], mB, uB, temperature);
        diffs[i] = d;
        muMean += d * probability[i];
      }
      let muVar = 0;
      for (let i = 0; i < len; i++) {
        const e = diffs[i] - muMean;
        muVar += e * e * probability[i];
      }
      return Math.sqrt(muVar);
    },
  };
}

/** Dilute closed form: N_k ~ M_k exp(-u_k / (k_B T)), normalized to nTotal. */
export function equilibriumSplit(boxes: Boxes, nTotal: number, temperature: number): number[] {
  assertPositive(nTotal, 'nTotal');
  const beta = betaOf(temperature);
  const logW = boxes.sites.map((m, k) => Math.log(m) - beta * boxes.energies[k]);
  const maxLogW = Math.max(...logW);
  const w = logW.map((lw) => Math.exp(lw - maxLogW));
  const sumW = w.reduce((a, b) => a + b, 0);
  return w.map((wk) => (nTotal * wk) / sumW);
}

/**
 * Relaxation time tau [proposals] for a dilute two-box exchange:
 * tau = N M / (M_a a_ba + M_b a_ab), where a_xy = min(1, exp(-beta (u_y - u_x))).
 */
export function relaxationSteps(boxes: Boxes, nTotal: number, temperature: number): number {
  if (boxes.sites.length !== 2) {
    throw new RangeError('relaxationSteps is defined for two boxes');
  }
  assertPositive(nTotal, 'nTotal');
  const beta = betaOf(temperature);
  const [mA, mB] = boxes.sites;
  const [uA, uB] = boxes.energies;
  const aAB = Math.min(1, Math.exp(-beta * (uB - uA)));
  const aBA = Math.min(1, Math.exp(-beta * (uA - uB)));
  return (nTotal * (mA + mB)) / (mA * aBA + mB * aAB);
}

/**
 * Mean occupation <n> = 1 / (exp((epsilon - mu) / (k_B T)) + 1) of a single-occupancy site
 * in contact with a particle reservoir at (T, mu).
 */
export function siteOccupation(mu: number, temperature: number, siteEnergy: number): number {
  const x = (siteEnergy - mu) * betaOf(temperature);
  return Math.exp(-logAddExp(0, x));
}

/** Langmuir reference pressure P_0 = n_Q(T) k_B T exp(epsilon / (k_B T)) [Pa]. */
export function langmuirP0(temperature: number, mass: number, bindingEnergy: number): number {
  const nq = quantumConcentration(temperature, mass);
  return nq * K_B * temperature * Math.exp(bindingEnergy * betaOf(temperature));
}

/** Langmuir isotherm surface coverage theta = P / (P + P_0). */
export function langmuirCoverage(pressure: number, p0: number): number {
  if (!(pressure >= 0) || !Number.isFinite(pressure)) {
    throw new RangeError('pressure must be non-negative');
  }
  assertPositive(p0, 'p0');
  return pressure / (pressure + p0);
}

/**
 * Common mu and equilibrium counts solving sum_k M_k <n>(mu, u_k) = nTotal,
 * keeping exact single occupancy across arbitrary box fillings.
 */
export function occupationEquilibrium(
  boxes: Boxes,
  nTotal: number,
  temperature: number,
): { mu: number; counts: number[] } {
  assertPositive(temperature, 'temperature');
  if (!(nTotal > 0) || !(nTotal < boxes.totalSites)) {
    throw new RangeError('nTotal must lie strictly between zero and totalSites');
  }
  const kt = K_B * temperature;
  const filled = (mu: number): number => {
    let s = 0;
    for (let k = 0; k < boxes.sites.length; k++) {
      s += boxes.sites[k] * siteOccupation(mu, temperature, boxes.energies[k]);
    }
    return s;
  };
  let lo = Math.min(...boxes.energies) - kt * (Math.log(boxes.totalSites) + 50);
  let hi = Math.max(...boxes.energies) + kt * (Math.log(boxes.totalSites) + 50);
  for (let i = 0; i < BISECT_MAX_ITER; i++) {
    const mid = 0.5 * (lo + hi);
    if (filled(mid) < nTotal) lo = mid;
    else hi = mid;
    if (hi - lo <= 1e-14 * kt) break;
  }
  const mu = 0.5 * (lo + hi);
  const counts = boxes.sites.map((m, k) => m * siteOccupation(mu, temperature, boxes.energies[k]));
  return { mu, counts };
}

/* ------------------------------------------------------------------ reactions & osmosis */

/**
 * Law of mass action for A <=> B: n_B / n_A = (n_Q,B / n_Q,A) exp(-Delta epsilon / (k_B T)).
 */
export function massActionRatio(deltaEpsilon: number, temperature: number, nqRatio = 1): number {
  assertPositive(nqRatio, 'nqRatio');
  return nqRatio * Math.exp(-deltaEpsilon * betaOf(temperature));
}

/**
 * van 't Hoff law: Pi = n_s k_B T [Pa], where n_s is solute number density [1/m^3].
 * Dilute limit of `latticeOsmoticPressure`.
 */
export function osmoticPressure(soluteDensity: number, temperature: number): number {
  assertPositive(temperature, 'temperature');
  if (!(soluteDensity >= 0) || !Number.isFinite(soluteDensity)) {
    throw new RangeError('soluteDensity must be non-negative');
  }
  return soluteDensity * K_B * temperature;
}

/**
 * Ideal lattice-solution osmotic pressure: Pi = -(k_B T / v) ln(1 - x) [Pa].
 * Equal solvent chemical potential across a semipermeable membrane balances solvent dilution
 * k_B T ln(1 - x) against hydrostatic pressure offset v Pi.
 */
export function latticeOsmoticPressure(
  soluteFraction: number,
  molecularVolume: number,
  temperature: number,
): number {
  assertPositive(molecularVolume, 'molecularVolume');
  assertPositive(temperature, 'temperature');
  if (!(soluteFraction >= 0) || !(soluteFraction < 1) || !Number.isFinite(soluteFraction)) {
    throw new RangeError('soluteFraction must lie in [0, 1)');
  }
  return (-K_B * temperature * Math.log1p(-soluteFraction)) / molecularVolume;
}

/**
 * Synthetic osmotic-pressure readings [Pa] for sucrose-like solutions at molar concentrations [mol/L],
 * with relative Gaussian noise per reading (stand-in for a dialysis-tubing experiment).
 */
export function osmosisReadings(
  molarConcentrations: readonly number[],
  temperature: number,
  noise: number,
  rand: () => number,
): number[] {
  if (!(noise >= 0) || !Number.isFinite(noise)) {
    throw new RangeError('noise must be non-negative');
  }
  const drawNormal = normal(rand);
  return molarConcentrations.map((c) => {
    const x = c * 1e3 * N_A * WATER_MOLECULAR_VOLUME;
    const exact = latticeOsmoticPressure(x, WATER_MOLECULAR_VOLUME, temperature);
    return exact * (1 + noise * drawNormal());
  });
}
