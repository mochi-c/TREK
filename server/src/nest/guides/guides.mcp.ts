import { HttpException } from '@nestjs/common';
import { idSchema, guideWriteSchema, guidePatchSchema, guideLinksSchema, type GuideWrite, type GuidePatch } from '@trek/shared';
import { noAccess, permissionDenied } from '../../mcp/tools/_shared';
import { McpController, Tool, type McpContext, ok, errorResult,
  TOOL_ANNOTATIONS_READONLY, TOOL_ANNOTATIONS_WRITE, TOOL_ANNOTATIONS_DELETE, TOOL_ANNOTATIONS_NON_IDEMPOTENT } from '../../nest-mcp';
import { McpToolGuardsService } from '../mcp-shared/mcp-tool-guards.service';
import { GuidesService } from './guides.service';

@McpController()
export class GuidesMcp {
  constructor(private readonly guides: GuidesService, private readonly guards: McpToolGuardsService) {}
  private async run(tripId: number, ctx: McpContext, write: boolean, fn: () => Promise<unknown>) {
    if (!(await this.guides.verifyTripAccess(tripId, ctx.userId))) return noAccess();
    if (write && !(await this.guards.hasTripPermission('guide_edit', tripId, ctx.userId))) return permissionDenied();
    try {
      const result = await fn();
      if (write) this.guides.broadcast(tripId);
      return ok(result);
    } catch (err) {
      if (err instanceof HttpException && err.getStatus() >= 400 && err.getStatus() < 500) {
        const body = err.getResponse();
        if (typeof body === 'object' && 'error' in body && typeof body.error === 'string') return errorResult(body.error);
      }
      throw err;
    }
  }
  @Tool({ name: 'list_guides', description: 'List trip notes with source URLs, photo metadata, cover_photo_id, text-only Markdown and linked place IDs. The first photo is the card cover and remains in the ordered gallery. targets lists every place available for links.',
    inputSchema: { tripId: idSchema }, annotations: TOOL_ANNOTATIONS_READONLY, access: { group: 'guides', mode: 'read' } })
  list(input: { tripId: number }, ctx: McpContext) { return this.run(input.tripId, ctx, false, () => this.guides.state(input.tripId)); }
  @Tool({ name: 'get_guide', description: 'Read one note from a trip, including its original link, gallery, cover and Markdown body.',
    inputSchema: { tripId: idSchema, guideId: idSchema }, annotations: TOOL_ANNOTATIONS_READONLY, access: { group: 'guides', mode: 'read' } })
  get(input: { tripId: number; guideId: number }, ctx: McpContext) {
    return this.run(input.tripId, ctx, false, async () => ({ guide: await this.guides.get(input.tripId, input.guideId) }));
  }
  @Tool({ name: 'create_guide', description: 'Save a travel note with title, original HTTP/HTTPS source_url, text-only Markdown content and place_ids from the same trip. Upload gallery images through the page or REST media endpoint; the first image is the cover. Images in Markdown are not rendered.',
    inputSchema: { tripId: idSchema, ...guideWriteSchema.shape }, annotations: TOOL_ANNOTATIONS_NON_IDEMPOTENT, access: { group: 'guides', mode: 'write' } })
  create(input: { tripId: number } & GuideWrite, ctx: McpContext) {
    const { tripId, ...data } = input;
    return this.run(tripId, ctx, true, async () => ({ guide: await this.guides.save(tripId, null, data) }));
  }
  @Tool({ name: 'update_guide', description: 'Edit a guide. Omitted fields retain text-only Markdown, photos and place links. photo_ids retains and orders the gallery; its first image automatically becomes the card cover, and an empty array removes all images and the cover. Up to 20 images. cover_photo_id is returned as derived metadata and cannot be edited separately. Upload new images through the page or REST media endpoint. An empty place_ids array unlinks all places.',
    inputSchema: { tripId: idSchema, guideId: idSchema, ...guidePatchSchema.shape }, annotations: TOOL_ANNOTATIONS_WRITE, access: { group: 'guides', mode: 'write' } })
  update(input: { tripId: number; guideId: number } & GuidePatch, ctx: McpContext) {
    const { tripId, guideId, ...data } = input;
    return this.run(tripId, ctx, true, async () => ({ guide: await this.guides.save(tripId, guideId, data) }));
  }
  @Tool({ name: 'link_guide_places', description: 'Replace a guide’s links with multiple places in its trip. Empty place_ids removes all links. Moving a place between days keeps the links.',
    inputSchema: { tripId: idSchema, guideId: idSchema, ...guideLinksSchema.shape }, annotations: TOOL_ANNOTATIONS_WRITE, access: { group: 'guides', mode: 'write' } })
  links(input: { tripId: number; guideId: number; place_ids: number[] }, ctx: McpContext) {
    return this.run(input.tripId, ctx, true, async () => ({ guide: await this.guides.save(input.tripId, input.guideId, { place_ids: input.place_ids }) }));
  }
  @Tool({ name: 'delete_guide', description: 'Delete one guide and its place links. Linked places are kept.',
    inputSchema: { tripId: idSchema, guideId: idSchema }, annotations: TOOL_ANNOTATIONS_DELETE, access: { group: 'guides', mode: 'write' } })
  remove(input: { tripId: number; guideId: number }, ctx: McpContext) {
    return this.run(input.tripId, ctx, true, async () => { await this.guides.remove(input.tripId, input.guideId); return { success: true }; });
  }
}
