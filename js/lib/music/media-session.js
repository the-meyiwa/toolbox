/* One system-media controller for the shared player, independent of tool views.
   YouTube retains its provider's playback restrictions and media controls. */
export function preparePlaybackSession(nav = globalThis.navigator) {
  try { if (nav?.audioSession) nav.audioSession.type = 'playback'; } catch { /* optional platform API */ }
}

export function installMediaSession(service, { nav = globalThis.navigator, Metadata = globalThis.MediaMetadata, onError = () => {}, now = Date.now } = {}) {
  const session = nav?.mediaSession;
  if (!session) return () => {};
  const handlers = ['play', 'pause', 'previoustrack', 'nexttrack', 'seekto', 'seekbackward', 'seekforward'];
  let ownsSession = false, metadataKey = '', positionAt = -Infinity, lastDuration = 0, lastPlaying = null;
  const control = (action, value) => {
    if (!ownsSession || !service.now().item) return;
    try { Promise.resolve(service.control(action, value)).catch(onError); } catch (error) { onError(error); }
  };
  const setHandler = (name, callback) => { try { session.setActionHandler(name, callback); } catch { /* unsupported media action */ } };
  const clear = () => {
    if (!ownsSession) return;
    ownsSession = false; metadataKey = ''; positionAt = -Infinity; lastDuration = 0; lastPlaying = null;
    for (const name of handlers) setHandler(name, null);
    session.metadata = null; session.playbackState = 'none';
    try { session.setPositionState?.(); } catch { /* optional position API */ }
  };
  const sync = state => {
    if (!state.item || state.provider === 'youtube') { clear(); return; }
    if (!ownsSession) {
      ownsSession = true;
      setHandler('play', () => { preparePlaybackSession(nav); control('resume'); });
      setHandler('pause', () => control('pause'));
      setHandler('previoustrack', () => control('previous'));
      setHandler('nexttrack', () => control('next'));
      setHandler('seekto', ({ seekTime }) => { const duration = Number(service.now().duration) / 1000; if (Number.isFinite(seekTime)) control('seek', Math.max(0, duration > 0 && Number.isFinite(duration) ? Math.min(duration, seekTime) : seekTime)); });
      const step = (direction, offset = 10) => {
        const current = service.now(), duration = Number(current.duration) / 1000;
        const target = Number(current.position || 0) / 1000 + direction * (Number.isFinite(offset) ? offset : 10);
        control('seek', Math.max(0, Number.isFinite(duration) && duration > 0 ? Math.min(duration, target) : target));
      };
      setHandler('seekbackward', ({ seekOffset }) => step(-1, seekOffset));
      setHandler('seekforward', ({ seekOffset }) => step(1, seekOffset));
    }
    const item = state.item, key = JSON.stringify([item.id, item.title, item.artist, item.album, item.artwork]);
    if (Metadata && key !== metadataKey) {
      session.metadata = new Metadata({ title: item.title || '', artist: item.artist || '', album: item.album || '', artwork: item.artwork ? [{ src: item.artwork }] : [] });
      metadataKey = key; positionAt = -Infinity;
    }
    session.playbackState = state.playing ? 'playing' : 'paused';
    const duration = Number(state.duration) / 1000, position = Number(state.position) / 1000;
    const force = duration !== lastDuration || state.playing !== lastPlaying;
    lastPlaying = state.playing;
    if (!(duration > 0 && Number.isFinite(duration) && Number.isFinite(position))) {
      if (lastDuration > 0) { try { session.setPositionState?.(); } catch {} }
      lastDuration = 0; positionAt = -Infinity; return;
    }
    lastDuration = duration;
    if (force || now() - positionAt >= 1000) {
      positionAt = now();
      try { session.setPositionState?.({ duration, position: Math.max(0, Math.min(duration, position)), playbackRate: 1 }); } catch { /* optional position API */ }
    }
  };
  const unsubscribe = service.onChange(sync);
  sync(service.now());
  return () => { unsubscribe(); clear(); };
}
