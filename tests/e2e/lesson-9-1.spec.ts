/**
 * Lesson 9.1 in both languages: both live figures draw, every step runs, the entropy-partition
 * figure verifies the 1:10 peak and slope-gap closure, sequential argon-box constraint release
 * (including zero ΔS_step on wall perforation by Gibbs–Duhem), and concave gas vs convex star
 * chord stability; the entropy-ledger figure verifies T_eq, all three ceilings across quanta,
 * microscopic downward fluctuations, and seed resampling; plus the prediction loop, a graded
 * numeric question, workbook/practice links, and EN/HE structural parity.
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
    equilibrate: 'Equilibrate',
    stable: 'Stable',
    unstable: 'Unstable',
  },
  {
    lang: 'he',
    dir: 'rtl',
    other: 'en',
    correct: 'נכון!',
    commit: 'זה החיזוי שלי',
    equilibrate: 'שיווי משקל',
    stable: 'יציב',
    unstable: 'לא יציב',
  },
] as const;

const STEPS = (readFileSync('src/content/lessons/en/ch9/9-1-fundamental-relation.mdx', 'utf8').match(/<Step\b/g) ?? []).length;

const errorsOf = (page: Page) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  return errors;
};

/** Parse the leading number from a readout string (handles unicode minus, leading plus, and trailing units). */
const num = (t: string) => {
  const m = t.trim().replaceAll('−', '-').match(/^[+-]?\d+(?:\.\d+)?/);
  return m ? Number(m[0]) : Number.NaN;
};

const out = (fig: Locator, testid: string) => fig.locator(`[data-testid="${testid}"]`);
const readNum = async (fig: Locator, testid: string) => num((await out(fig, testid).textContent()) ?? '');

/** Open the lesson with steps frozen and the figure reset to its base props. */
const open = async (page: Page, lang: string, id: string) => {
  await page.goto(`/${lang}/lessons/9-1/`);
  const fig = page.locator(`#${id}`);
  await fig.scrollIntoViewIfNeeded();
  await hydrated(fig.locator('canvas'));
  await freezeSteps(page);
  await fig.locator('.sim-tools .tool').first().click();
  return fig;
};

for (const L of LANGS) {
  test.describe(`lesson 9.1 (${L.lang})`, () => {
    test('renders with language, direction, 6 examples, predict, lab, and workbook/practice links', async ({ page }) => {
      const errors = errorsOf(page);
      await page.goto(`/${L.lang}/lessons/9-1/`);
      await expect(page.locator('html')).toHaveAttribute('lang', L.lang);
      await expect(page.locator('html')).toHaveAttribute('dir', L.dir);
      await expect(page.locator('.lang-switch')).toHaveAttribute('href', `/${L.other}/lessons/9-1/`);

      await expect(page.locator('[data-block="example"]')).toHaveCount(6);
      await expect(page.locator('[data-predict-id="pred-9-1"]')).toBeVisible();
      await expect(page.locator('[data-lab="09-fundamental-relation"]')).toBeVisible();
      await expect(page.locator('[data-lab="09-fundamental-relation"] a')).toHaveAttribute(
        'href',
        new RegExp(`${L.lang}/labs/09-fundamental-relation\\.ipynb$`),
      );

      const wbLink = page.locator('.lesson-workbook a');
      await expect(wbLink).toHaveAttribute('href', `/${L.lang}/workbook/9-1/`);
      await wbLink.click();
      await expect(page).toHaveURL(new RegExp(`/${L.lang}/workbook/9-1/$`));
      const practiceLink = page.locator(`a[href="/${L.lang}/practice/ch9/"]`);
      await expect(practiceLink).toBeVisible();
      await practiceLink.click();
      await expect(page).toHaveURL(new RegExp(`/${L.lang}/practice/ch9/$`));
      expect(errors).toEqual([]);
    });

    test('both figures draw, every step runs, and nothing scrolls sideways', async ({ page }) => {
      const errors = errorsOf(page);
      await page.goto(`/${L.lang}/lessons/9-1/`);
      for (const fig of ['#fig-9-1a', '#fig-9-1b']) {
        const canvas = page.locator(`${fig} canvas`).first();
        await canvas.scrollIntoViewIfNeeded();
        await hydrated(canvas);
        await expect.poll(() => inked(canvas)).toBeGreaterThan(200);
      }
      expect(await walkSteps(page)).toBe(STEPS);
      expect(await overflow(page)).toBe(0);
      expect(errors).toEqual([]);
    });

    test('fig-9-1a partition view: 1:10 default readouts and Equilibrate peak closure', async ({ page }) => {
      const fig = await open(page, L.lang, 'fig-9-1a');

      await expect(fig.locator('[data-view="partition"]')).toHaveAttribute('aria-pressed', 'true');
      await expect(fig.locator('[data-ratio="10"]')).toHaveAttribute('aria-pressed', 'true');

      await expect(out(fig, 'share-a')).toHaveText('0.500');
      expect(await readNum(fig, 'delta-s')).toBeCloseTo(-128.5, 1);
      expect(await readNum(fig, 'temp-a')).toBeCloseTo(71.2, 1);
      expect(await readNum(fig, 'temp-b')).toBeCloseTo(9.1, 1);
      expect(await readNum(fig, 'slope-gap')).toBeGreaterThan(0.4);

      await fig.getByRole('button', { name: L.equilibrate }).click();
      await expect(out(fig, 'share-a')).toHaveText('0.091');
      await expect(out(fig, 'delta-s')).toHaveText('0.00 k_B');
      await expect(out(fig, 'slope-gap')).toHaveText('0.000');
      expect(await readNum(fig, 'temp-a')).toBeCloseTo(14.9, 1);
      expect(await readNum(fig, 'temp-b')).toBeCloseTo(14.9, 1);
    });

    test('fig-9-1a constraints view: locked -> thermal -> movable -> permeable (zero ΔS_step)', async ({ page }) => {
      const fig = await open(page, L.lang, 'fig-9-1a');

      await fig.locator('[data-view="constraints"]').click();
      await expect(fig.locator('[data-view="constraints"]')).toHaveAttribute('aria-pressed', 'true');
      await expect(fig.locator('[data-stage="locked"]')).toHaveAttribute('aria-pressed', 'true');

      expect(await readNum(fig, 'temp-a')).toBeCloseTo(600.0, 1);
      expect(await readNum(fig, 'temp-b')).toBeCloseTo(300.0, 1);
      expect(await readNum(fig, 'delta-s')).toBeCloseTo(0, 4);

      await fig.locator('[data-stage="thermal"]').click();
      await expect(fig.locator('[data-stage="thermal"]')).toHaveAttribute('aria-pressed', 'true');
      await expect.poll(() => readNum(fig, 'temp-a')).toBeCloseTo(400.0, 1);
      expect(await readNum(fig, 'temp-b')).toBeCloseTo(400.0, 1);
      expect(await readNum(fig, 'delta-s')).toBeCloseTo(0.0212, 4);

      await fig.locator('[data-stage="movable"]').click();
      await expect(fig.locator('[data-stage="movable"]')).toHaveAttribute('aria-pressed', 'true');
      await expect.poll(() => readNum(fig, 'press-a')).toBeCloseTo(33.3, 1);
      expect(await readNum(fig, 'press-b')).toBeCloseTo(33.3, 1);
      expect(await readNum(fig, 'delta-s')).toBeCloseTo(0.0417, 4);

      await fig.locator('[data-stage="permeable"]').click();
      await expect(fig.locator('[data-stage="permeable"]')).toHaveAttribute('aria-pressed', 'true');
      expect(await readNum(fig, 'delta-s')).toBeCloseTo(0.0417, 4);
      expect(await readNum(fig, 'press-a')).toBeCloseTo(33.3, 1);
      expect(await readNum(fig, 'press-b')).toBeCloseTo(33.3, 1);
      await expect(fig.locator('.gas-previous')).toBeVisible();
    });

    test('fig-9-1a concavity view: concave ideal gas (stable) vs convex star (unstable)', async ({ page }) => {
      const fig = await open(page, L.lang, 'fig-9-1a');

      await fig.locator('[data-view="concavity"]').click();
      await expect(fig.locator('[data-view="concavity"]')).toHaveAttribute('aria-pressed', 'true');
      await expect(fig.locator('[data-regime="concave"]')).toHaveAttribute('aria-pressed', 'true');

      expect(await readNum(fig, 'heat-cap')).toBeCloseTo(1.5, 2);
      expect(await readNum(fig, 'chord-delta')).toBeLessThan(0);
      await expect(out(fig, 'stability')).toHaveText(L.stable);

      await fig.locator('[data-regime="convex"]').click();
      await expect(fig.locator('[data-regime="convex"]')).toHaveAttribute('aria-pressed', 'true');
      await expect.poll(() => readNum(fig, 'heat-cap')).toBeCloseTo(-1.5, 2);
      expect(await readNum(fig, 'chord-delta')).toBeGreaterThan(0);
      await expect(out(fig, 'stability')).toHaveText(L.unstable);
    });

    test('fig-9-1b entropy ledger: default ceilings, new seed resampling, and quantum = 1 K convergence', async ({ page }) => {
      const fig = await open(page, L.lang, 'fig-9-1b');

      await expect(fig.locator('[data-quantum="5"]')).toHaveAttribute('aria-pressed', 'true');
      expect(await readNum(fig, 't-eq')).toBeCloseTo(437.5, 1);
      expect(await readNum(fig, 'exact-max')).toBeCloseTo(15.27, 2);
      expect(await readNum(fig, 'stirling-ds')).toBeCloseTo(15.69, 2);
      expect(await readNum(fig, 'contact-ds')).toBeCloseTo(15.90, 2);

      const down0 = await readNum(fig, 'down-pct');
      const drop0 = await readNum(fig, 'max-drop');
      const drawdown0 = await readNum(fig, 'max-drawdown');
      expect(Math.abs(down0 - 17.9)).toBeLessThan(0.2);
      expect(drop0).toBeGreaterThan(0.005);
      expect(drop0).toBeLessThan(0.02);
      expect(drawdown0).toBeGreaterThan(0.05);
      expect(drawdown0).toBeLessThan(0.25);

      const seedBtn = fig.locator('[data-action="new-seed"]');
      await expect(seedBtn).toContainText('(0)');
      await seedBtn.click();
      await expect(seedBtn).toContainText('(1)');

      const down1 = await readNum(fig, 'down-pct');
      const drop1 = await readNum(fig, 'max-drop');
      const drawdown1 = await readNum(fig, 'max-drawdown');
      expect(down1).toBeGreaterThan(15);
      expect(down1).toBeLessThan(22);
      expect(drawdown1).toBeGreaterThan(0.03);
      expect([down1, drop1, drawdown1]).not.toEqual([down0, drop0, drawdown0]);
      expect(await readNum(fig, 't-eq')).toBeCloseTo(437.5, 1);
      expect(await readNum(fig, 'contact-ds')).toBeCloseTo(15.90, 2);

      await fig.locator('[data-quantum="1"]').click();
      await expect(fig.locator('[data-quantum="1"]')).toHaveAttribute('aria-pressed', 'true');
      await expect.poll(() => readNum(fig, 'stirling-ds')).toBeCloseTo(15.86, 2);
      expect(await readNum(fig, 'contact-ds')).toBeCloseTo(15.90, 2);
      expect(await readNum(fig, 'exact-max')).toBeLessThan(await readNum(fig, 'stirling-ds'));

      await fig.locator('[data-action="reset"]').click();
      await expect(fig.locator('[data-quantum="5"]')).toHaveAttribute('aria-pressed', 'true');
      await expect(seedBtn).toContainText('(0)');
      await expect.poll(() => readNum(fig, 'stirling-ds')).toBeCloseTo(15.69, 2);
    });

    test('clicking a lesson step updates its target figure state', async ({ page }) => {
      await page.goto(`/${L.lang}/lessons/9-1/`);
      const figA = page.locator('#fig-9-1a');
      await figA.scrollIntoViewIfNeeded();
      await hydrated(figA.locator('canvas'));
      await page.locator('#constraint-thermal').click();
      await freezeSteps(page);
      await figA.scrollIntoViewIfNeeded();
      await expect(figA.locator('[data-view="constraints"]')).toHaveAttribute('aria-pressed', 'true');
      await expect(figA.locator('[data-stage="thermal"]')).toHaveAttribute('aria-pressed', 'true');
      await expect.poll(() => readNum(figA, 'temp-a')).toBeCloseTo(400.0, 1);
      expect(await readNum(figA, 'delta-s')).toBeCloseTo(0.0212, 4);
    });

    test('a prediction opens its flap and saves the chosen option', async ({ page }) => {
      await page.goto(`/${L.lang}/lessons/9-1/`);
      const predict = page.locator('[data-predict-id="pred-9-1"]');
      await predict.scrollIntoViewIfNeeded();
      await hydrated(predict);
      await predict.locator('.q-choice').nth(1).click();
      await predict.getByRole('button', { name: L.commit }).click();
      await expect(predict).toHaveClass(/is-open/);
      expect((await progress(page)).predictions['pred-9-1'].choice).toBe('1');
    });

    test('a numeric question grades in the page language', async ({ page }) => {
      await page.goto(`/${L.lang}/lessons/9-1/`);
      const card = page.locator('[data-qid="Q-9.1-table-temperature"]');
      await card.scrollIntoViewIfNeeded();
      await hydrated(card);
      await card.locator('input').fill('303');
      await card.locator('.q-actions .btn.primary').click();
      await expect(card.locator('.q-verdict')).toHaveText(L.correct);
    });
  });
}

test('the two languages render lesson 9.1 the same, part for part', async ({ page }) => {
  const shape = async (lang: string) => {
    await page.goto(`/${lang}/lessons/9-1/`);
    return page.evaluate(() => ({
      spreads: document.querySelectorAll('.spread').length,
      blocks: [...document.querySelectorAll('[data-block]')].map((b) => (b as HTMLElement).dataset.block),
      examples: document.querySelectorAll('[data-block="example"]').length,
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
