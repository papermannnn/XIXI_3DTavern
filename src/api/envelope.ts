import { ApiError, bearerTokenNow, type ApiEnvelope } from './client'

/**
 * Same envelope rules as client.ts, but keeps the top-level `message` on HTTP 200
 * so endpoints that return Chinese refund/settlement messages do not lose them.
 * Transport/business error messages always throw ApiError verbatim.
 */
export interface EnvelopeResult<T> {
  data: T
  message: string
}

function describe(status: number): string {
  if (status === 401) return 'Your session has expired. Please sign in again.'
  if (status === 403) return 'You do not have permission to do that.'
  if (status === 404) return 'This endpoint does not exist or has been retired.'
  if (status >= 500) return `Server error (HTTP ${status})`
  return `Request failed (HTTP ${status})`
}

export async function requestEnvelope<T>(path: string, init: RequestInit = {}, base = '/api/xianxia'): Promise<EnvelopeResult<T>> {
  let response: Response
  try {
    response = await fetch(base + path, {
      ...init,
      cache: init.cache ?? 'no-store',
      headers: {
        Accept: 'application/json',
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...(bearerTokenNow() ? { Authorization: `Bearer ${bearerTokenNow()}` } : {}),
        ...(init.headers ?? {}),
      },
    })
  } catch {
    throw new ApiError('Cannot reach the backend (network unreachable).', { status: 0, code: 0, kind: 'network' })
  }

  let envelope: ApiEnvelope<T> | null = null
  try {
    envelope = (await response.json()) as ApiEnvelope<T>
  } catch {
    envelope = null
  }

  if (response.status === 401 || response.status === 403) {
    throw new ApiError(envelope?.message || describe(response.status), { status: response.status, code: envelope?.code ?? response.status, kind: 'auth' })
  }
  if (!response.ok) {
    throw new ApiError(envelope?.message || describe(response.status), { status: response.status, code: envelope?.code ?? response.status, kind: 'http' })
  }
  if (!envelope) {
    throw new ApiError('The backend returned an unreadable response.', { status: response.status, code: response.status, kind: 'http' })
  }
  if ((envelope.code < 200 || envelope.code >= 300) && envelope.code !== 0) {
    throw new ApiError(envelope.message || describe(response.status), { status: response.status, code: envelope.code, kind: 'business' })
  }
  if (envelope.data === null || envelope.data === undefined) {
    throw new ApiError(envelope.message || 'The backend returned no data.', { status: response.status, code: envelope.code, kind: 'business' })
  }
  return { data: envelope.data, message: typeof envelope.message === 'string' ? envelope.message : '' }
}

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

export const isId = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0

export const isInt = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value)

export const isNum = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value)

export const isText = (value: unknown): value is string =>
  typeof value === 'string' && value.trim().length > 0

export function hasOptional<T extends object, K extends keyof T>(value: T, key: K, check: (entry: unknown) => boolean): boolean {
  const raw = (value as Record<string, unknown>)[key as string]
  return raw === undefined || check(raw)
}
