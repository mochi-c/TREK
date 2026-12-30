import { EntityRepositoryType, type Opt, type Ref, defineEntity, p } from '@mikro-orm/core';
import { ShoppingItemsRepository } from '../repositories/ShoppingItems.repository';
import { BudgetItems } from './BudgetItems.entity';
import { ShoppingLists } from './ShoppingLists.entity';

export class ShoppingItems {
  [EntityRepositoryType]?: ShoppingItemsRepository;
  id!: number & Opt;
  list!: Ref<ShoppingLists>;
  list_id!: number;
  name!: string;
  category: string & Opt = 'other';
  description: string & Opt = '';
  quantity: number & Opt = 1;
  budgetItem?: Ref<BudgetItems> | null;
  budget_item_id?: number | null;
  expected_price_minor?: bigint | null;
  purchased: number & Opt = 0;
  associations: string & Opt = '[]';
  photos: string & Opt = '[]';
  buyer_ids!: string;
}

export const ShoppingItemsSchema = defineEntity({
  class: ShoppingItems,
  repository: () => ShoppingItemsRepository,
  checks: [
    {
      name: 'shopping_items_buyer_ids_check',
      expression: 'json_valid(buyer_ids) AND json_type(buyer_ids) = \'array\' AND json_array_length(buyer_ids) > 0',
    },
  ],
  properties: {
    id: p.integer().primary(),
    list: () => p.manyToOne(ShoppingLists).ref().deleteRule('cascade').hidden().index('idx_shopping_items_list'),
    list_id: p.integer().persist(false).index('idx_shopping_items_list'),
    name: p.text(),
    category: p.text().default('other'),
    description: p.text().default(''),
    quantity: p.integer().default(1),
    budgetItem: () => p.manyToOne(BudgetItems).ref().nullable().hidden(),
    budget_item_id: p.integer().nullable().persist(false),
    expected_price_minor: p.bigint().nullable(),
    purchased: p.integer().default(0),
    associations: p.text().default('[]'),
    photos: p.text().default('[]'),
    buyer_ids: p.text(),
  },
});
