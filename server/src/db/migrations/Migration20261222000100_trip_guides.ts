import { Migration } from '@mikro-orm/migrations';
import { engineDdl } from '../migration-utils';

/** Guides belong to a trip; deleting a place removes its link, never the guide. */
export class Migration20261222000100_trip_guides extends Migration {
  override up(): void {
    engineDdl(this, {
      sqlite: [
        `CREATE TABLE trip_guides (
          id INTEGER PRIMARY KEY AUTOINCREMENT, trip_id INTEGER NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
          title TEXT NOT NULL, source_url TEXT NOT NULL DEFAULT '',
          format TEXT NOT NULL DEFAULT 'markdown' CHECK (format IN ('markdown', 'html')),
          content TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL
        )`,
        `CREATE INDEX idx_trip_guides_trip ON trip_guides(trip_id)`,
        `CREATE TABLE guide_places (
          guide_id INTEGER NOT NULL REFERENCES trip_guides(id) ON DELETE CASCADE,
          place_id INTEGER NOT NULL REFERENCES places(id) ON DELETE CASCADE,
          PRIMARY KEY (guide_id, place_id)
        )`,
        `CREATE INDEX idx_guide_places_place ON guide_places(place_id)`,
      ],
      postgres: [
        `CREATE TABLE trip_guides (
          id SERIAL PRIMARY KEY, trip_id INTEGER NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
          title TEXT NOT NULL, source_url TEXT NOT NULL DEFAULT '',
          format TEXT NOT NULL DEFAULT 'markdown' CHECK (format IN ('markdown', 'html')),
          content TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL
        )`,
        `CREATE INDEX idx_trip_guides_trip ON trip_guides(trip_id)`,
        `CREATE TABLE guide_places (
          guide_id INTEGER NOT NULL REFERENCES trip_guides(id) ON DELETE CASCADE,
          place_id INTEGER NOT NULL REFERENCES places(id) ON DELETE CASCADE,
          PRIMARY KEY (guide_id, place_id)
        )`,
        `CREATE INDEX idx_guide_places_place ON guide_places(place_id)`,
      ],
    });
  }
}
