import MediaPlayer
import UIKit

/// The user's library as the web remote browses it: albums, artists, the songs of a playlist, album or artist,
/// and album artwork. Free Apple ID APIs only (`MPMediaQuery`). IDs are persistentIDs as strings: a UInt64
/// doesn't fit a JavaScript number.
enum Library {
    /// Long lists go out in pages of this many items, so each message stays far below the server's 1 MiB limit.
    static let pageSize = 250

    static func albums() -> [[String: Any]] {
        (MPMediaQuery.albums().collections ?? []).compactMap { album in
            guard let rep = album.representativeItem else { return nil }
            var a: [String: Any] = [
                "id": String(rep.albumPersistentID),
                "title": rep.albumTitle ?? "",
                "artist": albumArtist(rep),
                "songs": album.count,
            ]
            if let artist = artistID(rep) { a["artistId"] = artist }
            return a
        }
    }

    /// The artists as the Music app lists them: by album artist, so a song credited "X feat. Y" sits under X. The
    /// compilations' album artist ("Various Artists") isn't one.
    static func artists() -> [[String: Any]] {
        (byAlbumArtist().collections ?? []).compactMap { artist in
            guard let rep = artist.representativeItem, !artist.items.allSatisfy(\.isCompilation) else { return nil }
            // the remote shows an artist with the artwork of one of its albums
            return ["id": String(albumArtistID(rep)), "name": albumArtist(rep), "genre": rep.genre ?? "",
                    "album": String(rep.albumPersistentID), "songs": artist.count]
        }
    }

    /// A playlist, album or artist, with its songs in the library's order.
    static func collection(_ kind: String?, _ id: String?) -> MPMediaItemCollection? {
        guard let id, let pid = UInt64(id) else { return nil }
        let query: MPMediaQuery
        let property: String
        switch kind {
        case "playlist": (query, property) = (.playlists(), MPMediaPlaylistPropertyPersistentID)
        case "album": (query, property) = (.albums(), MPMediaItemPropertyAlbumPersistentID)
        case "artist": (query, property) = (byAlbumArtist(), MPMediaItemPropertyAlbumArtistPersistentID)
        default: return nil
        }
        query.addFilterPredicate(MPMediaPropertyPredicate(value: NSNumber(value: pid), forProperty: property))
        if let found = query.collections?.first { return found }
        // a song with no album artist links its track artist (albumArtistID), as did every link before #31
        guard kind == "artist" else { return nil }
        let byTrack = MPMediaQuery.artists()
        byTrack.addFilterPredicate(MPMediaPropertyPredicate(value: NSNumber(value: pid), forProperty: MPMediaItemPropertyArtistPersistentID))
        return byTrack.collections?.first
    }

    /// A song in the library, or nil for one that isn't (a streamed song, for one).
    static func item(_ id: String?) -> MPMediaItem? {
        guard let id, let pid = UInt64(id) else { return nil }
        let query = MPMediaQuery.songs()
        query.addFilterPredicate(MPMediaPropertyPredicate(value: NSNumber(value: pid), forProperty: MPMediaItemPropertyPersistentID))
        return query.items?.first
    }

    static func song(_ item: MPMediaItem) -> [String: Any] {
        var s: [String: Any] = [
            "id": String(item.persistentID),
            "title": item.title ?? "",
            "artist": item.artist ?? "",
            "album": item.albumTitle ?? "",
            "duration": item.playbackDuration,
            "track": item.albumTrackNumber,
        ]
        if item.albumPersistentID != 0 { s["albumId"] = String(item.albumPersistentID) }
        if let artist = artistID(item) { s["artistId"] = artist }
        return s
    }

    /// What a page shows above the songs: the name, and an album's artist, genre and year.
    static func header(_ kind: String, _ list: MPMediaItemCollection) -> [String: Any] {
        guard let rep = list.representativeItem else { return ["name": (list as? MPMediaPlaylist)?.name ?? ""] }
        switch kind {
        case "playlist": return ["name": (list as? MPMediaPlaylist)?.name ?? ""]
        case "artist": return ["name": albumArtist(rep)]
        default:
            var h: [String: Any] = ["name": rep.albumTitle ?? "", "artist": albumArtist(rep), "genre": rep.genre ?? ""]
            if let artist = artistID(rep) { h["artistId"] = artist }
            if let date = rep.releaseDate { h["year"] = Calendar.current.component(.year, from: date) }
            return h
        }
    }

    /// The album and artist of the song playing, when it is in the library; a streamed song has neither to open.
    static func ids(of item: MPMediaItem) -> [String: String] {
        guard self.item(String(item.persistentID)) != nil else { return [:] }
        // "itemId" lets the remote treat the song playing as a listed one: queue it, add it to a playlist
        var ids = ["itemId": String(item.persistentID)]
        if item.albumPersistentID != 0 { ids["albumId"] = String(item.albumPersistentID) }
        if let artist = artistID(item) { ids["artistId"] = artist }
        return ids
    }

    /// An album's cover as a 600 px JPEG data URL (around 100 kB), or "" when it has none: sharp in a grid on a
    /// 2x screen.
    static func artwork(_ albumID: String) -> String {
        let size = CGSize(width: 600, height: 600)
        guard let art = collection("album", albumID)?.items.lazy.compactMap(\.artwork).first,
              let image = art.image(at: size) else { return "" }
        // image(at:) may return a much larger image; redraw it at 1x so the message stays small
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        let small = UIGraphicsImageRenderer(size: size, format: format).image { _ in image.draw(in: CGRect(origin: .zero, size: size)) }
        return small.jpegData(compressionQuality: 0.7).map { "data:image/jpeg;base64," + $0.base64EncodedString() } ?? ""
    }

    /// The size to ask a cover for to get it whole; `bounds` is zero for some.
    static func fullSize(_ art: MPMediaItemArtwork) -> CGSize {
        art.bounds.width > 0 ? art.bounds.size : CGSize(width: 3000, height: 3000)
    }

    private static func albumArtist(_ item: MPMediaItem) -> String {
        item.albumArtist ?? item.artist ?? ""
    }

    /// Songs grouped by album artist, as the Music app's Artists list groups them; MPMediaQuery has no factory for it.
    private static func byAlbumArtist() -> MPMediaQuery {
        let query = MPMediaQuery.songs()
        query.groupingType = .albumArtist
        return query
    }

    /// The artist a song files under in the Music app's Artists list: its album artist, else its own artist.
    private static func albumArtistID(_ item: MPMediaItem) -> UInt64 {
        item.albumArtistPersistentID != 0 ? item.albumArtistPersistentID : item.artistPersistentID
    }

    /// The artist page a song or album links to: its album artist's, with all of that artist's songs, not the page of
    /// one credit ("X feat. Y"). A compilation's album artist ("Various Artists") has no page of its own.
    private static func artistID(_ item: MPMediaItem) -> String? {
        let id = albumArtistID(item)
        guard id != 0, !item.isCompilation else { return nil }
        return String(id)
    }
}
