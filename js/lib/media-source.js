// Private media can stream through the browser without first copying its whole
// body into JavaScript. Editing and explicit downloads still use FileSurface.
import { getCurrentUser, resolveStorageDownloadUrl } from './supabase.js';

export function canStreamMedia(ref) {
  return ref?.storage === 'online' && !!ref.storageUrl && !ref.packed &&
    (/^(audio|video)\//i.test(ref.type || ref.mimeType || '') || /\.(mp4|m4v|mov|webm|mp3|m4a|aac|ogg|wav|flac)$/i.test(ref.name || ''));
}

export async function openMediaSource(ref) {
  if (!canStreamMedia(ref)) return null;
  const owner = getCurrentUser()?.id;
  let url = await resolveStorageDownloadUrl(ref.storageUrl), issued = Date.now();
  if (getCurrentUser()?.id !== owner) throw new Error('Your account changed while opening this file.');
  return {
    get url() { return url; },
    get fresh() { return Date.now() - issued < 45_000; },
    attach(media) {
      const controller = new AbortController();
      let renewing = false, retries = 0;
      window.addEventListener('toolbox:authchange', () => {
        if (getCurrentUser()?.id === owner) return;
        controller.abort(); media.pause(); media.removeAttribute('src'); media.load();
      }, { signal: controller.signal });
      media.addEventListener('error', async () => {
        // A later seek may need a new short-lived signed link. Never retry a
        // codec/network failure in a tight loop or cross an account boundary.
        if (renewing || retries >= 2 || Date.now() - issued < 45_000 || getCurrentUser()?.id !== owner) return;
        renewing = true; retries++;
        const position = media.currentTime, playing = !media.paused;
        try {
          const next = await resolveStorageDownloadUrl(ref.storageUrl);
          if (controller.signal.aborted || getCurrentUser()?.id !== owner) return;
          url = next; issued = Date.now();
          media.addEventListener('loadedmetadata', () => {
            if (Number.isFinite(position)) media.currentTime = position;
            if (playing) media.play().catch(() => {});
          }, { once: true, signal: controller.signal });
          media.src = next; media.load();
        } catch { /* Keep the browser's media error visible. */ }
        finally { renewing = false; }
      }, { signal: controller.signal });
      return () => controller.abort();
    },
  };
}
