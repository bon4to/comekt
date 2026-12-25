<img src="assets/icon.svg" width="64" height="64" alt="">

# Comekt - Spotify Connect for Apple Music

[![CI](https://github.com/bon4to/comekt/actions/workflows/ci.yml/badge.svg?branch=develop)](https://github.com/bon4to/comekt/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/bon4to/comekt)](https://github.com/bon4to/comekt/releases/latest)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Control the Music app on your iPhone from any browser. Self-hosted and free: no Mac, no paid Apple developer account, no cloud service.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/screenshots/remote-dark.png">
  <img src="assets/screenshots/remote-light.png" width="480" alt="Web remote: catalog search results, the floating player and the Now Playing panel">
</picture>

- Play, pause, skip, seek and set the volume, even with the iPhone locked
- Search Apple Music, then play now, play next or add to the queue
- Browse and play your library's playlists, albums and artists
- Favorite the song playing, or add a song to a playlist

## Setup

About 20 minutes, once. You need:

- An iPhone on iOS 17 or later. Playing songs from the catalog needs an Apple Music subscription.
- A computer on the same Wi-Fi: Windows, macOS or Linux.
- A USB cable and an Apple ID. A free one works.

### 1. Start the server (2 minutes)

1. Download `comekt` for your computer from [Releases](https://github.com/bon4to/comekt/releases/latest) and unpack it.
2. Run `./comekt` (`comekt.exe` on Windows).
   - Windows asks about the firewall: allow private networks.
   - macOS blocks the download until you run `xattr -d com.apple.quarantine comekt`.
3. Open the link it prints. The web remote opens, already paired.

Leave it running. The QR code it printed pairs the iPhone in part 3.

### 2. Install the iPhone app (15 minutes)

[SideStore](https://sidestore.io) installs the app and signs it with your Apple ID. It needs the computer only this once.

1. Install SideStore on the iPhone: follow [its guide](https://docs.sidestore.io/docs/installation/prerequisites) from Prerequisites to the end of Install.
2. On the iPhone, download [Comekt.ipa](https://github.com/bon4to/comekt/releases/latest/download/Comekt.ipa).
3. Open LocalDevVPN and tap **Connect**.
4. In SideStore, open **My Apps**, tap **+** and choose `Comekt.ipa`.

### 3. Pair the iPhone (1 minute)

1. Open Comekt and allow Apple Music access.
2. Tap **Scan QR code** and scan the code the server printed.

Done. Play a song from the browser.

- No QR code in sight? The web remote shows it under **Pair a device**. That also pairs another phone or browser later.
- No camera? Tap **Enter address and token** and type both.

## Renew the app every 7 days

Apple stops an app signed with a free Apple ID after 7 days. SideStore renews it in the background when it can. To renew it yourself:

1. Open LocalDevVPN and tap **Connect**.
2. In SideStore, open **My Apps** and tap the day counter beside Comekt.

A free Apple ID also allows 3 sideloaded apps on a phone at a time, SideStore included.

## Other ways to install

**iPhone app**

- [AltStore Classic](https://altstore.io) and [Sideloadly](https://sideloadly.io) install the same `Comekt.ipa` from Windows or macOS.
- With a Mac, build it in Xcode: see [CONTRIBUTING.md](CONTRIBUTING.md#run-it).

**Server**

- Docker:

  ```sh
  export COMEKT_TOKEN=$(openssl rand -hex 24)   # keep this, the browser needs it once
  docker run -d --restart unless-stopped -p 8080:8080 -e COMEKT_TOKEN ghcr.io/bon4to/comekt
  ```

  Open `http://<server-ip>:8080` (not `localhost`), enter the token, then pair the iPhone with **Pair a device**. Docker hides your network address from the server, so the QR code is only right on a page opened through that address.
- From source: see [CONTRIBUTING.md](CONTRIBUTING.md#run-it), or run `COMEKT_TOKEN=... docker compose up -d`, which builds everything.

## Configuration

The server needs none. It makes a token on first start and keeps it in your config folder:

- macOS: `~/Library/Application Support/comekt/token`
- Linux: `~/.config/comekt/token`
- Windows: `%AppData%\comekt\token`

Delete that file and restart to unpair every device.

| Variable | Default | Description |
|---|---|---|
| `COMEKT_TOKEN` | generated | Shared secret for the phone and browsers. When set, no token file is saved and no pairing link is printed. |
| `COMEKT_ADDR` | `:8080` | Listen address |
| `COMEKT_COUNTRY` | `us` | Apple Music storefront for search and catalog pages, as a two-letter country code (`pl`, `gb`). Set it to your Apple Music account's country: some songs exist in one storefront only. |

## How it works

```
iPhone app ──WebSocket──▶ server (Go) ◀──WebSocket── browser
drives Music.app          relay + web remote         remote
```

The Music app stays the player. The iPhone app only takes commands from the server and reports what's playing. It connects out to the server, so the phone needs no open port.

## Remote access

Away from home, reach the server through [Tailscale](https://tailscale.com) rather than opening a port: `tailscale serve 8080` gives it an HTTPS address on your tailnet. If you expose it any other way, put it behind HTTPS.

## Limitations

- iOS doesn't expose the Up Next list, so the remote's queue shows only the songs it queued itself ([#9](https://github.com/bon4to/comekt/issues/9)).
- The library has no Songs list yet, and Home shows the library, not recommendations ([#7](https://github.com/bon4to/comekt/issues/7)).
- The app plays silent audio in the background so iOS doesn't suspend it. Force-quitting the app disconnects the remote.
- Search uses the public iTunes Search API, which misses some songs ([#1](https://github.com/bon4to/comekt/issues/1)).
- Add-to-playlist uses a deprecated API and may only work for some playlists.

## Roadmap

Planned work is tracked in [issues](https://github.com/bon4to/comekt/issues). Next up: a queue view ([#9](https://github.com/bon4to/comekt/issues/9)) and the computer's Now Playing and media keys ([#17](https://github.com/bon4to/comekt/issues/17)).

## Contributing

Bug reports and pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) for how to run, test and submit changes.

## Security

The token is the only credential, and on your home network traffic is plain HTTP. Use HTTPS beyond it. To report a vulnerability, see [SECURITY.md](SECURITY.md).

## Support

Comekt is free. If it's useful to you, you can [buy me a coffee](https://buymeacoffee.com/bon4to).

## License

[MIT](LICENSE)

Comekt is not affiliated with Apple or Spotify. Apple Music is a trademark of Apple Inc. Spotify Connect is a trademark of Spotify AB.
