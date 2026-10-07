import { openEngine } from './engine.js';

export const videoExtensions = ['mp4', 'mov', 'm4v', 'webm', 'mkv', 'avi', 'mpeg', 'mpg', 'mts', 'm2ts', 'ts', 'mxf', '3gp', '3g2', 'ogv', 'wmv', 'flv', 'vob'];
export const audioExtensions = ['mp3', 'wav', 'm4a', 'ogg', 'flac', 'aac', 'opus', 'aiff', 'aif', 'wma', 'amr', 'ac3', 'caf'];
export const imageExtensions = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif', 'bmp', 'tif', 'tiff', 'heic', 'heif', 'svg'];
export const mediaAccept = `video/*,audio/*,image/*,${[...videoExtensions, ...audioExtensions, ...imageExtensions].map(e => `.${e}`).join(',')}`;
export function mediaType(file) {
  const extension = file.name.split('.').pop().toLowerCase();
  if (file.type.startsWith('image/') || imageExtensions.includes(extension)) return 'image';
  if (file.type.startsWith('audio/') || audioExtensions.includes(extension)) return 'audio';
  if (file.type.startsWith('video/') || videoExtensions.includes(extension)) return 'video';
  // Generic binary files can still be probed by content. Never pass a user filename into an encoder command.
  return !file.type || file.type === 'application/octet-stream' || file.type === 'application/ogg' ? 'video' : null;
}
export function parseProbe(lines) {
  const text = lines.join('\n');
  const d = text.match(/Duration:\s*(\d+):(\d+):([\d.]+)/);
  const video = lines.find(l => /Stream.*Video:/.test(l));
  const dimensions = video?.match(/,\s*(\d{2,6})x(\d{2,6})/);
  const rotation = text.match(/(?:displaymatrix:\s*rotation of|rotate\s*:)\s*([-\d.]+)/);
  let width = +(dimensions?.[1] || 0), height = +(dimensions?.[2] || 0);
  if (rotation && Math.abs(Math.round(+rotation[1])) % 180 === 90) [width, height] = [height, width];
  return { duration: d ? +d[1] * 3600 + +d[2] * 60 + +d[3] : 0, width, height,
    hasVideo: !!video, hasAudio: /Stream.*Audio:/.test(text),
    codec: video?.match(/Video:\s*([^ ,]+)/)?.[1] || '', hdr: /smpte2084|arib-std-b67/.test(video || '') };
}
// SDR delivery for HDR sources uses the same transform in preview preparation and export.
export const hdrFilters = ['zscale=transfer=linear:npl=100', 'format=gbrpf32le', 'zscale=primaries=bt709', 'tonemap=tonemap=hable:desat=0', 'zscale=transfer=bt709:matrix=bt709:range=limited', 'format=yuv420p'];
async function hasHDRMetadata(file) {
  // Inspect bounded container metadata at either end; do not read a large source merely to classify it.
  for (const part of [file.slice(0, 1024 * 1024), file.slice(Math.max(0, file.size - 1024 * 1024))]) {
    const bytes = new Uint8Array(await part.arrayBuffer()), view = new DataView(bytes.buffer);
    for (let i = 4; i + 14 <= bytes.length; i++) {
      if (bytes[i] !== 99 || bytes[i + 1] !== 111 || bytes[i + 2] !== 108 || bytes[i + 3] !== 114) continue;
      const size = view.getUint32(i - 4), kind = String.fromCharCode(...bytes.subarray(i + 4, i + 8));
      if (size >= 18 && size <= 32 && ['nclx', 'nclc'].includes(kind) && [16, 18].includes(view.getUint16(i + 10))) return true;
    }
  }
  return false;
}
export function compatibilityJob(type, probe) {
  const args = ['-y', '-threads', '1', '-i', 'source.bin'];
  const output = type === 'image' ? 'preview.png' : probe.hasVideo ? 'preview.mp4' : 'preview.m4a';
  if (type === 'image') args.push('-map', '0:v:0', '-frames:v', '1', '-update', '1');
  else if (probe.hasVideo) {
    args.push('-map', '0:v:0', '-map', '0:a:0?', '-vf', [...(probe.hdr ? hdrFilters : []), "scale=w='min(1280,iw)':h='min(1280,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2", 'setsar=1'].join(','),
      '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '20', '-pix_fmt', 'yuv420p', '-g', '30', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart');
  } else args.push('-map', '0:a:0', '-vn', '-c:a', 'aac', '-b:a', '192k');
  args.push('-filter_threads', '1', '-threads', '1', output);
  return { args, output, mime: type === 'image' ? 'image/png' : probe.hasVideo ? 'video/mp4' : 'audio/mp4' };
}
export async function prepareMedia(file, type, signal, progress) {
  const engine = await openEngine(signal, progress); const { ff, check } = engine;
  const logs = []; ff.on('log', ({ message }) => { logs.push(message); if (logs.length > 200) logs.shift(); });
  try {
    await ff.writeFile('source.bin', new Uint8Array(await file.arrayBuffer())); check();
    await ff.exec(['-i', 'source.bin']); check();
    const probe = parseProbe(logs);
    if (!probe.duration && type !== 'image' && (probe.hasVideo || probe.hasAudio)) {
      // Screen recordings often omit duration/index metadata. Scan packets without decoding.
      progress(0, `Reading the duration of ${file.name}…`);
      const code = await ff.exec(['-i', 'source.bin', '-map', '0:v:0?', '-map', '0:a:0?', '-c', 'copy', '-f', 'null', '-']); check();
      if (code === 0) for (const line of logs) {
        const t = line.match(/time=(\d+):(\d+):([\d.]+)/);
        if (t) probe.duration = Math.max(probe.duration, +t[1] * 3600 + +t[2] * 60 + +t[3]);
      }
    }
    if ((!probe.hasVideo && !probe.hasAudio) || (type !== 'image' && (!probe.duration || probe.duration > 86400))) throw new Error('This file has no readable picture or sound, or its duration is unsupported.');
    ff.on('log', ({ message }) => {
      const time = message.match(/time=(\d+):(\d+):([\d.]+)/);
      if (time) progress(Math.min(.99, (+time[1] * 3600 + +time[2] * 60 + +time[3]) / probe.duration), `Preparing ${file.name} for editing…`);
    });
    progress(0, `Preparing ${file.name} for editing…`);
    const job = compatibilityJob(type, probe);
    const code = await ff.exec(job.args); check();
    if (code !== 0 && probe.codec === 'av1' && type !== 'image') {
      const { nativeCompatibility } = await import('./native-compat.js');
      const renderFile = await nativeCompatibility(file, signal, progress, probe.duration);
      return { previewFile: renderFile, renderFile, probe: { ...probe, hdr: false }, type: 'video' };
    }
    if (code !== 0) throw new Error('This codec could not be decoded. The file may be damaged, encrypted, or unsupported by this device’s media engine.');
    const data = await ff.readFile(job.output); check();
    return { previewFile: new File([data], job.output, { type: job.mime }), probe, type: type === 'image' ? 'image' : probe.hasVideo ? 'video' : 'audio' };
  } catch (error) {
    if (signal.aborted) throw new DOMException('Import cancelled', 'AbortError');
    if (/memory|out of bounds|Aborted|unreachable/i.test(error?.message || '')) throw new Error('This file needs more decoding memory than the browser has available. Try a shorter source or lower-resolution copy.');
    throw error;
  } finally { engine.dispose(); }
}

async function nativeMedia(file, type, signal) {
  const url = URL.createObjectURL(file), element = document.createElement(type === 'image' ? 'img' : type);
  const release = () => { URL.revokeObjectURL(url); element.removeAttribute('src'); if (type !== 'image') element.load(); };
  try {
    await new Promise((resolve, reject) => {
      let timer, settled = false;
      const done = error => {
        if (settled) return; settled = true; clearTimeout(timer); signal.removeEventListener('abort', abort);
        element.onload = element.onloadeddata = element.onerror = null;
        error ? reject(error) : resolve();
      };
      const abort = () => done(new DOMException('Import cancelled', 'AbortError'));
      if (signal.aborted) return abort(); signal.addEventListener('abort', abort, { once: true });
      element.onload = element.onloadeddata = () => {
        if (type === 'video' && (!element.videoWidth || !element.videoHeight)) done(new Error('Video decoder unavailable'));
        else done();
      };
      element.onerror = () => done(new Error('Native decoder unavailable'));
      timer = setTimeout(() => done(new Error('Reading media timed out')), 15000);
      element.preload = 'auto'; element.playsInline = true; element.muted = true; element.src = url;
    });
    const duration = type === 'image' ? 5 : element.duration;
    if (!Number.isFinite(duration) || duration <= 0 || duration > 86400) throw new Error('Unusable duration');
    const result = { url, duration, width: type === 'image' ? element.naturalWidth : element.videoWidth || 0,
      height: type === 'image' ? element.naturalHeight : element.videoHeight || 0 };
    if (type === 'image') result.image = element;
    else { element.removeAttribute('src'); element.load(); }
    return result;
  } catch (error) { release(); throw error; }
}

export async function readMedia(file, { signal, id, progress = () => {}, cached } = {}) {
  let type = mediaType(file);
  if (!type) throw new Error(`“${file.name}” is not a supported media file.`);
  if (file.size > 1024 ** 3) throw new Error(`“${file.name}” is over 1 GB. Use a smaller source for this browser session.`);
  let native, prepared;
  if ((cached?.previewFile || cached?.renderFile) instanceof Blob) {
    try { native = await nativeMedia(cached.previewFile || cached.renderFile, cached.type || type, signal); prepared = cached; type = cached.type || type; }
    catch (error) { if (signal.aborted) throw error; }
  }
  if (!native) {
    try { if (type === 'video' && await hasHDRMetadata(file)) throw new Error('HDR needs consistent SDR preparation'); native = await nativeMedia(file, type, signal); }
    catch (error) {
      if (signal.aborted) throw error;
      prepared = await prepareMedia(file, type, signal, progress); type = prepared.type;
      try { native = await nativeMedia(prepared.previewFile, type, signal); }
      catch (error) { if (signal.aborted) throw error; throw new Error('A playable preview could not be created for this file. Your existing edit is intact.'); }
    }
  }
  if (type === 'image' && !prepared?.renderFile && !/\.(png|jpe?g|webp)$/i.test(file.name)) {
    // Rasterize browser-only image formats once, so native preview and software export agree.
    const original = native;
    try {
      const canvas = document.createElement('canvas'); canvas.width = native.width; canvas.height = native.height;
      const ctx = canvas.getContext('2d'); if (!ctx) throw new Error('This image exceeds the browser’s rendering capacity.');
      ctx.drawImage(native.image, 0, 0);
      const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error('A compatible image could not be created.');
      const renderFile = new File([blob], 'compatible.png', { type: 'image/png' });
      native = await nativeMedia(renderFile, 'image', signal); prepared = { ...prepared, renderFile };
    } catch (error) { if (signal.aborted) throw error; throw new Error('This image could not be prepared for export. Use a self-contained PNG, JPEG, or WebP copy.'); }
    finally { URL.revokeObjectURL(original.url); original.image?.removeAttribute('src'); }
  }
  const probe = prepared?.probe;
  const validDimension = n => Number.isInteger(n) && n > 0 && n <= 32768;
  const asset = { id, file, name: file.name, type, ...native, previewFile: prepared?.previewFile, renderFile: prepared?.renderFile || cached?.renderFile,
    width: validDimension(probe?.width) ? probe.width : native.width, height: validDimension(probe?.height) ? probe.height : native.height,
    duration: type !== 'image' && Number.isFinite(probe?.duration) && probe.duration > 0 && probe.duration <= 86400 ? probe.duration : native.duration,
    hdr: !!probe?.hdr, codec: typeof probe?.codec === 'string' ? probe.codec.slice(0, 40) : '' };
  const OfflineAudio = globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext;
  if (type === 'audio' && OfflineAudio && file.size < 40 * 1024 * 1024 && asset.duration < 1200) {
    try {
      const decoded = await new OfflineAudio(1, 1, 48000).decodeAudioData(await (asset.previewFile || file).arrayBuffer());
      const samples = decoded.getChannelData(0), bins = 1000, stride = Math.max(1, Math.floor(samples.length / bins));
      asset.peaks = Array.from({ length: bins }, (_, i) => {
        let peak = 0; for (let j = i * stride; j < Math.min(samples.length, (i + 1) * stride); j += Math.max(1, Math.floor(stride / 100))) peak = Math.max(peak, Math.abs(samples[j])); return peak;
      });
    } catch { /* A waveform is optional; decoding errors do not discard playable media. */ }
  }
  if (signal.aborted) { URL.revokeObjectURL(asset.url); throw new DOMException('Import cancelled', 'AbortError'); }
  return asset;
}
