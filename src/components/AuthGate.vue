<script setup lang="ts">
import { computed, ref } from 'vue'
import { firstNight } from '../data/first-night'
import { t } from '../data/i18n'
import {
  authError,
  authErrorText,
  busy,
  configErrorText,
  continueAsGuest,
  guest,
  loadRegistrationConfig,
  regConfig,
  signIn,
  signUp,
} from '../data/auth-store'

defineProps<{ wayfarer?: boolean }>()
const emit = defineEmits<{ entered: [] }>()

type GateMode = 'intro' | 'signin' | 'signup'
const mode = ref<GateMode>(guest.value ? 'signin' : 'intro')
const username = ref('')
const password = ref('')
const displayName = ref('')
const inviteCode = ref('')
const localError = ref('')

const registrationOpen = computed(() => regConfig.value?.registration_open !== false)
const inviteRequired = computed(() => regConfig.value?.invite_required === true)
const inviteOptional = computed(() => regConfig.value?.invite_optional === true)

function open(next: GateMode) {
  if (busy.value) return
  if (next === 'signup' && !regConfig.value) void loadRegistrationConfig()
  mode.value = next
  localError.value = ''
  authError.value = ''
}

async function submit() {
  localError.value = ''
  if (!username.value.trim() || !password.value) {
    localError.value = 'Username and password are required.'
    return
  }
  if (mode.value === 'signup') {
    if (password.value.length < 6) {
      localError.value = 'Password must be at least 6 characters.'
      return
    }
    if (inviteRequired.value && !inviteCode.value.trim()) {
      localError.value = 'This server requires an invite code to register.'
      return
    }
    const ok = await signUp({
      username: username.value.trim(),
      password: password.value,
      displayName: displayName.value.trim(),
      inviteCode: inviteCode.value.trim(),
    })
    if (ok) emit('entered')
    return
  }
  const ok = await signIn(username.value.trim(), password.value)
  if (ok) emit('entered')
}

function stepInside() {
  if (busy.value) return
  continueAsGuest()
  emit('entered')
}
</script>

<template>
  <section class="gate" :class="{ 'gate--form': mode !== 'intro' }">
    <div class="gate-veil" />

    <div v-if="mode === 'intro'" class="poster">
      <p class="eyebrow">{{ t('A tale at the edge of the mountains') }}</p>
      <h1>{{ t('XIANXIA') }}<br />{{ t('TAVERN') }}</h1>
      <p class="promise">{{ t('Keep the lamps lit. Send an adventurer through the door. Listen for what returns.') }}</p>
      <div class="poster-actions">
        <button class="primary" data-action="step-inside" @click="stepInside">{{ firstNight.seen ? t('Return to the hall') : t('Step inside — begin your first night') }}</button>
        <button class="quiet" @click="open('signin')">{{ t('I already keep a tavern · Sign in') }}</button>
        <button class="quiet" data-action="open-signup" @click="open('signup')">{{ t('New here? Create an account') }}</button>
      </div>
      <p class="small">{{ firstNight.seen ? t('Replay the first night from the Hall menu.') : t('Play the opening story as a guest. No account needed.') }}</p>
    </div>

    <div v-else class="sheet">
      <button v-if="wayfarer" class="back" @click="stepInside">← {{ t('Back to the keeper') }}</button>
      <button v-else class="back" @click="open('intro')">← {{ t('Back') }}</button>
      <h2>{{ mode === 'signin' ? t('Sign in') : t('Create account') }}</h2>
      <p v-if="wayfarer" class="sheet-note">{{ t('Your adventurer and Journal are tied to your account. Sign in to return to the Market.') }}</p>
      <p v-else class="sheet-note">{{ mode === 'signin' ? t('Return to your hall and Fieldbook.') : t('One more step: name your adventurer, choose a personality, a starter skill, and two items before entering the hall.') }}</p>

      <form @submit.prevent="submit">
        <label>
          <span>{{ t('Username') }}</span>
          <input v-model="username" autocomplete="username" spellcheck="false" :placeholder="t('your name')" />
        </label>
        <label>
          <span>{{ t('Password') }}</span>
          <input v-model="password" type="password" :autocomplete="mode === 'signup' ? 'new-password' : 'current-password'" placeholder="••••••" />
        </label>
        <template v-if="mode === 'signup'">
          <label>
            <span>{{ t('Display name') }} <em>{{ t('optional') }}</em></span>
            <input v-model="displayName" data-action="signup-display-name" :placeholder="t('how others see you')" />
          </label>
          <label v-if="inviteRequired || inviteOptional">
            <span>{{ t('Invite code') }} <em>{{ inviteRequired ? t('required') : t('optional') }}</em></span>
            <input v-model="inviteCode" placeholder="INVITE-XXXX" />
          </label>
        </template>

        <p v-if="localError" class="error">{{ t(localError) }}</p>
        <p v-else-if="authErrorText" class="error">{{ authErrorText }}</p>
        <p v-else-if="mode === 'signup' && !registrationOpen" class="note">
          {{ t('Registration is closed on this server. You can still sign in, or step inside as a guest.') }}
        </p>

        <button class="primary" type="submit" :disabled="busy || (mode === 'signup' && !registrationOpen)">
          {{ busy ? t('Working…') : mode === 'signin' ? t('Enter the tavern') : t('Create account → shape an adventurer') }}
        </button>
      </form>

      <footer class="sheet-foot">
        <button v-if="mode === 'signin'" class="link" @click="open('signup')">{{ t('New here? Create an account') }}</button>
        <button v-else class="link" @click="open('signin')">{{ t('Already keep a tavern? Sign in') }}</button>
        <button class="link" @click="stepInside">{{ t('Continue without an account') }}</button>
      </footer>
      <p v-if="configErrorText" class="note dim">{{ t('Authentication service unreachable:') }} {{ configErrorText }}</p>
    </div>
  </section>
</template>

<style scoped>
.gate {
  position: fixed;
  inset: 0;
  z-index: 30;
  overflow: hidden;
  background: linear-gradient(100deg, rgba(5, 8, 10, 0.97) 0%, rgba(5, 8, 10, 0.9) 32%, rgba(5, 8, 10, 0.42) 66%, rgba(5, 8, 10, 0.14) 100%);
}

.gate-veil {
  position: absolute;
  inset: 0;
  pointer-events: none;
  background:
    radial-gradient(ellipse at 28% 42%, rgba(216, 171, 90, 0.13), transparent 55%),
    linear-gradient(to bottom, rgba(5, 8, 10, 0.5), transparent 30%, transparent 68%, rgba(5, 8, 10, 0.72));
}

.poster {
  position: relative;
  display: flex;
  flex-direction: column;
  justify-content: center;
  width: min(760px, 84vw);
  height: 100%;
  padding: 8vh 0 8vh 8vw;
}

.eyebrow {
  margin: 0 0 18px;
  font-size: 11px;
  letter-spacing: 0.34em;
  text-transform: uppercase;
  color: var(--ink-gold);
}

h1 {
  margin: 0;
  font-family: 'Palatino Linotype', 'Book Antiqua', Palatino, Georgia, 'Songti SC', serif;
  font-size: clamp(3.2rem, 7.6vw, 7.2rem);
  font-weight: 500;
  line-height: 0.92;
  letter-spacing: 0.09em;
  color: var(--ink-paper);
  text-shadow: 0 24px 60px rgba(0, 0, 0, 0.68);
}

.promise {
  max-width: 34ch;
  margin: 26px 0 34px;
  font-size: clamp(1rem, 1.35vw, 1.24rem);
  line-height: 1.8;
  color: rgba(232, 226, 212, 0.86);
  text-shadow: 0 8px 26px rgba(0, 0, 0, 0.7);
}

.poster-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 14px;
}

.primary {
  padding: 12px 22px;
  border: 1px solid rgba(216, 171, 90, 0.68);
  border-radius: 999px;
  background: linear-gradient(180deg, rgba(216, 171, 90, 0.24), rgba(216, 171, 90, 0.12));
  color: #f3e3bd;
  font-size: 13px;
  letter-spacing: 0.08em;
  box-shadow: 0 12px 36px rgba(216, 171, 90, 0.14);
}

.primary:disabled { opacity: 0.5; }

.quiet {
  padding: 12px 6px;
  border: 0;
  background: transparent;
  color: rgba(232, 226, 212, 0.72);
  font-size: 12.5px;
  letter-spacing: 0.05em;
  text-decoration: underline;
  text-decoration-color: rgba(216, 171, 90, 0.4);
  text-underline-offset: 5px;
}

.small {
  margin: 26px 0 0;
  max-width: 40ch;
  font-size: 11.5px;
  line-height: 1.7;
  color: rgba(143, 160, 168, 0.82);
}

.gate--form { overflow-y: auto; }
.sheet {
  position: relative;
  display: flex;
  flex-direction: column;
  justify-content: center;
  width: min(400px, calc(100vw - 40px));
  min-height: 100%;
  padding: 8vh 0;
  margin-left: 8vw;
}

.back {
  align-self: flex-start;
  margin-bottom: 24px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--ink-muted);
  font-size: 12px;
  letter-spacing: 0.06em;
}

.sheet h2 {
  margin: 0;
  font-size: 26px;
  font-weight: 500;
  letter-spacing: 0.1em;
}

.sheet-note {
  margin: 10px 0 22px;
  font-size: 12px;
  line-height: 1.7;
  color: var(--ink-muted);
}

form { display: grid; gap: 12px; }
label { display: grid; gap: 5px; }
label span { font-size: 10.5px; letter-spacing: 0.16em; color: var(--ink-muted); text-transform: uppercase; }
label em { font-style: normal; text-transform: none; letter-spacing: 0; color: rgba(143, 160, 168, 0.7); }
input {
  width: 100%;
  padding: 10px 12px;
  border: 1px solid rgba(143, 160, 168, 0.24);
  border-radius: 4px;
  background: rgba(6, 10, 12, 0.72);
  color: var(--ink-paper);
  font-size: 13px;
  font-family: inherit;
  outline: none;
}
input:focus { border-color: rgba(216, 171, 90, 0.62); }

.error { margin: 0; padding: 8px 10px; border-left: 2px solid rgba(192, 86, 63, 0.8); color: #f0b8a8; font-size: 12px; }
.note { margin: 0; font-size: 11px; color: var(--ink-muted); line-height: 1.6; }
.note.dim { margin-top: 12px; opacity: 0.7; }

.sheet-foot {
  display: grid;
  gap: 10px;
  margin-top: 20px;
  padding-top: 16px;
  border-top: 1px solid rgba(143, 160, 168, 0.14);
}

.sheet-foot .link {
  justify-self: start;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--ink-jade);
  font-size: 12px;
}

@media (max-width: 720px) {
  .gate { background: linear-gradient(180deg, rgba(5, 8, 10, 0.88) 0%, rgba(5, 8, 10, 0.92) 44%, rgba(5, 8, 10, 0.97) 100%); }
  .poster { width: auto; justify-content: flex-end; padding: 10vh 24px 12vh; }
  h1 { font-size: clamp(2.6rem, 15vw, 4.4rem); }
  .promise { margin: 20px 0 26px; }
  .sheet { width: auto; margin: 0; padding: 8vh 24px; }
}
</style>
