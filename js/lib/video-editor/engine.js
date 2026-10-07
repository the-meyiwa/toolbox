// Each operation owns its worker. Cancelling an import cannot stop another tool's export.
export async function openEngine(signal, progress = () => {}) {
  const { FFmpeg } = await import('@ffmpeg/ffmpeg');
  const urls = []; let ff;
  const abort = () => ff?.terminate();
  const check = () => { if (signal.aborted) throw new DOMException('Cancelled', 'AbortError'); };
  const dispose = () => { signal.removeEventListener('abort', abort); ff?.terminate(); urls.splice(0).forEach(url => URL.revokeObjectURL(url)); };
  signal.addEventListener('abort', abort, { once: true });
  try {
    check(); progress(0, 'Loading media support…');
    for (const host of ['https://cdn.jsdelivr.net/npm', 'https://unpkg.com']) {
      try {
        ff = new FFmpeg(); const base = `${host}/@ffmpeg/core@0.12.10/dist/esm`;
        const blobURL = async (name, type) => {
          const response = await fetch(`${base}/${name}`, { signal });
          if (!response.ok) throw new Error('Download failed');
          const url = URL.createObjectURL(new Blob([await response.arrayBuffer()], { type })); urls.push(url); return url;
        };
        const [coreURL, wasmURL] = await Promise.all([blobURL('ffmpeg-core.js', 'text/javascript'), blobURL('ffmpeg-core.wasm', 'application/wasm')]);
        check(); await ff.load({ coreURL, wasmURL }); check(); return { ff, dispose, check };
      } catch (error) {
        ff?.terminate(); check();
        if (host.includes('unpkg')) throw new Error('Media support could not be loaded. Check your connection and retry.');
      }
    }
  } catch (error) { dispose(); throw error; }
}
