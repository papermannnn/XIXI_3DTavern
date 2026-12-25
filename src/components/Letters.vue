<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { t, locale } from '../data/i18n'
import type { SocialKind } from '../api/social'
import { mainAdventurerId } from '../data/tavern-store'
import {
  blockPeer, clearConversation, inboxBusy, inboxError, openConversation, readThrough, refreshInbox,
  reportPeerMessage, sendMessage, socialBlocked, socialBusy, socialConversation as thread, socialError,
  socialLimit, socialNotice, socialPaused, socialThreads, socialUnread,
} from '../data/social-store'

const props = defineProps<{ kind: 'inbox' | SocialKind; id: number; phrase?: string }>()
const emit = defineEmits<{ thread: [kind: SocialKind, id: number]; profile: [id: number] }>()
const draft = ref(props.phrase ?? '')
const reason = ref('')
const reporting = ref<number>()
const history = ref<HTMLElement>()
const input = ref<HTMLTextAreaElement>()
const length = computed(() => [...draft.value.trim()].length)
const busy = computed(() => socialPaused.value || socialBusy.value)
const canWrite = computed(() => thread.value?.can_send && !thread.value.blocked)
const date = computed(() => new Intl.DateTimeFormat(locale.value, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }))
function when(value: string) { return Number.isFinite(Date.parse(value)) ? date.value.format(new Date(value)) : '' }
function refresh() {
  if (props.kind === 'inbox') void refreshInbox()
  else void openConversation(props.kind, props.id)
}
function insert(phrase: string) {
  draft.value = [draft.value.trimEnd(), phrase].filter(Boolean).join(' ')
  void nextTick(() => input.value?.focus())
}
async function send() {
  const body = draft.value
  if (await sendMessage(body) && body === draft.value) draft.value = ''
}
function report(id?: number) { reporting.value = id; reason.value = '' }
async function submitReport() {
  if (reporting.value && await reportPeerMessage(reporting.value, reason.value)) report()
}
watch(() => thread.value?.messages.at(-1)?.id, () => {
  if (history.value) history.value.scrollTop = history.value.scrollHeight
}, { flush: 'post' })
onMounted(refresh)
onBeforeUnmount(clearConversation)
</script>

<template>
  <section class="letters" :aria-label="t('Letters')">
    <div class="heading">
      <div>
        <small>{{ kind === 'inbox' ? t('Paper cranes') : kind === 'party' ? t('Party letters') : t('Private letters') }}</small>
        <h2>{{ kind === 'inbox' ? t('Inbox') : thread?.name ?? t('Correspondence') }}</h2>
      </div>
      <button data-action="mail-refresh" :disabled="busy || (kind === 'inbox' && inboxBusy)" @click="refresh">{{ t('Refresh') }}</button>
    </div>
    <p v-if="socialPaused" role="status">{{ t('The post is paused. Reconnect to check your letters.') }}</p>
    <p v-if="socialError || (kind === 'inbox' && inboxError)" role="alert">{{ t(socialError || inboxError) }}</p>
    <p v-if="socialNotice" role="status">{{ t(socialNotice) }}</p>
    <template v-if="kind === 'inbox'">
      <p v-if="socialUnread">{{ socialUnread }} {{ t('unread') }}</p>
      <button v-for="row in socialThreads" :key="row.kind + row.id" class="thread" data-action="mail-thread"
        :data-kind="row.kind" :data-id="row.id" @click="emit('thread', row.kind, row.id)">
        <span>{{ row.name }}<small>{{ row.kind === 'party' ? t('Party') : t('Private') }} · {{ when(row.updated_at) }}</small></span>
        <strong v-if="row.unread">{{ row.unread }} {{ t('new') }}</strong><span aria-hidden="true">→</span>
      </button>
      <p v-if="!socialThreads.length && !inboxError && !socialPaused" class="quiet">
        {{ inboxBusy ? t('Checking the post…') : t('No letters yet. Visit a companion’s calling card to write your first.') }}
      </p>
      <details v-if="socialBlocked.length">
        <summary>{{ t('Blocked travellers ·') }} {{ socialBlocked.length }}</summary>
        <div v-for="peer in socialBlocked" :key="peer.id" class="heading">
          <span>{{ peer.name }}</span>
          <button data-action="mail-unblock" :data-id="peer.id" :disabled="busy" @click="blockPeer(peer.id, false)">{{ t('Unblock') }}</button>
        </div>
      </details>
    </template>
    <template v-else-if="thread">
      <div v-if="kind === 'direct'" class="actions">
        <button data-action="mail-profile" @click="emit('profile', id)">{{ t('Calling card →') }}</button>
        <button :data-action="thread.blocked ? 'mail-unblock' : 'mail-block'" :disabled="busy" @click="blockPeer(id, !thread.blocked)">
          {{ thread.blocked ? t('Unblock') : t('Block') }}
        </button>
      </div>
      <div ref="history" class="history" role="log" :aria-label="t('Letter history')" tabindex="0">
        <p v-if="!thread.messages.length" class="quiet">{{ kind === 'party' ? t('Leave a letter for your party.') : t('Leave a letter for your companion.') }}</p>
        <article v-for="m in thread.messages" :key="m.id" :class="{ mine: m.sender.id === mainAdventurerId }"
          data-action="mail-message" :data-sender-id="m.sender.id">
          <div class="heading">
            <span v-if="m.sender.id === mainAdventurerId">{{ t('You') }}</span>
            <button v-else class="name" @click="emit('profile', m.sender.id)">{{ m.sender.name }}</button>
            <time :datetime="m.created_at">{{ when(m.created_at) }}</time>
          </div>
          <p dir="auto">{{ m.body }}</p>
          <div v-if="m.sender.id !== mainAdventurerId" class="actions">
            <button v-if="canWrite" data-action="mail-reply" :disabled="busy" @click="insert('@' + m.sender.name + ' ')">{{ t('Reply') }}</button>
            <button data-action="mail-report" :disabled="busy" @click="report(m.id)">{{ t('Report') }}</button>
          </div>
          <small v-if="readThrough === m.id">{{ t('Read to here') }}</small>
        </article>
      </div>
      <form v-if="reporting" @submit.prevent="submitReport">
        <label>{{ t('Report this letter') }}<textarea v-model="reason" data-action="mail-reason" rows="2" :placeholder="t('Tell the keeper why…')" /></label>
        <div class="actions">
          <button type="button" :disabled="busy" @click="report()">{{ t('Cancel') }}</button>
          <button data-action="mail-report-submit" :disabled="busy || !reason.trim() || [...reason.trim()].length > 400">{{ t('Submit report') }}</button>
        </div>
      </form>
      <form v-else-if="canWrite" @submit.prevent="send">
        <div class="actions">
          <button type="button" data-action="mail-bow" :disabled="busy" @click="insert(t('I bow in greeting, fellow traveller.'))">{{ t('Bow') }}</button>
          <button type="button" data-action="mail-thanks" :disabled="busy" @click="insert(t('Thank you for travelling with me.'))">{{ t('Give thanks') }}</button>
        </div>
        <textarea ref="input" v-model="draft" data-action="mail-input" :aria-label="t('Write a letter')" rows="3"
          :placeholder="t('Write a letter…')" />
        <div class="heading">
          <span :class="{ excess: length > socialLimit }">{{ length }} / {{ socialLimit }}</span>
          <button type="submit" class="send" data-action="mail-send" :disabled="busy || !length || length > socialLimit">{{ t('Send letter →') }}</button>
        </div>
      </form>
      <p v-else>{{ thread.blocked ? t('You blocked this traveller. Unblock to exchange letters.') : t('You cannot send letters in this conversation.') }}</p>
    </template>
    <p v-else-if="socialBusy" role="status">{{ t('Opening letters…') }}</p>
  </section>
</template>

<style scoped>
.letters { width: 100%; max-width: 438px; color: #c5d4cf; overflow-wrap: anywhere; }
.heading, .thread, .actions { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.heading > div, .thread span { min-width: 0; }
h2 { margin: 2px 0 6px; font: normal 24px/1.2 Georgia, serif; color: #f3d59b; }
small, time { display: block; color: #abc5bb; font-size: 12px; }
.heading > div > small { color: #92ccb7; text-transform: uppercase; letter-spacing: .15em; font-size: 11px; }
button, summary { font: inherit; color: #e8cb94; background: none; border: 0; padding: 6px 4px; min-height: 40px; cursor: pointer; }
button:enabled:hover, summary:hover { color: #fff1d3; text-decoration: underline; }
button:disabled { opacity: .53; cursor: default; }
button:focus-visible, textarea:focus-visible, summary:focus-visible { outline: 1px solid #9bd6bd; outline-offset: 1px; }
.heading > button, time, .thread strong { flex-shrink: 0; }
.thread { width: 100%; border-bottom: 1px solid var(--ink-line); padding: 12px 4px; text-align: left; font-size: 17px; }
.thread strong { margin-left: auto; font-size: 13px; color: #a8e3c3; }
.actions { justify-content: flex-start; gap: 14px; font-size: 14px; flex-wrap: wrap; }
.actions button { color: #9ed4bd; }
.history { max-height: min(35dvh, 330px); overflow-y: auto; border-block: 1px solid var(--ink-line); scrollbar-width: thin; scrollbar-color: #a8845180 transparent; }
.quiet { text-align: center; margin: 0; padding: 24px 12px; color: #afc3bd; font-style: italic; }
article { padding: 8px 10px; border-bottom: 1px solid #a0c6ac25; background: #09181d5c; }
article:last-child { border: 0; }
article.mine { background: #48786729; }
article .heading { color: #9ed4bd; font-size: 14px; }
article p { margin: 4px 0; white-space: pre-wrap; color: #efe9d9; }
article button { min-height: 32px; padding: 0; font-size: 13px; }
article .name { color: #e8cb94; font-size: 15px; text-align: left; flex-shrink: 1; overflow-wrap: anywhere; }
article small { text-align: right; font-style: italic; }
form { margin-top: 8px; font-size: 14px; }
textarea { display: block; resize: vertical; width: 100%; margin: 3px 0 9px; padding: 9px; background: #09161999; border: 1px solid #b799637d; color: #f4ede0; font: 16px/1.4 Georgia, serif; }
textarea::placeholder { color: #a3afa9; }
.send { padding: 8px 18px; color: #f6d798; background: #513d2073; border: 1px solid #d8ab5a88; min-height: 44px; }
[role=alert], .excess { color: #ffb397; }
[role=status] { color: #a1d9c1; margin: 6px 0; }
@media (max-width: 480px) { .letters { width: 324px; max-width: 100%; } }
</style>
