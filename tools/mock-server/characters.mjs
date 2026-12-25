// 修仙包创角契约。选项是本地样例，允许多角色以覆盖切换主控。
const options = {
  skills: [
    { id: 1, name: '引气诀', description: '引天地灵气入体，调息凝神。' },
    { id: 2, name: '御风诀', description: '借一缕清风轻身疾行。' },
    { id: 3, name: '凝剑式', description: '凝气于剑锋，专破敌手守势。' },
  ],
  items: [
    { id: 1, name: '青木剑', type: 'weapon', rarity: 'common', description: '轻巧的练习用剑。' },
    { id: 2, name: '粗布道袍', type: 'armor', rarity: 'common', description: '山门弟子的日常衣袍。' },
    { id: 3, name: '护身符', type: 'accessory', rarity: 'common', description: '以朱砂绘成的护身灵符。' },
    { id: 4, name: '踏云靴', type: 'armor', rarity: 'common', description: '布底缝着轻身符纹。' },
  ],
  genders: ['男', '女'],
  personalities: ['勇毅', '怯懦', '鲁莽', '明哲', '狡诈', '贪婪', '悲悯', '好奇', '重诺', '傲慢', '多疑', '虔信'],
  max_per_player: 3, name_max_length: 7, direct_creation_enabled: true,
}

export class GameError extends Error {
  constructor(message, status = 400) {
    super(message)
    this.status = status
  }
}

// 初始随身物品和仓库用不同实例。迁移旧多人存档时只初始化一次。
export const sand = { name: '灵砂', type: 'material', desc: '山溪中拾得的灵砂。', rarity: 'common' }

export function initializeInventory(world, hero) {
  world.next.item ??= 10001
  if (hero.warehouse) return
  hero.warehouse = []
  hero.spirit_stone = 0
  hero.skills = hero.skills.map(skill => ({ ...skill, equipped: true }))
  hero.equipments = hero.equipments.map(item => ({ ...item, id: world.next.item++, quantity: item.quantity ?? 1 }))
}

// 同一角色的同种普通物品合堆；交易只传描述和数量，绝不沿用对方的实例 ID。
export function deposit(world, hero, { name, type, rarity, desc }, quantity) {
  let stack = hero.warehouse.find(item => item.name === name && item.type === type && item.rarity === rarity && item.desc === desc)
  if (!stack) {
    stack = { id: world.next.item++, name, type, rarity, desc, quantity: 0, is_player_locked: false, condition_stage: 0 }
    hero.warehouse.push(stack)
  }
  stack.quantity += quantity
  return stack
}

// fresh=1 也直接读当前角色，不缓存或复用其他玩家的私有投影。
export function characterDetail(owner, hero) {
  const { hp, max_hp, gold, skills, created_at } = hero
  return {
    owner_id: owner.accountId, hp, max_hp, gold, skills, created_at,
    equipment: hero.equipments.map(({ id, name, type, rarity, description, quantity }) => ({
      id, name, type, rarity, desc: description ?? '', quantity,
    })),
    warehouse: hero.warehouse, warehouse_capacity_limit: 120, equipment_limit: 4, materials: [],
  }
}

export function creationOptions(state) {
  return { ...options, realm_assignment: { realm_code: 'region_1', realm_label: '一区', is_locked: state.heroes.length > 0 } }
}

// The real main-adventurer payload only carries living, controllable characters.
// Fallen and archived ones stay reachable through /list, never as the main.
export function roster(state) {
  const living = state.heroes.filter(hero => !['dead', 'archived'].includes(hero.status))
  const main = living.some(hero => hero.id === state.mainId) ? state.mainId : null
  return {
    main_adventurer_id: main,
    candidates: living.map(({ id, name, level, status }) => ({ id, name, level, status })),
  }
}

export function selected(state, id = state.mainId) {
  return id == null ? state.heroes[0] : state.heroes.find(hero => hero.id === Number(id))
}

export function requireHero(state) {
  const hero = selected(state)
  if (!hero) throw new GameError('你当前没有可操作的存活修士')
  return hero
}

function integer(value, message) {
  if (typeof value === 'string' && /^-?\d+$/.test(value.trim())) value = Number(value)
  if (!Number.isSafeInteger(value)) throw new GameError(message)
  return value
}

// 名字按真源全服去重，查询角色、主控和预约始终限于当前账号。
export function saveCharacter(world, state, body, action) {
  const pending = action === 'update' ? state.reservation : null
  if (action === 'update' && !pending) throw new GameError('你没有待处理的预约')
  const value = key => pending ? body[key] ?? pending[key] : body[key]
  const name = typeof value('name') === 'string' ? value('name').trim() : ''
  if (!name) throw new GameError('请输入修士姓名')
  if ([...name].length > options.name_max_length) throw new GameError(`姓名过长（最多 ${options.name_max_length} 个字）`)
  if (!/^[一-鿿a-zA-Z]+$/.test(name)) throw new GameError('姓名只能包含中文或英文字母，不能有数字、空格或符号')
  for (const other of world.states) {
    if (other.heroes.some(hero => hero.name === name) || (other.reservation !== pending && other.reservation?.name === name)) {
      throw new GameError(`名字【${name}】已被使用，请换一个名字！`)
    }
  }
  const gender = value('gender')
  const personality = value('personality')
  if (!options.genders.includes(gender)) throw new GameError('性别选择无效')
  if (!options.personalities.includes(personality)) throw new GameError('性格选择无效')
  const skill_template_id = integer(value('skill_template_id'), '技能参数无效')
  const items = value('item_ids')
  if (!Array.isArray(items) || items.length !== 2) throw new GameError('请选择 2 件初始装备')
  const item_ids = items.map(id => integer(id, '装备参数无效'))
  if (item_ids[0] === item_ids[1]) throw new GameError('请选择 2 件不同的装备')
  if (!pending && state.heroes.length >= options.max_per_player) throw new GameError(`每人最多拥有 ${options.max_per_player} 个修士，你已达上限`)
  if (!pending && state.reservation) throw new GameError('你已有一个预约在排队，请等待抽取结果')
  const skill = options.skills.find(row => row.id === skill_template_id)
  if (!skill) throw new GameError('所选初始技能不存在')
  const equipments = item_ids.map(id => options.items.find(row => row.id === id))
  if (equipments.includes(undefined)) throw new GameError('所选初始装备无效')

  const created_at = new Date().toISOString()
  if (action === 'create') {
    const hero = {
      id: world.next.hero++, name, gender, personality, level: 1, status: 'resting', hp: 100, max_hp: 100,
      gold: 120, contribution: 0, contribution_total: 0, skills: [skill], equipments, created_at,
    }
    const saved = { ...hero }
    initializeInventory(world, saved)
    state.heroes.push(saved)
    return hero
  }
  state.reservation = {
    id: pending?.id ?? world.next.reservation++, name, gender, personality, skill_template_id, item_ids,
    priority: 'normal', status: 'pending', restore_adventurer_id: null, created_at: pending?.created_at ?? created_at,
  }
  return state.reservation
}
