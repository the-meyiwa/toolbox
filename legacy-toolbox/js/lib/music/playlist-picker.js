import { tbChoose } from '../dialog.js';
import { MusicError } from './util.js';

/** Capture the song and account before opening a picker; playback may keep moving. */
export async function choosePlaylist(service, item) {
  const playlists = await service.editablePlaylists(item);
  if (!playlists.length) throw new MusicError('No editable playlists yet. Create a playlist in your music service first.');
  const selected = await tbChoose(`Add “${item.title || 'this song'}” to a playlist.`, {
    title: 'Add to playlist',
    choices: playlists.map(playlist => ({ id: playlist.id, label: playlist.title, hint: playlist.artist })),
  });
  if (!selected) return null;
  const playlist = playlists.find(value => value.id === selected);
  await service.addToPlaylist(item, playlist);
  return playlist;
}
