# Toolbox Music

## Architecture

The listening player and the composition tools share Toolbox navigation, Files, handoffs, context menus, permissions and Assistant results. Streaming playback continues through the existing Spotify, YouTube and preview services. Editable compositions use the headless Web Audio engine in `js/lib/music/engine`, with the public contract in `index.d.ts`. Existing theory spelling, notation, library content and recorded-piano examples remain authoritative.

One lazy AudioContext serves synthesis, samples, the theory demos and analysis playback. Each composition session owns an audio-clock transport and scoped routes; explicitly playing another composition claims that transport. UI animation frames show position without determining note timing. Timers refill a scheduling window, and late events are skipped rather than replayed as a burst. Interrupted or stalled output reports a recoverable error. Web MIDI is optional and never requests SysEx access.

The engine has native gain, pan, EQ, compression, filters, delay, reverb, distortion, limiting and analysis nodes. Oscillator presets and authored procedural drum samples work without external downloads; people can supply their own samples. Imported MIDI preserves channels, velocity, tempo, meter, controllers, programs and pitch bend. Playback maps supported General MIDI program families to the built-in presets; this is not a complete General MIDI sound bank.

## Tools and workflows

- **Beat Maker:** 8–64 steps, five drum lanes, two procedural kits, editable velocity/probability, swing, presets, mute/solo, lane mixing, sample replacement, pattern duplication/chaining, metronome, history and exports. Material transfers into Studio without flattening its notes.
- **Piano & Instruments:** touch/mouse/computer/MIDI input, polyphony, sustain, octave and velocity controls, scale/chord highlights, synthesizer settings, audio-clock recording and editable playback. Pointer capture, focus and interruption handling release held keys.
- **Composition Studio:** MIDI/audio tracks, clips, arrangement, scrolling, visible-clip rendering, full MIDI pitch-range canvas, accessible note forms/list, note movement/resizing, split/trim/duplicate, snap, quantization, transposition, loops, tempo changes, mixing and effects.
- **Ear Training:** seeded exercises for notes, intervals, chord quality, major/minor, scales, rhythm, melody and harmony. Answers and rhythm taps are checked locally. Account-scoped history and adaptive difficulty do not depend on an AI model.
- **Audio Analysis:** native decoding, waveform, FFT spectrum/spectrogram, measured duration/channels/rate/peak/RMS/silence, and pitch/tempo estimates with uncertainty. Trimming, gain, normalization, fades and mono conversion produce a separate WAV. Analysis and encoding run in cancellable workers; originals remain intact.
- **Music Theory Library:** existing interactive notes, staff/clefs, signatures, intervals, scales, chords/inversions, progressions, circle, meter, articulation and teaching examples. Applicable scales/chords transfer into Piano or Studio.

The Music listening page uses the shared mini player. Artwork/title open a modal full player with the same artwork-colour conic motion, a thin seek line that enlarges during interaction, queue, repeat off/all/one, and video where available. Video is provided by the existing YouTube iframe; Spotify and preview services do not advertise unavailable videos. Search inputs are transient and clear on leaving or reloading. Usage-learning history is retained.

## Assistant

Favorite and Add to playlist share one borderless glass group beside playback controls in every player. Playlist choices come from the connected service (owned/collaborative Spotify playlists or owned YouTube playlists); the picker keeps the original song and refuses stale account selections. Spotify uses `POST /playlists/{id}/items`; YouTube uses the authenticated, origin-checked `POST /api/music/youtube/playlist/add` route. Preview recordings have no production library writes. On narrow phones, hold the mini-player title for the remaining playback actions.

Music fills its mobile workspace with a scrolling content area and an integrated bottom player, without reserving space for a second floating player. Song rows/cards use a desktop double-click or a mobile tap; explicit Play buttons and keyboard activation remain single actions. Selected providers prepare ahead of playback without starting audio. A ready YouTube player receives song changes directly in the tap; playlist metadata loads after the native playback request. Spotify serializes playback writes and skips superseded selections. Track-row indexing uses one lookup per render. YouTube's native playback controls are disabled with `controls=0`; its branding/title overlays remain controlled by YouTube.

On mobile, the mini-player surface, artwork, title and controls morph into the full player and back using named view transitions. Older browsers use a clipped surface expansion with shared content geometry. Desktop opening remains immediate, and reduced motion disables the morph.

`js/lib/assistant/music-composition-tools.js` registers executable actions in the existing action runtime. Model tool declarations derive from the same schemas. Project edits require an explicit project ID and expected revision; selected audio uses the existing owner/version resource references. UI and Assistant operate the same project services and history. Results are verified and rendered as playable project or export cards.

Capabilities include project create/inspect/configure/export, track create/update, notes insert/transform, patterns create/update, theory generation/analysis, transport, audio import/inspect/analyze/process, and tool handoff. Instrument settings are part of `music.track.update`. `music.counterpoint.create` makes a saved two-voice teaching example, with bounded search and checks for the supported consonance, voice-crossing and parallel-motion rules. It does not claim to enforce every species-counterpoint rule. `music.score.construct` builds confirmed notes and voices and can remap a diatonic passage into a known target key.

Attached sheet images are interpreted by the existing vision-capable Assistant. Unclear notation, clefs, accidentals, rhythm or source key require clarification; this subsystem does not implement automatic optical music recognition. “Half beat” means half a quarter-note duration in the action contract; the Assistant must distinguish it from half-time feel. Browser audio needing a tap must be reported accurately.

## Files and recovery

`.tbmusic` files use schema version 2, with a migration from version 1 that adds local media recovery references. Notes, clips, effects, timing and settings are validated; media bytes are separate Files objects rather than base64 inside JSON. MIDI uses `.mid`/`.midi`. Project metadata is indexed and displayed in Files properties. Existing rename, move, copy, delete and handoff actions remain in use.

Projects autosave through the existing offline Files provider under `/Music-<owner>/Projects`. Signed-in people can explicitly save online or load the online project listing. Every online save first commits a local project; audio uploaded for it retains an offline recovery reference. Cloud failure does not remove local work. Source revisions remain authoritative even when audio has been decoded before. Missing or changed media is reported and can be relinked. Account changes stop playback and release cached audio. Copies acquire separate project identities; history is bounded and unused idle sessions can be released.

Recognized audio has a grouped Music menu in Files and the shared file surfaces used by Mail/Messages. Actions resolve the selected file and validate actual bytes/decoding. Batch import adds selected recordings to a composition. Rendered WAV goes through existing interop into Video Editor, which shares waveform generation. There is no live-linked composition/video timeline.

Project JSON preserves media references. Moving a JSON export to another browser does not itself transfer the referenced audio; save project and media online, or relink recordings on the receiving device. Local storage remains subject to browser quotas/eviction, so valuable work should also be exported or saved online.

## Export and practical limits

WAV renders through native OfflineAudioContext with 44.1/48 kHz, mono/stereo, 16/24-bit PCM and configurable effect tail. The export includes effects, checks peak level and attenuates excessive output. MIDI export retains applicable note/controller/tempo/meter data. Cancellation discards a canceled offline render; the browser's `startRendering()` operation itself cannot be forcibly interrupted mid-render.

Bounds include 64 tracks, 128 media references, 512 clips per track, 100,000 notes for editing/MIDI, 12,000 note events per browser WAV render, 64 MB per decoded input and 24 million decoded channel samples per composition. Exports also have frame/byte limits. Oversized projects and unsupported/corrupt codecs produce errors rather than unbounded work. Native codec availability differs by device/browser.

Mobile background listening uses the existing native media player and Media Session controls. Browsers can suspend Web Audio, timers or entire tabs; this release does not guarantee locked-screen composition scheduling or arbitrary background computation. Real phone lock-screen behavior, hardware MIDI and authenticated provider playback still need device/account testing.

## Verification

The deterministic tests cover theory, tempo conversion, schema validation/migration, commands/history, MIDI/WAV data, DSP, counterpoint, score construction, Assistant action execution, persistence conflicts, cloud failure, source revisions and account isolation. Browser workflows run at 320, 390, 768 and 1280 pixels and exercise real native recording, offline WAV render/redecode, analysis, handoffs, history, playback and the full listening player.

Headless audio checks use a native silent output sink so the audio graph and clock run without depending on the Windows speaker device. This setting exists only in test fixtures. The isolated Video Editor fixture exercises its Express/Pro component and real export/recovery; production phone catalogue restrictions remain unchanged. Existing search, player motion, Files, shell and background-listening regressions run separately. Local verification logs and screenshots are under `.chrome/`; they are not production assets.
