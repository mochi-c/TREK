import type { Insertable, Updateable } from 'kysely';
import type { TripGuides } from '../entities/TripGuides.entity';
import type { DB } from '../kysely/db';
import { TrekRepository } from './_shared/trek-repository';

export class TripGuidesRepository extends TrekRepository<TripGuides> {
  private db() { return this.kysely<Pick<DB, 'trip_guides' | 'guide_places' | 'places'>>(); }
  list(tripId: number) {
    return this.db().selectFrom('trip_guides').selectAll().where('trip_id', '=', tripId)
      .orderBy('id', 'desc').execute();
  }
  one(tripId: number, id: number) {
    return this.db().selectFrom('trip_guides').selectAll().where('trip_id', '=', tripId)
      .where('id', '=', id).executeTakeFirst();
  }
  allPhotos() {
    return this.db().selectFrom('trip_guides').select(['trip_id', 'photos']).execute();
  }
  links(tripId: number) {
    return this.db().selectFrom('guide_places as gp').innerJoin('trip_guides as g', 'g.id', 'gp.guide_id')
      .select(['gp.guide_id', 'gp.place_id']).where('g.trip_id', '=', tripId).orderBy('gp.place_id').execute();
  }
  places(tripId: number) {
    return this.db().selectFrom('places').select(['id', 'name']).where('trip_id', '=', tripId).orderBy('name').execute();
  }
  async insertGuide(row: Insertable<DB['trip_guides']>) {
    return (await this.db().insertInto('trip_guides').values(row).returning('id').executeTakeFirstOrThrow()).id;
  }
  async update(tripId: number, id: number, row: Updateable<DB['trip_guides']>) {
    await this.db().updateTable('trip_guides').set(row).where('trip_id', '=', tripId).where('id', '=', id).execute();
  }
  async replaceLinks(id: number, placeIds: number[]) {
    await this.db().deleteFrom('guide_places').where('guide_id', '=', id).execute();
    if (placeIds.length) await this.db().insertInto('guide_places').values(placeIds.map(place_id => ({ guide_id: id, place_id }))).execute();
  }
  async remove(tripId: number, id: number) {
    await this.db().deleteFrom('trip_guides').where('trip_id', '=', tripId).where('id', '=', id).execute();
  }
}
