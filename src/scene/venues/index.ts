import type { SceneId } from '../../data/placement'
import type { VenueContext, VenueRuntime } from './common'
import { HallVenue } from './hall'
import { TeaVenue } from './tea'
import { SpringVenue } from './spring'
import { DormVenue } from './dorm'
import { SchoolVenue } from './school'

export type { VenueContext, VenueRuntime, VenueMood, VenueBaseLights } from './common'

export function createVenue(id: SceneId, ctx: VenueContext): VenueRuntime | null {
  if (id === 'tavern_hall') return new HallVenue(ctx)
  if (id === 'tea_house') return new TeaVenue(ctx)
  if (id === 'hot_spring') return new SpringVenue(ctx)
  if (id === 'dorm') return new DormVenue(ctx)
  if (id === 'skill_school') return new SchoolVenue(ctx)
  return null
}
