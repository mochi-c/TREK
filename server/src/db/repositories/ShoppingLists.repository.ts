import type { Insertable, Updateable } from 'kysely';
import type { ShoppingLists } from '../entities/ShoppingLists.entity';
import type { DB } from '../kysely/db';
import { TrekRepository } from './_shared/trek-repository';

export class ShoppingListsRepository extends TrekRepository<ShoppingLists> {
  private db() { return this.kysely<Pick<DB, 'shopping_lists' | 'shopping_items' | 'places' | 'users' | 'trips' | 'trip_members'>>(); }
  async buyers(tripId: number, previousIds: number[] = []) {
    const db = this.db();
    const owner = await db.selectFrom('trips').select('user_id').where('id', '=', tripId).executeTakeFirst();
    const members = await db.selectFrom('trip_members').select('user_id').where('trip_id', '=', tripId).execute();
    const current = new Set([...(owner ? [owner.user_id] : []), ...members.map(member => member.user_id)]);
    const ids = [...new Set([...current, ...previousIds])];
    if (!ids.length) return [];
    const users = await db.selectFrom('users').select(['id', 'username', 'display_name', 'is_guest'])
      .where('id', 'in', ids).orderBy('id').execute();
    return users.map(user => ({
      id: user.id, name: user.display_name || user.username, is_guest: !!user.is_guest, current: current.has(user.id),
    }));
  }
  allPhotos() { return this.db().selectFrom('shopping_items').select('photos').execute(); }
  async tripCurrency(tripId: number) {
    const trip = await this.db().selectFrom('trips').select('currency').where('id', '=', tripId).executeTakeFirstOrThrow();
    return trip.currency || 'EUR';
  }
  linkedItems(budgetId: number) {
    return this.db().selectFrom('shopping_items').select('id').where('budget_item_id', '=', budgetId).execute();
  }

  lists(tripId: number) {
    return this.db().selectFrom('shopping_lists').selectAll().where('trip_id', '=', tripId).orderBy('id').execute();
  }
  items(tripId: number) {
    return this.db().selectFrom('shopping_items as i').innerJoin('shopping_lists as l', 'l.id', 'i.list_id')
      .selectAll('i').select('l.currency').where('l.trip_id', '=', tripId).orderBy('i.id').execute();
  }
  listInTrip(tripId: number, id: number) {
    return this.db().selectFrom('shopping_lists').selectAll().where('trip_id', '=', tripId).where('id', '=', id).executeTakeFirst();
  }
  itemInTrip(tripId: number, id: number) {
    return this.db().selectFrom('shopping_items as i').innerJoin('shopping_lists as l', 'l.id', 'i.list_id')
      .selectAll('i').select('l.currency').where('l.trip_id', '=', tripId).where('i.id', '=', id).executeTakeFirst();
  }
  async insertList(row: Insertable<DB['shopping_lists']>) {
    return (await this.db().insertInto('shopping_lists').values(row).returning('id').executeTakeFirstOrThrow()).id;
  }
  async updateList(tripId: number, id: number, row: Updateable<DB['shopping_lists']>) {
    await this.db().updateTable('shopping_lists').set(row).where('trip_id', '=', tripId).where('id', '=', id).execute();
  }
  async deleteList(tripId: number, id: number) {
    await this.db().deleteFrom('shopping_lists').where('trip_id', '=', tripId).where('id', '=', id).execute();
  }
  async insertItem(row: Insertable<DB['shopping_items']>) {
    return (await this.db().insertInto('shopping_items').values(row).returning('id').executeTakeFirstOrThrow()).id;
  }
  async updateItem(id: number, row: Updateable<DB['shopping_items']>) {
    await this.db().updateTable('shopping_items').set(row).where('id', '=', id).execute();
  }
  async deleteItem(id: number) {
    await this.db().deleteFrom('shopping_items').where('id', '=', id).execute();
  }
  places(tripId: number) {
    return this.db().selectFrom('places').select(['id', 'name'])
      .where('trip_id', '=', tripId).orderBy('name').orderBy('id').execute();
  }
}
