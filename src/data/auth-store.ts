import { computed, ref } from 'vue'
import { ApiError, setBearerToken } from '../api/client'
import { t } from './i18n'
import {
  fetchRegistrationConfig,
  loginAccount,
  registerAccount,
  type AuthUser,
  type RegistrationConfig,
} from '../api/auth'

/**
 * 会话（登录 / 注册）。
 * 令牌只放在内存 + sessionStorage：刷新不掉线，关标签页即失效。
 */
const STORAGE_KEY = 'xianxia.session'

export interface Session {
  token: string
  user: AuthUser
}

function readStored(): Session | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Session
    return parsed?.token ? parsed : null
  } catch {
    return null
  }
}

export const session = ref<Session | null>(readStored())
if (session.value) setBearerToken(session.value.token)

export const guest = ref(false)
export const busy = ref(false)
export const authError = ref('')
function displayError(message: string) {
  const http = /^(Server error|Request failed) \(HTTP (\d+)\)$/.exec(message)
  if (http) return t(`${http[1]} (HTTP {status})`).replace('{status}', http[2])
  return t(message)
}
export const authErrorText = computed(() => displayError(authError.value))
export const regConfig = ref<RegistrationConfig | null>(null)
export const configError = ref('')
export const configErrorText = computed(() => displayError(configError.value))

export const isSignedIn = computed(() => session.value !== null)
export const displayName = computed(() => session.value?.user.display_name || session.value?.user.username || '')

export async function loadRegistrationConfig() {
  configError.value = ''
  try {
    regConfig.value = await fetchRegistrationConfig()
  } catch (error) {
    // 控制面不可达时不要挡住界面：默认按「开放注册」渲染，提交时再报真实错误
    regConfig.value = null
    configError.value = error instanceof Error ? error.message : String(error)
  }
}

function persist(next: Session) {
  session.value = next
  setBearerToken(next.token)
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(next))
  } catch {
    // 隐私模式下 sessionStorage 可能不可用，内存里仍然有效
  }
}

export async function signIn(username: string, password: string): Promise<boolean> {
  if (busy.value) return false
  busy.value = true
  authError.value = ''
  try {
    const result = await loginAccount({ username, password })
    persist({ token: result.token, user: result.user })
    guest.value = false
    return true
  } catch (error) {
    authError.value = error instanceof Error ? error.message : String(error)
    return false
  } finally {
    busy.value = false
  }
}

export async function signUp(payload: {
  username: string
  password: string
  displayName: string
  inviteCode: string
}): Promise<boolean> {
  if (busy.value) return false
  busy.value = true
  authError.value = ''
  try {
    const result = await registerAccount({
      username: payload.username,
      password: payload.password,
      display_name: payload.displayName || undefined,
      invite_code: payload.inviteCode || undefined,
    })
    persist({ token: result.token, user: result.user })
    guest.value = false
    return true
  } catch (error) {
    authError.value = error instanceof Error ? error.message : String(error)
    return false
  } finally {
    busy.value = false
  }
}

export function signOut() {
  session.value = null
  setBearerToken(null)
  guest.value = false
  try {
    sessionStorage.removeItem(STORAGE_KEY)
  } catch {
    // ignore
  }
}

export function continueAsGuest() {
  guest.value = true
  authError.value = ''
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError
}
