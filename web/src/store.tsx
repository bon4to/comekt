import { createContext, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react'
import { toast } from 'sonner'
import { artwork, playlistArt, seedOf, starTile } from './lib/art'
import { image } from './lib/image'
import { join, type Paged } from './lib/paged'
import { hashOf, routeOf } from './lib/route'

// The protocol, kept in step with ios/Connect/Bridge.swift and server/main.go:
// - to the phone: {"cmd": ...}, sent through `send` below and handled in Bridge.handle;
// - from the phone: {"type": "state" | "cover" | "playlists" | "albums" | "artists" | "songs" | "artwork" | "error"},
//   handled in `handle` below. The server adds {"type": "phone", "online"} and replays the latest state, cover and
//   playlists when a browser connects. Lists come in pages ({offset, total}); answers to a request are relayed to every browser.
// IDs travel as strings: a persistentID is a UInt64, too big for a JavaScript number.

/**
 * A song. From /api/search and /api/lookup it is a catalog song: `id` is the Apple Music store ID that playNow and
 * friends take, and `albumId` and `artistId` are store IDs too. From the phone's library (`library`) all three are
 * persistentIDs. Either way the album and artist open: in the catalog or in the library.
 */
export type Song = {
  id: string
  title: string
  artist: string
  album: string
  artwork: string
  library?: boolean
  albumId?: string
  artistId?: string
  duration?: number
  track?: number
}
export type Playlist = { id: string; name: string }
export type Album = { id: string; title: string; artist: string; artistId?: string; songs: number }
/** `album` is one of the artist's albums, whose cover stands for the artist. */
export type Artist = { id: string; name: string; genre: string; album: string; songs: number }
export type Kind = 'playlist' | 'album' | 'artist'
/** Catalog albums and artists, from /api/search. iTunes has no artist pictures: an artist's is one of its covers. */
export type CatalogAlbum = { id: string; title: string; artist: string; artistId?: string; artwork: string }
export type CatalogArtist = { id: string; name: string; genre: string; artwork: string }
/** A catalog album or artist and its songs, from /api/lookup. */
export type CatalogPage = { name: string; artist?: string; artistId?: string; artwork?: string; genre?: string; year?: number; songs: Song[] }
/** Something in the library that plays as a whole: a playlist, an album or an artist. */
export type Collection = { kind: Kind; id: string }
/** A collection's page as the phone sends it: its header, and its songs joined from pages. */
export type Songs = Paged<Song> & { name: string; artist?: string; artistId?: string; genre?: string; year?: number }
/** The phone's `state`. `favorite` is null when nothing plays, and missing from an iPhone app older than the star. */
export type NowPlaying = {
  title: string
  artist: string
  album: string
  duration: number
  position: number
  playing: boolean
  /** The iPhone's volume, 0 to 1. Missing from older iPhone apps. */
  volume?: number
  /** The cover's iTunes URL, when the phone found it in the catalog. */
  artwork: string
  /** Else the number of the `cover` message that carries it whole, once per song. */
  cover?: string
  favorite?: boolean | null
  /** The song's Apple Music store ID, '' when it has none (a song not from Apple Music). Missing from older iPhone apps. */
  storeId?: string
  /** Set when the song is in the library. `itemId` is its persistentID. Without it, `albumId` and `artistId` are the
   *  catalog's store IDs, which a newer iPhone app looks up. */
  itemId?: string
  albumId?: string
  artistId?: string
}

export type View = 'home' | 'search' | 'playlists' | 'albums' | 'artists' | 'queue' | 'device' | 'settings'
/** A page: a view, or with `detail` set, one playlist, album or artist in it. Under Search that is a catalog album or artist. */
export type Route = { view: View; detail?: Collection }
/** Where each kind of collection lives in the sidebar. */
export const homeOf: Record<Kind, View> = { playlist: 'playlists', album: 'albums', artist: 'artists' }
const keyOf = (c: Collection) => `${c.kind}:${c.id}`
export type Sort = 'default' | 'title'
/** The server link and the phone behind it: offline when either is down. */
export type Link = 'connecting' | 'connected' | 'offline'

type Found = { songs: Song[]; artists: CatalogArtist[]; albums: CatalogAlbum[] }
const none: Found = { songs: [], artists: [], albums: [] }
/** A search needs this many characters: one letter matches half the catalog. */
export const minSearch = 2
// Answers to recent searches, by query in lowercase.
const answers = new Map<string, Found>()

const nothing: NowPlaying = { title: '', artist: '', album: '', duration: 0, position: 0, playing: false, artwork: '', favorite: null }

// A song is matched to the one playing by title and artist, or by store ID when both have one: a catalog song always
// does, the song playing does when it is from Apple Music.
// shortcut: two library songs with one title and artist look alike; send the playing item's persistentID if that bites.
const key = (s: { title: string; artist: string }) => `${s.title}\u0000${s.artist}`.toLowerCase()
const same = (s: Song, now: NowPlaying) => (!s.library && now.storeId ? s.id === now.storeId : key(s) === key(now))

/** The Music app's own Favorite Songs playlist: it gets the star cover and goes first, as in the Music app. */
export const isFavorites = (p: Playlist) => /^favou?rite songs$/i.test(p.name)
export const coverOf = (p: Playlist) => (isFavorites(p) ? starTile() : playlistArt(p.id))


/** An iTunes artwork URL at another size; they end in /100x100bb.jpg. */
export const sized = (url: string, px: number) => url.replace(/\/\d+x\d+bb\./, `/${px}x${px}bb.`)

// A pairing link carries the token in the fragment, which never reaches the server.
function savedToken() {
  const paired = new URLSearchParams(location.hash.slice(1)).get('token')
  if (paired) {
    localStorage.setItem('comektToken', paired)
    history.replaceState(null, '', location.pathname + location.search)
  }
  return localStorage.getItem('comektToken') ?? ''
}

const headers = (token: string) => ({ Authorization: `Bearer ${token}` })

/** A browser can't read why a WebSocket was refused, so an API route behind the same check tells a wrong token apart. */
async function rejected(token: string) {
  const res = await fetch(`/api/pair?origin=${encodeURIComponent(location.origin)}`, { headers: headers(token) }).catch(() => null)
  return res?.status === 401
}

// One remote per page, so the socket and the favorite's timer live at module level, outside React's render.
let socket: WebSocket | null = null
let favoriteTimer: ReturnType<typeof setTimeout> | undefined

function send(cmd: string, args: Record<string, unknown> = {}) {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ cmd, ...args }))
}

/** A list of strings kept in localStorage, newest first: playlists added to, and searches. */
function savedList(name: 'recentPlaylists' | 'recentSearches'): string[] {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(name) ?? '[]')
    return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : []
  } catch {
    return []
  }
}

/** How many searches Search lists before a query. */
const keptSearches = 10

/** How many playlists a menu lists before "More Playlists…". */
const menuLists = 5

// Album covers, asked of the phone one at a time as they scroll into view. They live outside React's state so an
// arriving cover re-renders only the images that show it (useSyncExternalStore), not every row of a long list.
const thumbs = new Map<string, string>() // album persistentID: data URL, or '' when the album has none
const asked = new Set<string>()
const watchers = new Set<() => void>()
const watch = (f: () => void) => {
  watchers.add(f)
  return () => void watchers.delete(f)
}

/**
 * An album's cover from the phone, and a ref for the element that shows it. The cover is asked for once that
 * element has been on screen for a moment, so scrolling past a long list asks for nothing. undefined until known.
 */
export function useThumb(album: string | undefined, live: boolean) {
  const [el, ref] = useState<HTMLElement | null>(null)
  const src = useSyncExternalStore(watch, () => (album ? thumbs.get(album) : undefined))
  useEffect(() => {
    if (!album || !el || !live || src !== undefined || asked.has(album)) return
    let wait: ReturnType<typeof setTimeout> | undefined
    const seen = new IntersectionObserver(([e]) => {
      clearTimeout(wait)
      if (!e.isIntersecting) return
      wait = setTimeout(() => {
        seen.disconnect()
        if (asked.has(album) || thumbs.has(album)) return
        asked.add(album)
        send('artwork', { id: album })
      }, 150)
    })
    seen.observe(el)
    return () => {
      clearTimeout(wait)
      seen.disconnect()
    }
  }, [album, el, live, src])
  return [ref, src] as const
}

// Catalog albums and artists opened from search, by store ID: one iTunes lookup each, kept for Back.
const lookups = new Map<string, CatalogPage>()

/** A catalog album or artist and its songs: undefined while it loads, null when it couldn't. */
export function useLookup(id: string) {
  const { token } = useApp()
  const [page, setPage] = useState(() => lookups.get(id))
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (lookups.has(id) || !token) return
    const ctl = new AbortController()
    fetch(`/api/lookup?id=${encodeURIComponent(id)}`, { headers: headers(token), signal: ctl.signal })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(`The server answered ${res.status}.`))))
      .then((p: CatalogPage) => {
        const got = { ...p, artwork: image(p.artwork && sized(p.artwork, 600)), songs: p.songs.map(catalogSong) }
        lookups.set(id, got)
        setPage(got)
      })
      .catch((e: Error) => {
        if (ctl.signal.aborted) return
        setFailed(true)
        toast.error('Couldn’t load it from the catalog', { description: e.message })
      })
    return () => ctl.abort()
  }, [id, token])
  return page ?? (failed ? null : undefined)
}

const catalogSong = (s: Song): Song => ({ ...s, artwork: image(s.artwork) })

/** Asks the phone for a list: `albums`, `artists`, or the songs of a collection. Quietly does nothing offline. */
export const request = (cmd: 'albums' | 'artists' | 'songs', c?: Collection) => send(cmd, c ?? {})

type RawSong = Omit<Song, 'artwork' | 'library'>
const librarySong = (s: RawSong): Song => ({ ...s, artwork: '', library: true })

function useStore() {
  const [token, setToken] = useState(savedToken)
  const [tokenOpen, setTokenOpen] = useState(!token)
  const [tokenRejected, setTokenRejected] = useState(false)
  /** The song whose "More Playlists…" picker is open. */
  const [picking, setPicking] = useState<Song | null>(null)
  /** Playlist IDs most recently added to; menus offer these before the rest. */
  const [recentLists, setRecentLists] = useState(() => savedList('recentPlaylists'))
  /** Searches that found something, newest first. */
  const [searches, setSearches] = useState(() => savedList('recentSearches'))
  useEffect(() => localStorage.setItem('recentSearches', JSON.stringify(searches)), [searches])
  /** 'system', or the id of a theme in lib/theme.ts. */
  const [appearance, setAppearance] = useState(() => localStorage.getItem('comektTheme') ?? 'system')
  useEffect(() => localStorage.setItem('comektTheme', appearance), [appearance])
  const [attempt, setAttempt] = useState(0)
  const [server, setServer] = useState<'connecting' | 'open' | 'closed'>('connecting')
  const [phone, setPhone] = useState<boolean | null>(null)
  const [now, setNow] = useState(nothing)
  /** The last cover the phone sent whole, and its number. */
  const [cover, setCover] = useState({ id: '', url: '' })
  const [stateAt, setStateAt] = useState(0)
  const [playlists, setPlaylists] = useState<Playlist[] | null>(null)
  const [albums, setAlbums] = useState<Paged<Album>>()
  const [artists, setArtists] = useState<Paged<Artist>>()
  /** Songs of each playlist, album or artist opened, by keyOf. */
  const [pages, setPages] = useState(new Map<string, Songs>())
  const [favoritePending, setFavoritePending] = useState<boolean | null>(null)
  const [queue, setQueue] = useState<Song[]>([])
  /** What the Music app plays from, when Comekt started it: Go to Playlist and the panel's title. */
  const [context, setContext] = useState<(Collection & { name: string }) | null>(null)
  const [route, setRoute] = useState<Route>(() => routeOf(location.hash))
  const [history, setHistory] = useState<Route[]>([])
  // the page lives in the URL, so a reload stays on it; replaced, not pushed, as Back is the toolbar's
  useEffect(() => {
    window.history.replaceState(null, '', hashOf(route))
  }, [route])
  const [query, setQuery] = useState('')
  /** The last answer from /api/search, and the query it answers. */
  const [found, setFound] = useState<{ q: string } & Found>({ q: '', ...none })
  /** Songs met in search results, to find the store ID and iTunes artwork of the song playing. */
  const [seen, setSeen] = useState(new Map<string, Song>())
  const [find, setFind] = useState('')
  const [sort, setSort] = useState<Sort>('default')
  const [panel, setPanel] = useState(false)
  useEffect(() => {
    if (!token) return
    let ws: WebSocket
    let retry: ReturnType<typeof setTimeout>
    let stopped = false
    const handle = (msg: { type: string } & Record<string, unknown>) => {
      if (msg.type === 'phone') {
        setPhone(msg.online as boolean)
        asked.clear() // a cover asked of a phone that left won't come; ask again
        if (msg.online) ws.send(JSON.stringify({ cmd: 'playlists' }))
      } else if (msg.type === 'state') {
        const s = { ...(msg as unknown as NowPlaying), artwork: image(msg.artwork) }
        setNow(s)
        setStateAt(Date.now())
        setFavoritePending((p) => (s.favorite === p ? null : p))
        // Comekt's songs leave Up Next as they start; one found further down means the ones before it played.
        setQueue((q) => {
          const i = q.findIndex((x) => same(x, s))
          return i < 0 ? q : q.slice(i + 1)
        })
      } else if (msg.type === 'cover') {
        setCover({ id: msg.id as string, url: image(msg.artwork) })
      } else if (msg.type === 'playlists') {
        const items = msg.items as Playlist[]
        setPlaylists([...items.filter(isFavorites), ...items.filter((p) => !isFavorites(p))])
      } else if (msg.type === 'albums' || msg.type === 'artists') {
        const add = <T,>(l: Paged<T> | undefined) => join(l, msg.offset as number, msg.items as T[], msg.total as number)
        if (msg.type === 'albums') setAlbums(add<Album>)
        else setArtists(add<Artist>)
      } else if (msg.type === 'songs') {
        const { type: _, items, offset, total, kind, id, ...header } = msg
        const k = keyOf({ kind: kind as Kind, id: id as string })
        setPages((m) => {
          const joined = join(m.get(k), offset as number, (items as RawSong[]).map(librarySong), total as number)
          return joined ? new Map(m).set(k, { ...(header as Omit<Songs, keyof Paged<Song>>), ...joined }) : m
        })
      } else if (msg.type === 'artwork') {
        thumbs.set(msg.id as string, image(msg.artwork))
        asked.delete(msg.id as string)
        watchers.forEach((f) => f())
      } else if (msg.type === 'error') {
        setFavoritePending(null) // a failed favorite falls back to the phone's real state
        toast.error(msg.message as string)
      }
    }
    const open = () => {
      let opened = false
      ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws?token=${encodeURIComponent(token)}`)
      socket = ws
      setServer('connecting')
      ws.onopen = () => {
        opened = true
        setServer('open')
      }
      ws.onmessage = (e) => handle(JSON.parse(e.data))
      ws.onclose = async () => {
        if (stopped) return
        asked.clear()
        setServer('closed')
        setPhone(null)
        if (!opened && (await rejected(token))) {
          setTokenRejected(true)
          setTokenOpen(true)
          return
        }
        retry = setTimeout(open, 2000)
      }
    }
    open()
    return () => {
      stopped = true
      clearTimeout(retry)
      ws.close()
    }
  }, [token, attempt])

  // Search as the user types, a moment after the last key, from two characters on. A newer query aborts the older
  // one's request, and a query already answered (typing back over it) is answered again from memory.
  const q = query.trim()
  const term = q.length >= minSearch ? q : ''
  const cached = answers.get(term.toLowerCase())
  useEffect(() => {
    if (!term || !token || answers.has(term.toLowerCase())) return
    const ctl = new AbortController()
    const t = setTimeout(async () => {
      let f = none
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(term)}`, { headers: headers(token), signal: ctl.signal })
        if (!res.ok) throw new Error(`The server answered ${res.status}.`)
        const got = (await res.json()) as Found
        // a tile is about 200 px wide: iTunes' 100 px covers would blur
        const big = (url: string) => image(url && sized(url, 400))
        f = {
          songs: got.songs.map(catalogSong),
          artists: got.artists.map((a) => ({ ...a, artwork: big(a.artwork) })),
          albums: got.albums.map((a) => ({ ...a, artwork: big(a.artwork) })),
        }
        answers.set(term.toLowerCase(), f)
        if (answers.size > 50) answers.delete(answers.keys().next().value!)
      } catch (e) {
        if (ctl.signal.aborted) return
        toast.error('Search failed', { description: e instanceof Error ? e.message : String(e) })
      }
      setFound({ q: term, ...f })
      // typing on past a pause found "radio" before "radiohead": the longer search replaces the one it starts with
      if (f.songs.length || f.artists.length || f.albums.length)
        setSearches((old) => [term, ...old.filter((o) => !term.toLowerCase().startsWith(o.toLowerCase()))].slice(0, keptSearches))
      setSeen((m) => new Map([...m, ...f.songs.map((s) => [key(s), s] as const)]))
    }, 300)
    return () => {
      clearTimeout(t)
      ctl.abort()
    }
  }, [term, token])
  const results = cached ? { q: term, ...cached } : found

  /** Why commands can't reach the phone, if they can't. */
  const down: 'unpaired' | 'server' | 'phone' | null = !token || tokenRejected ? 'unpaired' : server === 'closed' ? 'server' : phone === false ? 'phone' : null
  const link: Link = down ? 'offline' : server === 'open' && phone ? 'connected' : 'connecting'
  const offline = link !== 'connected'
  /** Whether a command can reach the phone; says why not when it can't. */
  const live = () => {
    if (offline)
      toast.error(down === 'phone' ? 'iPhone offline' : down === 'server' ? 'Server unreachable' : 'Not connected', {
        description:
          down === 'phone' ? 'Open Comekt on your iPhone, then try again.' : down === 'server' ? 'Comekt is retrying the connection.' : 'Enter the server’s token first.',
      })
    return !offline
  }

  const playing = now.title ? now : null
  const match = playing ? seen.get(key(playing)) : undefined
  // The song playing as a listed song, so it takes the same actions: the library's when the phone finds it there,
  // else Apple Music's by store ID, else a search match by title and artist.
  const named = playing && { title: playing.title, artist: playing.artist, album: playing.album }
  const known: Song | undefined = playing?.itemId
    ? { ...named!, id: playing.itemId, library: true, artwork: '', albumId: playing.albumId, artistId: playing.artistId }
    : playing?.storeId
      ? { albumId: playing.albumId, artistId: playing.artistId, ...match, ...named!, id: playing.storeId, artwork: match?.artwork ?? '' }
      : match
  // null hides the star: nothing plays, or the iPhone app predates it
  const favorite = now.favorite == null ? null : (favoritePending ?? now.favorite)

  const go = (r: Route) => {
    setFind('')
    setHistory([...history, route].slice(-30))
    setRoute(r)
  }

  return {
    link,
    down,
    offline,
    server,
    retry: () => setAttempt((n) => n + 1),
    token,
    tokenOpen,
    setTokenOpen,
    tokenRejected,
    connect: (t: string) => {
      localStorage.setItem('comektToken', t)
      setTokenRejected(false)
      setTokenOpen(false)
      setToken(t)
      setAttempt((n) => n + 1)
    },
    /** Forgets this browser's pairing. The reload also clears the library it showed, for a browser someone lent. */
    forget: () => {
      localStorage.removeItem('comektToken')
      location.reload()
    },
    appearance,
    setAppearance,

    /** What plays on the iPhone, or null when nothing does. */
    playing,
    stateAt,
    /** The song playing as a listed song, when the phone or a search names it: it takes a listed song's actions. */
    known,
    /** The playing song's cover at full size: iTunes', else the phone's, else a drawn one. '' while it is on its way:
     *  the phone sends a library song's whole, and looks an Apple Music song's up in the catalog. */
    art:
      image(now.artwork) ||
      (now.cover && now.cover === cover.id ? cover.url : '') ||
      image(known?.artwork && sized(known.artwork, 3000)) ||
      (now.storeId || now.cover ? '' : artwork(seedOf(now.album || now.title))),
    /** Shown optimistically from a click until the phone confirms; null hides the star. */
    favorite,
    isCurrent: (s: Song) => !!playing && same(s, playing),
    context,
    playlists,
    albums,
    artists,
    /** The songs of a playlist, album or artist, as far as the phone has sent them. */
    songsOf: (c: Collection) => pages.get(keyOf(c)),
    queue,

    route,
    go,
    /** Opens a playlist, album or artist page, under its own sidebar entry; a catalog one (by store ID) under Search. */
    open: (c: Collection, catalog = false) => go({ view: catalog ? 'search' : homeOf[c.kind], detail: c }),
    back: () => {
      setFind('')
      setRoute(history.at(-1) ?? { view: route.view })
      setHistory(history.slice(0, -1))
    },
    query,
    setQuery,
    searches,
    clearSearches: () => setSearches([]),
    /**
     * The catalog's answer to the search, and the query (`q`) it answers. While a newer query waits for its answer,
     * this is still the last one, so the page never flashes empty.
     */
    found: results,
    /** A search waits for its answer: the one shown is for another query. */
    searching: !!term && results.q !== term,
    find,
    setFind,
    sort,
    setSort,
    panel,
    setPanel,

    toggle: () => live() && send(now.playing ? 'pause' : 'play'),
    next: () => live() && send('next'),
    previous: () => live() && send('previous'),
    setVolume: (value: number) => live() && send('volume', { value }),
    seek: (position: number) => {
      if (!live()) return
      send('seek', { position })
      // hold the new position until the phone's next state confirms it
      setNow((n) => ({ ...n, position }))
      setStateAt(Date.now())
    },
    toggleFavorite: () => {
      if (!live()) return
      const value = !favorite
      send('favorite', { value })
      setFavoritePending(value)
      clearTimeout(favoriteTimer)
      // states sent before the phone finishes still carry the old value; give up waiting after 5 s
      favoriteTimer = setTimeout(() => setFavoritePending(null), 5000)
      if (value) toast('Added to Favorites', { duration: 2500 })
    },
    // Playing something new replaces the Music app's queue, Comekt's songs in it included.
    play: (song: Song) => {
      if (!live()) return
      send('playNow', { id: song.id })
      setQueue([])
      setContext(null)
    },
    /** Plays a playlist, album or artist from the top, from one of its songs, or shuffled. */
    playCollection: (c: Collection, name: string, opts: { from?: Song; shuffle?: boolean } = {}) => {
      if (!live()) return
      send('playCollection', { kind: c.kind, id: c.id, from: opts.from?.id, shuffle: !!opts.shuffle })
      setQueue([])
      setContext({ ...c, name })
    },
    // A library song travels as "item" (its persistentID), a catalog song as "id" (its store ID).
    playNext: (song: Song) => {
      if (!live()) return
      send('playNext', ref(song))
      setQueue((q) => [song, ...q])
      toast(`“${song.title}” plays next`)
    },
    playLater: (song: Song) => {
      if (!live()) return
      send('playLater', ref(song))
      setQueue((q) => [...q, song])
      toast(`“${song.title}” added to Up Next`)
    },
    addToPlaylist: (song: Song, p: Playlist) => {
      if (!live()) return
      send('addToPlaylist', { ...ref(song), playlist: p.id })
      toast(`Added “${song.title}” to ${p.name}`)
      const ids = [p.id, ...recentLists.filter((id) => id !== p.id)].slice(0, menuLists)
      setRecentLists(ids)
      localStorage.setItem('recentPlaylists', JSON.stringify(ids))
    },
    /** Up to five playlists for a menu: the ones added to last, then the phone's order. */
    menuPlaylists: (() => {
      const all = playlists ?? []
      const recent = recentLists.flatMap((id) => all.filter((p) => p.id === id))
      return [...recent, ...all.filter((p) => !recentLists.includes(p.id))].slice(0, menuLists)
    })(),
    picking,
    pickPlaylist: setPicking,
  }
}

const ref = (song: Song) => (song.library ? { item: song.id } : { id: song.id })

export type Store = ReturnType<typeof useStore>
const Ctx = createContext<Store | null>(null)

export function StoreProvider({ children }: { children: ReactNode }) {
  const store = useStore()
  return <Ctx.Provider value={store}>{children}</Ctx.Provider>
}

export const useApp = () => useContext(Ctx)!

export function useMedia(query: string) {
  const mq = useMemo(() => matchMedia(query), [query])
  const [on, setOn] = useState(mq.matches)
  useEffect(() => {
    const f = () => setOn(mq.matches)
    mq.addEventListener('change', f)
    return () => mq.removeEventListener('change', f)
  }, [mq])
  return on
}

/** Where the song is now: the phone reports it now and then, so it runs on locally while playing. */
export function usePosition() {
  const app = useApp()
  const [clock, setClock] = useState(0)
  const p = app.playing
  useEffect(() => {
    if (!p?.playing) return
    const t = setInterval(() => setClock(Date.now()), 500)
    return () => clearInterval(t)
  }, [p?.playing])
  if (!p) return 0
  // the clock lags a state that just arrived by up to one tick; until then it holds the reported position
  return Math.min(p.duration, p.position + (p.playing ? Math.max(0, clock - app.stateAt) / 1000 : 0))
}
