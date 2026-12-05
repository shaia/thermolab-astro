/**
 * Fluctuations and transport: the noise that carries particles, momentum and heat.
 * A standalone TypeScript port of `thermolab.transport` for ThermoLab Astro.
 * Tests: tests/physics/transport.test.ts.
 *
 * MODEL SPECIFICATION
 *   System:        (1) An ensemble of independent random walkers on a line standing in for tagged
 *                  molecules of a dilute gas; (2) canonical energy copies of a gas or two-level
 *                  system on a heat bath; (3) dilute hard-sphere gases and Brownian spheres.
 *   Dynamics:      steps of ±ℓ every τ — independent (`randomWalk`), or repeating the previous step
 *                  with probability q (`correlatedWalk`), so steps k apart have correlation q^k.
 *   Boundary:      unbounded line for walkers (no walls); heat bath at fixed T for canonical samples.
 *   Ensemble:      independent walkers/copies realise the ensemble average directly.
 *   Ignored:       walker-walker interactions, hydrodynamic backflow, convection/drift, dense-fluid
 *                  many-body collisions, quantum degeneracy.
 *   Valid when:    times long compared with velocity memory τ_c (diffusive regime); Kn = λ/L ≪ 1
 *                  (local equilibrium); dilute classical gas for mean-free-path estimates.
 *   Failure modes: correlated steps (D = ℓ²/2τ fails while Green–Kubo holds); short times t ≲ τ_c
 *                  (ballistic slope 2); walls (saturate MSD at L²/6); high density (P ≳ 1 MPa) or
 *                  rarefied vacuum (Kn ≳ 1); microcanonical samples (Var(E) = 0, cannot measure C_V).
 */

import { K_B, N_A, R_GAS, vdwConstantsFromCritical } from './gases';
import { AMU, ARGON_MASS, cloneGas, type Gas, normal, step as stepBoxGas } from './kinetics';
import { correlatedWalk, randomWalk } from './sampling';

export { AMU, ARGON_MASS, K_B, N_A, R_GAS };

/** Default number of independent walker batches used to estimate standard errors. */
export const DEFAULT_BATCHES = 20;

/* ------------------------------------------------------------------ full-precision erf / erfc */

/** Full double-precision complementary error function erfc(x) (~1e-15 accuracy across all x). */
export function erfc(x: number): number {
  if (Number.isNaN(x)) return NaN;
  if (x === 0) return 1;
  if (x < 0) return 2 - erfc(-x);
  if (x > 27) return 0;

  // For moderate x < 2.2, use exact converging power series for erf(x)
  if (x < 2.2) {
    const x2 = x * x;
    let term = x;
    let sum = x;
    for (let k = 1; k <= 60; k++) {
      term *= (-x2) / k;
      const contrib = term / (2 * k + 1);
      sum += contrib;
      if (Math.abs(contrib) <= Math.abs(sum) * 1e-16) break;
    }
    return 1 - (2 / Math.sqrt(Math.PI)) * sum;
  }

  // For x >= 2.2, modified Lentz continued fraction for erfc(x):
  // erfc(x) = (e^(-x^2) / (sqrt(pi) * x)) * (1 / (1 + (1/2)/(x^2 + (2/2)/(1 + (3/2)/(x^2 + ...)))))
  // Equivalent standard CF: e^(-x^2)/sqrt(pi) * 1 / (x + (1/2)/(x + (2/2)/(x + (3/2)/(x + ...))))
  const tiny = 1e-300;
  let b = x;
  let c = 1 / tiny;
  let d = 1 / b;
  let h = d;
  for (let i = 1; i <= 120; i++) {
    const a = 0.5 * i;
    b = x;
    d = b + a * d;
    if (Math.abs(d) < tiny) d = tiny;
    c = b + a / c;
    if (Math.abs(c) < tiny) c = tiny;
    d = 1 / d;
    const delta = c * d;
    h *= delta;
    if (Math.abs(delta - 1) < 1e-15) break;
  }
  return (Math.exp(-x * x) / Math.sqrt(Math.PI)) * h;
}

/** Full double-precision error function erf(x) = 1 - erfc(x). */
export function erf(x: number): number {
  if (x < 0) return -erf(-x);
  if (x < 2.2) {
    const x2 = x * x;
    let term = x;
    let sum = x;
    for (let k = 1; k <= 60; k++) {
      term *= (-x2) / k;
      const contrib = term / (2 * k + 1);
      sum += contrib;
      if (Math.abs(contrib) <= Math.abs(sum) * 1e-16) break;
    }
    return (2 / Math.sqrt(Math.PI)) * sum;
  }
  return 1 - erfc(x);
}

/* ------------------------------------------------------------------ Estimate & batching */

/** A measured value with one standard error — the course's `value ± error`. */
export interface Estimate {
  readonly value: number;
  readonly error: number;
}

/** True when two estimates differ by at most `nSigma` combined standard errors in quadrature. */
export function consistentWith(a: Estimate, b: Estimate, nSigma = 2.0): boolean {
  return Math.abs(a.value - b.value) <= nSigma * Math.hypot(a.error, b.error);
}

/** True when `expected` lies within `nSigma` standard errors of `est.value`. */
export function agreesWith(est: Estimate, expected: number, nSigma = 3.0): boolean {
  return Math.abs(est.value - expected) <= nSigma * est.error;
}

function batchedRows(
  estimator: (slice: Float64Array, nRows: number) => number,
  flat: Float64Array,
  nRows: number,
  cols: number,
  nBatches: number,
  linear = false,
): Estimate {
  if (!Number.isInteger(nBatches) || nBatches < 2) {
    throw new RangeError('an error bar needs at least two batches');
  }
  if (nRows < 2 * nBatches) {
    throw new RangeError('need at least two walkers per batch');
  }
  const baseSize = Math.floor(nRows / nBatches);
  const rem = nRows % nBatches;
  const batches = new Float64Array(nBatches);
  const sizes = new Float64Array(nBatches);
  let rowOffset = 0;
  for (let b = 0; b < nBatches; b++) {
    const sz = baseSize + (b < rem ? 1 : 0);
    sizes[b] = sz;
    const view = flat.subarray(rowOffset * cols, (rowOffset + sz) * cols);
    batches[b] = estimator(view, sz);
    rowOffset += sz;
  }

  let value: number;
  if (linear) {
    let weighted = 0;
    let total = 0;
    for (let b = 0; b < nBatches; b++) {
      weighted += sizes[b] * batches[b];
      total += sizes[b];
    }
    value = weighted / total;
  } else {
    value = estimator(flat, nRows);
  }

  let mean = 0;
  for (let b = 0; b < nBatches; b++) mean += batches[b];
  mean /= nBatches;
  let ss = 0;
  for (let b = 0; b < nBatches; b++) {
    const d = batches[b] - mean;
    ss += d * d;
  }
  const error = Math.sqrt(ss / (nBatches - 1)) / Math.sqrt(nBatches);
  return { value, error };
}

function linearSlope(xs: ArrayLike<number>, ys: ArrayLike<number>): number {
  const n = xs.length;
  let mx = 0;
  let my = 0;
  for (let i = 0; i < n; i++) {
    mx += xs[i];
    my += ys[i];
  }
  mx /= n;
  my /= n;
  let sxy = 0;
  let sxx = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - mx;
    sxy += dx * (ys[i] - my);
    sxx += dx * dx;
  }
  return sxy / sxx;
}

/* ------------------------------------------------------------------ Walkers with physics attached */

/**
 * Positions [m] of `nWalkers` independent walkers stepping ±`stepLength`, each starting at 0.
 * Stored flat as row-major `(nWalkers, nSteps + 1)` where walker w at step k is `out[w*(nSteps+1) + k]`.
 */
export function walkerTrajectories(
  nWalkers: number,
  nSteps: number,
  stepLength: number,
  rand: () => number,
  persistence = 0.0,
): Float64Array {
  if (!(stepLength > 0)) throw new RangeError('stepLength must be positive');
  const pos =
    persistence === 0.0
      ? randomWalk(nWalkers, nSteps, rand, 'pm1')
      : correlatedWalk(nWalkers, nSteps, persistence, rand);
  if (stepLength !== 1) {
    for (let i = 0; i < pos.length; i++) pos[i] *= stepLength;
  }
  return pos;
}

/** Velocity [m/s] during each step: (x_{k+1} - x_k) / dt, flat `(nWalkers, nSteps)`. */
export function walkerVelocities(trajectories: Float64Array, nWalkers: number, dt: number): Float64Array {
  if (!(dt > 0)) throw new RangeError('dt must be positive');
  const cols = trajectories.length / nWalkers;
  if (!Number.isInteger(cols) || cols < 2) {
    throw new RangeError('trajectories must hold nWalkers rows with at least 2 time points');
  }
  const nSteps = cols - 1;
  const out = new Float64Array(nWalkers * nSteps);
  for (let w = 0; w < nWalkers; w++) {
    const src = w * cols;
    const dst = w * nSteps;
    for (let k = 0; k < nSteps; k++) {
      out[dst + k] = (trajectories[src + k + 1] - trajectories[src + k]) / dt;
    }
  }
  return out;
}

/** Mean squared displacement ⟨(x(t) - x(0))²⟩ at every recorded time over all walkers. */
export function msd(trajectories: Float64Array, nWalkers: number): Float64Array {
  if (!(nWalkers >= 1)) throw new RangeError('nWalkers must be positive');
  const cols = trajectories.length / nWalkers;
  if (!Number.isInteger(cols) || cols < 1) {
    throw new RangeError('trajectories must hold nWalkers equal rows');
  }
  const total = new Float64Array(cols);
  for (let w = 0; w < nWalkers; w++) {
    const base = w * cols;
    const x0 = trajectories[base];
    for (let k = 0; k < cols; k++) {
      const dx = trajectories[base + k] - x0;
      total[k] += dx * dx;
    }
  }
  for (let k = 0; k < cols; k++) total[k] /= nWalkers;
  return total;
}

/** Diffusion equation point-source Green's function (4 π D t)^(-1/2) exp(-x²/(4 D t)) [1/m]. */
export function diffusionGreensFunction(x: number, t: number, d: number): number {
  if (!(t > 0) || !(d > 0)) throw new RangeError('t and D must be positive');
  const width = 4 * d * t;
  return Math.exp(-(x * x) / width) / Math.sqrt(Math.PI * width);
}

/** Step-profile relative concentration (1/2) erfc(x / (2 sqrt(D t))) for a dye layer filling x < 0. */
export function stepProfile(x: number, t: number, d: number): number {
  if (!(t > 0) || !(d > 0)) throw new RangeError('t and D must be positive');
  return 0.5 * erfc(x / (2 * Math.sqrt(d * t)));
}

/** Exact D [m²/s] of the persistent walk: (ℓ² / (2 τ)) (1 + q) / (1 - q). */
export function persistentWalkD(stepLength: number, tau: number, persistence = 0.0): number {
  if (!(stepLength > 0) || !(tau > 0)) throw new RangeError('stepLength and tau must be positive');
  if (!(persistence >= 0 && persistence < 1)) throw new RangeError('persistence must lie in [0, 1)');
  return ((stepLength * stepLength) / (2 * tau)) * ((1 + persistence) / (1 - persistence));
}

/** Exact ⟨x²⟩ [m²] after `nSteps` steps: ℓ² [n (1+q)/(1-q) - 2q (1 - q^n)/(1-q)²]. */
export function persistentWalkMsd(nSteps: number, stepLength: number, persistence = 0.0): number {
  if (!(stepLength > 0)) throw new RangeError('stepLength must be positive');
  if (!(persistence >= 0 && persistence < 1)) throw new RangeError('persistence must lie in [0, 1)');
  const q = persistence;
  return (
    stepLength *
    stepLength *
    ((nSteps * (1 + q)) / (1 - q) - (2 * q * (1 - q ** nSteps)) / ((1 - q) * (1 - q)))
  );
}

/* ------------------------------------------------------------------ Three independent measurements of D */

/** Estimator 1: D [m²/s] from the late-time slope of ⟨x²⟩ = 2 D t + c, with batch error bar. */
export function dFromMsd(
  trajectories: Float64Array,
  nWalkers: number,
  dt: number,
  start = 0.1,
  nBatches = DEFAULT_BATCHES,
): Estimate {
  if (!(dt > 0)) throw new RangeError('dt must be positive');
  if (!(start >= 0 && start < 1)) throw new RangeError('start must lie in [0, 1)');
  const cols = trajectories.length / nWalkers;
  if (!Number.isInteger(cols) || cols < 3) {
    throw new RangeError('trajectories must hold nWalkers rows with at least 3 time points');
  }
  const first = Math.max(1, Math.floor(start * (cols - 1)));
  const nFit = cols - first;
  const times = new Float64Array(nFit);
  for (let i = 0; i < nFit; i++) times[i] = (first + i) * dt;

  const est = (slice: Float64Array, rows: number): number => {
    const curve = msd(slice, rows);
    return linearSlope(times, curve.subarray(first)) / 2;
  };
  return batchedRows(est, trajectories, nWalkers, cols, nBatches, true);
}

function fitVarianceToBins(
  edges: Float64Array,
  fractions: Float64Array,
  guess: number,
  conditional: boolean,
): number {
  const nBins = fractions.length;
  const misfit = (logVar: number): number => {
    const denom = Math.sqrt(2 * Math.exp(logVar));
    const model = new Float64Array(nBins);
    let mSum = 0;
    let prev = erf(edges[0] / denom);
    for (let i = 0; i < nBins; i++) {
      const cur = erf(edges[i + 1] / denom);
      const p = 0.5 * (cur - prev);
      model[i] = p;
      mSum += p;
      prev = cur;
    }
    if (conditional && !(mSum > 0)) return Infinity;
    let err = 0;
    for (let i = 0; i < nBins; i++) {
      const mi = conditional ? model[i] / mSum : model[i];
      const diff = fractions[i] - mi;
      err += diff * diff;
    }
    return err;
  };

  const g = Math.log(Math.max(guess, 1e-30));
  let low = g - Math.log(4);
  let high = g + Math.log(4);
  const ratio = (Math.sqrt(5) - 1) / 2;
  let left = high - ratio * (high - low);
  let right = low + ratio * (high - low);
  let fLeft = misfit(left);
  let fRight = misfit(right);
  for (let iter = 0; iter < 60; iter++) {
    if (fLeft < fRight) {
      high = right;
      right = left;
      fRight = fLeft;
      left = high - ratio * (high - low);
      fLeft = misfit(left);
    } else {
      low = left;
      left = right;
      fLeft = fRight;
      right = low + ratio * (high - low);
      fRight = misfit(right);
    }
  }
  return Math.exp(0.5 * (low + high));
}

function buildBinEdges(positions: ArrayLike<number>, nBins: number, lattice?: number): Float64Array {
  let mean = 0;
  for (let i = 0; i < positions.length; i++) mean += positions[i];
  mean /= positions.length;
  let ss = 0;
  for (let i = 0; i < positions.length; i++) {
    const d = positions[i] - mean;
    ss += d * d;
  }
  const spread = Math.sqrt(ss / positions.length);
  const low = -4 * spread;
  const high = 4 * spread;
  if (lattice === undefined) {
    const edges = new Float64Array(nBins + 1);
    for (let i = 0; i <= nBins; i++) edges[i] = low + ((high - low) * i) / nBins;
    return edges;
  }
  const width = Math.max(Math.round((high - low) / nBins / lattice), 1) * lattice;
  const anchor = positions[0] - 0.5 * lattice;
  const first = anchor + Math.floor((low - anchor) / width) * width;
  const count = Math.ceil((high - first) / width) + 1;
  const edges = new Float64Array(count);
  for (let i = 0; i < count; i++) edges[i] = first + width * i;
  return edges;
}

/** Variance [m²] of the zero-mean Gaussian best fitting the histogram of `positions`. */
export function fitGaussianVariance(positions: ArrayLike<number>, nBins = 40, lattice?: number): number {
  const n = positions.length;
  if (n < 2) throw new RangeError('a histogram fit needs at least two walkers');
  const edges = buildBinEdges(positions, nBins, lattice);
  const nb = edges.length - 1;
  const w = edges[1] - edges[0];
  if (!(w > 0)) return 0;
  const fractions = new Float64Array(nb);
  let meanSq = 0;
  for (let i = 0; i < n; i++) {
    const x = positions[i];
    meanSq += x * x;
    if (x < edges[0] || x > edges[nb]) continue;
    const idx = Math.min(nb - 1, Math.floor((x - edges[0]) / w));
    fractions[idx] += 1;
  }
  for (let i = 0; i < nb; i++) fractions[i] /= n;
  return fitVarianceToBins(edges, fractions, meanSq / n, false);
}

/** Variance of the zero-mean Gaussian best fitting a pre-binned histogram (e.g. Perrin's |x| table). */
export function fitBinnedGaussianVariance(edges: ArrayLike<number>, counts: ArrayLike<number>): number {
  const nb = counts.length;
  if (edges.length !== nb + 1 || nb < 1) {
    throw new RangeError('need one count per bin: len(counts) == len(edges) - 1');
  }
  const e = Float64Array.from(edges);
  for (let i = 0; i < nb; i++) {
    if (!(e[i + 1] > e[i])) throw new RangeError('edges must strictly increase');
  }
  let total = 0;
  let weightedSq = 0;
  for (let i = 0; i < nb; i++) {
    const c = counts[i];
    if (c < 0) throw new RangeError('counts must be non-negative');
    total += c;
    const centre = 0.5 * (e[i] + e[i + 1]);
    weightedSq += c * centre * centre;
  }
  if (!(total > 0)) throw new RangeError('counts must not all be zero');
  const fractions = new Float64Array(nb);
  for (let i = 0; i < nb; i++) fractions[i] = counts[i] / total;
  return fitVarianceToBins(e, fractions, weightedSq / total, true);
}

/** Bootstrap `fitBinnedGaussianVariance` by multinomial resampling of bin counts. */
export function binnedVarianceEstimate(
  edges: ArrayLike<number>,
  counts: ArrayLike<number>,
  rand: () => number,
  nResamples = 400,
): Estimate {
  if (!Number.isInteger(nResamples) || nResamples < 2) {
    throw new RangeError('need at least two resamples');
  }
  const value = fitBinnedGaussianVariance(edges, counts);
  const nb = counts.length;
  let total = 0;
  for (let i = 0; i < nb; i++) total += counts[i];
  const nTot = Math.round(total);
  const cdf = new Float64Array(nb);
  let acc = 0;
  for (let i = 0; i < nb; i++) {
    acc += counts[i] / total;
    cdf[i] = acc;
  }
  cdf[nb - 1] = 1;

  const fits = new Float64Array(nResamples);
  const row = new Float64Array(nb);
  for (let r = 0; r < nResamples; r++) {
    row.fill(0);
    for (let k = 0; k < nTot; k++) {
      const u = rand();
      let b = 0;
      while (b < nb - 1 && u > cdf[b]) b++;
      row[b]++;
    }
    fits[r] = fitBinnedGaussianVariance(edges, row);
  }
  let mean = 0;
  for (let r = 0; r < nResamples; r++) mean += fits[r];
  mean /= nResamples;
  let ss = 0;
  for (let r = 0; r < nResamples; r++) {
    const d = fits[r] - mean;
    ss += d * d;
  }
  return { value, error: Math.sqrt(ss / (nResamples - 1)) };
}

/** Estimator 2: D [m²/s] from fitting the cloud histogram to the Green's function across snapshots. */
export function dFromHistogram(
  trajectories: Float64Array,
  nWalkers: number,
  dt: number,
  snapshots: readonly number[] = [0.25, 0.5, 0.75, 1.0],
  nBins = 40,
  lattice?: number,
  nBatches = DEFAULT_BATCHES,
): Estimate {
  if (!(dt > 0)) throw new RangeError('dt must be positive');
  if (snapshots.length < 2 || snapshots.some((f) => !(f > 0 && f <= 1))) {
    throw new RangeError('need at least two snapshots in (0, 1]');
  }
  const cols = trajectories.length / nWalkers;
  if (!Number.isInteger(cols) || cols < 3) {
    throw new RangeError('trajectories must hold nWalkers rows with at least 3 time points');
  }
  const nSteps = cols - 1;
  const uniqueCols = Array.from(
    new Set(snapshots.map((f) => Math.max(1, Math.round(f * nSteps)))),
  ).sort((a, b) => a - b);
  if (uniqueCols.length < 2) {
    throw new RangeError('snapshots collapsed to fewer than two distinct time indices');
  }
  const times = Float64Array.from(uniqueCols, (c) => c * dt);

  const est = (slice: Float64Array, rows: number): number => {
    const vars = new Float64Array(uniqueCols.length);
    const disp = new Float64Array(rows);
    for (let j = 0; j < uniqueCols.length; j++) {
      const col = uniqueCols[j];
      for (let w = 0; w < rows; w++) {
        disp[w] = slice[w * cols + col] - slice[w * cols];
      }
      vars[j] = fitGaussianVariance(disp, nBins, lattice);
    }
    return linearSlope(times, vars) / 2;
  };
  return batchedRows(est, trajectories, nWalkers, cols, nBatches, false);
}

/** In-place radix-2 Cooley-Tukey FFT on real/imag Float64Arrays of power-of-2 length. */
function fftRadix2(re: Float64Array, im: Float64Array, inverse: boolean): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      let tmp = re[i];
      re[i] = re[j];
      re[j] = tmp;
      tmp = im[i];
      im[i] = im[j];
      im[j] = tmp;
    }
  }
  const sign = inverse ? 1 : -1;
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1;
    const angle = (sign * 2 * Math.PI) / len;
    const wLenRe = Math.cos(angle);
    const wLenIm = Math.sin(angle);
    for (let i = 0; i < n; i += len) {
      let wRe = 1;
      let wIm = 0;
      for (let j = 0; j < half; j++) {
        const uRe = re[i + j];
        const uIm = im[i + j];
        const vRe = re[i + j + half] * wRe - im[i + j + half] * wIm;
        const vIm = re[i + j + half] * wIm + im[i + j + half] * wRe;
        re[i + j] = uRe + vRe;
        im[i + j] = uIm + vIm;
        re[i + j + half] = uRe - vRe;
        im[i + j + half] = uIm - vIm;
        const nextRe = wRe * wLenRe - wIm * wLenIm;
        wIm = wRe * wLenIm + wIm * wLenRe;
        wRe = nextRe;
      }
    }
  }
  if (inverse) {
    for (let i = 0; i < n; i++) {
      re[i] /= n;
      im[i] /= n;
    }
  }
}

/**
 * Velocity autocorrelation C(k) = ⟨v(t) v(t + k dt)⟩ [m²/s²] for k = 0 .. maxLag,
 * averaged over all walkers and all stationary time origins (exact zero-padded FFT for large maxLag).
 */
export function velocityAutocorrelation(
  velocities: Float64Array,
  nWalkers: number,
  maxLag: number,
): Float64Array {
  if (!(nWalkers >= 1)) throw new RangeError('nWalkers must be positive');
  const nSteps = velocities.length / nWalkers;
  if (!Number.isInteger(nSteps) || nSteps < 1) {
    throw new RangeError('velocities must hold nWalkers equal rows');
  }
  if (!Number.isInteger(maxLag) || maxLag < 0 || maxLag >= nSteps) {
    throw new RangeError('maxLag must lie in [0, nSteps)');
  }
  const total = new Float64Array(maxLag + 1);

  if (maxLag <= 24) {
    for (let w = 0; w < nWalkers; w++) {
      const base = w * nSteps;
      for (let lag = 0; lag <= maxLag; lag++) {
        let s = 0;
        const lim = nSteps - lag;
        for (let t = 0; t < lim; t++) s += velocities[base + t] * velocities[base + t + lag];
        total[lag] += s;
      }
    }
  } else {
    let size = 1;
    while (size < 2 * nSteps) size <<= 1;
    const re = new Float64Array(size);
    const im = new Float64Array(size);
    for (let w = 0; w < nWalkers; w++) {
      re.fill(0);
      im.fill(0);
      const base = w * nSteps;
      for (let t = 0; t < nSteps; t++) re[t] = velocities[base + t];
      fftRadix2(re, im, false);
      for (let i = 0; i < size; i++) {
        re[i] = re[i] * re[i] + im[i] * im[i];
        im[i] = 0;
      }
      fftRadix2(re, im, true);
      for (let lag = 0; lag <= maxLag; lag++) total[lag] += re[lag];
    }
  }

  for (let lag = 0; lag <= maxLag; lag++) {
    total[lag] /= nWalkers * (nSteps - lag);
  }
  return total;
}

/** Running Green–Kubo trapezoid integral dt [C(0)/2 + C(1) + ... + C(K)] [m²/s]. */
export function greenKuboRunning(vacf: ArrayLike<number>, dt: number): Float64Array {
  if (!(dt > 0)) throw new RangeError('dt must be positive');
  const out = new Float64Array(vacf.length);
  let acc = 0;
  const halfC0 = 0.5 * vacf[0];
  for (let k = 0; k < vacf.length; k++) {
    acc += vacf[k];
    out[k] = dt * (acc - halfC0);
  }
  return out;
}

/** Estimator 3: D [m²/s] from the velocity autocorrelation integral (Green–Kubo), with batch error. */
export function dFromVacf(
  velocities: Float64Array,
  nWalkers: number,
  dt: number,
  maxLag?: number,
  nBatches = DEFAULT_BATCHES,
): Estimate {
  if (!(dt > 0)) throw new RangeError('dt must be positive');
  const nSteps = velocities.length / nWalkers;
  if (!Number.isInteger(nSteps) || nSteps < 2) {
    throw new RangeError('velocities must hold nWalkers rows with at least 2 steps');
  }
  const lag = maxLag ?? Math.max(1, Math.floor(nSteps / 10));
  const est = (slice: Float64Array, rows: number): number => {
    const running = greenKuboRunning(velocityAutocorrelation(slice, rows, lag), dt);
    return running[running.length - 1];
  };
  return batchedRows(est, velocities, nWalkers, nSteps, nBatches, true);
}

/* ------------------------------------------------------------------ Module 04's box gas trace */

/**
 * Trace x-positions and x-velocities of module 04's collisionless 2D box gas for `nSteps` steps.
 * Returns walker-major `(nParticles, nSteps + 1)` arrays ready for `msd` and `velocityAutocorrelation`.
 */
export function boxGasTrace(
  start: Gas,
  dt: number,
  nSteps: number,
): { readonly x: Float64Array; readonly vx: Float64Array } {
  if (!(dt > 0) || !Number.isInteger(nSteps) || nSteps < 1) {
    throw new RangeError('dt must be positive and nSteps >= 1');
  }
  const g = cloneGas(start);
  const n = g.x.length;
  const cols = nSteps + 1;
  const x = new Float64Array(n * cols);
  const vx = new Float64Array(n * cols);
  for (let i = 0; i < n; i++) {
    x[i * cols] = g.x[i];
    vx[i * cols] = g.vx[i];
  }
  for (let s = 1; s <= nSteps; s++) {
    stepBoxGas(g, dt);
    for (let i = 0; i < n; i++) {
      x[i * cols + s] = g.x[i];
      vx[i * cols + s] = g.vx[i];
    }
  }
  return { x, vx };
}

/* ------------------------------------------------------------------ Heat capacity from noise alone */

/** Exact mean energy U [J] of `nSystems` independent canonical two-level systems with gap `gap` [J]. */
export function twoLevelMeanEnergy(nSystems: number, gap: number, temperature: number): number {
  if (!(nSystems >= 1) || !(gap > 0) || !(temperature > 0)) {
    throw new RangeError('nSystems, gap, and temperature must be positive');
  }
  const x = gap / (K_B * temperature);
  return (nSystems * gap) / (Math.exp(x) + 1);
}

/** Exact Schottky heat capacity C_V [J/K] of `nSystems` independent two-level systems. */
export function twoLevelHeatCapacity(nSystems: number, gap: number, temperature: number): number {
  if (!(nSystems >= 1) || !(gap > 0) || !(temperature > 0)) {
    throw new RangeError('nSystems, gap, and temperature must be positive');
  }
  const x = gap / (K_B * temperature);
  const emx = Math.exp(-x);
  return (nSystems * K_B * x * x * emx) / ((1 + emx) * (1 + emx));
}

/** Exact relative energy fluctuation σ_E / ⟨E⟩ = √((1 - p)/(N p)) for `nSystems` two-level systems. */
export function twoLevelRelativeFluctuation(nSystems: number, gap: number, temperature: number): number {
  if (!(nSystems >= 1) || !(gap > 0) || !(temperature > 0)) {
    throw new RangeError('nSystems, gap, and temperature must be positive');
  }
  const p = 1 / (Math.exp(gap / (K_B * temperature)) + 1);
  return Math.sqrt((1 - p) / (nSystems * p));
}

/** Draw `nSamples` canonical energies [J] of `nSystems` independent two-level systems (Binomial). */
export function twoLevelEnergySamples(
  nSystems: number,
  gap: number,
  temperature: number,
  nSamples: number,
  rand: () => number,
): Float64Array {
  if (!Number.isInteger(nSystems) || nSystems < 1 || !Number.isInteger(nSamples) || nSamples < 2) {
    throw new RangeError('need nSystems >= 1 and nSamples >= 2');
  }
  if (!(gap > 0) || !(temperature > 0)) {
    throw new RangeError('gap and temperature must be positive');
  }
  const p = 1 / (Math.exp(gap / (K_B * temperature)) + 1);
  const out = new Float64Array(nSamples);
  if (!(p > 0)) return out;
  if (nSystems <= 512) {
    for (let s = 0; s < nSamples; s++) {
      let k = 0;
      for (let i = 0; i < nSystems; i++) {
        if (rand() < p) k++;
      }
      out[s] = k * gap;
    }
    return out;
  }
  const log1mp = Math.log1p(-p);
  if (!(log1mp < 0)) return out;
  for (let s = 0; s < nSamples; s++) {
    let k = 0;
    let pos = -1;
    while (true) {
      const u = Math.max(1e-16, rand());
      pos += 1 + Math.floor(Math.log(u) / log1mp);
      if (pos >= nSystems) break;
      k++;
    }
    out[s] = k * gap;
  }
  return out;
}

/**
 * Total kinetic energies [J] of `nSamples` independently drawn copies of a `dimension`-D ideal gas.
 * `fixTemperature=false` gives canonical draws; `true` rescales every copy to exact energy (d/2) N k_B T.
 * `removeDrift=true` subtracts net momentum, freezing `dimension` degrees of freedom: C_V = (d/2)(N - 1) k_B.
 */
export function gasEnergySamples(
  nParticles: number,
  temperature: number,
  mass: number,
  nSamples: number,
  rand: () => number,
  dimension = 3,
  fixTemperature = false,
  removeDrift = false,
): Float64Array {
  if (!Number.isInteger(nParticles) || nParticles < 1 || !Number.isInteger(nSamples) || nSamples < 2) {
    throw new RangeError('need nParticles >= 1 and nSamples >= 2');
  }
  if (!(temperature > 0) || !(mass > 0)) {
    throw new RangeError('temperature and mass must be positive');
  }
  if (!Number.isInteger(dimension) || dimension < 1 || dimension > 3) {
    throw new RangeError('dimension must be 1, 2, or 3');
  }
  const gauss = normal(rand);
  const sigma = Math.sqrt((K_B * temperature) / mass);
  const out = new Float64Array(nSamples);
  const targetE = 0.5 * dimension * nParticles * K_B * temperature;
  const v = new Float64Array(nParticles);

  for (let s = 0; s < nSamples; s++) {
    let ke = 0;
    for (let d = 0; d < dimension; d++) {
      let meanV = 0;
      for (let i = 0; i < nParticles; i++) {
        const vi = sigma * gauss();
        v[i] = vi;
        meanV += vi;
      }
      if (removeDrift && nParticles > 1) {
        meanV /= nParticles;
        for (let i = 0; i < nParticles; i++) {
          const dv = v[i] - meanV;
          ke += dv * dv;
        }
      } else {
        for (let i = 0; i < nParticles; i++) ke += v[i] * v[i];
      }
    }
    ke *= 0.5 * mass;
    out[s] = fixTemperature ? targetE : ke;
  }
  return out;
}

/** C_V = Var(E) / (k_B T²) [J/K] read off canonical energy noise alone, with standard error √((m_4 - s⁴)/n)/(k_B T²). */
export function energyFluctuationCv(energies: ArrayLike<number>, temperature: number): Estimate {
  if (!(temperature > 0)) throw new RangeError('temperature must be positive');
  const n = energies.length;
  if (n < 2) throw new RangeError('a fluctuation needs at least two samples');
  let mean = 0;
  for (let i = 0; i < n; i++) mean += energies[i];
  mean /= n;
  let ss = 0;
  let s4 = 0;
  for (let i = 0; i < n; i++) {
    const d = energies[i] - mean;
    const d2 = d * d;
    ss += d2;
    s4 += d2 * d2;
  }
  const variance = ss / (n - 1);
  const fourth = s4 / n;
  const scale = K_B * temperature * temperature;
  const varOfVar = Math.max((fourth - ((n - 3) / (n - 1)) * variance * variance) / n, 0);
  const error = Math.sqrt(varOfVar) / scale;
  return { value: variance / scale, error };
}

/* ------------------------------------------------------------------ Einstein relation, Stokes drag & Perrin */

/** Stokes drag friction coefficient ζ = 6 π η a [kg/s] for a sphere of radius `radius` in viscosity `viscosity`. */
export function stokesFriction(viscosity: number, radius: number): number {
  if (!(viscosity > 0) || !(radius > 0)) throw new RangeError('viscosity and radius must be positive');
  return 6 * Math.PI * viscosity * radius;
}

/** Einstein relation D = k_B T / ζ [m²/s]. */
export function einsteinDiffusion(temperature: number, friction: number): number {
  if (!(temperature > 0) || !(friction > 0)) throw new RangeError('temperature and friction must be positive');
  return (K_B * temperature) / friction;
}

/** Avogadro constant N_A = R T / (6 π η a D) [1/mol] inferred from Brownian diffusion of a sphere. */
export function avogadroFromDiffusion(
  d: number,
  temperature: number,
  viscosity: number,
  radius: number,
): number {
  if (!(d > 0)) throw new RangeError('D must be positive');
  return (R_GAS * temperature) / (stokesFriction(viscosity, radius) * d);
}

/**
 * Perrin's 1909 memoir table (Ann. Chim. Phys. 8e ser. 18, p. 82; measured by Chaudesaigues):
 * horizontal 30-second displacement projections |x| of gamboge granules (radius 0.212 µm) in water.
 */
export const PERRIN_PROJECTIONS_DATA = {
  radiusM: 0.212e-6,
  dtS: 30,
  firstTemperatureK: 290.15, // 17 °C
  firstViscosityPaS: 0.0011, // 0.011 poise
  secondViscosityPaS: 0.0012, // 0.012 poise
  edgesUm: [0.0, 1.7, 3.4, 5.1, 6.8, 8.5, 10.2, 11.9, 13.6, 15.3, 17.0] as const,
  firstFound: [38, 44, 33, 33, 35, 11, 14, 6, 5, 2] as const,
  firstCalc: [48, 43, 40, 30, 23, 16, 11, 6, 4, 2] as const,
  secondFound: [48, 38, 36, 29, 16, 15, 8, 7, 4, 4] as const,
  secondCalc: [44, 40, 35, 28, 21, 15, 10, 5, 4, 2] as const,
} as const;

/* ------------------------------------------------------------------ Mean-free-path & dilute-gas transport */

/** 3D Maxwell–Boltzmann mean speed v̄ = √(8 k_B T / (π m)) [m/s]. */
export function meanSpeed3d(temperature: number, mass: number): number {
  if (!(temperature > 0) || !(mass > 0)) throw new RangeError('temperature and mass must be positive');
  return Math.sqrt((8 * K_B * temperature) / (Math.PI * mass));
}

/** Hard-sphere collision cross-section σ = π d² [m²]. */
export function hardSphereCrossSection(diameter: number): number {
  if (!(diameter > 0)) throw new RangeError('diameter must be positive');
  return Math.PI * diameter * diameter;
}

/** Hard-sphere mean free path λ = 1 / (√2 n σ) [m]. */
export function meanFreePath(nDensity: number, sigma: number): number {
  if (!(nDensity > 0) || !(sigma > 0)) throw new RangeError('nDensity and sigma must be positive');
  return 1 / (Math.SQRT2 * nDensity * sigma);
}

/** Molecular diameter d = (3 b / (2 π))^(1/3) [m] from van der Waals excluded volume b per molecule [m³]. */
export function diameterFromVdwB(b: number): number {
  if (!(b > 0)) throw new RangeError('b must be positive');
  return Math.cbrt((3 * b) / (2 * Math.PI));
}

export interface KineticEstimates {
  readonly meanFreePath: number; // m
  readonly collisionRate: number; // 1/s
  readonly meanSpeed: number; // m/s
  readonly diffusion: number; // m²/s: (1/3) v̄ λ
  readonly viscosity: number; // Pa·s: (1/3) n m v̄ λ
  readonly thermalConductivity: number; // W/(m·K): (1/3) n c_v v̄ λ
}

/** Mean-free-path transport trio for a dilute 3D hard-sphere gas (order-of-magnitude estimates). */
export function kineticEstimates(
  nDensity: number,
  temperature: number,
  mass: number,
  sigma: number,
  heatCapacityPerParticle = 1.5 * K_B,
): KineticEstimates {
  if (!(heatCapacityPerParticle > 0)) {
    throw new RangeError('heatCapacityPerParticle must be positive');
  }
  const path = meanFreePath(nDensity, sigma);
  const speed = meanSpeed3d(temperature, mass);
  const diffusion = (speed * path) / 3;
  return {
    meanFreePath: path,
    collisionRate: speed / path,
    meanSpeed: speed,
    diffusion,
    viscosity: nDensity * mass * diffusion,
    thermalConductivity: nDensity * heatCapacityPerParticle * diffusion,
  };
}

/** First-order Chapman–Enskog hard-sphere transport coefficients (monatomic κ = (5/2) η c_v / m). */
export function chapmanEnskogEstimates(
  nDensity: number,
  temperature: number,
  mass: number,
  diameter: number,
  heatCapacityPerParticle = 1.5 * K_B,
): { readonly diffusion: number; readonly viscosity: number; readonly thermalConductivity: number } {
  if (!(nDensity > 0) || !(temperature > 0) || !(mass > 0) || !(diameter > 0) || !(heatCapacityPerParticle > 0)) {
    throw new RangeError('all Chapman–Enskog inputs must be positive');
  }
  const d2 = diameter * diameter;
  const viscosity = (5 / (16 * d2)) * Math.sqrt((mass * K_B * temperature) / Math.PI);
  const thermalConductivity = 2.5 * viscosity * (heatCapacityPerParticle / mass);
  const diffusion = (3 / (8 * nDensity * d2)) * Math.sqrt((K_B * temperature) / (Math.PI * mass));
  return { diffusion, viscosity, thermalConductivity };
}

/** Knudsen number Kn = λ / L (dimensionless; local equilibrium holds when Kn ≪ 1). */
export function knudsenNumber(path: number, length: number): number {
  if (!(path > 0) || !(length > 0)) throw new RangeError('lengths must be positive');
  return path / length;
}

/* ------------------------------------------------------------------ NIST 300 K gas transport data */

export type GasSpeciesId = 'He' | 'N2' | 'Ar';

export interface GasSpeciesInfo {
  readonly id: GasSpeciesId;
  readonly molarMassKg: number;
  readonly massKg: number;
  readonly criticalTempK: number;
  readonly criticalPressurePa: number;
  readonly vdwDiameterM: number;
  readonly cvOverKb: number;
}

function makeSpecies(
  id: GasSpeciesId,
  molarMassKg: number,
  criticalTempK: number,
  criticalPressurePa: number,
  cvOverKb: number,
): GasSpeciesInfo {
  const { b } = vdwConstantsFromCritical(criticalTempK, criticalPressurePa);
  return {
    id,
    molarMassKg,
    massKg: molarMassKg / N_A,
    criticalTempK,
    criticalPressurePa,
    vdwDiameterM: diameterFromVdwB(b),
    cvOverKb,
  };
}

export const GAS_SPECIES: Record<GasSpeciesId, GasSpeciesInfo> = {
  He: makeSpecies('He', 4.002602e-3, 5.1953, 0.22746e6, 1.5),
  N2: makeSpecies('N2', 28.0134e-3, 126.192, 3.3958e6, 2.5),
  Ar: makeSpecies('Ar', 39.948e-3, 150.687, 4.863e6, 1.5),
};

export interface GasTransportPoint {
  readonly pressureMPa: number;
  readonly densityKgM3: number;
  readonly cvJGK: number;
  readonly viscosityUPaS: number;
  readonly conductivityWMK: number;
}

/**
 * Exact NIST Chemistry WebBook 300 K isothermal transport correlations (0.001–10 MPa)
 * copied digit-for-digit from `thermolab/data/18-gas-transport.csv`.
 */
export const GAS_TRANSPORT_DATA: Record<GasSpeciesId, readonly GasTransportPoint[]> = {
  He: [
    { pressureMPa: 0.001, densityKgM3: 0.0016047, cvJGK: 3.1159, viscosityUPaS: 19.926, conductivityWMK: 0.15590 },
    { pressureMPa: 0.002, densityKgM3: 0.0032093, cvJGK: 3.1159, viscosityUPaS: 19.926, conductivityWMK: 0.15590 },
    { pressureMPa: 0.003, densityKgM3: 0.0048140, cvJGK: 3.1159, viscosityUPaS: 19.926, conductivityWMK: 0.15590 },
    { pressureMPa: 0.004, densityKgM3: 0.0064186, cvJGK: 3.1159, viscosityUPaS: 19.926, conductivityWMK: 0.15590 },
    { pressureMPa: 0.005, densityKgM3: 0.0080232, cvJGK: 3.1159, viscosityUPaS: 19.926, conductivityWMK: 0.15590 },
    { pressureMPa: 0.006, densityKgM3: 0.0096278, cvJGK: 3.1159, viscosityUPaS: 19.926, conductivityWMK: 0.15590 },
    { pressureMPa: 0.007, densityKgM3: 0.011232, cvJGK: 3.1159, viscosityUPaS: 19.926, conductivityWMK: 0.15590 },
    { pressureMPa: 0.008, densityKgM3: 0.012837, cvJGK: 3.1159, viscosityUPaS: 19.926, conductivityWMK: 0.15590 },
    { pressureMPa: 0.009, densityKgM3: 0.014441, cvJGK: 3.1159, viscosityUPaS: 19.926, conductivityWMK: 0.15590 },
    { pressureMPa: 0.01, densityKgM3: 0.016046, cvJGK: 3.1159, viscosityUPaS: 19.927, conductivityWMK: 0.15590 },
    { pressureMPa: 0.02, densityKgM3: 0.032090, cvJGK: 3.1159, viscosityUPaS: 19.927, conductivityWMK: 0.15591 },
    { pressureMPa: 0.03, densityKgM3: 0.048133, cvJGK: 3.1160, viscosityUPaS: 19.927, conductivityWMK: 0.15592 },
    { pressureMPa: 0.04, densityKgM3: 0.064175, cvJGK: 3.1160, viscosityUPaS: 19.928, conductivityWMK: 0.15593 },
    { pressureMPa: 0.05, densityKgM3: 0.080215, cvJGK: 3.1160, viscosityUPaS: 19.928, conductivityWMK: 0.15593 },
    { pressureMPa: 0.06, densityKgM3: 0.096253, cvJGK: 3.1160, viscosityUPaS: 19.928, conductivityWMK: 0.15594 },
    { pressureMPa: 0.07, densityKgM3: 0.11229, cvJGK: 3.1161, viscosityUPaS: 19.929, conductivityWMK: 0.15595 },
    { pressureMPa: 0.08, densityKgM3: 0.12833, cvJGK: 3.1161, viscosityUPaS: 19.929, conductivityWMK: 0.15596 },
    { pressureMPa: 0.09, densityKgM3: 0.14436, cvJGK: 3.1161, viscosityUPaS: 19.929, conductivityWMK: 0.15597 },
    { pressureMPa: 0.1, densityKgM3: 0.16039, cvJGK: 3.1161, viscosityUPaS: 19.930, conductivityWMK: 0.15597 },
    { pressureMPa: 0.2, densityKgM3: 0.32063, cvJGK: 3.1164, viscosityUPaS: 19.933, conductivityWMK: 0.15605 },
    { pressureMPa: 0.3, densityKgM3: 0.48072, cvJGK: 3.1166, viscosityUPaS: 19.937, conductivityWMK: 0.15613 },
    { pressureMPa: 0.4, densityKgM3: 0.64065, cvJGK: 3.1169, viscosityUPaS: 19.940, conductivityWMK: 0.15620 },
    { pressureMPa: 0.5, densityKgM3: 0.80044, cvJGK: 3.1171, viscosityUPaS: 19.944, conductivityWMK: 0.15628 },
    { pressureMPa: 0.6, densityKgM3: 0.96007, cvJGK: 3.1174, viscosityUPaS: 19.947, conductivityWMK: 0.15635 },
    { pressureMPa: 0.7, densityKgM3: 1.1196, cvJGK: 3.1176, viscosityUPaS: 19.951, conductivityWMK: 0.15643 },
    { pressureMPa: 0.8, densityKgM3: 1.2789, cvJGK: 3.1178, viscosityUPaS: 19.954, conductivityWMK: 0.15650 },
    { pressureMPa: 0.9, densityKgM3: 1.4381, cvJGK: 3.1181, viscosityUPaS: 19.957, conductivityWMK: 0.15657 },
    { pressureMPa: 1.0, densityKgM3: 1.5971, cvJGK: 3.1183, viscosityUPaS: 19.961, conductivityWMK: 0.15664 },
    { pressureMPa: 2.0, densityKgM3: 3.1792, cvJGK: 3.1208, viscosityUPaS: 19.995, conductivityWMK: 0.15735 },
    { pressureMPa: 3.0, densityKgM3: 4.7467, cvJGK: 3.1232, viscosityUPaS: 20.029, conductivityWMK: 0.15803 },
    { pressureMPa: 4.0, densityKgM3: 6.2997, cvJGK: 3.1256, viscosityUPaS: 20.062, conductivityWMK: 0.15868 },
    { pressureMPa: 5.0, densityKgM3: 7.8385, cvJGK: 3.1280, viscosityUPaS: 20.095, conductivityWMK: 0.15931 },
    { pressureMPa: 6.0, densityKgM3: 9.3633, cvJGK: 3.1304, viscosityUPaS: 20.128, conductivityWMK: 0.15992 },
    { pressureMPa: 7.0, densityKgM3: 10.874, cvJGK: 3.1327, viscosityUPaS: 20.160, conductivityWMK: 0.16052 },
    { pressureMPa: 8.0, densityKgM3: 12.372, cvJGK: 3.1351, viscosityUPaS: 20.192, conductivityWMK: 0.16111 },
    { pressureMPa: 9.0, densityKgM3: 13.856, cvJGK: 3.1375, viscosityUPaS: 20.224, conductivityWMK: 0.16169 },
    { pressureMPa: 10.0, densityKgM3: 15.328, cvJGK: 3.1398, viscosityUPaS: 20.255, conductivityWMK: 0.16226 },
  ],
  N2: [
    { pressureMPa: 0.001, densityKgM3: 0.011231, cvJGK: 0.74292, viscosityUPaS: 17.877, conductivityWMK: 0.025936 },
    { pressureMPa: 0.002, densityKgM3: 0.022462, cvJGK: 0.74292, viscosityUPaS: 17.877, conductivityWMK: 0.025937 },
    { pressureMPa: 0.003, densityKgM3: 0.033692, cvJGK: 0.74292, viscosityUPaS: 17.877, conductivityWMK: 0.025937 },
    { pressureMPa: 0.004, densityKgM3: 0.044923, cvJGK: 0.74293, viscosityUPaS: 17.878, conductivityWMK: 0.025937 },
    { pressureMPa: 0.005, densityKgM3: 0.056154, cvJGK: 0.74293, viscosityUPaS: 17.878, conductivityWMK: 0.025938 },
    { pressureMPa: 0.006, densityKgM3: 0.067385, cvJGK: 0.74293, viscosityUPaS: 17.878, conductivityWMK: 0.025938 },
    { pressureMPa: 0.007, densityKgM3: 0.078616, cvJGK: 0.74293, viscosityUPaS: 17.878, conductivityWMK: 0.025938 },
    { pressureMPa: 0.008, densityKgM3: 0.089847, cvJGK: 0.74294, viscosityUPaS: 17.878, conductivityWMK: 0.025939 },
    { pressureMPa: 0.009, densityKgM3: 0.10108, cvJGK: 0.74294, viscosityUPaS: 17.878, conductivityWMK: 0.025939 },
    { pressureMPa: 0.01, densityKgM3: 0.11231, cvJGK: 0.74294, viscosityUPaS: 17.878, conductivityWMK: 0.025939 },
    { pressureMPa: 0.02, densityKgM3: 0.22462, cvJGK: 0.74297, viscosityUPaS: 17.880, conductivityWMK: 0.025942 },
    { pressureMPa: 0.03, densityKgM3: 0.33694, cvJGK: 0.74299, viscosityUPaS: 17.881, conductivityWMK: 0.025946 },
    { pressureMPa: 0.04, densityKgM3: 0.44926, cvJGK: 0.74301, viscosityUPaS: 17.882, conductivityWMK: 0.025949 },
    { pressureMPa: 0.05, densityKgM3: 0.56159, cvJGK: 0.74304, viscosityUPaS: 17.883, conductivityWMK: 0.025952 },
    { pressureMPa: 0.06, densityKgM3: 0.67392, cvJGK: 0.74306, viscosityUPaS: 17.885, conductivityWMK: 0.025955 },
    { pressureMPa: 0.07, densityKgM3: 0.78625, cvJGK: 0.74309, viscosityUPaS: 17.886, conductivityWMK: 0.025959 },
    { pressureMPa: 0.08, densityKgM3: 0.89859, cvJGK: 0.74311, viscosityUPaS: 17.887, conductivityWMK: 0.025962 },
    { pressureMPa: 0.09, densityKgM3: 1.0109, cvJGK: 0.74314, viscosityUPaS: 17.889, conductivityWMK: 0.025965 },
    { pressureMPa: 0.1, densityKgM3: 1.1233, cvJGK: 0.74316, viscosityUPaS: 17.890, conductivityWMK: 0.025968 },
    { pressureMPa: 0.2, densityKgM3: 2.2470, cvJGK: 0.74341, viscosityUPaS: 17.903, conductivityWMK: 0.026001 },
    { pressureMPa: 0.3, densityKgM3: 3.3710, cvJGK: 0.74366, viscosityUPaS: 17.916, conductivityWMK: 0.026035 },
    { pressureMPa: 0.4, densityKgM3: 4.4954, cvJGK: 0.74391, viscosityUPaS: 17.930, conductivityWMK: 0.026069 },
    { pressureMPa: 0.5, densityKgM3: 5.6202, cvJGK: 0.74415, viscosityUPaS: 17.943, conductivityWMK: 0.026104 },
    { pressureMPa: 0.6, densityKgM3: 6.7453, cvJGK: 0.74440, viscosityUPaS: 17.957, conductivityWMK: 0.026140 },
    { pressureMPa: 0.7, densityKgM3: 7.8707, cvJGK: 0.74465, viscosityUPaS: 17.971, conductivityWMK: 0.026177 },
    { pressureMPa: 0.8, densityKgM3: 8.9965, cvJGK: 0.74489, viscosityUPaS: 17.985, conductivityWMK: 0.026214 },
    { pressureMPa: 0.9, densityKgM3: 10.122, cvJGK: 0.74514, viscosityUPaS: 17.999, conductivityWMK: 0.026252 },
    { pressureMPa: 1.0, densityKgM3: 11.249, cvJGK: 0.74538, viscosityUPaS: 18.013, conductivityWMK: 0.026291 },
    { pressureMPa: 2.0, densityKgM3: 22.523, cvJGK: 0.74779, viscosityUPaS: 18.166, conductivityWMK: 0.026709 },
    { pressureMPa: 3.0, densityKgM3: 33.808, cvJGK: 0.75014, viscosityUPaS: 18.336, conductivityWMK: 0.027177 },
    { pressureMPa: 4.0, densityKgM3: 45.087, cvJGK: 0.75243, viscosityUPaS: 18.523, conductivityWMK: 0.027685 },
    { pressureMPa: 5.0, densityKgM3: 56.344, cvJGK: 0.75466, viscosityUPaS: 18.726, conductivityWMK: 0.028222 },
    { pressureMPa: 6.0, densityKgM3: 67.563, cvJGK: 0.75682, viscosityUPaS: 18.944, conductivityWMK: 0.028780 },
    { pressureMPa: 7.0, densityKgM3: 78.726, cvJGK: 0.75892, viscosityUPaS: 19.178, conductivityWMK: 0.029355 },
    { pressureMPa: 8.0, densityKgM3: 89.818, cvJGK: 0.76097, viscosityUPaS: 19.426, conductivityWMK: 0.029942 },
    { pressureMPa: 9.0, densityKgM3: 100.82, cvJGK: 0.76294, viscosityUPaS: 19.687, conductivityWMK: 0.030538 },
    { pressureMPa: 10.0, densityKgM3: 111.73, cvJGK: 0.76486, viscosityUPaS: 19.961, conductivityWMK: 0.031141 },
  ],
  Ar: [
    { pressureMPa: 0.001, densityKgM3: 0.016015, cvJGK: 0.31220, viscosityUPaS: 22.724, conductivityWMK: 0.017805 },
    { pressureMPa: 0.002, densityKgM3: 0.032031, cvJGK: 0.31220, viscosityUPaS: 22.724, conductivityWMK: 0.017805 },
    { pressureMPa: 0.003, densityKgM3: 0.048047, cvJGK: 0.31221, viscosityUPaS: 22.725, conductivityWMK: 0.017805 },
    { pressureMPa: 0.004, densityKgM3: 0.064063, cvJGK: 0.31221, viscosityUPaS: 22.725, conductivityWMK: 0.017806 },
    { pressureMPa: 0.005, densityKgM3: 0.080079, cvJGK: 0.31221, viscosityUPaS: 22.725, conductivityWMK: 0.017806 },
    { pressureMPa: 0.006, densityKgM3: 0.096096, cvJGK: 0.31221, viscosityUPaS: 22.725, conductivityWMK: 0.017806 },
    { pressureMPa: 0.007, densityKgM3: 0.11211, cvJGK: 0.31221, viscosityUPaS: 22.725, conductivityWMK: 0.017807 },
    { pressureMPa: 0.008, densityKgM3: 0.12813, cvJGK: 0.31221, viscosityUPaS: 22.725, conductivityWMK: 0.017807 },
    { pressureMPa: 0.009, densityKgM3: 0.14415, cvJGK: 0.31222, viscosityUPaS: 22.726, conductivityWMK: 0.017807 },
    { pressureMPa: 0.01, densityKgM3: 0.16016, cvJGK: 0.31222, viscosityUPaS: 22.726, conductivityWMK: 0.017807 },
    { pressureMPa: 0.02, densityKgM3: 0.32035, cvJGK: 0.31224, viscosityUPaS: 22.727, conductivityWMK: 0.017811 },
    { pressureMPa: 0.03, densityKgM3: 0.48055, cvJGK: 0.31225, viscosityUPaS: 22.729, conductivityWMK: 0.017814 },
    { pressureMPa: 0.04, densityKgM3: 0.64077, cvJGK: 0.31227, viscosityUPaS: 22.731, conductivityWMK: 0.017817 },
    { pressureMPa: 0.05, densityKgM3: 0.80101, cvJGK: 0.31229, viscosityUPaS: 22.732, conductivityWMK: 0.017821 },
    { pressureMPa: 0.06, densityKgM3: 0.96127, cvJGK: 0.31231, viscosityUPaS: 22.734, conductivityWMK: 0.017824 },
    { pressureMPa: 0.07, densityKgM3: 1.1216, cvJGK: 0.31233, viscosityUPaS: 22.736, conductivityWMK: 0.017827 },
    { pressureMPa: 0.08, densityKgM3: 1.2819, cvJGK: 0.31235, viscosityUPaS: 22.737, conductivityWMK: 0.017830 },
    { pressureMPa: 0.09, densityKgM3: 1.4422, cvJGK: 0.31236, viscosityUPaS: 22.739, conductivityWMK: 0.017834 },
    { pressureMPa: 0.1, densityKgM3: 1.6025, cvJGK: 0.31238, viscosityUPaS: 22.741, conductivityWMK: 0.017837 },
    { pressureMPa: 0.2, densityKgM3: 3.2070, cvJGK: 0.31257, viscosityUPaS: 22.758, conductivityWMK: 0.017870 },
    { pressureMPa: 0.3, densityKgM3: 4.8133, cvJGK: 0.31275, viscosityUPaS: 22.775, conductivityWMK: 0.017903 },
    { pressureMPa: 0.4, densityKgM3: 6.4216, cvJGK: 0.31293, viscosityUPaS: 22.792, conductivityWMK: 0.017937 },
    { pressureMPa: 0.5, densityKgM3: 8.0319, cvJGK: 0.31311, viscosityUPaS: 22.810, conductivityWMK: 0.017970 },
    { pressureMPa: 0.6, densityKgM3: 9.6440, cvJGK: 0.31330, viscosityUPaS: 22.827, conductivityWMK: 0.018004 },
    { pressureMPa: 0.7, densityKgM3: 11.258, cvJGK: 0.31348, viscosityUPaS: 22.845, conductivityWMK: 0.018038 },
    { pressureMPa: 0.8, densityKgM3: 12.874, cvJGK: 0.31366, viscosityUPaS: 22.864, conductivityWMK: 0.018072 },
    { pressureMPa: 0.9, densityKgM3: 14.492, cvJGK: 0.31384, viscosityUPaS: 22.882, conductivityWMK: 0.018107 },
    { pressureMPa: 1.0, densityKgM3: 16.111, cvJGK: 0.31402, viscosityUPaS: 22.901, conductivityWMK: 0.018142 },
    { pressureMPa: 2.0, densityKgM3: 32.407, cvJGK: 0.31582, viscosityUPaS: 23.102, conductivityWMK: 0.018502 },
    { pressureMPa: 3.0, densityKgM3: 48.876, cvJGK: 0.31759, viscosityUPaS: 23.326, conductivityWMK: 0.018885 },
    { pressureMPa: 4.0, densityKgM3: 65.504, cvJGK: 0.31934, viscosityUPaS: 23.576, conductivityWMK: 0.019292 },
    { pressureMPa: 5.0, densityKgM3: 82.275, cvJGK: 0.32105, viscosityUPaS: 23.850, conductivityWMK: 0.019721 },
    { pressureMPa: 6.0, densityKgM3: 99.172, cvJGK: 0.32273, viscosityUPaS: 24.149, conductivityWMK: 0.020174 },
    { pressureMPa: 7.0, densityKgM3: 116.18, cvJGK: 0.32437, viscosityUPaS: 24.473, conductivityWMK: 0.020648 },
    { pressureMPa: 8.0, densityKgM3: 133.26, cvJGK: 0.32597, viscosityUPaS: 24.820, conductivityWMK: 0.021143 },
    { pressureMPa: 9.0, densityKgM3: 150.41, cvJGK: 0.32753, viscosityUPaS: 25.191, conductivityWMK: 0.021658 },
    { pressureMPa: 10.0, densityKgM3: 167.60, cvJGK: 0.32905, viscosityUPaS: 25.583, conductivityWMK: 0.022192 },
  ],
};
