import puppeteer from "puppeteer-core"
import { mkdir, writeFile } from "node:fs/promises"

const sleep = ms => new Promise(resolve => setTimeout(resolve, Math.max(0, ms)))
const TEST_URL = process.env.AUDIO_TEST_URL ?? "http://127.0.0.1:5358/"
const EVIDENCE = "doc/evidence"
const REPORT_FILE = EVIDENCE + "/audio-e2e.json"
const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe"
const VERBOSE = process.env.AUDIO_TEST_VERBOSE === "1"
const FIRST_STORE = "xianxia.first-night.v1"
const SECOND_STORE = "xianxia.second-night.v1"
const AUDIO_STORE = "xianxia.audio.v1"

const errors = []
const failures = []
const checkpoints = {}
const round = value => Math.round(value * 1000) / 1000
let checksRun = 0
let checksPassed = 0

function check(condition, label, detail) {
  checksRun += 1
  if (condition) checksPassed += 1
  if (!condition) {
    const shown = detail === undefined ? label : label + " :: " + JSON.stringify(detail)
    failures.push({ label, detail: detail === undefined ? null : detail })
    errors.push("assert: " + shown)
  }
  return Boolean(condition)
}

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  args: ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--hide-scrollbars"],
})
const page = await browser.newPage()
await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 })
page.on("pageerror", error => errors.push("pageerror: " + error.message))
page.on("console", message => { if (message.type() === "error") errors.push("console: " + message.text()) })

const observe = () => page.evaluate(() => {
  const audio = window.__tavernAudio?.state?.() ?? null
  const first = document.querySelector("[data-first-night-stage]")
  const second = document.querySelector("[data-second-night]")
  const mouth = window.__tavernMouth
  return {
    music: audio?.music ?? null,
    voice: audio?.voice ?? null,
    musicVolume: audio?.musicVolume ?? null,
    voiceVolume: audio?.voiceVolume ?? null,
    playing: audio?.playing ?? null,
    paused: audio?.paused ?? null,
    level: audio?.level ?? null,
    position: audio?.position ?? null,
    mouth: audio?.mouth ?? 0,
    owner: audio?.owner ?? null,
    voices: audio?.voices ?? null,
    context: audio?.context ?? null,
    firstStage: first ? first.getAttribute("data-first-night-stage") : null,
    secondStage: second ? second.getAttribute("data-second-night-stage") : null,
    ending: second ? second.getAttribute("data-ending") : null,
    sourceChoice: second ? second.getAttribute("data-source-choice") : null,
    mouth3d: mouth ? { mara: mouth.mara ?? 0, returner: mouth.returner ?? 0, stage: mouth.stage ?? null } : null,
  }
})
const state = () => observe()

async function waitFor(probe, label, timeout = 30000) {
  const started = Date.now()
  while (Date.now() - started < timeout) {
    try { const value = await probe(); if (value) return value } catch { /* transient DOM or reload state */ }
    await sleep(50)
  }
  let snapshot = null
  try { snapshot = await state() } catch (error) { snapshot = String(error) }
  throw new Error("timeout(" + timeout + "ms): " + label + "; last state " + JSON.stringify(snapshot))
}

const actionSelector = action => "[data-action=" + action + "]"
const secondSelector = action => "dialog[data-second-night] [data-action=" + action + "]"
const firstStageIs = stage => page.evaluate(wanted => document.querySelector("[data-first-night-stage]")?.getAttribute("data-first-night-stage") === wanted, stage)
const secondStageIs = stage => page.evaluate(wanted => document.querySelector("[data-second-night]")?.getAttribute("data-second-night-stage") === wanted, stage)
const waitFirstStage = (stage, timeout = 30000) => waitFor(() => firstStageIs(stage), "first-night stage " + stage, timeout)
const waitSecondStage = (stage, timeout = 45000) => waitFor(() => secondStageIs(stage), "second-night stage " + stage, timeout)
const firstStageGone = (timeout = 12000) => waitFor(() => page.evaluate(() => !document.querySelector("[data-first-night-stage]")), "first-night overlay closed", timeout)
const waitVoice = (voice, timeout = 15000) => waitFor(async () => (await state()).playing === voice, "voice " + voice, timeout)
const waitSilent = (timeout = 9000) => waitFor(async () => { const snapshot = await state(); return snapshot.playing === null && snapshot.voices === 0 }, "silent (playing null, voices 0)", timeout)
const waitSceneSettled = (timeout = 30000) => waitFor(() => page.evaluate(() => !document.querySelector(".scene-fade")?.classList.contains("on")), "scene fade finished", timeout)
const menuSoundSelector = action => ".hall-menu [data-action=" + action + "]"

async function tap(selector, label = selector) {
  await waitFor(() => page.evaluate(wanted => {
    const element = document.querySelector(wanted)
    if (!element) return false
    const rect = element.getBoundingClientRect()
    return rect.width > 0 && rect.height > 0
  }, selector), "clickable " + label, 20000)
  try {
    await page.click(selector)
  } catch (error) {
    checkpoints.domClickFallbacks = checkpoints.domClickFallbacks ?? []
    checkpoints.domClickFallbacks.push({ selector, reason: error.message })
    await page.$eval(selector, element => element.click())
  }
}

const readStore = key => page.evaluate(storageKey => {
  try { const raw = localStorage.getItem(storageKey); return raw ? JSON.parse(raw) : null } catch { return null }
}, key)

async function samplerStart(interval = 16) {
  await page.evaluate(ms => {
    const record = { samples: [], timer: 0 }
    const sample = () => {
      const audio = window.__tavernAudio?.state?.() ?? null
      const mouth = window.__tavernMouth ?? null
      record.samples.push({
        playing: audio?.playing ?? null,
        owner: audio?.owner ?? null,
        voices: audio?.voices ?? null,
        mouth: audio?.mouth ?? 0,
        mara: mouth ? mouth.mara ?? 0 : null,
        returner: mouth ? mouth.returner ?? 0 : null,
      })
      if (record.samples.length > 8000) record.samples.splice(0, 2000)
    }
    sample()
    record.timer = setInterval(sample, ms)
    window.__audioProbe = record
  }, interval)
}

async function samplerStop() {
  return page.evaluate(() => {
    const record = window.__audioProbe
    if (!record) return { samples: [] }
    clearInterval(record.timer)
    record.timer = 0
    return { samples: record.samples.slice() }
  })
}
const samplerLength = () => page.evaluate(() => window.__audioProbe?.samples.length ?? 0)
const samplerSnapshot = from => page.evaluate(start => (window.__audioProbe?.samples ?? []).slice(start), from)

function analyze(samples) {
  const ordered = []
  let voicesPeak = 0
  let mouthPeak = 0
  let maraPeak = 0
  let returnerPeak = 0
  let overlapSamples = 0
  let silentSamples = 0
  let last = null
  for (const sample of samples) {
    if (sample.playing && ordered[ordered.length - 1] !== sample.playing) ordered.push(sample.playing)
    if (typeof sample.voices === "number") {
      voicesPeak = Math.max(voicesPeak, sample.voices)
      if (sample.voices > 1) overlapSamples += 1
    }
    mouthPeak = Math.max(mouthPeak, sample.mouth ?? 0)
    if (typeof sample.mara === "number") maraPeak = Math.max(maraPeak, sample.mara)
    if (typeof sample.returner === "number") returnerPeak = Math.max(returnerPeak, sample.returner)
    if (!sample.playing) silentSamples += 1
    last = sample
  }
  const spoken = samples.filter(sample => sample.playing)
  const playingOwnerPairs = [...new Set(spoken.map(sample => sample.playing + "=" + (sample.owner ?? "?")))]
  return {
    ordered,
    firstPlaying: spoken.length ? spoken[0].playing : null,
    lastPlaying: spoken.length ? spoken[spoken.length - 1].playing : null,
    voicesPeak,
    overlapSamples,
    mouthPeak,
    maraPeak,
    returnerPeak,
    silentSamples,
    playingOwnerPairs,
    samples: samples.length,
    last,
  }
}

const summarize = stats => ({
  ordered: stats.ordered.join(">"),
  firstPlaying: stats.firstPlaying,
  lastPlaying: stats.lastPlaying,
  voicesPeak: stats.voicesPeak,
  overlapSamples: stats.overlapSamples,
  mouthPeak: round(stats.mouthPeak),
  maraPeak: round(stats.maraPeak),
  returnerPeak: round(stats.returnerPeak),
  playingOwnerPairs: stats.playingOwnerPairs,
  samples: stats.samples,
  last: stats.last,
})

async function screenshot(file) {
  const started = Date.now()
  await page.screenshot({ path: EVIDENCE + "/" + file })
  checkpoints.screenshotMs = checkpoints.screenshotMs ?? {}
  checkpoints.screenshotMs[file] = Date.now() - started
  return EVIDENCE + "/" + file
}

async function ensureHall() {
  await waitFor(() => page.evaluate(() => Boolean(document.querySelector("[data-action=step-inside]")) || Boolean(document.querySelector("[data-action=toggle-hall-menu]"))), "gate or hall ready", 45000)
  if (await page.evaluate(() => Boolean(document.querySelector("[data-action=step-inside]")))) {
    await tap(actionSelector("step-inside"), "gate step-inside")
    await waitFor(() => page.evaluate(() => Boolean(document.querySelector("[data-action=toggle-hall-menu]"))), "hall ui after entering", 45000)
  }
  if (await page.evaluate(() => Boolean(document.querySelector("[data-first-night-stage]")))) {
    await page.$eval(actionSelector("skip-first-night"), element => element.click()).catch(() => {})
    await waitFor(() => page.evaluate(() => !document.querySelector("[data-first-night-stage]")), "first-night overlay closed by skip", 8000).catch(() => {})
    await sleep(450)
  }
  if (await page.evaluate(() => Boolean(document.querySelector("[data-second-night]")))) {
    const closeSelector = await page.evaluate(() => document.querySelector("[data-action=second-night-close]") ? "[data-action=second-night-close]" : "[data-action=second-night-skip]")
    await page.$eval(closeSelector, element => element.click()).catch(() => {})
    await waitFor(() => page.evaluate(() => !document.querySelector("[data-second-night]")), "second-night dialog closed", 8000).catch(() => {})
    await sleep(450)
  }
  await page.evaluate(() => document.querySelectorAll("dialog.mix[open]").forEach(dialog => dialog.close()))
  if (!(await page.evaluate(() => Boolean(document.querySelector(".hall-menu"))))) {
    await page.$eval(actionSelector("toggle-hall-menu"), element => element.click())
    await waitFor(() => page.evaluate(() => Boolean(document.querySelector(".hall-menu"))), "hall menu open", 8000)
  }
  if (await page.evaluate(() => Boolean(document.querySelector(".scene-fade")?.classList.contains("on")))) await waitSceneSettled().catch(() => {})
}

async function traceLeaving(started, timeout = 12000, gap = 120) {
  const trace = []
  while (Date.now() - started < timeout) {
    const snapshot = await state()
    const night = await page.evaluate(() => { const element = document.querySelector(".night"); return element ? { count: document.querySelectorAll(".night").length, className: element.className } : null })
    trace.push({ ms: Date.now() - started, firstStage: snapshot.firstStage, playing: snapshot.playing, voices: snapshot.voices, mouth3dStage: snapshot.mouth3d?.stage ?? null, night })
    if (!snapshot.firstStage) return trace
    await sleep(gap)
  }
  return trace
}

async function phaseFirstNightLin() {
  await page.goto(TEST_URL, { waitUntil: "domcontentloaded", timeout: 60000 })
  await page.waitForSelector(actionSelector("step-inside"), { timeout: 45000 })
  const boot = await state()
  checkpoints.boot = boot
  check(boot.playing === null && boot.paused === true, "before the first gesture there is no voice and music is paused", { playing: boot.playing, paused: boot.paused })
  await tap(actionSelector("step-inside"), "step inside")
  await waitFirstStage("arrival", 45000)
  const arrival = await waitFor(async () => { const snapshot = await state(); return snapshot.context === "running" && snapshot.paused === false ? snapshot : false }, "music running after the first gesture", 12000)
  check(arrival.music === true, "music preference is on at arrival", arrival.music)
  check((arrival.level ?? 0) > 0.05, "music gain is audible at arrival", arrival.level)
  const firstPosition = arrival.position
  let advanced = null
  try { advanced = await waitFor(async () => { const snapshot = await state(); return snapshot.position > firstPosition + 0.02 ? snapshot : false }, "music position advances after the gesture", 15000) } catch (error) { checkpoints.musicAdvanceError = error.message }
  check(advanced !== null, "music position advances after the gesture", { firstPosition, later: advanced ? advanced.position : null })
  checkpoints.arrival = { state: arrival, advancedPosition: advanced ? advanced.position : null }
  await screenshot("audio-first-arrival.png")
  await tap(actionSelector("sit-with-mara"), "sit with mara")
  await waitFirstStage("hearing", 15000)
  await waitVoice("mara-lamp", 15000)
  const hearing = await state()
  check(hearing.owner === "mara", "hearing line owner is mara", hearing.owner)
  check(hearing.voices === 1, "hearing runs exactly one live source", hearing.voices)
  check(hearing.mouth3d !== null, "__tavernMouth exists while the first-night scene is visible", hearing.mouth3d)
  await samplerStart(16)
  const mouthReady = await waitFor(() => page.evaluate(() => (window.__tavernMouth?.mara ?? 0) > 0.03), "mara 3D mouth opens", 8000).then(() => true).catch(() => false)
  const hearingShot = await screenshot("audio-first-hearing.png")
  const hearingStats = analyze((await samplerStop()).samples)
  check(mouthReady, "__tavernMouth.mara crossed 0.03 while mara-lamp played")
  check(hearingStats.mouthPeak > 0.03, "audio mouth follows the live mara voice", hearingStats.mouthPeak)
  check(hearingStats.maraPeak > 0.03, "__tavernMouth.mara follows the mara voice", hearingStats.maraPeak)
  check(hearingStats.returnerPeak <= 0.001, "__tavernMouth.returner stays shut while mara speaks", hearingStats.returnerPeak)
  check(hearingStats.voicesPeak <= 1, "hearing never runs two sources", hearingStats.voicesPeak)
  checkpoints.mouthRouting = { hearing: summarize(hearingStats), hearingShot }
  await waitSilent(9000)
  const afterHearing = await state()
  check(afterHearing.mouth <= 0.001, "mouth closes after the line ends", afterHearing.mouth)
  check(afterHearing.voices === 0, "voice source is released after the line ends", afterHearing.voices)

  await tap(actionSelector("hear-mara"), "hear mara (mara-bell)")
  await waitVoice("mara-bell", 15000)
  const bell = await state()
  check(bell.owner === "mara", "bell line owner is mara", bell.owner)
  await samplerStart(12)
  const flipStart = Date.now()
  await tap(actionSelector("hear-mara"), "rapid flip 1")
  const brotherSeenWhileFlipping = await waitFor(async () => {
    const snapshot = await state()
    if (snapshot.playing === "mara-brother") return true
    if (snapshot.firstStage === "choice") return "choice-reached-first"
    return false
  }, "mara-brother starts during the rapid flip", 5000).then(value => Boolean(value)).catch(() => false)
  const firstFlipMs = Date.now() - flipStart
  if (await firstStageIs("hearing")) await tap(actionSelector("hear-mara"), "rapid flip 2")
  await waitFirstStage("choice", 10000)
  while (Date.now() - flipStart < 2500) await sleep(100)
  const flipStats = analyze((await samplerStop()).samples)
  check(brotherSeenWhileFlipping, "rapid flip started mara-brother before leaving the page")
  check(flipStats.voicesPeak <= 1, "rapid flip never runs two sources", flipStats.voicesPeak)
  check(flipStats.overlapSamples === 0, "rapid flip samples never report two voices", flipStats.overlapSamples)
  check(flipStats.lastPlaying === "mara-brother", "last clip started by the rapid flip is mara-brother", flipStats.lastPlaying)
  check(flipStats.last?.playing === null, "playing is null after the rapid flip", flipStats.last?.playing)
  check(flipStats.last?.voices === 0, "voices is 0 after the rapid flip", flipStats.last?.voices)
  check((flipStats.last?.mouth ?? 0) <= 0.001, "mouth is closed after the rapid flip", flipStats.last?.mouth)
  checkpoints.rapidFlip = { firstFlipMs, brotherSeenWhileFlipping, playingOrder: flipStats.ordered, stats: summarize(flipStats) }

  await tap(actionSelector("choose-lin"), "choose lin")
  await waitFirstStage("departing", 10000)
  await waitFirstStage("away", 10000)
  await tap(actionSelector("wait-for-return"), "wait with mara")
  await waitFirstStage("returning", 10000)
  await waitFirstStage("report", 12000)
  await waitVoice("lin", 15000)
  const linReport = await state()
  check(linReport.owner === "returner", "lin report owner is returner", linReport.owner)
  check(linReport.voices === 1, "lin report runs one live source", linReport.voices)
  await samplerStart(16)
  const linShot = await screenshot("audio-first-report-lin.png")
  const beforeLeave = await state()
  const leaveWhilePlaying = beforeLeave.playing === "lin"
  const leaveStart = Date.now()
  await tap(actionSelector("finish-first-night"), "return to the hall while lin speaks")
  let stop = null
  if (leaveWhilePlaying) {
    stop = await waitFor(async () => { const snapshot = await state(); return snapshot.playing === null && snapshot.voices === 0 ? { elapsed: Date.now() - leaveStart } : false }, "lin playback stops when leaving while the line is playing", 1500)
  } else {
    await waitFor(async () => { const snapshot = await state(); return snapshot.playing === null && snapshot.voices === 0 }, "lin report is silent after leaving", 1500)
  }
  const leaveTrace = await traceLeaving(leaveStart)
  const linStats = analyze((await samplerStop()).samples)
  check(linStats.returnerPeak > 0.03, "__tavernMouth.returner follows the returner voice", linStats.returnerPeak)
  check(linStats.maraPeak <= 0.001, "__tavernMouth.mara stays shut while the returner speaks", linStats.maraPeak)
  check(linStats.mouthPeak > 0.03, "audio mouth follows the returner voice", linStats.mouthPeak)
  check(linStats.voicesPeak <= 1, "lin report never runs two sources", linStats.voicesPeak)
  const hall = await state()
  check(hall.playing === null && hall.voices === 0, "no voice leaks into the hall after leaving", { playing: hall.playing, voices: hall.voices })
  check(hall.firstStage === null, "first night overlay is closed", hall.firstStage)
  check(hall.mouth3d === null, "__tavernMouth removed after the first night closes", hall.mouth3d)
  const stored = await readStore(FIRST_STORE)
  check(stored?.completed === true && stored?.choice === "lin", "first night lin keepsake persisted", stored)
  checkpoints.mouthRouting.linReport = { stats: summarize(linStats), shot: linShot }
  checkpoints.firstNightLin = { mouthRouting: summarize(linStats), shot: linShot, leaveWhilePlaying, stopLatencyMs: stop ? stop.elapsed : null, leaveTrace, hallAfterLeave: hall, stored }
}

async function phaseSecondNightKnock() {
  await ensureHall()
  check(await page.evaluate(() => Boolean(document.querySelector("[data-action=open-second-night-hall]"))), "second night entry is visible in the hall menu")
  await tap(actionSelector("open-second-night-hall"), "open the second night (knock)")
  await waitSecondStage("arrival", 45000)
  await waitVoice("mara-childhood", 20000)
  const arrival = await state()
  check(arrival.owner === "mara", "mara-childhood owner is mara", arrival.owner)
  check(arrival.sourceChoice === "lin", "second night keepsake is lin for the knock run", arrival.sourceChoice)
  await tap(secondSelector("second-night-advance"), "second night advance to clue")
  await waitSecondStage("clue", 15000)
  await waitSilent(10000)
  await tap(secondSelector("second-night-advance"), "second night advance to choice")
  await waitSecondStage("choice", 15000)
  await waitVoice("mara-reply", 15000)
  const reply = await state()
  check(reply.owner === "mara", "mara-reply owner is mara", reply.owner)
  await tap(secondSelector("second-night-knock"), "tap the cup in reply")
  await waitSecondStage("answering", 15000)
  await waitSilent(10000)
  await samplerStart(16)
  const sequenceFrom = await samplerLength()
  const started = Date.now()
  await tap(secondSelector("second-night-finish"), "listen a little longer (knock report)")
  await waitSecondStage("report", 15000)
  const observed = []
  let screenshotTaken = false
  while (Date.now() - started < 25000) {
    const snapshot = await state()
    if (snapshot.playing && observed[observed.length - 1] !== snapshot.playing) observed.push(snapshot.playing)
    if (!screenshotTaken && snapshot.playing === "brother") {
      await screenshot("audio-second-knock.png")
      screenshotTaken = true
    }
    if (observed.length === 3 && snapshot.playing === null && snapshot.voices === 0) break
    await sleep(40)
  }
  const elapsed = Date.now() - started
  const stats = analyze((await samplerStop()).samples.slice(sequenceFrom))
  if (!screenshotTaken) await screenshot("audio-second-knock.png")
  check(observed.join(",") === "brother,mara-bridge,mara-market", "knock report playing order", observed.join(","))
  check(stats.ordered.join(",") === "brother,mara-bridge,mara-market", "knock sampler playing order", stats.ordered.join(","))
  check(stats.voicesPeak <= 1, "knock report sampling never runs two sources", stats.voicesPeak)
  check(elapsed < 25000, "knock report sequence completes within 25s", elapsed)
  const report = await state()
  check(report.ending === "knock", "second night data-ending is knock", report.ending)
  check(report.sourceChoice === "lin", "second night knock kept keepsake lin", report.sourceChoice)
  await tap(secondSelector("second-night-close"), "stay for tea (knock)")
  await waitFor(() => page.evaluate(() => !document.querySelector("[data-second-night]")), "second-night dialog closed", 12000)
  await waitFor(async () => { const snapshot = await state(); return snapshot.playing === null && snapshot.voices === 0 }, "silent after closing the second night", 5000)
  const stored = await readStore(SECOND_STORE)
  check(stored?.completed === true && stored?.ending === "knock" && stored?.sourceChoice === "lin", "knock ending persisted", stored)
  checkpoints.secondNightKnock = { observed: observed.join(">"), elapsedMs: elapsed, stats: summarize(stats), report, stored }
}

async function phaseSecondNightListen() {
  await ensureHall()
  await tap(actionSelector("open-second-night-hall"), "open the second night (listen replay)")
  await waitSecondStage("arrival", 30000)
  await waitVoice("mara-childhood", 20000)
  await samplerStart(16)
  const cutFrom = await samplerLength()
  await tap(secondSelector("second-night-advance"), "advance to clue (listen)")
  await waitSecondStage("clue", 15000)
  await tap(secondSelector("second-night-advance"), "advance to choice (listen)")
  await waitSecondStage("choice", 15000)
  await sleep(700)
  const cutStats = analyze(await samplerSnapshot(cutFrom))
  check(cutStats.voicesPeak <= 1, "chained second-night advances never run two sources", cutStats.voicesPeak)
  await tap(secondSelector("second-night-listen"), "leave the lamp lit and listen")
  await waitSecondStage("answering", 15000)
  await waitSilent(10000)
  const sequenceFrom = await samplerLength()
  const started = Date.now()
  await tap(secondSelector("second-night-finish"), "listen a little longer (listen report)")
  await waitSecondStage("report", 15000)
  const observed = []
  let screenshotTaken = false
  while (Date.now() - started < 25000) {
    const snapshot = await state()
    if (snapshot.playing && observed[observed.length - 1] !== snapshot.playing) observed.push(snapshot.playing)
    if (!screenshotTaken && snapshot.playing === "mara-verse") {
      await screenshot("audio-second-listen.png")
      screenshotTaken = true
    }
    if (observed.length === 2 && snapshot.playing === null && snapshot.voices === 0) break
    await sleep(40)
  }
  const elapsed = Date.now() - started
  const stats = analyze((await samplerStop()).samples.slice(sequenceFrom))
  if (!screenshotTaken) await screenshot("audio-second-listen.png")
  check(observed.join(",") === "mara-verse,mara-market", "listen report playing order", observed.join(","))
  check(stats.ordered.join(",") === "mara-verse,mara-market", "listen sampler playing order", stats.ordered.join(","))
  check(stats.voicesPeak <= 1, "listen report sampling never runs two sources", stats.voicesPeak)
  check(elapsed < 25000, "listen report sequence completes within 25s", elapsed)
  const report = await state()
  check(report.ending === "listen", "second night data-ending is listen", report.ending)
  check(report.sourceChoice === "lin", "second night listen kept keepsake lin", report.sourceChoice)
  await tap(secondSelector("second-night-close"), "stay for tea (listen)")
  await waitFor(() => page.evaluate(() => !document.querySelector("[data-second-night]")), "second-night dialog closed", 12000)
  const stored = await readStore(SECOND_STORE)
  check(stored?.completed === true && stored?.ending === "listen" && stored?.sourceChoice === "lin", "listen ending persisted", stored)
  checkpoints.secondNightListen = { advances: summarize(cutStats), observed: observed.join(">"), elapsedMs: elapsed, stats: summarize(stats), report, stored }
}

async function phaseFirstNightShen() {
  await ensureHall()
  check(await page.evaluate(() => Boolean(document.querySelector("[data-action=replay-night]"))), "replay entry is visible in the hall menu")
  await tap(actionSelector("replay-night"), "replay the first night (shen)")
  await waitFirstStage("arrival", 45000)
  await waitSceneSettled()
  const replayArrival = await state()
  check(replayArrival.music === true && replayArrival.paused === false, "music continues into the replay", { music: replayArrival.music, paused: replayArrival.paused })
  await tap(actionSelector("sit-with-mara"), "sit with mara (shen)")
  await waitFirstStage("hearing", 15000)
  await waitVoice("mara-lamp", 15000)
  await tap(actionSelector("hear-mara"), "hear mara line 2 (shen)")
  await waitVoice("mara-bell", 15000)
  await tap(actionSelector("hear-mara"), "hear mara line 3 (shen)")
  await waitVoice("mara-brother", 15000)
  await tap(actionSelector("hear-mara"), "who could go (shen)")
  await waitFirstStage("choice", 15000)
  await tap(actionSelector("choose-shen"), "choose shen")
  await waitFirstStage("departing", 10000)
  await waitFirstStage("away", 10000)
  await tap(actionSelector("wait-for-return"), "wait with mara (shen)")
  await waitFirstStage("returning", 10000)
  await waitFirstStage("report", 12000)
  await waitVoice("shen", 15000)
  const shenReport = await state()
  check(shenReport.owner === "returner", "shen report owner is returner", shenReport.owner)
  check(shenReport.voices === 1, "shen report runs one live source", shenReport.voices)
  await samplerStart(16)
  const shenShot = await screenshot("audio-first-report-shen.png")
  const beforeLeave = await state()
  const wasPlaying = beforeLeave.playing === "shen"
  const leaveStart = Date.now()
  await tap(actionSelector("finish-first-night"), "return to the hall while shen speaks")
  let stop = null
  if (wasPlaying) {
    stop = await waitFor(async () => { const snapshot = await state(); return snapshot.playing === null && snapshot.voices === 0 ? { elapsed: Date.now() - leaveStart } : false }, "playback stops when leaving the shen report", 1500)
  } else {
    await waitFor(async () => { const snapshot = await state(); return snapshot.playing === null && snapshot.voices === 0 }, "shen report is silent after leaving", 1500)
  }
  const leaveTrace = await traceLeaving(leaveStart)
  const shenStats = analyze((await samplerStop()).samples)
  check(shenStats.returnerPeak > 0.03, "__tavernMouth.returner follows the shen voice", shenStats.returnerPeak)
  check(shenStats.maraPeak <= 0.001, "__tavernMouth.mara stays shut while shen speaks", shenStats.maraPeak)
  check(shenStats.voicesPeak <= 1, "shen report never runs two sources", shenStats.voicesPeak)
  const hall = await state()
  check(hall.playing === null && hall.voices === 0, "no shen voice leaks into the hall", { playing: hall.playing, voices: hall.voices })
  const stored = await readStore(FIRST_STORE)
  check(stored?.completed === true && stored?.choice === "shen", "first night shen keepsake persisted", stored)
  checkpoints.firstNightShen = { mouthRouting: summarize(shenStats), shot: shenShot, leaveWhilePlaying: wasPlaying, stopLatencyMs: stop ? stop.elapsed : null, leaveTrace, hallAfterLeave: hall, stored }
}

async function phasePreferences() {
  await ensureHall()
  check(await page.evaluate(() => Boolean(document.querySelector(".hall-menu [data-action=toggle-music]"))), "sound controls exist in the hall menu")
  await tap(menuSoundSelector("toggle-music"), "music off")
  await waitFor(async () => { const snapshot = await state(); return snapshot.music === false && snapshot.paused === true }, "music off pauses the loop", 5000)
  const offState = await state()
  check(offState.music === false, "music preference is off", offState.music)
  await page.$eval(menuSoundSelector("music-volume"), element => { element.value = "0.3"; element.dispatchEvent(new Event("input", { bubbles: true })) })
  await waitFor(async () => { const snapshot = await state(); return Math.abs((snapshot.musicVolume ?? -1) - 0.3) <= 0.001 }, "music volume becomes 0.3", 5000)
  await tap(menuSoundSelector("toggle-voice"), "voice off")
  await waitFor(async () => (await state()).voice === false, "voice preference is off", 5000)
  const persisted = await readStore(AUDIO_STORE)
  check(persisted?.music === false && persisted?.voice === false && Math.abs((persisted?.musicVolume ?? -1) - 0.3) <= 0.001, "audio preferences persisted", persisted)
  await page.$eval(".hall-menu", element => { element.scrollTop = element.scrollHeight })
  await sleep(250)
  const settingsShot = await screenshot("audio-settings.png")
  await page.reload({ waitUntil: "domcontentloaded", timeout: 60000 })
  await page.waitForSelector(actionSelector("step-inside"), { timeout: 45000 })
  const restored = await state()
  check(restored.music === false && restored.voice === false && Math.abs((restored.musicVolume ?? -1) - 0.3) <= 0.001, "audio preferences restored after reload", restored)
  await tap(actionSelector("step-inside"), "step inside after reload")
  await waitFor(() => page.evaluate(() => Boolean(document.querySelector("[data-action=toggle-hall-menu]"))), "hall ui after reload", 45000)
  const pausedState = await state()
  check(pausedState.paused === true, "music stays paused while the setting is off", pausedState)
  await tap(actionSelector("toggle-hall-menu"), "open hall menu after reload")
  await waitFor(() => page.evaluate(() => Boolean(document.querySelector(".hall-menu [data-action=toggle-music]"))), "hall menu sound controls after reload", 10000)
  await tap(menuSoundSelector("toggle-music"), "music on")
  await waitFor(async () => { const snapshot = await state(); return snapshot.music === true && snapshot.paused === false && snapshot.context === "running" }, "music resumes from the hall menu", 10000)
  await tap(menuSoundSelector("toggle-voice"), "voice on")
  await waitFor(async () => (await state()).voice === true, "voice preference is on again", 5000)
  await tap(actionSelector("replay-night"), "replay the first night (settings)")
  await waitFirstStage("arrival", 45000)
  await waitSceneSettled()
  const replayState = await state()
  check(replayState.music === true && replayState.paused === false, "music keeps playing into the replay after reload", { music: replayState.music, paused: replayState.paused })
  await tap(actionSelector("sound-settings"), "open first-night sound settings")
  await waitFor(() => page.evaluate(() => Boolean(document.querySelector("dialog.mix[open]"))), "sound dialog is open", 10000)
  const dialogVoiceOn = await page.evaluate(() => document.querySelector("dialog.mix[open] [data-action=toggle-voice]")?.getAttribute("aria-pressed"))
  check(dialogVoiceOn === "true", "sound dialog shows voice on", dialogVoiceOn)
  await tap("dialog.mix[open] [data-action=toggle-voice]", "voice off in the dialog")
  await waitFor(async () => (await state()).voice === false, "voice preference turns off from the dialog", 5000)
  await tap("dialog.mix[open] [data-action=close-sound]", "close the sound dialog")
  await waitFor(() => page.evaluate(() => !document.querySelector("dialog.mix[open]")), "sound dialog is closed", 8000)
  await tap(actionSelector("sit-with-mara"), "sit with mara while voice is off")
  await waitFirstStage("hearing", 15000)
  await samplerStart(16)
  await sleep(1200)
  const mutedStats = analyze((await samplerStop()).samples)
  const mutedState = await state()
  check(mutedStats.voicesPeak === 0, "voice off: no live source on the hearing page", mutedStats.voicesPeak)
  check(mutedStats.ordered.length === 0, "voice off: no clip plays on the hearing page", mutedStats.ordered.join(","))
  check(mutedStats.mouthPeak <= 0.001, "voice off: mouth stays shut", mutedStats.mouthPeak)
  check(mutedState.playing === null, "voice off: playing is null", mutedState.playing)
  checkpoints.voiceMuted = { stats: summarize(mutedStats), state: mutedState }
  await tap(actionSelector("sound-settings"), "reopen first-night sound settings")
  await waitFor(() => page.evaluate(() => Boolean(document.querySelector("dialog.mix[open]"))), "sound dialog is open again", 10000)
  await tap("dialog.mix[open] [data-action=toggle-voice]", "voice on in the dialog")
  await waitFor(async () => (await state()).voice === true, "voice preference turns on again", 5000)
  await tap("dialog.mix[open] [data-action=close-sound]", "close the sound dialog again")
  await waitVoice("mara-lamp", 10000)
  const resumed = await state()
  check(resumed.owner === "mara", "resumed line owner is mara", resumed.owner)
  await samplerStart(16)
  const mouthReady = await waitFor(() => page.evaluate(() => (window.__tavernMouth?.mara ?? 0) > 0.03), "mouth reopens after voice is enabled", 8000).then(() => true).catch(() => false)
  const resumedStats = analyze((await samplerStop()).samples)
  check(mouthReady, "voice on: the current line restarts and the 3D mouth reopens")
  check(resumedStats.mouthPeak > 0.03, "voice on: mouth follows the restarted line", resumedStats.mouthPeak)
  check(resumedStats.voicesPeak <= 1, "voice on: still only one live source", resumedStats.voicesPeak)
  // Deterministic leave-while-playing evidence: mara-bell lasts 8.95s and no screenshot is taken here.
  await tap(actionSelector("hear-mara"), "advance to mara-bell with voice on")
  await waitVoice("mara-bell", 15000)
  const bellBeforeLeave = await state()
  const bellLeaveStart = Date.now()
  await tap(actionSelector("skip-first-night"), "skip the first night while mara-bell plays")
  const bellStop = await waitFor(async () => { const snapshot = await state(); return snapshot.playing === null && snapshot.voices === 0 ? { elapsed: Date.now() - bellLeaveStart } : false }, "playback stops when leaving the first night while a line is playing", 1500)
  const bellLeaveTrace = await traceLeaving(bellLeaveStart)
  await firstStageGone(15000)
  await waitFor(async () => { const snapshot = await state(); return snapshot.playing === null && snapshot.voices === 0 }, "silent after leaving the first night", 3000)
  const finalState = await state()
  check(bellBeforeLeave.playing === "mara-bell", "mara-bell is playing at the moment of leaving", bellBeforeLeave.playing)
  check(finalState.playing === null && finalState.voices === 0 && finalState.mouth <= 0.001, "final state is silent", finalState)
  check(finalState.mouth3d === null, "__tavernMouth is removed once the first night closes", finalState.mouth3d)
  checkpoints.leaveWhilePlaying = { voice: bellBeforeLeave.playing, stopLatencyMs: bellStop.elapsed, trace: bellLeaveTrace, final: finalState }
  checkpoints.final = finalState
  checkpoints.preferences = { persisted, restored, settingsShot, muted: summarize(mutedStats), resumed: summarize(resumedStats) }
}

const phases = [
  ["first-night-lin", phaseFirstNightLin],
  ["second-night-knock", phaseSecondNightKnock],
  ["second-night-listen", phaseSecondNightListen],
  ["first-night-shen", phaseFirstNightShen],
  ["preferences", phasePreferences],
]

try {
  checkpoints.phases = {}
  for (const [name, run] of phases) {
    if (VERBOSE) console.error("[audio-e2e] phase " + name)
    const started = Date.now()
    try {
      await run()
      checkpoints.phases[name] = { ok: true, ms: Date.now() - started }
      if (VERBOSE) console.error("[audio-e2e] phase " + name + " done in " + (Date.now() - started) + "ms")
    } catch (error) {
      const message = error?.message ?? String(error)
      failures.push({ phase: name, label: "phase crashed", detail: message })
      errors.push("assert:phase " + name + ": " + message)
      checkpoints.phases[name] = { ok: false, ms: Date.now() - started, error: message }
      if (VERBOSE) console.error("[audio-e2e] phase " + name + " crashed: " + message)
    }
  }
} catch (error) {
  errors.push("fatal: " + (error?.message ?? String(error)))
} finally {
  const ok = errors.length === 0 && failures.length === 0
  checkpoints.screenshots = Object.keys(checkpoints.screenshotMs ?? {}).map(file => EVIDENCE + "/" + file)
  checkpoints.assertions = { total: checksRun, passed: checksPassed, failed: failures.length }
  const report = { ok, errors, checkpoints: { ...checkpoints, failures } }
  await mkdir(EVIDENCE, { recursive: true }).catch(() => {})
  await writeFile(REPORT_FILE, JSON.stringify(report, null, 2) + "\n").catch(error => console.error("[audio-e2e] report write failed: " + error.message))
  console.log(JSON.stringify(report, null, 2))
  process.exitCode = ok ? 0 : 1
  await browser.close().catch(() => {})
}
