/**
 * Lesson 5.1 in both languages: both live figures draw, every step runs, the paths figure's readouts
 * match the physics and satisfy the first law across all four routes, the cycle/sudden/quadrature
 * figure verifies engine vs refrigerator signs, sudden compression dissipation, and O(h^2) trapezoid
 * convergence, the prediction loop, a graded numeric question, and a rendered page that matches its
 * translation part for part.
 */

import { expect, test, type Locator, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { freezeSteps, hydrated, inked, overflow, progress, walkSteps } from './helpers';

const LANGS = [
  { lang: 'en', dir: 'ltr', other: 'he', correct: 'Correct!', commit: 'This is my prediction' },
  { lang: 'he', dir: 'rtl', other: 'en', correct: 'נכון!', commit: 'זה החיזוי שלי' },
] as const;

const STEPS = (readFileSync('src/content/lessons/en/ch5/5-1-work-paths.mdx', 'utf8').match(/<Step\b/g) ?? []).length;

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
  await page.goto(`/${lang}/lessons/5-1/`);
  const fig = page.locator(`#${id}`);
  await fig.scrollIntoViewIfNeeded();
  await hydrated(fig.locator('canvas'));
  await freezeSteps(page);
  await fig.locator('.sim-tools .tool').first().click();
  return fig;
};

for (const L of LANGS) {
  test.describe(`lesson 5.1 (${L.lang})`, () => {
    test('is in its language and direction, and links to its translation', async ({ page }) => {
      await page.goto(`/${L.lang}/lessons/5-1/`);
      await expect(page.locator('html')).toHaveAttribute('lang', L.lang);
      await expect(page.locator('html')).toHaveAttribute('dir', L.dir);
      await expect(page.locator('.lang-switch')).toHaveAttribute('href', `/${L.other}/lessons/5-1/`);
    });

    test('both figures draw, every step runs, and nothing scrolls sideways', async ({ page }) => {
      const errors = errorsOf(page);
      await page.goto(`/${L.lang}/lessons/5-1/`);
      for (const fig of ['#fig-5-1a', '#fig-5-1b']) {
        const canvas = page.locator(`${fig} canvas`).first();
        await canvas.scrollIntoViewIfNeeded();
        await hydrated(canvas);
        await expect.poll(() => inked(canvas)).toBeGreaterThan(200);
      }
      expect(await walkSteps(page)).toBe(STEPS);
      expect(await overflow(page)).toBe(0);
      expect(errors).toEqual([]);
    });

    test('paths: all four standard routes match the physics readouts and close the first law', async ({ page }) => {
      const fig = await open(page, L.lang, 'fig-5-1a');
      const routes = fig.locator('[role=group]').first().locator('.toggle');

      // ROUTE_LIST order in PvPaths.tsx: 0 isotherm, 1 isobar-first, 2 isochore-first, 3 adiabat
      const cases = [
        { idx: 0, name: 'isotherm', w: -1386, du: 0, q: 1386 },
        { idx: 1, name: 'isobar-first', w: -2000, du: 0, q: 2000 },
        { idx: 2, name: 'isochore-first', w: -1000, du: 0, q: 1000 },
        { idx: 3, name: 'adiabat', w: -1110, du: -1110, q: 0 },
      ] as const;

      for (const c of cases) {
        const btn = routes.nth(c.idx);
        await btn.click();
        await expect(btn).toHaveAttribute('aria-pressed', 'true');
        await expect.poll(async () => Math.abs(num((await texts(fig))[0]) - c.w)).toBeLessThan(1);
        const [w, du, q] = (await texts(fig)).slice(0, 3).map(num);
        expect(Math.abs(w - c.w), `${c.name} W_on=${w}`).toBeLessThan(1);
        expect(Math.abs(du - c.du), `${c.name} ΔU=${du}`).toBeLessThan(1);
        expect(Math.abs(q - c.q), `${c.name} Q=${q}`).toBeLessThan(1);
        // First law closure: Q + W_on === ΔU (within 1-decimal readout rounding)
        expect(Math.abs(q + w - du), `${c.name} first law: ${q} + ${w} vs ${du}`).toBeLessThan(0.2);
      }
    });

    test('cycle view: clockwise and counter-clockwise flip W_on and Q while ΔU returns to zero', async ({ page }) => {
      const fig = await open(page, L.lang, 'fig-5-1b');
      const views = fig.locator('[role=group]').first().locator('.toggle');
      const dirs = fig.locator('[role=group]').nth(1).locator('.toggle');

      // View 0: cycle, default CW (vRatio = 2, pRatio = 2, trace = 1) -> W_on = -1000, ΔU = 0, Q = +1000
      await expect(views.nth(0)).toHaveAttribute('aria-pressed', 'true');
      await expect(dirs.nth(0)).toHaveAttribute('aria-pressed', 'true');
      const cw = (await texts(fig)).map(num);
      expect(cw).toHaveLength(4);
      expect(cw[0]).toBeCloseTo(-1000, 1);
      expect(cw[1]).toBeCloseTo(0, 1);
      expect(cw[2]).toBeCloseTo(1000, 1);
      expect(cw[3]).toBeCloseTo(1000, 1);

      // Toggle to CCW -> W_on = +1000, ΔU = 0, Q = -1000
      await dirs.nth(1).click();
      await expect(dirs.nth(1)).toHaveAttribute('aria-pressed', 'true');
      await expect.poll(async () => num((await texts(fig))[0])).toBeCloseTo(1000, 1);
      const ccw = (await texts(fig)).map(num);
      expect(ccw).toHaveLength(4);
      expect(ccw[0]).toBeCloseTo(1000, 1);
      expect(ccw[1]).toBeCloseTo(0, 1);
      expect(ccw[2]).toBeCloseTo(-1000, 1);
      expect(ccw[3]).toBeCloseTo(1000, 1);
    });

    test('sudden view: at P_ext = 3 P_1 the slammed piston dissipates over 1100 J above the adiabat', async ({ page }) => {
      const fig = await open(page, L.lang, 'fig-5-1b');
      const views = fig.locator('[role=group]').first().locator('.toggle');

      // View 1: sudden compression at default pExtRatio = 3
      await views.nth(1).click();
      await expect(views.nth(1)).toHaveAttribute('aria-pressed', 'true');
      await expect.poll(async () => (await texts(fig)).length).toBe(6);

      // Readouts: V_f, W_sud, W_ad, dissipated extra work, T_sud, T_ad
      const [vf, wSud, wAd, extra, tSud, tAd] = (await texts(fig)).map(num);
      expect(vf).toBeCloseTo(6.0, 1);
      expect(Math.abs(wSud - 2400)).toBeLessThan(1);
      expect(Math.abs(wAd - 1217)).toBeLessThan(1);
      expect(extra).toBeGreaterThan(1100);
      expect(Math.abs(extra - (wSud - wAd))).toBeLessThan(0.5);
      expect(tSud).toBeGreaterThan(tAd);
    });

    test('quadrature view: error shrinks ~256x from n = 17 to n = 257 with fitted order near 2.00', async ({ page }) => {
      const fig = await open(page, L.lang, 'fig-5-1b');
      const views = fig.locator('[role=group]').first().locator('.toggle');

      // View 2: quadrature convergence
      await views.nth(2).click();
      await expect(views.nth(2)).toHaveAttribute('aria-pressed', 'true');
      const nButtons = fig.locator('[role=group]').nth(1).locator('.toggle');

      // N_POINTS_LIST = [5, 9, 17, 33, 65, 129, 257] -> index 2 is n = 17, index 6 is n = 257
      await nButtons.nth(2).click();
      await expect(nButtons.nth(2)).toHaveAttribute('aria-pressed', 'true');
      await expect.poll(async () => num((await texts(fig))[0])).toBe(17);
      // Readouts: n, intervals, trapezoid W_on, exact W_on, rel. error, fitted order
      const r17 = (await texts(fig)).map(num);
      expect(r17).toHaveLength(6);
      const [n17, int17, , , err17, order17] = r17;
      expect(n17).toBe(17);
      expect(int17).toBe(16);
      expect(Math.abs(order17 - 2)).toBeLessThan(0.05);

      await nButtons.nth(6).click();
      await expect(nButtons.nth(6)).toHaveAttribute('aria-pressed', 'true');
      await expect.poll(async () => num((await texts(fig))[0])).toBe(257);
      const r257 = (await texts(fig)).map(num);
      expect(r257).toHaveLength(6);
      const [n257, int257, , , err257, order257] = r257;
      expect(n257).toBe(257);
      expect(int257).toBe(256);
      expect(Math.abs(order257 - 2)).toBeLessThan(0.05);

      const ratio = err17 / err257;
      expect(ratio).toBeGreaterThan(240);
      expect(ratio).toBeLessThan(270);
    });

    test('a prediction opens its flap and comes back in the summary', async ({ page }) => {
      await page.goto(`/${L.lang}/lessons/5-1/`);
      const predict = page.locator('[data-predict-id="pred-5-1"]');
      await predict.scrollIntoViewIfNeeded();
      await hydrated(predict);
      await predict.locator('.q-choice').nth(0).click();
      await predict.getByRole('button', { name: L.commit }).click();
      await expect(predict).toHaveClass(/is-open/);
      expect((await progress(page)).predictions['pred-5-1'].choice).toBe('0');
      await page.locator('.revisit').scrollIntoViewIfNeeded();
      await expect(page.locator('.revisit.wrong')).toBeVisible();
    });

    test('a numeric question grades in the page language', async ({ page }) => {
      await page.goto(`/${L.lang}/lessons/5-1/`);
      const card = page.locator('[data-qid="Q-5.1-two-leg-work"]');
      await card.scrollIntoViewIfNeeded();
      await hydrated(card);
      await card.locator('input').fill('-3000');
      await card.locator('.q-actions .btn.primary').click();
      await expect(card.locator('.q-verdict')).toHaveText(L.correct);
    });
  });
}

test('the two languages render lesson 5.1 the same, part for part', async ({ page }) => {
  const shape = async (lang: string) => {
    await page.goto(`/${lang}/lessons/5-1/`);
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
