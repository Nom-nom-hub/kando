import type { Page } from '@playwright/test';

/** Go back to the workspace home from the header logo. */
export async function goHome(page: Page): Promise<void> {
  await page.locator('header').getByRole('button', { name: /go to workspace home/ }).click();
}

/** Open Settings from the avatar profile menu. */
export async function openSettingsFromAvatar(page: Page): Promise<void> {
  await page.locator('header').getByRole('button', { name: /Open profile menu/ }).click();
  await page.getByRole('menuitem', { name: 'Settings', exact: true }).click();
}

/** Open the header workspace menu. */
export async function openWorkspaceMenu(page: Page): Promise<void> {
  await page.locator('header').getByRole('button', { name: 'Workspace menu' }).click();
}

/** Pick a labelled destination from the workspace menu. */
export async function pickWorkspaceMenu(page: Page, name: string | RegExp): Promise<void> {
  await openWorkspaceMenu(page);
  await page.getByRole('menuitem', { name, exact: typeof name === 'string' }).click();
}
