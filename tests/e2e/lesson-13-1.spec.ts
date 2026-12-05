/**
 * Lesson 13.1 in both languages: both live figures draw, every step runs, ChemicalExchange
 * verifies two-box equilibration across the puzzle, against-density, and against-energy presets
 * plus the 12-layer barometric column, AdsorptionOsmosis verifies exact vs grand-canonical
 * Langmuir coverage and forward/reverse osmotic pressure, steps drive both figures, the prediction
 * loop revisits in the summary, a numeric question grades in the page language, and the two
 * translations render part for part.
 */

import { expect, test, type Locator, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { freezeSteps, hydrated, inked, overflow, progress, walkSteps } from './helpers';

const LANGS = [
  {
    lang: 'en',
    dir: 'ltr',
    other: 'he',
    correct: 'Correct!',
    commit: 'This is my prediction',
    flowForward: 'Pure → Solution (osmotic drive)',
    flowReverse: 'Solution → Pure (reverse osmosis)',
  },
  {
    lang: 'he',
    dir: 'rtl',
    other: 'en',
    correct: 'נכון!',
    commit: 'זה החיזוי שלי',
    flowForward: 'מן המים הטהורים אל התמיסה (אוסמוזה)',
    flowReverse: 'מן התמיסה אל המים הטהורים (אוסמוזה הפוכה)',
  },
] as const;

const STEPS = (
  readFileSync('src/content/lessons/en/ch13/13-1-chemical-potential.mdx', 'utf8').match(/<Step\b/g) ?? []
).length;

const errorsOf = (page: Page) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  return errors;
};

/** Parse the leading number from a readout string (handles unicode minus, leading +, and trailing units). */
const num = (t: string) => {
  const s = t.trim().replaceAll('−', '-');
  const m = s.match(/^[+-]?\d+(?:\.\d+)?/);
  return m ? Number(m[0]) : NaN;
};

const readoutNum = async (fig: Locator, name: string) =>
  num((await fig.locator(`[data-readout="${name}"]`).textContent()) ?? '');

/** Open the lesson with steps frozen and the figure reset to its base props. */
const open = async (page: Page, lang: string, id: string) => {
  await page.goto(`/${lang}/lessons/13-1/`);
  const fig = page.locator(`#${id}`);
  await fig.scrollIntoViewIfNeeded();
  await hydrated(fig.locator('canvas'));
  await freezeSteps(page);
  await fig.locator('.sim-tools .tool').first().click();
  return fig;
};

for (const L of LANGS) {
  test.describe(`lesson 13.1 (${L.lang})`, () => {
    test('renders in its language and direction, with expected sections and links', async ({ page }) => {
      await page.goto(`/${L.lang}/lessons/13-1/`);
      await expect(page.locator('html')).toHaveAttribute('lang', L.lang);
      await expect(page.locator('html')).toHaveAttribute('dir', L.dir);
      await expect(page.locator('.lang-switch')).toHaveAttribute('href', `/${L.other}/lessons/13-1/`);
      await expect(page.locator('header.site-header a.brand')).toHaveAttribute('href', `/${L.lang}/`);
      await expect(page.locator('[data-block="example"]')).toHaveCount(6);
      await expect(page.locator('[data-predict-id="pred-13-1"]')).toHaveCount(1);
      await expect(page.locator('[data-lab="13-chemical-potential"]')).toHaveCount(1);
      await expect(page.locator('.lesson-workbook a')).toHaveAttribute('href', `/${L.lang}/workbook/13-1/`);
    });

    test('both figures draw, every step runs, and nothing scrolls sideways', async ({ page }) => {
      const errors = errorsOf(page);
      await page.goto(`/${L.lang}/lessons/13-1/`);
      for (const fig of ['#fig-13-1a', '#fig-13-1b']) {
        const canvas = page.locator(`${fig} canvas`).first();
        await canvas.scrollIntoViewIfNeeded();
        await hydrated(canvas);
        await expect.poll(() => inked(canvas)).toBeGreaterThan(200);
      }
      expect(await walkSteps(page)).toBe(STEPS);
      expect(await overflow(page)).toBe(0);
      expect(errors).toEqual([]);
    });

    test('chemical exchange: puzzle, against-density, against-energy, and barometric column match the physics', async ({
      page,
    }) => {
      const fig = await open(page, L.lang, 'fig-13-1a');
      const modes = fig.locator('[role="group"]').first().locator('.toggle');
      const presets = fig.locator('[role="group"]').nth(1).locator('.toggle');
      const actions = fig.locator('.sim-controls > .group').last().locator('button');
      const playPause = actions.nth(0);
      const jumpEq = actions.nth(2);

      // 1. Puzzle preset (default): Δu = 2 k_B T, M_A = M_B = 10^5, N = 2000 → N_A ≈ 1758, n_A/n_B ≈ 7.3, Δμ ≈ 0
      await expect(modes.nth(0)).toHaveAttribute('aria-pressed', 'true');
      await expect(presets.nth(0)).toHaveAttribute('aria-pressed', 'true');
      await jumpEq.click();
      await expect(playPause).toHaveAttribute('aria-pressed', 'false');
      const puzzleNa = await readoutNum(fig, 'na-count');
      const puzzleNb = await readoutNum(fig, 'nb-count');
      const puzzleRatio = await readoutNum(fig, 'density-ratio');
      const puzzleDmu = await readoutNum(fig, 'mu-diff');
      expect(puzzleNa + puzzleNb).toBe(2000);
      expect(Math.abs(puzzleNa - 1758)).toBeLessThan(80);
      expect(puzzleRatio).toBeGreaterThan(5.5);
      expect(puzzleRatio).toBeLessThan(9.5);
      expect(Math.abs(puzzleDmu)).toBeLessThan(0.35);

      // 2. Against-density preset: starts at equal density (1000/1000), flows from B into A until N_A > 1700
      await presets.nth(1).click();
      await expect(presets.nth(1)).toHaveAttribute('aria-pressed', 'true');
      await jumpEq.click();
      await expect(playPause).toHaveAttribute('aria-pressed', 'false');
      const againstDensNa = await readoutNum(fig, 'na-count');
      const againstDensNb = await readoutNum(fig, 'nb-count');
      const againstDensDmu = await readoutNum(fig, 'mu-diff');
      expect(againstDensNa + againstDensNb).toBe(2000);
      expect(againstDensNa).toBeGreaterThan(1700);
      expect(Math.abs(againstDensDmu)).toBeLessThan(0.35);

      // 3. Against-energy preset: Δu = 0, M_A = 10^4, M_B = 10^5 → equal densities, N_A ≈ 182
      await presets.nth(2).click();
      await expect(presets.nth(2)).toHaveAttribute('aria-pressed', 'true');
      await jumpEq.click();
      await expect(playPause).toHaveAttribute('aria-pressed', 'false');
      const againstEnNa = await readoutNum(fig, 'na-count');
      const againstEnNb = await readoutNum(fig, 'nb-count');
      const againstEnRatio = await readoutNum(fig, 'density-ratio');
      const againstEnDmu = await readoutNum(fig, 'mu-diff');
      expect(againstEnNa + againstEnNb).toBe(2000);
      expect(Math.abs(againstEnNa - 182)).toBeLessThan(65);
      expect(Math.abs(againstEnRatio - 1)).toBeLessThan(0.4);
      expect(Math.abs(againstEnDmu)).toBeLessThan(0.35);

      // 4. Barometric mode: 12-layer column with m g Δz = 0.4 k_B T settles to decay slope -d(ln N_k)/dk ≈ 0.4 and tight μ_k spread
      await modes.nth(1).click();
      await expect(modes.nth(1)).toHaveAttribute('aria-pressed', 'true');
      await expect(fig.locator('[data-readout="barometric-slope"]')).toBeVisible();
      await jumpEq.click();
      await expect(playPause).toHaveAttribute('aria-pressed', 'false');
      const baroSlope = await readoutNum(fig, 'barometric-slope');
      const baroSpread = await readoutNum(fig, 'barometric-spread');
      expect(Math.abs(baroSlope - 0.4)).toBeLessThan(0.1);
      expect(baroSpread).toBeGreaterThanOrEqual(0);
      expect(baroSpread).toBeLessThan(1.5);
    });

    test('adsorption and osmosis: Langmuir coverage agrees with exact combinatorics and reverse osmosis flips flow', async ({
      page,
    }) => {
      const fig = await open(page, L.lang, 'fig-13-1b');
      const modes = fig.locator('[role="group"]').first().locator('.toggle');

      // Adsorption mode (default): ε = -3 k_B T, N = 1000 → exact θ and grand-canonical θ agree near 0.487
      await expect(modes.nth(0)).toHaveAttribute('aria-pressed', 'true');
      const muRes = await readoutNum(fig, 'mu-res');
      const exactTheta = await readoutNum(fig, 'exact-theta');
      const grandTheta = await readoutNum(fig, 'grand-theta');
      expect(Math.abs(muRes - -3.05)).toBeLessThan(0.05);
      expect(Math.abs(exactTheta - 0.487)).toBeLessThan(0.005);
      expect(Math.abs(grandTheta - 0.487)).toBeLessThan(0.005);
      expect(Math.abs(exactTheta - grandTheta)).toBeLessThan(0.002);

      // Osmosis mode: c = 0.1 mol/L at 298 K → Π ≈ 0.248 MPa, h ≈ 25.3–25.4 m, reverse toggle flips water flow
      await modes.nth(1).click();
      await expect(modes.nth(1)).toHaveAttribute('aria-pressed', 'true');
      await expect(fig.locator('[data-readout="pi-vh"]')).toBeVisible();
      const piVh = await readoutNum(fig, 'pi-vh');
      const piLat = await readoutNum(fig, 'pi-lat');
      const colHeight = await readoutNum(fig, 'col-height');
      expect(Math.abs(piVh - 0.248)).toBeLessThan(0.003);
      expect(Math.abs(piLat - 0.248)).toBeLessThan(0.003);
      expect(Math.abs(colHeight - 25.35)).toBeLessThan(0.2);

      const flow = fig.locator('[data-readout="flow-dir"]');
      const revToggle = fig.locator('.sim-controls > .group').last().locator('.toggle');
      await expect(revToggle).toHaveAttribute('aria-pressed', 'false');
      await expect(flow).toHaveText(L.flowForward);

      await revToggle.click();
      await expect(revToggle).toHaveAttribute('aria-pressed', 'true');
      await expect(flow).toHaveText(L.flowReverse);

      await revToggle.click();
      await expect(revToggle).toHaveAttribute('aria-pressed', 'false');
      await expect(flow).toHaveText(L.flowForward);
    });

    test('clicking step #barometric switches figure 13.1a to the settled barometric column', async ({ page }) => {
      await page.goto(`/${L.lang}/lessons/13-1/`);
      const fig = page.locator('#fig-13-1a');
      await fig.scrollIntoViewIfNeeded();
      await hydrated(fig.locator('canvas'));
      await page.locator('#barometric').click();
      await freezeSteps(page);
      await fig.scrollIntoViewIfNeeded();
      await expect(fig.locator('[role="group"]').first().locator('.toggle').nth(1)).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await expect(fig.locator('[data-readout="barometric-slope"]')).toBeVisible();
      expect(Math.abs((await readoutNum(fig, 'barometric-slope')) - 0.4)).toBeLessThan(0.1);
      expect(await readoutNum(fig, 'barometric-spread')).toBeLessThan(1.5);
    });

    test('clicking step #membrane switches figure 13.1b to osmosis mode', async ({ page }) => {
      await page.goto(`/${L.lang}/lessons/13-1/`);
      const fig = page.locator('#fig-13-1b');
      await fig.scrollIntoViewIfNeeded();
      await hydrated(fig.locator('canvas'));
      await page.locator('#membrane').click();
      await freezeSteps(page);
      await fig.scrollIntoViewIfNeeded();
      await expect(fig.locator('[role="group"]').first().locator('.toggle').nth(1)).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await expect(fig.locator('[data-readout="pi-vh"]')).toBeVisible();
      expect(Math.abs((await readoutNum(fig, 'pi-vh')) - 0.248)).toBeLessThan(0.003);
      await expect(fig.locator('[data-readout="flow-dir"]')).toHaveText(L.flowForward);
    });

    test('a prediction opens its flap and comes back in the summary', async ({ page }) => {
      await page.goto(`/${L.lang}/lessons/13-1/`);
      const predict = page.locator('[data-predict-id="pred-13-1"]');
      await predict.scrollIntoViewIfNeeded();
      await hydrated(predict);
      await predict.locator('.q-choice').nth(1).click();
      await predict.getByRole('button', { name: L.commit }).click();
      await expect(predict).toHaveClass(/is-open/);
      expect((await progress(page)).predictions['pred-13-1'].choice).toBe('1');
      await page.locator('.revisit').scrollIntoViewIfNeeded();
      await expect(page.locator('.revisit.right')).toBeVisible();
    });

    test('a numeric question grades in the page language', async ({ page }) => {
      await page.goto(`/${L.lang}/lessons/13-1/`);
      const card = page.locator('[data-qid="Q-13.1-slope-numeric"]');
      await card.scrollIntoViewIfNeeded();
      await hydrated(card);
      await card.locator('input').fill('-2');
      await card.locator('.q-actions .btn.primary').click();
      await expect(card.locator('.q-verdict')).toHaveText(L.correct);
    });
  });
}

test('the two languages render lesson 13.1 the same, part for part', async ({ page }) => {
  const shape = async (lang: string) => {
    await page.goto(`/${lang}/lessons/13-1/`);
    return page.evaluate(() => ({
      spreads: document.querySelectorAll('.spread').length,
      blocks: [...document.querySelectorAll('[data-block]')].map((b) => (b as HTMLElement).dataset.block),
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
