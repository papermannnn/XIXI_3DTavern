import { getCurrentScope, onScopeDispose, reactive, watch } from 'vue'
import musicUrl from '../audio/lanterns.mp3'
import maraLamp from '../audio/voice/mara-lamp.mp3'
import maraBell from '../audio/voice/mara-bell.mp3'
import maraBrother from '../audio/voice/mara-brother.mp3'
import linVoice from '../audio/voice/lin.mp3'
import shenVoice from '../audio/voice/shen.mp3'
import maraChildhood from '../audio/voice/mara-childhood.mp3'
import maraReply from '../audio/voice/mara-reply.mp3'
import brotherVoice from '../audio/voice/brother.mp3'
import maraBridge from '../audio/voice/mara-bridge.mp3'
import maraVerse from '../audio/voice/mara-verse.mp3'
import maraMarket from '../audio/voice/mara-market.mp3'

export type VoiceId =
  | 'mara-lamp' | 'mara-bell' | 'mara-brother' | 'lin' | 'shen'
  | 'mara-childhood' | 'mara-reply' | 'brother' | 'mara-bridge' | 'mara-verse' | 'mara-market'

export type VoiceOwner = 'mara' | 'returner' | 'brother'

// Which model speaks a clip. 3D mouth routing reads this table, never the shape of a voice id.
export const VOICE_OWNER: Record<VoiceId, VoiceOwner> = {
  'mara-lamp': 'mara',
  'mara-bell': 'mara',
  'mara-brother': 'mara',
  lin: 'returner',
  shen: 'returner',
  'mara-childhood': 'mara',
  'mara-reply': 'mara',
  brother: 'brother',
  'mara-bridge': 'mara',
  'mara-verse': 'mara',
  'mara-market': 'mara',
}

const VOICE_SRC: Record<VoiceId, string> = {
  'mara-lamp': maraLamp, 'mara-bell': maraBell, 'mara-brother': maraBrother, lin: linVoice, shen: shenVoice,
  'mara-childhood': maraChildhood, 'mara-reply': maraReply, brother: brotherVoice,
  'mara-bridge': maraBridge, 'mara-verse': maraVerse, 'mara-market': maraMarket,
}


const KEY = 'xianxia.audio.v1'
const defaults = { music: true, voice: true, musicVolume: 0.55, voiceVolume: 1 }
function loadSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}')
    const settings = { ...defaults }
    for (const k of ['music', 'voice'] as const) {
      if (typeof saved[k] === 'boolean') settings[k] = saved[k]
    }
    for (const k of ['musicVolume', 'voiceVolume'] as const) {
      if (Number.isFinite(saved[k])) settings[k] = Math.max(0, Math.min(1, saved[k]))
    }
    return settings
  } catch { return { ...defaults } }
}

export const audio = reactive(loadSettings())
const voiceOn = () => audio.voice && audio.voiceVolume > 0
let music: HTMLAudioElement | undefined
let context: AudioContext | undefined
let musicGain: GainNode | undefined
let voiceGain: GainNode | undefined
let current: VoiceId | null = null
let analyser: AnalyserNode | undefined
const samples = new Float32Array(2048)

// Decoded clips are shared by every replay: one fetch/decode per voice id per session.
const decoded = new Map<VoiceId, AudioBuffer>()
// Unfinished AudioBufferSourceNodes. Starts at 1 per clip, drops to 0 on stop, end or release.
let voices = 0
// A cue list is still being read even during the 350 ms gap between its clips.
// Music stays ducked across those gaps; otherwise it pumps back up between sentences.
let sequence = false

export function currentVoice(): VoiceId | null { return current }
export function currentOwner(): VoiceOwner | null { return current ? VOICE_OWNER[current] : null }

// Stream the long loop rather than retaining a decoded stereo track on mobile.
function mix() {
  if (!music) return
  const speaking = Boolean(current) || sequence
  const level = audio.music ? audio.musicVolume * (speaking ? 0.4 : 1) : 0
  if (context && musicGain && voiceGain) {
    musicGain.gain.setTargetAtTime(level, context.currentTime, speaking ? 0.04 : 0.18)
    voiceGain.gain.value = audio.voiceVolume
  } else music.volume = level
  if (level === 0) music.pause()
  else if (music.paused && !document.hidden) void music.play().catch(() => { /* retry on interaction */ })
}

watch(audio, () => {
  try { localStorage.setItem(KEY, JSON.stringify(audio)) } catch { /* session-only settings */ }
  mix()
})

function unlock() {
  if (document.hidden) return
  if (!music) {
    music = new Audio(musicUrl)
    music.loop = true
    music.preload = 'none'
    if (window.AudioContext) {
      context = new AudioContext()
      musicGain = context.createGain()
      context.createMediaElementSource(music).connect(musicGain).connect(context.destination)
      voiceGain = context.createGain()
      analyser = context.createAnalyser()
      analyser.fftSize = samples.length
      analyser.connect(voiceGain).connect(context.destination)
    }
  }
  if (context && context.state !== 'running') void context.resume().catch(() => {})
  if (music.paused) mix()
}

// A restored guest session can bypass the gate. Listen for the first real interaction.
export function mountAudio() {
  const events = ['click', 'keydown', 'pointerup']
  function visibility() {
    if (document.hidden) {
      music?.pause()
      void context?.suspend().catch(() => {})
    } else if (music) unlock()
  }
  for (const event of events) window.addEventListener(event, unlock, true)
  document.addEventListener('visibilitychange', visibility)
  return () => {
    for (const event of events) window.removeEventListener(event, unlock, true)
    document.removeEventListener('visibilitychange', visibility)
    music?.pause()
    music = undefined
    void context?.close().catch(() => {})
    context = musicGain = voiceGain = analyser = undefined
  }
}

// Sample only the voice bus. Silence, suspension and actual playback completion close the mouth.
export function speechLevel(owner?: VoiceOwner): number {
  if (!current || !voiceOn() || document.hidden || !analyser || context?.state !== 'running') return 0
  // Two people can share the scene: only the owner of the clip that is playing may open their mouth.
  if (owner && VOICE_OWNER[current] !== owner) return 0
  analyser.getFloatTimeDomainData(samples)
  let energy = 0
  for (let i = 0; i < samples.length; i++) energy += samples[i] ** 2
  const rms = Math.sqrt(energy / samples.length)
  return Math.min(1, Math.sqrt(Math.max(0, rms - 0.008) * 4))
}

// Each page owns its playback. Cancel both a loading clip and a pending follow-up on navigation.
export function useStoryVoice(cues: () => VoiceId[]) {
  let halt: (() => void) | undefined
  // A page can be torn down mid-line (the second-night dialog is v-if), so teardown silences it too.
  // Vue may already have run the watcher cleanup by then; every path below is safe to repeat.
  if (getCurrentScope()) onScopeDispose(() => halt?.())

  watch(() => voiceOn() ? cues() : [], (ids, _, cleanup) => {
    if (!ids.length) { halt = undefined; sequence = false; mix(); return }
    const controller = new AbortController()
    const { signal } = controller
    let source: AudioBufferSourceNode | undefined
    let gap: number | undefined
    function release() {
      if (!source) return
      const node = source
      source = undefined
      node.onended = null
      try { node.stop() } catch { /* the node may already have reached its end */ }
      node.disconnect()
      voices = Math.max(0, voices - 1)
      current = null
      mix()
    }
    halt = () => {
      controller.abort()
      window.clearTimeout(gap)
      gap = undefined
      release()
      sequence = false
      mix()
    }
    cleanup(halt)
    async function play(index: number) {
      const id = ids[index]
      const ctx = context
      if (!ctx || !id || signal.aborted) return
      try {
        let buffer = decoded.get(id)
        if (!buffer) {
          const response = await fetch(VOICE_SRC[id], { signal })
          if (!response.ok) throw new Error('Missing voice: ' + id)
          const data = await response.arrayBuffer()
          if (signal.aborted) return
          buffer = await ctx.decodeAudioData(data)
          // A cancelled load must never leave a half-decoded clip in the cache.
          if (signal.aborted) return
          decoded.set(id, buffer)
        }
        if (signal.aborted || !analyser) return
        const node = ctx.createBufferSource()
        node.buffer = buffer
        node.connect(analyser)
        node.onended = () => {
          release()
          if (ids[index + 1]) gap = window.setTimeout(() => void play(index + 1), 350)
          else { sequence = false; mix() }
        }
        voices += 1
        sequence = true
        source = node
        node.start()
        current = id
        mix()
      } catch {
        // Keep subtitles and navigation available if an individual clip fails.
        release()
        if (!signal.aborted && ids[index + 1]) void play(index + 1)
        else { sequence = false; mix() }
      }
    }
    void play(0)
  }, { immediate: true })
}

if (import.meta.env.DEV) {
  Object.assign(window, { __tavernAudio: {
    state: () => ({ ...audio, playing: current, paused: music?.paused ?? true,
      level: musicGain?.gain.value ?? music?.volume ?? 0, loop: music?.loop,
      position: music?.currentTime ?? 0, mouth: speechLevel(), context: context?.state,
      owner: currentOwner(), voices }),
  } })
}
