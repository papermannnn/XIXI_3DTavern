import { apiGet } from './client'

/** 建筑实例（C2）：状态实测只有 built / locked 两种，四态外观仍按文档实现 */
export interface BuildingInstance {
  /** 服务端主键不稳定（模板查询无 ORDER BY）；可能缺失，绝不用于坊市摆位。 */
  id: number | null
  status: 'locked' | 'building' | 'built' | 'upgrading'
  progress_percent: number
  template_id: number
  custom_name: string | null
  disabled?: boolean
  template: {
    code: string
    /** code 缺失时的兼容摆位回退。 */
    handler_key?: string | null
    name: string
    category: string
    icon: string
    description: string
    build_hours: number
  }
}

export function fetchBuildings() {
  return apiGet<{ buildings: BuildingInstance[] }>('/buildings')
}
