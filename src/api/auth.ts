import { apiGet, apiPost } from './client'

/**
 * 平台账号接口（控制面 /api/auth，修仙 runtime 之外）。
 * 注册/登录返回 { token, user }，token 同时被 runtime 的 login_required 接受。
 */
export interface AuthUser {
  id: number
  username: string
  display_name: string | null
  account_level?: number
  [key: string]: unknown
}

export interface AuthResult {
  token: string
  user: AuthUser
}

export interface RegistrationConfig {
  registration_mode: string
  registration_open: boolean
  invite_required: boolean
  invite_optional: boolean
  default_account_level: number
}

const AUTH_BASE = '/api'

export function fetchRegistrationConfig() {
  return apiGet<RegistrationConfig>('/auth/registration-config', AUTH_BASE)
}

export function registerAccount(payload: {
  username: string
  password: string
  display_name?: string
  invite_code?: string
}) {
  return apiPost<AuthResult>('/auth/register', payload, AUTH_BASE)
}

export function loginAccount(payload: { username: string; password: string }) {
  return apiPost<AuthResult>('/auth/login', payload, AUTH_BASE)
}

export function fetchMe() {
  return apiGet<AuthUser>('/auth/me', AUTH_BASE)
}
