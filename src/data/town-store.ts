import { computed, ref } from 'vue'
import { isSignedIn } from './auth-store'
import { fetchBuildings, type BuildingInstance } from '../api/buildings'
import { isAuctionBuilding, isAuctionOpen, isMarketBuilding, isMarketTradable } from './market-availability'
import { isDormitoryTemplate, PLACE_BY_CODE, slotCodeForTemplate } from '../scene/world/district'

/** 城镇地块（C2）：建筑实例与状态全部来自 /buildings，前端只负责摆与演。 */
export const buildings = ref<BuildingInstance[]>([])
export const buildingError = ref('')
export const buildingLoading = ref(false)

/** 行动入口按模板 code 选择（/buildings 的实例 id / 顺序不稳定）；完整实例仍由 loadBuildings 保留。 */
const tradingBuilding = computed(() => buildings.value.filter((b) => typeof b.id === 'number' && isMarketBuilding(b) && !isDormitoryTemplate(b.template) && PLACE_BY_CODE.has(slotCodeForTemplate(b.template))).sort((a, b) => a.id! - b.id!)[0] ?? null)
const auctionListedBuilding = computed(() => buildings.value.filter((b) => typeof b.id === 'number' && isAuctionBuilding(b) && !isDormitoryTemplate(b.template) && PLACE_BY_CODE.has(slotCodeForTemplate(b.template))).sort((a, b) => a.id! - b.id!)[0] ?? null)

/** Prefer a built, enabled market; fall back to the first market slot for display. */
export const marketBuilding = computed(() => tradingBuilding.value)

export const marketAvailable = computed(() => !buildingError.value && isMarketTradable(marketBuilding.value))

/** Prefer a built, enabled auction; fall back to the first auction slot for display. */
export const auctionBuilding = computed(() => auctionListedBuilding.value)

export const auctionAvailable = computed(() => !buildingError.value && isAuctionOpen(auctionBuilding.value))

export async function loadBuildings() {
  buildingLoading.value = true
  buildingError.value = ''
  try {
    if (!isSignedIn.value) {
      const { default: sample } = await import('./fixtures/api/buildings.json')
      buildings.value = sample.data.buildings as unknown as BuildingInstance[]
      return
    }
    const data = await fetchBuildings()
    buildings.value = data.buildings ?? []
  } catch (error) {
    buildingError.value = error instanceof Error ? error.message : String(error)
  } finally {
    buildingLoading.value = false
  }
}
