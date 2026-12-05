/**
 * Lesson 8.1 in both languages: both live figures draw, every step runs, the Ehrenfest urn
 * figure matches its default figureProps on reset and tightens σ/N to 0.0250 on the N = 400
 * step, the multiplicity figure switches across all three views (peak, Stirling & extensivity,
 * two subsystems) with verified quantitative readouts, the prediction loop, a graded numeric
 * question, and a rendered page that matches its translation part for part.
 */

import { expect, test, type Locator, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { freezeSteps, hydrated, inked, overflow, progress, walkSteps } from './helpers';

const LANGS = [
  { lang: 'en', dir: 'ltr', other: 'he', correct: 'Correct!', commit: 'This is my prediction' },
  { lang: 'he', dir: 'rtl', other: 'en', correct: 'נכון!', commit: 'זה החיזוי שלי' },
] as const;

const STEPS = (readFileSync('src/content/lessons/en/ch8/8-1-multiplicity.mdx', 'utf8').match(/<Step\b/g) ?? []).length;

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

/** Parse a readout number, including unicode minus, leading plus, and Bagrut scientific notation (a·10ⁿ). */
const num = (t: string) => {
  const s = t.trim().replaceAll('−', '-').replaceAll('+', '');
  const m = s.match(/^(-?\d+(?:\.\d+)?)·10([⁻⁰¹²³⁴⁵⁶⁷⁸⁹]+)$/);
  if (m) {
    const exp = Number([...m[2]].map((c) => SUP_MAP[c] ?? c).join(''));
    return Number(m[1]) * 10 ** exp;
  }
  return Number(s);
};

const texts = (fig: Locator) => fig.locator('.gas-readout b.q').allTextContents();

/** Open the lesson with steps frozen and the figure reset to its base props. */
const open = async (page: Page, lang: string, id: string) => {
  await page.goto(`/${lang}/lessons/8-1/`);
  const fig = page.locator(`#${id}`);
  await fig.scrollIntoViewIfNeeded();
  await hydrated(fig.locator('canvas'));
  await freezeSteps(page);
  await fig.locator('.sim-tools .tool').first().click();
  return fig;
};

for (const L of LANGS) {
  test.describe(`lesson 8.1 (${L.lang})`, () => {
    test('is in its language and direction, and links to its translation', async ({ page }) => {
      await page.goto(`/${L.lang}/lessons/8-1/`);
      await expect(page.locator('html')).toHaveAttribute('lang', L.lang);
      await expect(page.locator('html')).toHaveAttribute('dir', L.dir);
      await expect(page.locator('.lang-switch')).toHaveAttribute('href', `/${L.other}/lessons/8-1/`);
    });

    test('both figures draw, every step runs, and nothing scrolls sideways', async ({ page }) => {
      const errors = errorsOf(page);
      await page.goto(`/${L.lang}/lessons/8-1/`);
      for (const fig of ['#fig-8-1a', '#fig-8-1b']) {
        const canvas = page.locator(`${fig} canvas`).first();
        await canvas.scrollIntoViewIfNeeded();
        await hydrated(canvas);
        const box = await canvas.boundingBox();
        expect(box && box.width > 0 && box.height > 0, `${fig} canvas size`).toBe(true);
        await expect.poll(() => inked(canvas)).toBeGreaterThan(200);
      }
      expect(await walkSteps(page)).toBe(STEPS);
      expect(await overflow(page)).toBe(0);
      expect(errors).toEqual([]);
    });

    test('urn: N = 400 step tightens σ/N to 0.0250 and reset restores default figureProps', async ({ page }) => {
      await page.goto(`/${L.lang}/lessons/8-1/`);
      const fig = page.locator('#fig-8-1a');
      await fig.scrollIntoViewIfNeeded();
      await hydrated(fig.locator('canvas'));

      // Click the N = 400 step (nObjects=400, nStart=400, nSteps=40000, seed=42) before freezing steps
      await page.locator('#urn-large').click();
      await freezeSteps(page);
      await fig.locator('canvas').scrollIntoViewIfNeeded();

      await expect(fig.locator('.slider output').first()).toHaveText('400');
      await expect(fig.locator('.slider output').nth(1)).toHaveText('1.00');
      await expect.poll(async () => (await texts(fig))[3]).toBe('0.0250');

      // Readout order in EhrenfestUrn.tsx: [n, n/N, ln Ω, σ/N, late-half ⟨n/N⟩, late-half s(n/N)]
      const large = (await texts(fig)).map(num);
      expect(large).toHaveLength(6);
      expect(large[0]).toBe(200);
      expect(large[1]).toBeCloseTo(0.5, 3);
      expect(large[2]).toBeCloseTo(274.0, 1);
      expect(large[3]).toBeCloseTo(0.025, 4);
      // Exact lateMeanFrac = 0.49854, displayed to 3 decimals as 0.499
      expect(Math.abs(large[4] - 0.4985)).toBeLessThan(0.002);
      expect(large[5]).toBeCloseTo(0.0239, 4);

      // Reset to lesson figureProps (nObjects=200, nStart=200, nSteps=4000, seed=7)
      await fig.locator('.sim-tools .tool').first().click();
      await expect(fig.locator('.slider output').first()).toHaveText('200');
      await expect(fig.locator('.slider output').nth(1)).toHaveText('1.00');
      await expect.poll(async () => (await texts(fig))[3]).toBe('0.0354');

      const base = (await texts(fig)).map(num);
      expect(base).toHaveLength(6);
      expect(base[0]).toBe(98);
      expect(base[1]).toBeCloseTo(0.49, 3);
      expect(base[2]).toBeCloseTo(135.7, 1);
      expect(base[3]).toBeCloseTo(0.0354, 4);
      expect(base[4]).toBeCloseTo(0.508, 3);
      expect(base[5]).toBeCloseTo(0.0449, 4);
    });

    test('multiplicity figure: all three views switch cleanly and display exact readouts', async ({ page }) => {
      const fig = await open(page, L.lang, 'fig-8-1b');
      // VIEW_LIST order in MultiplicityPeak.tsx: 0 peak, 1 stirling, 2 subsystems
      const views = fig.locator('[role=group]').first().locator('.toggle');
      await expect(views).toHaveCount(3);

      // View 0: peak (nObjects=100, offsetFrac=0.10 -> nMark=60)
      // Readouts: [N, σ/(N/2), ln Ω_peak, ln(Ω/Ω_peak), Ω/Ω_peak]
      await expect(views.nth(0)).toHaveAttribute('aria-pressed', 'true');
      await expect(fig.locator('.slider output').first()).toHaveText('100');
      await expect(fig.locator('.slider output').nth(1)).toHaveText('+0.10');
      const peak = (await texts(fig)).map(num);
      expect(peak).toHaveLength(5);
      expect(peak[0]).toBe(100);
      expect(peak[1]).toBeCloseTo(0.1, 4);
      expect(peak[2]).toBeCloseTo(66.78, 2);
      expect(peak[3]).toBeCloseTo(-1.99, 2);
      expect(peak[4]).toBeCloseTo(0.1362, 4);

      // View 1: stirling (nHalf=200)
      // Readouts: [N, 2-term err, 3-term err, 1/(12N), extensivity gap %]
      await views.nth(1).click();
      await expect(views.nth(1)).toHaveAttribute('aria-pressed', 'true');
      await expect.poll(async () => num((await texts(fig))[0])).toBe(200);
      await expect(fig.locator('.slider output').first()).toHaveText('200');
      const stirling = (await texts(fig)).map(num);
      expect(stirling).toHaveLength(5);
      expect(stirling[0]).toBe(200);
      expect(stirling[1]).toBeCloseTo(3.569, 3);
      expect(stirling[2]).toBeCloseTo(4.17e-4, 6);
      expect(stirling[3]).toBeCloseTo(4.17e-4, 6);
      expect(stirling[4]).toBeCloseTo(0.923, 3);

      // View 2: subsystems (N=300 each, nL=145, nR0=280)
      // Readouts: [ln Ω_L(final), ΔS_L/k_B, ΔS_R/k_B, ΔS_tot/k_B]
      await views.nth(2).click();
      await expect(views.nth(2)).toHaveAttribute('aria-pressed', 'true');
      await expect.poll(async () => (await texts(fig)).length).toBe(4);
      await expect(fig.locator('.slider output').first()).toHaveText('145');
      await expect(fig.locator('.slider output').nth(1)).toHaveText('280');
      const sub = (await texts(fig)).map(num);
      expect(sub).toHaveLength(4);
      expect(sub[0]).toBeCloseTo(204.7, 2);
      expect(sub[1]).toBeCloseTo(-0.17, 2);
      expect(sub[1]).toBeLessThan(0);
      expect(sub[2]).toBeCloseTo(133.77, 2);
      expect(sub[3]).toBeCloseTo(133.61, 2);
      expect(sub[3]).toBeGreaterThan(0);
      // Additivity closure: ΔS_L + ΔS_R === ΔS_tot (within 2-decimal readout rounding)
      expect(Math.abs(sub[1] + sub[2] - sub[3])).toBeLessThan(0.02);

      // Reset returns to the default peak view
      await fig.locator('.sim-tools .tool').first().click();
      await expect(views.nth(0)).toHaveAttribute('aria-pressed', 'true');
    });

    test('a prediction opens its flap and comes back in the summary', async ({ page }) => {
      await page.goto(`/${L.lang}/lessons/8-1/`);
      const predict = page.locator('[data-predict-id="pred-8-1"]');
      await predict.scrollIntoViewIfNeeded();
      await hydrated(predict);
      await predict.locator('.q-choice').nth(1).click();
      await predict.getByRole('button', { name: L.commit }).click();
      await expect(predict).toHaveClass(/is-open/);
      expect((await progress(page)).predictions['pred-8-1'].choice).toBe('1');
      await page.locator('.revisit').scrollIntoViewIfNeeded();
      await expect(page.locator('.revisit.right')).toBeVisible();
    });

    test('a numeric question grades in the page language', async ({ page }) => {
      await page.goto(`/${L.lang}/lessons/8-1/`);
      const card = page.locator('[data-qid="Q-8.1-million-width"]');
      await card.scrollIntoViewIfNeeded();
      await hydrated(card);
      await card.locator('input').fill('0.001');
      await card.locator('.q-actions .btn.primary').click();
      await expect(card.locator('.q-verdict')).toHaveText(L.correct);
    });
  });
}

test('the two languages render lesson 8.1 the same, part for part', async ({ page }) => {
  const shape = async (lang: string) => {
    await page.goto(`/${lang}/lessons/8-1/`);
    return page.evaluate(() => ({
      spreads: document.querySelectorAll('.spread').length,
      blocks: [...document.querySelectorAll('[data-block]')].map((b) => (b as HTMLElement).dataset.block),
      steps: [...document.querySelectorAll<HTMLElement>('[data-step]')].map((s) => s.dataset.state),
      display: document.querySelectorAll('.katex-display').length,
      questions: [...document.querySelectorAll<HTMLElement>('[data-qid]')].map((q) => q.dataset.qid),
      figures: [...document.querySelectorAll('figure.fig')].map((f) => f.id),
      terms: document.querySelectorAll('.term').length,
    }));
  };
  expect(await shape('he')).toEqual(await shape('en'));
});
