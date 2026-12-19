import AVFoundation
@preconcurrency import MediaPlayer
import UIKit

/// The song the Music app plays, as this app's own screen shows it.
struct NowPlaying {
    let title, artist, album: String
    let artwork: UIImage?
    let tint: UIColor? // the artwork's average colour, for the backdrop
}

/// Connects to the self-hosted server and drives the Music app on its behalf.
@MainActor
final class Bridge: ObservableObject {
    @Published private(set) var running = false
    @Published private(set) var connected = false
    @Published var problem: String? // why the bridge isn't connected, in words for the user; nil when nothing is wrong
    @Published private(set) var song: NowPlaying?

    private let player = MPMusicPlayerController.systemMusicPlayer
    private let engine = AVAudioEngine()
    private var request: URLRequest?
    private var socket: URLSessionWebSocketTask?
    private var pingTimer: Timer?
    // which song the cover and IDs below belong to; a streamed song's persistentID alone doesn't always change with it
    private var songKey = ""
    private var cover: UIImage? // the current song's artwork, found once per song
    private var tint: UIColor?
    private var artwork = "" // the cover's iTunes URL, for the remotes, when it came from the catalog
    // else the cover itself, sent once per song as its own message and named in every state by its number
    private var coverMessage: [String: Any]?
    private var covers = 0
    private var libraryIDs: [String: String] = [:] // the current song's album and artist, if it is in the library
    private var catalogIDs: [String: String] = [:] // else its album and artist in the catalog, as store IDs
    // shortcut: iOS has no API that sets the system volume; this view's own slider does (issue #18). If an update breaks
    // it, try the deprecated MPMusicPlayerController.volume.
    private let volumeView = MPVolumeView(frame: .zero)
    private var volumeWatch: NSKeyValueObservation?

    init() {
        player.beginGeneratingPlaybackNotifications()
        let center = NotificationCenter.default
        for name in [Notification.Name.MPMusicPlayerControllerNowPlayingItemDidChange,
                     .MPMusicPlayerControllerPlaybackStateDidChange] {
            center.addObserver(forName: name, object: player, queue: .main) { [weak self] _ in
                MainActor.assumeIsolated { self?.sendState() }
            }
        }
        // a phone call stops our silent audio; restart it so iOS keeps the app alive
        center.addObserver(forName: AVAudioSession.interruptionNotification, object: nil, queue: .main) { [weak self] note in
            let type = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt
            guard type == AVAudioSession.InterruptionType.ended.rawValue else { return }
            MainActor.assumeIsolated { self?.startSilence() }
        }
        // the phone's volume buttons move the remotes' sliders too
        volumeWatch = AVAudioSession.sharedInstance().observe(\.outputVolume) { [weak self] _, _ in
            Task { @MainActor in self?.sendState() }
        }
        setUpSilence()
    }

    func start(server: String, token: String) {
        guard var comps = URLComponents(string: server.trimmingCharacters(in: .whitespaces)),
              let scheme = comps.scheme, comps.host != nil else {
            problem = "Enter a server URL like http://192.168.1.10:8080"
            return
        }
        comps.scheme = scheme == "https" || scheme == "wss" ? "wss" : "ws"
        comps.path = "/ws"
        comps.queryItems = [URLQueryItem(name: "role", value: "phone")]
        var req = URLRequest(url: comps.url!)
        req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")

        MPMediaLibrary.requestAuthorization { auth in
            Task { @MainActor in
                guard auth == .authorized else {
                    self.problem = "Allow Media & Apple Music access in Settings"
                    return
                }
                self.request = req
                self.running = true
                self.startSilence()
                self.connect()
            }
        }
    }

    func stop() {
        running = false
        pingTimer?.invalidate()
        socket?.cancel(with: .normalClosure, reason: nil)
        socket = nil
        engine.pause()
        connected = false
        problem = nil
    }

    // MARK: - Connection

    private func connect() {
        guard running, let request else { return }
        let task = URLSession.shared.webSocketTask(with: request)
        socket = task
        task.resume()
        connected = false
        receive(task)
        sendState()
        if let coverMessage { send(coverMessage) }
        sendPlaylists()

        pingTimer?.invalidate()
        ping(task)
        pingTimer = Timer.scheduledTimer(withTimeInterval: 20, repeats: true) { [weak self] _ in
            MainActor.assumeIsolated { self?.ping(task) }
        }
    }

    private func ping(_ task: URLSessionWebSocketTask) {
        task.sendPing { [weak self] error in
            Task { @MainActor in
                guard let self, task === self.socket else { return }
                if error == nil {
                    self.connected = true
                    self.problem = nil
                }
            }
        }
    }

    private func receive(_ task: URLSessionWebSocketTask) {
        task.receive { [weak self] result in
            Task { @MainActor in
                guard let self, task === self.socket else { return }
                switch result {
                case .success(.string(let text)):
                    self.handle(text)
                    self.receive(task)
                case .success:
                    self.receive(task)
                case .failure(let error):
                    self.socket = nil
                    self.connected = false
                    self.problem = "\(error.localizedDescription) Trying again in 3 seconds."
                    try? await Task.sleep(for: .seconds(3))
                    if self.socket == nil { self.connect() }
                }
            }
        }
    }

    private func send(_ message: [String: Any]) {
        guard let socket,
              let data = try? JSONSerialization.data(withJSONObject: message),
              let text = String(data: data, encoding: .utf8) else { return }
        socket.send(.string(text)) { _ in }
    }

    // MARK: - Commands

    private func handle(_ text: String) {
        guard let data = text.data(using: .utf8),
              let msg = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let cmd = msg["cmd"] as? String else { return }
        let id = msg["id"] as? String ?? ""

        switch cmd {
        case "play": player.play()
        case "pause": player.pause()
        case "next": player.skipToNextItem()
        case "previous":
            // match the Music app: restart the song unless it just began
            if player.currentPlaybackTime > 3 { player.skipToBeginning() } else { player.skipToPreviousItem() }
        case "seek": player.currentPlaybackTime = msg["position"] as? Double ?? 0
        case "volume":
            let slider = volumeView.subviews.lazy.compactMap { $0 as? UISlider }.first
            slider?.setValue(Float(max(0, min(1, msg["value"] as? Double ?? 0))), animated: false)
        case "playNow":
            player.setQueue(with: [id])
            player.play()
        case "playNext", "playLater":
            // a library song comes as "item", its persistentID; a catalog song as "id", its store ID
            let queue: MPMusicPlayerQueueDescriptor
            if let item = msg["item"] as? String {
                guard let song = Library.item(item) else { return sendError("Song not in the library") }
                queue = MPMusicPlayerMediaItemQueueDescriptor(itemCollection: MPMediaItemCollection(items: [song]))
            } else {
                queue = MPMusicPlayerStoreQueueDescriptor(storeIDs: [id])
            }
            if cmd == "playNext" { player.prepend(queue) } else { player.append(queue) }
        case "playCollection":
            guard let list = Library.collection(msg["kind"] as? String, id) else { return sendError("Not in the library") }
            // as in the Music app, Play turns shuffle off and Shuffle turns it on
            player.shuffleMode = msg["shuffle"] as? Bool == true ? .songs : .off
            let queue = MPMusicPlayerMediaItemQueueDescriptor(itemCollection: list)
            // the start goes in the queue: setting nowPlayingItem after setQueue races the Music app taking the queue
            if let from = msg["from"] as? String {
                queue.startItem = list.items.first { String($0.persistentID) == from }
            }
            player.setQueue(with: queue)
            // the Music app takes a queue asynchronously; play() before it has the whole one played only its first song
            player.prepareToPlay { error in
                Task { @MainActor in
                    if let error { self.sendError("Couldn’t queue it: \(error.localizedDescription)") }
                    self.player.play()
                    self.sendState()
                }
            }
        // Library lists and artwork answer the remote that asked; they change nothing, so no state follows.
        case "albums": return sendPages("albums", Library.albums())
        case "artists": return sendPages("artists", Library.artists())
        case "songs":
            let kind = msg["kind"] as? String ?? ""
            guard let list = Library.collection(kind, id) else { return sendError("Not in the library") }
            var fields = Library.header(kind, list)
            fields["kind"] = kind
            fields["id"] = id
            return sendPages("songs", list.items.map(Library.song), with: fields)
        case "artwork": return send(["type": "artwork", "id": id, "artwork": Library.artwork(id)])
        case "favorite":
            guard let item = player.nowPlayingItem else { return sendError("Nothing is playing") }
            Favorites.set(item, favorite: msg["value"] as? Bool ?? true) { error in
                Task { @MainActor in
                    if let error { self.sendError("Favorite failed: \(error)") }
                    self.sendState()
                }
            }
        case "playlists": sendPlaylists()
        case "playPlaylist":
            guard let list = playlist(id) else { return sendError("Playlist not found") }
            player.setQueue(with: list)
            player.play()
        case "addToPlaylist":
            guard let list = playlist(msg["playlist"] as? String) else { return sendError("Pick a playlist first") }
            let name = list.name ?? "playlist"
            let done: @Sendable (Error?) -> Void = { error in
                Task { @MainActor in
                    if let error { self.sendError("Add to \(name) failed: \(error.localizedDescription)") }
                }
            }
            // shortcut: deprecated MediaPlayer API, may only accept playlists this app created; move to MusicKit if it fails
            if let item = msg["item"] as? String {
                guard let song = Library.item(item) else { return sendError("Song not in the library") }
                list.add([song], completionHandler: done)
            } else {
                list.addItem(withProductID: id, completionHandler: done)
            }
        default: return
        }
        // the Music app applies commands asynchronously
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { self.sendState() }
    }

    private func sendError(_ message: String) {
        send(["type": "error", "message": message])
    }

    /// Sends a long list in pages of `Library.pageSize`, each with its offset and the total; the remote joins them.
    private func sendPages(_ type: String, _ items: [[String: Any]], with fields: [String: Any] = [:]) {
        var offset = 0
        repeat {
            var page = fields
            page["type"] = type
            page["items"] = Array(items[offset..<min(offset + Library.pageSize, items.count)])
            page["offset"] = offset
            page["total"] = items.count
            send(page)
            offset += Library.pageSize
        } while offset < items.count
    }

    // MARK: - State

    /// Sends the Music app's state to the remotes, and shows it on this app's own screen.
    func sendState() {
        let item = player.nowPlayingItem
        if let item, key(of: item) != songKey {
            songKey = key(of: item)
            libraryIDs = Library.ids(of: item)
            catalogIDs = [:]
            // a streamed song's artwork here is often missing or the song before's, and it has no album or artist to go
            // to: the catalog has all three
            setCover(libraryIDs.isEmpty ? nil : item.artwork.flatMap { $0.image(at: Library.fullSize($0)) })
            if item.playbackStoreID != "0", cover == nil || libraryIDs.isEmpty {
                lookUp(item.playbackStoreID, of: songKey)
            }
        }
        song = item.map { NowPlaying(title: $0.title ?? "", artist: $0.artist ?? "", album: $0.albumTitle ?? "",
                                     artwork: cover, tint: tint) }
        let position = player.currentPlaybackTime
        var state: [String: Any] = [
            "type": "state",
            "title": item?.title ?? "",
            "artist": item?.artist ?? "",
            "album": item?.albumTitle ?? "",
            "duration": item?.playbackDuration ?? 0,
            "position": position.isFinite ? position : 0,
            "playing": player.playbackState == .playing,
            "volume": AVAudioSession.sharedInstance().outputVolume,
            "artwork": item == nil ? "" : artwork,
            "favorite": item.map { Favorites.isFavorite($0) as Any } ?? NSNull(),
            // the Apple Music ID that playlists take; a song not from Apple Music has "0"
            "storeId": item.map { $0.playbackStoreID == "0" ? "" : $0.playbackStoreID } ?? "",
        ]
        // "itemId", "albumId" and "artistId": the library's IDs; without "itemId", the album and artist are the catalog's
        if item != nil { state.merge(libraryIDs.isEmpty ? catalogIDs : libraryIDs) { a, _ in a } }
        if item != nil, let id = coverMessage?["id"] { state["cover"] = id }
        send(state)
    }

    private func key(of item: MPMediaItem) -> String {
        [String(item.persistentID), item.playbackStoreID, item.title ?? "", item.artist ?? ""].joined(separator: "|")
    }

    /// Shows a cover here and on the remotes: by its iTunes `url` when the catalog gave it, else as the image itself,
    /// at full size. It travels once per song, not in every state: a full-size cover can be several megabytes.
    private func setCover(_ image: UIImage?, url: String = "") {
        cover = image
        tint = image?.averageColor
        artwork = url
        coverMessage = nil
        guard url.isEmpty, let data = image?.jpegData(compressionQuality: 0.9) else { return }
        covers += 1
        coverMessage = ["type": "cover", "id": String(covers), "artwork": "data:image/jpeg;base64," + data.base64EncodedString()]
        send(coverMessage!)
    }

    /// Finds a song's artwork, album and artist in the catalog, the public iTunes Search API, by its store ID.
    private func lookUp(_ storeID: String, of key: String) {
        var lookup = URLComponents(string: "https://itunes.apple.com/lookup")!
        // shortcut: assumes the Apple Music storefront is the phone's region; send the server's COMEKT_COUNTRY if they differ
        lookup.queryItems = [URLQueryItem(name: "id", value: storeID),
                             URLQueryItem(name: "country", value: Locale.current.region?.identifier ?? "US")]
        let url = lookup.url!
        Task {
            guard let data = try? await URLSession.shared.data(from: url).0,
                  let answer = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                  let song = (answer["results"] as? [[String: Any]])?.first else { return }
            for (name, field) in [("albumId", "collectionId"), ("artistId", "artistId")] {
                if let id = song[field] as? Int64, key == songKey { catalogIDs[name] = String(id) }
            }
            // iTunes serves any size, named in the file name: this screen's size here, the largest for the remotes,
            // which load it from Apple themselves
            if cover == nil, let small = song["artworkUrl100"] as? String,
               let screen = URL(string: small.replacingOccurrences(of: "100x100bb", with: "1000x1000bb")),
               let image = (try? await URLSession.shared.data(from: screen).0).flatMap(UIImage.init(data:)),
               key == songKey { // the song may have changed meanwhile
                setCover(image, url: small.replacingOccurrences(of: "100x100bb", with: "3000x3000bb"))
            }
            if key == songKey { sendState() }
        }
    }

    private var playlists: [MPMediaPlaylist] {
        (MPMediaQuery.playlists().collections as? [MPMediaPlaylist]) ?? []
    }

    private func playlist(_ id: String?) -> MPMediaPlaylist? {
        playlists.first { String($0.persistentID) == id }
    }

    private func sendPlaylists() {
        // IDs are strings: UInt64 doesn't fit in a JavaScript number
        send(["type": "playlists", "items": playlists.map { ["id": String($0.persistentID), "name": $0.name ?? ""] }])
    }

    // MARK: - Keep alive

    /// iOS suspends background apps that play no audio, which would cut the socket.
    /// Looping silence, mixed with the Music app, keeps this app running.
    private func setUpSilence() {
        let node = AVAudioPlayerNode()
        engine.attach(node)
        let format = engine.mainMixerNode.outputFormat(forBus: 0)
        engine.connect(node, to: engine.mainMixerNode, format: format)
        guard let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: 4096),
              let channels = buffer.floatChannelData else { return }
        buffer.frameLength = 4096
        for c in 0..<Int(format.channelCount) {
            channels[c].update(repeating: 0, count: Int(buffer.frameLength))
        }
        node.scheduleBuffer(buffer, at: nil, options: .loops)
    }

    private func startSilence() {
        guard running else { return }
        let session = AVAudioSession.sharedInstance()
        try? session.setCategory(.playback, options: .mixWithOthers)
        try? session.setActive(true)
        try? engine.start()
        (engine.attachedNodes.first { $0 is AVAudioPlayerNode } as? AVAudioPlayerNode)?.play()
    }
}
