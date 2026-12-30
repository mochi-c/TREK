import { Migration } from '@mikro-orm/migrations';
import { engineDdl } from '../migration-utils';

/** Native Lists data. Items never cascade with places or budget expenses. */
export class Migration20261214000100_native_shopping extends Migration {
  override up(): void {
    engineDdl(this, {
      sqlite: [
        `CREATE TABLE shopping_lists (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          trip_id INTEGER NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
          name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', currency TEXT NOT NULL DEFAULT 'SGD'
        )`,
        `CREATE INDEX idx_shopping_lists_trip ON shopping_lists(trip_id)`,
        `CREATE TABLE shopping_items (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          list_id INTEGER NOT NULL REFERENCES shopping_lists(id) ON DELETE CASCADE,
          name TEXT NOT NULL, category TEXT NOT NULL DEFAULT 'other', description TEXT NOT NULL DEFAULT '', quantity INTEGER NOT NULL DEFAULT 1,
          budget_item_id INTEGER REFERENCES budget_items(id) ON DELETE SET NULL,
          expected_price_minor BIGINT, purchased INTEGER NOT NULL DEFAULT 0,
          associations TEXT NOT NULL DEFAULT '[]', photos TEXT NOT NULL DEFAULT '[]',
          buyer_ids TEXT NOT NULL CHECK (json_valid(buyer_ids) AND json_type(buyer_ids) = 'array' AND json_array_length(buyer_ids) > 0)
        )`,
        `CREATE INDEX idx_shopping_items_list ON shopping_items(list_id)`,
      ],
      postgres: [
        `CREATE TABLE shopping_lists (
          id SERIAL PRIMARY KEY,
          trip_id INTEGER NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
          name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', currency TEXT NOT NULL DEFAULT 'SGD'
        )`,
        `CREATE INDEX idx_shopping_lists_trip ON shopping_lists(trip_id)`,
        `CREATE TABLE shopping_items (
          id SERIAL PRIMARY KEY,
          list_id INTEGER NOT NULL REFERENCES shopping_lists(id) ON DELETE CASCADE,
          name TEXT NOT NULL, category TEXT NOT NULL DEFAULT 'other', description TEXT NOT NULL DEFAULT '', quantity INTEGER NOT NULL DEFAULT 1,
          budget_item_id INTEGER REFERENCES budget_items(id) ON DELETE SET NULL,
          expected_price_minor BIGINT, purchased INTEGER NOT NULL DEFAULT 0,
          associations TEXT NOT NULL DEFAULT '[]', photos TEXT NOT NULL DEFAULT '[]',
          buyer_ids TEXT NOT NULL CHECK (json_typeof(buyer_ids::json) = 'array' AND json_array_length(buyer_ids::json) > 0)
        )`,
        `CREATE INDEX idx_shopping_items_list ON shopping_items(list_id)`,
      ],
    });
  }
}
