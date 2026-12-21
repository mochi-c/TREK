import { z } from 'zod';
import { budgetCreateItemRequestSchema, COST_CATEGORIES } from '../budget/budget.schema';

const id = z.number().int().positive();
const name = z.string().trim().min(1).max(200);
export const shoppingAssociationSchema = z.object({
  place_id: id,
}).strict();
export const shoppingListWriteSchema = z.object({
  name,
  description: z.string().max(2000).default(''),
}).strict();
export const shoppingItemWriteSchema = z.object({
  name,
  category: z.enum(['supermarket', 'drinks', 'drugstore', 'bakery', 'other']).default('other'),
  description: z.string().max(2000).default(''),
  quantity: z.number().int().min(1).max(9999).default(1),
  expected_price: z.number().finite().min(0).max(100000000).nullable().default(null),
  purchased: z.boolean().default(false),
  associations: z.array(shoppingAssociationSchema).default([]),
  buyer_ids: z.array(id).min(1),
}).strict();
// Zod 4 applies a default inside an optional field. Explicit patches have no
// defaults, so toggling purchased never resets quantity, price or associations.
export const shoppingItemPatchSchema = z.object({
  name: name.optional(),
  category: shoppingItemWriteSchema.shape.category.unwrap().optional(),
  description: shoppingItemWriteSchema.shape.description.unwrap().optional(),
  quantity: shoppingItemWriteSchema.shape.quantity.unwrap().optional(),
  expected_price: shoppingItemWriteSchema.shape.expected_price.unwrap().optional(),
  purchased: z.boolean().optional(),
  associations: shoppingItemWriteSchema.shape.associations.unwrap().optional(),
  buyer_ids: z.array(id).min(1).optional(),
}).strict();
export const shoppingExpenseWriteSchema = z.object({
  name,
  total_price: z.number().finite().positive().max(100000000),
  expense_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().default(null),
  member_ids: z.array(id).max(100).default([]),
  payers: z.array(z.object({ user_id: id, amount: z.number().finite().positive() }).strict()).max(100).default([]),
  // Native expense fields; currency and planner links remain owned by this flow.
  category: z.enum(COST_CATEGORIES).optional(),
  members: budgetCreateItemRequestSchema.shape.members.optional(),
  note: z.string().max(500).nullable().optional(),
  ticket_json: budgetCreateItemRequestSchema.shape.ticket_json.optional(),
  receipt_file_ids: z.array(id).optional(),
}).strict();
export const shoppingReopenSchema = z.object({ delete_expense: z.boolean().default(false) }).strict();
export const shoppingExpenseLinkSchema = z.object({ budget_item_id: id.nullable() }).strict();
export const shoppingPhotoSchema = z.object({ id: z.string().uuid(), mime: z.string() });
export const shoppingTargetSchema = shoppingAssociationSchema.extend({
  name: z.string(),
});
export const shoppingListSchema = shoppingListWriteSchema.extend({
  id, trip_id: id,
  // Read-only: every shopping list uses its trip's currency.
  currency: z.string().regex(/^[A-Z]{3}$/),
});
export const shoppingItemSchema = shoppingItemWriteSchema.extend({
  buyer_ids: z.array(id).min(1),
  id,
  list_id: id,
  photos: z.array(shoppingPhotoSchema),
  budget_item_id: id.nullable(),
});
export const shoppingBuyerSchema = z.object({
  id, name: z.string(), is_guest: z.boolean(), current: z.boolean(),
});
export const shoppingStateSchema = z.object({
  lists: z.array(shoppingListSchema),
  items: z.array(shoppingItemSchema),
  targets: z.array(shoppingTargetSchema),
  buyers: z.array(shoppingBuyerSchema),
});
export const shoppingListResponseSchema = z.object({ list: shoppingListSchema });
export const shoppingItemResponseSchema = z.object({ item: shoppingItemSchema });
export type ShoppingListWrite = z.infer<typeof shoppingListWriteSchema>;
export type ShoppingItemWrite = z.infer<typeof shoppingItemWriteSchema>;
export type ShoppingItemPatch = z.infer<typeof shoppingItemPatchSchema>;
export type ShoppingAssociation = z.infer<typeof shoppingAssociationSchema>;
export type ShoppingTarget = z.infer<typeof shoppingTargetSchema>;
export type ShoppingList = z.infer<typeof shoppingListSchema>;
export type ShoppingItem = z.infer<typeof shoppingItemSchema>;
export type ShoppingBuyer = z.infer<typeof shoppingBuyerSchema>;
export type ShoppingPhoto = z.infer<typeof shoppingPhotoSchema>;
export type ShoppingState = z.infer<typeof shoppingStateSchema>;
export type ShoppingExpenseWrite = z.infer<typeof shoppingExpenseWriteSchema>;
