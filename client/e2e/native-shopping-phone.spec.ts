import { test, devices } from '@playwright/test';
import { cleanupNativeShopping, nativeShoppingFlow } from './native-shopping-flow';

const { defaultBrowserType, ...phone } = devices['iPhone 13'];
test.use({ ...phone, browserName: process.env.TREK_SHOPPING_WEBKIT ? defaultBrowserType : 'chromium' });
test.afterEach(async ({ request }, info) => cleanupNativeShopping(request, info));
test('phone native shopping, budget and multiple place associations', async ({ page }) => {
  test.setTimeout(120_000);
  await nativeShoppingFlow(page, true);
});
