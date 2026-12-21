# Product

<!-- impeccable:product-schema 1 -->

## Platform

adaptive

## Users

One person who runs their own Comekt server and listens through Apple Music on their iPhone. They control playback from a browser on another device (a laptop, a tablet, a TV) and keep the iPhone app running in the background as the bridge. They open the iPhone app to jump into the Music app to see or change what is playing. Pairing a server or changing its URL and token is rare.

## Product Purpose

Comekt is a self-hosted remote for Apple Music. The iPhone's Music app stays the player; the iOS app obeys the server and reports what plays; the server relays messages and serves the web remote. Success: the remote controls the phone's music from any browser on the network, and the phone app stays out of the way.

## Positioning

It drives the real Music app on the user's own iPhone, with a free Apple ID and no third-party cloud: their library, playlists and favorites, not a copy.

## Operating Context

The iPhone is usually locked, in a pocket or on a desk, with the iOS app in the background playing silent audio so iOS doesn't suspend it. The web remote is the daily surface. The iPhone app is a glance: open, see what is playing, tap through to Music, leave. It mentions the connection only when the server can't be reached.

## Capabilities and Constraints

- Surfaces: the web remote (`web/`, React, looks like the Music app on macOS) and the iOS app (`ios/`, SwiftUI, iOS 17+, iPhone only). No Android.
- No paid Apple Developer Program: no MusicKit, no Apple Music API. The iOS app uses `MPMusicPlayerController.systemMusicPlayer` and `MPMediaQuery` only.
- iOS exposes the current song only, never the Music app's Up Next list.
- The iPhone app pairs by scanning the server's QR code or by typing the server URL and token.
- The iPhone app's Now Playing opens the Music app from its one button; it carries no playback controls of its own (the Music app has them).

## Brand Commitments

- Name: Comekt. The logo is the mark (an m with an orbit and a star) alone in the text colour, never the tile; the tile is only the app icon.
- One red: `#E0223E` for fills on the web, a darker red for text and icons on light grounds and a lighter red on dark. The iPhone app fills with that text red too.
- Warm greys, not cool ones.
- No Apple logos. The web remote draws Lucide icons, not SF Symbols; the native app uses SF Symbols, as iOS apps do.

## Evidence on Hand

- App icon: `ios/Comekt/Assets.xcassets/AppIcon.appiconset/icon-1024.png`; mark: `assets/icon.svg`, `assets/logo.svg`.
- Web remote screenshots: `assets/screenshots/`.
- No testimonials, usage numbers or press. Do not invent any.

## Product Principles

1. The Music app is the player; Comekt never competes with it.
2. The phone app is a glance and a bridge: a door into Music, nothing to manage.
3. Small on purpose: no feature, dependency or setting without a stated reason.
4. Works with a free Apple ID, or it doesn't ship.
