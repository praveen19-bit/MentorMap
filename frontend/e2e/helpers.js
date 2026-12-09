// Shared sign-in helper for the Playwright journeys.
//
// The demo-seed accounts all have must_change_password=True, so the
// first sign-in shows the "Set new password" form. After the password
// change the backend revokes the session tokens (change-password
// invalidates every session), so the app drops back to the sign-in
// page and the user must log in again with the new password — that
// round-trip is a real UX wart (the user sees "Session expired"), but
// it is the current behaviour, so the helper drives through it
// instead of assuming the app loads directly.
import { expect } from '@playwright/test';

/** Sign in; handle the first-sign-in password change if it appears. */
export async function signIn(page, email, password, newPassword) {
  await page.goto('/');
  await submitSignIn(page, email, password);

  if (newPassword) {
    // Either the first-sign-in form appears, or (account already
    // migrated) the app loads straight away.
    const firstSignIn = page.getByRole('heading', { name: 'Set new password' });
    try {
      await firstSignIn.waitFor({ timeout: 5000 });
    } catch {
      await expect(page.locator('header.hd')).toBeVisible();
      return;
    }
    await page.locator('input[name=p1]').fill(newPassword);
    await page.locator('input[name=p2]').fill(newPassword);
    await page.getByRole('button', { name: 'Save & continue' }).click();
    // Change-password revokes the session: the app usually drops back
    // to sign-in, where we log in again with the new password.
    try {
      await expect(page.locator('header.hd')).toBeVisible({ timeout: 5000 });
      return;
    } catch {
      // Back at sign-in — log in again with the new password.
    }
    await submitSignIn(page, email, newPassword);
  }
  await expect(page.locator('header.hd')).toBeVisible();
}

/** Fill the sign-in form and submit it. The landing overlay (#land)
 *  covers the auth card and carries its own "Sign in" buttons, so
 *  dismiss it first and scope the submit to the auth card. */
async function submitSignIn(page, email, password) {
  if (await page.locator('#land').count()) {
    await page.locator('#land button[data-go]').first().click();
  }
  await page.locator('input[name=email]').fill(email);
  await page.locator('input[name=password]').fill(password);
  await page.locator('.auth-card button[type=submit]').click();
}

/** Open a top-nav section by its label (e.g. 'Tickets', 'Users'). */
export async function goNav(page, label) {
  await page.locator('.nav button', { hasText: label }).first().click();
}

/** Sign out via the account (avatar) menu. */
export async function signOut(page) {
  await page.locator('#bMe').click();
  await page.getByRole('button', { name: 'Sign out / Switch role' }).click();
  await expect(page.locator('input[name=email]')).toBeVisible();
}
