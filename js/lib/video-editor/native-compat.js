// Native-only codecs (notably AV1) can be normalized locally when the software engine lacks a decoder.
// Capture decoded frames at their original size; keep the original source alongside this derived file.
export async function nativeCompatibility(file, signal, progress = () => {}, durationHint = 0) {
  const mime = ['video/webm;codecs=vp8,opus', 'video/mp4'].find(type => globalThis.MediaRecorder?.isTypeSupported(type));
  if (!mime || !HTMLCanvasElement.prototype.captureStream) throw new Error('This codec needs native recording support that is unavailable in this browser.');
  const video = document.createElement('video'), url = URL.createObjectURL(file);
  let recorder, stream, audio, source, destination, frame, stopped = false;
  const cleanup = () => {
    stopped = true; video.pause(); video.removeAttribute('src'); video.load(); URL.revokeObjectURL(url);
    if (video.cancelVideoFrameCallback && frame) video.cancelVideoFrameCallback(frame); else cancelAnimationFrame(frame);
    if (recorder?.state !== 'inactive') { try { recorder?.stop(); } catch { /* Already stopped. */ } }
    stream?.getTracks().forEach(track => track.stop()); source?.disconnect(); destination?.disconnect(); audio?.close().catch(() => {});
  };
  const abortError = () => new DOMException('Media preparation cancelled', 'AbortError');
  try {
    if (signal.aborted) throw abortError();
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => done(new Error('The native decoder could not read this video.')), 15000);
      const done = error => { clearTimeout(timer); signal.removeEventListener('abort', abort); video.onloadeddata = video.onerror = null; error ? reject(error) : resolve(); };
      const abort = () => done(abortError()); signal.addEventListener('abort', abort, { once: true });
      video.onloadeddata = () => video.videoWidth && video.videoHeight ? done() : done(new Error('No native decoder is available for this video.'));
      video.onerror = () => done(new Error('No native decoder is available for this video.'));
      video.preload = 'auto'; video.playsInline = true; video.src = url;
    });
    if (signal.aborted) throw abortError();
    const canvas = document.createElement('canvas'); canvas.width = video.videoWidth; canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('This resolution exceeds the browser’s native recording capacity.');
    stream = canvas.captureStream(0);
    const Audio = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (Audio) {
      audio = new Audio(); source = audio.createMediaElementSource(video); destination = audio.createMediaStreamDestination();
      // This path records source sound into the stream without playing it through the speakers.
      source.connect(destination); destination.stream.getAudioTracks().forEach(track => stream.addTrack(track)); await audio.resume();
    } else video.muted = true;
    const duration = Number.isFinite(video.duration) ? video.duration : durationHint;
    if (!(duration > 0) || duration > 86400) throw new Error('This video has no usable duration.');
    const chunks = [];
    recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: Math.min(50_000_000, Math.max(3_000_000, canvas.width * canvas.height * 30 * .18)), audioBitsPerSecond: 192000 });
    await new Promise((resolve, reject) => {
      if (signal.aborted) { reject(abortError()); return; }
      let finished = false;
      const finish = error => { if (finished) return; finished = true; signal.removeEventListener('abort', abort); clearTimeout(timer); error ? reject(error) : resolve(); };
      const abort = () => finish(abortError()); signal.addEventListener('abort', abort, { once: true });
      const timer = setTimeout(() => finish(new Error('Native video preparation timed out. Your original is intact.')), (duration * 3 + 30) * 1000);
      let bytes = 0;
      recorder.ondataavailable = event => { if (event.data.size) { bytes += event.data.size; if (bytes > 1024 ** 3) finish(new Error('The compatible recording exceeds the 1 GB browser limit.')); else chunks.push(event.data); } };
      recorder.onerror = () => finish(new Error('This browser could not create a compatible video.'));
      recorder.onstop = () => finish(); video.onerror = () => finish(new Error('Native decoding stopped before the video was complete.'));
      video.onended = () => recorder.state !== 'inactive' && recorder.stop();
      const draw = () => {
        if (stopped || finished) return;
        ctx.drawImage(video, 0, 0); stream.getVideoTracks()[0].requestFrame();
        progress(Math.min(.99, video.currentTime / duration), `Preparing ${file.name} with this device’s decoder…`);
        frame = video.requestVideoFrameCallback ? video.requestVideoFrameCallback(draw) : requestAnimationFrame(draw);
      };
      recorder.start(1000); draw(); video.play().catch(() => finish(new Error('Start playback once, then retry preparing this video.')));
    });
    if (signal.aborted) throw abortError();
    const blob = new Blob(chunks, { type: mime.split(';')[0] });
    if (!blob.size || blob.size > 1024 ** 3) throw new Error('The compatible recording is empty or exceeds the 1 GB browser limit.');
    return new File([blob], mime.startsWith('video/mp4') ? 'compatible.mp4' : 'compatible.webm', { type: blob.type });
  } finally { cleanup(); }
}
