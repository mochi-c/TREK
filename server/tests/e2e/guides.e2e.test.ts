import { db } from '../../src/db/database';
import { GuidesModule } from '../../src/nest/guides/guides.module';
import { GuidesMcp } from '../../src/nest/guides/guides.mcp';
import { GuidesImportService } from '../../src/nest/guides/guides-import.service';
import { RealtimeService } from '../../src/nest/realtime/realtime.service';
import { PermissionsService } from '../../src/nest/permissions/permissions.service';
import { TrekExceptionFilter } from '../../src/nest/common/trek-exception.filter';
import { ZodValidationPipe } from '../../src/nest/common/zod-validation.pipe';
import { TestUnitOfWorkModule } from '../helpers/test-uow';
import { createTestOrm, createTestMikroOrmModule, type TestOrm } from '../helpers/test-orm';
import { makeUser } from '../helpers/factories/users';
import { makeTrip } from '../helpers/factories/trips';
import { insertRow, deleteRows } from '../helpers/factories/rows';
import { Places } from '../../src/db/entities/Places.entity';
import { Trips } from '../../src/db/entities/Trips.entity';
import { sessionCookie } from './harness';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import { json } from 'express';
import request from 'supertest';
import { beforeAll, beforeEach, afterAll, describe, expect, it, vi } from 'vitest';
import { createTestRegistry, type McpContext, type McpTextResult } from '../../src/nest-mcp';
import { Client } from '@modelcontextprotocol/sdk/client/index';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp';
import { trekMcpAccessPolicy, trekMcpErrorMapper, trekMcpInputMapper, trekMcpUndeclaredAccess, trekMcpValidateAccess } from '../../src/mcp/nest-mcp-policy';
import { MikroORM, RequestContext } from '@mikro-orm/core';
import { StorageService } from '../../src/nest/storage/storage.service';
import { StorageNotFoundError } from '../../src/nest/storage/storage.types';
import { StorageReclaimRegistryService } from '../../src/nest/storage/storage-reclaim-registry.service';
import type { Readable } from 'node:stream';
import { randomUUID } from 'node:crypto';

vi.mock('../../src/db/database', async () => {
  const { createSnapshotTestDb, buildDbMock } = await import('../helpers/db-mock');
  return buildDbMock(createSnapshotTestDb());
});

describe('Trip guides: migrated database, authenticated REST and real MCP SDK', () => {
  let orm: TestOrm;
  let app: Awaited<ReturnType<typeof build>>;
  let tripId: number;
  let otherTrip: number;
  let placeId: number;
  let secondPlace: number;
  let foreignPlace: number;
  const files = new Map<string, Buffer>();
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aWQAAAABJRU5ErkJggg==', 'base64');
  const store = {
    put: vi.fn(async (_category: string, key: string, source: Readable) => {
      const chunks: Buffer[] = [];
      for await (const chunk of source) chunks.push(Buffer.from(chunk));
      files.set(key, Buffer.concat(chunks));
    }),
    delete: vi.fn(async (_category: string, key: string) => { files.delete(key); }),
    sendToResponse: vi.fn(async (_category: string, key: string, response: { end: (data: Buffer) => void; setHeader: (name: string, value: string) => void }, options: { contentType: string }) => {
      const bytes = files.get(key);
      if (!bytes) throw new StorageNotFoundError(key);
      response.setHeader('Content-Type', options.contentType);
      response.end(bytes);
    }),
  };
  async function build() {
    const module = await Test.createTestingModule({
      imports: [await TestUnitOfWorkModule.forRoot(db), await createTestMikroOrmModule(db), GuidesModule],
    }).overrideProvider(StorageService).useValue(store).compile();
    const nest = module.createNestApplication({ bodyParser: false });
    nest.use(json({ limit: '4mb' })); nest.use(cookieParser()); nest.useGlobalFilters(new TrekExceptionFilter()); nest.useGlobalPipes(new ZodValidationPipe());
    await nest.init(); return nest;
  }
  const api = () => `/api/trips/${tripId}/guides`;
  const call = (method: 'get' | 'post' | 'put' | 'delete', path: string, user = 1) =>
    request(app.getHttpServer())[method](path).set('Cookie', sessionCookie(user));
  async function create(extra: Record<string, unknown> = {}) {
    const res = await call('post', api()).send({ title: 'Kyoto notes', source_url: 'https://example.org/kyoto',
      content: '# Kyoto\n\nTea & temples', place_ids: [placeId, secondPlace], ...extra });
    expect(res.status, JSON.stringify(res.body)).toBe(201); return res.body.guide;
  }
  async function withMcp<T>(ctx: Partial<McpContext>, fn: (client: Client) => Promise<T>) {
    return RequestContext.create(app.get(MikroORM).em, async () => {
      const registry = createTestRegistry([app.get(GuidesMcp)], {
        accessPolicy: trekMcpAccessPolicy, undeclaredAccess: trekMcpUndeclaredAccess,
        validateAccess: trekMcpValidateAccess, errorMapper: trekMcpErrorMapper, inputMapper: trekMcpInputMapper,
      });
      const server = new McpServer({ name: 'guides-test', version: '1.0' }, { capabilities: { tools: {} } });
      const client = new Client({ name: 'guides-qa', version: '1.0' });
      try {
        await registry.attach(server, { userId: 1, scopes: null, isStaticToken: false, tripId, ...ctx });
        const [c, s] = InMemoryTransport.createLinkedPair(); await server.connect(s); await client.connect(c);
        return await fn(client);
      } finally { await client.close(); await server.close(); }
    });
  }
  const value = (result: McpTextResult) => {
    expect(result.isError, JSON.stringify(result)).not.toBe(true); return JSON.parse(result.content[0].text);
  };
  beforeAll(async () => {
    orm = await createTestOrm(db);
    await makeUser(orm, { id: 1, email: 'guides@example.test' });
    await makeUser(orm, { id: 2, email: 'stranger@example.test' });
    app = await build();
    vi.spyOn(app.get(PermissionsService), 'checkPermission').mockResolvedValue(true);
    vi.spyOn(app.get(RealtimeService), 'broadcast');
  });
  beforeEach(async () => {
    await deleteRows(orm, Trips);
    tripId = (await makeTrip(orm, 1, { title: 'Guides trip' })).id;
    otherTrip = (await makeTrip(orm, 2, { title: 'Other trip' })).id;
    placeId = await insertRow(orm, Places, { trip: tripId, name: 'Temple' });
    secondPlace = await insertRow(orm, Places, { trip: tripId, name: 'Tea shop' });
    foreignPlace = await insertRow(orm, Places, { trip: otherTrip, name: 'Elsewhere' });
    vi.mocked(app.get(PermissionsService).checkPermission).mockResolvedValue(true);
    vi.mocked(app.get(RealtimeService).broadcast).mockClear();
    files.clear(); store.put.mockClear(); store.delete.mockClear();
  });
  afterAll(async () => { await app?.close(); await orm?.close(); });
  it('creates Markdown, deduplicates multi-place links and reads targets', async () => {
    const guide = await create({ place_ids: [placeId, secondPlace, placeId] });
    expect(guide.place_ids).toEqual([placeId, secondPlace].sort((a, b) => a - b));
    const res = await call('get', api()); expect(res.status).toBe(200);
    expect(res.body.guides).toEqual([guide]);
    expect(res.body.targets.map((p: { place_id: number }) => p.place_id).sort((a: number, b: number) => a - b)).toEqual([placeId, secondPlace]);
    expect(app.get(RealtimeService).broadcast).toHaveBeenCalledWith(String(tripId), 'guides:changed', {}, undefined);
  });
  it('keeps source-only and exact Markdown content', async () => {
    const source = await create({ content: '', place_ids: [] }); expect(source.content).toBe('');
    const content = '# Tea\n\n> Excerpt\n\n- [ ] Visit';
    expect((await create({ content })).content).toBe(content);
  });
  it('patches one field, retaining all omitted content and links', async () => {
    const guide = await create();
    const res = await call('put', `${api()}/${guide.id}`).send({ title: 'Updated' });
    expect(res.status).toBe(200);
    expect(res.body.guide).toMatchObject({ title: 'Updated', content: guide.content, source_url: guide.source_url, place_ids: guide.place_ids });
  });
  it('replaces and clears links independently from content', async () => {
    const guide = await create();
    const link = await call('put', `${api()}/${guide.id}/places`).send({ place_ids: [secondPlace] });
    expect(link.body.guide).toMatchObject({ place_ids: [secondPlace], content: guide.content });
    const clear = await call('put', `${api()}/${guide.id}/places`).send({ place_ids: [] });
    expect(clear.body.guide.place_ids).toEqual([]);
  });
  it.each([{ title: '' }, { title: ' ' }, { source_url: 'javascript:alert(1)' }, { format: 'pdf' },
    { place_ids: [0] }, { unexpected: true }, { trip_id: 100 }, { content: 'x'.repeat(500001) }])('rejects invalid patch atomically', async patch => {
    const guide = await create();
    const response = await call('put', `${api()}/${guide.id}`).send(patch); expect(response.status).toBe(400);
    expect((await call('get', `${api()}/${guide.id}`)).body.guide).toEqual(guide);
  });
  it('rejects cross-trip and missing places without deleting valid links', async () => {
    const guide = await create();
    for (const id of [foreignPlace, 999999]) {
      expect((await call('put', `${api()}/${guide.id}/places`).send({ place_ids: [id] })).status).toBe(400);
      expect((await call('get', `${api()}/${guide.id}`)).body.guide).toEqual(guide);
    }
  });
  it('blocks unauthenticated and unauthorized reads and writes', async () => {
    const guide = await create();
    expect((await request(app.getHttpServer()).get(api())).status).toBe(401);
    expect((await call('get', api(), 2)).status).toBe(404);
    expect((await call('delete', `${api()}/${guide.id}`, 2)).status).toBe(404);
    expect((await call('put', `/api/trips/${otherTrip}/guides/${guide.id}`, 2).send({ title: 'Cross trip' })).status).toBe(404);
  });
  it('guards import previews and does not persist or broadcast until the guide is saved', async () => {
    const preview = vi.spyOn(app.get(GuidesImportService), 'preview').mockResolvedValue({
      title: 'Imported note', source_url: 'https://xhslink.com/o/a', content: 'Original text', images: [], skipped_images: 0,
    });
    try {
      const path = `${api()}/import`;
      expect((await request(app.getHttpServer()).post(path).send({ text: 'https://xhslink.com/o/a' })).status).toBe(401);
      expect((await call('post', path, 2).send({ text: 'https://xhslink.com/o/a' })).status).toBe(404);
      vi.mocked(app.get(PermissionsService).checkPermission).mockResolvedValue(false);
      expect((await call('post', path).send({ text: 'https://xhslink.com/o/a' })).status).toBe(403);
      expect(preview).not.toHaveBeenCalled();
      vi.mocked(app.get(PermissionsService).checkPermission).mockResolvedValue(true);
      expect((await call('post', path).send({ text: '', extra: true })).status).toBe(400);
      const result = await call('post', path).send({ text: 'https://xhslink.com/o/a' });
      expect(result.status).toBe(201); expect(result.body.title).toBe('Imported note');
      expect((await call('get', api())).body.guides).toEqual([]);
      expect(app.get(RealtimeService).broadcast).not.toHaveBeenCalled();
      expect(files.size).toBe(0);
    } finally { preview.mockRestore(); }
  });
  it('enforces guide permission and does not broadcast failed writes', async () => {
    const guide = await create();
    vi.mocked(app.get(PermissionsService).checkPermission).mockResolvedValue(false);
    vi.mocked(app.get(RealtimeService).broadcast).mockClear();
    expect((await call('get', api())).status).toBe(200);
    expect((await call('put', `${api()}/${guide.id}`).send({ title: 'Forbidden' })).status).toBe(403);
    expect(app.get(RealtimeService).broadcast).not.toHaveBeenCalled();
  });
  it('deleting a place only removes its link; deleting a guide keeps places', async () => {
    const guide = await create();
    await deleteRows(orm, Places, { id: placeId });
    const res = await call('get', `${api()}/${guide.id}`); expect(res.body.guide.place_ids).toEqual([secondPlace]);
    expect((await call('delete', `${api()}/${guide.id}`)).status).toBe(200);
    expect((await call('get', `${api()}/${guide.id}`)).status).toBe(404);
    expect((await call('get', api())).body.targets).toContainEqual({ place_id: secondPlace, name: 'Tea shop' });
  });
  it('deleting a trip cascades its guides and links', async () => {
    await create(); await deleteRows(orm, Trips, { id: tripId });
    expect((await call('get', api())).status).toBe(404);
  });
  it('MCP SDK advertises only read tools for guides:read', async () => {
    await withMcp({ scopes: ['guides:read'] }, async client => {
      expect((await client.listTools()).tools.map(tool => tool.name).sort()).toEqual(['get_guide', 'list_guides']);
    });
    await withMcp({ scopes: ['places:write'] }, async client => { expect((await client.listTools()).tools).toEqual([]); });
  });
  it('MCP SDK performs full CRUD and updates links through the shared service', async () => {
    await withMcp({ scopes: ['guides:write'] }, async client => {
      const invoke = async (name: string, data = {}) => value(await client.callTool({ name, arguments: { tripId, ...data } }) as McpTextResult);
      const guide = (await invoke('create_guide', { title: 'MCP guide', content: '# Kyoto', place_ids: [placeId] })).guide;
      expect((await invoke('get_guide', { guideId: guide.id })).guide.content).toBe('# Kyoto');
      expect((await invoke('update_guide', { guideId: guide.id, title: 'MCP edited' })).guide.place_ids).toEqual([placeId]);
      expect((await invoke('link_guide_places', { guideId: guide.id, place_ids: [secondPlace] })).guide.place_ids).toEqual([secondPlace]);
      expect((await invoke('list_guides')).guides[0].title).toBe('MCP edited');
      await invoke('delete_guide', { guideId: guide.id }); expect((await invoke('list_guides')).guides).toEqual([]);
    });
  });
  it('MCP errors explain foreign links and refuse strangers and denied permissions', async () => {
    const guide = await create();
    await withMcp({}, async client => {
      const res = await client.callTool({ name: 'link_guide_places', arguments: { tripId, guideId: guide.id, place_ids: [foreignPlace] } }) as McpTextResult;
      expect(res.isError).toBe(true); expect(res.content[0].text).toContain('must belong to this trip');
    });
    await withMcp({ userId: 2 }, async client => {
      expect((await client.callTool({ name: 'list_guides', arguments: { tripId } })).isError).toBe(true);
    });
    vi.mocked(app.get(PermissionsService).checkPermission).mockResolvedValue(false);
    await withMcp({}, async client => {
      expect((await client.callTool({ name: 'delete_guide', arguments: { tripId, guideId: guide.id } })).isError).toBe(true);
    });
  });
  async function upload(id: number | null, extra: Record<string, unknown> = {}, draft = randomUUID()) {
    const response = await call(id === null ? 'post' : 'put', id === null ? `${api()}/media` : `${api()}/${id}/media`)
      .field('data', JSON.stringify({ title: 'Photo notes', photo_ids: [draft],
        content: '# Text\n\nTea notes', ...extra }))
      .attach('photos', png, draft);
    return { response, draft };
  }
  it('uses the first photo as cover, preserves exact text and serves authenticated bytes', async () => {
    const { response, draft } = await upload(null, { place_ids: [placeId] });
    expect(response.status, JSON.stringify(response.body)).toBe(201);
    const guide = response.body.guide;
    expect(guide.photos).toHaveLength(1);
    expect(guide.photos[0]).toMatchObject({ mime: 'image/png', width: 1, height: 1 });
    expect(guide.photos[0].id).not.toBe(draft);
    expect(guide.cover_photo_id).toBe(guide.photos[0].id);
    expect(guide.content).toBe('# Text\n\nTea notes');
    const path = `${api()}/${guide.id}/photos/${guide.photos[0].id}`;
    const read = await call('get', path);
    expect(read.status).toBe(200); expect(read.body).toEqual(png);
    expect(read.headers['content-type']).toContain('image/png');
    expect((await request(app.getHttpServer()).get(path)).status).toBe(401);
    expect((await call('get', path, 2)).status).toBe(404);
    const source = app.get(StorageReclaimRegistryService).sources().find(source => source.id === 'guides')!;
    expect(await RequestContext.create(app.get(MikroORM).em, () => source.namedKeys('files'))).toEqual(new Set(files.keys()));
  });
  it('retains media on MCP edits and place links, rejects cross-note references', async () => {
    const { response } = await upload(null);
    const original = response.body.guide;
    await withMcp({}, async client => {
      const edited = value(await client.callTool({ name: 'update_guide', arguments: { tripId, guideId: original.id, title: 'MCP edited' } }) as McpTextResult).guide;
      expect(edited.photos).toEqual(original.photos); expect(edited.cover_photo_id).toBe(original.cover_photo_id);
    });
    const linked = await call('put', `${api()}/${original.id}/places`).send({ place_ids: [placeId] });
    expect(linked.body.guide.photos).toEqual(original.photos);
    const other = await create();
    expect((await call('put', `${api()}/${other.id}`).send({ photo_ids: [original.photos[0].id] })).status).toBe(400);
    expect((await call('get', `${api()}/${other.id}/photos/${original.photos[0].id}`)).status).toBe(404);
  });
  it('reorders photos, changes cover, removes bytes and deletes a note without deleting places', async () => {
    const first = (await upload(null, { place_ids: [placeId] })).response.body.guide;
    const secondId = randomUUID();
    const second = (await upload(first.id, { photo_ids: [first.photos[0].id, secondId] }, secondId)).response.body.guide;
    expect(second.photos).toHaveLength(2);
    expect(second.cover_photo_id).toBe(first.photos[0].id);
    const reversed = second.photos.map((photo: { id: string }) => photo.id).reverse();
    const reordered = await call('put', `${api()}/${first.id}`).send({ photo_ids: reversed });
    expect(reordered.body.guide.photos.map((photo: { id: string }) => photo.id)).toEqual(reversed);
    expect(reordered.body.guide.cover_photo_id).toBe(reversed[0]);
    const removed = await call('put', `${api()}/${first.id}`).send({ photo_ids: [reversed[1]] });
    expect(removed.body.guide.cover_photo_id).toBe(reversed[1]); expect(files.size).toBe(1);
    await call('delete', `${api()}/${first.id}`).expect(200);
    expect(files.size).toBe(0);
    expect((await call('get', api())).body.targets).toContainEqual({ place_id: placeId, name: 'Temple' });
  });
  it('rejects bad images, invalid covers and unrecognized media fields without persisting changes', async () => {
    const original = await create();
    const draft = randomUUID();
    const badImage = await call('put', `${api()}/${original.id}/media`)
      .field('data', JSON.stringify({ photo_ids: [draft] })).attach('photos', Buffer.from('<svg/>'), draft);
    expect(badImage.status).toBe(400);
    expect((await upload(original.id, { cover_photo_id: randomUUID() })).response.status).toBe(400);
    expect((await upload(original.id, { place_ids: [foreignPlace] })).response.status).toBe(400);
    expect((await call('put', `${api()}/${original.id}/media`).field('data', '{')).status).toBe(400);
    expect((await call('put', `${api()}/${original.id}/media`).field('data', '{}').field('unexpected', 'x')).status).toBe(400);
    expect(files.size).toBe(0);
    expect((await call('get', `${api()}/${original.id}`)).body.guide).toEqual(original);
  });
  it('updates the cover through MCP photo ordering and clears it only when all images are removed', async () => {
    const first = (await upload(null)).response.body.guide;
    expect(first.cover_photo_id).toBe(first.photos[0].id);
    const firstId = first.photos[0].id;
    const draft = randomUUID();
    const added = (await upload(first.id, { photo_ids: [firstId, draft] }, draft)).response.body.guide;
    const secondId = added.photos[1].id;
    await withMcp({}, async client => {
      const reordered = value(await client.callTool({ name: 'update_guide',
        arguments: { tripId, guideId: first.id, photo_ids: [secondId, firstId] } }) as McpTextResult).guide;
      expect(reordered.cover_photo_id).toBe(secondId);
      expect(reordered.photos.map((photo: { id: string }) => photo.id)).toEqual([secondId, firstId]);
    });
    expect(files.size).toBe(2);
    const cleared = await call('put', `${api()}/${first.id}`).send({ photo_ids: [] });
    expect(cleared.body.guide.cover_photo_id).toBeNull();
    expect(cleared.body.guide.photos).toEqual([]);
    expect(files.size).toBe(0);
  });
  it('allows 20 images and rejects a 21st image without changing the saved gallery', async () => {
    const ids = Array.from({ length: 20 }, () => randomUUID());
    let pending = call('post', `${api()}/media`).field('data', JSON.stringify({
      title: 'Full gallery', photo_ids: ids,
    }));
    for (const id of ids) pending = pending.attach('photos', png, id);
    const created = await pending;
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const guide = created.body.guide;
    expect(guide.photos).toHaveLength(20);
    expect(guide.cover_photo_id).toBe(guide.photos[0].id);
    const draft = randomUUID();
    const invalid = (await upload(guide.id, { photo_ids: [...guide.photos.map((photo: { id: string }) => photo.id), draft] }, draft)).response;
    expect(invalid.status).toBe(400);
    expect((await call('get', `${api()}/${guide.id}`)).body.guide).toEqual(guide);
  });
  it('storage failure rolls back the whole save and denied media uploads never write bytes', async () => {
    const original = await create();
    store.put.mockRejectedValueOnce(new Error('Storage unavailable'));
    expect((await upload(original.id)).response.status).toBe(500);
    expect((await call('get', `${api()}/${original.id}`)).body.guide).toEqual(original);
    expect(files.size).toBe(0);
    vi.mocked(app.get(PermissionsService).checkPermission).mockResolvedValue(false);
    store.put.mockClear();
    expect((await upload(original.id)).response.status).toBe(403);
    expect(store.put).not.toHaveBeenCalled();
  });
});
