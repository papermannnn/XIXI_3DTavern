// Commission status is account-local and, like the source service, attached to one adventurer.
import { GameError, requireHero, selected } from './characters.mjs'

const copy = value => value == null ? value : JSON.parse(JSON.stringify(value))
const activeFor = (state, heroId) => state.commissionItems.find(item => item.accepted_by_adventurer_id === heroId && ['accepted', 'fulfilled'].includes(item.status))
const commissionById = (state, id) => state.commissionItems.find(item => item.id === id)
const itemName = item => typeof item === 'string' ? item : item?.name ?? item?.key ?? ''

export function initializeCommissions(state, fixture) {
  const source = copy(fixture.data ?? fixture)
  state.commissionItems = Object.values(source.open ?? {}).flat().map(item => ({
    ...(() => { const { can_accept, reject_reason, ...base } = item; return base })(),
    status: item.status ?? 'open', accepted_by_adventurer_id: null, accepted_by_user_id: null, progress_count: 0,
  }))
  state.commissionSlots = source.slots ?? { junior: 0, intermediate: 0, advanced: 1 }
  state.commissionLastRefill = source.last_refill ?? null
  state.partyRewards = []
}

function rejectReason(hero, active, contribution, item) {
  if (!hero) return '你当前没有可操作的存活修士'
  if (hero.status === 'dead') return '修士已阵亡'
  if (hero.status === 'exploring') return '探险中无法接取委托'
  if (hero.status === 'in_party') return '已有进行中的匹配'
  if (active) return '已有进行中的委托'
  if (contribution < (Number(item.accept_cost) || 0)) return `贡献度不足（需要 ${item.accept_cost}，当前 ${contribution}）`
  return null
}

function ownHero(state, id) {
  if (id == null) return selected(state)
  const hero = state.heroes.find(item => item.id === Number(id))
  if (!hero) throw new GameError('只能操作自己的修士')
  return hero
}

function partyRewardsFor(state, hero, commission) {
  return state.partyRewards.filter(row => row.commission_id === commission.id && row.user_id === state.accountId && (!hero || row.adventurer_id === hero.id))
}

export function commissionBoard(state, adventurerId) {
  const hero = adventurerId == null ? selected(state) : ownHero(state, adventurerId)
  const contribution = hero?.contribution ?? 0
  const mineRow = hero ? activeFor(state, hero.id) : null
  const open = { junior: [], intermediate: [], advanced: [] }
  for (const item of state.commissionItems) {
    if (item.status !== 'open' || !open[item.tier]) continue
    const view = copy(item)
    const reason = rejectReason(hero, mineRow, contribution, item)
    view.can_accept = reason === null
    view.reject_reason = reason
    open[item.tier].push(view)
  }
  let mine = mineRow ? copy(mineRow) : null
  if (mine) { delete mine.can_accept; delete mine.reject_reason }
  const party_rewards = state.partyRewards.filter(row => row.user_id === state.accountId && row.status === 'claimable').map(row => ({ ...copy(row), adventurer_name: state.heroes.find(h => h.id === row.adventurer_id)?.name ?? '', commission_title: commissionById(state, row.commission_id)?.title ?? '' }))
  if (mine?.living_context) mine.my_party_reward = party_rewards.find(row => row.commission_id === mine.id && row.adventurer_id === hero?.id) ?? null
  return { open, mine, party_rewards, contribution, contribution_total: hero?.contribution_total ?? 0, slots: copy(state.commissionSlots), last_refill: copy(state.commissionLastRefill) }
}

export function acceptCommission(state, id, body = {}) {
  const item = commissionById(state, id)
  if (!item) throw new GameError('委托不存在', 404)
  if (item.status !== 'open') throw new GameError('该委托已被接取或已失效')
  const hero = requireHeroFor(state, body.adventurer_id)
  const active = activeFor(state, hero.id)
  if (hero.status === 'in_party') throw new GameError('修士已在匹配队列中')
  if (hero.status === 'exploring') throw new GameError('探险中无法接取委托')
  if (active) throw new GameError('已有进行中的委托，需先完成领奖')
  const cost = Number(item.accept_cost) || 0
  if (hero.contribution < cost) throw new GameError(`贡献度不足（需要 ${cost}，当前 ${hero.contribution}）`)
  hero.contribution -= cost
  item.status = 'accepted'
  item.accepted_by_adventurer_id = hero.id
  item.accepted_by_user_id = state.accountId
  item.accepted_at = new Date().toISOString()
  item.progress_count = 0
  return copy(item)
}

function requireHeroFor(state, id) {
  const hero = ownHero(state, id)
  if (!hero) throw new GameError('你当前没有可操作的存活修士')
  return hero
}

export function cancelCommission(state, id) {
  const item = commissionById(state, id)
  if (!item) throw new GameError('委托不存在', 404)
  if (item.status !== 'accepted') throw new GameError('只有进行中的委托才能取消')
  if (item.accepted_by_user_id !== state.accountId) throw new GameError('只有接取该委托的玩家才能取消')
  const hero = state.heroes.find(candidate => candidate.id === item.accepted_by_adventurer_id)
  if (hero?.status === 'in_party') throw new GameError('已在小队中，无法取消委托')
  if (hero?.status === 'exploring') throw new GameError('探险中，无法取消委托')
  if (hero) hero.contribution += Number(item.accept_cost) || 0
  item.status = 'open'
  item.accepted_by_adventurer_id = null
  item.accepted_by_user_id = null
  item.accepted_at = null
  item.progress_count = 0
  return copy(item)
}

function grantReward(hero, gold, items = []) {
  const reward = Number(gold) || 0
  hero.gold += reward
  const granted_items = []
  for (const item of items ?? []) {
    const name = itemName(item)
    if (!name) continue
    const quantity = typeof item === 'object' ? Math.max(1, Number(item.quantity ?? item.count) || 1) : 1
    hero.equipments.push({ name, quantity })
    granted_items.push(...Array.from({ length: quantity }, () => name))
  }
  return granted_items
}

export function claimCommission(state, id, body = {}) {
  const item = commissionById(state, id)
  if (!item) throw new GameError('委托不存在', 404)
  if (item.status === 'claimed') throw new GameError('奖励已领取')
  if (item.status !== 'fulfilled') throw new GameError('委托尚未完成')
  if (item.living_context) {
    let shares = partyRewardsFor(state, null, item)
    if (body.adventurer_id != null) shares = shares.filter(row => row.adventurer_id === Number(body.adventurer_id))
    const claimable = shares.filter(row => row.status === 'claimable')
    if (body.adventurer_id == null && claimable.length > 1) throw new GameError('你有多个修士可领取该悬赏份额，请指定修士')
    const reward = claimable[0] ?? shares[0]
    if (!reward) throw new GameError('你没有该委托的可领奖励份额')
    if (reward.status === 'claimed') throw new GameError('你的份额奖励已领取')
    if (reward.status !== 'claimable') throw new GameError('该奖励份额已失效')
    const hero = state.heroes.find(candidate => candidate.id === reward.adventurer_id)
    if (!hero || hero.status === 'dead') throw new GameError('修士不存在或已阵亡，无法领奖')
    const granted_items = grantReward(hero, reward.reward_gold, reward.reward_items)
    reward.status = 'claimed'
    reward.claimed_at = new Date().toISOString()
    if (!state.partyRewards.some(row => row.commission_id === item.id && row.status === 'claimable')) { item.status = 'claimed'; item.claimed_at = reward.claimed_at }
    return { id: item.id, party_reward_id: reward.id, adventurer_id: reward.adventurer_id, role: reward.role, status: 'claimed', commission_status: item.status, reward_gold: reward.reward_gold, granted_items }
  }
  if (item.accepted_by_user_id !== state.accountId) throw new GameError('只有接取该委托的玩家才能领奖')
  const hero = state.heroes.find(candidate => candidate.id === item.accepted_by_adventurer_id)
  if (!hero) throw new GameError('接取该委托的修士不存在')
  const granted_items = grantReward(hero, item.reward_gold, item.reward_items)
  item.status = 'claimed'
  item.claimed_at = new Date().toISOString()
  return { id: item.id, status: 'claimed', reward_gold: item.reward_gold, granted_items }
}

export function settleCommissionForAdventure(state, hero, dungeon, logId) {
  const item = state.commissionItems.find(row => row.status === 'accepted' && row.accepted_by_adventurer_id === hero.id)
  if (!item) return null
  const targets = Array.isArray(item.target_dungeons) ? item.target_dungeons.map(itemName) : []
  if (targets.length && !targets.includes(dungeon)) return null
  const required = Math.max(1, Number(item.required_count) || 1)
  item.progress_count = Math.min(required, (Number(item.progress_count) || 0) + 1)
  if (item.progress_count < required) return { id: item.id, progress_count: item.progress_count, required_count: required }
  item.status = 'fulfilled'
  item.fulfilled_at = new Date().toISOString()
  item.completed_expedition_log_id = logId
  if (item.living_context) {
    const reward = {
      id: state.nextPartyRewardId++, commission_id: item.id, user_id: state.accountId, adventurer_id: hero.id, role: 'acceptor',
      status: 'claimable', reward_gold: item.reward_gold, reward_items: item.reward_items, created_at: new Date().toISOString(),
    }
    state.partyRewards.push(reward)
  }
  return { id: item.id, status: item.status, progress_count: item.progress_count, required_count: required }
}
