/**
 * 后端访问层：只认「修仙 runtime」的响应信封 { code, data, message }。
 *
 * 红线：
 *  - 不在前端生成/持有 JWT。开发期由 Vite 代理（vite.config.ts）注入 Authorization 头，
 *    生产走同域鉴权网关。任何 token 都不进客户端代码。
 *  - 失败时把后端 message 原样抛出，调用方直接展示，不翻译、不吞掉。
 */

export interface ApiEnvelope<T> {
  code: number
  message: string
  data: T | null
}

export class ApiError extends Error {
  readonly status: number
  readonly code: number
  readonly kind: 'http' | 'business' | 'network' | 'auth'

  constructor(message: string, options: { status: number; code: number; kind: ApiError['kind'] }) {
    super(message)
    this.name = 'ApiError'
    this.status = options.status
    this.code = options.code
    this.kind = options.kind
  }
}

const BASE = '/api/xianxia'

// 玩家登录后持有的会话令牌（平台签发的 JWT，runtime 同样接受）。
// 只在内存 + sessionStorage 里，不落盘、不进打包产物。
let bearerToken: string | null = null

export function setBearerToken(token: string | null) {
  bearerToken = token
}

export function bearerTokenNow() {
  return bearerToken
}

function describe(status: number): string {
  if (status === 401) return 'Your session has expired. Please sign in again.'
  if (status === 403) return 'You do not have permission to do that.'
  if (status === 404) return 'This endpoint does not exist or has been retired.'
  if (status >= 500) return `Server error (HTTP ${status})`
  return `Request failed (HTTP ${status})`
}

export async function apiRequest<T>(path: string, init: RequestInit = {}, base = BASE): Promise<T> {
  let response: Response
  try {
    response = await fetch(base + path, {
      ...init,
      headers: {
        Accept: 'application/json',
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...(bearerToken ? { Authorization: `Bearer ${bearerToken}` } : {}),
        ...(init.headers ?? {}),
      },
    })
  } catch (error) {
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
  return envelope.data
}

export function apiGet<T>(path: string, base = BASE) {
  return apiRequest<T>(path, {}, base)
}

export function apiPost<T>(path: string, body?: unknown, base = BASE) {
  return apiRequest<T>(path, { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body) }, base)
}

export function apiPatch<T>(path: string, body?: unknown, base = BASE) {
  return apiRequest<T>(path, { method: 'PATCH', body: body === undefined ? undefined : JSON.stringify(body) }, base)
}

export function apiDelete<T>(path: string, body?: unknown, base = BASE) {
  return apiRequest<T>(path, { method: 'DELETE', body: body === undefined ? undefined : JSON.stringify(body) }, base)
}
