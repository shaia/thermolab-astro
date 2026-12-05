/**
 * Lesson 18.1 in both languages: both live figures draw, every step runs, the diffusion /
 * Green–Kubo figure verifies independent vs persistent (19x) walks and diffusive √t vs steady
 * fronts, the fluctuations / transport figure verifies canonical C_V from noise, N^(-1/2)
 * scaling, pressure-independent N2 viscosity alongside 10x mean-free-path drop, and Perrin's
 * 1909 Avogadro inference, plus the prediction loop, a graded numeric question, and bilingual
 * structural parity.
 */

import { expect, test, type Locator, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { freezeSteps, hydrated, inked, overflow, progress, walkSteps } from './helpers';

const LANGS = [
  { lang: 'en', dir: 'ltr', other: 'he', correct: 'Correct!', commit: 'This is my prediction' },
  { lang: 'he', dir: 'rtl', other: 'en', correct: 'נכון!', commit: 'זה החיזוי שלי' },
] as const;

const STEPS = (
  readFileSync('src/content/lessons/en/ch18/18-1-fluctuations-transport.mdx', 'utf8').match(/<Step\b/g) ?? []
).length;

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

/** Parse the leading numeric value from a readout (handles unicode minus, `value ± err`, units, and `a·10ⁿ`). */
const parseVal = (t: string) => {
  const s = t.replace(/[\u2066\u2069]/g, '').trim().replaceAll('−', '-').replaceAll('+', '');
  const sciMatch = s.match(/^(-?\d+(?:\.\d+)?)·10([⁻⁰¹²³⁴⁵⁶⁷⁸⁹]+)/);
  if (sciMatch) {
    const exp = Number([...sciMatch[2]].map((c) => SUP_MAP[c] ?? c).join(''));
    return Number(sciMatch[1]) * 10 ** exp;
  }
  const leadMatch = s.match(/^(-?\d+(?:\.\d+)?(?:e[+-]?\d+)?)/i);
  return leadMatch ? Number(leadMatch[1]) : Number.NaN;
};

const readout = (fig: Locator, key: string) => fig.locator(`[data-readout="${key}"]`);
const readoutVal = async (fig: Locator, key: string) => parseVal(await readout(fig, key).innerText());

/** Open the lesson with steps frozen and the figure reset to its base props. */
const open = async (page: Page, lang: string, id: string) => {
  await page.goto(`/${lang}/lessons/18-1/`);
  const fig = page.locator(`#${id}`);
  await fig.scrollIntoViewIfNeeded();
  await hydrated(fig.locator('canvas'));
  await freezeSteps(page);
  await fig.locator('.sim-tools .tool').first().click();
  return fig;
};

for (const L of LANGS) {
  test.describe(`lesson 18.1 (${L.lang})`, () => {
    test('is in its language and direction, and links to its translation', async ({ page }) => {
      await page.goto(`/${L.lang}/lessons/18-1/`);
      await expect(page.locator('html')).toHaveAttribute('lang', L.lang);
      await expect(page.locator('html')).toHaveAttribute('dir', L.dir);
      await expect(page.locator('.lang-switch')).toHaveAttribute('href', `/${L.other}/lessons/18-1/`);
    });

    test('both figures draw, every step runs, and nothing scrolls sideways', async ({ page }) => {
      const errors = errorsOf(page);
      await page.goto(`/${L.lang}/lessons/18-1/`);
      for (const fig of ['#fig-18-1a', '#fig-18-1b']) {
        const canvas = page.locator(`${fig} canvas`).first();
        await canvas.scrollIntoViewIfNeeded();
        await hydrated(canvas);
        await expect.poll(() => inked(canvas)).toBeGreaterThan(200);
      }
      expect(await walkSteps(page)).toBe(STEPS);
      expect(await overflow(page)).toBe(0);
      expect(errors).toEqual([]);
    });

    test('walkers & Green–Kubo: q = 0 gives D = 0.50 and q = 0.9 jumps 19x to D = 9.50', async ({ page }) => {
      const fig = await open(page, L.lang, 'fig-18-1a');
      const modes = fig.locator('[role=group]').nth(0).locator('.toggle');
      const rightViews = fig.locator('[role=group]').nth(1).locator('.toggle');
      const qPresets = fig.locator('[role=group]').nth(2).locator('.toggle');

      // Base state: walkers mode, q = 0 -> D_exact = 0.50, D_MSD and D_GK near 0.50
      await expect(modes.nth(0)).toHaveAttribute('aria-pressed', 'true');
      await expect(qPresets.nth(0)).toHaveAttribute('aria-pressed', 'true');
      await expect(readout(fig, 'd-exact')).toHaveText('0.50');

      const dMsd0 = await readoutVal(fig, 'd-msd');
      const dGk0 = await readoutVal(fig, 'd-gk');
      expect(dMsd0).toBeGreaterThan(0.4);
      expect(dMsd0).toBeLessThan(0.6);
      expect(dGk0).toBeGreaterThan(0.4);
      expect(dGk0).toBeLessThan(0.6);

      // Q_PRESETS = [0, 0.5, 0.9, 0.95] -> index 2 is q = 0.9 (19x independent value -> 9.50)
      await qPresets.nth(2).click();
      await expect(qPresets.nth(2)).toHaveAttribute('aria-pressed', 'true');
      await expect(readout(fig, 'd-exact')).toHaveText('9.50');

      // Switch right panel to Green–Kubo view and verify both estimators lie in 8.0–11.0
      await rightViews.nth(1).click();
      await expect(rightViews.nth(1)).toHaveAttribute('aria-pressed', 'true');
      const dMsd9 = await readoutVal(fig, 'd-msd');
      const dGk9 = await readoutVal(fig, 'd-gk');
      expect(dMsd9).toBeGreaterThan(8.0);
      expect(dMsd9).toBeLessThan(11.0);
      expect(dGk9).toBeGreaterThan(8.0);
      expect(dGk9).toBeLessThan(11.0);
    });

    test('fronts mode: at t = 4 the steady front is 2x ahead of the √t diffusive front', async ({ page }) => {
      const fig = await open(page, L.lang, 'fig-18-1a');
      const modes = fig.locator('[role=group]').nth(0).locator('.toggle');

      await modes.nth(1).click();
      await expect(modes.nth(1)).toHaveAttribute('aria-pressed', 'true');

      // FRONT_PRESETS = [1, 4, 9] -> index 1 is t = 4
      const frontPresets = fig.locator('[role=group]').nth(1).locator('.toggle');
      await frontPresets.nth(1).click();
      await expect(frontPresets.nth(1)).toHaveAttribute('aria-pressed', 'true');
      await expect(readout(fig, 'front-t')).toHaveText('4');

      const xDiff = await readoutVal(fig, 'x-diff');
      const xSteady = await readoutVal(fig, 'x-steady');
      const frontRatio = await readoutVal(fig, 'front-ratio');
      expect(xDiff).toBeCloseTo(1.91, 2);
      expect(xSteady).toBeCloseTo(3.82, 2);
      expect(frontRatio).toBeCloseTo(2.0, 2);
    });

    test('fluctuations mode: noise recovers Schottky C_V = 0.439 and σ_E/⟨E⟩ shrinks 16x from N = 16 to 4096', async ({
      page,
    }) => {
      const fig = await open(page, L.lang, 'fig-18-1b');
      const modes = fig.locator('[role=group]').nth(0).locator('.toggle');
      const nButtons = fig.locator('[role=group]').nth(1).locator('.toggle');
      const tButtons = fig.locator('[role=group]').nth(2).locator('.toggle');

      // Base state: N = 1024 (index 3), k_B T / Δ = 0.42 (index 1)
      await expect(modes.nth(0)).toHaveAttribute('aria-pressed', 'true');
      await expect(nButtons.nth(3)).toHaveAttribute('aria-pressed', 'true');
      await expect(tButtons.nth(1)).toHaveAttribute('aria-pressed', 'true');
      await expect(readout(fig, 'cv-exact')).toHaveText('0.439');

      const cvNoise = await readoutVal(fig, 'cv-noise');
      expect(cvNoise).toBeGreaterThan(0.38);
      expect(cvNoise).toBeLessThan(0.5);

      // N_CHOICES = [16, 64, 256, 1024, 4096] -> index 0 is 16, index 4 is 4096 -> √(4096/16) = 16x
      await nButtons.nth(0).click();
      await expect(nButtons.nth(0)).toHaveAttribute('aria-pressed', 'true');
      await expect(readout(fig, 'n-sys')).toHaveText('16');
      const rel16 = await readoutVal(fig, 'rel-fluct');

      await nButtons.nth(4).click();
      await expect(nButtons.nth(4)).toHaveAttribute('aria-pressed', 'true');
      await expect(readout(fig, 'n-sys')).toHaveText('4096');
      const rel4096 = await readoutVal(fig, 'rel-fluct');

      const shrink = rel16 / rel4096;
      expect(shrink).toBeGreaterThan(15.5);
      expect(shrink).toBeLessThan(16.5);
    });

    test('transport mode: N2 viscosity varies < 1% across 0.1–1 MPa while λ drops 10x, and Perrin gives N_A ≈ 6.5e23', async ({
      page,
    }) => {
      const fig = await open(page, L.lang, 'fig-18-1b');
      const modes = fig.locator('[role=group]').nth(0).locator('.toggle');

      await modes.nth(1).click();
      await expect(modes.nth(1)).toHaveAttribute('aria-pressed', 'true');

      // GAS_LIST = ['He', 'N2', 'Ar'] -> index 1 is N2, initial pressure = 0.1 MPa
      const gasButtons = fig.locator('[role=group]').nth(1).locator('.toggle');
      await expect(gasButtons.nth(1)).toHaveAttribute('aria-pressed', 'true');
      await expect(readout(fig, 'p-mpa')).toHaveText('0.1 MPa');

      const eta01 = await readoutVal(fig, 'eta-nist');
      const mfp01 = await readoutVal(fig, 'mfp-nm');
      expect(Math.abs(eta01 - 17.89)).toBeLessThan(0.05);

      // Raise pressure from 0.1 MPa (log10 P = -1) to 1 MPa (log10 P = 0)
      const pSlider = fig.locator('input[type="range"]');
      await pSlider.fill('0');
      await expect(readout(fig, 'p-mpa')).toHaveText('1 MPa');

      const eta1 = await readoutVal(fig, 'eta-nist');
      const mfp1 = await readoutVal(fig, 'mfp-nm');
      expect(Math.abs(eta1 - eta01) / eta01).toBeLessThan(0.01);
      expect(mfp01 / mfp1).toBeGreaterThan(9.5);
      expect(mfp01 / mfp1).toBeLessThan(10.5);

      // Toggle Perrin 1909 overlay (3rd .group inside .sim-controls)
      const perrinBtn = fig.locator('.sim-controls > .group').nth(2).locator('.toggle');
      await perrinBtn.click();
      await expect(perrinBtn).toHaveAttribute('aria-pressed', 'true');
      await expect(readout(fig, 'perrin-var')).toBeVisible();

      const perrinVar = await readoutVal(fig, 'perrin-var');
      const perrinNa = await readoutVal(fig, 'perrin-na');
      expect(Math.abs(perrinVar - 50.4)).toBeLessThan(0.5);
      expect(Math.abs(perrinNa / 1e23 - 6.5)).toBeLessThan(0.2);
    });

    test('a prediction opens its flap and comes back in the summary', async ({ page }) => {
      await page.goto(`/${L.lang}/lessons/18-1/`);
      const predict = page.locator('[data-predict-id="pred-18-1"]');
      await predict.scrollIntoViewIfNeeded();
      await hydrated(predict);
      await predict.locator('.q-choice').nth(1).click();
      await predict.getByRole('button', { name: L.commit }).click();
      await expect(predict).toHaveClass(/is-open/);
      expect((await progress(page)).predictions['pred-18-1'].choice).toBe('1');
      await page.locator('.revisit').scrollIntoViewIfNeeded();
      await expect(page.locator('.revisit.right')).toBeVisible();
    });

    test('a numeric question grades in the page language', async ({ page }) => {
      await page.goto(`/${L.lang}/lessons/18-1/`);
      const card = page.locator('[data-qid="Q-18.1-persistent-walk-d-factor"]');
      await card.scrollIntoViewIfNeeded();
      await hydrated(card);
      await card.locator('input').fill('3');
      await card.locator('.q-actions .btn.primary').click();
      await expect(card.locator('.q-feedback.ok')).toBeVisible();
      await expect(card.locator('.q-verdict')).toHaveText(L.correct);
    });
  });
}

test('the two languages render lesson 18.1 the same, part for part', async ({ page }) => {
  const shape = async (lang: string) => {
    await page.goto(`/${lang}/lessons/18-1/`);
    return page.evaluate(() => ({
      spreads: document.querySelectorAll('.spread').length,
      blocks: [...document.querySelectorAll('[data-block]')].map((b) => (b as HTMLElement).dataset.block),
      examples: document.querySelectorAll('[data-block="example"]').length,
      formulas: document.querySelectorAll('.formula-card').length,
      steps: [...document.querySelectorAll<HTMLElement>('[data-step]')].map((s) => s.dataset.state),
      display: document.querySelectorAll('.katex-display').length,
      questions: [...document.querySelectorAll<HTMLElement>('[data-qid]')].map((q) => q.dataset.qid),
      figures: [...document.querySelectorAll('figure.fig')].map((f) => f.id),
      terms: document.querySelectorAll('.term').length,
    }));
  };
  expect(await shape('he')).toEqual(await shape('en'));
});
