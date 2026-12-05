/**
 * Lesson 17.1 in both languages: both live quantum-gas figures draw, every step runs, the
 * occupations & state-counting figure verifies classical collapse, Bose μ pinning, Pauli pressure,
 * and microstate counts, the BEC & Fermi figure verifies ideal vs finite-box condensation,
 * Sommerfeld heat capacity, and the NIST silver toggle, the prediction loop, a graded numeric
 * question, and a rendered page that matches its translation part for part.
 */

import { expect, test, type Locator, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { freezeSteps, hydrated, inked, overflow, progress, walkSteps } from './helpers';

const LANGS = [
  { lang: 'en', dir: 'ltr', other: 'he', correct: 'Correct!', commit: 'This is my prediction' },
  { lang: 'he', dir: 'rtl', other: 'en', correct: 'נכון!', commit: 'זה החיזוי שלי' },
] as const;

const STEPS = (readFileSync('src/content/lessons/en/ch17/17-1-quantum-gases.mdx', 'utf8').match(/<Step\b/g) ?? []).length;

const errorsOf = (page: Page) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  return errors;
};

/** Parse a numeric readout by `data-readout` key (handles unicode minus and trailing `×`). */
const readout = async (fig: Locator, name: string) => {
  const raw = (await fig.locator(`[data-readout="${name}"]`).textContent()) ?? '';
  return Number(raw.trim().replaceAll('−', '-').replace(/×$/, ''));
};

/** Open the lesson with steps frozen and the figure reset to its base props. */
const open = async (page: Page, lang: string, id: string) => {
  await page.goto(`/${lang}/lessons/17-1/`);
  const fig = page.locator(`#${id}`);
  await fig.scrollIntoViewIfNeeded();
  await hydrated(fig.locator('canvas'));
  await freezeSteps(page);
  await fig.locator('.sim-tools .tool').first().click();
  return fig;
};

for (const L of LANGS) {
  test.describe(`lesson 17.1 (${L.lang})`, () => {
    test('is in its language and direction, links to its translation, and has zero errors', async ({ page }) => {
      const errors = errorsOf(page);
      await page.goto(`/${L.lang}/lessons/17-1/`);
      await expect(page.locator('html')).toHaveAttribute('lang', L.lang);
      await expect(page.locator('html')).toHaveAttribute('dir', L.dir);
      await expect(page.locator('.lang-switch')).toHaveAttribute('href', `/${L.other}/lessons/17-1/`);
      expect(errors).toEqual([]);
    });

    test('both figures draw, every step runs, and nothing scrolls sideways', async ({ page }) => {
      const errors = errorsOf(page);
      await page.goto(`/${L.lang}/lessons/17-1/`);
      for (const fig of ['#fig-17-1a', '#fig-17-1b']) {
        const canvas = page.locator(`${fig} canvas`).first();
        await canvas.scrollIntoViewIfNeeded();
        await hydrated(canvas);
        await expect.poll(() => inked(canvas)).toBeGreaterThan(200);
      }
      expect(await walkSteps(page)).toBe(STEPS);
      expect(await overflow(page)).toBe(0);
      expect(errors).toEqual([]);
    });

    test('occupations & counting figure: dilute collapse, degenerate pinning, log-y toggle, and exact counts', async ({
      page,
    }) => {
      const fig = await open(page, L.lang, 'fig-17-1a');

      // Initial occupations mode at base figureProps (degen = 2.5, logY = true)
      await expect(fig.locator('[data-mode="occupations"]')).toHaveAttribute('aria-pressed', 'true');
      await expect(fig.locator('[data-readout="degen"]')).toHaveText('2.50');
      const initEtaBe = await readout(fig, 'eta-be');
      const initEtaMb = await readout(fig, 'eta-mb');
      const initEtaFd = await readout(fig, 'eta-fd');
      const initPBe = await readout(fig, 'p-be');
      const initPFd = await readout(fig, 'p-fd');
      expect(initEtaBe).toBeLessThan(initEtaMb);
      expect(initEtaMb).toBeLessThan(initEtaFd);
      expect(initPBe).toBeLessThan(1);
      expect(initPFd).toBeGreaterThan(1);

      // Dilute preset (n λ³ = 0.05): all three chemical potentials agree closely
      const diluteBtn = fig.locator('[data-preset="dilute"]');
      await diluteBtn.click();
      await expect(diluteBtn).toHaveAttribute('aria-pressed', 'true');
      await expect(fig.locator('[data-readout="degen"]')).toHaveText('0.050');
      const dilEtaBe = await readout(fig, 'eta-be');
      const dilEtaMb = await readout(fig, 'eta-mb');
      const dilEtaFd = await readout(fig, 'eta-fd');
      expect(Math.abs(dilEtaBe - dilEtaFd)).toBeLessThan(0.1);
      expect(Math.abs(dilEtaBe - dilEtaMb)).toBeLessThan(0.1);
      expect(Math.abs(dilEtaFd - dilEtaMb)).toBeLessThan(0.1);

      // Degenerate preset (n λ³ = 8.0): Bose μ pins at 0, Fermi μ/(k_B T) > 4, P_BE < P_cl < P_FD
      const degenBtn = fig.locator('[data-preset="degen"]');
      await degenBtn.click();
      await expect(degenBtn).toHaveAttribute('aria-pressed', 'true');
      await expect(fig.locator('[data-readout="degen"]')).toHaveText('8.00');
      await expect(fig.locator('[data-readout="eta-be"]')).toHaveText('0.000');
      expect(await readout(fig, 'eta-fd')).toBeGreaterThan(4);
      expect(await readout(fig, 'p-be')).toBeLessThan(1);
      expect(await readout(fig, 'p-fd')).toBeGreaterThan(1);

      // Toggle log y-axis off and back on
      const logYBtn = fig.locator('[data-control="log-y"]');
      await expect(logYBtn).toHaveAttribute('aria-pressed', 'true');
      await logYBtn.click();
      await expect(logYBtn).toHaveAttribute('aria-pressed', 'false');
      await expect.poll(() => inked(fig.locator('canvas'))).toBeGreaterThan(200);
      await logYBtn.click();
      await expect(logYBtn).toHaveAttribute('aria-pressed', 'true');

      // Switch to counting mode: default N = 2, M = 2 -> 4 / 3 / 1
      const countingBtn = fig.locator('[data-mode="counting"]');
      await countingBtn.click();
      await expect(countingBtn).toHaveAttribute('aria-pressed', 'true');
      await expect(fig.locator('[data-readout="count-mb"]')).toHaveText('4');
      await expect(fig.locator('[data-readout="count-be"]')).toHaveText('3');
      await expect(fig.locator('[data-readout="count-fd"]')).toHaveText('1');

      // Adjust sliders to N = 3, M = 3 -> 27 / 10 / 1
      await fig.locator('[data-control="n-particles"]').fill('3');
      await fig.locator('[data-control="n-levels"]').fill('3');
      await expect(fig.locator('[data-readout="count-mb"]')).toHaveText('27');
      await expect(fig.locator('[data-readout="count-be"]')).toHaveText('10');
      await expect(fig.locator('[data-readout="count-fd"]')).toHaveText('1');
    });

    test('condensate & Fermi figure: BEC finite-box convergence, Sommerfeld law, and NIST silver toggle', async ({
      page,
    }) => {
      const fig = await open(page, L.lang, 'fig-17-1b');

      // Initial BEC mode at T/T_c = 0.5, boxN = 10000
      await expect(fig.locator('[data-mode="bec"]')).toHaveAttribute('aria-pressed', 'true');
      await expect(fig.locator('[data-readout="t-tc"]')).toHaveText('0.50');
      const n0Ideal = await readout(fig, 'n0-ideal');
      const n0Finite = await readout(fig, 'n0-finite');
      const pRatio = await readout(fig, 'p-ratio');
      const cvBe = await readout(fig, 'cv-be');
      expect(Math.abs(n0Ideal - 0.646)).toBeLessThan(0.002);
      expect(n0Finite).toBeGreaterThan(n0Ideal);
      expect(pRatio).toBeGreaterThan(0);
      expect(cvBe).toBeGreaterThan(0);

      // Finite-box condensate fraction decreases toward ideal N_0/N as N grows from 10^3 to 10^5
      const box1k = fig.locator('[data-box-n="1000"]');
      await box1k.click();
      await expect(box1k).toHaveAttribute('aria-pressed', 'true');
      const n0At1k = await readout(fig, 'n0-finite');

      const box100k = fig.locator('[data-box-n="100000"]');
      await box100k.click();
      await expect(box100k).toHaveAttribute('aria-pressed', 'true');
      const n0At100k = await readout(fig, 'n0-finite');

      expect(n0At1k).toBeGreaterThan(n0At100k);
      expect(n0At100k).toBeGreaterThan(n0Ideal);

      // Switch to Fermi mode
      const fermiBtn = fig.locator('[data-mode="fermi"]');
      await fermiBtn.click();
      await expect(fermiBtn).toHaveAttribute('aria-pressed', 'true');
      await expect(fig.locator('[data-readout="t-tf"]')).toHaveText('0.15');
      expect(Number.isFinite(await readout(fig, 'mu-ef'))).toBe(true);
      expect(Number.isFinite(await readout(fig, 'cv-fd'))).toBe(true);
      expect(Number.isFinite(await readout(fig, 'cv-somm'))).toBe(true);
      expect(Number.isFinite(await readout(fig, 'p-fermi'))).toBe(true);

      // Cold preset (T/T_F = 0.01): μ/ε_F ≈ 1 and exact C_V matches Sommerfeld linear law
      const coldBtn = fig.locator('[data-preset="cold"]');
      await coldBtn.click();
      await expect(coldBtn).toHaveAttribute('aria-pressed', 'true');
      await expect(fig.locator('[data-readout="t-tf"]')).toHaveText('0.01');
      const muCold = await readout(fig, 'mu-ef');
      const cvCold = await readout(fig, 'cv-fd');
      const cvSommCold = await readout(fig, 'cv-somm');
      const pFermiCold = await readout(fig, 'p-fermi');
      expect(Math.abs(muCold - 1)).toBeLessThan(0.01);
      expect(Math.abs(cvCold - cvSommCold)).toBeLessThan(0.005);
      expect(pFermiCold).toBeGreaterThanOrEqual(1);

      // T = T_F preset (1.0): C_V rises toward the classical 3/2 limit
      const tfBtn = fig.locator('[data-preset="tf"]');
      await tfBtn.click();
      await expect(tfBtn).toHaveAttribute('aria-pressed', 'true');
      await expect(fig.locator('[data-readout="t-tf"]')).toHaveText('1.00');
      const cvTf = await readout(fig, 'cv-fd');
      expect(cvTf).toBeGreaterThan(cvCold);
      expect(cvTf).toBeGreaterThan(1.2);
      expect(cvTf).toBeLessThan(1.5);

      // Toggle NIST silver C/T vs T^2 panel on and off
      const silverBtn = fig.locator('[data-control="show-silver"]');
      await expect(silverBtn).toHaveAttribute('aria-pressed', 'false');
      await silverBtn.click();
      await expect(silverBtn).toHaveAttribute('aria-pressed', 'true');
      await expect.poll(() => inked(fig.locator('canvas'))).toBeGreaterThan(200);
      await silverBtn.click();
      await expect(silverBtn).toHaveAttribute('aria-pressed', 'false');
    });

    test('a prediction opens its flap and comes back in the summary', async ({ page }) => {
      await page.goto(`/${L.lang}/lessons/17-1/`);
      const predict = page.locator('[data-predict-id="pred-17-1"]');
      await predict.scrollIntoViewIfNeeded();
      await hydrated(predict);
      await predict.locator('.q-choice').nth(2).click();
      await predict.getByRole('button', { name: L.commit }).click();
      await expect(predict).toHaveClass(/is-open/);
      expect((await progress(page)).predictions['pred-17-1'].choice).toBe('2');
      await page.locator('.revisit').scrollIntoViewIfNeeded();
      await expect(page.locator('.revisit.right')).toBeVisible();
    });

    test('a numeric question grades in the page language', async ({ page }) => {
      await page.goto(`/${L.lang}/lessons/17-1/`);
      const card = page.locator('[data-qid="Q-17.1-copper-fermi-energy"]');
      await card.scrollIntoViewIfNeeded();
      await hydrated(card);
      await card.locator('input').fill('7.04');
      await card.locator('.q-actions .btn.primary').click();
      await expect(card.locator('.q-verdict')).toHaveText(L.correct);
    });
  });
}

test('the two languages render lesson 17.1 the same, part for part', async ({ page }) => {
  const shape = async (lang: string) => {
    await page.goto(`/${lang}/lessons/17-1/`);
    return page.evaluate(() => ({
      spreads: document.querySelectorAll('.spread').length,
      blocks: [...document.querySelectorAll('[data-block]')].map((b) => (b as HTMLElement).dataset.block),
      steps: [...document.querySelectorAll<HTMLElement>('[data-step]')].map((s) => s.dataset.state),
      formulas: document.querySelectorAll('.formula-card').length,
      display: document.querySelectorAll('.katex-display').length,
      examples: document.querySelectorAll('[data-block="example"]').length,
      checks: document.querySelectorAll('[data-block="check"]').length,
      questions: [...document.querySelectorAll<HTMLElement>('[data-qid]')].map((q) => q.dataset.qid),
      figures: [...document.querySelectorAll('figure.fig')].map((f) => f.id),
    }));
  };
  expect(await shape('he')).toEqual(await shape('en'));
});
