import { createZodDto } from 'nestjs-zod';
import { shoppingListWriteSchema, shoppingItemWriteSchema, shoppingItemPatchSchema, shoppingReopenSchema, shoppingExpenseWriteSchema, shoppingExpenseLinkSchema } from '@trek/shared';
export class ShoppingListDto extends createZodDto(shoppingListWriteSchema) {}
export class ShoppingItemDto extends createZodDto(shoppingItemWriteSchema) {}
export class ShoppingItemPatchDto extends createZodDto(shoppingItemPatchSchema) {}
export class ShoppingReopenDto extends createZodDto(shoppingReopenSchema) {}
export class ShoppingExpenseDto extends createZodDto(shoppingExpenseWriteSchema) {}
export class ShoppingExpenseLinkDto extends createZodDto(shoppingExpenseLinkSchema) {}
