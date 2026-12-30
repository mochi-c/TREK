import { Collection, EntityRepositoryType, type Opt, type Ref, defineEntity, p } from '@mikro-orm/core';
import { TripGuidesRepository } from '../repositories/TripGuides.repository';
import { Places } from './Places.entity';
import { Trips } from './Trips.entity';

export class TripGuides {
  [EntityRepositoryType]?: TripGuidesRepository;
  id!: number & Opt;
  trip!: Ref<Trips>;
  trip_id!: number;
  title!: string;
  source_url: string & Opt = '';
  content: string & Opt = '';
  created_at!: string;
  updated_at!: string;
  photos: string & Opt = '[]';
  cover_photo_id?: string | null;
  guide_places = new Collection<Places>(this);
}

export const TripGuidesSchema = defineEntity({
  class: TripGuides,
  repository: () => TripGuidesRepository,
  properties: {
    id: p.integer().primary(),
    trip: () => p.manyToOne(Trips).ref().deleteRule('cascade').hidden().index('idx_trip_guides_trip'),
    trip_id: p.integer().persist(false).index('idx_trip_guides_trip'),
    title: p.text(),
    source_url: p.text().default(''),
    content: p.text().default(''),
    created_at: p.text(),
    updated_at: p.text(),
    photos: p.text().default('[]'),
    cover_photo_id: p.text().nullable(),
    guide_places: () => p.manyToMany(Places).pivotTable('guide_places').joinColumn('guide_id').inverseJoinColumn('place_id').hidden(),
  },
});
