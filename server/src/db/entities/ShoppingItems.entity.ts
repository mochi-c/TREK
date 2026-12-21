import { type Opt, type Ref, defineEntity, p } from '@mikro-orm/core';
import { ShoppingLists } from './ShoppingLists.entity';
import { BudgetItems } from './BudgetItems.entity';

export class ShoppingItems {
  id!: number & Opt;
  list!: Ref<ShoppingLists>;
  list_id!: number;
  name!: string;
  category!: string & Opt;
  budget?: Ref<BudgetItems> | null;
  budget_item_id?: number | null;
  description!: string & Opt;
  quantity!: number & Opt;
  expected_price_minor?: number | null;
  purchased!: number & Opt;
  associations!: string & Opt;
  photos!: string & Opt;
  buyer_ids!: string;
}
export const ShoppingItemsSchema = defineEntity({
  class: ShoppingItems,
  properties: {
    id: p.integer().primary(),
    list: () => p.manyToOne(ShoppingLists).ref().deleteRule('cascade').hidden().index('idx_shopping_items_list'),
    list_id: p.integer().persist(false),
    name: p.text(),
    category: p.text().default('other'),
    budget: () => p.manyToOne(BudgetItems).ref().nullable().fieldName('budget_item_id').deleteRule('set null').hidden(),
    budget_item_id: p.integer().persist(false).nullable(),
    description: p.text().default(''),
    quantity: p.integer().default(1),
    expected_price_minor: p.bigint('number').nullable(),
    purchased: p.integer().default(0),
    associations: p.text().default('[]'),
    photos: p.text().default('[]'),
    buyer_ids: p.text(),
  },
});
