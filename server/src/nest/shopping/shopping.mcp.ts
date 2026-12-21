import { z } from 'zod';
import { HttpException } from '@nestjs/common';
import { idSchema, shoppingListWriteSchema, shoppingItemWriteSchema, shoppingItemPatchSchema,
  shoppingExpenseWriteSchema, shoppingExpenseLinkSchema, shoppingReopenSchema } from '@trek/shared';
import { ADDON_IDS } from '../../addons';
import { noAccess, permissionDenied } from '../../mcp/tools/_shared';
import { canWrite } from '../../mcp/scopes';
import { McpController, Tool, type McpContext, ok, errorResult,
  TOOL_ANNOTATIONS_READONLY, TOOL_ANNOTATIONS_WRITE, TOOL_ANNOTATIONS_DELETE,
  TOOL_ANNOTATIONS_NON_IDEMPOTENT } from '../../nest-mcp';
import { addonGate, allAddonsGate } from '../addons/addon-gate';
import { AddonsService } from '../addons/addons.service';
import { McpToolGuardsService } from '../mcp-shared/mcp-tool-guards.service';
import { ShoppingService } from './shopping.service';

const when = addonGate(ADDON_IDS.PACKING);
const expenseWhen = allAddonsGate(ADDON_IDS.PACKING, ADDON_IDS.BUDGET);
const expenseAccess = (ctx: McpContext) => canWrite(ctx.scopes, 'packing') && canWrite(ctx.scopes, 'budget');
@McpController()
export class ShoppingMcp {
  constructor(private readonly shopping: ShoppingService, readonly addons: AddonsService,
    private readonly guards: McpToolGuardsService) {}
  private async run(tripId: number, ctx: McpContext, write: boolean, fn: () => Promise<unknown>, broadcasts = true) {
    if (!(await this.shopping.verifyTripAccess(tripId, ctx.userId))) return noAccess();
    if (!(await this.addons.isEnabledForTrip(tripId, ADDON_IDS.PACKING))) return errorResult('Lists addon is disabled');
    if (write && !(await this.guards.hasTripPermission('packing_edit', tripId, ctx.userId))) return permissionDenied();
    try {
      const result = await fn();
      if (write && broadcasts) this.shopping.broadcast(tripId);
      return ok(result);
    } catch (err) {
      // Shopping's REST refusals carry a public error, but the SDK otherwise
      // reduces these HttpExceptions to "Http Exception".
      if (err instanceof HttpException && err.getStatus() >= 400 && err.getStatus() < 500) {
        const body = err.getResponse();
        if (typeof body === 'object' && 'error' in body && typeof body.error === 'string') return errorResult(body.error);
      }
      throw err;
    }
  }
  @Tool({ name: 'list_shopping', description: 'Read native trip shopping lists, items, photo metadata, buyers (user IDs, including guests) and all trip places available for multi-place links.',
    inputSchema: { tripId: idSchema }, annotations: TOOL_ANNOTATIONS_READONLY, when, access: { group: 'packing', mode: 'read' } })
  list(input: { tripId: number }, ctx: McpContext) {
    return this.run(input.tripId, ctx, false, () => this.shopping.state(input.tripId));
  }
  @Tool({ name: 'create_shopping_list', description: 'Create a shopping list under the trip Lists tab. Currency comes from the trip and cannot be set per list.',
    inputSchema: { tripId: idSchema, ...shoppingListWriteSchema.shape }, annotations: TOOL_ANNOTATIONS_NON_IDEMPOTENT,
    when, access: { group: 'packing', mode: 'write' } })
  createList(input: { tripId: number } & z.infer<typeof shoppingListWriteSchema>, ctx: McpContext) {
    const { tripId, ...data } = input;
    return this.run(tripId, ctx, true, async () => ({ list: await this.shopping.saveList(tripId, null, data) }));
  }
  @Tool({ name: 'update_shopping_list', description: 'Rename or update the description of a native shopping list. Its currency always follows the trip.',
    inputSchema: { tripId: idSchema, listId: idSchema, ...shoppingListWriteSchema.shape }, annotations: TOOL_ANNOTATIONS_WRITE,
    when, access: { group: 'packing', mode: 'write' } })
  updateList(input: { tripId: number; listId: number } & z.infer<typeof shoppingListWriteSchema>, ctx: McpContext) {
    const { tripId, listId, ...data } = input;
    return this.run(tripId, ctx, true, async () => ({ list: await this.shopping.saveList(tripId, listId, data) }));
  }
  @Tool({ name: 'delete_shopping_list', description: 'Delete one shopping list and all its items and photos.',
    inputSchema: { tripId: idSchema, listId: idSchema }, annotations: TOOL_ANNOTATIONS_DELETE,
    when, access: { group: 'packing', mode: 'write' } })
  deleteList(input: { tripId: number; listId: number }, ctx: McpContext) {
    return this.run(input.tripId, ctx, true, async () => {
      await this.shopping.removeList(input.tripId, input.listId); return { success: true };
    });
  }
  @Tool({ name: 'create_shopping_item', description: 'Add a shopping item with quantity, expected unit price, purchase status, required buyer_ids selecting one or more trip members from list_shopping, and multiple place associations. Each association contains place_id; days are not targets.',
    inputSchema: { tripId: idSchema, listId: idSchema, ...shoppingItemWriteSchema.shape },
    annotations: TOOL_ANNOTATIONS_NON_IDEMPOTENT, when, access: { group: 'packing', mode: 'write' } })
  createItem(input: { tripId: number; listId: number } & z.infer<typeof shoppingItemWriteSchema>, ctx: McpContext) {
    const { tripId, listId, ...data } = input;
    return this.run(tripId, ctx, true, async () => ({ item: await this.shopping.saveItem(tripId, listId, null, data) }));
  }
  @Tool({ name: 'update_shopping_item', description: 'Edit a native shopping item or toggle purchased. buyer_ids selects one or more trip members (including guests). Omitted fields, including buyers, stay unchanged. An empty associations array removes all links.',
    inputSchema: { tripId: idSchema, itemId: idSchema, ...shoppingItemPatchSchema.shape },
    annotations: TOOL_ANNOTATIONS_WRITE, when, access: { group: 'packing', mode: 'write' } })
  updateItem(input: { tripId: number; itemId: number } & z.infer<typeof shoppingItemPatchSchema>, ctx: McpContext) {
    const { tripId, itemId, ...data } = input;
    return this.run(tripId, ctx, true, async () => ({ item: await this.shopping.patchItem(tripId, itemId, data) }));
  }
  @Tool({ name: 'delete_shopping_item', description: 'Delete a native shopping item and its photos.',
    inputSchema: { tripId: idSchema, itemId: idSchema }, annotations: TOOL_ANNOTATIONS_DELETE,
    when, access: { group: 'packing', mode: 'write' } })
  deleteItem(input: { tripId: number; itemId: number }, ctx: McpContext) {
    return this.run(input.tripId, ctx, true, async () => {
      await this.shopping.removeItem(input.tripId, input.itemId); return { success: true };
    });
  }
  @Tool({ name: 'create_shopping_expense', description: 'Create and link one expense for one shopping item. total_price is the total, not a unit price; currency follows the trip. Requires Lists and Costs write access. An item already linked to an expense is rejected.',
    inputSchema: { tripId: idSchema, itemId: idSchema, ...shoppingExpenseWriteSchema.shape },
    annotations: TOOL_ANNOTATIONS_NON_IDEMPOTENT, when: expenseWhen, access: expenseAccess })
  createExpense(input: { tripId: number; itemId: number } & z.infer<typeof shoppingExpenseWriteSchema>, ctx: McpContext) {
    const { tripId, itemId, ...data } = input;
    return this.run(tripId, ctx, true, async () => {
      if (!expenseAccess(ctx)) throw new HttpException({ error: 'Lists and Costs write scopes are required' }, 403);
      return this.shopping.createExpense(tripId, itemId, data, await this.guards.tripWriter(tripId, ctx.userId));
    }, false);
  }
  @Tool({ name: 'link_shopping_expense', description: 'Link one shopping item to an existing expense in the same trip, or unlink with budget_item_id=null. Requires Lists and Costs write access. Expenses linked to other records are rejected; unlink before replacing an existing link.',
    inputSchema: { tripId: idSchema, itemId: idSchema, ...shoppingExpenseLinkSchema.shape },
    annotations: TOOL_ANNOTATIONS_WRITE, when: expenseWhen, access: expenseAccess })
  linkExpense(input: { tripId: number; itemId: number } & z.infer<typeof shoppingExpenseLinkSchema>, ctx: McpContext) {
    return this.run(input.tripId, ctx, true, async () => {
      if (!expenseAccess(ctx)) throw new HttpException({ error: 'Lists and Costs write scopes are required' }, 403);
      return { item: await this.shopping.linkExpense(input.tripId, input.itemId, input.budget_item_id,
        await this.guards.tripWriter(input.tripId, ctx.userId)) };
    }, false);
  }
  @Tool({ name: 'reopen_shopping_item', description: 'Undo purchase of one shopping item. By default keep its linked expense. delete_expense=true also deletes its expense and requires Costs write access and the Costs addon; shared expenses cannot be deleted.',
    inputSchema: { tripId: idSchema, itemId: idSchema, ...shoppingReopenSchema.shape },
    annotations: TOOL_ANNOTATIONS_DELETE, when, access: { group: 'packing', mode: 'write' } })
  reopen(input: { tripId: number; itemId: number } & z.infer<typeof shoppingReopenSchema>, ctx: McpContext) {
    return this.run(input.tripId, ctx, true, async () => {
      if (input.delete_expense && !canWrite(ctx.scopes, 'budget')) {
        throw new HttpException({ error: 'Costs write scope is required to delete an expense' }, 403);
      }
      return { item: await this.shopping.reopen(input.tripId, input.itemId, input.delete_expense,
        await this.guards.tripWriter(input.tripId, ctx.userId)) };
    }, false);
  }
}
