import test from 'node:test';
import { valueAt, setKeyframe, animatedClip, animationExpression } from '../../js/lib/video-editor/animation.js';
import { parseCaptions, serializeCaptions } from '../../js/lib/video-editor/captions.js';
import { mediaType, mediaAccept, parseProbe, compatibilityJob, hdrFilters } from '../../js/lib/video-editor/media.js';
import assert from 'node:assert/strict';
import { newProject, makeClip, makeTitle, splitClip, trimClip, removeClip, History, clone, durationOf, snapTime, envelope, audioEnvelope, dissolveFromPrevious, validateProject, timecode, visualGeometry } from '../../js/lib/video-editor/model.js';
import { buildExport } from '../../js/lib/video-editor/export.js';

const source = { id: 'source', name: 'Take.mp4', type: 'video', duration: 12, width: 1920, height: 1080 };
function fixture() { const p = newProject(); const c = makeClip(source, 'v1', 2); c.in = 1; c.duration = 5; c.speed = 2; p.clips.push(c); return { p, c }; }

test('split preserves source continuity and the total length at non-unit speed', () => {
  const { p, c } = fixture(); const right = splitClip(p, c.id, 4);
  assert.equal(c.duration, 2); assert.equal(right.duration, 3); assert.equal(right.in, 5);
  assert.equal(durationOf(p), 7); assert.equal(right.in + right.duration * right.speed, 11);
  assert.equal(splitClip(p, c.id, c.start), null);
});
test('trimming clamps to source bounds and does not shift the far edge', () => {
  const { c } = fixture(); trimClip(c, 'start', 0, 12, 30);
  assert.equal(c.start, 1.5); assert.equal(c.in, 0); assert.equal(c.start + c.duration, 7);
  trimClip(c, 'end', 90, 12, 30); assert.equal(c.duration, 6);
  trimClip(c, 'start', 99, 12, 30); assert.ok(c.duration >= 1 / 30 - 1e-9);
});
test('ripple delete closes only the selected track and respects locks', () => {
  const p = newProject(); const first = makeClip(source, 'v1'); first.duration = 3;
  const next = makeClip(source, 'v1', 3); const other = makeClip(source, 'v2', 3);
  p.clips.push(first, next, other); removeClip(p, first.id, true);
  assert.equal(next.start, 0); assert.equal(other.start, 3);
  p.tracks.find(t => t.id === 'v1').locked = true;
  assert.equal(removeClip(p, next.id), false); assert.equal(splitClip(p, next.id, 2), null);
});
test('history snapshots are isolated and a new edit invalidates redo', () => {
  const { p, c } = fixture(); const h = new History(); h.push(p); c.start = 10;
  const undone = h.undo(p); assert.equal(undone.clips[0].start, 2);
  const redone = h.redo(undone); assert.equal(redone.clips[0].start, 10);
  h.undo(redone); h.push(undone); assert.equal(h.future.length, 0);
});
test('snapping is screen-space bounded and can be disabled', () => {
  const { p } = fixture(); assert.equal(snapTime(1.9, p, null, 0, 60), 2);
  assert.equal(snapTime(1.9, p, null, 0, 180), 1.9);
  assert.equal(snapTime(1.9, p, null, 0, 60, false), 1.9);
});
test('fade envelopes and frame timecodes include boundary cases', () => {
  const { c } = fixture(); c.fadeIn = 1; c.fadeOut = 2;
  assert.equal(envelope(c, 2), 0); assert.equal(envelope(c, 2.5), .5);
  assert.equal(envelope(c, 6), .5); assert.equal(envelope(c, 7), 0);
  c.duration = 1; c.fadeIn = 1; c.fadeOut = 1;
  assert.equal(envelope(c, 2.5), .25, 'preview matches sequential encoder fades when their ranges overlap');
  assert.equal(timecode(59.999, 30), '00:01:00:00');
});
test('portable projects reject dangling assets, non-finite values, wrong tracks, and unsupported geometry', () => {
  const { p } = fixture(); assert.deepEqual(validateProject(p, [source]), p);
  for (const mutate of [p => { p.clips[0].assetId = 'missing'; }, p => { p.clips[0].start = Infinity; }, p => { p.clips[0].duration = 0; }, p => { p.clips[0].track = 'a1'; }, p => { p.clips[0].in = 10; }, p => { p.clips[0].rotation = 91; }, p => { p.width = 8192; }]) {
    const invalid = clone(p); mutate(invalid); assert.throws(() => validateProject(invalid, [source]));
  }
});
test('export represents overlapping video, repeated sources, titles, speed, fades, and audio without requiring a source audio stream', () => {
  const { p, c } = fixture(); c.fadeIn = .5; c.rotation = 90; c.opacity = 50;
  const overlay = makeClip(source, 'v2', 1); overlay.duration = 3; overlay.volume = 0;
  const title = makeTitle('v2', 2); p.clips.push(overlay, title);
  const inputs = [{ clipId: c.id, name: 'same.mp4', hasAudio: true }, { clipId: overlay.id, name: 'same.mp4', hasAudio: false }, { clipId: title.id, name: 'title.png', hasAudio: false }];
  const result = buildExport(p, new Map([[source.id, source]]), inputs);
  const graph = result.args[result.args.indexOf('-filter_complex') + 1];
  assert.equal(result.args.filter(x => x === 'same.mp4').length, 2);
  assert.match(graph, /setpts=PTS\/2/); assert.match(graph, /transpose=1/);
  assert.match(graph, /fade=t=in:st=0:d=0.5:alpha=1/); assert.match(graph, /colorchannelmixer=aa=0.5/);
  assert.match(graph, /adelay=2000:all=1/); assert.match(graph, /atempo=2/);
  assert.doesNotMatch(graph, /\[1:a\]/); assert.doesNotMatch(graph, /\[2:a\]/);
  assert.match(graph, /repeatlast=0/); assert.equal(result.duration, 7);
});
test('export keeps silent visual-only projects valid and omits hidden visuals', () => {
  const { p, c } = fixture(); p.tracks.find(t => t.id === 'v1').hidden = true;
  const result = buildExport(p, new Map([[source.id, source]]), [{ clipId: c.id, name: 'silent.mp4', hasAudio: false }], { format: 'webm' });
  const graph = result.args[result.args.indexOf('-filter_complex') + 1];
  assert.doesNotMatch(graph, /\[0:v\]|\[outa\]/); assert.equal(result.output, 'sequence.webm');
  assert.throws(() => buildExport(newProject(), new Map(), []));
});
test('rotated geometry uses the correct aspect ratio, scale, and canvas-relative offset', () => {
  const { c } = fixture(); c.rotation = 90; c.x = 10;
  const g = visualGeometry(c, source, 1920, 1080);
  assert.equal(g.height, 1080); assert.equal(g.width, 608); assert.equal(g.cx, 1152);
  c.fit = 'cover'; assert.equal(visualGeometry(c, source, 1920, 1080).width, 1920);
});
test('oversized rotated frames are cropped before buffered filters and WebM uses the verified encoder', () => {
  const { p, c } = fixture(); c.rotation = 90; c.fit = 'cover';
  const { args } = buildExport(p, new Map([[source.id, source]]), [{ clipId: c.id, name: 'source.mp4', hasAudio: false }], { format: 'webm' });
  const graph = args[args.indexOf('-filter_complex') + 1];
  assert.match(graph, /scale=1920:3414,crop=1920:1080:0:1166,setsar=1,fps=30,format=rgba/);
  assert.equal(args[args.indexOf('-c:v') + 1], 'libvpx');
  assert.equal(args[args.indexOf('-lag-in-frames') + 1], '0');
});
test('project identifiers cannot inject timeline markup', () => {
  const { p } = fixture(); p.tracks[0].id = 'x" onclick="alert(1)';
  assert.throws(() => validateProject(p, [source]));
});
test('existing assistant transform options remain discoverable', async () => {
  const tool = (await import('../../js/tools/video-editor.js')).default;
  const description = tool.describe();
  assert.equal(description.kind, 'files');
  assert.deepEqual(description.options.map(o => o.key), ['rotate', 'flip', 'crop', 'maxHeight', 'format']);
  await assert.rejects(() => tool.runHeadless([], {}), /Choose a video/);
  await assert.rejects(() => tool.runHeadless([{ name: 'source.mp4', data: new Uint8Array() }], { rotate: 'bad' }), /Unsupported rotate/);
});

test('keyframes interpolate, replace at the same time, and survive split and trim without changing motion', () => {
  const { p, c } = fixture();
  setKeyframe(c, 'x', 0, -20); setKeyframe(c, 'x', 1, 40); setKeyframe(c, 'x', 1, 20);
  assert.equal(c.keyframes.x.length, 2); assert.equal(valueAt(c, 'x', .5), 0);
  assert.equal(animatedClip(c, c.start + c.duration / 4).x, -10);
  const original = structuredClone(c), cut = c.start + c.duration / 2;
  const right = splitClip(p, c.id, cut);
  assert.equal(valueAt(c, 'x', .5), valueAt(original, 'x', .25));
  assert.equal(valueAt(right, 'x', .5), valueAt(original, 'x', .75));
  right.keyframes.x[0].value = 99; assert.notEqual(c.keyframes.x.at(-1).value, 99);
  const trimmed = structuredClone(original);
  trimClip(trimmed, 'start', original.start + original.duration / 4, source.duration, p.fps);
  assert.ok(Math.abs(valueAt(trimmed, 'x', 0) - valueAt(original, 'x', .25)) < .3);
});

test('animation validation rejects unsafe expressions, duplicate times, excessive values and unknown properties', () => {
  const { p, c } = fixture(); setKeyframe(c, 'scale', 0, 100); setKeyframe(c, 'scale', 1, 150);
  assert.doesNotThrow(() => validateProject(p, [source]));
  for (const points of [[{ time: 't;bad', value: 100 }], [{ time: .5, value: 100 }, { time: .5, value: 110 }], [{ time: 0, value: 500 }]]) {
    c.keyframes.scale = points; assert.throws(() => validateProject(p, [source]));
  }
  c.keyframes = { evil: [] }; assert.throws(() => validateProject(p, [source]));
});

test('animated export shares interpolation and applies track mixing to detached video audio', () => {
  const { p, c } = fixture();
  for (const [key, a, b] of [['x',-10,10], ['scale',80,100], ['opacity',20,100], ['volume',0,100]]) { setKeyframe(c, key, 0, a); setKeyframe(c, key, 1, b); }
  p.tracks.find(t => t.id === c.track).gain = 50;
  const audio = { ...structuredClone(c), id: 'detached', type: 'audio', track: 'a1' }; p.clips.push(audio);
  assert.doesNotThrow(() => validateProject(p, [source]));
  const { args } = buildExport(p, new Map([[source.id, source]]), p.clips.map(c => ({ clipId: c.id, name: 'source.mp4', hasAudio: true })));
  const graph = args[args.indexOf('-filter_complex') + 1];
  assert.match(graph, /scale=w=.*eval=frame/); assert.match(graph, /geq=r=/); assert.match(graph, /if\(isnan\(t\),0,t\)/);
  assert.match(graph, /\*0.005/); assert.match(graph, /amix=inputs=2/);
  assert.equal(animationExpression({ x: 12 }, 'x'), '12');
  p.tracks.find(t => t.id === 'a1').solo = true;
  const solo = buildExport(p, new Map([[source.id, source]]), p.clips.map(c => ({ clipId: c.id, name: 'source.mp4', hasAudio: true })));
  assert.match(solo.args[solo.args.indexOf('-filter_complex') + 1], /amix=inputs=1/);
});

test('captions import SRT and VTT, retain timing and export editable text without markup', () => {
  const clips = parseCaptions('1\n00:00:01,250 --> 00:00:03,750\nHello <b>world</b>\n\n2\n00:00:04,000 --> 00:00:05,000\nNext line', 'v2');
  assert.equal(clips.length, 2); assert.equal(clips[0].start, 1.25); assert.equal(clips[0].duration, 2.5); assert.equal(clips[0].text, 'Hello world');
  const vtt = parseCaptions('WEBVTT\n\n00:01.000 --> 00:02.000 align:center\nCaption', 'v2');
  assert.equal(vtt[0].start, 1); assert.equal(vtt[0].caption, true);
  const p = newProject(); p.clips = clips; assert.doesNotThrow(() => validateProject(p, []));
  assert.match(serializeCaptions(p), /00:00:01,250 --> 00:00:03,750\nHello world/);
  assert.throws(() => parseCaptions('bad input', 'v2')); assert.throws(() => parseCaptions('00:00:05,000 --> 00:00:01,000\nBad', 'v2'));
});

test('caption entities render as text and survive an SRT roundtrip without becoming markup', () => {
  const cue = 'WEBVTT\n\n00:01.000 --> 00:02.000\n<b>A &amp; B</b> &lt;tag&gt; &#39; &#x1F600; &amp;lt; &lrm;';
  const clips = parseCaptions(cue, 'v2');
  assert.equal(clips[0].text, "A & B <tag> ' 😀 &lt; \u200e");
  const project = newProject(); project.clips = clips;
  assert.equal(parseCaptions(serializeCaptions(project), 'v2')[0].text, clips[0].text);
  assert.equal(parseCaptions('00:01.000 --> 00:02.000\n&#x110000; &#0; &#xD800;', 'v2')[0].text, '&#x110000; &#0; &#xD800;');
});

test('dissolve overlaps adjacent clips, crossfades sound, and ripples only their track', () => {
  const p = newProject(), left = makeClip(source, 'v1', 0), right = makeClip(source, 'v1', 2), next = makeClip(source, 'v1', 4), overlay = makeTitle('v2', 4);
  left.duration = right.duration = next.duration = 2; p.clips.push(left, right, next, overlay);
  assert.equal(dissolveFromPrevious(p, right.id), true);
  assert.equal(right.start, 1.5); assert.equal(next.start, 3.5); assert.equal(overlay.start, 4);
  assert.equal(envelope(left, 1.75), 1, 'outgoing picture stays opaque underneath the dissolve');
  assert.equal(envelope(right, 1.75), .5);
  assert.equal(audioEnvelope(left, 1.75) + audioEnvelope(right, 1.75), 1);
  assert.doesNotThrow(() => validateProject(p, [source]));
  const split = splitClip(p, right.id, 2.5); assert.equal(split.audioFadeIn, 0);
  trimClip(left, 'end', .1, source.duration, p.fps); assert.equal(left.audioFadeOut, .1);
});

test('media imports accept modern containers and missing MIME types without relying on a MOV extension as a codec', () => {
  for (const name of ['Clip.MOV', 'clip.mp4', 'clip.mkv', 'clip.webm', 'clip.avi', 'clip.mxf', 'clip.mts', 'clip.m2ts', 'clip.ts', 'clip.3gp']) assert.equal(mediaType({ name, type: '' }), 'video');
  assert.equal(mediaType({ name: 'audio.aiff', type: '' }), 'audio');
  assert.equal(mediaType({ name: 'image.avif', type: '' }), 'image');
  assert.equal(mediaType({ name: 'image.svg', type: '' }), 'image');
  assert.equal(mediaType({ name: 'unknown', type: 'application/octet-stream' }), 'video');
  assert.equal(mediaType({ name: 'document.pdf', type: 'application/pdf' }), null);
  assert.match(mediaAccept, /\.mkv/); assert.match(mediaAccept, /video\/\*/);
});

test('compatibility probe preserves 4K portrait orientation and detects HDR audio/video streams', () => {
  const probe = parseProbe(['Duration: 00:00:07.27, start: 0.0', 'Stream #0:0: Video: hevc (Main), yuv420p(tv, bt709), 3840x2160, 30 fps', 'displaymatrix: rotation of -90.00 degrees', 'Stream #0:1: Audio: aac']);
  assert.deepEqual(probe, { duration: 7.27, width: 2160, height: 3840, hasVideo: true, hasAudio: true, codec: 'hevc', hdr: false });
  const hdr = parseProbe(['Duration: 00:00:02.00', 'Stream #0:0: Video: hevc (Main 10), yuv420p10le(tv, bt2020nc/bt2020/smpte2084), 1920x1080']);
  assert.equal(hdr.hdr, true);
  const job = compatibilityJob('video', hdr);
  assert.equal(job.output, 'preview.mp4'); assert.ok(job.args.includes('yuv420p')); assert.match(job.args[job.args.indexOf('-vf') + 1], /tonemap=tonemap=hable/);
  assert.equal(job.args[job.args.indexOf('-i') + 1], 'source.bin');
  assert.equal(compatibilityJob('audio', { hasVideo: false }).output, 'preview.m4a');
});

test('HDR conversion is shared by source preparation and final export instead of exporting washed-out raw HDR', () => {
  const { p, c } = fixture(), hdrSource = { ...source, hdr: true };
  const job = buildExport(p, new Map([[source.id, hdrSource]]), [{ clipId: c.id, name: 'hdr.mov', hasAudio: false }]);
  assert.ok(job.args[job.args.indexOf('-filter_complex') + 1].includes(hdrFilters.join(',')));
});
