import { test } from '@playwright/test';
import { cleanupNativeShopping, nativeShoppingFlow } from './native-shopping-flow';

test.use({ viewport: { width: 1440, height: 1000 } });
test.afterEach(async ({ request }, info) => cleanupNativeShopping(request, info));
test('desktop native shopping, budget and multiple place associations', async ({ page }) => {
  test.setTimeout(120_000);
  await nativeShoppingFlow(page, false);
});
