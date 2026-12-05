/**
 * Lesson 16.1 in both languages: page metadata and landmarks (6 worked examples, prediction, lab
 * notebook, workbook link), both live figures draw and every step runs without horizontal overflow,
 * BlackbodyDualPeak verifies Sun dual peaks, tungsten preset shift, and the COBE/FIRAS CMB fit,
 * SolidsHeatCapacity verifies NIST silver fit, diamond quantum suppression, and mode freeze-out,
 * the prediction loop, a graded numeric question, and a rendered page that matches its translation
 * part for part.
 */

import { expect, test, type Locator, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { freezeSteps, hydrated, inked, overflow, progress, walkSteps } from './helpers';

const LANGS = [
  { lang: 'en', dir: 'ltr', other: 'he', correct: 'Correct!', commit: 'This is my prediction' },
  { lang: 'he', dir: 'rtl', other: 'en', correct: 'נכון!', commit: 'זה החיזוי שלי' },
] as const;

const STEPS = (readFileSync('src/content/lessons/en/ch16/16-1-radiation-solids.mdx', 'utf8').match(/<Step\b/g) ?? []).length;

const SUP_MAP: Record<string, string> = {
  '⁻': '-',
  '⁰': '0',
  '¹': '1',
  '²': '2',
  '³': '3',
  '⁴': '4',
  '⁵': '5',
  '⁶': '6',
  '⁷': '7',
  '⁸': '8',
  '⁹': '9',
};

const errorsOf = (page: Page) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  return errors;
};

/**
 * Parse the leading numeric value from a readout string, stripping directional isolates,
 * unicode minus, leading plus, Bagrut scientific notation (a·10ⁿ), and trailing units.
 */
const num = (t: string): number => {
  const s = t
    .replace(/[\u2066-\u2069\u200e\u200f]/g, '')
    .trim()
    .replaceAll('−', '-')
    .replace(/^\+/, '');
  const sciMatch = s.match(/^(-?\d+(?:\.\d+)?)·10([⁻⁰¹²³⁴⁵⁶⁷⁸⁹]+)/);
  if (sciMatch) {
    const exp = Number([...sciMatch[2]].map((c) => SUP_MAP[c] ?? c).join(''));
    return Number(sciMatch[1]) * 10 ** exp;
  }
  const plainMatch = s.match(/^-?\d+(?:\.\d+)?/);
  return plainMatch ? Number(plainMatch[0]) : Number.NaN;
};

/** Parse a wavelength readout (nm, μm, or mm) into nanometres. */
const wavelengthNm = (t: string): number => {
  const v = num(t);
  if (t.includes('mm')) return v * 1e6;
  if (t.includes('μm') || t.includes('µm')) return v * 1e3;
  return v;
};

const readoutText = async (fig: Locator, name: string) =>
  (await fig.locator(`[data-readout="${name}"]`).textContent()) ?? '';

const readoutNum = async (fig: Locator, name: string) => num(await readoutText(fig, name));

/** Open the lesson with steps frozen and the figure reset to its base props. */
const open = async (page: Page, lang: string, id: string) => {
  await page.goto(`/${lang}/lessons/16-1/`);
  const fig = page.locator(`#${id}`);
  await fig.scrollIntoViewIfNeeded();
  await hydrated(fig.locator('canvas'));
  await freezeSteps(page);
  await fig.locator('.sim-tools .tool').first().click();
  return fig;
};

for (const L of LANGS) {
  test.describe(`lesson 16.1 (${L.lang})`, () => {
    test('is in its language and direction, links to its translation, and has all lesson landmarks', async ({ page }) => {
      await page.goto(`/${L.lang}/lessons/16-1/`);
      await expect(page.locator('html')).toHaveAttribute('lang', L.lang);
      await expect(page.locator('html')).toHaveAttribute('dir', L.dir);
      await expect(page.locator('.lang-switch')).toHaveAttribute('href', `/${L.other}/lessons/16-1/`);
      await expect(page.locator('[data-block="example"]')).toHaveCount(6);
      await expect(page.locator('[data-predict-id="pred-16-1"]')).toHaveCount(1);
      await expect(page.locator('[data-lab="16-radiation-solids"] a')).toHaveAttribute(
        'href',
        new RegExp(`path=${L.lang}/labs/16-radiation-solids\\.ipynb$`),
      );
      await expect(page.locator('.lesson-workbook a')).toHaveAttribute('href', `/${L.lang}/workbook/16-1/`);
    });

    test('both figures draw, every step runs, and nothing scrolls sideways', async ({ page }) => {
      const errors = errorsOf(page);
      await page.goto(`/${L.lang}/lessons/16-1/`);
      for (const fig of ['#fig-16-1a', '#fig-16-1b']) {
        const canvas = page.locator(`${fig} canvas`).first();
        await canvas.scrollIntoViewIfNeeded();
        await hydrated(canvas);
        await expect.poll(() => inked(canvas)).toBeGreaterThan(200);
      }
      expect(await walkSteps(page)).toBe(STEPS);
      expect(await overflow(page)).toBe(0);
      expect(errors).toEqual([]);
    });

    test('blackbody figure: Sun dual peaks, tungsten preset shift, and COBE/FIRAS CMB fit', async ({ page }) => {
      const fig = await open(page, L.lang, 'fig-16-1a');

      // Default spectrum mode at Sun (5772 K)
      await expect(fig.locator('[data-mode="spectrum"]')).toHaveAttribute('aria-pressed', 'true');
      expect(await readoutNum(fig, 'peak-ratio')).toBeCloseTo(0.568, 3);
      const sunLamNm = wavelengthNm(await readoutText(fig, 'peak-lam'));
      expect(Math.abs(sunLamNm - 502)).toBeLessThanOrEqual(2);
      const sunNuTHz = await readoutNum(fig, 'peak-nu');
      expect(Math.abs(sunNuTHz - 339)).toBeLessThanOrEqual(2);
      const sunVis = await readoutNum(fig, 'vis-frac');
      expect(Math.abs(sunVis - 43.8)).toBeLessThan(0.5);

      // Clicking Tungsten preset (2800 K) drops visible fraction to ~8.2% and shifts λ_max past 1000 nm (1.03 μm)
      const tungsten = fig.locator('[data-preset="tungsten"]');
      await tungsten.click();
      await expect(tungsten).toHaveAttribute('aria-pressed', 'true');
      await expect.poll(async () => Math.abs((await readoutNum(fig, 'vis-frac')) - 8.2)).toBeLessThan(0.5);
      const tungstenLamNm = wavelengthNm(await readoutText(fig, 'peak-lam'));
      expect(tungstenLamNm).toBeGreaterThan(1000);
      expect(Math.abs(tungstenLamNm - 1030)).toBeLessThan(20);
      expect(await readoutNum(fig, 'peak-ratio')).toBeCloseTo(0.568, 3);

      // Switch to COBE/FIRAS CMB mode
      const cmbBtn = fig.locator('[data-mode="cmb"]');
      await cmbBtn.click();
      await expect(cmbBtn).toHaveAttribute('aria-pressed', 'true');
      await expect.poll(async () => await readoutNum(fig, 'cmb-temp')).toBeCloseTo(2.725, 3);

      const chi2Best = await readoutNum(fig, 'cmb-chi2');
      expect(chi2Best).toBeGreaterThan(0.5);
      expect(chi2Best).toBeLessThan(1.5);
      expect(chi2Best).toBeCloseTo(1.07, 1);
      expect(Math.abs((await readoutNum(fig, 'cmb-peak-nu')) - 160.2)).toBeLessThan(0.5);
      expect(await readoutNum(fig, 'cmb-peak-lam')).toBeCloseTo(1.063, 2);

      // Shifting T_CMB away raises reduced χ² sharply, and snapping restores the best fit
      await fig.locator('[data-control="cmb-temp"]').fill('2.78');
      await expect.poll(async () => await readoutNum(fig, 'cmb-temp')).toBeCloseTo(2.78, 3);
      const chi2Shifted = await readoutNum(fig, 'cmb-chi2');
      expect(chi2Shifted).toBeGreaterThan(1000);

      await fig.locator('[data-action="snap-cmb"]').click();
      await expect.poll(async () => await readoutNum(fig, 'cmb-temp')).toBeCloseTo(2.725, 3);
      const chi2Restored = await readoutNum(fig, 'cmb-chi2');
      expect(chi2Restored).toBeLessThan(1.5);
      expect(chi2Restored).toBeCloseTo(chi2Best, 2);
    });

    test('solids figure: silver fit, diamond quantum suppression, and mode freeze-out', async ({ page }) => {
      const fig = await open(page, L.lang, 'fig-16-1b');

      // Default models mode at Silver fit (thetaD = 218 K, thetaE = 160 K)
      await expect(fig.locator('[data-mode="models"]')).toHaveAttribute('aria-pressed', 'true');
      const debyeRms = await readoutNum(fig, 'debye-rms');
      const einsteinRms = await readoutNum(fig, 'einstein-rms');
      const c300Silver = await readoutNum(fig, 'c-at-300k');
      expect(debyeRms).toBeGreaterThan(0);
      expect(debyeRms).toBeLessThan(10);
      expect(einsteinRms).toBeGreaterThan(25);
      expect(c300Silver).toBeGreaterThan(23);
      expect(c300Silver).toBeLessThan(25.5);

      // Clicking Diamond preset drops C(300 K) well below 10 J/(mol·K)
      const diamond = fig.locator('[data-preset="diamond"]');
      await diamond.click();
      await expect(diamond).toHaveAttribute('aria-pressed', 'true');
      await expect.poll(async () => await readoutNum(fig, 'c-at-300k')).toBeLessThan(10);
      const c300Diamond = await readoutNum(fig, 'c-at-300k');
      expect(c300Diamond).toBeGreaterThan(2);
      expect(c300Diamond).toBeLessThan(10);

      // Switch to quantum mode freeze-out view
      const modesBtn = fig.locator('[data-mode="modes"]');
      await modesBtn.click();
      await expect(modesBtn).toHaveAttribute('aria-pressed', 'true');
      for (const key of ['mode-x', 'debye-c', 'einstein-c', 'dp-frac']) {
        await expect(fig.locator(`[data-readout="${key}"]`)).toBeVisible();
      }

      const dpFracBefore = await readoutNum(fig, 'dp-frac');
      const debyeCBefore = await readoutNum(fig, 'debye-c');
      expect(Math.abs(dpFracBefore - debyeCBefore * 100)).toBeLessThan(0.2);

      // Raising T/θ_D unlocks more modes and pushes dp-frac toward Dulong–Petit
      await fig.locator('[data-control="t-ratio"]').fill('1.2');
      await expect.poll(async () => await readoutNum(fig, 'mode-x')).toBeCloseTo(1 / 1.2, 2);
      const dpFracAfter = await readoutNum(fig, 'dp-frac');
      expect(dpFracAfter).toBeGreaterThan(dpFracBefore + 15);
      expect(dpFracAfter).toBeLessThanOrEqual(100);
    });

    test('a prediction opens its flap and comes back in the summary', async ({ page }) => {
      await page.goto(`/${L.lang}/lessons/16-1/`);
      const predict = page.locator('[data-predict-id="pred-16-1"]');
      await predict.scrollIntoViewIfNeeded();
      await hydrated(predict);
      await predict.locator('.q-choice').nth(3).click();
      await predict.getByRole('button', { name: L.commit }).click();
      await expect(predict).toHaveClass(/is-open/);
      expect((await progress(page)).predictions['pred-16-1'].choice).toBe('3');
      const summary = page.locator('[data-block="summary"]');
      await summary.locator('.revisit').scrollIntoViewIfNeeded();
      await expect(summary.locator('.revisit.right')).toBeVisible();
    });

    test('a numeric question grades in the page language', async ({ page }) => {
      await page.goto(`/${L.lang}/lessons/16-1/`);
      const card = page.locator('[data-qid="Q-16.1-oven-power-factor"]');
      await card.scrollIntoViewIfNeeded();
      await hydrated(card);
      await card.locator('input').fill('16');
      await card.locator('.q-actions .btn.primary').click();
      await expect(card.locator('.q-verdict')).toHaveText(L.correct);
    });
  });
}

test('the two languages render lesson 16.1 the same, part for part', async ({ page }) => {
  const shape = async (lang: string) => {
    await page.goto(`/${lang}/lessons/16-1/`);
    return page.evaluate(() => ({
      spreads: document.querySelectorAll('.spread').length,
      blocks: [...document.querySelectorAll('[data-block]')].map((b) => (b as HTMLElement).dataset.block),
      steps: [...document.querySelectorAll<HTMLElement>('[data-step]')].map((s) => s.dataset.state),
      formulas: document.querySelectorAll('.formula-card').length,
      display: document.querySelectorAll('.katex-display').length,
      examples: [...document.querySelectorAll<HTMLElement>('[data-block="example"]')].map((e) => e.id),
      questions: [...document.querySelectorAll<HTMLElement>('[data-qid]')].map((q) => q.dataset.qid),
      figures: [...document.querySelectorAll('figure.fig')].map((f) => f.id),
      terms: document.querySelectorAll('.term').length,
    }));
  };
  expect(await shape('he')).toEqual(await shape('en'));
});
