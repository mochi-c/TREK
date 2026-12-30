import { Migration } from '@mikro-orm/migrations';

/** Add media without changing already-migrated guides or their links. */
export class Migration20261222000200_guide_photos extends Migration {
  override up(): void {
    this.addSql("ALTER TABLE trip_guides ADD COLUMN photos TEXT NOT NULL DEFAULT '[]'");
    this.addSql('ALTER TABLE trip_guides ADD COLUMN cover_photo_id TEXT NULL');
    this.addSql('ALTER TABLE trip_guides DROP COLUMN format');
  }
}
