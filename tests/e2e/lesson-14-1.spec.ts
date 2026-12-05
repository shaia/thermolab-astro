/**
 * Lesson 14.1 in both languages: structure and navigation links, both live figures draw, every step
 * runs with zero overflow or console errors, MaxwellLoop checks equal-area / equal-μ saturation and
 * particle-vs-volume lever rule fractions, PhaseDiagram checks CO2 critical detour vs jump and real
 * water Clausius-Clapeyron fits + mountain/cooker boiling points, step-driven figure transitions,
 * the prediction loop, a graded numeric question, and bilingual part-for-part parity.
 */

import { expect, test, type Locator, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { freezeSteps, hydrated, inked, overflow, progress, walkSteps } from './helpers';

const LANGS = [
  { lang: 'en', dir: 'ltr', other: 'he', correct: 'Correct!', commit: 'This is my prediction' },
  { lang: 'he', dir: 'rtl', other: 'en', correct: 'נכון!', commit: 'זה החיזוי שלי' },
] as const;

const STEPS = (readFileSync('src/content/lessons/en/ch14/14-1-phase-coexistence.mdx', 'utf8').match(/<Step\b/g) ?? []).length;

const errorsOf = (page: Page) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  return errors;
};

/** Parse the leading numeric value from a readout string (handles unicode minus, leading +, and trailing units). */
const num = (t: string) => {
  const s = t.trim().replaceAll('−', '-').replaceAll('+', '');
  const m = s.match(/^-?\d+(?:\.\d+)?/);
  return m ? Number(m[0]) : NaN;
};

const readout = async (fig: Locator, name: string) =>
  num(await fig.locator(`[data-readout="${name}"]`).innerText());

/** Open the lesson with steps frozen and the figure reset to its base props. */
const open = async (page: Page, lang: string, id: string) => {
  await page.goto(`/${lang}/lessons/14-1/`);
  const fig = page.locator(`#${id}`);
  await fig.scrollIntoViewIfNeeded();
  await hydrated(fig.locator('canvas'));
  await freezeSteps(page);
  await fig.locator('.sim-tools .tool').first().click();
  return fig;
};

/** Hydrate a figure, click the step that drives it, then freeze steps before inspecting the figure. */
const setByStep = async (page: Page, figId: string, stepId: string) => {
  const fig = page.locator(`#${figId}`);
  await fig.scrollIntoViewIfNeeded();
  await hydrated(fig.locator('canvas'));
  await page.locator(`#${stepId}`).click();
  await freezeSteps(page);
  await fig.locator('canvas').scrollIntoViewIfNeeded();
  return fig;
};

for (const L of LANGS) {
  test.describe(`lesson 14.1 (${L.lang})`, () => {
    test('is in its language and direction, with links, examples, prediction, lab, and workbook', async ({ page }) => {
      await page.goto(`/${L.lang}/lessons/14-1/`);
      await expect(page.locator('html')).toHaveAttribute('lang', L.lang);
      await expect(page.locator('html')).toHaveAttribute('dir', L.dir);
      await expect(page.locator('.lang-switch')).toHaveAttribute('href', `/${L.other}/lessons/14-1/`);
      await expect(page.locator('.site-header .brand')).toHaveAttribute('href', `/${L.lang}/`);
      await expect(page.locator('[data-block="example"]')).toHaveCount(6);
      await expect(page.locator('[data-predict-id="pred-14-1"]')).toHaveCount(1);
      await expect(page.locator('[data-lab="14-coexistence"]')).toHaveCount(1);
      await expect(page.locator('.lesson-workbook a')).toHaveAttribute('href', `/${L.lang}/workbook/14-1/`);
    });

    test('both figures draw, every step runs, and nothing scrolls sideways', async ({ page }) => {
      const errors = errorsOf(page);
      await page.goto(`/${L.lang}/lessons/14-1/`);
      for (const fig of ['#fig-14-1a', '#fig-14-1b']) {
        const canvas = page.locator(`${fig} canvas`).first();
        await canvas.scrollIntoViewIfNeeded();
        await hydrated(canvas);
        await expect.poll(() => inked(canvas)).toBeGreaterThan(200);
      }
      expect(STEPS).toBe(14);
      expect(await walkSteps(page)).toBe(STEPS);
      expect(await overflow(page)).toBe(0);
      expect(errors).toEqual([]);
    });

    test('MaxwellLoop: default saturation balances lobes and μ, and lever mode separates particle vs volume fraction', async ({
      page,
    }) => {
      const fig = await open(page, L.lang, 'fig-14-1a');
      const modes = fig.locator('[role=group]').first().locator('.toggle');

      // Default Maxwell mode (T_r = 0.9207, pOffset = 0)
      await expect(modes.nth(0)).toHaveAttribute('aria-pressed', 'true');
      await expect(fig.locator('[data-readout="p-sat"]')).toBeVisible();
      const pSat = await readout(fig, 'p-sat');
      const lobeDiff = await readout(fig, 'lobe-diff');
      const muDiff = await readout(fig, 'mu-diff');
      const latent = await readout(fig, 'latent-heat');
      expect(Math.abs(pSat - 0.712)).toBeLessThan(0.005);
      expect(Math.abs(lobeDiff)).toBeLessThan(0.005);
      expect(Math.abs(muDiff)).toBeLessThan(0.005);
      expect(Math.abs(latent - 1.77)).toBeLessThan(0.02);

      // Switch to Lever mode (vFrac = 0.5): equal particle fractions, much smaller liquid volume fraction
      await modes.nth(1).click();
      await expect(modes.nth(1)).toHaveAttribute('aria-pressed', 'true');
      await expect(fig.locator('[data-readout="x-liq"]')).toBeVisible();
      const xLiq = await readout(fig, 'x-liq');
      const xGas = await readout(fig, 'x-gas');
      const volFracLiq = await readout(fig, 'vol-frac-liq');
      const volFracGas = await readout(fig, 'vol-frac-gas');
      expect(Math.abs(xLiq - 0.5)).toBeLessThan(0.02);
      expect(Math.abs(xGas - 0.5)).toBeLessThan(0.02);
      expect(volFracLiq).toBeGreaterThan(0.05);
      expect(volFracLiq).toBeLessThan(0.3);
      expect(Math.abs(volFracLiq + volFracGas - 1)).toBeLessThan(0.005);
    });

    test('PhaseDiagram: critical detour contrasts with first-order jump, and water fits L and shifts boiling with pressure', async ({
      page,
    }) => {
      const fig = await open(page, L.lang, 'fig-14-1b');
      const modes = fig.locator('[role=group]').first().locator('.toggle');

      // Default Critical mode (progress = 0.55)
      await expect(modes.nth(0)).toHaveAttribute('aria-pressed', 'true');
      await expect(fig.locator('[data-readout="co2-ratio"]')).toBeVisible();
      const co2Ratio = await readout(fig, 'co2-ratio');
      const rhoDirect = await readout(fig, 'rho-direct');
      const rhoDetour = await readout(fig, 'rho-detour');
      expect(Math.abs(co2Ratio - 1.26)).toBeLessThan(0.02);
      expect(rhoDirect).toBeGreaterThan(1.5);
      expect(rhoDetour).toBeLessThan(rhoDirect);
      expect(rhoDetour).toBeLessThan(1.2);

      // Switch to Water mode: narrow window (index 1) -> full window (index 0)
      await modes.nth(1).click();
      await expect(modes.nth(1)).toHaveAttribute('aria-pressed', 'true');
      await expect(fig.locator('[data-readout="fit-l"]')).toBeVisible();

      const windows = fig.locator('[role=group]').nth(1).locator('.toggle');
      const presets = fig.locator('[role=group]').nth(2).locator('.toggle');

      await expect(windows.nth(1)).toHaveAttribute('aria-pressed', 'true');
      expect(Math.abs((await readout(fig, 'fit-l')) - 41.32)).toBeLessThan(0.1);
      expect(await readout(fig, 'phase-f')).toBe(1);

      await windows.nth(0).click();
      await expect(windows.nth(0)).toHaveAttribute('aria-pressed', 'true');
      await expect.poll(async () => Math.abs((await readout(fig, 'fit-l')) - 42.49)).toBeLessThan(0.1);

      // Ambient pressure presets: 0 = Everest (0.33 atm), 2 = Sea level (1.00 atm), 3 = Cooker (2.00 atm)
      await expect(presets.nth(2)).toHaveAttribute('aria-pressed', 'true');
      expect(Math.abs((await readout(fig, 'amb-tboil')) - 100.0)).toBeLessThan(0.5);

      await presets.nth(0).click();
      await expect(presets.nth(0)).toHaveAttribute('aria-pressed', 'true');
      await expect.poll(() => readout(fig, 'amb-tboil')).toBeLessThan(73);
      expect(await readout(fig, 'amb-tboil')).toBeGreaterThan(70);

      await presets.nth(3).click();
      await expect(presets.nth(3)).toHaveAttribute('aria-pressed', 'true');
      await expect.poll(() => readout(fig, 'amb-tboil')).toBeGreaterThan(119.5);
      expect(await readout(fig, 'amb-tboil')).toBeLessThan(122);
    });

    test('steps drive both figures: #explore-lever switches 14.1a to lever mode and #water-fit switches 14.1b to water mode', async ({
      page,
    }) => {
      await page.goto(`/${L.lang}/lessons/14-1/`);
      const figA = await setByStep(page, 'fig-14-1a', 'explore-lever');
      const modesA = figA.locator('[role=group]').first().locator('.toggle');
      await expect(modesA.nth(1)).toHaveAttribute('aria-pressed', 'true');
      await expect(figA.locator('[data-readout="x-liq"]')).toBeVisible();
      expect(Math.abs((await readout(figA, 'x-liq')) - 0.5)).toBeLessThan(0.02);
      expect(Math.abs((await readout(figA, 'x-gas')) - 0.5)).toBeLessThan(0.02);
      expect(await readout(figA, 'vol-frac-liq')).toBeLessThan(0.3);

      // freezeSteps lasts until reload, so start fresh for #fig-14-1b
      await page.goto(`/${L.lang}/lessons/14-1/`);
      const figB = await setByStep(page, 'fig-14-1b', 'water-fit');
      const modesB = figB.locator('[role=group]').first().locator('.toggle');
      await expect(modesB.nth(1)).toHaveAttribute('aria-pressed', 'true');
      await expect(figB.locator('[data-readout="fit-l"]')).toBeVisible();
      await expect.poll(async () => Math.abs((await readout(figB, 'fit-l')) - 42.49)).toBeLessThan(0.1);
    });

    test('a prediction opens its flap and comes back in the summary', async ({ page }) => {
      await page.goto(`/${L.lang}/lessons/14-1/`);
      const predict = page.locator('[data-predict-id="pred-14-1"]');
      await predict.scrollIntoViewIfNeeded();
      await hydrated(predict);
      await predict.locator('.q-choice').nth(1).click();
      await predict.getByRole('button', { name: L.commit }).click();
      await expect(predict).toHaveClass(/is-open/);
      expect((await progress(page)).predictions['pred-14-1'].choice).toBe('1');
      await page.locator('.revisit').scrollIntoViewIfNeeded();
      await expect(page.locator('.revisit.right')).toBeVisible();
    });

    test('a numeric question grades in the page language', async ({ page }) => {
      await page.goto(`/${L.lang}/lessons/14-1/`);
      const card = page.locator('[data-qid="Q-14.1-lever-rule-numeric"]');
      await card.scrollIntoViewIfNeeded();
      await hydrated(card);
      await card.locator('input').fill('0.368');
      await card.locator('.q-actions .btn.primary').click();
      await expect(card.locator('.q-verdict')).toHaveText(L.correct);
    });
  });
}

test('the two languages render lesson 14.1 the same, part for part', async ({ page }) => {
  const shape = async (lang: string) => {
    await page.goto(`/${lang}/lessons/14-1/`);
    return page.evaluate(() => ({
      spreads: document.querySelectorAll('.spread').length,
      blocks: [...document.querySelectorAll<HTMLElement>('[data-block]')].map((b) => b.dataset.block),
      examples: document.querySelectorAll('[data-block="example"]').length,
      steps: [...document.querySelectorAll<HTMLElement>('[data-step]')].map((s) => s.dataset.state),
      display: document.querySelectorAll('.katex-display').length,
      questions: [...document.querySelectorAll<HTMLElement>('[data-qid]')].map((q) => q.dataset.qid),
      figures: [...document.querySelectorAll('figure.fig')].map((f) => f.id),
      labs: [...document.querySelectorAll<HTMLElement>('[data-lab]')].map((l) => l.dataset.lab),
      terms: document.querySelectorAll('.term').length,
    }));
  };
  expect(await shape('he')).toEqual(await shape('en'));
});
