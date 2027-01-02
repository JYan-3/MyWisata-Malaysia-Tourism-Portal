import { expect, test } from '@playwright/test';
import { signIn } from './helpers/demo';

test('customer profile shows the three verification steps in order', async ({ page }) => {
  await signIn(page, 'customer@demo.local');

  const profileResponsePromise = page.waitForResponse(
    (response) => response.url().endsWith('/api/profile/me') && response.request().method() === 'GET',
    { timeout: 30_000 },
  );
  await page.goto('/customer/profile');
  const profileResponse = await profileResponsePromise;
  expect(profileResponse.status()).toBe(200);
  expect(await profileResponse.json()).toHaveProperty('data');
  const steps = page.getByRole('list', { name: 'Your verification status' }).getByRole('listitem');
  await expect(steps).toHaveCount(3, { timeout: 20_000 });
  for (const [index, title] of ['Phone', 'Profile', 'Identity check'].entries()) await expect(steps.nth(index)).toContainText(title);
});
