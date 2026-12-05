/**
 * Lesson 7.1 in both languages: both live figures draw, every step runs, CarnotEngine verifies
 * Carnot invariance across DOF, reversed Carnot COP_pump = COP_fridge + 1, and Otto shortfall,
 * EfficiencyBound verifies Gouy-Stodola W_lost = T_c S_gen, the 32-engine Carnot bound sweep,
 * and the free-expansion Clausius loop, plus the prediction loop, numeric grading, and EN/HE parity.
 */

import { expect, test, type Locator, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { freezeSteps, hydrated, inked, overflow, progress, walkSteps } from './helpers';

const LANGS = [
  { lang: 'en', dir: 'ltr', other: 'he', correct: 'Correct!', commit: 'This is my prediction' },
  { lang: 'he', dir: 'rtl', other: 'en', correct: 'נכון!', commit: 'זה החיזוי שלי' },
] as const;

const STEPS = (readFileSync('src/content/lessons/en/ch7/7-1-second-law.mdx', 'utf8').match(/<Step\b/g) ?? []).length;

const errorsOf = (page: Page) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  return errors;
};

const num = (t: string) => Number(t.trim().replaceAll('−', '-').replaceAll('+', '').replaceAll('%', ''));
const texts = (fig: Locator) => fig.locator('.gas-readout b.q').allTextContents();

const open = async (page: Page, lang: string, id: string) => {
  await page.goto(`/${lang}/lessons/7-1/`);
  const fig = page.locator(`#${id}`);
  await fig.scrollIntoViewIfNeeded();
  await hydrated(fig.locator('canvas'));
  await freezeSteps(page);
  await fig.locator('.sim-tools .tool').first().click();
  return fig;
};

for (const L of LANGS) {
  test.describe(`lesson 7.1 (${L.lang})`, () => {
    test('is in its language and direction, and links to its translation', async ({ page }) => {
      await page.goto(`/${L.lang}/lessons/7-1/`);
      await expect(page.locator('html')).toHaveAttribute('lang', L.lang);
      await expect(page.locator('html')).toHaveAttribute('dir', L.dir);
      await expect(page.locator('.lang-switch')).toHaveAttribute('href', `/${L.other}/lessons/7-1/`);
    });

    test('both figures draw, every step runs, and nothing scrolls sideways', async ({ page }) => {
      const errors = errorsOf(page);
      await page.goto(`/${L.lang}/lessons/7-1/`);
      for (const fig of ['#fig-7-1a', '#fig-7-1b']) {
        const canvas = page.locator(`${fig} canvas`).first();
        await canvas.scrollIntoViewIfNeeded();
        await hydrated(canvas);
        await expect.poll(() => inked(canvas)).toBeGreaterThan(200);
      }
      expect(await walkSteps(page)).toBe(STEPS);
      expect(await overflow(page)).toBe(0);
      expect(errors).toEqual([]);
    });

    test('CarnotEngine: Carnot invariance across DOF, reversed Carnot COP, and Otto shortfall', async ({ page }) => {
      const fig = await open(page, L.lang, 'fig-7-1a');
      const cycles = fig.locator('[role=group]').first().locator('.toggle');
      const dofs = fig.locator('[role=group]').nth(1).locator('.toggle');

      // Default: carnot, 600/300 K, f=3 -> η = 0.5000, η_Carnot = 0.5000, S_gen = 0.000
      await expect(cycles.nth(0)).toHaveAttribute('aria-pressed', 'true');
      const c3 = (await texts(fig)).map(num);
      expect(c3).toHaveLength(6);
      expect(c3[0]).toBeCloseTo(0.5, 4);
      expect(c3[1]).toBeCloseTo(0.5, 4);
      expect(c3[5]).toBeCloseTo(0.0, 3);

      // Switch to f = 5: Carnot efficiency must not move
      await dofs.nth(1).click();
      await expect(dofs.nth(1)).toHaveAttribute('aria-pressed', 'true');
      const c5 = (await texts(fig)).map(num);
      expect(c5[0]).toBeCloseTo(0.5, 4);
      expect(c5[1]).toBeCloseTo(0.5, 4);

      // Switch to refrigerator: COP_fridge = 1.00, COP_pump = 2.00 = COP_fridge + 1
      await cycles.nth(1).click();
      await expect(cycles.nth(1)).toHaveAttribute('aria-pressed', 'true');
      await expect.poll(async () => num((await texts(fig))[0])).toBeCloseTo(1.0, 2);
      const ref = (await texts(fig)).map(num);
      expect(ref[0]).toBeCloseTo(1.0, 2);
      expect(ref[1]).toBeCloseTo(2.0, 2);
      expect(ref[5]).toBeCloseTo(0.0, 3);

      // Switch to otto (f = 5 still active, r = 8): η_Otto = 0.565 < η_Carnot(300,2000) = 0.850
      await cycles.nth(2).click();
      await expect(cycles.nth(2)).toHaveAttribute('aria-pressed', 'true');
      await expect.poll(async () => Math.abs(num((await texts(fig))[0]) - 0.565)).toBeLessThan(0.01);
      const ot = (await texts(fig)).map(num);
      expect(ot[0]).toBeCloseTo(0.565, 2);
      expect(ot[1]).toBeCloseTo(0.85, 2);
      expect(ot[2]).toBeCloseTo(1230.4, 0);
      expect(ot[3]).toBeCloseTo(535.6, 0);
    });

    test('EfficiencyBound: Gouy-Stodola equality, 0 Carnot violations in sweep, and Clausius free-expansion loop', async ({ page }) => {
      const fig = await open(page, L.lang, 'fig-7-1b');
      const views = fig.locator('[role=group]').first().locator('.toggle');

      // View 0: gaps (default 600/300 K, gap = 40 K -> η = 0.3929, W_lost = T_c S_gen = 107.1 J)
      await expect(views.nth(0)).toHaveAttribute('aria-pressed', 'true');
      const g = (await texts(fig)).map(num);
      expect(g).toHaveLength(6);
      expect(g[0]).toBeCloseTo(0.3929, 3);
      expect(g[1]).toBeCloseTo(0.5, 3);
      expect(g[3]).toBeCloseTo(107.1, 0);
      expect(g[4]).toBeCloseTo(0.357, 2);
      expect(Math.abs(g[3] - g[5])).toBeLessThan(0.2);

      // View 1: sweep (32 engines, 0 violations, max ratio 1.000)
      await views.nth(1).click();
      await expect(views.nth(1)).toHaveAttribute('aria-pressed', 'true');
      await expect.poll(async () => (await texts(fig)).length).toBe(4);
      const sw = (await texts(fig)).map(num);
      expect(sw[0]).toBe(32);
      expect(sw[1]).toBe(0);
      expect(sw[2]).toBeCloseTo(1.0, 2);

      // View 2: clausius (lesson initial ratio r = 2.5, T = 300 K -> ΔS_free = +7.62, ΔS_loop = 0, ∮δQ/T = -7.62, S_gen = +7.62, W_lost = 2285.5 J)
      await views.nth(2).click();
      await expect(views.nth(2)).toHaveAttribute('aria-pressed', 'true');
      await expect.poll(async () => (await texts(fig)).length).toBe(5);
      const cl = (await texts(fig)).map(num);
      expect(cl[0]).toBeCloseTo(7.62, 1);
      expect(cl[1]).toBeCloseTo(0.0, 2);
      expect(cl[2]).toBeCloseTo(-7.62, 1);
      expect(cl[3]).toBeCloseTo(7.62, 1);
      expect(cl[4]).toBeCloseTo(2285.5, 0);
    });

    test('a prediction opens its flap and comes back in the summary', async ({ page }) => {
      await page.goto(`/${L.lang}/lessons/7-1/`);
      const predict = page.locator('[data-predict-id="pred-7-1"]');
      await predict.scrollIntoViewIfNeeded();
      await hydrated(predict);
      await predict.locator('.q-choice').nth(0).click();
      await predict.getByRole('button', { name: L.commit }).click();
      await expect(predict).toHaveClass(/is-open/);
      expect((await progress(page)).predictions['pred-7-1'].choice).toBe('0');
      await page.locator('.revisit').scrollIntoViewIfNeeded();
      await expect(page.locator('.revisit')).toBeVisible();
    });

    test('a numeric question grades in the page language', async ({ page }) => {
      await page.goto(`/${L.lang}/lessons/7-1/`);
      const card = page.locator('[data-qid="Q-7.1-power-station-eta"]');
      await card.scrollIntoViewIfNeeded();
      await hydrated(card);
      await card.locator('input').fill('0.6165');
      await card.locator('.q-actions .btn.primary').click();
      await expect(card.locator('.q-verdict')).toHaveText(L.correct);
    });
  });
}

test('the two languages render lesson 7.1 the same, part for part', async ({ page }) => {
  const shape = async (lang: string) => {
    await page.goto(`/${lang}/lessons/7-1/`);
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
