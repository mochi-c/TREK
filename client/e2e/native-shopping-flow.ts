import { expect, test, type Page, type Locator, type APIResponse, type APIRequestContext, type TestInfo } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { dismissSystemNotices } from './helpers';

const screenshots = process.env.TREK_SHOPPING_SCREENSHOTS || '../docs/native-shopping';
mkdirSync(screenshots, { recursive: true });
async function json(response: APIResponse) {
  expect(response.ok(), await response.text()).toBeTruthy();
  return response.json();
}

async function capturePurchased(page: Page, disclosure: Locator, mobile: boolean, state: 'collapsed' | 'expanded') {
  const path = `${screenshots}/${mobile ? 'phone' : 'desktop'}-purchased-${state}.png`;
  if (!mobile) {
    await page.screenshot({ path, fullPage: true, animations: 'disabled' });
    return;
  }
  const viewport = page.viewportSize()!;
  // Capture the complete mobile card without the floating navigation covering
  // its lower actions. Width and mobile layout stay unchanged.
  await page.setViewportSize({ width: viewport.width, height: 1100 });
  try {
    await disclosure.locator('..').locator('..').screenshot({ path, animations: 'disabled' });
  } finally {
    await page.setViewportSize(viewport);
  }
}

async function fixture(page: Page, ownTrip: (id: number) => void) {
  const { trip } = await json(await page.request.post('/api/trips', {
    data: { title: 'Spain · Shopping', start_date: '2027-05-15', end_date: '2027-05-17', currency: 'SGD' },
  }));
  ownTrip(trip.id);
  const base = `/api/trips/${trip.id}`;
  const { member: guest } = await json(await page.request.post(`${base}/guests`, { data: { name: 'Freya' } }));
  const { days } = await json(await page.request.get(`${base}/days`));
  const { place } = await json(await page.request.post(`${base}/places`, {
    data: { name: 'Mercado de San Miguel', latitude: 40.4155, longitude: -3.7092, category: 'shopping' },
  }));
  await json(await page.request.post(`${base}/days/${days[0].id}/assignments`, {
    data: { place_id: place.id },
  }));
  const { place: bakery } = await json(await page.request.post(`${base}/places`, {
    data: { name: 'La Colmena', latitude: 40.416, longitude: -3.708, category: 'shopping' },
  }));
  await json(await page.request.post(`${base}/days/${days[0].id}/assignments`, {
    data: { place_id: bakery.id },
  }));
  const { list } = await json(await page.request.post(`${base}/shopping/lists`, {
    data: { name: 'Souvenirs' },
  }));
  const { buyers } = await json(await page.request.get(`${base}/shopping`));
  const ownerId = buyers.find((buyer: { id: number }) => buyer.id !== guest.id).id as number;
  expect(ownerId).toBeGreaterThan(0);
  const { item } = await json(await page.request.post(`${base}/shopping/lists/${list.id}/items`, {
    data: { name: 'Olive oil', description: 'Small bottles for family', quantity: 2, expected_price: 12.35,
      category: 'supermarket', associations: [{ place_id: place.id }], buyer_ids: [ownerId] },
  }));
  await json(await page.request.post(`${base}/shopping/lists/${list.id}/items`, {
    data: { name: 'Chocolate', quantity: 3, expected_price: 5, category: 'bakery', associations: [{ place_id: bakery.id }], buyer_ids: [ownerId] },
  }));
  const { place: shop } = await json(await page.request.post(`${base}/places`, {
    data: { name: 'El Corte Inglés', latitude: 40.417, longitude: -3.707, category: 'shopping' },
  }));
  const { list: gifts } = await json(await page.request.post(`${base}/shopping/lists`, {
    data: { name: 'Family gifts' },
  }));
  const { item: gift } = await json(await page.request.post(`${base}/shopping/lists/${gifts.id}/items`, {
    data: { name: 'Socks', quantity: 2, expected_price: 8, category: 'other', associations: [{ place_id: shop.id }], buyer_ids: [ownerId] },
  }));
  await json(await page.request.post(`${base}/budget`, {
    data: { name: 'Bakery purchase', category: 'food', total_price: 15, currency: 'SGD', place_id: bakery.id,
      note: 'Native expense reference' },
  }));
  return { tripId: trip.id as number, itemId: item.id as number, placeId: place.id as number, bakeryId: bakery.id as number,
    giftsId: gifts.id as number, giftId: gift.id as number, shopId: shop.id as number, ownerId, guestId: guest.id as number };
}

async function openTab(page: Page, tripId: number, tab: 'listen' | 'plan') {
  await page.waitForLoadState('networkidle', { timeout: 3000 }).catch(() => undefined);
  await page.evaluate(({ tripId, tab }) => {
    sessionStorage.setItem(`trip-tab-${tripId}`, tab);
    sessionStorage.setItem(`trip-lists-subtab-${tripId}`, 'shopping');
  }, { tripId, tab });
  await page.goto(`/trips/${tripId}`, { waitUntil: 'domcontentloaded' });
}

export async function nativeShoppingFlow(page: Page, mobile: boolean) {
    page.setDefaultTimeout(12_000);
    page.setDefaultNavigationTimeout(20_000);
    let ownedTripId: number | undefined;
    await page.route('**/api/settings', async route => {
      if (route.request().method() !== 'GET') return route.continue();
      const response = await route.fetch();
      const body = await response.json();
      await route.fulfill({ response, json: { ...body, settings: { ...body.settings, language: 'en', dark_mode: false } } });
    });
    try {
      const errors: string[] = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.goto('/dashboard');
      await dismissSystemNotices(page);
      const { tripId, itemId, placeId, bakeryId, giftsId, giftId, shopId, ownerId, guestId } = await fixture(page, id => {
        ownedTripId = id;
        test.info().annotations.push({ type: 'shopping-owned-trip', description: String(id) });
      });
      await openTab(page, tripId, 'listen');
      const olive = page.getByRole('button', { name: 'Edit Olive oil', exact: true });
      await expect(olive).toBeVisible();
      if (mobile) {
        const selector = await page.getByRole('combobox', { name: 'Trip shopping lists' }).boundingBox();
        expect(selector?.y, 'the native tab scroller clears the floating header on entry').toBeGreaterThanOrEqual(60);
      }
      const record = page.locator(`[data-shopping-item-id="${itemId}"]`);
      const content = record.getByRole('button', { name: 'Item name: Olive oil', exact: true });
      const contentBox = await content.boundingBox();
      for (const action of [
        record.getByRole('button', { name: 'Add link Olive oil', exact: true }),
        record.getByRole('button', { name: 'Purchased: Olive oil', exact: true }),
        olive,
      ]) {
        const box = await action.boundingBox();
        expect(box?.x, 'record actions sit to the right of its content').toBeGreaterThanOrEqual((contentBox?.x ?? 0) + (contentBox?.width ?? 0));
      }
      await record.getByRole('button', { name: 'Add link Olive oil', exact: true }).click();
      const binding = page.getByRole('dialog', { name: 'Linked places', exact: true });
      await expect(binding.getByRole('button', { name: 'Remove link Mercado de San Miguel' })).toBeVisible();
      await binding.getByRole('button', { name: 'Cancel', exact: true }).click();
      await page.screenshot({ path: `${screenshots}/${mobile ? 'phone' : 'desktop'}-lists.png`, fullPage: true, animations: 'disabled' });
      await olive.click();
      const dialog = page.getByRole('dialog', { name: 'Edit item', exact: true });
      await expect(dialog).toBeVisible();
      if (mobile) await expect(dialog).toHaveClass(/m-form-sheet/);
      await expect(dialog.getByRole('textbox', { name: 'Item name' })).toHaveValue('Olive oil');
      const buyers = dialog.getByRole('group', { name: 'Buyers', exact: true });
      await expect(buyers.getByRole('checkbox').first()).toHaveAttribute('aria-checked', 'true');
      await buyers.getByRole('checkbox').first().click();
      await expect(dialog.getByRole('button', { name: 'Save', exact: true })).toBeDisabled();
      await expect(buyers.getByText('Select at least one buyer.', { exact: true })).toBeVisible();
      await buyers.getByRole('checkbox').first().click();
      await buyers.getByRole('checkbox', { name: 'Freya', exact: true }).click();
      await expect(buyers.getByRole('checkbox', { name: 'Freya', exact: true })).toHaveAttribute('aria-checked', 'true');
      await expect(dialog.getByRole('button', { name: 'Remove link Mercado de San Miguel' })).toBeVisible();
      await dialog.getByRole('button', { name: 'Add link', exact: true }).click();
      await expect(page.getByRole('button', { name: /Whole day/ })).toHaveCount(0);
      await page.getByRole('button', { name: 'La Colmena', exact: true }).click();
      await expect(dialog.getByRole('button', { name: 'Remove link La Colmena' })).toBeVisible();
      await page.screenshot({ path: `${screenshots}/${mobile ? 'phone' : 'desktop'}-editor.png`, fullPage: true, animations: 'disabled' });
      await dialog.getByRole('button', { name: 'Save', exact: true }).click();
      await expect(dialog).not.toBeVisible();
      const linked = await json(await page.request.get(`/api/trips/${tripId}/shopping`));
      expect(linked.items.find((i: { id: number }) => i.id === itemId).associations).toEqual([{ place_id: placeId }, { place_id: bakeryId }]);
      expect(linked.items.find((i: { id: number }) => i.id === itemId).buyer_ids).toEqual([ownerId, guestId]);
      await expect(record.getByText(/Buyers:.*Freya/)).toBeVisible();
      await page.screenshot({ path: `${screenshots}/${mobile ? 'phone' : 'desktop'}-buyers.png`, fullPage: true, animations: 'disabled' });
      await openTab(page, tripId, 'plan');
      await expect(page.getByText(/Olive oil × 2/)).toHaveCount(2);
      await page.getByText('La Colmena', { exact: true }).first().click();
      const placeDialog = mobile ? page.getByRole('dialog').last() : page;
      await expect(placeDialog.getByRole('button', { name: 'Edit Chocolate × 3', exact: true })).toBeVisible();
      // Native linked expenses live in the full place editor, not its preview.
      await placeDialog.getByRole('button', { name: 'Edit', exact: true }).click();
      const placeEditor = page.getByRole('dialog').last();
      if (mobile) {
        // Let the native disclosure's initial toggle settle before opening it.
        const disclosure = placeEditor.locator('details').filter({ hasText: 'More details' });
        await expect(async () => {
          if (!await disclosure.evaluate(element => (element as HTMLDetailsElement).open)) await disclosure.locator('summary').click();
          await expect(disclosure).toHaveJSProperty('open', true, { timeout: 500 });
          await expect(placeEditor.getByText('Bakery purchase', { exact: true })).toBeVisible({ timeout: 500 });
        }).toPass({ timeout: 5000 });
      }
      await expect(placeEditor.getByText('Bakery purchase', { exact: true })).toBeVisible();
      await placeEditor.getByText('Bakery purchase', { exact: true }).scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${screenshots}/${mobile ? 'phone' : 'desktop'}-place-reference.png`, fullPage: true, animations: 'disabled' });
      const expenseEdit = mobile
        ? placeEditor.getByRole('button', { name: 'Edit', exact: true }).filter({ hasText: 'Bakery purchase' })
        : placeEditor.getByText('Bakery purchase', { exact: true }).locator('..').locator('..').getByRole('button', { name: 'Edit', exact: true });
      await expenseEdit.click();
      const expense = page.getByRole('dialog').last();
      await expect(expense.getByRole('textbox').first()).toHaveValue('Bakery purchase');
      await page.screenshot({ path: `${screenshots}/${mobile ? 'phone' : 'desktop'}-expense-reference.png`, fullPage: true, animations: 'disabled' });
      await expense.getByRole('button', { name: 'Cancel', exact: true }).click();
      // Desktop saves and closes the place before opening its expense.
      await openTab(page, tripId, 'plan');
      await page.getByText('La Colmena', { exact: true }).first().click();
      await expect(placeDialog.getByRole('button', { name: 'Edit Chocolate × 3', exact: true })).toBeVisible();
      await placeDialog.getByRole('button', { name: 'Add link', exact: true }).click();
      await page.getByRole('textbox', { name: /^Search/ }).last().fill('Socks');
      const candidate = page.getByRole('button', { name: /Socks.*Family gifts/ });
      await expect(candidate).toBeVisible();
      if (mobile) await candidate.scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${screenshots}/${mobile ? 'phone' : 'desktop'}-link.png`, fullPage: true, animations: 'disabled' });
      await candidate.click();
      await expect(placeDialog.getByRole('button', { name: 'Edit Socks × 2', exact: true })).toBeVisible();
      const added = await json(await page.request.get(`/api/trips/${tripId}/shopping`));
      expect(added.items.find((i: { id: number }) => i.id === giftId).associations).toEqual([{ place_id: shopId }, { place_id: bakeryId }]);
      await placeDialog.getByRole('button', { name: 'Remove link Socks', exact: true }).click();
      await expect(placeDialog.getByRole('button', { name: 'Edit Socks × 2', exact: true })).toHaveCount(0);
      const unlinked = await json(await page.request.get(`/api/trips/${tripId}/shopping`));
      expect(unlinked.items.find((i: { id: number }) => i.id === giftId).associations).toEqual([{ place_id: shopId }]);
      await placeDialog.getByRole('button', { name: 'Add shopping', exact: true }).click();
      const create = page.getByRole('dialog', { name: 'Add item', exact: true });
      await expect(create).toBeVisible();
      await create.getByRole('button', { name: 'Trip shopping lists', exact: true }).click();
      await page.getByRole('button', { name: 'Family gifts', exact: true }).click();
      await create.getByRole('textbox', { name: 'Item name' }).fill('Cocoa');
      await expect(create.getByText('Expected unit price · SGD', { exact: true })).toBeVisible();
      await expect(create.getByRole('button', { name: 'Remove link La Colmena' })).toBeVisible();
      await page.screenshot({ path: `${screenshots}/${mobile ? 'phone' : 'desktop'}-create.png`, fullPage: true, animations: 'disabled' });
      await create.getByRole('button', { name: 'Save', exact: true }).click();
      await expect(create).not.toBeVisible();
      await expect(placeDialog.getByRole('button', { name: 'Edit Cocoa × 1', exact: true })).toBeVisible();
      const created = await json(await page.request.get(`/api/trips/${tripId}/shopping`));
      expect(created.items.find((i: { name: string }) => i.name === 'Cocoa')).toMatchObject({
        list_id: giftsId, associations: [{ place_id: bakeryId }],
      });
      await page.screenshot({ path: `${screenshots}/${mobile ? 'phone' : 'desktop'}-linked-place.png`, fullPage: true, animations: 'disabled' });
      // Complete in the activity after confirming its purchase price.
      await placeDialog.getByRole('button', { name: 'Purchased: Olive oil', exact: true }).click();
      const purchase = page.getByRole('dialog', { name: 'Complete purchase', exact: true });
      await expect(purchase).toBeVisible();
      const price = purchase.getByRole('textbox', { name: 'Purchase unit price · SGD', exact: true });
      await expect(price).toHaveValue('12.35');
      const quantity = purchase.getByRole('textbox', { name: 'Quantity', exact: true });
      const total = purchase.getByRole('textbox', { name: 'Total amount · SGD', exact: true });
      await expect(quantity).toHaveValue('2');
      await expect(total).toHaveValue('24.70');
      const purchaseBuyers = purchase.getByRole('checkbox');
      await purchaseBuyers.nth(0).click(); await purchaseBuyers.nth(1).click();
      await expect(purchase.getByRole('button', { name: 'Save', exact: true })).toBeDisabled();
      await purchaseBuyers.nth(1).click();
      await quantity.fill('4');
      await expect(total).toHaveValue('49.40');
      await price.fill('13.5');
      await expect(total).toHaveValue('54.00');
      await total.fill('50');
      await expect(price).toHaveValue('12.50');
      await expect(purchase.getByText('Total amount: SGD 50.00', { exact: true })).toBeVisible();
      await page.screenshot({ path: `${screenshots}/${mobile ? 'phone' : 'desktop'}-purchase.png`, fullPage: true, animations: 'disabled' });
      const saved = page.waitForResponse(response => response.url().endsWith(`/shopping/items/${itemId}`) && response.request().method() === 'PUT');
      await purchase.getByRole('button', { name: 'Save', exact: true }).click();
      expect((await saved).ok()).toBeTruthy();
      await expect(purchase).not.toBeVisible();
      const prompt = page.getByRole('heading', { name: 'Create and link expense', exact: true });
      await expect(prompt).toBeVisible();
      await page.getByRole('button', { name: 'Not now', exact: true }).click();
      await expect(prompt).not.toBeVisible();
      await expect(placeDialog.getByRole('button', { name: 'Edit Olive oil × 2', exact: true })).toHaveCount(0);
      await expect(page.getByText(/Olive oil × 2/)).toHaveCount(0);
      await openTab(page, tripId, 'listen');
      const purchasedGroup = page.getByRole('button', { name: 'Purchased 1', exact: true });
      await expect(purchasedGroup).toHaveAttribute('aria-expanded', 'false');
      await expect(page.getByRole('button', { name: 'Edit Olive oil', exact: true })).toHaveCount(0);
      await purchasedGroup.scrollIntoViewIfNeeded();
      await capturePurchased(page, purchasedGroup, mobile, 'collapsed');
      await purchasedGroup.click();
      await expect(purchasedGroup).toHaveAttribute('aria-expanded', 'true');
      const cancelPurchase = page.getByRole('button', { name: 'Cancel purchase: Olive oil', exact: true });
      await expect(cancelPurchase).toHaveAttribute('aria-pressed', 'true');
      await expect(cancelPurchase).toHaveAttribute('title', 'Cancel purchase');
      await expect(page.getByRole('button', { name: 'Purchased: Olive oil', exact: true })).toHaveCount(0);
      await page.locator(`[data-shopping-item-id="${itemId}"]`).scrollIntoViewIfNeeded();
      await capturePurchased(page, purchasedGroup, mobile, 'expanded');
      const state = await json(await page.request.get(`/api/trips/${tripId}/shopping`));
      expect(state.items.find((i: { id: number }) => i.id === itemId)).toMatchObject({ quantity: 4, expected_price: 12.5, purchased: true,
        associations: [{ place_id: placeId }, { place_id: bakeryId }], buyer_ids: [guestId] });
      await expect(page.getByRole('button', { name: 'Add as expense to budget', exact: true })).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Clear purchased items', exact: true })).toHaveCount(0);
      await page.getByRole('button', { name: 'Item name: Olive oil', exact: true }).click();
      await page.getByRole('button', { name: 'Create expense', exact: true }).click();
      const budget = page.getByRole('dialog').filter({ has: page.getByPlaceholder('e.g. Dinner, souvenirs, gas…') }).last();
      await expect(budget).toBeVisible();
      await expect(budget.getByRole('textbox').first()).toHaveValue('Olive oil');
      await budget.getByRole('button', { name: mobile ? 'Add' : 'Add expense', exact: true }).click();
      await expect(budget).not.toBeVisible();
      const updated = await json(await page.request.get(`/api/trips/${tripId}/shopping`));
      expect(updated.items.find((i: { id: number }) => i.id === itemId).budget_item_id).toBeGreaterThan(0);
      const expenses = await json(await page.request.get(`/api/trips/${tripId}/budget`));
      expect(expenses.items.find((i: { id: number }) => i.id === updated.items.find((i: { id: number }) => i.id === itemId).budget_item_id))
        .toMatchObject({ name: 'Olive oil', category: 'shopping', total_price: 50, currency: 'SGD' });
      await openTab(page, tripId, 'plan');
      await expect(page.getByText(/Olive oil × 2/)).toHaveCount(0);
      await expect(page.getByText(/Chocolate × 3/).first()).toBeVisible();
      await page.screenshot({ path: `${screenshots}/${mobile ? 'phone' : 'desktop'}-day.png`, fullPage: true, animations: 'disabled' });
      await page.getByText('Mercado de San Miguel', { exact: true }).first().click();
      await expect(page.getByRole('button', { name: 'Add shopping', exact: true })).toHaveCount(0);
      await page.screenshot({ path: `${screenshots}/${mobile ? 'phone' : 'desktop'}-place.png`, fullPage: true, animations: 'disabled' });
      expect(errors).toEqual([]);
    } catch (error) {
      await page.screenshot({ path: `${screenshots}/${mobile ? 'phone' : 'desktop'}-failure.png`, fullPage: true, animations: 'disabled' });
      throw error;
    } finally {
      if (ownedTripId !== undefined) await json(await page.request.delete(`/api/trips/${ownedTripId}`));
    }
}

/** Runs with the teardown timeout even if the test exhausted its own timeout. */
export async function cleanupNativeShopping(request: APIRequestContext, info: TestInfo) {
  for (const annotation of info.annotations.filter(a => a.type === 'shopping-owned-trip')) {
    const id = Number(annotation.description);
    if (!Number.isInteger(id) || id <= 0) throw new Error('Invalid shopping fixture trip id');
    const response = await request.delete(`/api/trips/${id}`);
    expect([200, 404]).toContain(response.status());
  }
}
