/**
 * Lesson 10.1 in both languages: structure and workbook/practice links, both live figures draw and
 * every step runs with zero overflow, LegendreEnvelope verifies the Einstein-solid tangent envelope,
 * isothermal free-energy minimisation (vdW vs ideal argon), and subcritical non-convex dent,
 * MaxwellGauge verifies O(h^2) Maxwell convergence vs mismatched stall, noisy gauge entropy
 * reconstruction (ideal vs vdW), and rubber-band force-temperature fit, step click drives
 * fig-10-1b, the prediction commits to localStorage, a numeric question grades in the page
 * language, and EN/HE render identically part for part.
 */

import { expect, test, type Locator, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { freezeSteps, hydrated, inked, overflow, progress, walkSteps } from './helpers';

const LANGS = [
  { lang: 'en', dir: 'ltr', other: 'he', correct: 'Correct!', commit: 'This is my prediction' },
  { lang: 'he', dir: 'rtl', other: 'en', correct: 'נכון!', commit: 'זה החיזוי שלי' },
] as const;

const STEPS = (readFileSync('src/content/lessons/en/ch10/10-1-potentials.mdx', 'utf8').match(/<Step\b/g) ?? []).length;

const errorsOf = (page: Page) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  return errors;
};

/** Parse the leading number from a readout, including unicode minus, leading + / ±, and scientific notation. */
const num = (t: string): number => {
  const s = t.trim().replaceAll('−', '-').replace(/^[+±]/, '');
  const m = s.match(/^-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/i);
  if (!m) throw new Error(`Could not parse leading number from readout: ${JSON.stringify(t)}`);
  return Number(m[0]);
};

const out = (fig: Locator, testId: string) => fig.locator(`[data-testid="${testId}"]`);
const outNum = async (fig: Locator, testId: string) => num((await out(fig, testId).textContent()) ?? '');

/** Open the lesson with steps frozen and the target figure reset to its base props. */
const open = async (page: Page, lang: string, id: string) => {
  await page.goto(`/${lang}/lessons/10-1/`);
  const fig = page.locator(`#${id}`);
  await fig.scrollIntoViewIfNeeded();
  await hydrated(fig.locator('canvas'));
  await freezeSteps(page);
  await fig.locator('.sim-tools .tool').first().click();
  return fig;
};

for (const L of LANGS) {
  test.describe(`lesson 10.1 (${L.lang})`, () => {
    test('renders in its language and direction with examples, prediction, lab, and workbook/practice links', async ({
      page,
    }) => {
      const errors = errorsOf(page);
      await page.goto(`/${L.lang}/lessons/10-1/`);
      await expect(page.locator('html')).toHaveAttribute('lang', L.lang);
      await expect(page.locator('html')).toHaveAttribute('dir', L.dir);
      await expect(page.locator('.lang-switch')).toHaveAttribute('href', `/${L.other}/lessons/10-1/`);
      await expect(page.locator('section[data-block="example"]')).toHaveCount(6);
      await expect(page.locator('[data-predict-id="pred-10-1"]')).toHaveCount(1);
      await expect(page.locator('[data-lab="10-potentials"]')).toBeVisible();
      expect(await overflow(page)).toBe(0);

      const wbLink = page.locator('.lesson-workbook a');
      await expect(wbLink).toHaveAttribute('href', `/${L.lang}/workbook/10-1/`);
      await wbLink.click();
      await expect(page).toHaveURL(new RegExp(`/${L.lang}/workbook/10-1/$`));
      expect(await overflow(page)).toBe(0);

      const pracLink = page.locator(`a[href="/${L.lang}/practice/ch10/"]`).first();
      await expect(pracLink).toBeVisible();
      await pracLink.click();
      await expect(page).toHaveURL(new RegExp(`/${L.lang}/practice/ch10/$`));
      expect(errors).toEqual([]);
    });

    test('both figures draw, every step runs, and nothing scrolls sideways', async ({ page }) => {
      const errors = errorsOf(page);
      await page.goto(`/${L.lang}/lessons/10-1/`);
      for (const fig of ['#fig-10-1a', '#fig-10-1b']) {
        const canvas = page.locator(`${fig} canvas`).first();
        await canvas.scrollIntoViewIfNeeded();
        await hydrated(canvas);
        await expect.poll(() => inked(canvas)).toBeGreaterThan(200);
      }
      expect(await walkSteps(page)).toBe(STEPS);
      expect(await overflow(page)).toBe(0);
      expect(errors).toEqual([]);
    });

    test('fig-10-1a envelope view: T = 160 K satisfies F = U − TS and envelope toggle works cleanly', async ({
      page,
    }) => {
      const errors = errorsOf(page);
      const fig = await open(page, L.lang, 'fig-10-1a');

      await expect(fig.locator('[data-view="envelope"]')).toHaveAttribute('aria-pressed', 'true');
      await expect(out(fig, 'temp-val')).toHaveText('160 K');

      const u = await outNum(fig, 'u-val');
      const s = await outNum(fig, 's-val');
      const f = await outNum(fig, 'f-val');
      expect(u).toBeCloseTo(1.15, 1);
      expect(s).toBeCloseTo(1.49, 1);
      expect(f).toBeCloseTo(-1.23, 1);
      // Legendre identity F/ε = U/ε − (T / (ε/k_B)) (S/k_B) at T/(ε/k_B) = 1.60
      expect(Math.abs(f - (u - 1.6 * s))).toBeLessThan(0.03);

      const envBtn = fig.locator('[data-action="envelope"]');
      await expect(envBtn).toHaveAttribute('aria-pressed', 'false');
      await envBtn.click();
      await expect(envBtn).toHaveAttribute('aria-pressed', 'true');
      await expect.poll(() => inked(fig.locator('canvas').first())).toBeGreaterThan(200);
      await envBtn.click();
      await expect(envBtn).toHaveAttribute('aria-pressed', 'false');
      expect(errors).toEqual([]);
    });

    test('fig-10-1a minimization view: vdW argon raises U while dropping F, ideal argon keeps ΔU = 0', async ({
      page,
    }) => {
      const fig = await open(page, L.lang, 'fig-10-1a');
      await fig.locator('[data-view="minimization"]').click();
      await expect(fig.locator('[data-view="minimization"]')).toHaveAttribute('aria-pressed', 'true');
      await expect(fig.locator('[data-gas="vdw"]')).toHaveAttribute('aria-pressed', 'true');

      // van der Waals argon at equilibrium (progress = 1)
      expect(await outNum(fig, 'share-a')).toBeCloseTo(0.667, 2);
      expect(await outNum(fig, 'delta-u')).toBeCloseTo(282.3, 0);
      expect(await outNum(fig, 'delta-f')).toBeCloseTo(-2763.0, 0);
      expect(await outNum(fig, 't-ds-sys')).toBeCloseTo(3045.3, 0);
      expect(await outNum(fig, 'p-eq')).toBeCloseTo(18.41, 1);

      // Switch to ideal argon: ΔU = 0.0 J while ΔF plunges to −2870.3 J
      await fig.locator('[data-gas="ideal"]').click();
      await expect(fig.locator('[data-gas="ideal"]')).toHaveAttribute('aria-pressed', 'true');
      await expect.poll(() => outNum(fig, 'delta-u')).toBeCloseTo(0.0, 1);
      expect(await outNum(fig, 'delta-f')).toBeCloseTo(-2870.3, 0);
    });

    test('fig-10-1a dent view: subcritical 0.85 T_c displays the 3-branch swallowtail fold', async ({ page }) => {
      const fig = await open(page, L.lang, 'fig-10-1a');
      await fig.locator('[data-view="dent"]').click();
      await expect(fig.locator('[data-view="dent"]')).toHaveAttribute('aria-pressed', 'true');

      const tSub = await outNum(fig, 't-sub');
      expect(Math.abs(tSub - 128.15)).toBeLessThan(0.25);
      await expect(out(fig, 'branches')).toHaveText('3');
    });

    test('fig-10-1b maxwell view: genuine gap shrinks ~64x from h = 0.04 to 0.005 while mismatched stalls at 0.119', async ({
      page,
    }) => {
      const fig = await open(page, L.lang, 'fig-10-1b');
      await expect(fig.locator('[data-view="maxwell"]')).toHaveAttribute('aria-pressed', 'true');
      await expect(fig.locator('[data-pair="genuine"]')).toHaveAttribute('aria-pressed', 'true');
      await expect(fig.locator('[data-step="0.01"]')).toHaveAttribute('aria-pressed', 'true');

      expect(await outNum(fig, 'gap-genuine')).toBeLessThan(1e-4);
      await expect(out(fig, 'gap-mismatched')).toHaveText('0.119');
      expect(await outNum(fig, 'conv-order')).toBeCloseTo(2.0, 1);

      await fig.locator('[data-step="0.04"]').click();
      await expect(fig.locator('[data-step="0.04"]')).toHaveAttribute('aria-pressed', 'true');
      const gap04 = await outNum(fig, 'gap-genuine');
      expect(await outNum(fig, 'gap-mismatched')).toBeCloseTo(0.1194, 2);

      await fig.locator('[data-step="0.005"]').click();
      await expect(fig.locator('[data-step="0.005"]')).toHaveAttribute('aria-pressed', 'true');
      const gap005 = await outNum(fig, 'gap-genuine');
      await expect(out(fig, 'gap-mismatched')).toHaveText('0.119');

      const ratio = gap04 / gap005;
      expect(ratio).toBeGreaterThan(50);
      expect(ratio).toBeLessThan(80);
    });

    test('fig-10-1b gauge view: reconstructs ideal (9.570 mJ/K) and vdW (6.520 J/K) entropy within uncertainty', async ({
      page,
    }) => {
      const fig = await open(page, L.lang, 'fig-10-1b');
      await fig.locator('[data-view="gauge"]').click();
      await expect(fig.locator('[data-view="gauge"]')).toHaveAttribute('aria-pressed', 'true');
      await expect(fig.locator('[data-gas="ideal"]')).toHaveAttribute('aria-pressed', 'true');

      await expect(out(fig, 'ds-exact')).toHaveText('9.570 mJ/K');
      const idealExact = await outNum(fig, 'ds-exact');
      const idealMeas = await outNum(fig, 'ds-measured');
      const idealErr = await outNum(fig, 'ds-err');
      expect(idealErr).toBeGreaterThan(0);
      expect(Math.abs(idealMeas - idealExact)).toBeLessThan(4 * idealErr);

      await fig.locator('[data-gas="vdw"]').click();
      await expect(fig.locator('[data-gas="vdw"]')).toHaveAttribute('aria-pressed', 'true');
      await expect(out(fig, 'ds-exact')).toHaveText('6.520 J/K');
      const vdwExact = await outNum(fig, 'ds-exact');
      const vdwMeas = await outNum(fig, 'ds-measured');
      const vdwErr = await outNum(fig, 'ds-err');
      expect(vdwErr).toBeGreaterThan(0);
      expect(Math.abs(vdwMeas - vdwExact)).toBeLessThan(Math.max(5 * vdwErr, 0.25));
    });

    test('fig-10-1b rubber view: OLS fit reports slope 5.79 mN/K, −5.79 mJ/(K·m), and 1.71 N (85%) entropic', async ({
      page,
    }) => {
      const fig = await open(page, L.lang, 'fig-10-1b');
      await fig.locator('[data-view="rubber"]').click();
      await expect(fig.locator('[data-view="rubber"]')).toHaveAttribute('aria-pressed', 'true');

      await expect(out(fig, 'rb-slope')).toContainText('5.79');
      await expect(out(fig, 'rb-dsdl')).toContainText('−5.79');
      await expect(out(fig, 'rb-entropic')).toContainText('1.71');
      await expect(out(fig, 'rb-entropic')).toContainText('85%');
    });

    test('clicking #maxwell-mismatched drives fig-10-1b to the mismatched pair', async ({ page }) => {
      await page.goto(`/${L.lang}/lessons/10-1/`);
      const fig = page.locator('#fig-10-1b');
      await fig.scrollIntoViewIfNeeded();
      await hydrated(fig.locator('canvas'));
      await page.locator('#maxwell-mismatched').click();
      await freezeSteps(page);
      await fig.scrollIntoViewIfNeeded();
      await expect(fig.locator('[data-view="maxwell"]')).toHaveAttribute('aria-pressed', 'true');
      await expect(fig.locator('[data-pair="mismatched"]')).toHaveAttribute('aria-pressed', 'true');
      await expect(fig.locator('[data-step="0.01"]')).toHaveAttribute('aria-pressed', 'true');
      await expect(out(fig, 'gap-mismatched')).toHaveText('0.119');
    });

    test('prediction pred-10-1 opens its flap and commits choice 1 to localStorage', async ({ page }) => {
      await page.goto(`/${L.lang}/lessons/10-1/`);
      const predict = page.locator('[data-predict-id="pred-10-1"]');
      await predict.scrollIntoViewIfNeeded();
      await hydrated(predict);
      await predict.locator('.q-choice').nth(1).click();
      await predict.getByRole('button', { name: L.commit }).click();
      await expect(predict).toHaveClass(/is-open/);
      expect((await progress(page)).predictions['pred-10-1'].choice).toBe('1');
    });

    test('numeric question Q-10.1-gauge-ideal-numeric grades in the page language', async ({ page }) => {
      await page.goto(`/${L.lang}/lessons/10-1/`);
      const card = page.locator('[data-qid="Q-10.1-gauge-ideal-numeric"]');
      await card.scrollIntoViewIfNeeded();
      await hydrated(card);
      await card.locator('input').fill('0.5763');
      await card.locator('.q-actions .btn.primary').click();
      await expect(card.locator('.q-verdict')).toHaveText(L.correct);
    });
  });
}

test('the two languages render lesson 10.1 the same, part for part', async ({ page }) => {
  const shape = async (lang: string) => {
    await page.goto(`/${lang}/lessons/10-1/`);
    return page.evaluate(() => ({
      blocks: [...document.querySelectorAll('[data-block]')].map((b) => (b as HTMLElement).dataset.block),
      steps: [...document.querySelectorAll<HTMLElement>('[data-step]')].map((s) => s.dataset.state),
      display: document.querySelectorAll('.katex-display').length,
      questions: [...document.querySelectorAll<HTMLElement>('[data-qid]')].map((q) => q.dataset.qid),
      figures: [...document.querySelectorAll('figure.fig')].map((f) => f.id),
      terms: document.querySelectorAll('.term').length,
      labs: [...document.querySelectorAll<HTMLElement>('[data-lab]')].map((l) => l.dataset.lab),
    }));
  };
  expect(await shape('he')).toEqual(await shape('en'));
});
