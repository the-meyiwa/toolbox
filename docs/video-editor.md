# Video Editor

Open `#video-editor` in Toolbox. The former rotate/crop form is now an original multitrack workspace; its existing route and Assistant transform contract are preserved.

## Editing

**Express** is the default: a preview, source bin, compact timeline, and contextual Trim & speed, Frame, Text, Colour, and Sound & fades controls. Empty tracks are tucked away, while every populated track remains editable. On phones, the timeline follows the preview and touch controls have larger hit areas.

**Pro** exposes the full multitrack workspace, all tracks, a persistent inspector, animation keyframes, and a track mixer. The desktop preference is saved locally. Phones and viewports at 768px or below are restricted to Express, including landscape phones detected through mobile browser information or coarse-pointer media queries. Resizing back to desktop restores the preferred mode. Both modes operate on the same project; changing mode never flattens clips or removes advanced settings.

- Import browser-readable video, audio, and still images from the device or Toolbox Files. Use **+** to append to a track, or drag media to a timeline position.
- Import checks actual decoded frames, rather than accepting audio-only metadata from an unsupported video codec. When native decoding fails, an isolated local worker creates an H.264/AAC preview automatically. HEVC/H.265 phone videos, ProRes, AVI, MKV, MPEG/transport streams, and other containers recognized by the engine can enter the same editing workflow. Preparation shows progress and can be cancelled; incomplete files never enter the media bin.
- Original media stays unchanged and supplies final exports. Prepared previews are bounded to 1280 pixels on the longest side, cached in local drafts, and included alongside originals in portable project archives. Reopening an older archive without a preview regenerates one when needed. Rotation metadata is respected. HDR sources marked with PQ/HLG are prepared for consistent SDR preview and delivery using tone mapping; this editor exports SDR, not HDR masters.
- Move clips between tracks of the same type. Drag the edges to trim, or use exact timing fields in the inspector. Source files are never overwritten.
- Split at the playhead, duplicate, delete, or ripple-delete on the selected track. Undo/redo retains 80 editing states.
- Add video and audio tracks, with independent visibility, mute, and lock controls. Topmost video tracks composite over lower tracks; later clips on the same track composite over earlier ones. Audio from overlapping unmuted clips mixes together.
- Add multiline titles. Adjust framing, position, size, quarter-turn rotation, mirroring, opacity, exposure, contrast, saturation, speed, volume, and fades. Overlapping layers with fades provide dissolves.
- Preview sources with native playback controls and mark source in/out points before adding a selection. **Add as overlay** and **Add sound layer** create separate layers in either mode, including Express on mobile.
- Set linear keyframes for position X/Y, scale, opacity, and volume in Pro. Enter a value at the playhead and choose **Set keyframe**; jump to or remove individual keyframes, or clear a property's animation. Clip retiming preserves normalized keyframe positions; splitting and edge trimming preserve the original motion over the retained source interval. Animated properties are controlled by their keyframes until those keyframes are cleared.
- Choose **Dissolve from previous** on adjacent visual clips to create a half-second overlap (shorter for short clips). Later clips on that track move earlier. The outgoing picture remains underneath the incoming picture, while their audio crossfades independently. This avoids a black dip caused by fading both pictures to transparency.
- Detach a video's audio into a separate clip without duplicating source media. The original video's audio is muted. Pro's mixer provides per-track level, mute, and solo; these settings remain effective in Express and in exports.
- Apply Original, Vivid, Soft, and Mono colour settings, or adjust the individual colour controls. Soft-fade and no-fade shortcuts modify real clip settings.
- Import SRT or WebVTT captions as individually editable title clips on a new caption track, write captions manually, and download SRT. Caption timing, typography, and position remain editable. Captions are burned into rendered video with an outline for readability. Speech transcription is not included.
- Audio waveforms come from decoded source samples. Waveform decoding is skipped for files over 40 MB or 20 minutes; those files remain editable.
- Set landscape, portrait, square, social, or 4K frames at 24, 25, 30, or 60 fps. Preview resolution is capped at 1280 pixels wide independently of delivery size.

Keyboard shortcuts are available from the help button. They apply while the editor has focus and do not intercept typing in fields. Inspector timing fields provide a keyboard alternative to dragging.

## Saving and delivery

The editor stores a local IndexedDB draft including original media. On reopening, **Restore draft** recovers it. If storage fails or fills up, the editor shows a warning and retains the live edit.

**Save project** downloads a `.toolbox-video` ZIP archive containing a versioned JSON manifest and original media. **Open project** validates and restores that archive. Project files are portable between supported browsers; they are separate from rendered video.

Export runs in a dedicated, cancellable FFmpeg WASM worker. The first export downloads the single-threaded engine from jsDelivr; media processing stays on the device. MP4 uses H.264/AAC; WebM uses VP8/Opus. VP9 was excluded after the bundled WASM codec trapped on the layered video regression case. Exported videos can be downloaded or saved to Toolbox Files.

The encoder and canvas preview share geometry, linear animation interpolation, title rasterization, and audio mixing settings. Export probes audio streams, so silent video sources remain valid. Fades affect picture and sound; hidden video tracks can still supply audio unless muted. Dissolves can override audio fades independently.

## Implementation and verification

- `js/tools/video-editor.js`: native workspace, interaction handling, file integration, and lifecycle.
- `js/lib/video-editor/model.js`: editing operations, source boundaries, history, timing, validation, and geometry.
- `js/lib/video-editor/animation.js`: interpolation, keyframe slicing, and encoder expressions.
- `js/lib/video-editor/captions.js`: validated SRT/WebVTT import and SRT serialization.
- `js/lib/video-editor/preview.js`: layered canvas monitor and synchronized media/Web Audio playback.
- `js/lib/video-editor/export.js`: compositing/filter graph and isolated worker lifecycle.
- `js/lib/video-editor/storage.js`: transactional local draft storage.
- `js/lib/video-editor/media.js`: frame-level native checks, codec/container fallback, proxy preparation, orientation and HDR handling.
- `js/lib/video-editor/native-compat.js`: local recording for native-only codecs such as AV1, retaining source dimensions and sound.
- `js/lib/video-editor/engine.js`: owned worker loading, CDN fallback, cancellation, and cleanup shared by import and export.
- `css/video-editor.css`: scoped Toolbox token-based styling, responsive panels, and reduced-motion support.

Unit tests run with `node --test tests/unit/video-editor.test.js`. The Chromium integration script is `tests/e2e/video-editor.browser.mjs`; start an isolated Chrome profile with remote debugging port 9236 and a local development server first. `VE_CDP_PORT` and `VE_BASE_URL` override those endpoints. The script generates its own media and exercises edits, pointer dragging/trimming, undo/redo, themes, mobile sizing, reduced motion, real MP4 picture/audio, playback, project archive reopening, draft recovery, transformed video sources, cancellation, WebM export, and route teardown. Screenshots go to the ignored `.chrome/video-editor-artifacts` directory.

## Current boundaries

This is a working browser nonlinear editor, not full feature parity with Premiere or Final Cut. It does not yet include Bezier animation curves, multicam editing, motion tracking, masks, LUTs/scopes, automatic transcription, manual proxy workflows, nested sequences, or interchange with desktop editor project formats. Preview synchronization is driven by browser media elements, so it is not a broadcast reference monitor. Large sources and layered 4K sequences remain subject to browser memory and codec support. The project validator caps projects at 100 assets, 500 clips, 20 tracks, and 24 hours; portable archives and individual imports are capped at 1 GB. No 4K performance claim is made by the 720p export regression test.

Codec regression: run `tests/e2e/video-editor-formats.browser.mjs` against the same isolated browser/server. Set `VE_TEST_MEDIA` to a local source path to include a real-file import, cancellation, archive hash check, cached reopening, and picture/audio export. The generated matrix covers H.264 MP4/MKV, MPEG4 AVI, ProRes MOV, VP9 WebM, 10-bit ProRes HDR, and native AV1 normalization with sound and cancellation. Accepting a container does not imply every codec is decodable: corrupt/encrypted sources and codecs absent from both the browser and bundled engine produce an actionable error. AV1 uses the device’s native decoder when the software engine lacks one. Export then makes a compatible recording at the original frame size, with sound, before timeline rendering; this stage runs at playback speed and can be cancelled. The derived recording is cached with the project. A browser with neither a native nor software decoder for a codec cannot import that codec.
