import { describe, expect, it } from 'vitest';
import {
  K_B,
  entropy,
  exactLogFactorial,
  extensivityCheck,
  gaussianMultiplicityFraction,
  logGamma,
  logMultiplicity,
  logMultiplicityArray,
  logRelativeToPeak,
  mixingEntropyPerObject,
  multiplicity,
  peakRelativeWidth,
  probability,
  runTwoBox,
  sampleTwoBox,
  stirlingLogFactorial,
  stirlingPeakLogMultiplicity,
  twoSubsystemChange,
} from '../../src/physics/multiplicity';
import { uniform } from '../../src/physics/kinetics';

function exactBinomial(n: number, k: number): number {
  const m = Math.min(k, n - k);
  let res = 1;
  for (let i = 1; i <= m; i++) {
    res = (res * (n - m + i)) / i;
  }
  return Math.round(res);
}

describe('logGamma and small-N combinatorics', () => {
  it('matches exact factorials and half-integer Gamma values', () => {
    expect(logGamma(1)).toBeCloseTo(0, 13);
    expect(logGamma(2)).toBeCloseTo(0, 13);
    expect(logGamma(6)).toBeCloseTo(Math.log(120), 13);
    expect(logGamma(0.5)).toBeCloseTo(Math.log(Math.sqrt(Math.PI)), 13);
    expect(logGamma(11)).toBeCloseTo(Math.log(3628800), 12);
  });

  it('matches exact binomial coefficients for N = 1, 2, 10, 25 and sums to 2^N', () => {
    for (const N of [1, 2, 10, 25]) {
      let sum = 0;
      for (let k = 0; k <= N; k++) {
        const exact = exactBinomial(N, k);
        const got = multiplicity(N, k);
        expect(got).toBeCloseTo(exact, Math.max(0, 10 - Math.floor(Math.log10(exact + 1))));
        expect(Math.abs(got - exact) / exact).toBeLessThan(1e-12);
        sum += got;
      }
      expect(sum).toBeCloseTo(2 ** N, 0);
      expect(Math.abs(sum - 2 ** N) / 2 ** N).toBeLessThan(1e-12);
    }
    expect(multiplicity(10, 0)).toBe(1);
    expect(multiplicity(10, 5)).toBeCloseTo(252, 10);
    expect(probability(10, 5)).toBeCloseTo(252 / 1024, 12);
  });

  it('vectorised logMultiplicityArray matches scalar logMultiplicity', () => {
    const counts = [0, 1, 5, 25, 50, 75, 100];
    const arr = logMultiplicityArray(100, counts);
    counts.forEach((k, i) => {
      expect(arr[i]).toBeCloseTo(logMultiplicity(100, k), 12);
    });
  });

  it('places the unique peak of Ω(100, n) at n = 50 and is symmetric', () => {
    let bestN = -1;
    let bestLn = -Infinity;
    for (let k = 0; k <= 100; k++) {
      const v = logMultiplicity(100, k);
      expect(v).toBeCloseTo(logMultiplicity(100, 100 - k), 12);
      if (v > bestLn) {
        bestLn = v;
        bestN = k;
      }
    }
    expect(bestN).toBe(50);
  });
});

describe('Gaussian approximation and peak relative width', () => {
  it('matches exact Ω(4000, n)/2^4000 to better than 1% pointwise within [1850, 2150] and < 1e-4 of peak across [1700, 2300]', () => {
    const N = 4000;
    const peak = probability(N, N / 2);
    const nearCounts: number[] = [];
    for (let k = 1850; k <= 2150; k += 10) nearCounts.push(k);
    const nearGauss = gaussianMultiplicityFraction(N, nearCounts);
    for (let i = 0; i < nearCounts.length; i++) {
      const exact = probability(N, nearCounts[i]);
      expect(Math.abs(nearGauss[i] - exact) / exact).toBeLessThan(0.01);
    }
    const wideCounts: number[] = [];
    for (let k = 1700; k <= 2300; k += 10) wideCounts.push(k);
    const wideGauss = gaussianMultiplicityFraction(N, wideCounts);
    for (let i = 0; i < wideCounts.length; i++) {
      const exact = probability(N, wideCounts[i]);
      expect(Math.abs(wideGauss[i] - exact) / peak).toBeLessThan(1e-4);
    }
    // Far tail (n = 1700, 9.49σ): quartic correction gives ~17.2% pointwise relative error
    const tailExact = probability(N, 1700);
    const tailGauss = gaussianMultiplicityFraction(N, [1700])[0];
    expect(Math.abs(tailGauss - tailExact) / tailExact).toBeCloseTo(0.1723, 3);
  });

  it('follows the exact N^(-1/2) relative width scaling', () => {
    expect(peakRelativeWidth(100)).toBeCloseTo(0.1, 14);
    expect(peakRelativeWidth(1_000_000)).toBeCloseTo(0.001, 14);
    expect(peakRelativeWidth(4 * 250)).toBeCloseTo(0.5 * peakRelativeWidth(250), 14);
  });

  it('reproduces the 10% off-peak suppression at N = 100 and N = 10,000', () => {
    const r100 = Math.exp(logRelativeToPeak(100, 60));
    expect(r100).toBeCloseTo(0.1362, 4);

    const log10r10k = logRelativeToPeak(10000, 6000) / Math.LN10;
    // Exact: ln(Ω(10000,6000)/Ω(10000,5000)) ≈ -201.335 => ~3.643e-88
    expect(log10r10k).toBeCloseTo(-87.439, 2);
    expect(Math.exp(logRelativeToPeak(10000, 6000)) / 1e-88).toBeCloseTo(3.643, 2);
  });
});

describe('Boltzmann entropy, isotope crystal, Stirling and extensivity', () => {
  it('computes the N = 1000 isotope-mixing crystal entropy accurately', () => {
    expect(entropy(1000, 0)).toBe(0);
    expect(entropy(1000, 1000)).toBe(0);
    const lnW = logMultiplicity(1000, 500);
    expect(lnW).toBeCloseTo(689.467, 3);
    expect(multiplicity(1000, 500)).toBeCloseTo(2.70288e299, -295);
    expect(entropy(1000, 500)).toBeCloseTo(K_B * lnW, 34);
    expect(entropy(1000, 500)).toBeCloseTo(9.519e-21, 24);
  });

  it('verifies Stirling two-term error grows slowly while three-term stays under 1.01/(12N)', () => {
    for (const N of [10, 100, 1000, 10000]) {
      const exact = exactLogFactorial(N);
      const s0 = stirlingLogFactorial(N, 0);
      const s1 = stirlingLogFactorial(N, 1);
      const s2 = stirlingLogFactorial(N, 2);
      const err0 = exact - s0;
      const err1 = exact - s1;
      expect(err0).toBeGreaterThan(0.5 * Math.log(2 * Math.PI * N));
      expect(err1).toBeGreaterThan(0);
      expect(err1).toBeLessThan(1.01 / (12 * N));
      expect(Math.abs(exact - s2)).toBeLessThan(Math.max(1 / (300 * N ** 3), 1e-10));
    }
    expect(exactLogFactorial(10) - stirlingLogFactorial(10, 0)).toBeCloseTo(2.0785, 3);
    expect(exactLogFactorial(10000) - stirlingLogFactorial(10000, 0)).toBeCloseTo(5.5241, 3);
  });

  it('verifies peak Stirling formula and finite-N extensivity discrepancy', () => {
    for (const N of [200, 2000, 20000, 200000]) {
      expect(Math.abs(logMultiplicity(N, N / 2) - stirlingPeakLogMultiplicity(N))).toBeLessThan(
        1 / N,
      );
    }
    const c200 = extensivityCheck(200);
    const c2k = extensivityCheck(2000);
    const c20k = extensivityCheck(20000);
    const c200k = extensivityCheck(200000);
    expect(c200.relativeDiscrepancy).toBeCloseTo(0.00923, 5);
    expect(c2k.relativeDiscrepancy).toBeCloseTo(0.00133, 5);
    expect(c20k.relativeDiscrepancy).toBeCloseTo(0.000174, 6);
    expect(c200k.relativeDiscrepancy).toBeCloseTo(0.0000216, 7);
  });

  it('computes the coupled two-subsystem entropy changes (N=300 and N=200)', () => {
    const adv = twoSubsystemChange(300, 150, 145, 300, 280, 150);
    expect(adv.lnA0).toBeCloseTo(204.866, 3);
    expect(adv.lnA1).toBeCloseTo(204.699, 3);
    expect(adv.lnB0).toBeCloseTo(71.093, 3);
    expect(adv.deltaSAOverKb).toBeCloseTo(-0.166, 3);
    expect(adv.deltaSBOverKb).toBeCloseTo(133.773, 3);
    expect(adv.deltaSTotOverKb).toBeCloseTo(133.607, 3);

    const p5 = twoSubsystemChange(200, 100, 96, 200, 180, 100);
    expect(p5.deltaSAOverKb).toBeLessThan(0);
    expect(p5.deltaSTotOverKb).toBeGreaterThan(0);
  });

  it('computes mixing entropy per object accurately', () => {
    expect(mixingEntropyPerObject(0)).toBe(0);
    expect(mixingEntropyPerObject(1)).toBe(0);
    expect(mixingEntropyPerObject(0.5)).toBeCloseTo(Math.LN2, 14);
    expect(mixingEntropyPerObject(0.25)).toBeCloseTo(
      -(0.25 * Math.log(0.25) + 0.75 * Math.log(0.75)),
      14,
    );
  });
});

describe('Ehrenfest two-box urn simulation', () => {
  it('converges from all-in-one-box to the even split and stays within Gaussian spread', () => {
    const res = runTwoBox(400, 40000, 42);
    expect(res.occupancy.length).toBe(40000);
    expect(res.firstHitStep).toBeGreaterThan(0);
    expect(res.firstHitStep).toBeLessThan(1500);
    expect(Math.abs(res.lateMeanFrac - 0.5)).toBeLessThan(0.02);
    // Theoretical σ/N = 1/(2√400) = 0.025
    expect(res.lateStdFrac).toBeGreaterThan(0.015);
    expect(res.lateStdFrac).toBeLessThan(0.04);
  });

  it('is deterministic for a fixed seed and validates inputs', () => {
    const a = sampleTwoBox(50, 200, uniform(7));
    const b = sampleTwoBox(50, 200, uniform(7));
    expect(Array.from(a)).toEqual(Array.from(b));
    expect(() => logMultiplicity(-1, 0)).toThrow(RangeError);
    expect(() => logMultiplicity(10, 11)).toThrow(RangeError);
    expect(() => stirlingLogFactorial(0)).toThrow(RangeError);
    expect(() => peakRelativeWidth(0)).toThrow(RangeError);
  });
});
