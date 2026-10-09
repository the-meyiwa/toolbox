# Music: setting up YouTube Music, Spotify and Apple Music

The **Music** tool (`#music`) lets people sign in to their own YouTube Music, Spotify or Apple Music account, and the Assistant can then play for them ("play Danse Macabre by Saint-Saëns", "play my gym playlist", "play some music", "pause"). Until a service is connected, Music plays 30-second previews from Apple's public iTunes search, which needs no setup (this is what the old "Spotify Player" tool did).

Each service is optional; a service without its keys shows "Not set up here yet".

| Service | What people get | What they need | What you configure |
| :--- | :--- | :--- | :--- |
| YouTube Music | Search and play; with their consent, their playlists and liked songs | Nothing to play; a Toolbox account to connect their library | Google OAuth client, YouTube Data API key |
| Spotify | Search, their playlists, saved albums, liked songs, history; playback | Spotify **Premium** to play (Spotify's rule) | A Spotify app's client ID |
| Apple Music | Search, their library, Apple's recommendations; playback | An Apple Music subscription for whole songs (otherwise previews) | A MusicKit key ($99/year Apple Developer Program) |

## Privacy and consent

- **Tokens.** Spotify signs in with PKCE in the browser; Apple's MusicKit keeps its own token in the browser. Both stay on the device, keyed to the Toolbox account that is signed in. YouTube's Google token is encrypted on the server (AES-256-GCM, `MAIL_TOKEN_SECRET`) in `public.music_accounts`, which only the service role can read.
- **Read-only.** YouTube is asked only for `youtube.readonly`. Spotify gets read scopes plus playback control. Nothing can edit or delete anyone's library.
- **The Assistant and the library.** The Assistant can always search the catalogue and play. It looks inside someone's library (playlists, saved albums, liked songs, history) only after they turn on **Preferences → Tools → Music → Let the Assistant use my library**, which is off by default. If it needs access, it asks, and its card has an Allow button.
- **Signing in with Google.** Someone who signed in to Toolbox with Google starts on YouTube Music straight away (search and play). Bringing in their playlists and likes takes one tap that opens Google's own consent screen with their account already selected. Google skips that screen the next time if they agreed before. YouTube access is never requested at Toolbox sign-in, so people who don't use Music never see a YouTube permission.

## YouTube Music

YouTube Music has no public API. Music uses the YouTube Data API v3 (search, `playlists?mine=true`, liked videos filtered to music, playlist items) and the official IFrame player. YouTube Music albums are playlists whose ids start `OLAK5uy_`, so albums play as playlists. Saved albums and listening history are not available through the API.

1. In Google Cloud, enable **YouTube Data API v3** on the project that holds `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` (the same client as Mail).
2. Add the redirect URI `https://<your-host>/api/music/youtube/oauth/callback` to that OAuth client, and set `YOUTUBE_REDIRECT_URI` to it. Locally, `http://localhost:3000/api/music/youtube/oauth/callback` is used automatically.
3. Add the `youtube.readonly` scope to the OAuth consent screen. It is a *sensitive* scope: until Google verifies the app, only the test users you list can connect, and they see an "unverified app" notice.
4. Create an API key restricted to the YouTube Data API and set `YOUTUBE_API_KEY`. It lets people search and play before they connect.
5. Run `supabase/music_accounts.sql`.

**Quota.** A search costs 100 of the default 10,000 units a day. The server caches identical searches for 6 hours, and anonymous searches go through the same per-address limit as other public proxy routes. Request more quota from Google if Music gets busy.

**The player must stay visible.** YouTube's terms require the embedded player to be at least 200×200 pixels while it plays, so the mini player shows the video for YouTube Music, and only for it.

## Spotify

1. Create an app at [developer.spotify.com](https://developer.spotify.com/dashboard) with the **Web API** and **Web Playback SDK**.
2. Add the redirect URI `https://<your-host>/music-callback.html` (and `http://127.0.0.1:3000/music-callback.html` for local work; Spotify does not accept `localhost`).
3. Set `SPOTIFY_CLIENT_ID`. No secret is needed.

New Spotify apps start in **development mode**: only the users you add in the dashboard can sign in. Opening it to everyone needs Spotify's extended-quota approval.

Playback: on desktop browsers Toolbox becomes a Spotify Connect device ("Toolbox"). Phone browsers can't run Spotify's player, so there Toolbox plays on the person's Spotify app (it must be open). Both need Premium. Without Premium, search and the library still work.

## Apple Music

1. Join the Apple Developer Program. Under *Certificates, Identifiers & Profiles → Keys*, create a key with **Media Services (MusicKit)**.
2. Set `APPLE_MUSIC_TEAM_ID`, `APPLE_MUSIC_KEY_ID` and `APPLE_MUSIC_PRIVATE_KEY` (the `.p8` contents; `\n` for line breaks is fine).
3. Optionally set `APPLE_MUSIC_ORIGINS=https://<your-host>` so the token only works on your site.

The server signs a 12-hour developer token at `/api/music/apple/token`, and MusicKit JS signs the person in with Apple's own window.

## Where things are

- `server-music.js`: `/api/music/*` (config, Apple token, YouTube OAuth, search, library)
- `js/lib/music/`: one service over `youtube.js`, `spotify.js`, `apple.js`, `preview.js`, plus the mini player (`dock.js`)
- `js/tools/music.js`: the Music tool; `js/views/music-setup.js`: Settings → Music
- `js/lib/assistant/music-tools.js`: `music_play`, `music_control`, `music_now_playing`, `music_search`, `music_my_library`
- Preferences: `music` in `js/registry/tool-settings.js`
