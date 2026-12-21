<img src="assets/icon.svg" width="64" height="64" alt="">

# Comekt - Spotify Connect for Apple Music

[![CI](https://github.com/bon4to/comekt/actions/workflows/ci.yml/badge.svg?branch=develop)](https://github.com/bon4to/comekt/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/bon4to/comekt)](https://github.com/bon4to/comekt/releases/latest)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Control the Music app on your iPhone from any browser. Self-hosted and free: no paid Apple developer account, no cloud service.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/screenshots/remote-dark.png">
  <img src="assets/screenshots/remote-light.png" width="480" alt="Web remote: catalog search results, the floating player and the Now Playing panel">
</picture>

## Features

- Now playing with artwork, play/pause, previous/next and seek
- Search Apple Music for artists, albums and songs, then play now, play next or add to the end of the queue
- Browse your library's playlists, albums and artists, and play any of them from the top, shuffled or from one song
- Add a song to a playlist, or go from the song playing to its album or artist
- Pair the phone and browsers by scanning a QR code
- Keeps working while the iPhone is locked

## How it works

```
iPhone app ──WebSocket──▶ server (Go) ◀──WebSocket── browser
drives Music.app          relay + web remote         remote
```

- The Music app stays the player. The iPhone app is only middleware: it takes commands from the server and reports what's playing.
- The phone connects out to the server, so it needs no open port.
- The server is one binary that relays messages and serves the web remote. Search uses the public iTunes Search API.

## Requirements

- An iPhone on iOS 17 or later, with an Apple Music subscription to play songs from the catalog
- A Mac with Xcode, to install the iPhone app. A free Apple ID works.
- A computer on the same network to run the server: macOS, Linux or Windows, or anything that runs Docker

## Quick start

1. [Install the iPhone app](#iphone-app).
2. Download `comekt` for your system from [Releases](https://github.com/bon4to/comekt/releases/latest), unpack it and run `./comekt`. It prints a link and a QR code.
3. Open the link on this computer. The web remote opens, already paired.
4. On the iPhone, open Comekt, tap **Scan QR code** and scan the code.

## Installation

### iPhone app

1. `brew install xcodegen`, then `cd ios && xcodegen generate` and open `Comekt.xcodeproj`.
2. Target **Comekt** → Signing & Capabilities: pick your team and set your own bundle ID.
3. Run it on your iPhone and allow Apple Music access.
4. Tap **Scan QR code** and scan the code from the server. Or tap **Enter address and token**, type the server URL (`http://<server-ip>:8080`) and token, and tap Done.

Once paired, the app shows what the Music app plays. Tap **Open in Music** to switch to it.

With a free Apple ID the app stops opening after 7 days. Run it from Xcode again to renew it.

### Server

**Binary.** Download the archive for your system from [Releases](https://github.com/bon4to/comekt/releases/latest), unpack it and run `./comekt`.

- macOS blocks a downloaded binary until you run `xattr -d com.apple.quarantine comekt`.
- Windows asks to allow it through the firewall. Allow private networks.

**Docker.**

```sh
export COMEKT_TOKEN=$(openssl rand -hex 24)   # keep this, the browser needs it once
docker run -d --restart unless-stopped -p 8080:8080 -e COMEKT_TOKEN ghcr.io/bon4to/comekt
```

Open `http://<server-ip>:8080` (not `localhost`), enter the token, then pair the iPhone with **Pair a device**. Inside Docker the server can't see your network address, so the QR code is only right when the page is opened through it.

**From source.** Needs Go and Node: `cd web && npm ci && npm run build`, then `cd ../server && go run .`. Or with Docker Compose, which builds both: `COMEKT_TOKEN=... docker compose up -d`.

## Configuration

Without any configuration, the server generates a token on first start and prints a pairing link and QR code on every start. To pair another phone or browser later, use **Pair a device** in the web remote.

The token is kept in your config folder: `~/Library/Application Support/comekt/token` on macOS, `~/.config/comekt/token` on Linux, `%AppData%\comekt\token` on Windows. Delete it and restart to unpair every device.

Environment variables override the defaults:

| Variable | Default | Description |
|---|---|---|
| `COMEKT_TOKEN` | generated | Shared secret for the phone and browsers. When set, no token file is saved and no pairing link is printed. |
| `COMEKT_ADDR` | `:8080` | Listen address |
| `COMEKT_COUNTRY` | `us` | Apple Music storefront used for search |

## Remote access

Away from home, reach the server through [Tailscale](https://tailscale.com) rather than opening a port: `tailscale serve 8080` gives it an HTTPS address on your tailnet. If you expose it any other way, put it behind HTTPS.

## Limitations

- iOS doesn't expose the Up Next list, so the remote's queue shows only the songs it queued itself ([#9](https://github.com/bon4to/comekt/issues/9)).
- The library has no Songs list yet ([#8](https://github.com/bon4to/comekt/issues/8)), and Home shows the library, not recommendations ([#7](https://github.com/bon4to/comekt/issues/7)). A song streamed from Apple Music and not in the library has no album or artist page.
- The app plays silent audio in the background so iOS doesn't suspend it. Force-quitting the app disconnects the remote.
- Search uses the public iTunes Search API, which misses some songs ([#1](https://github.com/bon4to/comekt/issues/1)).
- Add-to-playlist uses a deprecated API and may only work for some playlists.

## Roadmap

Planned work is tracked in [issues](https://github.com/bon4to/comekt/issues). Next up: the rest of the library ([#8](https://github.com/bon4to/comekt/issues/8)), a queue view ([#9](https://github.com/bon4to/comekt/issues/9)), the computer's Now Playing and media keys ([#17](https://github.com/bon4to/comekt/issues/17)), and volume control ([#18](https://github.com/bon4to/comekt/issues/18)).

## Contributing

Bug reports and pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) for how to run, test and submit changes.

## Security

The token is the only credential, and on your home network traffic is plain HTTP. Use HTTPS beyond it. To report a vulnerability, see [SECURITY.md](SECURITY.md).

## Support

Comekt is free. If it's useful to you, you can [buy me a coffee](https://buymeacoffee.com/bon4to).

## License

[MIT](LICENSE)

Comekt is not affiliated with Apple or Spotify. Apple Music is a trademark of Apple Inc. Spotify Connect is a trademark of Spotify AB.
