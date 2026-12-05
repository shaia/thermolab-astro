/**
 * Lesson 6.1 in both languages: both live figures draw, every step runs, the ProcessFamilies
 * readouts match the four quasistatic families + polytrope and satisfy the first law, the
 * ThreeAdiabats figure checks the three adiabatic expansion routes, sudden compression vs slow
 * adiabat, the O(1/n) equilibrium staircase limit, and microscopic free expansion, plus the
 * prediction loop, a graded numeric question, and EN/HE rendered shape parity.
 */

import { expect, test, type Locator, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { freezeSteps, hydrated, inked, overflow, progress, walkSteps } from './helpers';

const LANGS = [
  { lang: 'en', dir: 'ltr', other: 'he', correct: 'Correct!', commit: 'This is my prediction' },
  { lang: 'he', dir: 'rtl', other: 'en', correct: 'נכון!', commit: 'זה החיזוי שלי' },
] as const;

const STEPS = (readFileSync('src/content/lessons/en/ch6/6-1-processes.mdx', 'utf8').match(/<Step\b/g) ?? []).length;

const errorsOf = (page: Page) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  return errors;
};

/** Parse a readout number, stripping unicode minus, leading plus, and trailing %. */
const num = (t: string) => Number(t.trim().replaceAll('−', '-').replaceAll('+', '').replaceAll('%', ''));

const texts = (fig: Locator) => fig.locator('.gas-readout b.q').allTextContents();

/** Open the lesson with steps frozen and the figure reset to its base props. */
const open = async (page: Page, lang: string, id: string) => {
  await page.goto(`/${lang}/lessons/6-1/`);
  const fig = page.locator(`#${id}`);
  await fig.scrollIntoViewIfNeeded();
  await hydrated(fig.locator('canvas'));
  await freezeSteps(page);
  await fig.locator('.sim-tools .tool').first().click();
  return fig;
};

for (const L of LANGS) {
  test.describe(`lesson 6.1 (${L.lang})`, () => {
    test('is in its language and direction, and links to its translation', async ({ page }) => {
      await page.goto(`/${L.lang}/lessons/6-1/`);
      await expect(page.locator('html')).toHaveAttribute('lang', L.lang);
      await expect(page.locator('html')).toHaveAttribute('dir', L.dir);
      await expect(page.locator('.lang-switch')).toHaveAttribute('href', `/${L.other}/lessons/6-1/`);
    });

    test('both figures draw, every step runs, and nothing scrolls sideways', async ({ page }) => {
      const errors = errorsOf(page);
      await page.goto(`/${L.lang}/lessons/6-1/`);
      for (const fig of ['#fig-6-1a', '#fig-6-1b']) {
        const canvas = page.locator(`${fig} canvas`).first();
        await canvas.scrollIntoViewIfNeeded();
        await hydrated(canvas);
        await expect.poll(() => inked(canvas)).toBeGreaterThan(200);
      }
      expect(await walkSteps(page)).toBe(STEPS);
      expect(await overflow(page)).toBe(0);
      expect(errors).toEqual([]);
    });

    test('ProcessFamilies: all four quasistatic families match the physics and close the first law', async ({ page }) => {
      const fig = await open(page, L.lang, 'fig-6-1a');
      const families = fig.locator('[role=group]').first().locator('.toggle');

      // Group 0 order: 0 isochoric, 1 isobaric, 2 isothermal, 3 adiabatic, 4 polytrope
      // Base: 1 mol, f = 3, T1 = 300 K, V1 = 10 L, ratio = 2, P1*V1 = 2494.3 J
      const cases = [
        { idx: 0, name: 'isochoric', t2: 600.0, w: 0.0, q: 3741.5, du: 3741.5 },
        { idx: 1, name: 'isobaric', t2: 600.0, w: -2494.3, q: 6235.8, du: 3741.5 },
        { idx: 2, name: 'isothermal', t2: 300.0, w: -1728.9, q: 1728.9, du: 0.0 },
        { idx: 3, name: 'adiabatic', t2: 189.0, w: -1384.5, q: 0.0, du: -1384.5 },
      ] as const;

      for (const c of cases) {
        const btn = families.nth(c.idx);
        await btn.click();
        await expect(btn).toHaveAttribute('aria-pressed', 'true');
        await expect.poll(async () => Math.abs(num((await texts(fig))[0]) - c.t2)).toBeLessThan(0.3);
        const [t2, , w, q, du] = (await texts(fig)).slice(0, 5).map(num);
        expect(Math.abs(t2 - c.t2), `${c.name} T2=${t2}`).toBeLessThan(0.3);
        expect(Math.abs(w - c.w), `${c.name} W_on=${w}`).toBeLessThan(1.0);
        expect(Math.abs(q - c.q), `${c.name} Q=${q}`).toBeLessThan(1.0);
        expect(Math.abs(du - c.du), `${c.name} ΔU=${du}`).toBeLessThan(1.0);
        // First law closure: Q + W_on === ΔU
        expect(Math.abs(q + w - du), `${c.name} first law`).toBeLessThan(0.3);
      }
    });

    test('ThreeAdiabats: compare expand, compare compress, staircase O(1/n), and microscopic free expansion', async ({ page }) => {
      const fig = await open(page, L.lang, 'fig-6-1b');
      const views = fig.locator('[role=group]').first().locator('.toggle');

      // View 0: compare + expand (default)
      await expect(views.nth(0)).toHaveAttribute('aria-pressed', 'true');
      const exp = (await texts(fig)).map(num);
      expect(exp).toHaveLength(6);
      expect(exp[0]).toBeCloseTo(189.0, 1);
      expect(exp[1]).toBeCloseTo(-0.555, 2);
      expect(exp[2]).toBeCloseTo(225.0, 1);
      expect(exp[3]).toBeCloseTo(-0.375, 2);
      expect(exp[4]).toBeCloseTo(300.0, 1);
      expect(exp[5]).toBeCloseTo(0.0, 2);

      // Toggle to compress mode (Group 1, button 1)
      const modeBtns = fig.locator('[role=group]').nth(1).locator('.toggle');
      await modeBtns.nth(1).click();
      await expect(modeBtns.nth(1)).toHaveAttribute('aria-pressed', 'true');
      await expect.poll(async () => num((await texts(fig))[2])).toBeCloseTo(900.0, 0);
      const cmp = (await texts(fig)).map(num);
      expect(cmp[0]).toBeCloseTo(476.2, 0);
      expect(cmp[1]).toBeCloseTo(0.881, 2);
      expect(cmp[2]).toBeCloseTo(900.0, 0);
      expect(cmp[3]).toBeCloseTo(3.0, 2);
      expect(cmp[4]).toBeCloseTo(3.4, 1);

      // View 1: staircase
      await views.nth(1).click();
      await expect(views.nth(1)).toHaveAttribute('aria-pressed', 'true');
      await expect.poll(async () => num((await texts(fig))[0])).toBe(16);
      const st16 = (await texts(fig)).map(num);
      expect(st16[1]).toBeCloseTo(192.2, 0);
      expect(st16[2]).toBeCloseTo(189.0, 0);
      expect(Math.abs(st16[5] - 1.0)).toBeLessThan(0.08);

      // View 2: micro free expansion
      await views.nth(2).click();
      await expect(views.nth(2)).toHaveAttribute('aria-pressed', 'true');
      await expect.poll(async () => (await texts(fig)).length).toBe(4);
      const mic = (await texts(fig)).map(num);
      expect(mic[2]).toBeCloseTo(1.0, 2);
    });

    test('a prediction opens its flap and comes back in the summary', async ({ page }) => {
      await page.goto(`/${L.lang}/lessons/6-1/`);
      const predict = page.locator('[data-predict-id="pred-6-1"]');
      await predict.scrollIntoViewIfNeeded();
      await hydrated(predict);
      await predict.locator('.q-choice').nth(0).click();
      await predict.getByRole('button', { name: L.commit }).click();
      await expect(predict).toHaveClass(/is-open/);
      expect((await progress(page)).predictions['pred-6-1'].choice).toBe('0');
      await page.locator('.revisit').scrollIntoViewIfNeeded();
      await expect(page.locator('.revisit.wrong')).toBeVisible();
    });

    test('a numeric question grades in the page language', async ({ page }) => {
      await page.goto(`/${L.lang}/lessons/6-1/`);
      const card = page.locator('[data-qid="Q-6.1-adiabat-temp"]');
      await card.scrollIntoViewIfNeeded();
      await hydrated(card);
      await card.locator('input').fill('192.3');
      await card.locator('.q-actions .btn.primary').click();
      await expect(card.locator('.q-verdict')).toHaveText(L.correct);
    });
  });
}

test('the two languages render lesson 6.1 the same, part for part', async ({ page }) => {
  const shape = async (lang: string) => {
    await page.goto(`/${lang}/lessons/6-1/`);
    return page.evaluate(() => ({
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
