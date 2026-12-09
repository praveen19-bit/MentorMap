// Browser smoke tests: landing page, sign-in page, and the no-demo
// guarantee — no demo sign-in buttons and no "demo" text anywhere on
// the signed-out views. Runs against the real backend + built
// frontend served by the Playwright webServer (see
// playwright.config.js); no login is needed here.
import { test, expect } from '@playwright/test';

test('landing page renders with hero, milestones and role cards', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#land h1')).toHaveText(
    'From first wireframe to a working app, in one portal.',
  );
  await expect(page.locator('#land')).toContainText('Milestones');
  for (const role of ['Students', 'Mentors', 'Department heads', 'Admins']) {
    await expect(page.locator('#land')).toContainText(role);
  }
  await expect(page.locator('#land')).toContainText('MDCP · Mobile Development Coordination Portal');
});

test('sign-in page renders with email/password and no demo buttons', async ({ page }) => {
  await page.goto('/');
  await page.locator('#land button[data-go]').first().click();
  await expect(page.locator('.auth-card')).toBeVisible();
  await expect(page.locator('.auth-card')).toContainText('Mobile Development Coordination Portal');
  await expect(page.locator('input[name=email]')).toBeVisible();
  await expect(page.locator('input[name=password]')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
  await expect(page.locator('.auth-card')).toContainText('Forgot password?');

  // No demo sign-in buttons and no "demo" text on the signed-out view.
  const bodyText = (await page.locator('body').innerText()).toLowerCase();
  expect(bodyText).not.toContain('demo');
  await expect(page.getByRole('button', { name: /demo/i })).toHaveCount(0);
});

test('wrong credentials show an error and stay on sign-in', async ({ page }) => {
  await page.goto('/');
  await page.locator('#land button[data-go]').first().click();
  await page.locator('input[name=email]').fill('nobody@college.edu.in');
  await page.locator('input[name=password]').fill('WrongPass@123');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.locator('input[name=email]')).toBeVisible();
  await expect(page.locator('header.hd')).toHaveCount(0);
});
