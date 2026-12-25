import type { BuildingInstance } from '../api/buildings'

/** The live personal market is identified by the server template, never a plot id. */
export function isMarketBuilding(building: BuildingInstance | null | undefined): boolean {
  return building?.template?.category === 'market' || building?.template?.code === 'personal_market'
}

/**
 * Trading is open only when the server says the market instance is built and not
 * disabled. A missing `disabled` flag is treated as enabled so old captured
 * payloads and test fixtures without the field keep working; `true` always wins.
 */
export function isMarketTradable(building: BuildingInstance | null | undefined): boolean {
  return isMarketBuilding(building) && building?.status === 'built' && building?.disabled !== true
}

/** The hidden auction is identified by the server template, never a plot id. */
export function isAuctionBuilding(building: BuildingInstance | null | undefined): boolean {
  return building?.template?.category === 'auction' || building?.template?.code === 'secret_auction'
}

/** The auction opens only when the server says that instance is built and enabled. */
export function isAuctionOpen(building: BuildingInstance | null | undefined): boolean {
  return isAuctionBuilding(building) && building?.status === 'built' && building?.disabled !== true
}
