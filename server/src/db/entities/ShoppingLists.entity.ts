import { Collection, EntityRepositoryType, type Opt, type Ref, defineEntity, p } from '@mikro-orm/core';
import { ShoppingListsRepository } from '../repositories/ShoppingLists.repository';
import { ShoppingItems } from './ShoppingItems.entity';
import { Trips } from './Trips.entity';

export class ShoppingLists {
  [EntityRepositoryType]?: ShoppingListsRepository;
  id!: number & Opt;
  trip!: Ref<Trips>;
  trip_id!: number;
  name!: string;
  description: string & Opt = '';
  currency: string & Opt = 'SGD';
  shopping_items_collection = new Collection<ShoppingItems>(this);
}

export const ShoppingListsSchema = defineEntity({
  class: ShoppingLists,
  repository: () => ShoppingListsRepository,
  properties: {
    id: p.integer().primary(),
    trip: () => p.manyToOne(Trips).ref().deleteRule('cascade').hidden().index('idx_shopping_lists_trip'),
    trip_id: p.integer().persist(false).index('idx_shopping_lists_trip'),
    name: p.text(),
    description: p.text().default(''),
    currency: p.text().default('SGD'),
    shopping_items_collection: () => p.oneToMany(ShoppingItems).mappedBy('list').hidden(),
  },
});
