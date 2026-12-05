/**
 * Lesson 11.1 in both languages: structure and links (6 worked examples, prediction, lab, workbook
 * and practice links), both live figures draw, every step runs, JointMarginal exact combinatorial
 * readouts (joint, bath growth, same-energy), BoltzmannConvergence scaling/curvature/two-level/ISA
 * atmosphere readouts, step-driven view transitions, prediction flap + localStorage + revisit,
 * graded numeric question, and EN/HE part-for-part parity.
 */

import { expect, test, type Locator, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { freezeSteps, hydrated, inked, overflow, progress, walkSteps } from './helpers';

const LANGS = [
  { lang: 'en', dir: 'ltr', other: 'he', correct: 'Correct!', commit: 'This is my prediction' },
  { lang: 'he', dir: 'rtl', other: 'en', correct: 'נכון!', commit: 'זה החיזוי שלי' },
] as const;

const STEPS = (readFileSync('src/content/lessons/en/ch11/11-1-ensembles.mdx', 'utf8').match(/<Step\b/g) ?? []).length;

const errorsOf = (page: Page) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  return errors;
};

/** Parse a readout number, including unicode minus (\u2212) and scientific notation. */
const num = (t: string | null) => Number((t ?? '').trim().replaceAll('\u2212', '-').replace(/^\+/, ''));

const readNum = async (fig: Locator, testId: string) => num(await fig.getByTestId(testId).textContent());

/** Open the lesson with steps frozen and the target figure reset to its base props. */
const open = async (page: Page, lang: string, id: string) => {
  await page.goto(`/${lang}/lessons/11-1/`);
  const fig = page.locator(`#${id}`);
  await fig.scrollIntoViewIfNeeded();
  await hydrated(fig.locator('canvas'));
  await freezeSteps(page);
  await fig.locator('.sim-tools .tool').first().click();
  return fig;
};

for (const L of LANGS) {
  test.describe(`lesson 11.1 (${L.lang})`, () => {
    test('renders in its language and direction with examples, predict, lab, and workbook/practice links', async ({ page }) => {
      const errors = errorsOf(page);
      await page.goto(`/${L.lang}/lessons/11-1/`);
      await expect(page.locator('html')).toHaveAttribute('lang', L.lang);
      await expect(page.locator('html')).toHaveAttribute('dir', L.dir);
      await expect(page.locator('.lang-switch')).toHaveAttribute('href', `/${L.other}/lessons/11-1/`);

      for (let k = 1; k <= 6; k++) {
        await expect(page.locator(`#ex-11-1-${k}`)).toBeVisible();
      }
      await expect(page.locator('[data-predict-id="pred-11-1"]')).toBeVisible();
      await expect(page.locator('[data-lab="11-ensembles"]')).toBeVisible();
      await expect(page.locator('.lesson-workbook a')).toHaveAttribute('href', `/${L.lang}/workbook/11-1/`);
      expect(await overflow(page)).toBe(0);

      // Module 11 contents entry exposes the lesson and its practice/test/summary links
      await page.goto(`/${L.lang}/`);
      const entry = page.locator('[data-lesson-id="11.1"]');
      await expect(entry.locator('> a')).toHaveAttribute('href', `/${L.lang}/lessons/11-1/`);
      await expect(entry.locator(`.chapter-tools a[href="/${L.lang}/practice/ch11/"]`)).toBeVisible();
      await expect(entry.locator(`.chapter-tools a[href="/${L.lang}/test/ch11/"]`)).toBeVisible();
      await expect(entry.locator(`.chapter-tools a[href="/${L.lang}/summary/ch11/"]`)).toBeVisible();
      expect(errors).toEqual([]);
    });

    test('both figures draw, every step runs, and nothing scrolls sideways', async ({ page }) => {
      const errors = errorsOf(page);
      await page.goto(`/${L.lang}/lessons/11-1/`);
      for (const fig of ['#fig-11-1a', '#fig-11-1b']) {
        const canvas = page.locator(`${fig} canvas`).first();
        await canvas.scrollIntoViewIfNeeded();
        await hydrated(canvas);
        await expect.poll(() => inked(canvas)).toBeGreaterThan(200);
      }
      expect(await walkSteps(page)).toBe(STEPS);
      expect(await overflow(page)).toBe(0);
      expect(errors).toEqual([]);
    });

    test('fig-11-1a (JointMarginal): exact counts, bath growth, einstein-3, and same-energy comparison', async ({ page }) => {
      const errors = errorsOf(page);
      const fig = await open(page, L.lang, 'fig-11-1a');
      const canvas = fig.locator('canvas').first();

      // Default joint view: two-level, N_bath = 3 -> Omega_tot = 16, p1 = 0.375, Boltzmann = 0.333
      await expect(fig.locator('[data-view="joint"]')).toHaveAttribute('aria-pressed', 'true');
      await expect(fig.locator('[data-system="two-level"]')).toHaveAttribute('aria-pressed', 'true');
      await expect(fig.locator('[data-nbath="3"]')).toHaveAttribute('aria-pressed', 'true');
      await expect(fig.getByTestId('omega-tot')).toHaveText('16');
      expect(await readNum(fig, 'p-focus')).toBeCloseTo(0.375, 3);
      expect(await readNum(fig, 'p-boltz')).toBeCloseTo(0.333, 3);

      // N_bath = 6 -> Omega_tot = 714, p1 ≈ 0.353
      await fig.locator('[data-nbath="6"]').click();
      await expect(fig.locator('[data-nbath="6"]')).toHaveAttribute('aria-pressed', 'true');
      await expect(fig.getByTestId('omega-tot')).toHaveText('714');
      expect(await readNum(fig, 'p-focus')).toBeCloseTo(0.353, 3);

      // N_bath = 1000 -> max|P - P^B| < 0.001
      await fig.locator('[data-nbath="1000"]').click();
      await expect(fig.locator('[data-nbath="1000"]')).toHaveAttribute('aria-pressed', 'true');
      await expect.poll(() => readNum(fig, 'max-gap')).toBeLessThan(0.001);

      // Growth view with 3-oscillator Einstein solid draws cleanly without errors
      await fig.locator('[data-view="growth"]').click();
      await expect(fig.locator('[data-view="growth"]')).toHaveAttribute('aria-pressed', 'true');
      await fig.locator('[data-system="einstein-3"]').click();
      await expect(fig.locator('[data-system="einstein-3"]')).toHaveAttribute('aria-pressed', 'true');
      await expect.poll(() => inked(canvas)).toBeGreaterThan(200);

      // Same-energy view (Q = 100): p1 drops across N = 25, 100, 400
      await fig.locator('[data-view="same-energy"]').click();
      await expect(fig.locator('[data-view="same-energy"]')).toHaveAttribute('aria-pressed', 'true');
      await expect(fig.getByTestId('p1-n25')).toBeVisible();
      expect(await readNum(fig, 'p1-n25')).toBeCloseTo(0.446, 3);
      expect(await readNum(fig, 'p1-n100')).toBeCloseTo(0.334, 3);
      expect(await readNum(fig, 'p1-n400')).toBeCloseTo(0.167, 3);
      await expect.poll(() => inked(canvas)).toBeGreaterThan(200);
      expect(errors).toEqual([]);
    });

    test('fig-11-1b (BoltzmannConvergence): 1/N scaling, two-level canonical limit, and ISO 2533 atmosphere', async ({ page }) => {
      const errors = errorsOf(page);
      const fig = await open(page, L.lang, 'fig-11-1b');
      const canvas = fig.locator('canvas').first();

      // Scaling view at N_bath = 100
      await expect(fig.locator('[data-view="scaling"]')).toHaveAttribute('aria-pressed', 'true');
      await fig.locator('[data-bath="100"]').click();
      await expect(fig.locator('[data-bath="100"]')).toHaveAttribute('aria-pressed', 'true');
      expect(await readNum(fig, 'slope-two')).toBeCloseTo(-1.004, 2);
      expect(await readNum(fig, 'slope-solid')).toBeCloseTo(-1.002, 2);
      expect(await readNum(fig, 'corr-meas-k4')).toBeCloseTo(-0.0403, 3);
      expect(await readNum(fig, 'corr-pred-k4')).toBeCloseTo(-0.0395, 3);

      // Two-level view: probabilities sum to 1 and excited occupation stays below 0.5
      await fig.locator('[data-view="two-level"]').click();
      await expect(fig.locator('[data-view="two-level"]')).toHaveAttribute('aria-pressed', 'true');
      await expect(fig.getByTestId('tl-p0')).toBeVisible();
      const p0 = await readNum(fig, 'tl-p0');
      const p1 = await readNum(fig, 'tl-p1');
      expect(p0 + p1).toBeCloseTo(1, 2);
      expect(p1).toBeGreaterThan(0);
      expect(p1).toBeLessThan(0.5);
      await expect.poll(() => inked(canvas)).toBeGreaterThan(200);

      // Atmosphere view (default 4.8 km): stratosphere H = 6.34 km, M = 28.96 g/mol, P_ISA < P_iso
      await fig.locator('[data-view="atmosphere"]').click();
      await expect(fig.locator('[data-view="atmosphere"]')).toHaveAttribute('aria-pressed', 'true');
      await expect(fig.getByTestId('atm-h-strat')).toBeVisible();
      expect(await readNum(fig, 'atm-h-strat')).toBeCloseTo(6.34, 2);
      expect(await readNum(fig, 'atm-molar')).toBeCloseTo(28.96, 2);
      const pIsa = await readNum(fig, 'atm-p-isa');
      const pIso = await readNum(fig, 'atm-p-iso');
      expect(pIsa).toBeLessThan(pIso);
      await expect.poll(() => inked(canvas)).toBeGreaterThan(200);
      expect(errors).toEqual([]);
    });

    test('clicking steps drives fig-11-1a to same-energy and fig-11-1b to two-level', async ({ page }) => {
      await page.goto(`/${L.lang}/lessons/11-1/`);

      const figA = page.locator('#fig-11-1a');
      await figA.scrollIntoViewIfNeeded();
      await hydrated(figA.locator('canvas'));
      await page.locator('#same-energy-baths').click();
      await expect(figA.locator('[data-view="same-energy"]')).toHaveAttribute('aria-pressed', 'true');

      const figB = page.locator('#fig-11-1b');
      await figB.scrollIntoViewIfNeeded();
      await hydrated(figB.locator('canvas'));
      await page.locator('#two-level-limits').click();
      await expect(figB.locator('[data-view="two-level"]')).toHaveAttribute('aria-pressed', 'true');
    });

    test('prediction #pred-11-1 opens its flap, commits choice 1 to localStorage, and returns in summary', async ({ page }) => {
      await page.goto(`/${L.lang}/lessons/11-1/`);
      const predict = page.locator('[data-predict-id="pred-11-1"]');
      await predict.scrollIntoViewIfNeeded();
      await hydrated(predict);
      await predict.locator('.q-choice').nth(1).click();
      await predict.getByRole('button', { name: L.commit }).click();
      await expect(predict).toHaveClass(/is-open/);
      expect((await progress(page)).predictions['pred-11-1'].choice).toBe('1');
      await page.locator('.revisit').scrollIntoViewIfNeeded();
      await expect(page.locator('.revisit.right')).toBeVisible();
    });

    test('numeric question Q-11.1-hand-count-3-3 grades in the page language', async ({ page }) => {
      await page.goto(`/${L.lang}/lessons/11-1/`);
      const card = page.locator('[data-qid="Q-11.1-hand-count-3-3"]');
      await card.scrollIntoViewIfNeeded();
      await hydrated(card);
      await card.locator('input').fill('0.375');
      await card.locator('.q-actions .btn.primary').click();
      await expect(card.locator('.q-verdict')).toHaveText(L.correct);
    });
  });
}

test('the two languages render lesson 11.1 the same, part for part', async ({ page }) => {
  const shape = async (lang: string) => {
    await page.goto(`/${lang}/lessons/11-1/`);
    return page.evaluate(() => ({
      spreads: document.querySelectorAll('.spread').length,
      blocks: [...document.querySelectorAll('[data-block]')].map((b) => (b as HTMLElement).dataset.block),
      examples: [...document.querySelectorAll<HTMLElement>('[data-block="example"]')].map((e) => e.id),
      steps: [...document.querySelectorAll<HTMLElement>('[data-step]')].map((s) => s.dataset.state),
      formulas: document.querySelectorAll('.formula-card').length,
      display: document.querySelectorAll('.katex-display').length,
      questions: [...document.querySelectorAll<HTMLElement>('[data-qid]')].map((q) => q.dataset.qid),
      figures: [...document.querySelectorAll('figure.fig')].map((f) => f.id),
      terms: document.querySelectorAll('.term').length,
    }));
  };
  expect(await shape('he')).toEqual(await shape('en'));
});
