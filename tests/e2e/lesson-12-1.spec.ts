/**
 * Lesson 12.1 (Partition functions) in both languages: structure and chapter-12 navigation, both
 * live figures draw and respond to controls and steps, PartitionMachine verifies O(h^2) central
 * differences, the floating-point roundoff wall, and harmonic-oscillator freeze-out, ParamagnetDome
 * verifies Curie's law vs exact tanh(x), the Schottky peak, the negative-temperature entropy dome,
 * and spin-solid thermal contact, the prediction loop, a graded numeric question, and a rendered
 * page that matches its translation part for part.
 */

import { expect, test, type Locator, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { freezeSteps, hydrated, inked, overflow, progress, walkSteps } from './helpers';

const LANGS = [
  { lang: 'en', dir: 'ltr', other: 'he', correct: 'Correct!', commit: 'This is my prediction' },
  { lang: 'he', dir: 'rtl', other: 'en', correct: 'נכון!', commit: 'זה החיזוי שלי' },
] as const;

const STEPS = (readFileSync('src/content/lessons/en/ch12/12-1-partition-functions.mdx', 'utf8').match(/<Step\b/g) ?? []).length;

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

/** Parse a readout number, including unicode minus (−), leading plus, and standard or Bagrut scientific notation. */
const parseNum = (t: string) => {
  const s = t
    .replace(/[\u200e\u200f\u2066-\u2069]/g, '')
    .trim()
    .replaceAll('−', '-');
  const bagrut = s.match(/^([+-]?\d+(?:\.\d+)?)·10([⁻⁰¹²³⁴⁵⁶⁷⁸⁹]+)$/);
  if (bagrut) {
    const exp = Number([...bagrut[2]].map((c) => SUP_MAP[c] ?? c).join(''));
    return Number(bagrut[1]) * 10 ** exp;
  }
  const m = s.match(/^[+-]?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/);
  return m ? Number(m[0]) : Number.NaN;
};

const readNum = async (fig: Locator, testId: string) => parseNum((await fig.getByTestId(testId).textContent()) ?? '');

/** Open the lesson with steps frozen and the figure reset to its base props. */
const open = async (page: Page, lang: string, id: string) => {
  await page.goto(`/${lang}/lessons/12-1/`);
  const fig = page.locator(`#${id}`);
  await fig.scrollIntoViewIfNeeded();
  await hydrated(fig.locator('canvas'));
  await freezeSteps(page);
  await fig.locator('.sim-tools .tool').first().click();
  return fig;
};

for (const L of LANGS) {
  test.describe(`lesson 12.1 (${L.lang})`, () => {
    test('renders in its language and direction with examples, prediction, lab, workbook, and home links', async ({ page }) => {
      const errors = errorsOf(page);
      await page.goto(`/${L.lang}/lessons/12-1/`);
      await expect(page.locator('html')).toHaveAttribute('lang', L.lang);
      await expect(page.locator('html')).toHaveAttribute('dir', L.dir);
      await expect(page.locator('.lang-switch')).toHaveAttribute('href', `/${L.other}/lessons/12-1/`);

      for (let i = 1; i <= 6; i++) {
        await expect(page.locator(`#ex-12-1-${i}`)).toBeVisible();
      }
      await expect(page.locator('[data-predict-id="pred-12-1"]')).toBeVisible();
      await expect(page.locator('[data-lab="12-partition-functions"]')).toBeVisible();
      await expect(page.locator('.lesson-workbook a')).toHaveAttribute('href', `/${L.lang}/workbook/12-1/`);
      expect(await overflow(page)).toBe(0);

      await page.goto(`/${L.lang}/`);
      const ch12 = page.locator('li[data-lesson-id="12.1"]');
      await expect(ch12).toHaveClass(/written/);
      await expect(ch12.locator(`a[href="/${L.lang}/lessons/12-1/"]`)).toBeVisible();
      await expect(ch12.locator(`a[href="/${L.lang}/practice/ch12/"]`)).toBeVisible();
      await expect(ch12.locator(`a[href="/${L.lang}/test/ch12/"]`)).toBeVisible();
      await expect(ch12.locator(`a[href="/${L.lang}/summary/ch12/"]`)).toBeVisible();
      expect(errors).toEqual([]);
    });

    test('both figures draw, every step runs, and nothing scrolls sideways', async ({ page }) => {
      const errors = errorsOf(page);
      await page.goto(`/${L.lang}/lessons/12-1/`);
      for (const fig of ['#fig-12-1a', '#fig-12-1b']) {
        const canvas = page.locator(`${fig} canvas`).first();
        await canvas.scrollIntoViewIfNeeded();
        await hydrated(canvas);
        await expect.poll(() => inked(canvas)).toBeGreaterThan(200);
      }
      expect(await walkSteps(page)).toBe(STEPS);
      expect(await overflow(page)).toBe(0);
      expect(errors).toEqual([]);
    });

    test('PartitionMachine: reconstructs from ln Z, hits the roundoff wall, fits O(h^2), and shows freeze-out', async ({ page }) => {
      const fig = await open(page, L.lang, 'fig-12-1a');
      const canvas = fig.locator('canvas').first();

      // Default reconstruct view (harmonic oscillator)
      await expect(fig.locator('[data-view="reconstruct"]')).toHaveAttribute('aria-pressed', 'true');
      await expect(fig.locator('[data-system="harmonic"]')).toHaveAttribute('aria-pressed', 'true');

      await fig.locator('[data-step="opt"]').click();
      await expect(fig.locator('[data-step="opt"]')).toHaveAttribute('aria-pressed', 'true');
      await expect.poll(() => readNum(fig, 'u-err')).toBeLessThan(1e-8);
      expect(await readNum(fig, 'f-diff')).toBeLessThan(1e-12);

      await fig.locator('[data-step="1e-8"]').click();
      await expect(fig.locator('[data-step="1e-8"]')).toHaveAttribute('aria-pressed', 'true');
      await expect.poll(() => readNum(fig, 'c-err')).toBeGreaterThan(0.1);

      // Step-tradeoff view: O(h^2) convergence order for both U and C
      await fig.locator('[data-view="step-tradeoff"]').click();
      await expect(fig.locator('[data-view="step-tradeoff"]')).toHaveAttribute('aria-pressed', 'true');
      await expect(fig.getByTestId('order-u')).toBeVisible();
      expect(await readNum(fig, 'order-u')).toBeCloseTo(2.0, 1);
      expect(await readNum(fig, 'order-c')).toBeCloseTo(2.0, 1);
      await expect.poll(() => inked(canvas)).toBeGreaterThan(200);

      // Freeze-out view at default k_B T / (hbar omega) = 1.0
      await fig.locator('[data-view="freeze-out"]').click();
      await expect(fig.locator('[data-view="freeze-out"]')).toHaveAttribute('aria-pressed', 'true');
      await expect(fig.getByTestId('osc-p0')).toBeVisible();
      const p0 = await readNum(fig, 'osc-p0');
      expect(p0).toBeGreaterThan(0);
      expect(p0).toBeLessThan(1);
      expect(await readNum(fig, 'osc-u')).toBeCloseTo(0.582, 2);
      expect(await readNum(fig, 'osc-c')).toBeCloseTo(0.921, 2);
      await expect.poll(() => inked(canvas)).toBeGreaterThan(200);
    });

    test('ParamagnetDome: Curie vs tanh, negative-T entropy dome, and heat flowing from spins to solid', async ({ page }) => {
      const fig = await open(page, L.lang, 'fig-12-1b');
      const canvas = fig.locator('canvas').first();

      // Default Curie view (fieldT = 1 T, tempK = 1 K): x = mu_B B / (k_B T) ≈ 0.6717
      await expect(fig.locator('[data-view="curie"]')).toHaveAttribute('aria-pressed', 'true');
      expect(await readNum(fig, 'mag-frac')).toBeCloseTo(0.586, 2);
      expect(await readNum(fig, 'curie-frac')).toBeCloseTo(0.672, 2);
      expect(await readNum(fig, 'fluct-rel')).toBeCloseTo(0.0437, 3);
      // Exact Schottky C / (N k_B) = (x / cosh x)^2 ≈ 0.296 at B = 1 T, T = 1 K
      expect(await readNum(fig, 'schottky-c')).toBeCloseTo(0.296, 2);

      // Dome view at default nFlipped = 85 -> inverted population, beta < 0, T ≈ -0.79 K
      await fig.locator('[data-view="dome"]').click();
      await expect(fig.locator('[data-view="dome"]')).toHaveAttribute('aria-pressed', 'true');
      await expect(fig.getByTestId('dome-n')).toBeVisible();
      expect(await readNum(fig, 'dome-n')).toBe(85);
      expect(await readNum(fig, 'dome-beta')).toBeLessThan(0);
      expect(await readNum(fig, 'dome-t')).toBeCloseTo(-0.79, 1);
      await expect.poll(() => inked(canvas)).toBeGreaterThan(200);

      // Contact view at default solidPreset = '1344': k* = 50, +35 quanta leave spins, Delta ln Omega > 1.5
      await fig.locator('[data-view="contact"]').click();
      await expect(fig.locator('[data-view="contact"]')).toHaveAttribute('aria-pressed', 'true');
      await expect(fig.getByTestId('contact-k-star')).toBeVisible();
      expect(await readNum(fig, 'contact-k-star')).toBe(50);
      expect(await readNum(fig, 'contact-q-out')).toBe(35);
      expect(await readNum(fig, 'contact-dln-omega')).toBeGreaterThan(1.5);

      // Switch to cold solid preset '0.56': k* = 22, +63 quanta leave spins
      await fig.locator('[data-preset="0.56"]').click();
      await expect(fig.locator('[data-preset="0.56"]')).toHaveAttribute('aria-pressed', 'true');
      await expect.poll(() => readNum(fig, 'contact-k-star')).toBe(22);
      expect(await readNum(fig, 'contact-q-out')).toBe(63);
      await expect.poll(() => inked(canvas)).toBeGreaterThan(200);
    });

    test('clicking steps drives both figures to their matching views', async ({ page }) => {
      await page.goto(`/${L.lang}/lessons/12-1/`);

      const figA = page.locator('#fig-12-1a');
      await figA.scrollIntoViewIfNeeded();
      await hydrated(figA.locator('canvas'));
      await page.locator('#oscillator-limits').click({ position: { x: 4, y: 4 } });
      await expect(figA.locator('[data-view="freeze-out"]')).toHaveAttribute('aria-pressed', 'true');
      await expect(figA.getByTestId('osc-u')).toBeVisible();

      const figB = page.locator('#fig-12-1b');
      await figB.scrollIntoViewIfNeeded();
      await hydrated(figB.locator('canvas'));
      await page.locator('#spin-solid-contact').click({ position: { x: 4, y: 4 } });
      await expect(figB.locator('[data-view="contact"]')).toHaveAttribute('aria-pressed', 'true');
      await expect(figB.getByTestId('contact-k-star')).toBeVisible();
    });

    test('a prediction opens its flap and comes back in the summary', async ({ page }) => {
      await page.goto(`/${L.lang}/lessons/12-1/`);
      const predict = page.locator('[data-predict-id="pred-12-1"]');
      await predict.scrollIntoViewIfNeeded();
      await hydrated(predict);
      await predict.locator('.q-choice').nth(1).click();
      await predict.getByRole('button', { name: L.commit }).click();
      await expect(predict).toHaveClass(/is-open/);
      expect((await progress(page)).predictions['pred-12-1'].choice).toBe('1');
      await page.locator('.revisit').scrollIntoViewIfNeeded();
      await expect(page.locator('.revisit.right')).toBeVisible();
    });

    test('a numeric question grades in the page language', async ({ page }) => {
      await page.goto(`/${L.lang}/lessons/12-1/`);
      const card = page.locator('[data-qid="Q-12.1-two-level-u-numeric"]');
      await card.scrollIntoViewIfNeeded();
      await hydrated(card);
      await card.locator('input').fill('0.1192');
      await card.locator('.q-actions .btn.primary').click();
      await expect(card.locator('.q-verdict')).toHaveText(L.correct);
    });
  });
}

test('the two languages render lesson 12.1 the same, part for part', async ({ page }) => {
  const shape = async (lang: string) => {
    await page.goto(`/${lang}/lessons/12-1/`);
    return page.evaluate(() => ({
      spreads: document.querySelectorAll('.spread').length,
      blocks: [...document.querySelectorAll<HTMLElement>('[data-block]')].map((b) => b.dataset.block),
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
