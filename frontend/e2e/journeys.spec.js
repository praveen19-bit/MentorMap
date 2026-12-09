// End-to-end role journeys through the real UI: login -> key page ->
// key action, one demo-seed account per role, run serially (the
// first sign-in changes each account's password, so no account is
// reused across tests). Runs against the real backend + built
// frontend served by the Playwright webServer.
import { test, expect } from '@playwright/test';
import { signIn, goNav, signOut } from './helpers.js';

test.describe.configure({ mode: 'serial' });

test('student: login -> home -> tickets -> create a ticket', async ({ page }) => {
  await signIn(page, 'aarav.sharma@rvce.edu.in', 'Student@123', 'Student2@123');
  // Home shows the student's team.
  await expect(page.locator('#app')).toContainText('NammaTransit');

  // Key page: tickets.
  await goNav(page, 'Tickets');
  await expect(page.locator('#app')).toContainText('Support');
  await expect(page.locator('#app')).toContainText('Google Maps API key quota exceeded');

  // Key action: raise a ticket.
  await page.getByRole('button', { name: 'Create ticket' }).click();
  await page.locator('.mod input[name=title]').fill('E2E: emulator will not start');
  await page.locator('.mod textarea[name=desc]').fill('Created by the Playwright student journey.');
  await page.getByRole('button', { name: 'Submit ticket' }).click();
  await expect(page.locator('#app')).toContainText('E2E: emulator will not start');
});

test('mentor: login -> dashboard -> my teams -> approve a pending task', async ({ page }) => {
  await signIn(page, 'vikram.rao@rvce.edu.in', 'Mentor@123', 'Mentor2@123');
  // Dashboard shows the mentor's stats and the create-task action.
  await expect(page.locator('#app')).toContainText('Dashboard');
  await expect(page.getByRole('button', { name: 'Create task' })).toBeVisible();

  // Key page: My Teams -> open T-104 -> Progress tab.
  await goNav(page, 'My Teams');
  await page.locator('tr', { hasText: 'NammaTransit' }).getByRole('button', { name: 'Open' }).click();
  await expect(page.locator('#app')).toContainText('T-104 · NammaTransit');
  await page.getByRole('button', { name: 'Progress', exact: true }).click();
  await expect(page.locator('#app')).toContainText('Design commuter route alert UI cards');

  // Key action: approve the task pending review (TSK-403).
  const row = page.locator('.row-sep', { hasText: 'Design commuter route alert UI cards' });
  await row.getByRole('button', { name: 'Approve', exact: true }).click();
  await expect(row).toContainText('Completed');
});

test('department head: login -> overview shows only their department', async ({ page }) => {
  await signIn(page, 'hod.cse@rvce.edu.in', 'Hod@123', 'Hod2@123');
  await expect(page.locator('#app')).toContainText('NammaTransit');
  await expect(page.locator('#app')).toContainText('BeaconMark');
  // Another department's team must not appear.
  await expect(page.locator('#app')).not.toContainText('AnnapoornaZero');
  await expect(page.locator('#app')).not.toContainText('LabVault');
});

test('admin: login -> users -> reset password -> temp password logs in', async ({ page }) => {
  await signIn(page, 'admin@rvce.edu.in', 'Admin@123', 'Admin2@123');
  await expect(page.locator('#app')).toContainText('Portal');

  // Key page: Users.
  await goNav(page, 'Users');
  await expect(page.locator('#app')).toContainText('Kavya Menon');

  // Key action: reset Kavya Menon's password; the modal shows the
  // temporary password exactly once.
  await page.locator('tr', { hasText: 'Kavya Menon' }).getByRole('button', { name: 'Reset password' }).click();
  const tempInput = page.locator('#temp-pw');
  await expect(tempInput).toBeVisible();
  const tempPassword = await tempInput.inputValue();
  // A student's temporary password is their roll number.
  expect(tempPassword).toBe('1RV23CS099');
  await page.getByRole('button', { name: 'Done' }).click();

  // The temporary password logs the user in (first sign-in flow).
  // Kavya has no team, so home greets her by first name.
  await signOut(page);
  await signIn(page, 'firstlogin.student@rvce.edu.in', tempPassword, 'KavyaNew@123');
  await expect(page.locator('#app')).toContainText('Welcome,');
  await expect(page.locator('#app')).toContainText('Kavya');
});
