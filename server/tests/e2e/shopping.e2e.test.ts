import { db } from '../../src/db/database';
import { ShoppingModule } from '../../src/nest/shopping/shopping.module';
import { ShoppingMcp } from '../../src/nest/shopping/shopping.mcp';
import { ShoppingService } from '../../src/nest/shopping/shopping.service';
import { TrekExceptionFilter } from '../../src/nest/common/trek-exception.filter';
import { ZodValidationPipe } from '../../src/nest/common/zod-validation.pipe';
import { AddonsService } from '../../src/nest/addons/addons.service';
import { PermissionsService } from '../../src/nest/permissions/permissions.service';
import { StorageService } from '../../src/nest/storage/storage.service';
import { StorageNotFoundError } from '../../src/nest/storage/storage.types';
import { TestUnitOfWorkModule } from '../helpers/test-uow';
import { createTestOrm, createTestMikroOrmModule, type TestOrm } from '../helpers/test-orm';
import { makeUser } from '../helpers/factories/users';
import { makeTrip } from '../helpers/factories/trips';
import { insertRow, deleteRows } from '../helpers/factories/rows';
import { Days } from '../../src/db/entities/Days.entity';
import { Places } from '../../src/db/entities/Places.entity';
import { DayAssignments } from '../../src/db/entities/DayAssignments.entity';
import { Trips } from '../../src/db/entities/Trips.entity';
import { sessionCookie } from './harness';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { beforeAll, beforeEach, afterAll, describe, expect, it, vi } from 'vitest';
import { combineToolGates, createTestRegistry, type McpContext, type McpTextResult } from '../../src/nest-mcp';
import { Client } from '@modelcontextprotocol/sdk/client/index';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp';
import { trekMcpAccessPolicy, trekMcpErrorMapper, trekMcpInputMapper, trekMcpUndeclaredAccess,
  trekMcpValidateAccess, trekDemoToolGate } from '../../src/mcp/nest-mcp-policy';
import { trekTripAddonToolGate } from '../../src/nest/addons/trip-addon-tool-gate';
import { TripAccessService } from '../../src/nest/trip-membership/trip-access.service';
import { restTripWriter } from '../../src/nest/common/trip-writer';
import { RealtimeService } from '../../src/nest/realtime/realtime.service';
import { BudgetService } from '../../src/nest/budget/budget.service';
import { ShoppingLists } from '../../src/db/entities/ShoppingLists.entity';
import { MikroORM, RequestContext } from '@mikro-orm/core';
import { shoppingItemWriteSchema, shoppingListWriteSchema, shoppingExpenseWriteSchema } from '@trek/shared';
import { TripMembers } from '../../src/db/entities/TripMembers.entity';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

vi.mock('../../src/db/database', async () => {
  const { createSnapshotTestDb, buildDbMock } = await import('../helpers/db-mock');
  return buildDbMock(createSnapshotTestDb());
});

describe('Native shopping: migrated SQL, real HTTP authentication and shared MCP service', () => {
  let orm: TestOrm;
  let app: Awaited<ReturnType<typeof build>>;
  let tripId: number;
  let strangerTrip: number;
  const files = new Map<string, Buffer>();
  const store = {
    put: vi.fn(async (_category: string, key: string, stream: AsyncIterable<Buffer>) => {
      const chunks: Buffer[] = []; for await (const chunk of stream) chunks.push(chunk);
      files.set(key, Buffer.concat(chunks));
    }),
    delete: vi.fn(async (_category: string, key: string) => { files.delete(key); }),
    sendToResponse: vi.fn(async (_category: string, key: string, response: { end: (data: Buffer | undefined) => void }) => response.end(files.get(key))),
  };
  async function build() {
    const module = await Test.createTestingModule({
      imports: [await TestUnitOfWorkModule.forRoot(db), await createTestMikroOrmModule(db), ShoppingModule],
    }).overrideProvider(StorageService).useValue(store).compile();
    const nest = module.createNestApplication();
    nest.use(cookieParser());
    nest.useGlobalFilters(new TrekExceptionFilter());
    nest.useGlobalPipes(new ZodValidationPipe());
    await nest.init();
    return nest;
  }
  const api = () => `/api/trips/${tripId}/shopping`;
  const call = (method: 'get' | 'post' | 'put' | 'delete', path: string, user = 1) =>
    request(app.getHttpServer())[method](path).set('Cookie', sessionCookie(user));
  async function list() {
    const res = await call('post', `${api()}/lists`).send({ name: 'Souvenirs' });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return res.body.list;
  }
  async function item(listId: number, extra: Record<string, unknown> = {}) {
    const res = await call('post', `${api()}/lists/${listId}/items`).send({ name: 'Tea', expected_price: 12.35, quantity: 2, buyer_ids: [1], ...extra });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return res.body.item;
  }
  async function withMcp<T>(ctx: Partial<McpContext>, fn: (client: Client) => Promise<T>, demo = false) {
    return RequestContext.create(app.get(MikroORM).em, async () => {
      const registry = createTestRegistry([app.get(ShoppingMcp)], {
        accessPolicy: trekMcpAccessPolicy, undeclaredAccess: trekMcpUndeclaredAccess,
        validateAccess: trekMcpValidateAccess, errorMapper: trekMcpErrorMapper, inputMapper: trekMcpInputMapper,
        toolGate: combineToolGates(trekDemoToolGate(async () => demo),
          trekTripAddonToolGate(app.get(AddonsService), app.get(TripAccessService))),
      });
      const server = new McpServer({ name: 'shopping-sdk-test', version: '1.0.0' }, { capabilities: { tools: {} } });
      const client = new Client({ name: 'shopping-qa', version: '1.0.0' });
      try {
        await registry.attach(server, { userId: 1, scopes: null, isStaticToken: false, tripId, ...ctx });
        const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
        await server.connect(serverTransport);
        await client.connect(clientTransport);
        return await fn(client);
      } finally {
        await client.close();
        await server.close();
      }
    });
  }
  async function tool(client: Client, name: string, args: Record<string, unknown> = {}) {
    return await client.callTool({ name, arguments: { tripId, ...args } }) as McpTextResult;
  }
  function value(result: McpTextResult) {
    expect(result.isError, JSON.stringify(result)).not.toBe(true);
    return JSON.parse(result.content[0].text);
  }
  beforeAll(async () => {
    orm = await createTestOrm(db);
    await makeUser(orm, { id: 1, email: 'shop@example.test' });
    await makeUser(orm, { id: 2, email: 'other@example.test' });
    await makeUser(orm, { id: 3, email: 'guest@example.test', username: 'Freya', is_guest: 1 });
    app = await build();
    vi.spyOn(app.get(AddonsService), 'isEnabledForTrip').mockResolvedValue(true);
    vi.spyOn(app.get(PermissionsService), 'checkPermission').mockResolvedValue(true);
  });
  beforeEach(async () => {
    await deleteRows(orm, Trips);
    files.clear();
    tripId = (await makeTrip(orm, 1, { title: 'Shopping trip', currency: 'SGD' })).id;
    strangerTrip = (await makeTrip(orm, 2, { title: 'Other trip' })).id;
    vi.mocked(app.get(PermissionsService).checkPermission).mockResolvedValue(true);
    vi.mocked(app.get(AddonsService).isEnabledForTrip).mockResolvedValue(true);
  });
  afterAll(async () => { await app?.close(); await orm?.close(); });

  it.each([
    { quantity: 0 }, { quantity: -1 }, { quantity: 1.5 }, { quantity: 10000 }, { quantity: '2' },
    { name: '' }, { name: '   ' }, { name: 'x'.repeat(201) }, { description: 'x'.repeat(2001) },
    { expected_price: -1 }, { expected_price: 100000000.01 }, { category: 'invalid' },
    { list_id: 999 }, { photos: [] }, { unexpected: true },
  ])('IT03/IT06 rejects invalid writes without altering any field: %j', async patch => {
    const l = await list(); const tea = await item(l.id);
    await call('put', `${api()}/items/${tea.id}`).send({ purchased: true, ...patch }).expect(400);
    expect((await call('get', api())).body.items).toEqual([tea]);
  });
  it.each([
    ['SGD', 0.01], ['SGD', 0.1], ['SGD', 100000000], ['JPY', 123], ['KWD', 1.234],
    ['SGD', 0], ['SGD', null],
  ])('IT04/IT05/PC06 persists exact %s unit price %s at quantity boundary', async (currency, expected_price) => {
    await orm.em.nativeUpdate(Trips, { id: tripId }, { currency });
    const res = await call('post', `${api()}/lists`).send({ name: '  合法清单 🛍️  ' }).expect(201);
    expect(res.body.list.name).toBe('合法清单 🛍️');
    expect(res.body.list.currency).toBe(currency);
    const tea = await item(res.body.list.id, { name: '茶'.repeat(200), description: '记'.repeat(2000), quantity: 9999, expected_price });
    expect((await call('get', api())).body.items).toEqual([tea]);
    expect(tea.expected_price).toBe(expected_price);
  });
  it('CL03/CL04/CL05/CL06 changes only list metadata and forbids per-list currency settings', async () => {
    const l = await list(); const tea = await item(l.id);
    for (const patch of [{ name: '' }, { name: ' ' }, { name: 'x'.repeat(201) }, { name: 'ok', description: 'x'.repeat(2001) }]) {
      await call('put', `${api()}/lists/${l.id}`).send(patch).expect(400);
    }
    await call('put', `${api()}/lists/${l.id}`).send({ name: '改'.repeat(200), description: '记'.repeat(2000) }).expect(200);
    expect((await call('get', api())).body.items).toEqual([tea]);
    await call('put', `${api()}/lists/${l.id}`).send({ name: 'JPY', currency: 'JPY' }).expect(400);
    await call('post', `${api()}/lists`).send({ name: 'JPY', currency: 'JPY' }).expect(400);
    expect((await call('get', api())).body.items).toEqual([tea]);
  });
  it('all lists follow trip currency changes while price scales and other item fields stay consistent', async () => {
    const first = await list(); const second = await list();
    const tea = await item(first.id, { purchased: true });
    const blank = await item(second.id, { expected_price: null });
    await orm.em.nativeUpdate(Trips, { id: tripId }, { currency: 'KWD' });
    let state = (await call('get', api()).expect(200)).body;
    expect(state.lists.map((list: { currency: string }) => list.currency)).toEqual(['KWD', 'KWD']);
    expect(state.items).toEqual([tea, blank]);
    await call('put', `${api()}/items/${tea.id}`).send({ expected_price: 1.234 }).expect(200);
    await orm.em.nativeUpdate(Trips, { id: tripId }, { currency: 'JPY' });
    state = (await call('get', api()).expect(200)).body;
    expect(state.lists.every((list: { currency: string }) => list.currency === 'JPY')).toBe(true);
    expect(state.items).toEqual([{ ...tea, expected_price: 1 }, blank]);
    expect((await call('get', api()).expect(200)).body).toEqual(state);
    await call('put', `${api()}/items/${tea.id}`).send({ expected_price: 1.5 }).expect(400);
    await call('put', `${api()}/items/${tea.id}`).send({ expected_price: 2 }).expect(200);
  });
  it('MCP and REST write contracts exclude currency, and MCP creation inherits the trip currency', async () => {
    expect(shoppingListWriteSchema.safeParse({ name: 'List', currency: 'USD' }).success).toBe(false);
    expect(shoppingExpenseWriteSchema.safeParse({ name: 'Receipt', total_price: 1, currency: 'USD' }).success).toBe(false);
    await orm.em.nativeUpdate(Trips, { id: tripId }, { currency: 'JPY' });
    await RequestContext.create(app.get(MikroORM).em, () => app.get(ShoppingMcp).createList({
      tripId, name: 'MCP list', description: '',
    }, { userId: 1 } as McpContext));
    expect((await call('get', api()).expect(200)).body.lists).toEqual([
      expect.objectContaining({ name: 'MCP list', currency: 'JPY' }),
    ]);
  });
  it('single-item expense creation uses the current trip currency without a request currency', async () => {
    const l = await list(); const tea = await item(l.id, { purchased: true });
    await orm.em.nativeUpdate(Trips, { id: tripId }, { currency: 'JPY' });
    const body = { name: 'Receipt', total_price: 25 };
    await call('post', `${api()}/items/${tea.id}/expense`).send({ ...body, currency: 'USD' }).expect(400);
    const response = await call('post', `${api()}/items/${tea.id}/expense`).send(body).expect(201);
    const expense = (await call('get', `/api/trips/${tripId}/budget`).expect(200)).body.items[0];
    expect(expense).toMatchObject({ id: response.body.budget_item_id, currency: 'JPY', total_price: 25 });
    expect((await call('get', api()).expect(200)).body.items[0]).toMatchObject({ ...tea, expected_price: 12, budget_item_id: expense.id });
  });
  it('UX02 denies every write while retaining read access', async () => {
    const l = await list(); const tea = await item(l.id);
    vi.mocked(app.get(PermissionsService).checkPermission).mockResolvedValue(false);
    const writes = [
      call('post', `${api()}/lists`).send({ name: 'No' }),
      call('put', `${api()}/lists/${l.id}`).send({ name: 'No' }),
      call('delete', `${api()}/lists/${l.id}`),
      call('post', `${api()}/lists/${l.id}/items`).send({ name: 'No', buyer_ids: [1] }),
      call('put', `${api()}/items/${tea.id}`).send({ purchased: true }),
      call('delete', `${api()}/items/${tea.id}`),
      call('post', `${api()}/items/${tea.id}/photos`).attach('file', Buffer.from('no'), 'no.png'),
      call('delete', `${api()}/items/${tea.id}/photos/unknown`),
      call('post', `${api()}/items/${tea.id}/reopen`).send({ delete_expense: false }),
      call('post', `${api()}/items/${tea.id}/expense`).send({ name: 'No', total_price: 1 }),
    ];
    for (const response of await Promise.all(writes)) expect(response.status).toBe(403);
    expect((await call('get', api()).expect(200)).body.items).toEqual([tea]);
  });
  it('UX01 denies anonymous access across all read and write entry points', async () => {
    const routes: ['get' | 'post' | 'put' | 'delete', string][] = [
      ['get', ''], ['post', '/lists'], ['put', '/lists/1'], ['delete', '/lists/1'],
      ['post', '/lists/1/items'], ['put', '/items/1'], ['delete', '/items/1'],
      ['post', '/items/1/photos'], ['get', '/items/1/photos/photo'], ['delete', '/items/1/photos/photo'],
      ['post', '/items/1/reopen'], ['post', '/items/1/expense'], ['put', '/items/1/expense'],
    ];
    for (const [method, suffix] of routes) await request(app.getHttpServer())[method](`${api()}${suffix}`).expect(401);
  });
  it.each(['0', '-1', 'abc', '1.5', '999999'])('UX03 scopes invalid item and list paths %s', async id => {
    await call('put', `${api()}/items/${id}`).send({ purchased: true }).expect(404);
    await call('delete', `${api()}/lists/${id}`).expect(404);
  });
  it('UX05 preserves both independent concurrent patches', async () => {
    const l = await list(); const tea = await item(l.id);
    const responses = await Promise.all([
      call('put', `${api()}/items/${tea.id}`).send({ name: '新名称' }),
      call('put', `${api()}/items/${tea.id}`).send({ purchased: true }),
    ]);
    expect(responses.map(r => r.status)).toEqual([200, 200]);
    expect((await call('get', api())).body.items[0]).toEqual({ ...tea, name: '新名称', purchased: true });
  });
  it('PH02/PH03 refuses absent, fake and oversized images and cleans the eleventh upload', async () => {
    const l = await list(); const tea = await item(l.id);
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aWQAAAABJRU5ErkJggg==', 'base64');
    await call('post', `${api()}/items/${tea.id}/photos`).expect(400);
    await call('post', `${api()}/items/${tea.id}/photos`).attach('file', Buffer.from('<svg/>'), 'fake.png').expect(400);
    await call('post', `${api()}/items/${tea.id}/photos`).attach('file', Buffer.alloc(10 * 1024 * 1024 + 1), 'large.png').expect(413);
    for (let i = 0; i < 10; i++) await call('post', `${api()}/items/${tea.id}/photos`).attach('file', png, 'tea.png').expect(201);
    expect(files.size).toBe(10);
    const before = (await call('get', api())).body;
    await call('post', `${api()}/items/${tea.id}/photos`).attach('file', png, 'tea.png').expect(400);
    expect(files.size).toBe(10);
    expect((await call('get', api())).body).toEqual(before);
  });
  it('missing photo bytes return 404 and the reference can still be removed without changing the item', async () => {
    const l = await list();
    const tea = await item(l.id);
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aWQAAAABJRU5ErkJggg==', 'base64');
    const uploaded = (await call('post', `${api()}/items/${tea.id}/photos`).attach('file', png, 'tea.png').expect(201)).body.item;
    const photo = uploaded.photos[0];
    files.delete(`shopping-${photo.id}`);
    store.sendToResponse.mockRejectedValueOnce(new StorageNotFoundError(`shopping-${photo.id}`));
    await call('get', `${api()}/items/${tea.id}/photos/${photo.id}`).expect(404, { error: 'Shopping photo file not found' });
    const removed = (await call('delete', `${api()}/items/${tea.id}/photos/${photo.id}`).expect(200)).body.item;
    expect(removed).toEqual(tea);
    expect((await call('get', api()).expect(200)).body.items[0]).toEqual(tea);
  });
  it('PH04 prevents photo records after storage failure and removes bytes after database failure', async () => {
    const l = await list(); const tea = await item(l.id);
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aWQAAAABJRU5ErkJggg==', 'base64');
    store.put.mockRejectedValueOnce(new Error('Storage unavailable'));
    await call('post', `${api()}/items/${tea.id}/photos`).attach('file', png, 'tea.png').expect(500);
    expect(files.size).toBe(0);
    const service = app.get(ShoppingService);
    const repo = (service as unknown as { repo: ReturnType<typeof orm.repo<ShoppingLists>> }).repo;
    const write = vi.spyOn(repo, 'updateItem').mockRejectedValueOnce(new Error('SQL unavailable'));
    try {
      await call('post', `${api()}/items/${tea.id}/photos`).attach('file', png, 'tea.png').expect(500);
      expect(files.size).toBe(0);
      expect((await call('get', api())).body.items).toEqual([tea]);
    } finally { write.mockRestore(); }
    await call('post', `${api()}/items/${tea.id}/photos`).attach('file', png, 'tea.png').expect(201);
    expect(files.size).toBe(1);
  });
  it('CL07/IT07/PH05 isolates item and list deletion from other items, photos and lists', async () => {
    const a = await list(); const b = await list(); const first = await item(a.id); const other = await item(b.id);
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aWQAAAABJRU5ErkJggg==', 'base64');
    const firstPhoto = (await call('post', `${api()}/items/${first.id}/photos`).attach('file', png, 'one.png')).body.item.photos[0];
    const otherPhoto = (await call('post', `${api()}/items/${other.id}/photos`).attach('file', png, 'two.png')).body.item.photos[0];
    await call('put', `${api()}/items/${first.id}`).send({ purchased: true }).expect(200);
    const expense = (await call('post', `${api()}/items/${first.id}/expense`).send({
      name: 'Keep this expense', total_price: 24.7,
    }).expect(201)).body.budget_item_id;
    await call('delete', `${api()}/items/${other.id}/photos/${otherPhoto.id}`, 2).expect(404);
    await call('delete', `${api()}/items/${first.id}`).expect(200);
    expect((await call('get', `/api/trips/${tripId}/budget`).expect(200)).body.items).toEqual([
      expect.objectContaining({ id: expense, name: 'Keep this expense' }),
    ]);
    expect(files.has(`shopping-${firstPhoto.id}`)).toBe(false);
    expect(files.get(`shopping-${otherPhoto.id}`)).toEqual(png);
    await call('get', `${api()}/items/${first.id}/photos/${firstPhoto.id}`).expect(404);
    await call('delete', `${api()}/lists/${a.id}`).expect(200);
    expect((await call('get', api())).body).toMatchObject({ lists: [b], items: [{ ...other, photos: [otherPhoto] }] });
    await call('delete', `${api()}/items/${other.id}/photos/${otherPhoto.id}`).expect(200);
    expect(files.size).toBe(0);
    expect((await call('get', api())).body.items[0]).toEqual(other);
  });
  it('handles disabled budget and independent expense removal', async () => {
    const l = await list(); const tea = await item(l.id);
    const data = { name: 'Receipt', total_price: 24.7, member_ids: [1], payers: [{ user_id: 1, amount: 24.7 }] };
    await call('put', `${api()}/items/${tea.id}`).send({ purchased: true }).expect(200);
    vi.mocked(app.get(AddonsService).isEnabledForTrip).mockImplementation(async (_trip, addon) => addon !== 'budget');
    await call('post', `${api()}/items/${tea.id}/expense`).send(data).expect(400);
    await call('put', `${api()}/items/${tea.id}`).send({ description: 'Budget disabled, shopping works' }).expect(200);
    vi.mocked(app.get(AddonsService).isEnabledForTrip).mockResolvedValue(true);
    const expense = (await call('post', `${api()}/items/${tea.id}/expense`).send(data).expect(201)).body.budget_item_id;
    await call('post', `${api()}/items/${tea.id}/reopen`).send({ delete_expense: true }).expect(201);
    expect((await call('get', api())).body.items[0]).toMatchObject({ purchased: false, budget_item_id: null, buyer_ids: [1] });
    expect((await call('get', `/api/trips/${tripId}/budget`).expect(200)).body.items.some((row: { id: number }) => row.id === expense)).toBe(false);
  });
  it('concurrent single-item creates produce only one linked expense', async () => {
    const l = await list(); const tea = await item(l.id, { purchased: true });
    const data = { name: 'Receipt', total_price: 24.7 };
    const results = await Promise.all([call('post', `${api()}/items/${tea.id}/expense`).send(data), call('post', `${api()}/items/${tea.id}/expense`).send(data)]);
    expect(results.map(r => r.status).sort()).toEqual([201, 400]);
    expect((await call('get', `/api/trips/${tripId}/budget`).expect(200)).body.items).toHaveLength(1);
  });
  it('single purchase creates a native expense with split fields and keeps other shopping items independent', async () => {
    const l = await list();
    const tea = await item(l.id, { purchased: true, quantity: 3, expected_price: 7 });
    const coffee = await item(l.id, { purchased: true, name: 'Coffee' });
    const data = { name: 'Tea receipt', category: 'groceries', total_price: 21,
      payers: [{ user_id: 1, amount: 21 }], members: [{ user_id: 1, amount: 21 }], member_ids: [1],
      expense_date: '2026-12-21', note: 'Shared purchase', ticket_json: null };
    const response = await call('post', `${api()}/items/${tea.id}/expense`).send(data).expect(201);
    const expense = (await call('get', `/api/trips/${tripId}/budget`).expect(200)).body.items[0];
    expect(expense).toMatchObject({ id: response.body.budget_item_id, name: 'Tea receipt', category: 'groceries', currency: 'SGD',
      total_price: 21, expense_date: '2026-12-21', note: 'Shared purchase', place_id: null, reservation_id: null,
      members: [expect.objectContaining({ user_id: 1, amount: 21 })], payers: [expect.objectContaining({ user_id: 1, amount: 21 })] });
    const state = (await call('get', api()).expect(200)).body;
    expect(state.items.find((i: { id: number }) => i.id === tea.id)).toMatchObject({ ...tea, budget_item_id: expense.id });
    expect(state.items.find((i: { id: number }) => i.id === coffee.id)).toEqual(coffee);
    await call('post', `${api()}/items/${tea.id}/expense`).send(data).expect(400);
    expect((await call('get', `/api/trips/${tripId}/budget`).expect(200)).body.items).toHaveLength(1);
  });
  it('single-item expense creation saves a planned expense without purchasing and rejects duplicate creates', async () => {
    const l = await list(); const tea = await item(l.id);
    const body = { name: 'Tea planned cost', category: 'groceries', total_price: 24.7 };
    const response = await call('post', `${api()}/items/${tea.id}/expense`).send(body).expect(201);
    expect((await call('get', api())).body.items).toEqual([{ ...tea, budget_item_id: response.body.budget_item_id }]);
    const expenses = (await call('get', `/api/trips/${tripId}/budget`)).body.items;
    expect(expenses).toHaveLength(1);
    expect(expenses[0]).toMatchObject({ name: body.name, category: 'groceries', total_price: 24.7, currency: 'SGD', place_id: null, reservation_id: null });
    await call('post', `${api()}/items/${tea.id}/expense`).send(body).expect(400);
    await call('post', `${api()}/items/${tea.id}/expense`).send({ ...body, item_ids: [tea.id] }).expect(400);
  });
  it('linking and unlinking keep the expense and every shopping field; a second item cannot take the expense', async () => {
    const l = await list(); const tea = await item(l.id); const coffee = await item(l.id, { name: 'Coffee' });
    const expenseId = (await call('post', `${api()}/items/${tea.id}/expense`).send({ name: 'Receipt', total_price: 24.7 }).expect(201)).body.budget_item_id;
    await call('put', `${api()}/items/${coffee.id}/expense`).send({ budget_item_id: expenseId }).expect(400);
    const unlinked = await call('put', `${api()}/items/${tea.id}/expense`).send({ budget_item_id: null }).expect(200);
    expect(unlinked.body.item).toEqual(tea);
    expect((await call('get', `/api/trips/${tripId}/budget`)).body.items).toHaveLength(1);
    const linked = await call('put', `${api()}/items/${coffee.id}/expense`).send({ budget_item_id: expenseId }).expect(200);
    expect(linked.body.item).toEqual({ ...coffee, budget_item_id: expenseId });
    await call('put', `${api()}/items/${coffee.id}/expense`).send({ budget_item_id: expenseId }).expect(200);
    await call('delete', `/api/trips/${tripId}/budget/${expenseId}`).expect(200);
    expect((await call('get', api())).body.items).toEqual([tea, coffee]);
  });
  it('cannot replace a current expense or link an expense belonging to an activity or another trip', async () => {
    const l = await list(); const tea = await item(l.id); const coffee = await item(l.id);
    const first = (await call('post', `${api()}/items/${tea.id}/expense`).send({ name: 'First', total_price: 1 })).body.budget_item_id;
    const second = (await call('post', `${api()}/items/${coffee.id}/expense`).send({ name: 'Second', total_price: 2 })).body.budget_item_id;
    await call('put', `${api()}/items/${coffee.id}/expense`).send({ budget_item_id: null }).expect(200);
    await call('put', `${api()}/items/${tea.id}/expense`).send({ budget_item_id: second }).expect(400);
    const place = await insertRow(orm, Places, { trip: tripId, name: 'Market' });
    await call('put', `/api/trips/${tripId}/budget/${second}`).send({ place_id: place }).expect(200);
    await call('put', `${api()}/items/${coffee.id}/expense`).send({ budget_item_id: second }).expect(400);
    const foreign = (await call('post', `/api/trips/${strangerTrip}/budget`, 2).send({ name: 'Foreign', category: 'shopping', total_price: 3 }).expect(201)).body.item.id;
    await call('put', `${api()}/items/${coffee.id}/expense`).send({ budget_item_id: foreign }).expect(404);
    expect((await call('get', api())).body.items).toEqual([{ ...tea, budget_item_id: first }, coffee]);
  });
  it.each(['packing_edit', 'budget_edit'])('single-item expense writes enforce %s permission', async action => {
    const l = await list(); const tea = await item(l.id);
    vi.mocked(app.get(PermissionsService).checkPermission).mockImplementation(async permission => permission !== action);
    await call('post', `${api()}/items/${tea.id}/expense`).send({ name: 'No', total_price: 1 }).expect(403);
    await call('put', `${api()}/items/${tea.id}/expense`).send({ budget_item_id: null }).expect(403);
    expect((await call('get', api())).body.items).toEqual([tea]);
  });
  it('single-item expense writes enforce the addon and reject unknown or malformed records', async () => {
    const l = await list(); const tea = await item(l.id);
    await call('post', `${api()}/items/999999/expense`).send({ name: 'No', total_price: 1 }).expect(404);
    await call('put', `${api()}/items/${tea.id}/expense`).send({ budget_item_id: 999999 }).expect(404);
    await call('put', `${api()}/items/${tea.id}/expense`).send({ budget_item_id: '1' }).expect(400);
    vi.mocked(app.get(AddonsService).isEnabledForTrip).mockImplementation(async (_trip, addon) => addon !== 'budget');
    await call('post', `${api()}/items/${tea.id}/expense`).send({ name: 'No', total_price: 1 }).expect(400);
    await call('put', `${api()}/items/${tea.id}/expense`).send({ budget_item_id: null }).expect(400);
    expect((await call('get', api())).body.items).toEqual([tea]);
  });
  it('CL08/IT08 reports capacity boundaries without losing existing records', async () => {
    const l = await list();
    for (let i = 1; i < 50; i++) await call('post', `${api()}/lists`).send({ name: `List ${i}` }).expect(201);
    await call('post', `${api()}/lists`).send({ name: 'List 51' }).expect(400);
    for (let i = 0; i < 300; i++) await call('post', `${api()}/lists/${l.id}/items`).send({ name: `Item ${i}`, buyer_ids: [1] }).expect(201);
    await call('post', `${api()}/lists/${l.id}/items`).send({ name: 'Item 301', buyer_ids: [1] }).expect(400);
    const state = (await call('get', api())).body;
    expect(state.lists).toHaveLength(50); expect(state.items).toHaveLength(300);
  }, 60000);
  it.each([
    ['JPEG', 'small-image.jpg', join(__dirname, '../fixtures/small-image.jpg'), 'image/jpeg'],
    ['WebP', 'real.webp', join(__dirname, '../../../docs/screenshots/showcase-mobile.webp'), 'image/webp'],
  ])('PH01 preserves genuine %s original bytes and declared MIME', async (_kind, filename, path, mime) => {
    const l = await list(); const tea = await item(l.id);
    const original = readFileSync(path);
    const photo = (await call('post', `${api()}/items/${tea.id}/photos`).attach('file', original, filename).expect(201)).body.item.photos[0];
    expect(photo.mime).toBe(mime);
    expect(files.get(`shopping-${photo.id}`)).toEqual(original);
  });
  it('UX03/BY01 rejects foreign items and MCP writes when editing is forbidden', async () => {
    const other = (await call('post', `/api/trips/${strangerTrip}/shopping/lists`, 2).send({ name: 'Private' }).expect(201)).body.list;
    const foreign = (await call('post', `/api/trips/${strangerTrip}/shopping/lists/${other.id}/items`, 2).send({ name: 'Private item', buyer_ids: [2] }).expect(201)).body.item;
    await call('put', `${api()}/items/${foreign.id}`).send({ purchased: true }).expect(404);
    await call('delete', `${api()}/items/${foreign.id}`).expect(404);
    await call('get', `${api()}/items/${foreign.id}/photos/no`).expect(404);
    const l = await list();
    vi.mocked(app.get(PermissionsService).checkPermission).mockResolvedValue(false);
    const result = await RequestContext.create(app.get(MikroORM).em, () => app.get(ShoppingMcp).createItem({
      tripId, listId: l.id, ...shoppingItemWriteSchema.parse({ name: 'Denied', buyer_ids: [1] }),
    }, { userId: 1 } as McpContext));
    expect(JSON.stringify(result)).not.toContain('"item":');
    expect((await call('get', api())).body.items).toEqual([]);
  });

  it('requires login, trip access, enabled Lists and write permission', async () => {
    expect((await request(app.getHttpServer()).get(api())).status).toBe(401);
    expect((await call('get', api(), 2)).status).toBe(404);
    vi.mocked(app.get(PermissionsService).checkPermission).mockResolvedValue(false);
    expect((await call('post', `${api()}/lists`).send({ name: 'No' })).status).toBe(403);
    vi.mocked(app.get(AddonsService).isEnabledForTrip).mockResolvedValue(false);
    expect((await call('get', api())).status).toBe(404);
  });
  it('creates multiple lists, exact unit prices and preserves omitted fields', async () => {
    const a = await list(); const b = await list();
    const tea = await item(a.id, { category: 'supermarket' });
    await call('put', `${api()}/items/${tea.id}`).send({ purchased: true }).expect(200);
    const state = (await call('get', api()).expect(200)).body;
    expect(state.lists.map((l: { id: number }) => l.id)).toEqual([a.id, b.id]);
    expect(state.items[0]).toMatchObject({ quantity: 2, expected_price: 12.35, purchased: true, category: 'supermarket', buyer_ids: [1] });
    expect((await call('post', `${api()}/lists/${a.id}/items`).send({ name: 'Bad', expected_price: 0.001, buyer_ids: [1] })).status).toBe(400);
    expect((await call('put', `${api()}/lists/${a.id}`).send({ name: 'Changed', currency: 'JPY' })).status).toBe(400);
  });
  it('confirms purchase price and status atomically, preserving buyers and links on rejection and success', async () => {
    await insertRow(orm, TripMembers, { trip: tripId, user: 3 });
    const place = await insertRow(orm, Places, { trip: tripId, name: 'Market' });
    const l = await list();
    const tea = await item(l.id, { buyer_ids: [1, 3], description: 'Keep notes', associations: [{ place_id: place }] });
    await call('put', `${api()}/items/${tea.id}`).send({ purchased: true, expected_price: 0.001, quantity: 4, buyer_ids: [3] }).expect(400);
    expect((await call('get', api())).body.items[0]).toEqual(tea);
    for (const patch of [{ buyer_ids: [] }, { buyer_ids: [2] }, { quantity: 0 }]) {
      await call('put', `${api()}/items/${tea.id}`).send({ purchased: true, expected_price: 13.5, quantity: 4, buyer_ids: [3], ...patch }).expect(400);
      expect((await call('get', api())).body.items[0]).toEqual(tea);
    }
    await call('put', `${api()}/items/${tea.id}`).send({ purchased: true, expected_price: 13.5, quantity: 4, buyer_ids: [3] }).expect(200);
    expect((await call('get', api())).body.items[0]).toEqual({ ...tea, purchased: true, expected_price: 13.5, quantity: 4, buyer_ids: [3] });
    await call('put', `${api()}/items/${tea.id}`).send({ purchased: false }).expect(200);
    expect((await call('get', api())).body.items[0]).toEqual({ ...tea, expected_price: 13.5, quantity: 4, buyer_ids: [3] });
  });
  it('rolls back every purchase field when the item write fails after updating SQL', async () => {
    await insertRow(orm, TripMembers, { trip: tripId, user: 3 });
    const l = await list(); const tea = await item(l.id);
    const service = app.get(ShoppingService);
    const shoppingRepo = orm.repo(ShoppingLists);
    const serviceRepo = (service as unknown as { repo: typeof shoppingRepo }).repo;
    const original = serviceRepo.updateItem.bind(serviceRepo);
    const write = vi.spyOn(serviceRepo, 'updateItem').mockImplementationOnce(async (...args) => {
      await original(...args);
      throw new Error('Purchase interrupted');
    });
    try {
      await RequestContext.create(app.get(MikroORM).em, async () => {
        await expect(service.patchItem(tripId, tea.id, {
          buyer_ids: [3], quantity: 4, expected_price: 15, purchased: true,
        })).rejects.toThrow('Purchase interrupted');
      });
      expect((await call('get', api())).body.items[0]).toEqual(tea);
    } finally { write.mockRestore(); }
  });
  it('supports multiple buyers including guests, deduplicates and preserves buyers on place/status updates', async () => {
    await insertRow(orm, TripMembers, { trip: tripId, user: 3 });
    const l = await list();
    const tea = await item(l.id, { buyer_ids: [1, 3, 1] });
    expect(tea.buyer_ids).toEqual([1, 3]);
    const place = await insertRow(orm, Places, { trip: tripId, name: 'Market' });
    await call('put', `${api()}/items/${tea.id}`).send({ associations: [{ place_id: place }] }).expect(200);
    await call('put', `${api()}/items/${tea.id}`).send({ purchased: true }).expect(200);
    const state = (await call('get', api()).expect(200)).body;
    expect(state.items[0]).toMatchObject({ buyer_ids: [1, 3], purchased: true, associations: [{ place_id: place }] });
    expect(state.buyers).toEqual([
      expect.objectContaining({ id: 1, current: true, is_guest: false }),
      { id: 3, name: 'Freya', current: true, is_guest: true },
    ]);
    expect(JSON.stringify(state.buyers)).not.toContain('password');
    expect(JSON.stringify(state.buyers)).not.toContain('email');
    await call('put', `${api()}/items/${tea.id}`).send({ buyer_ids: [3] }).expect(200);
    expect((await call('get', api())).body.items[0].buyer_ids).toEqual([3]);
  });
  it('rejects empty, nonexistent and other-trip buyers without changing the item', async () => {
    const l = await list(); const tea = await item(l.id);
    expect((await call('post', `${api()}/lists/${l.id}/items`).send({ name: 'Missing buyers' })).status).toBe(400);
    for (const buyer_ids of [[], [2], [99999], [0], ['1']]) {
      expect((await call('post', `${api()}/lists/${l.id}/items`).send({ name: 'Invalid', buyer_ids })).status).toBe(400);
      expect((await call('put', `${api()}/items/${tea.id}`).send({ buyer_ids })).status).toBe(400);
    }
    expect((await call('get', api())).body.items).toEqual([tea]);
  });
  it('preserves former buyers through unrelated edits, but cannot assign them to new items', async () => {
    await insertRow(orm, TripMembers, { trip: tripId, user: 3 });
    const l = await list(); const tea = await item(l.id, { buyer_ids: [1, 3] });
    await deleteRows(orm, TripMembers, { trip: tripId, user: 3 });
    await call('put', `${api()}/items/${tea.id}`).send({ purchased: true }).expect(200);
    const state = (await call('get', api())).body;
    expect(state.items[0].buyer_ids).toEqual([1, 3]);
    expect(state.buyers).toContainEqual({ id: 3, name: 'Freya', is_guest: true, current: false });
    expect((await call('post', `${api()}/lists/${l.id}/items`).send({ name: 'New', buyer_ids: [3] })).status).toBe(400);
    await call('put', `${api()}/items/${tea.id}`).send({ buyer_ids: [1] }).expect(200);
    expect((await call('get', api())).body.buyers.map((buyer: { id: number }) => buyer.id)).toEqual([1]);
  });
  it('MCP requires explicit buyers, accepts multiple buyers and preserves them on status-only writes', async () => {
    await insertRow(orm, TripMembers, { trip: tripId, user: 3 });
    const l = await list();
    const mcp = app.get(ShoppingMcp);
    await RequestContext.create(app.get(MikroORM).em, () => mcp.createItem({
      tripId, listId: l.id, ...shoppingItemWriteSchema.parse({ name: 'Single', buyer_ids: [1] }),
    }, { userId: 1 } as McpContext));
    await RequestContext.create(app.get(MikroORM).em, () => mcp.createItem({
      tripId, listId: l.id, ...shoppingItemWriteSchema.parse({ name: 'Shared', buyer_ids: [1, 3] }),
    }, { userId: 1 } as McpContext));
    const state = (await call('get', api())).body;
    expect(state.items[0].buyer_ids).toEqual([1]);
    expect(state.items[1].buyer_ids).toEqual([1, 3]);
    expect(shoppingItemWriteSchema.safeParse({ name: 'Missing' }).success).toBe(false);
    expect(shoppingItemWriteSchema.safeParse({ name: 'Empty', buyer_ids: [] }).success).toBe(false);
    await RequestContext.create(app.get(MikroORM).em, () => mcp.updateItem({
      tripId, itemId: state.items[1].id, purchased: true,
    }, { userId: 1 } as McpContext));
    expect((await call('get', api())).body.items[1]).toMatchObject({ purchased: true, buyer_ids: [1, 3] });
    const invalid = await RequestContext.create(app.get(MikroORM).em, () => mcp.createItem({
      tripId, listId: l.id, ...shoppingItemWriteSchema.parse({ name: 'Invalid', buyer_ids: [2] }),
    }, { userId: 1 } as McpContext));
    expect(invalid).toMatchObject({ isError: true, content: [{ type: 'text', text: 'Buyer does not belong to this trip' }] });
  });
  it('fresh SQL schema rejects missing and empty buyers', async () => {
    const l = await list(); const tea = await item(l.id);
    expect(() => db.prepare('INSERT INTO shopping_items (list_id, name) VALUES (?, ?)').run(l.id, 'Missing')).toThrow();
    for (const value of ['[]', '[ ]', '{}', 'null', 'invalid']) {
      expect(() => db.prepare('UPDATE shopping_items SET buyer_ids = ? WHERE id = ?').run(value, tea.id)).toThrow();
    }
    expect((await call('get', api())).body.items).toEqual([tea]);
  });
  it('does not read/update/delete another trip’s records', async () => {
    const other = await call('post', `/api/trips/${strangerTrip}/shopping/lists`, 2).send({ name: 'Private' });
    expect(other.status).toBe(201);
    expect((await call('post', `${api()}/lists/${other.body.list.id}/items`).send({ name: 'No', buyer_ids: [1] })).status).toBe(404);
    expect((await call('delete', `${api()}/lists/${other.body.list.id}`)).status).toBe(404);
  });
  it('multiple place links survive schedule changes and only lose deleted places', async () => {
    const d1 = await insertRow(orm, Days, { trip: tripId, day_number: 1 });
    const d2 = await insertRow(orm, Days, { trip: tripId, day_number: 2 });
    const p = await insertRow(orm, Places, { trip: tripId, name: 'Market' });
    const bakery = await insertRow(orm, Places, { trip: tripId, name: 'Bakery' });
    const visit = await insertRow(orm, DayAssignments, { day: d1, place: p, order_index: 0 });
    const l = await list();
    const tea = await item(l.id, { associations: [{ place_id: p }, { place_id: bakery }, { place_id: p }] });
    expect(tea.associations).toEqual([{ place_id: p }, { place_id: bakery }]);
    expect((await call('get', api())).body.targets).toEqual([
      { place_id: bakery, name: 'Bakery' }, { place_id: p, name: 'Market' },
    ]);
    await orm.em.nativeUpdate(DayAssignments, { id: visit }, { day: d2 });
    expect((await call('get', api())).body.items[0].associations).toEqual([{ place_id: p }, { place_id: bakery }]);
    await deleteRows(orm, DayAssignments, { id: visit });
    await deleteRows(orm, Days, { id: d2 });
    expect((await call('get', api())).body.items[0]).toMatchObject({ id: tea.id, associations: [{ place_id: p }, { place_id: bakery }] });
    await deleteRows(orm, Places, { id: p });
    expect((await call('get', api())).body.items[0]).toMatchObject({ id: tea.id, associations: [{ place_id: bakery }], quantity: 2, expected_price: 12.35 });
    const otherPlace = await insertRow(orm, Places, { trip: strangerTrip, name: 'Private' });
    expect((await call('put', `${api()}/items/${tea.id}`).send({ associations: [{ place_id: otherPlace }] })).status).toBe(400);
    expect((await call('put', `${api()}/items/${tea.id}`).send({ associations: [{ day_id: d1 }] })).status).toBe(400);
  });
  it('REST and MCP accept more than ten places and purchase updates retain every link', async () => {
    const associations = [];
    for (let i = 0; i < 25; i++) {
      associations.push({ place_id: await insertRow(orm, Places, { trip: tripId, name: `Place ${i + 1}` }) });
    }
    const l = await list();
    const tea = await item(l.id, { associations });
    expect(tea.associations).toEqual(associations);
    await call('put', `${api()}/items/${tea.id}`).send({ purchased: true }).expect(200);
    expect((await call('get', api()).expect(200)).body.items[0].associations).toEqual(associations);
    const mcp = app.get(ShoppingMcp);
    const result = await RequestContext.create(app.get(MikroORM).em, () => mcp.createItem({
      tripId, listId: l.id, ...shoppingItemWriteSchema.parse({ name: 'Coffee', associations, buyer_ids: [1] }),
    }, { userId: 1 } as McpContext));
    expect(JSON.stringify(result)).toContain('Coffee');
    expect((await call('get', api()).expect(200)).body.items[1].associations).toEqual(associations);
  });
  it('stores original photo bytes, scopes downloads and removes files on list delete', async () => {
    const l = await list(); const tea = await item(l.id);
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aWQAAAABJRU5ErkJggg==', 'base64');
    const photo = await call('post', `${api()}/items/${tea.id}/photos`).attach('file', png, 'tea.png');
    expect(photo.status, JSON.stringify(photo.body)).toBe(201);
    const id = photo.body.item.photos[0].id;
    expect(files.get(`shopping-${id}`)).toEqual(png);
    expect((await call('get', `${api()}/items/${tea.id}/photos/${id}`, 2)).status).toBe(404);
    expect((await call('post', `${api()}/items/${tea.id}/photos`).attach('file', Buffer.from('<svg/>'), 'fake.png')).status).toBe(400);
    await call('delete', `${api()}/lists/${l.id}`).expect(200);
    expect(files.size).toBe(0);
  });
  it('single-item creation enforces both permissions and reopening protects existing shared expenses', async () => {
    const l = await list();
    const a = await item(l.id, { purchased: true }); const b = await item(l.id, { purchased: true });
    const data = { name: 'Market receipt', total_price: 49.4, member_ids: [1], payers: [{ user_id: 1, amount: 49.4 }] };
    vi.mocked(app.get(PermissionsService).checkPermission).mockImplementation(async action => action !== 'budget_edit');
    expect((await call('post', `${api()}/items/${a.id}/expense`).send(data)).status).toBe(403);
    vi.mocked(app.get(PermissionsService).checkPermission).mockResolvedValue(true);
    const res = await call('post', `${api()}/items/${a.id}/expense`).send(data);
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const expense = (await call('get', `/api/trips/${tripId}/budget`).expect(200)).body.items[0];
    expect(expense).toMatchObject({ id: res.body.budget_item_id, total_price: 49.4,
      members: [expect.objectContaining({ user_id: 1 })], payers: [expect.objectContaining({ user_id: 1, amount: 49.4 })] });
    expect((await call('get', api())).body.items.every((row: { buyer_ids: number[] }) => JSON.stringify(row.buyer_ids) === '[1]')).toBe(true);
    expect((await call('post', `${api()}/items/${a.id}/expense`).send(data)).status).toBe(400);
    // Preserve protection for shared links already stored by older versions.
    const shoppingRepo = orm.repo(ShoppingLists);
    const serviceRepo = (app.get(ShoppingService) as unknown as { repo: typeof shoppingRepo }).repo;
    await RequestContext.create(app.get(MikroORM).em, () =>
      serviceRepo.updateItem(b.id, { budget_item_id: res.body.budget_item_id }));
    expect((await call('post', `${api()}/items/${a.id}/reopen`).send({ delete_expense: true })).status).toBe(400);
    await call('post', `${api()}/items/${a.id}/reopen`).send({ delete_expense: false }).expect(201);
    expect((await call('get', api())).body.items[0]).toMatchObject({ purchased: false, budget_item_id: res.body.budget_item_id });
    await call('delete', `/api/trips/${tripId}/budget/${res.body.budget_item_id}`).expect(200);
    expect((await call('get', api())).body.items.every((i: { budget_item_id: number | null }) => i.budget_item_id === null)).toBe(true);
  });
  it('rolls back expense insertion if shopping linkage fails', async () => {
    const l = await list(); const a = await item(l.id, { purchased: true });
    const repo = app.get<ShoppingService>(ShoppingService);
    // A real rollback after the budget insert, using production request context.
    const shoppingRepo = orm.repo(ShoppingLists);
    const serviceRepo = (repo as unknown as { repo: typeof shoppingRepo }).repo;
    const write = vi.spyOn(serviceRepo, 'updateItem').mockRejectedValueOnce(new Error('write interrupted'));
    const writer = restTripWriter(app.get(RealtimeService), tripId, { id: 1, role: 'user' }, undefined);
    await RequestContext.create(app.get(MikroORM).em, async () => {
      await expect(repo.createExpense(tripId, a.id, { name: 'Receipt', total_price: 24.7, member_ids: [], payers: [], expense_date: null }, writer)).rejects.toThrow('write interrupted');
      expect(await app.get(BudgetService).list(String(tripId))).toHaveLength(0);
    });
    write.mockRestore();
  });
  it('MCP uses the same lists and blocks a caller with no trip access', async () => {
    const l = await list(); await item(l.id);
    const mcp = app.get(ShoppingMcp);
    const good = await RequestContext.create(app.get(MikroORM).em, () => mcp.list({ tripId }, { userId: 1 } as McpContext));
    expect(good).toHaveProperty('content');
    expect(JSON.stringify(good)).toContain('Tea');
    const bad = await RequestContext.create(app.get(MikroORM).em, () => mcp.list({ tripId }, { userId: 2 } as McpContext));
    expect(JSON.stringify(bad)).not.toContain('Tea');
  });
  describe('MCP SDK tools/list and tools/call through production policies and migrated SQL', () => {
    it.each([
      [null, 10], [['packing:read'], 1], [['packing:write'], 8], [['budget:write'], 0],
      [['packing:write', 'budget:write'], 10], [[], 0],
    ] as [string[] | null, number][])('offers only allowed shopping tools for scopes %j', async (scopes, count) => {
      await withMcp({ scopes }, async client => {
        const { tools } = await client.listTools();
        expect(tools).toHaveLength(count);
        expect(tools.some(t => t.name === 'shopping_to_budget' || /clear.*shopping/.test(t.name))).toBe(false);
        if (count === 10) {
          expect(tools.find(t => t.name === 'create_shopping_expense')).toMatchObject({
            inputSchema: { required: expect.arrayContaining(['tripId', 'itemId', 'name', 'total_price']), additionalProperties: false },
            annotations: { readOnlyHint: false, idempotentHint: false },
          });
          expect(tools.find(t => t.name === 'reopen_shopping_item')?.annotations?.destructiveHint).toBe(true);
          for (const t of tools) expect(t.inputSchema.properties).not.toHaveProperty('currency');
        }
      });
    });
    it('runs list/item CRUD using SDK defaults and preserves omitted patch fields', async () => {
      await withMcp({}, async client => {
        const l = value(await tool(client, 'create_shopping_list', { name: 'SDK list' })).list;
        expect(l).toMatchObject({ currency: 'SGD', description: '' });
        value(await tool(client, 'update_shopping_list', { listId: l.id, name: 'Renamed' }));
        const tea = value(await tool(client, 'create_shopping_item', {
          listId: l.id, name: 'Tea', buyer_ids: [1], quantity: 2, expected_price: 12.35,
        })).item;
        const changed = value(await tool(client, 'update_shopping_item', { itemId: tea.id, purchased: true })).item;
        expect(changed).toEqual({ ...tea, purchased: true });
        expect((await call('get', api())).body.items).toEqual([changed]);
        value(await tool(client, 'delete_shopping_item', { itemId: tea.id }));
        value(await tool(client, 'delete_shopping_list', { listId: l.id }));
        expect(value(await tool(client, 'list_shopping')).lists).toEqual([]);
      });
    });
    it.each([{ name: 'Missing' }, { name: 'Empty', buyer_ids: [] }, { name: 'Bad currency', buyer_ids: [1], currency: 'JPY' },
      { name: 'Unexpected', buyer_ids: [1], expense: {} }, { name: 'Bad quantity', buyer_ids: [1], quantity: 0 }])(
      'rejects malformed SDK item writes without mutation: %j', async input => {
        const l = await list();
        await withMcp({}, async client => {
          expect((await tool(client, 'create_shopping_item', { listId: l.id, ...input })).isError).toBe(true);
          expect(value(await tool(client, 'list_shopping')).items).toEqual([]);
        });
      });
    it('returns actionable business refusals through the SDK', async () => {
      const l = await list();
      await withMcp({}, async client => {
        expect(await tool(client, 'create_shopping_item', { listId: l.id, name: 'Foreign buyer', buyer_ids: [2] }))
          .toMatchObject({ isError: true, content: [{ text: 'Buyer does not belong to this trip' }] });
        expect(await tool(client, 'update_shopping_item', { itemId: 999999, purchased: true }))
          .toMatchObject({ isError: true, content: [{ text: 'Shopping record not found' }] });
      });
    });
    it('creates exactly one expense, links/unlinks it, and reopens with keep or delete', async () => {
      const l = await list(); const tea = await item(l.id, { purchased: true });
      const broadcast = vi.spyOn(app.get(RealtimeService), 'broadcast');
      try {
        await withMcp({}, async client => {
          broadcast.mockClear();
          const expense = value(await tool(client, 'create_shopping_expense', {
            itemId: tea.id, name: 'Tea receipt', total_price: 24.7, member_ids: [1], payers: [{ user_id: 1, amount: 24.7 }],
          }));
          expect((await call('get', `/api/trips/${tripId}/budget`)).body.items[0]).toMatchObject({
            id: expense.budget_item_id, currency: 'SGD', total_price: 24.7,
          });
          expect(broadcast.mock.calls.filter(c => String(c[1]) === 'shopping:changed')).toHaveLength(1);
          expect(broadcast.mock.calls.find(c => String(c[1]) === 'budget:created')?.[2]).toMatchObject({ _source: 'mcp' });
          expect(await tool(client, 'create_shopping_expense', { itemId: tea.id, name: 'Duplicate', total_price: 24.7 }))
            .toMatchObject({ isError: true, content: [{ text: 'This item is already linked to an expense' }] });
          expect((await call('get', `/api/trips/${tripId}/budget`)).body.items).toHaveLength(1);
          expect(value(await tool(client, 'link_shopping_expense', { itemId: tea.id, budget_item_id: null })).item.budget_item_id).toBeNull();
          expect(value(await tool(client, 'link_shopping_expense', { itemId: tea.id, budget_item_id: expense.budget_item_id })).item.budget_item_id)
            .toBe(expense.budget_item_id);
          expect(value(await tool(client, 'reopen_shopping_item', { itemId: tea.id })).item)
            .toMatchObject({ purchased: false, budget_item_id: expense.budget_item_id });
          broadcast.mockClear();
          expect(value(await tool(client, 'reopen_shopping_item', { itemId: tea.id, delete_expense: true })).item)
            .toMatchObject({ purchased: false, budget_item_id: null });
          expect((await call('get', `/api/trips/${tripId}/budget`)).body.items).toHaveLength(0);
          expect(broadcast.mock.calls.filter(c => String(c[1]) === 'shopping:changed')).toHaveLength(1);
          expect(broadcast.mock.calls.find(c => String(c[1]) === 'budget:deleted')?.[2]).toMatchObject({
            itemId: expense.budget_item_id, _source: 'mcp',
          });
        });
      } finally { broadcast.mockRestore(); }
    });
    it.each(['packing_edit', 'budget_edit'])('requires trip permission %s for expense mutations', async denied => {
      const l = await list(); const tea = await item(l.id, { purchased: true });
      vi.mocked(app.get(PermissionsService).checkPermission).mockImplementation(async action => action !== denied);
      await withMcp({}, async client => {
        for (const [name, args] of [
          ['create_shopping_expense', { name: 'Receipt', total_price: 24.7 }],
          ['link_shopping_expense', { budget_item_id: null }],
          ['reopen_shopping_item', { delete_expense: true }],
        ] as const) {
          expect((await tool(client, name, { itemId: tea.id, ...args })).isError).toBe(true);
        }
      });
      expect((await call('get', api())).body.items).toEqual([tea]);
      expect((await call('get', `/api/trips/${tripId}/budget`)).body.items).toHaveLength(0);
    });
    it('packing-only token can keep an expense but cannot delete it or call expense tools', async () => {
      const l = await list(); const tea = await item(l.id, { purchased: true });
      const expense = (await call('post', `${api()}/items/${tea.id}/expense`).send({ name: 'Receipt', total_price: 24.7 })).body;
      await withMcp({ scopes: ['packing:write'] }, async client => {
        expect((await tool(client, 'reopen_shopping_item', { itemId: tea.id, delete_expense: true })).isError).toBe(true);
        expect((await tool(client, 'create_shopping_expense', { itemId: tea.id, name: 'Receipt', total_price: 24.7 })).isError).toBe(true);
        expect(value(await tool(client, 'reopen_shopping_item', { itemId: tea.id })).item)
          .toMatchObject({ purchased: false, budget_item_id: expense.budget_item_id });
      });
      expect((await call('get', `/api/trips/${tripId}/budget`)).body.items).toHaveLength(1);
    });
    it('rechecks addon changes during the session and keeps non-budget undo available', async () => {
      const l = await list(); const tea = await item(l.id, { purchased: true });
      await withMcp({}, async client => {
        vi.mocked(app.get(AddonsService).isEnabledForTrip).mockImplementation(async (_trip, addon) => addon !== 'budget');
        expect((await tool(client, 'create_shopping_expense', { itemId: tea.id, name: 'Receipt', total_price: 24.7 })).isError).toBe(true);
        expect((await tool(client, 'reopen_shopping_item', { itemId: tea.id, delete_expense: true })).isError).toBe(true);
        expect(value(await tool(client, 'reopen_shopping_item', { itemId: tea.id })).item.purchased).toBe(false);
        vi.mocked(app.get(AddonsService).isEnabledForTrip).mockResolvedValue(false);
        expect((await tool(client, 'list_shopping')).isError).toBe(true);
      });
    });
    it.each(['packing', 'budget'])('hides expense tools when %s addon is already disabled', async off => {
      vi.mocked(app.get(AddonsService).isEnabledForTrip).mockImplementation(async (_trip, addon) => addon !== off);
      await withMcp({}, async client => {
        const { tools } = await client.listTools();
        expect(tools).toHaveLength(off === 'packing' ? 0 : 8);
        expect(tools.some(t => ['create_shopping_expense', 'link_shopping_expense'].includes(t.name))).toBe(false);
      });
    });
    it('does not expose another trip or mutate its items and expenses', async () => {
      const l = await list(); const tea = await item(l.id);
      await withMcp({ userId: 2 }, async client => {
        for (const [name, args] of [
          ['list_shopping', {}], ['create_shopping_expense', { itemId: tea.id, name: 'Receipt', total_price: 24.7 }],
          ['link_shopping_expense', { itemId: tea.id, budget_item_id: null }], ['reopen_shopping_item', { itemId: tea.id }],
        ] as const) {
          const result = await tool(client, name, args);
          expect(result.isError).toBe(true);
          expect(JSON.stringify(result)).not.toContain('Tea');
        }
      });
      expect((await call('get', api())).body.items).toEqual([tea]);
    });
    it('rejects a foreign expense and an expense linked to another shopping item', async () => {
      const l = await list(); const a = await item(l.id); const b = await item(l.id);
      const foreign = (await call('post', `/api/trips/${strangerTrip}/budget`, 2)
        .send({ name: 'Other receipt', total_price: 24.7, currency: 'SGD' })).body.item;
      expect(foreign?.id).toBeDefined();
      await withMcp({}, async client => {
        expect((await tool(client, 'link_shopping_expense', { itemId: a.id, budget_item_id: foreign.id })).isError).toBe(true);
        const expense = value(await tool(client, 'create_shopping_expense', { itemId: a.id, name: 'Receipt', total_price: 24.7 }));
        expect((await tool(client, 'link_shopping_expense', { itemId: b.id, budget_item_id: expense.budget_item_id })).isError).toBe(true);
        const repo = (app.get(ShoppingService) as unknown as { repo: ReturnType<TestOrm['repo']> }).repo;
        await (repo as unknown as { updateItem: (id: number, data: { budget_item_id: number }) => Promise<unknown> })
          .updateItem(b.id, { budget_item_id: expense.budget_item_id });
        expect((await tool(client, 'reopen_shopping_item', { itemId: a.id, delete_expense: true })).isError).toBe(true);
        expect((await call('get', `/api/trips/${tripId}/budget`)).body.items).toHaveLength(1);
      });
    });
    it('central demo gate refuses shopping writes', async () => {
      await withMcp({}, async client => {
        expect((await tool(client, 'create_shopping_list', { name: 'Demo write' })).isError).toBe(true);
        expect(value(await tool(client, 'list_shopping')).lists).toHaveLength(0);
      }, true);
    });
  });
});
