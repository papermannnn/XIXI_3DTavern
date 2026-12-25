# English dialogue · The first two nights

The 11 clips in `src/audio/voice/` cover the 15 direct quotations in the two night stories. No narration, dialogue tags or button text is spoken. Play the handoff after either ending.

## Sources and generation

- Local CPU synthesis with [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) v1.0, using the [onnx-community FP32 export and stock voice vectors](https://www.modelscope.cn/models/onnx-community/Kokoro-82M-v1.0-ONNX). The model card declares [Apache-2.0](https://www.apache.org/licenses/LICENSE-2.0). No reference recordings, voice cloning or cloud speech services were used. Only rendered audio ships; model weights and tools are not bundled.
- ONNX Runtime 1.22.1 (MIT); [Misaki](https://github.com/hexgrad/misaki) 0.9.4 English lexicons (Apache-2.0), with contextual stress and weak forms. Fixed style-vector blends: Mara `af_heart` / `af_bella` / `af_nicole` (60/17/23%); Lin `bf_emma` / `bf_isabella` (86/14%); Shen `am_fenrir` / `am_michael` (70/30%); brother `am_michael`.
- Phrases rendered at 24 kHz with individual pacing and pauses. Short edge fades, high-pass filtering, light EQ and oversampled peak limiting in the offline master. FFmpeg / LAME output: mono MP3, 44.1 kHz, 128 kb/s.

## Decoded MP3 checks

Local Whisper (`whisper.cpp` base.en q5_1, QA only) transcription matched the dialogue after normalizing punctuation, spelling and numerals. Quoted segments ending in an attribution comma were rendered with a full stop; no words changed. The table uses FFmpeg `loudnorm` input measurements. A separate `ebur128` check measured −17.1 to −16.5 LUFS. Decoded duration totals 58.172 s.

Re-checked on 2026-12-18 when voice work resumed: ffprobe reports all 11 files as 44.1 kHz / mono / 128 kb/s and the per-file durations above are unchanged (58.172 s total, 942,560 bytes). The story text was not edited after the freeze, so the transcription QA above still covers the current dialogue.

| Clip | Cue | Seconds | LUFS | dBTP |
| --- | --- | ---: | ---: | ---: |
| `mara-lamp.mp3` | First night · hearing 1 | 3.797 | -17.12 | -2.54 |
| `mara-bell.mp3` | First night · hearing 2 | 8.951 | -17.02 | -2.56 |
| `mara-brother.mp3` | First night · hearing 3 | 2.070 | -17.03 | -2.58 |
| `lin.mp3` | First night · Lin’s report | 6.210 | -17.04 | -2.53 |
| `shen.mp3` | First night · Shen’s report | 5.310 | -17.13 | -2.55 |
| `mara-childhood.mp3` | Second night · arrival | 6.347 | -17.08 | -2.56 |
| `mara-reply.mp3` | Second night · choice | 6.059 | -17.04 | -2.58 |
| `brother.mp3` | Second night · knock (first) | 3.282 | -17.04 | -2.56 |
| `mara-bridge.mp3` | Second night · knock (second) | 3.569 | -17.04 | -2.57 |
| `mara-verse.mp3` | Second night · listen | 4.990 | -17.06 | -2.53 |
| `mara-market.mp3` | Second night · handoff (both endings) | 7.587 | -17.04 | -2.54 |
