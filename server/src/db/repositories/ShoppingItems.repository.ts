import type { ShoppingItems } from '../entities/ShoppingItems.entity';
import { TrekRepository } from './_shared/trek-repository';

export class ShoppingItemsRepository extends TrekRepository<ShoppingItems> {}
