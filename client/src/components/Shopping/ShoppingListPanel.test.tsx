import { beforeEach, describe, expect, it, vi } from 'vitest';
import { http, HttpResponse } from 'msw';
import userEvent from '@testing-library/user-event';
import { act, fireEvent, render, screen, waitFor, within } from '../../../tests/helpers/render';
import { server } from '../../../tests/helpers/msw/server';
import { resetAllStores, seedInstanceAddons } from '../../../tests/helpers/store';
import { buildBudgetItem, buildTrip, buildUser } from '../../../tests/helpers/factories';
import { useTripStore } from '../../store/tripStore';
import { useAuthStore } from '../../store/authStore';
import { useTripAddonsStore } from '../../store/tripAddonsStore';
import type { ShoppingState } from '@trek/shared';
import ShoppingListPanel from './ShoppingListPanel';
import { ShoppingPlaceSection, ShoppingSummary } from './ShoppingPlaceSection';
import { offlineDb, reopenForUser } from '../../db/offlineDb';
import { usePermissionsStore } from '../../store/permissionsStore';
import { ToastContainer } from '../shared/Toast';

let tripId = 4100;
let data: ShoppingState;
async function savePurchase(user: ReturnType<typeof userEvent.setup>) {
  const dialog = within(await screen.findByRole('dialog', { name: 'Complete purchase' }));
  await user.click(dialog.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Complete purchase' })).not.toBeInTheDocument());
  const skip = screen.queryByRole('button', { name: 'Not now' });
  if (skip) await user.click(skip);
}
beforeEach(() => {
  resetAllStores(); tripId++;
  useAuthStore.setState({ user: buildUser({ id: 1, role: 'admin' }) });
  useTripStore.setState({ trip: buildTrip({ id: tripId, currency: 'SGD' }) });
  seedInstanceAddons(['packing', 'budget']);
  useTripAddonsStore.getState().publish(tripId, []);
  data = {
    lists: [{ id: 1, trip_id: tripId, name: 'Souvenirs', description: '', currency: 'SGD' }],
    items: [{ id: 10, list_id: 1, name: 'Tea', category: 'supermarket', description: 'Green tea', quantity: 2, expected_price: 12.35, purchased: false, photos: [], budget_item_id: null, associations: [], buyer_ids: [1] }],
    targets: [{ place_id: 5, name: 'Market' }, { place_id: 6, name: 'Bakery' }],
    buyers: [{ id: 1, name: 'Alex', is_guest: false, current: true }, { id: 2, name: 'Freya', is_guest: true, current: true }],
  };
  server.use(
    http.get(`/api/trips/${tripId}/shopping`, () => HttpResponse.json(data)),
    http.put(`/api/trips/${tripId}/shopping/items/10`, async ({ request }) => {
      const patch = await request.json() as object;
      data = { ...data, items: data.items.map(item => item.id === 10 ? { ...item, ...patch } : item) };
      return HttpResponse.json({ item: data.items[0] });
    }),
    http.post(`/api/trips/${tripId}/shopping/lists/:listId/items`, async ({ request, params }) => {
      const item = { ...data.items[0], id: 11, list_id: Number(params.listId), name: 'New', ...await request.json() as object };
      data = { ...data, items: [...data.items, item] };
      return HttpResponse.json({ item });
    }),
    http.post(`/api/trips/${tripId}/shopping/lists`, async ({ request }) => {
      const list = { id: 2, trip_id: tripId, currency: useTripStore.getState().trip?.currency || 'EUR',
        ...await request.json() as Pick<ShoppingState['lists'][number], 'name' | 'description'> };
      data = { ...data, lists: [...data.lists, list] };
      return HttpResponse.json({ list });
    }),
  );
});

describe('Purchased item expense flow', () => {
  async function complete(user: ReturnType<typeof userEvent.setup>) {
    await user.click(await screen.findByRole('button', { name: 'Purchased: Tea' }));
    const editor = within(await screen.findByRole('dialog', { name: 'Complete purchase' }));
    await user.clear(editor.getByRole('textbox', { name: 'Quantity' }));
    await user.type(editor.getByRole('textbox', { name: 'Quantity' }), '3');
    await user.clear(editor.getByRole('textbox', { name: 'Purchase unit price · SGD' }));
    await user.type(editor.getByRole('textbox', { name: 'Purchase unit price · SGD' }), '7');
    await user.click(editor.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Complete purchase' })).not.toBeInTheDocument());
  }
  it.each([false, true])('asks after purchase succeeds; skipping preserves the purchase (mobile=%s)', async mobile => {
    const post = vi.fn();
    server.use(http.post(`/api/trips/${tripId}/shopping/items/10/expense`, () => { post(); return HttpResponse.json({}); }));
    const user = userEvent.setup();
    render(<ShoppingListPanel tripId={tripId} mobile={mobile} />);
    await complete(user);
    expect(await screen.findByText('“Tea” is purchased. Create and link an expense for this item now?')).toBeVisible();
    expect(data.items[0]).toMatchObject({ purchased: true, quantity: 3, expected_price: 7, budget_item_id: null, buyer_ids: [1] });
    expect(post).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Not now' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(data.items[0].purchased).toBe(true);
  });
  it.each([{ mobile: false, activity: false }, { mobile: true, activity: false },
    { mobile: false, activity: true }, { mobile: true, activity: true }])('native expense creates one link with confirmed totals ($mobile/$activity)', async ({ mobile, activity }) => {
    data.items[0].associations = [{ place_id: 5 }, { place_id: 6 }];
    data.items.push({ ...data.items[0], id: 12, name: 'Coffee', purchased: true });
    let submitted: Record<string, unknown> | undefined;
    server.use(
      http.post(`/api/trips/${tripId}/shopping/items/10/expense`, async ({ request }) => {
        submitted = await request.json() as Record<string, unknown>;
        data.items[0].budget_item_id = 42;
        return HttpResponse.json({ budget_item_id: 42 });
      }),
      http.get(`/api/trips/${tripId}/budget`, () => HttpResponse.json({ items: [] })),
    );
    const user = userEvent.setup();
    render(activity ? <ShoppingPlaceSection tripId={tripId} placeId={5} mobile={mobile} hideWhenEmpty /> : <ShoppingListPanel tripId={tripId} mobile={mobile} />);
    await complete(user);
    await user.click(await screen.findByRole('button', { name: 'Create' }));
    const expense = within(await screen.findByRole('dialog'));
    expect(expense.getByRole('textbox', { name: 'Currency' })).toHaveValue('SGD');
    expect(expense.getByRole('textbox', { name: 'Currency' })).toHaveAttribute('readonly');
    expect(expense.getByPlaceholderText('e.g. Dinner, souvenirs, gas…')).toHaveValue('Tea');
    await user.click(expense.getByRole('button', { name: mobile ? 'Add' : 'Add expense' }));
    await waitFor(() => expect(submitted).toMatchObject({ name: 'Tea', total_price: 21, category: 'shopping',
      member_ids: [1, 2], payers: [{ user_id: 1, amount: 21 }], members: [{ user_id: 1, amount: null }, { user_id: 2, amount: null }] }));
    expect(submitted).not.toHaveProperty('currency');
    expect(submitted).not.toHaveProperty('place_id');
    expect(submitted).not.toHaveProperty('item_ids');
    expect(data.items[0]).toMatchObject({ purchased: true, quantity: 3, expected_price: 7, buyer_ids: [1], associations: [{ place_id: 5 }, { place_id: 6 }], budget_item_id: 42 });
    expect(data.items[1].budget_item_id).toBeNull();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });
  it.each([false, true])('cancelling the native expense leaves the completed purchase (mobile=%s)', async mobile => {
    const user = userEvent.setup();
    render(<ShoppingListPanel tripId={tripId} mobile={mobile} />);
    await complete(user);
    await user.click(await screen.findByRole('button', { name: 'Create' }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(data.items[0]).toMatchObject({ purchased: true, quantity: 3, expected_price: 7, budget_item_id: null });
  });
  it.each([false, true])('failed creation stays in the native editor and retries without repurchasing (mobile=%s)', async mobile => {
    let attempts = 0;
    server.use(http.post(`/api/trips/${tripId}/shopping/items/10/expense`, async ({ request }) => {
      expect(await request.json()).toMatchObject({ name: 'Tea', total_price: 21 });
      if (++attempts === 1) return HttpResponse.json({ error: 'Expense interrupted' }, { status: 503 });
      data.items[0].budget_item_id = 42;
      return HttpResponse.json({ budget_item_id: 42 });
    }), http.get(`/api/trips/${tripId}/budget`, () => HttpResponse.json({ items: [] })));
    const user = userEvent.setup();
    render(<><ToastContainer /><ShoppingListPanel tripId={tripId} mobile={mobile} /></>);
    await complete(user);
    await user.click(await screen.findByRole('button', { name: 'Create' }));
    const expense = within(await screen.findByRole('dialog'));
    await user.click(expense.getByRole('button', { name: mobile ? 'Add' : 'Add expense' }));
    expect(await screen.findByText('Expense interrupted')).toBeVisible();
    expect(expense.getByPlaceholderText('e.g. Dinner, souvenirs, gas…')).toHaveValue('Tea');
    expect(data.items[0]).toMatchObject({ purchased: true, quantity: 3, expected_price: 7, budget_item_id: null });
    await user.click(expense.getByRole('button', { name: mobile ? 'Add' : 'Add expense' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(attempts).toBe(2);
    expect(data.items[0].budget_item_id).toBe(42);
  });
  it.each(['disabled', 'forbidden', 'linked'])('purchase closes without an expense prompt when %s', async reason => {
    if (reason === 'disabled') seedInstanceAddons(['packing']);
    if (reason === 'forbidden') {
      useAuthStore.setState({ user: buildUser({ id: 1, role: 'user' }) });
      usePermissionsStore.getState().setPermissions({ budget_edit: 'admin' });
    }
    if (reason === 'linked') data.items[0].budget_item_id = 42;
    const user = userEvent.setup();
    render(<ShoppingListPanel tripId={tripId} />);
    await complete(user);
    expect(screen.queryByRole('button', { name: 'Not now' })).not.toBeInTheDocument();
    expect(data.items[0].purchased).toBe(true);
  });
  it('purchase failure never offers expense creation', async () => {
    server.use(http.put(`/api/trips/${tripId}/shopping/items/10`, () => HttpResponse.json({ error: 'Purchase interrupted' }, { status: 503 })));
    const user = userEvent.setup();
    render(<ShoppingListPanel tripId={tripId} />);
    await user.click(await screen.findByRole('button', { name: 'Purchased: Tea' }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Purchase interrupted');
    expect(screen.queryByRole('button', { name: 'Not now' })).not.toBeInTheDocument();
    expect(data.items[0].purchased).toBe(false);
  });
  it.each([false, true])('a skipped expense can be created later from the item detail (mobile=%s)', async mobile => {
    data.items[0].purchased = true;
    const user = userEvent.setup();
    render(<ShoppingListPanel tripId={tripId} mobile={mobile} />);
    await user.click(await screen.findByRole('button', { name: 'Purchased 1' }));
    await user.click(screen.getByRole('button', { name: 'Item name: Tea' }));
    await user.click(screen.getByRole('button', { name: 'Create expense' }));
    expect(screen.getByPlaceholderText('e.g. Dinner, souvenirs, gas…')).toHaveValue('Tea');
    expect(data.items[0].budget_item_id).toBeNull();
  });
});

describe('Shopping shares the activity expense section', () => {
  const expense = () => buildBudgetItem({ id: 42, trip_id: tripId, name: 'Tea receipt', category: 'groceries', total_price: 21, currency: 'USD' });
  async function open(user: ReturnType<typeof userEvent.setup>, mobile: boolean, activity: boolean) {
    if (activity) {
      data.items[0].associations = [{ place_id: 5 }];
      render(<ShoppingPlaceSection tripId={tripId} placeId={5} mobile={mobile} />);
      await user.click(await screen.findByRole('button', { name: 'Edit Tea × 2' }));
    } else {
      render(<ShoppingListPanel tripId={tripId} mobile={mobile} />);
      await user.click(await screen.findByRole('button', { name: 'Item name: Tea' }));
    }
  }
  it.each([{ mobile: false, activity: false }, { mobile: true, activity: false },
    { mobile: false, activity: true }, { mobile: true, activity: true }])('shows the real expense; edit and unlink preserve the item ($mobile/$activity)', async ({ mobile, activity }) => {
    data.items[0].budget_item_id = 42;
    const linked = expense();
    let unlinkBody: unknown;
    server.use(
      http.get(`/api/trips/${tripId}/budget`, () => HttpResponse.json({ items: [linked] })),
      http.put(`/api/trips/${tripId}/shopping/items/10/expense`, async ({ request }) => {
        unlinkBody = await request.json();
        data.items[0].budget_item_id = null;
        return HttpResponse.json({ item: data.items[0] });
      }),
    );
    const user = userEvent.setup();
    await open(user, mobile, activity);
    expect(await screen.findByText('Tea receipt')).toBeVisible();
    expect(screen.getByText('Groceries')).toBeVisible();
    expect(screen.getByText('$21.00')).toBeVisible();
    expect(screen.queryByText('Added to budget')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create expense' })).toBeDisabled();
    const row = screen.getByText('Tea receipt').closest(mobile ? 'div.flex.items-center' : 'div.bg-surface-card')!;
    await user.click(within(row as HTMLElement).getByRole('button', { name: 'Edit' }));
    const editor = within(screen.getAllByRole('dialog').slice(-1)[0]);
    expect(editor.getByPlaceholderText('e.g. Dinner, souvenirs, gas…')).toHaveValue('Tea receipt');
    await user.click(editor.getByRole('button', { name: 'Cancel' }));
    await user.click(screen.getByRole('button', { name: 'Unlink, keep the expense' }));
    await waitFor(() => expect(unlinkBody).toEqual({ budget_item_id: null }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Unlink, keep the expense' })).not.toBeInTheDocument());
    expect(data.items[0]).toMatchObject({ name: 'Tea', quantity: 2, purchased: false, budget_item_id: null, buyer_ids: [1] });
    expect(useTripStore.getState().budgetItems).toEqual([linked]);
  });
  it.each([false, true])('offers only free expenses and links one without buying the item (mobile=%s)', async mobile => {
    const available = expense();
    const other = buildBudgetItem({ id: 43, trip_id: tripId, name: 'Other shopping expense', total_price: 8 });
    const activity = buildBudgetItem({ id: 44, trip_id: tripId, name: 'Museum expense', place_id: 5, total_price: 9 });
    data.items.push({ ...data.items[0], id: 12, name: 'Coffee', budget_item_id: 43 });
    let body: unknown;
    server.use(
      http.get(`/api/trips/${tripId}/budget`, () => HttpResponse.json({ items: [available, other, activity] })),
      http.put(`/api/trips/${tripId}/shopping/items/10/expense`, async ({ request }) => {
        body = await request.json(); data.items[0].budget_item_id = 42;
        return HttpResponse.json({ item: data.items[0] });
      }),
    );
    const user = userEvent.setup();
    await open(user, mobile, false);
    await user.click(await screen.findByRole('button', { name: mobile ? 'Link' : /Link existing expense/ }));
    expect(screen.queryByRole('button', { name: /Other shopping expense|Museum expense/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Tea receipt/ }));
    await waitFor(() => expect(body).toEqual({ budget_item_id: 42 }));
    expect(await screen.findByRole('button', { name: 'Unlink, keep the expense' })).toBeVisible();
    expect(data.items[0].purchased).toBe(false);
  });
  it.each([false, true])('create first saves a new item, then opens the native editor without losing the item (mobile=%s)', async mobile => {
    server.use(http.put(`/api/trips/${tripId}/shopping/items/11`, async ({ request }) => {
      const patch = await request.json() as object;
      data.items = data.items.map(i => i.id === 11 ? { ...i, ...patch } : i);
      return HttpResponse.json({ item: data.items.find(i => i.id === 11) });
    }));
    const user = userEvent.setup();
    render(<ShoppingListPanel tripId={tripId} mobile={mobile} />);
    await user.click(await screen.findByRole('button', { name: 'Add shopping' }));
    const itemEditor = within(screen.getByRole('dialog', { name: 'Add item' }));
    await user.type(itemEditor.getByRole('textbox', { name: 'Item name' }), 'Souvenir');
    await user.click(itemEditor.getByRole('button', { name: 'Create expense' }));
    expect(await screen.findByPlaceholderText('e.g. Dinner, souvenirs, gas…')).toHaveValue('Souvenir');
    expect(data.items.filter(i => i.name === 'Souvenir')).toHaveLength(1);
    expect(data.items.find(i => i.name === 'Souvenir')?.purchased).toBe(false);
    await user.click(within(screen.getAllByRole('dialog').slice(-1)[0]).getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('dialog', { name: 'Add item' })).toBeVisible();
    expect(itemEditor.getByRole('textbox', { name: 'Item name' })).toHaveValue('Souvenir');
    await user.click(itemEditor.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(data.items.filter(i => i.name === 'Souvenir')).toHaveLength(1);
  });
});

describe('Native shopping lists', () => {
  it.each([false, true])('new lists have no currency setting and submit metadata only (mobile=%s)', async mobile => {
    const user = userEvent.setup();
    let submitted: unknown;
    server.use(http.post(`/api/trips/${tripId}/shopping/lists`, async ({ request }) => {
      submitted = await request.json();
      const list = { id: 2, trip_id: tripId, currency: 'SGD', ...submitted as { name: string; description: string } };
      data.lists.push(list);
      return HttpResponse.json({ list });
    }));
    render(<ShoppingListPanel tripId={tripId} mobile={mobile} />);
    await user.click(await screen.findByRole('button', { name: 'New list' }));
    const editor = within(await screen.findByRole('dialog', { name: 'New list' }));
    expect(editor.queryByRole('textbox', { name: 'Currency' })).not.toBeInTheDocument();
    await user.type(editor.getByRole('textbox', { name: 'List name' }), 'Trip list');
    await user.click(editor.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(submitted).toEqual({ name: 'Trip list', description: '' }));
  });
  it.each([false, true])('cached list currencies cannot override the trip in item and purchase editors (mobile=%s)', async mobile => {
    data.lists[0].currency = 'EUR';
    data.lists.push({ id: 2, trip_id: tripId, name: 'Food', description: '', currency: 'JPY' });
    const user = userEvent.setup();
    render(<ShoppingListPanel tripId={tripId} mobile={mobile} />);
    await user.click(await screen.findByRole('button', { name: 'Edit Tea' }));
    let editor = within(await screen.findByRole('dialog', { name: 'Edit item' }));
    expect(editor.getByText('Expected unit price · SGD')).toBeVisible();
    await user.click(editor.getByRole('button', { name: 'Cancel' }));
    await user.click(screen.getByRole('button', { name: 'Purchased: Tea' }));
    editor = within(await screen.findByRole('dialog', { name: 'Complete purchase' }));
    expect(editor.getByRole('textbox', { name: 'Purchase unit price · SGD' })).toBeVisible();
    expect(editor.queryByRole('textbox', { name: /EUR|JPY/ })).not.toBeInTheDocument();
  });
  it('TASK00 the Lists header opens creation for the current list', async () => {
    const { rerender } = render(<ShoppingListPanel tripId={tripId} inlineAdd={false} />);
    await screen.findByText('Tea');
    expect(screen.queryByRole('button', { name: 'Add shopping' })).not.toBeInTheDocument();
    rerender(<ShoppingListPanel tripId={tripId} inlineAdd={false} addItemSignal={1} />);
    expect(await screen.findByRole('dialog', { name: 'Add item' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Trip shopping lists' })).toHaveTextContent('Souvenirs');
  });
  it.each([false, true])('TASK01 body opens details without writing; trailing edit remains independent (mobile=%s)', async mobile => {
    const user = userEvent.setup();
    render(<ShoppingListPanel tripId={tripId} mobile={mobile} />);
    await user.click(await screen.findByRole('button', { name: 'Item name: Tea' }));
    expect(screen.queryByRole('dialog', { name: 'Edit item' })).not.toBeInTheDocument();
    expect(mobile ? screen.getByRole('dialog', { name: 'Tea' }) : screen.getByRole('region', { name: 'Tea' })).toBeVisible();
    expect(data.items[0]).toMatchObject({ purchased: false, quantity: 2, expected_price: 12.35 });
    await user.click(screen.getByRole('button', { name: 'Edit Tea' }));
    expect(await screen.findByRole('dialog', { name: 'Edit item' })).toBeVisible();
  });
  it.each([false, true])('TASK02 my filter and category filter combine and can be cleared (mobile=%s)', async mobile => {
    data.items.push({ ...data.items[0], id: 12, name: 'Coffee', category: 'drinks', buyer_ids: [2] });
    const user = userEvent.setup();
    render(<ShoppingListPanel tripId={tripId} mobile={mobile} />);
    await user.click(await screen.findByRole('button', { name: 'My Tasks' }));
    expect(screen.getByText('Tea')).toBeVisible();
    expect(screen.queryByText('Coffee')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Drinks' }));
    expect(screen.getByText('No matching items')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Drinks' }));
    expect(screen.getByText('Tea')).toBeVisible();
  });
  it.each([false, true])('TASK03 switching lists clears the detail and composer without changing items (mobile=%s)', async mobile => {
    data.lists.push({ ...data.lists[0], id: 2, name: 'Supplies' });
    data.items.push({ ...data.items[0], id: 12, list_id: 2, name: 'Coffee' });
    const user = userEvent.setup();
    render(<ShoppingListPanel tripId={tripId} mobile={mobile} />);
    await user.type(await screen.findByRole('textbox', { name: 'Item name' }), 'Unsaved');
    if (!mobile) await user.click(screen.getByRole('button', { name: 'Item name: Tea' }));
    if (mobile) await user.selectOptions(screen.getByRole('combobox', { name: 'Trip shopping lists' }), '2');
    else await user.click(screen.getByRole('button', { name: 'Supplies' }));
    expect(screen.getByText('Coffee')).toBeVisible();
    expect(screen.queryByRole('region', { name: 'Tea' })).not.toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Item name' })).toHaveValue('');
    expect(data.items).toHaveLength(2);
  });
  it('TASK04 keyboard opens a detail and independent purchase confirms before changing data', async () => {
    const user = userEvent.setup();
    render(<ShoppingListPanel tripId={tripId} />);
    const row = await screen.findByRole('button', { name: 'Item name: Tea' });
    row.focus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('region', { name: 'Tea' })).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Purchased: Tea' }));
    expect(data.items[0].purchased).toBe(false);
    await savePurchase(user);
    expect(within(screen.getByRole('region', { name: 'Tea' })).getByText('Purchased')).toBeVisible();
    expect(data.items[0].purchased).toBe(true);
  });
  it('TASK05 mobile full swipe opens confirmation; cancel keeps every field unchanged', async () => {
    const user = userEvent.setup();
    const { container } = render(<ShoppingListPanel tripId={tripId} mobile />);
    await screen.findByText('Tea');
    const row = container.querySelector('[data-shopping-item-id="10"]')!.parentElement!.parentElement!;
    row.getBoundingClientRect = () => ({ width: 360, height: 120, top: 100, left: 0, right: 360, bottom: 220, x: 0, y: 100, toJSON: () => ({}) });
    const original = structuredClone(data.items[0]);
    for (const [type, x] of [['touchstart', 70], ['touchmove', 130], ['touchmove', 320], ['touchend', 320]] as const) {
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'touches', { value: type === 'touchend' ? [] : [{ clientX: x, clientY: 150 }] });
      act(() => row.dispatchEvent(event));
    }
    const dialog = within(await screen.findByRole('dialog', { name: 'Complete purchase' }));
    expect(data.items[0]).toEqual(original);
    await user.click(dialog.getByRole('button', { name: 'Cancel' }));
    expect(data.items[0]).toEqual(original);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
  it.each([
    { currency: 'JPY', price: 123, quantity: 2, total: '246' },
    { currency: 'KWD', price: 1.234, quantity: 3, total: '3.702' },
    { currency: 'SGD', price: 0.1, quantity: 3, total: '0.30' },
  ])('PC06 shows exact decimal total $total for $currency', async ({ currency, price, quantity, total }) => {
    useTripStore.setState({ trip: buildTrip({ id: tripId, currency }) });
    data.lists[0].currency = currency;
    data.items[0] = { ...data.items[0], expected_price: price, quantity };
    const user = userEvent.setup();
    render(<ShoppingListPanel tripId={tripId} />);
    await user.click(await screen.findByRole('button', { name: 'Purchased: Tea' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Complete purchase' }));
    expect(dialog.getByRole('textbox', { name: `Total amount · ${currency}` })).toHaveValue(total);
  });
  it.each([403, 500].flatMap(status => [false, true].map(mobile => ({ status, mobile }))))
  ('PC10 keeps every purchase input after HTTP $status and retries (mobile=$mobile)', async ({ status, mobile }) => {
    let writes = 0;
    server.use(http.put(`/api/trips/${tripId}/shopping/items/10`, async ({ request }) => {
      writes++;
      if (writes === 1) return HttpResponse.json({ error: 'QA temporary refusal' }, { status });
      const patch = await request.json() as object;
      data.items[0] = { ...data.items[0], ...patch };
      return HttpResponse.json({ item: data.items[0] });
    }));
    const user = userEvent.setup();
    render(<ShoppingListPanel tripId={tripId} mobile={mobile} />);
    await user.click(await screen.findByRole('button', { name: 'Purchased: Tea' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Complete purchase' }));
    await user.clear(dialog.getByRole('textbox', { name: 'Quantity' }));
    await user.paste('4');
    await user.clear(dialog.getByRole('textbox', { name: 'Total amount · SGD' }));
    await user.paste('50');
    await user.click(dialog.getByRole('checkbox', { name: 'Alex' }));
    await user.click(dialog.getByRole('checkbox', { name: 'Freya' }));
    await user.click(dialog.getByRole('button', { name: 'Save' }));
    expect(await dialog.findByRole('alert')).toHaveTextContent('QA temporary refusal');
    expect(data.items[0]).toMatchObject({ quantity: 2, expected_price: 12.35, purchased: false, buyer_ids: [1] });
    expect(dialog.getByRole('textbox', { name: 'Quantity' })).toHaveValue('4');
    expect(dialog.getByRole('textbox', { name: 'Purchase unit price · SGD' })).toHaveValue('12.50');
    expect(dialog.getByRole('checkbox', { name: 'Freya' })).toHaveAttribute('aria-checked', 'true');
    await user.click(dialog.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(data.items[0]).toMatchObject({ quantity: 4, expected_price: 12.5, purchased: true, buyer_ids: [2] });
    expect(writes).toBe(2);
  });
  it.each([false, true])('UX02 read-only users see records without any write action (mobile=%s)', async mobile => {
    useAuthStore.setState({ user: buildUser({ id: 2, role: 'user' }) });
    usePermissionsStore.getState().setPermissions({ packing_edit: 'admin' });
    render(<ShoppingListPanel tripId={tripId} mobile={mobile} />);
    await screen.findByText('Tea');
    for (const name of ['Edit Tea', 'Purchased: Tea', 'Add link Tea', 'New list', 'Add shopping']) {
      expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
    }
    expect(mobile ? screen.getByRole('combobox', { name: 'Trip shopping lists' }) : screen.getByRole('button', { name: 'Souvenirs' })).toBeVisible();
  });
  it.each([false, true])('UX06/UX07 reads the account cache offline and isolates another account (mobile=%s)', async mobile => {
    await reopenForUser(1);
    await offlineDb.shoppingStates.put({ tripId, state: data });
    const offline = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    try {
      render(<ShoppingListPanel tripId={tripId} mobile={mobile} />);
      await screen.findByText('Tea');
      await reopenForUser(2);
      useAuthStore.setState({ user: buildUser({ id: 2, role: 'user' }) });
      await screen.findByText('Plan your trip shopping');
      expect(screen.queryByText('Tea')).not.toBeInTheDocument();
      expect(screen.queryByRole('combobox', { name: 'Trip shopping lists' })).not.toBeInTheDocument();
    } finally {
      offline.mockRestore();
      await reopenForUser(1);
      await offlineDb.shoppingStates.delete(tripId);
    }
  });
  it.each([
    { field: 'Quantity', value: '1.5' }, { field: 'Quantity', value: '-1' },
    { field: 'Purchase unit price · SGD', value: '-12.35' },
    { field: 'Total amount · SGD', value: '-24.70' },
  ].flatMap(input => [false, true].map(mobile => ({ ...input, mobile }))))
  ('PC08 rejects pasted $value in $field without silently changing it (mobile=$mobile)', async ({ field, value, mobile }) => {
    const user = userEvent.setup();
    render(<ShoppingListPanel tripId={tripId} mobile={mobile} />);
    await user.click(await screen.findByRole('button', { name: 'Purchased: Tea' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Complete purchase' }));
    const input = dialog.getByRole('textbox', { name: field });
    await user.click(input); await user.clear(input); await user.paste(value);
    expect(input).toHaveValue(value);
    expect(dialog.getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(dialog.getByRole('alert')).toBeVisible();
    expect(data.items[0]).toMatchObject({ purchased: false, quantity: 2, expected_price: 12.35 });
  });
  it.each([
    { field: 'Quantity', value: '' }, { field: 'Quantity', value: '0' },
    { field: 'Quantity', value: '1.5' }, { field: 'Quantity', value: '-1' },
    { field: 'Expected unit price · SGD', value: '-12.35' },
    { field: 'Expected unit price · SGD', value: '1.234' },
  ].flatMap(input => [false, true].map(mobile => ({ ...input, mobile }))))
  ('IT03/IT05 preserves invalid editor input $value in $field (mobile=$mobile)', async ({ field, value, mobile }) => {
    const user = userEvent.setup();
    render(<ShoppingListPanel tripId={tripId} mobile={mobile} />);
    await user.click(await screen.findByRole('button', { name: 'Edit Tea' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Edit item' }));
    const input = dialog.getByRole('textbox', { name: field });
    await user.clear(input);
    if (value) await user.paste(value);
    expect(input).toHaveValue(value);
    expect(dialog.getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(dialog.getByRole('alert')).toBeVisible();
    expect(data.items[0]).toMatchObject({ quantity: 2, expected_price: 12.35 });
  });
  it.each([
    { mobile: false, activity: false }, { mobile: true, activity: false },
    { mobile: false, activity: true }, { mobile: true, activity: true },
  ])('cancelling purchase leaves price and status unchanged (mobile=$mobile, activity=$activity)', async ({ mobile, activity }) => {
    data.items[0].associations = [{ place_id: 5 }];
    const original = structuredClone(data.items[0]);
    const user = userEvent.setup();
    render(activity ? <ShoppingPlaceSection tripId={tripId} placeId={5} mobile={mobile} hideWhenEmpty />
      : <ShoppingListPanel tripId={tripId} mobile={mobile} />);
    await user.click(await screen.findByRole('button', { name: 'Purchased: Tea' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Complete purchase' }));
    const price = dialog.getByRole('textbox', { name: 'Purchase unit price · SGD' });
    expect(price).toHaveValue('12.35');
    expect(data.items[0]).toEqual(original);
    await user.clear(price); await user.type(price, '15');
    const quantity = dialog.getByRole('textbox', { name: 'Quantity' });
    await user.clear(quantity); await user.type(quantity, '4');
    await user.click(dialog.getByRole('checkbox', { name: 'Freya' }));
    const total = dialog.getByRole('textbox', { name: 'Total amount · SGD' });
    await user.clear(total); await user.type(total, '80');
    await user.click(dialog.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(data.items[0]).toEqual(original);
    expect(screen.getByRole('button', { name: 'Purchased: Tea' })).toHaveAttribute('aria-pressed', 'false');
  });
  it.each([
    { mobile: false, activity: false }, { mobile: true, activity: false },
    { mobile: false, activity: true }, { mobile: true, activity: true },
  ])('edits required buyers, quantity and both prices in the purchase window (mobile=$mobile, activity=$activity)', async ({ mobile, activity }) => {
    data.items[0].associations = [{ place_id: 5 }, { place_id: 6 }];
    const user = userEvent.setup();
    render(activity ? <ShoppingPlaceSection tripId={tripId} placeId={5} mobile={mobile} hideWhenEmpty />
      : <ShoppingListPanel tripId={tripId} mobile={mobile} />);
    await user.click(await screen.findByRole('button', { name: 'Purchased: Tea' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Complete purchase' }));
    await user.click(dialog.getByRole('checkbox', { name: 'Alex' }));
    expect(dialog.getByRole('button', { name: 'Save' })).toBeDisabled();
    await user.click(dialog.getByRole('checkbox', { name: 'Freya' }));
    const quantity = dialog.getByRole('textbox', { name: 'Quantity' });
    const price = dialog.getByRole('textbox', { name: 'Purchase unit price · SGD' });
    const total = dialog.getByRole('textbox', { name: 'Total amount · SGD' });
    expect(total).toHaveValue('24.70');
    await user.clear(quantity);
    expect(dialog.getByRole('button', { name: 'Save' })).toBeDisabled();
    await user.type(quantity, '4');
    expect(total).toHaveValue('49.40');
    await user.clear(price); await user.type(price, '15');
    expect(total).toHaveValue('60.00');
    await user.clear(total); await user.type(total, '50');
    expect(price).toHaveValue('12.50');
    await savePurchase(user);
    expect(data.items[0]).toMatchObject({ quantity: 4, expected_price: 12.5, buyer_ids: [2], purchased: true,
      associations: [{ place_id: 5 }, { place_id: 6 }], description: 'Green tea' });
    expect(screen.queryByRole('button', { name: 'Purchased: Tea' })).not.toBeInTheDocument();
  });
  it.each([false, true])('shows and saves the same rounded total, then recalculates when quantity changes (mobile=%s)', async mobile => {
    const user = userEvent.setup();
    render(<ShoppingListPanel tripId={tripId} mobile={mobile} />);
    await user.click(await screen.findByRole('button', { name: 'Purchased: Tea' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Complete purchase' }));
    const quantity = dialog.getByRole('textbox', { name: 'Quantity' });
    const price = dialog.getByRole('textbox', { name: 'Purchase unit price · SGD' });
    const total = dialog.getByRole('textbox', { name: 'Total amount · SGD' });
    await user.clear(quantity); await user.type(quantity, '3');
    await user.clear(total); await user.type(total, '10');
    expect(price).toHaveValue('3.33');
    expect(dialog.getByRole('status')).toHaveTextContent('9.99');
    await user.tab();
    expect(total).toHaveValue('9.99');
    await user.clear(quantity); await user.type(quantity, '4');
    expect(price).toHaveValue('3.33');
    expect(total).toHaveValue('13.32');
    await savePurchase(user);
    expect(data.items[0]).toMatchObject({ expected_price: 3.33, quantity: 4, purchased: true });
  });
  it.each([false, true])('rejects invalid total and quantity without changing data (mobile=%s)', async mobile => {
    const original = structuredClone(data.items[0]);
    const user = userEvent.setup();
    render(<ShoppingListPanel tripId={tripId} mobile={mobile} />);
    await user.click(await screen.findByRole('button', { name: 'Purchased: Tea' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Complete purchase' }));
    const total = dialog.getByRole('textbox', { name: 'Total amount · SGD' });
    await user.clear(total); await user.type(total, '10.001');
    expect(dialog.getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(dialog.getByRole('alert')).toHaveTextContent('at most 2 decimal places');
    await user.clear(total); await user.type(total, '30');
    const quantity = dialog.getByRole('textbox', { name: 'Quantity' });
    await user.clear(quantity); await user.type(quantity, '0');
    expect(dialog.getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(dialog.getByRole('alert')).toHaveTextContent('1 to 9999');
    await user.clear(quantity); await user.type(quantity, '10000');
    expect(dialog.getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(data.items[0]).toEqual(original);
  });
  it.each([
    { mobile: false, activity: false }, { mobile: true, activity: false },
    { mobile: false, activity: true }, { mobile: true, activity: true },
  ])('saving purchase changes unit price and completion together (mobile=$mobile, activity=$activity)', async ({ mobile, activity }) => {
    data.items[0].associations = [{ place_id: 5 }, { place_id: 6 }];
    data.items[0].buyer_ids = [1, 2];
    const user = userEvent.setup();
    render(activity ? <ShoppingPlaceSection tripId={tripId} placeId={5} mobile={mobile} hideWhenEmpty />
      : <ShoppingListPanel tripId={tripId} mobile={mobile} />);
    await user.click(await screen.findByRole('button', { name: 'Purchased: Tea' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Complete purchase' }));
    const price = dialog.getByRole('textbox', { name: 'Purchase unit price · SGD' });
    await user.clear(price); await user.type(price, '13,50');
    expect(dialog.getByText(/Total amount:.*27/)).toBeVisible();
    await savePurchase(user);
    expect(data.items[0]).toMatchObject({ expected_price: 13.5, purchased: true, quantity: 2, buyer_ids: [1, 2],
      associations: [{ place_id: 5 }, { place_id: 6 }], description: 'Green tea' });
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Edit Tea × 2' })).not.toBeInTheDocument());
  });
  it.each([false, true])('an unpriced item can be purchased for zero (mobile=%s)', async mobile => {
    data.items[0].expected_price = null;
    const user = userEvent.setup();
    render(<ShoppingListPanel tripId={tripId} mobile={mobile} />);
    await user.click(await screen.findByRole('button', { name: 'Purchased: Tea' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Complete purchase' }));
    const price = dialog.getByRole('textbox', { name: 'Purchase unit price · SGD' });
    expect(price).toHaveValue('');
    await user.type(price, '0');
    await savePurchase(user);
    expect(data.items[0]).toMatchObject({ expected_price: 0, purchased: true });
  });
  it.each([
    { currency: 'JPY', total: '25', unit: '13', saved: 13 },
    { currency: 'KWD', total: '2.469', unit: '1.235', saved: 1.235 },
  ])('total conversion follows $currency precision and keeps the rounded total visible', async ({ currency, total: value, unit, saved }) => {
    useTripStore.setState({ trip: buildTrip({ id: tripId, currency }) });
    data.lists[0].currency = currency; data.items[0].expected_price = 12;
    const user = userEvent.setup();
    render(<ShoppingListPanel tripId={tripId} />);
    await user.click(await screen.findByRole('button', { name: 'Purchased: Tea' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Complete purchase' }));
    const total = dialog.getByRole('textbox', { name: `Total amount · ${currency}` });
    await user.clear(total); await user.type(total, value);
    expect(dialog.getByRole('textbox', { name: `Purchase unit price · ${currency}` })).toHaveValue(unit);
    expect(dialog.getByRole('status')).toBeVisible();
    await savePurchase(user);
    expect(data.items[0]).toMatchObject({ expected_price: saved, quantity: 2, purchased: true });
  });
  it.each([false, true])('invalid precision prevents purchase and follows the trip currency (mobile=%s)', async mobile => {
    useTripStore.setState({ trip: buildTrip({ id: tripId, currency: 'JPY' }) });
    data.lists[0].currency = 'JPY'; data.items[0].expected_price = 12;
    const user = userEvent.setup();
    render(<ShoppingListPanel tripId={tripId} mobile={mobile} />);
    await user.click(await screen.findByRole('button', { name: 'Purchased: Tea' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Complete purchase' }));
    const price = dialog.getByRole('textbox', { name: 'Purchase unit price · JPY' });
    await user.clear(price); await user.type(price, '13.5');
    expect(dialog.getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(dialog.getByRole('alert')).toHaveTextContent('at most 0 decimal places');
    expect(data.items[0]).toMatchObject({ expected_price: 12, purchased: false });
    await user.clear(price); await user.type(price, '13');
    await savePurchase(user);
    expect(data.items[0]).toMatchObject({ expected_price: 13, purchased: true });
  });
  it('a failed price confirmation stays open and retries without hiding the last activity item', async () => {
    data.items[0].associations = [{ place_id: 5 }];
    let writes = 0;
    server.use(http.put(`/api/trips/${tripId}/shopping/items/10`, async ({ request }) => {
      expect(await request.json()).toEqual({ purchased: true, expected_price: 15, quantity: 4, buyer_ids: [2] });
      if (++writes === 1) return HttpResponse.json({ error: 'Save interrupted' }, { status: 503 });
      data.items[0] = { ...data.items[0], purchased: true, expected_price: 15, quantity: 4, buyer_ids: [2] };
      return HttpResponse.json({ item: data.items[0] });
    }));
    const user = userEvent.setup();
    render(<div data-testid="activity"><ShoppingPlaceSection tripId={tripId} placeId={5} mobile hideWhenEmpty /></div>);
    await user.click(await screen.findByRole('button', { name: 'Purchased: Tea' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Complete purchase' }));
    const price = dialog.getByRole('textbox', { name: 'Purchase unit price · SGD' });
    await user.clear(price); await user.type(price, '15');
    const quantity = dialog.getByRole('textbox', { name: 'Quantity' });
    await user.clear(quantity); await user.type(quantity, '4');
    await user.click(dialog.getByRole('checkbox', { name: 'Alex' }));
    await user.click(dialog.getByRole('checkbox', { name: 'Freya' }));
    await user.click(dialog.getByRole('button', { name: 'Save' }));
    expect(await dialog.findByRole('alert')).toHaveTextContent('Save interrupted');
    expect(data.items[0]).toMatchObject({ expected_price: 12.35, purchased: false, quantity: 2, buyer_ids: [1] });
    expect(quantity).toHaveValue('4');
    expect(dialog.getByRole('checkbox', { name: 'Freya' })).toHaveAttribute('aria-checked', 'true');
    await savePurchase(user);
    expect(screen.getByTestId('activity')).toBeEmptyDOMElement();
    expect(writes).toBe(2);
  });
  it.each([false, true])('edits multiple buyers including a guest and preserves them on completion (mobile=%s)', async mobile => {
    const user = userEvent.setup();
    render(<ShoppingListPanel tripId={tripId} mobile={mobile} />);
    await user.click(await screen.findByRole('button', { name: 'Edit Tea' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Edit item' }));
    expect(dialog.getByRole('checkbox', { name: 'Alex' })).toHaveAttribute('aria-checked', 'true');
    await user.click(dialog.getByRole('checkbox', { name: 'Freya' }));
    expect(dialog.getByRole('checkbox', { name: 'Freya' })).toHaveAttribute('aria-checked', 'true');
    await user.click(dialog.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(data.items[0].buyer_ids).toEqual([1, 2]));
    await screen.findByText('Buyers: Alex · Freya');
    await user.click(screen.getByRole('button', { name: 'Purchased: Tea' }));
    await savePurchase(user);
    await user.click(await screen.findByRole('button', { name: 'Purchased 1' }));
    expect(data.items[0]).toMatchObject({ buyer_ids: [1, 2], purchased: true });
    expect(await screen.findByText('Buyers: Alex · Freya')).toBeVisible();
  });
  it.each([false, true])('blocks saving after deselecting every buyer (mobile=%s)', async mobile => {
    const user = userEvent.setup();
    render(<ShoppingListPanel tripId={tripId} mobile={mobile} />);
    await user.click(await screen.findByRole('button', { name: 'Edit Tea' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Edit item' }));
    await user.click(dialog.getByRole('checkbox', { name: 'Alex' }));
    expect(dialog.getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(dialog.getByText('Select at least one buyer.')).toBeVisible();
    expect(data.items[0].buyer_ids).toEqual([1]);
    await user.click(dialog.getByRole('checkbox', { name: 'Freya' }));
    expect(dialog.getByRole('button', { name: 'Save' })).toBeEnabled();
    await user.click(dialog.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(data.items[0].buyer_ids).toEqual([2]));
  });
  it('shows former buyers and allows replacing them without losing the item', async () => {
    data.buyers[1].current = false;
    data.items[0].buyer_ids = [2];
    const user = userEvent.setup();
    render(<ShoppingListPanel tripId={tripId} />);
    await user.click(await screen.findByRole('button', { name: 'Edit Tea' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Edit item' }));
    expect(dialog.getByText('Former member')).toBeVisible();
    expect(dialog.getByRole('checkbox', { name: 'Freya' })).toHaveAttribute('aria-checked', 'true');
    await user.click(dialog.getByRole('checkbox', { name: 'Alex' }));
    await user.click(dialog.getByRole('checkbox', { name: 'Freya' }));
    await user.click(dialog.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(data.items[0]).toMatchObject({ buyer_ids: [1], quantity: 2, expected_price: 12.35 }));
  });
  it.each([false, true])('defaults new items to the current member and supports multi-select (mobile=%s)', async mobile => {
    const user = userEvent.setup();
    render(<ShoppingPlaceSection tripId={tripId} placeId={5} mobile={mobile} />);
    await user.click(await screen.findByRole('button', { name: 'Add shopping' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Add item' }));
    expect(dialog.getByRole('checkbox', { name: 'Alex' })).toHaveAttribute('aria-checked', 'true');
    await user.click(dialog.getByRole('checkbox', { name: 'Freya' }));
    await user.type(dialog.getByRole('textbox', { name: 'Item name' }), 'Coffee');
    await user.click(dialog.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(data.items[1]).toMatchObject({ buyer_ids: [1, 2], associations: [{ place_id: 5 }] }));
  });
  it('quick add and toggle share their updated state with the native list', async () => {
    const user = userEvent.setup();
    render(<ShoppingListPanel tripId={tripId} />);
    await screen.findByRole('button', { name: 'Edit Tea' });
    await user.click(screen.getByRole('button', { name: 'Purchased: Tea' }));
    await savePurchase(user);
    await user.click(await screen.findByRole('button', { name: 'Purchased 1' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Cancel purchase: Tea' })).toHaveAttribute('aria-pressed', 'true'));
    expect(screen.queryByRole('button', { name: 'Purchased: Tea' })).not.toBeInTheDocument();
    expect(data.items[0]).toMatchObject({ quantity: 2, expected_price: 12.35 });
    await user.type(screen.getByRole('textbox', { name: 'Item name' }), 'Coffee');
    await user.click(screen.getByRole('button', { name: 'Add item' }));
    await screen.findByRole('button', { name: 'Edit Coffee' });
    expect(data.items.find(item => item.name === 'Coffee')?.buyer_ids).toEqual([1]);
  });
  it.each([false, true])('quick add opens buyer selection when the caller is not a trip member (mobile=%s)', async mobile => {
    data.buyers[0].current = false;
    const user = userEvent.setup();
    render(<ShoppingListPanel tripId={tripId} mobile={mobile} />);
    await screen.findByRole('button', { name: 'Edit Tea' });
    await user.type(screen.getByRole('textbox', { name: 'Item name' }), 'Coffee');
    await user.click(screen.getByRole('button', { name: 'Add item' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Add item' }));
    expect(dialog.getByRole('textbox', { name: 'Item name' })).toHaveValue('Coffee');
    expect(dialog.getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(data.items).toHaveLength(1);
    await user.click(dialog.getByRole('checkbox', { name: 'Freya' }));
    await user.click(dialog.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(data.items[1]).toMatchObject({ name: 'Coffee', buyer_ids: [2] }));
  });
  it('the phone opens its sheet from the explicit edit action', async () => {
    const user = userEvent.setup();
    render(<ShoppingListPanel tripId={tripId} mobile />);
    await user.click(await screen.findByRole('button', { name: 'Edit Tea' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit item' });
    expect(dialog).toHaveClass('m-form-sheet');
    expect(within(dialog).getByRole('textbox', { name: 'Item name' })).toHaveValue('Tea');
  });
  it.each([false, true])('the record binding action saves only its place links (mobile=%s)', async mobile => {
    const user = userEvent.setup();
    render(<ShoppingListPanel tripId={tripId} mobile={mobile} />);
    await user.click(await screen.findByRole('button', { name: 'Add link Tea' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Linked places' }));
    await user.click(dialog.getByRole('button', { name: 'Add link' }));
    await user.click(await screen.findByRole('button', { name: 'Market' }));
    await user.click(dialog.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(data.items[0].associations).toEqual([{ place_id: 5 }]));
    expect(data.items[0]).toMatchObject({ name: 'Tea', quantity: 2, expected_price: 12.35, purchased: false, buyer_ids: [1] });
  });
  it('a place creates an item with the place already associated', async () => {
    const user = userEvent.setup();
    render(<ShoppingPlaceSection tripId={tripId} placeId={5} />);
    await user.click(await screen.findByRole('button', { name: 'Add shopping' }));
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Remove link Market' })).toBeVisible();
    await user.type(screen.getByRole('textbox', { name: 'Item name' }), 'Coffee');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(data.items[1]?.associations).toEqual([{ place_id: 5 }]));
  });
  it('a revoked trip never displays stale cached content after HTTP refusal', async () => {
    server.use(http.get(`/api/trips/${tripId}/shopping`, () => HttpResponse.json({ error: 'Trip not found' }, { status: 404 })));
    render(<ShoppingListPanel tripId={tripId} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Trip not found');
    expect(screen.queryByText('Tea')).not.toBeInTheDocument();
  });
  it('reopening a purchased item preserves its linked expense', async () => {
    const user = userEvent.setup();
    data.items[0].purchased = true;
    data.items[0].budget_item_id = 42;
    server.use(
      http.post(`/api/trips/${tripId}/shopping/items/10/reopen`, async ({ request }) => {
        expect(await request.json()).toEqual({ delete_expense: false });
        data.items[0].purchased = false;
        return HttpResponse.json({ item: data.items[0] });
      }),
    );
    render(<ShoppingListPanel tripId={tripId} />);
    await user.click(await screen.findByRole('button', { name: 'Purchased 1' }));
    await user.click(screen.getByRole('button', { name: 'Cancel purchase: Tea' }));
    const reopen = within(await screen.findByRole('dialog'));
    await user.click(reopen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Purchased: Tea' })).toHaveAttribute('aria-pressed', 'false'));
    expect(data.items[0].budget_item_id).toBe(42);
  });
  it('a place adds an eleventh link and keeps all existing links', async () => {
    const user = userEvent.setup();
    data.items[0].associations = Array.from({ length: 10 }, (_, i) => ({ place_id: 100 + i }));
    render(<ShoppingPlaceSection tripId={tripId} placeId={5} />);
    await user.click(await screen.findByRole('button', { name: 'Add link' }));
    await user.click(screen.getByRole('button', { name: /^Tea/ }));
    await waitFor(() => expect(data.items[0].associations).toEqual([
      ...Array.from({ length: 10 }, (_, i) => ({ place_id: 100 + i })), { place_id: 5 },
    ]));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
  it.each([false, true])('the item dropdown keeps adding places beyond ten (mobile=%s)', async mobile => {
    const user = userEvent.setup();
    data.targets = Array.from({ length: 12 }, (_, i) => ({ place_id: 100 + i, name: `Place ${i + 1}` }));
    data.items[0].associations = data.targets.slice(0, 11).map(({ place_id }) => ({ place_id }));
    render(<ShoppingListPanel tripId={tripId} mobile={mobile} />);
    await user.click(await screen.findByRole('button', { name: 'Edit Tea' }));
    const editor = within(await screen.findByRole('dialog', { name: 'Edit item' }));
    await user.click(editor.getByRole('button', { name: 'Add link' }));
    await user.click(screen.getByRole('button', { name: /^Place 12$/ }));
    await user.click(editor.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(data.items[0].associations).toEqual(data.targets.map(({ place_id }) => ({ place_id }))));
  });
  it.each([
    { mobile: false, source: 'shopping-list' },
    { mobile: true, source: 'shopping-list' },
    { mobile: false, source: 'activity' },
    { mobile: true, source: 'activity' },
  ])('completion from $source updates all linked places and keeps the list (mobile=$mobile)', async ({ mobile, source }) => {
    const user = userEvent.setup();
    data.items[0].associations = [{ place_id: 5 }, { place_id: 6 }];
    data.items.push({ ...data.items[0], id: 12, name: 'Coffee', purchased: true });
    render(<>
      <div data-testid="activity"><ShoppingPlaceSection tripId={tripId} placeId={5} mobile={mobile} hideWhenEmpty /></div>
      <div data-testid="other-place"><ShoppingPlaceSection tripId={tripId} placeId={6} mobile={mobile} hideWhenEmpty /></div>
      <div data-testid="summary"><ShoppingSummary tripId={tripId} placeId={5} mobile={mobile} /></div>
      <div data-testid="other-summary"><ShoppingSummary tripId={tripId} placeId={6} mobile={mobile} /></div>
      <div data-testid="shopping-list"><ShoppingListPanel tripId={tripId} mobile={mobile} /></div>
    </>);
    await screen.findByRole('button', { name: 'Edit Tea' });
    for (const id of ['activity', 'other-place', 'summary', 'other-summary']) {
      expect(within(screen.getByTestId(id)).getByText(/Tea × 2/)).toBeVisible();
      expect(within(screen.getByTestId(id)).queryByText(/Coffee/)).not.toBeInTheDocument();
    }
    expect(screen.queryByRole('button', { name: 'Edit Coffee' })).not.toBeInTheDocument();
    await user.click(within(screen.getByTestId(source)).getByRole('button', { name: 'Purchased: Tea' }));
    await savePurchase(user);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => {
      for (const id of ['activity', 'other-place', 'summary', 'other-summary']) {
        expect(within(screen.getByTestId(id)).queryByText(/Tea × 2/)).not.toBeInTheDocument();
        expect(screen.getByTestId(id)).toBeEmptyDOMElement();
      }
    });
    expect(screen.queryByRole('button', { name: 'Edit Tea' })).not.toBeInTheDocument();
    await waitFor(() => expect(data.items[0]).toMatchObject({ purchased: true, quantity: 2, expected_price: 12.35 }));
    expect(data.items[0].associations).toEqual([{ place_id: 5 }, { place_id: 6 }]);
    await user.click(within(screen.getByTestId('shopping-list')).getByRole('button', { name: 'Purchased 2' }));
    expect(screen.getByRole('button', { name: 'Edit Tea' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Edit Coffee' })).toBeVisible();
    await user.click(within(screen.getByTestId('shopping-list')).getByRole('button', { name: 'Cancel purchase: Tea' }));
    await waitFor(() => expect(within(screen.getByTestId('summary')).getByText(/Tea × 2/)).toBeVisible());
  });
  it.each([false, true])('purchased records fold by default and can be reopened without losing their data (mobile=%s)', async mobile => {
    const user = userEvent.setup();
    data.items[0].purchased = true;
    data.items[0].associations = [{ place_id: 5 }, { place_id: 6 }];
    data.items.push({ ...data.items[0], id: 12, name: 'Coffee', purchased: false });
    render(<ShoppingListPanel tripId={tripId} mobile={mobile} />);
    const disclosure = await screen.findByRole('button', { name: 'Purchased 1' });
    expect(disclosure).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByRole('button', { name: 'Edit Coffee' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Edit Tea' })).not.toBeInTheDocument();
    await user.click(disclosure);
    expect(disclosure).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('button', { name: 'Add link Tea' })).toBeVisible();
    const cancel = screen.getByRole('button', { name: 'Cancel purchase: Tea' });
    expect(cancel).toHaveAttribute('title', 'Cancel purchase');
    expect(screen.queryByRole('button', { name: 'Purchased: Tea' })).not.toBeInTheDocument();
    await user.click(cancel);
    expect(screen.queryByRole('dialog', { name: 'Complete purchase' })).not.toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Purchased 1' })).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Edit Tea' })).toBeVisible();
    expect(data.items[0]).toMatchObject({ purchased: false, quantity: 2, expected_price: 12.35, associations: [{ place_id: 5 }, { place_id: 6 }] });
  });
  it.each([false, true])('failed cancellation restores the purchased action and retains every field (mobile=%s)', async mobile => {
    data.items[0].purchased = true;
    const original = structuredClone(data.items[0]);
    server.use(http.put(`/api/trips/${tripId}/shopping/items/10`, async ({ request }) => {
      expect(await request.json()).toEqual({ purchased: false });
      return HttpResponse.json({ error: 'Cancellation interrupted' }, { status: 503 });
    }));
    const user = userEvent.setup();
    render(<ShoppingListPanel tripId={tripId} mobile={mobile} />);
    await user.click(await screen.findByRole('button', { name: 'Purchased 1' }));
    await user.click(screen.getByRole('button', { name: 'Cancel purchase: Tea' }));
    await screen.findByRole('alert');
    expect(await screen.findByRole('button', { name: 'Cancel purchase: Tea' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('dialog', { name: 'Complete purchase' })).not.toBeInTheDocument();
    expect(data.items[0]).toEqual(original);
  });
  it.each([false, true])('search and the purchased filter reveal folded results (mobile=%s)', async mobile => {
    const user = userEvent.setup();
    data.items[0].purchased = true;
    render(<ShoppingListPanel tripId={tripId} mobile={mobile} />);
    await screen.findByRole('button', { name: 'Purchased 1' });
    await user.type(screen.getByRole('textbox', { name: 'Search items or notes' }), 'Tea');
    expect(screen.getByRole('button', { name: 'Purchased 1' })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('button', { name: 'Edit Tea' })).toBeVisible();
    await user.clear(screen.getByRole('textbox', { name: 'Search items or notes' }));
    await user.click(screen.getByRole('button', { name: 'Purchased 1' }));
    await user.click(screen.getByRole('button', { name: 'Bought' }));
    expect(screen.getByRole('button', { name: 'Edit Tea' })).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'To buy' }));
    expect(screen.queryByRole('button', { name: 'Purchased 1' })).not.toBeInTheDocument();
  });
  it.each([false, true])('the editor adds and removes multiple links through the native dropdown (mobile=%s)', async mobile => {
    const user = userEvent.setup();
    render(<ShoppingListPanel tripId={tripId} mobile={mobile} />);
    await user.click(await screen.findByRole('button', { name: 'Edit Tea' }));
    const editor = within(await screen.findByRole('dialog', { name: 'Edit item' }));
    await user.click(editor.getByRole('button', { name: 'Add link' }));
    await user.click(screen.getByRole('button', { name: /^Market/ }));
    expect(editor.getByRole('button', { name: 'Remove link Market' })).toBeVisible();
    await user.click(editor.getByRole('button', { name: 'Add link' }));
    expect(screen.queryByRole('button', { name: /^Market/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Whole day/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^Bakery/ }));
    await user.click(editor.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(data.items[0].associations).toEqual([{ place_id: 5 }, { place_id: 6 }]));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'Edit Tea' }));
    const reopened = within(await screen.findByRole('dialog', { name: 'Edit item' }));
    expect(reopened.getByRole('button', { name: 'Remove link Bakery' })).toBeVisible();
    await user.click(reopened.getByRole('button', { name: 'Remove link Market' }));
    await user.click(reopened.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(data.items[0].associations).toEqual([{ place_id: 6 }]));
  });
  it('the activity dropdown links an open item from another list and excludes purchased items', async () => {
    const user = userEvent.setup();
    data.lists.push({ id: 2, trip_id: tripId, name: 'Food', description: '', currency: 'SGD' });
    data.items[0].list_id = 2;
    data.items.push({ ...data.items[0], id: 12, name: 'Coffee', purchased: true });
    data.items[0].associations = [{ place_id: 6 }];
    render(<ShoppingPlaceSection tripId={tripId} placeId={5} />);
    await user.click(await screen.findByRole('button', { name: 'Add link' }));
    expect(screen.queryByRole('button', { name: /^Coffee/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^Tea/ }));
    await waitFor(() => expect(data.items[0].associations).toEqual([{ place_id: 6 }, { place_id: 5 }]));
    expect(await screen.findByRole('button', { name: 'Edit Tea × 2' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Add link' })).toBeDisabled();
  });
  it.each([false, true])('an empty preview stays hidden while the editor can link its first open item (mobile=%s)', async mobile => {
    const user = userEvent.setup();
    data.items.push({ ...data.items[0], id: 12, name: 'Coffee', purchased: true, associations: [{ place_id: 5 }] });
    render(<>
      <div data-testid="preview"><ShoppingPlaceSection tripId={tripId} placeId={5} mobile={mobile} hideWhenEmpty /></div>
      <div data-testid="editor"><ShoppingPlaceSection tripId={tripId} placeId={5} mobile={mobile} /></div>
    </>);
    const editor = within(screen.getByTestId('editor'));
    await editor.findByRole('button', { name: 'Add shopping' });
    expect(screen.getByTestId('preview')).toBeEmptyDOMElement();
    await user.click(editor.getByRole('button', { name: 'Add link' }));
    await user.click(screen.getByRole('button', { name: /^Tea/ }));
    await waitFor(() => expect(within(screen.getByTestId('preview')).getByRole('button', { name: 'Edit Tea × 2' })).toBeVisible());
    expect(within(screen.getByTestId('preview')).queryByText(/Coffee/)).not.toBeInTheDocument();
  });
  it.each([false, true])('creation chooses its list inside the editor and keeps the current place (mobile=%s)', async mobile => {
    const user = userEvent.setup();
    data.lists.push({ id: 2, trip_id: tripId, name: 'Food', description: '', currency: 'EUR' });
    render(<ShoppingPlaceSection tripId={tripId} placeId={5} mobile={mobile} />);
    await user.click(await screen.findByRole('button', { name: 'Add shopping' }));
    const editor = within(await screen.findByRole('dialog', { name: 'Add item' }));
    await user.click(editor.getByRole('button', { name: 'Trip shopping lists' }));
    await user.click(screen.getByRole('button', { name: /^Food/ }));
    expect(editor.getByText('Expected unit price · SGD')).toBeVisible();
    await user.type(editor.getByRole('textbox', { name: 'Item name' }), 'Coffee');
    await user.click(editor.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(data.items[1]).toMatchObject({ list_id: 2, name: 'Coffee', associations: [{ place_id: 5 }] }));
    expect(await screen.findByRole('button', { name: 'Edit Coffee × 1' })).toBeVisible();
  });
  it.each([false, true])('creating the first list continues directly to a new linked item (mobile=%s)', async mobile => {
    const user = userEvent.setup();
    data.lists = [];
    data.items = [];
    render(<ShoppingPlaceSection tripId={tripId} placeId={5} mobile={mobile} />);
    await user.click(await screen.findByRole('button', { name: 'Add shopping' }));
    const list = within(await screen.findByRole('dialog', { name: 'New list' }));
    await user.type(list.getByRole('textbox', { name: 'List name' }), 'Food');
    await user.click(list.getByRole('button', { name: 'Save' }));
    const editor = within(await screen.findByRole('dialog', { name: 'Add item' }));
    expect(editor.getByRole('button', { name: 'Remove link Market' })).toBeVisible();
    await user.type(editor.getByRole('textbox', { name: 'Item name' }), 'Coffee');
    await user.click(editor.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(data.items[0]).toMatchObject({ list_id: 2, name: 'Coffee', associations: [{ place_id: 5 }] }));
  });
  it.each([false, true])('unlinking from a place keeps the item and its other places, photos and expense (mobile=%s)', async mobile => {
    const user = userEvent.setup();
    data.items[0].associations = [{ place_id: 5 }, { place_id: 6 }];
    data.items[0].budget_item_id = 42;
    data.items[0].photos = [{ id: 'bf904c5d-370a-44b7-8944-fba734e5fcc2', mime: 'image/png' }];
    render(<ShoppingPlaceSection tripId={tripId} placeId={5} mobile={mobile} hideWhenEmpty />);
    await screen.findByRole('button', { name: 'Edit Tea × 2' });
    expect(screen.getByText('Souvenirs · Supermarket')).toBeVisible();
    expect(screen.getByText(/24.70/)).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Remove link Tea' }));
    await waitFor(() => expect(data.items[0]).toMatchObject({
      associations: [{ place_id: 6 }], budget_item_id: 42, expected_price: 12.35, quantity: 2,
      photos: [{ id: 'bf904c5d-370a-44b7-8944-fba734e5fcc2', mime: 'image/png' }],
    }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Edit Tea × 2' })).not.toBeInTheDocument());
  });
});
