import { apiRequest } from './client'
import { isId, isInt, isRecord, isText, requestEnvelope } from './envelope'

/** Ticket-gated special dungeons from routes.py:4173-4209 and adventurer_s1_service.py:4346-4463. */
export interface SpecialDungeonGate {
  building_key: string
  building_name: string
  required_level: number
  current_level: number
  met: boolean
}

export interface SpecialDungeon {
  name: string
  ticket_item: string
  level_label: string
  flavor: string
  target_size: number
  min_size: number
  entry_enabled: boolean
  gate: SpecialDungeonGate | null
  weekly_map?: {
    week_key: string
    name: string
    level_label: string
    sync_level?: number
    rule_affixes: Array<{ key: string; label: string; text: string }>
    narrative_affixes: Array<{ key: string; label: string; text: string }>
  }
  holds_ticket?: boolean
  ticket_in_warehouse?: boolean
  eligibility_reason?: string | null
}

export interface SpecialPartyReceipt {
  adventurer_id: number
  party_id: number
  target_dungeon: string
  status: string
  member_count: number
  target_size: number
  departure_time: string | null
}

const affixesOK = (value: unknown) => Array.isArray(value)
  && value.every(row => isRecord(row) && isText(row.key) && isText(row.label) && typeof row.text === 'string')

export function isSpecialDungeon(value: unknown): value is SpecialDungeon {
  return isRecord(value) && isText(value.name) && isText(value.ticket_item)
    && isText(value.level_label) && typeof value.flavor === 'string'
    && isInt(value.target_size) && isInt(value.min_size) && typeof value.entry_enabled === 'boolean'
    && (value.gate === null || (isRecord(value.gate) && isText(value.gate.building_key)
      && isText(value.gate.building_name) && isInt(value.gate.required_level)
      && isInt(value.gate.current_level) && typeof value.gate.met === 'boolean'))
    && (value.weekly_map === undefined || (isRecord(value.weekly_map)
      && isText(value.weekly_map.week_key) && isText(value.weekly_map.name)
      && isText(value.weekly_map.level_label) && affixesOK(value.weekly_map.rule_affixes)
      && affixesOK(value.weekly_map.narrative_affixes)))
    && (value.holds_ticket === undefined || typeof value.holds_ticket === 'boolean')
    && (value.ticket_in_warehouse === undefined || typeof value.ticket_in_warehouse === 'boolean')
    && (value.eligibility_reason === undefined || value.eligibility_reason === null || typeof value.eligibility_reason === 'string')
}

export async function fetchSpecialDungeons(adventurerId?: number | null, signal?: AbortSignal): Promise<SpecialDungeon[]> {
  const query = adventurerId != null && isId(adventurerId) ? `?adventurer_id=${adventurerId}` : ''
  const data = await apiRequest<unknown>(`/special-dungeons${query}`, { signal, cache: 'no-store' })
  if (!Array.isArray(data) || !data.every(isSpecialDungeon)) throw new Error('Unable to read the special dungeon list.')
  return data
}

export async function createSpecialParty(
  adventurerId: number, dungeon: string,
): Promise<{ party: SpecialPartyReceipt; serverMessage: string }> {
  if (!isId(adventurerId) || !isText(dungeon)) throw new Error('Select an adventurer and dungeon first.')
  const envelope = await requestEnvelope<unknown>(`/${adventurerId}/create-special-party`, {
    method: 'POST', body: JSON.stringify({ dungeon }),
  })
  if (!isRecord(envelope.data) || !isId(envelope.data.adventurer_id) || !isId(envelope.data.party_id)
    || !isText(envelope.data.target_dungeon) || !isText(envelope.data.status)) {
    throw new Error('The server did not return a valid special party receipt.')
  }
  return { party: envelope.data as unknown as SpecialPartyReceipt, serverMessage: envelope.message !== 'success' ? envelope.message : '' }
}
