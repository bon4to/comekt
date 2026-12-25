# Comekt

Self-hosted remote for Apple Music. The iPhone's Music app stays the player; `ios/` is middleware that obeys the server; `server/` relays WebSocket messages and serves the web remote, which is built from `web/`.

## Settled decisions

- **The Music app is the player.** The iOS app drives `MPMusicPlayerController.systemMusicPlayer` and stays alive in the background by looping silent audio (`Bridge.setUpSilence`). This was proven on a real iPhone (locked for 10 minutes, and paused for 5). Build on it.
- **No paid Apple Developer Program.** Everything must work with a free Apple ID. That excludes MusicKit and the Apple Music API (personal recommendations, catalog search, user playlist API). Catalog search uses the public iTunes Search API from the server.
- **Small on purpose.** Server: Go standard library plus `github.com/coder/websocket`. Web remote (`web/`): React, [Glisse](https://github.com/0kzh/glisse) for every glass surface and control, and shadcn/ui only for what Glisse lacks (Tooltip, Sonner, Skeleton, Kbd, Badge), built by Vite into one `index.html` that the server embeds with `go:embed` (issue #3). A new dependency or build step needs its reason stated in the pull request.
- **It looks like the Music app on macOS.** Warm greys, a flat sidebar with red icons, a floating glass player capsule, a Now Playing column on the right. One red: `--brand-text` for icons and text, `#E0223E` for fills. The logo is the glyph alone in the text colour, never the tile. No Apple logos or SF Symbols: icons are Lucide.

## Protocol

The code is the source of truth; these are the two ends to keep in sync.

- Browser to phone: `{"cmd": ...}`, sent through `send` in `web/src/store.tsx`, handled in `Bridge.handle` (`ios/Comekt/Bridge.swift`).
- Phone to browsers: `{"type": "state" | "cover" | "playlists" | "albums" | "artists" | "songs" | "artwork" | "error"}`, sent by `Bridge`, handled in `handle` in `web/src/store.tsx`. The server relays every one to every browser, and replays only the latest `state`, `cover` and `playlists` to a browser that connects later (`replayed` in `server/main.go`): the rest answer one browser's request.
- The library (`ios/Comekt/Library.swift`, free `MPMediaQuery` APIs only):
  - `albums` and `artists` ask for those lists; `songs` with `kind` (`playlist`, `album` or `artist`) and `id` asks for a collection's songs and its header. Lists come in pages of 250 with `offset` and `total`, which `join` in `web/src/lib/paged.ts` puts back together, so no message nears the server's read limit (16 MiB from the phone, 1 MiB from a browser).
  - `artwork` with an album `id` answers with one 600 px JPEG data URL. Lists never carry artwork: the browser asks per cover as it scrolls into view (`useThumb`) and caches it. Every artwork URL passes `image()` in `web/src/lib/image.ts`.
  - An artist is an album artist (`albumArtistPersistentID`), as the Music app's Artists list groups them: every `artistId` the phone sends, on songs, albums and the song playing, is the album artist's, so a credit like "X feat. Y" opens X's page. A compilation's songs and albums have none.
  - `playCollection` plays a collection from the top, from one song (`from`) or shuffled. `playNext`, `playLater` and `addToPlaylist` take a library song as `item` (its `persistentID`) and a catalog song as `id` (its store ID).
  - `state` carries `itemId`, `albumId` and `artistId` when the song playing is in the library, and `storeId`, empty for a song not from Apple Music. Without `itemId`, `albumId` and `artistId` are the catalog's store IDs: the phone looks the store ID up in the iTunes Search API (`lookUp` in `Bridge`), which also gives the artwork that streamed songs often lack. With them the song playing takes a listed song's menu (`playerMenu` in `web/src/player.tsx`).
  - The playing song's cover is full size, never shrunk: the remote's Now Playing panel and full screen player show it large. `state` carries it as `artwork`, an iTunes URL the browser loads from Apple, when the phone found the song in the catalog; else as `cover`, the number of a `cover` message the phone sends once per song (and again on reconnecting) with the whole JPEG. It never rides in every `state`: a full-size cover can be megabytes, and `state` goes out on every play, seek and volume change.
  - `state` carries `volume`, the phone's output volume from 0 to 1, and the phone sends it again when the volume buttons change it. `volume` with `value` sets it.
- The catalog (`server/main.go`, the public iTunes Search API, about 20 calls a minute per IP): `/api/search?q=` answers `{songs, artists, albums}` from one iTunes call, and `/api/lookup?id=` (a store ID, digits only) a catalog album or artist with its songs. iTunes' search leaves out some songs that an artist lookup lists (#1), so a search may add one artist's songs ahead of its own (`missedArtist`): an artist listed without its songs or albums, under a name unlike the query, costs one more call (the lookup); a query of two or more words that finds nothing costs two (an artist search by its first word, then the lookup). The remote ranks the answer itself (`rank` in `web/src/lib/rank.ts`) by a song's title, its artist, or both together: it hides weak matches, which keeps that artist's other songs out, and puts the section with the best match first. Catalog songs carry store IDs as `id`, `albumId` and `artistId`. No command queues several store IDs, so a catalog album's Play plays its first song; never send `playCollection` with a store ID.
- IDs travel as strings: a `persistentID` is a UInt64 and does not fit a JavaScript number.
- Every HTTP route passes through `auth` in `newServer` (`Authorization: Bearer` header, or `?token=` for browser WebSockets).
- Without `COMEKT_TOKEN` the server generates a token, keeps it in `<user config dir>/comekt/token`, and prints pairing links on every start. A pairing link carries the token in the fragment (`/#token=`), which browsers never send to a server; `/api/pair` returns it with a QR code, behind `auth`.
- The remote keeps its page in the fragment too (`#/search/artist/<id>`, `web/src/lib/route.ts`), so a reload stays on it. It reads a pairing token first, then replaces the fragment with the page, so the token never stays in the address bar.

## Gotchas

- `ios/Comekt.xcodeproj` is generated. Change `ios/project.yml`, then run `xcodegen generate` in `ios/`; edits made in Xcode's settings UI disappear on the next generate.
- Each release attaches `Comekt.ipa`, built unsigned by `ios/ipa.sh` (CI runs it too). People install it with a sideloading tool that signs it with their own free Apple ID, so nothing may need a paid entitlement.
- iOS behaviour is only verifiable on a real iPhone. An unsigned `xcodebuild` proves it compiles; report device behaviour as unverified until the user has tried it.
- Favorites (the star) use MediaPlayer's private favorite request in `ios/Comekt/Favorites.swift`, because the public API has none on a free Apple ID. Re-test it on a device after major iOS updates.
- Volume is set through the slider inside a hidden `MPVolumeView` in `Bridge`, because iOS has no API that sets the system volume (#18). Re-test it, with the phone locked, after major iOS updates.
- iOS exposes the current song only. The Music app's Up Next list is unreadable, so the web remote's queue shows only what Comekt queued, tracked in the browser (issue #9). It also doesn't say which playlist the Music app plays from: Go to Playlist shows only for one Comekt started. The remote matches the playing song by store ID when both sides have one, else by title and artist.
- The web remote shows only what the protocol carries. Home shows the library's playlists, albums and artists, not recommendations (#7); the Library's Songs and Recently Added wait for phone data (#8); the shuffle and repeat toggles and download show disabled.
- Glisse vs Tailwind: Glisse injects its CSS unlayered, which beats every Tailwind utility. `web/index.html` holds a `<style id="glisse-styles">` placeholder that stops the injection, and `web/src/index.css` imports Glisse's CSS into a cascade layer between Tailwind's base and its utilities. Style Glisse components with utility classes, not inline styles.
- `server/web/` is build output (gitignored but for its `.gitignore`). Without a build the server serves a page that says how to build it, so `go build` and `go test` work without Node.

## Workflow

`CONTRIBUTING.md` holds the checks to run, the branch model and the commit format. Read it before the first commit of a session.

- Branch from `develop` and open the pull request into `develop`. `main` receives only merges from `develop`.
- The PR title is the squash commit message and is checked by CI: `type(scope): lowercase summary`.
