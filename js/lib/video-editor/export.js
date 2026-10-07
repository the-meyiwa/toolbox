import { durationOf, visualGeometry, trackGain } from './model.js';
import { animationExpression } from './animation.js';
import { titleCanvas } from './preview.js';

const num = value => Number(value.toFixed(6));
function tempo(speed) {
  const filters = []; let value = speed;
  while (value < 0.5) { filters.push('atempo=0.5'); value /= 0.5; }
  while (value > 2) { filters.push('atempo=2'); value /= 2; }
  filters.push(`atempo=${num(value)}`); return filters.join(',');
}

// Each timeline instance has its own input, allowing overlapping uses of one source.
export function buildExport(project, assets, inputs, { format = 'mp4', quality = 'high' } = {}) {
  const duration = durationOf(project);
  if (!duration) throw new Error('Add a clip to the timeline before exporting.');
  if (!['mp4', 'webm'].includes(format)) throw new Error('Unsupported export format.');
  const { width: w, height: h, fps } = project;
  const args = ['-y']; const filters = [];
  for (const input of inputs) {
    const c = project.clips.find(c => c.id === input.clipId);
    if (c.type === 'image' || c.type === 'title') args.push('-loop', '1', '-framerate', String(fps), '-t', String(num(c.duration)));
    else args.push('-ss', String(num(c.in)), '-t', String(num(c.duration * c.speed)));
    args.push('-i', input.name);
  }
  filters.push(`color=c=0x080808:s=${w}x${h}:r=${fps}:d=${num(duration)},format=rgba[base]`);
  let previous = 'base'; let visual = 0;
  const audio = [];
  const sorted = [...project.clips].sort((a, b) => project.tracks.findIndex(t => t.id === b.track) - project.tracks.findIndex(t => t.id === a.track) || a.start - b.start);
  for (const c of sorted) {
    const i = inputs.findIndex(input => input.clipId === c.id); if (i < 0) continue;
    const track = project.tracks.find(t => t.id === c.track);
    if (c.type !== 'audio' && !track.hidden) {
      const asset = c.type === 'title' ? { width: w, height: h } : assets.get(c.assetId);
      const g = visualGeometry(c, asset, w, h);
      const left = g.cx - g.width / 2, top = g.cy - g.height / 2;
      const cropX = Math.max(0, Math.floor(-left / 2) * 2), cropY = Math.max(0, Math.floor(-top / 2) * 2);
      const cropW = Math.min(g.width - cropX, Math.ceil((w - Math.max(0, left)) / 2) * 2);
      const cropH = Math.min(g.height - cropY, Math.ceil((h - Math.max(0, top)) / 2) * 2);
      const vf = ['setpts=PTS-STARTPTS'];
      if (c.type === 'video' && c.speed !== 1) vf.push(`setpts=PTS/${num(c.speed)}`);
      if (c.flip) vf.push('hflip');
      if (c.rotation === 90) vf.push('transpose=1');
      if (c.rotation === 180) vf.push('hflip', 'vflip');
      if (c.rotation === 270) vf.push('transpose=2');
      const moving = ['x', 'y', 'scale'].some(key => c.keyframes?.[key]?.length);
      if (c.keyframes?.scale?.length) {
        const base = visualGeometry({ ...c, scale: 100 }, asset, w, h);
        const scale = animationExpression(c, 'scale');
        vf.push(`scale=w='max(2,trunc(${base.width}*(${scale})/200)*2)':h='max(2,trunc(${base.height}*(${scale})/200)*2)':eval=frame`);
      } else vf.push(`scale=${g.width}:${g.height}`);
      // Discard the off-canvas area before fps/colour/alpha filters buffer frames.
      // A rotated portrait filling a landscape frame otherwise retains giant RGBA surfaces.
      if (!moving && cropW > 0 && cropH > 0 && (cropW < g.width || cropH < g.height)) vf.push(`crop=${cropW}:${cropH}:${cropX}:${cropY}`);
      vf.push('setsar=1', `fps=${fps}`, 'format=rgba');
      const b = num(c.brightness / 100); const k = num(c.contrast / 100); const s = num(c.saturation / 100);
      if (b !== 1) vf.push(`colorchannelmixer=rr=${b}:gg=${b}:bb=${b}`);
      if (k !== 1) vf.push(`lutrgb=r='clip((val-127.5)*${k}+127.5,0,255)':g='clip((val-127.5)*${k}+127.5,0,255)':b='clip((val-127.5)*${k}+127.5,0,255)'`);
      if (s !== 1) {
        const r = .2126 * (1 - s), g = .7152 * (1 - s), b = .0722 * (1 - s);
        vf.push(`colorchannelmixer=rr=${num(r + s)}:rg=${num(g)}:rb=${num(b)}:gr=${num(r)}:gg=${num(g + s)}:gb=${num(b)}:br=${num(r)}:bg=${num(g)}:bb=${num(b + s)}`);
      }
      if (c.keyframes?.opacity?.length) vf.push(`geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='alpha(X,Y)*(${animationExpression(c, 'opacity', 'T')})/100'`);
      else if (c.opacity !== 100) vf.push(`colorchannelmixer=aa=${num(c.opacity / 100)}`);
      if (c.fadeIn) vf.push(`fade=t=in:st=0:d=${num(c.fadeIn)}:alpha=1`);
      if (c.fadeOut) vf.push(`fade=t=out:st=${num(c.duration - c.fadeOut)}:d=${num(c.fadeOut)}:alpha=1`);
      vf.push(`setpts=PTS+${num(c.start)}/TB`);
      filters.push(`[${i}:v]${vf.join(',')}[v${visual}]`);
      const position = moving ? `x='(W-w)/2+W*(${animationExpression(c, 'x', `(t-${num(c.start)})`)})/100':y='(H-h)/2+H*(${animationExpression(c, 'y', `(t-${num(c.start)})`)})/100'`
        : `x=${num(left + (cropW > 0 && cropH > 0 ? cropX : 0))}:y=${num(top + (cropW > 0 && cropH > 0 ? cropY : 0))}`;
      filters.push(`[${previous}][v${visual}]overlay=${position}:eof_action=pass:repeatlast=0:enable='gte(t,${num(c.start)})*lt(t,${num(c.start + c.duration)})'[mix${visual}]`);
      previous = `mix${visual++}`;
    }
    if (inputs[i].hasAudio && trackGain(project, track) > 0 && (c.volume > 0 || c.keyframes?.volume?.some(p => p.value > 0))) {
      const volume = c.keyframes?.volume?.length ? `volume='(${animationExpression(c, 'volume', 'if(isnan(t),0,t)')})*${num(trackGain(project, track) / 100)}':eval=frame` : `volume=${num(c.volume / 100 * trackGain(project, track))}`;
      const af = ['asetpts=PTS-STARTPTS', tempo(c.speed), volume];
      const fadeIn = c.audioFadeIn ?? c.fadeIn, fadeOut = c.audioFadeOut ?? c.fadeOut;
      if (fadeIn) af.push(`afade=t=in:st=0:d=${num(fadeIn)}`);
      if (fadeOut) af.push(`afade=t=out:st=${num(c.duration - fadeOut)}:d=${num(fadeOut)}`);
      af.push(`adelay=${Math.round(c.start * 1000)}:all=1`, 'aresample=48000');
      const label = `a${audio.length}`; filters.push(`[${i}:a]${af.join(',')}[${label}]`); audio.push(`[${label}]`);
    }
  }
  filters.push(`[${previous}]format=yuv420p[outv]`);
  if (audio.length) filters.push(`${audio.join('')}amix=inputs=${audio.length}:duration=longest:normalize=0,apad,atrim=duration=${num(duration)}[outa]`);
  args.push('-filter_complex_threads', '1', '-filter_complex', filters.join(';'), '-map', '[outv]');
  if (audio.length) args.push('-map', '[outa]');
  const crf = quality === 'compact' ? 28 : 20;
  if (format === 'mp4') args.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', String(crf), '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart');
  // VP8 avoids the VP9 WASM runtime traps observed on layered sequences.
  // Use constrained quality, with bitrate scaled to frame size and frame rate.
  else args.push('-c:v', 'libvpx', '-crf', quality === 'compact' ? '24' : '10', '-b:v', String(Math.round(w * h * fps * (quality === 'compact' ? .08 : .16))), '-deadline', 'good', '-cpu-used', '4', '-lag-in-frames', '0', '-auto-alt-ref', '0', '-c:a', 'libopus', '-b:a', '192k');
  const output = `sequence.${format}`;
  args.push('-threads', '1', '-t', String(num(duration)), '-r', String(fps), output);
  return { args, output, duration };
}

export async function exportProject(project, assets, options, { signal, progress }) {
  let ff; const urls = []; const logs = [];
  const cancelled = () => { if (signal.aborted) throw new DOMException('Export cancelled', 'AbortError'); };
  const abort = () => ff?.terminate();
  signal.addEventListener('abort', abort, { once: true });
  try {
    cancelled(); progress(0, 'Loading the export engine…');
    const { FFmpeg } = await import('@ffmpeg/ffmpeg');
    cancelled();
    const base = 'https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.10/dist/esm';
    // This editor owns its worker: cancellation cannot terminate another tool's job.
    ff = new FFmpeg();
    const fetchURL = async (url, type) => {
      const response = await fetch(url, { signal });
      if (!response.ok) throw new Error('The export engine could not be downloaded. Check your connection and retry.');
      const blob = new Blob([await response.arrayBuffer()], { type });
      const result = URL.createObjectURL(blob); urls.push(result); return result;
    };
    // Keep the worker's script same-origin, including deployments without COOP/COEP.
    const [coreURL, wasmURL] = await Promise.all([fetchURL(`${base}/ffmpeg-core.js`, 'text/javascript'), fetchURL(`${base}/ffmpeg-core.wasm`, 'application/wasm')]);
    cancelled(); await ff.load({ coreURL, wasmURL }); cancelled();
    const names = new Map(); const hasAudio = new Map(); const inputs = []; let index = 0;
    for (const c of project.clips) {
      cancelled(); const track = project.tracks.find(t => t.id === c.track);
      if (c.type === 'audio' ? track.muted : track.hidden && (track.muted || c.type !== 'video')) continue;
      let name;
      if (c.type === 'title') {
        name = `title-${index}.png`;
        const canvas = titleCanvas(c, project.width, project.height);
        const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
        if (!blob) throw new Error('The title could not be rendered.');
        await ff.writeFile(name, new Uint8Array(await blob.arrayBuffer()));
      } else {
        const a = assets.get(c.assetId);
        if (!a?.file) throw new Error(`Source media missing: ${c.name}. Reimport the source before exporting.`);
        name = names.get(a.id);
        if (!name) {
          const extension = a.name.match(/\.([a-z0-9]{1,8})$/i)?.[1] || 'bin';
          name = `media-${index}.${extension}`; names.set(a.id, name);
          progress(.02, `Reading ${a.name}…`);
          await ff.writeFile(name, new Uint8Array(await a.file.arrayBuffer())); cancelled();
          if (a.type !== 'image') {
            let audio = false;
            const probe = ({ message }) => { if (/Stream.*Audio:/.test(message)) audio = true; };
            ff.on('log', probe);
            try { await ff.exec(['-i', name]); } finally { ff.off('log', probe); }
            hasAudio.set(a.id, audio);
          }
        }
      }
      inputs.push({ clipId: c.id, name, hasAudio: hasAudio.get(c.assetId) || false }); index++;
    }
    cancelled(); const job = buildExport(project, assets, inputs, options);
    ff.on('log', ({ message }) => {
      logs.push(message); if (logs.length > 80) logs.shift();
      const match = message.match(/time=(\d+):(\d+):([\d.]+)/);
      if (match) progress(Math.min(.98, .05 + .93 * (+match[1] * 3600 + +match[2] * 60 + +match[3]) / job.duration), 'Rendering your sequence…');
    });
    progress(.05, 'Rendering your sequence…');
    const code = await ff.exec(job.args); cancelled();
    if (code !== 0) {
      const hint = logs.findLast(line => /error|failed|invalid|memory/i.test(line));
      throw new Error(hint ? `Export failed: ${hint.slice(0, 240)}` : 'The encoder could not finish. Try a shorter sequence or a lower resolution.');
    }
    const data = await ff.readFile(job.output); cancelled(); progress(1, 'Export ready');
    return new Blob([data], { type: options.format === 'webm' ? 'video/webm' : 'video/mp4' });
  } catch (error) {
    if (signal.aborted) throw new DOMException('Export cancelled', 'AbortError');
    const message = error?.message || String(error);
    console.error('[Video Editor export]', message, logs.slice(-8).join('\n'));
    if (/memory|out of bounds|aborted|unreachable/i.test(message)) throw new Error('The browser ran out of encoding memory. Try 720p, MP4, or a shorter sequence. Your edit is intact.');
    throw new Error(message || logs.slice(-3).join(' ') || 'The encoder could not finish. Try MP4 or a lower resolution.');
  } finally {
    signal.removeEventListener('abort', abort); ff?.terminate(); urls.forEach(url => URL.revokeObjectURL(url));
  }
}
