import { Button, Dialog, SegmentedControl, Select, type MenuEntry } from 'glisse'
import { ArrowDown, CircleAlert, House, ListEnd, ListMusic, MicVocal, Play, Search, SearchX, Shuffle, SquareStack, Star } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import { playlistArt } from './lib/art'
import { complete } from './lib/paged'
import { image } from './lib/image'
import { rank, type Kind } from './lib/rank'
import { themes } from './lib/theme'
import { coverOf, isFavorites, minSearch, request, sized, useApp, useLookup, useMedia, type Collection, type Song, type Store, type View } from './store'
import { Cover, Empty, grid, Note, OfflineBanner, PageTitle, SkeletonGrid, SkeletonRows, SongCover, SongTable, Tile, Tip, useGrow } from './ui'

/** What the toolbar calls each page, and what its find field searches. */
export const titles: Partial<Record<View, string>> = {
  artists: 'Artists',
  albums: 'Albums',
  playlists: 'All Playlists',
}

/** The lists the phone's Library tab switches between. */
export const libraryViews: View[] = ['playlists', 'albums', 'artists']

export function Page() {
  const app = useApp()
  const d = app.route.detail
  const views: Record<View, ReactNode> = {
    home: <Home />,
    search: <SearchView />,
    playlists: <PlaylistGrid />,
    albums: <AlbumGrid />,
    artists: <ArtistGrid />,
    queue: <QueueView />,
    device: <DeviceView />,
    settings: <SettingsView />,
  }
  return (
    <>
      <OfflineBanner />
      {!d ? (
        views[app.route.view]
      ) : app.route.view === 'search' ? (
        <CatalogDetail c={d} key={`${d.kind}:${d.id}`} />
      ) : (
        <Detail c={d} key={`${d.kind}:${d.id}`} />
      )}
    </>
  )
}

const matches = (q: string, ...fields: string[]) => fields.join(' ').toLowerCase().includes(q.trim().toLowerCase())
const byName = <T,>(list: T[], name: (x: T) => string) => [...list].sort((a, b) => name(a).localeCompare(name(b)))

/** Asks the phone for a list or a collection's songs when the page opens, and again when the phone comes back. */
function useRequest(ask: boolean, cmd: 'albums' | 'artists' | 'songs', c?: Collection) {
  const live = useApp().link === 'connected'
  useEffect(() => {
    if (live && ask) request(cmd, c)
  }, [live, ask, cmd, c])
}

const collectionMenu = (app: Store, c: Collection, name: string): MenuEntry[] => [
  { label: 'Play', icon: <Play />, onSelect: () => app.playCollection(c, name) },
  { label: 'Shuffle', icon: <Shuffle />, onSelect: () => app.playCollection(c, name, { shuffle: true }) },
]

const minutes = (songs: Song[]) => Math.round(songs.reduce((t, s) => t + (s.duration ?? 0), 0) / 60)

// ---------------------------------------------------------------- Search

/** A titled row of tiles that scrolls sideways, as the Music app's search shows artists and albums. */
/** Shift and a mouse wheel scroll a shelf sideways, which some browsers leave to the page as a vertical scroll. */
function sideways(el: HTMLDivElement | null) {
  if (!el) return
  const onWheel = (e: WheelEvent) => {
    // a trackpad, or a browser that turned it sideways already, sends deltaX
    if (!e.shiftKey || e.deltaX || !e.deltaY) return
    e.preventDefault()
    // scrollBy, not scrollLeft: the snap goes on to the next tile instead of back to the nearest
    el.scrollBy({ left: e.deltaY * (e.deltaMode === WheelEvent.DOM_DELTA_LINE ? 40 : 1) })
  }
  el.addEventListener('wheel', onWheel, { passive: false })
  return () => el.removeEventListener('wheel', onWheel)
}

function Shelf({ title, onMore, children }: { title: string; onMore?: () => void; children: ReactNode }) {
  return (
    <section className="mb-9">
      <div className="mb-3 flex items-baseline justify-between gap-4">
        <h2 className="text-[17px] font-bold">{title}</h2>
        {onMore && (
          <button type="button" onClick={onMore} className="text-[13px] font-medium text-brand hover:underline">
            See All
          </button>
        )}
      </div>
      {/* no "…" menu on these tiles: Glisse menus open inside their row and would be cut off */}
      <div ref={sideways} className="no-scrollbar -mr-8 -ml-[calc(2rem+var(--under,0px))] flex snap-x gap-5 overflow-x-auto scroll-pr-8 scroll-pl-[calc(2rem+var(--under,0px))] pr-8 pl-[calc(2rem+var(--under,0px))] pb-2 max-[600px]:-mx-4 max-[600px]:gap-3 max-[600px]:scroll-px-4 max-[600px]:px-4">
        {children}
      </div>
    </section>
  )
}

const shelfTile = 'w-[176px] shrink-0 snap-start max-[600px]:w-[140px]'

/** A search's shape while it waits out the debounce and the catalog: an Artists and an Albums shelf over songs. */
function SearchSkeleton({ label = 'Searching' }: { label?: string }) {
  return (
    <div aria-busy="true" aria-label={label}>
      {[true, false].map((round) => (
        <section key={String(round)} className="mb-9">
          <Skeleton className="mb-3 h-4 w-20" />
          <div className="-mx-8 flex gap-5 overflow-hidden px-8 pb-2 max-[600px]:-mx-4 max-[600px]:gap-3 max-[600px]:px-4">
            {Array.from({ length: 6 }, (_, i) => (
              <div key={i} className={cn(shelfTile, 'flex flex-col', round && 'items-center')}>
                <Skeleton className={cn('aspect-square w-full', round ? 'rounded-full' : 'rounded-lg')} />
                <Skeleton className="mt-2.5 h-3 w-3/4" />
                <Skeleton className="mt-1.5 h-2.5 w-1/2" />
              </div>
            ))}
          </div>
        </section>
      ))}
      <Skeleton className="mb-3 h-4 w-16" />
      <SkeletonRows n={6} />
    </div>
  )
}

/** How many tiles a Home shelf shows before its See All. */
const shelfMax = 12

/** The Music app's Home recommends from the Apple Music API, which needs the paid program (#7); Comekt's shows the
 *  iPhone's library. */
function Home() {
  const app = useApp()
  useRequest(!app.albums, 'albums')
  useRequest(!app.artists, 'artists')
  const lists = app.playlists ?? []
  const albums = app.albums?.items ?? []
  const artists = app.artists?.items ?? []
  const title = <PageTitle title="Home" />
  if (!lists.length && !albums.length && !artists.length)
    return (
      <>
        {title}
        {app.link === 'offline' ? (
          <Empty icon={<House />}>Your library shows here once the iPhone connects.</Empty>
        ) : (
          <SearchSkeleton label="Loading your library" />
        )}
      </>
    )
  return (
    <div>
      {title}
      {lists.length > 0 && (
        <Shelf title="Playlists" onMore={() => app.go({ view: 'playlists' })}>
          {lists.slice(0, shelfMax).map((p) => {
            const c: Collection = { kind: 'playlist', id: p.id }
            return <Tile key={p.id} className={shelfTile} title={p.name} src={coverOf(p)} onOpen={() => app.open(c)} onPlay={() => app.playCollection(c, p.name)} />
          })}
        </Shelf>
      )}
      {albums.length > 0 && (
        <Shelf title="Albums" onMore={() => app.go({ view: 'albums' })}>
          {albums.slice(0, shelfMax).map((a) => {
            const c: Collection = { kind: 'album', id: a.id }
            return (
              <Tile key={a.id} className={shelfTile} title={a.title} sub={a.artist} album={a.id} onOpen={() => app.open(c)} onPlay={() => app.playCollection(c, a.title)} />
            )
          })}
        </Shelf>
      )}
      {artists.length > 0 && (
        <Shelf title="Artists" onMore={() => app.go({ view: 'artists' })}>
          {artists.slice(0, shelfMax).map((a) => (
            <Tile key={a.id} round className={shelfTile} title={a.name} sub={a.genre} album={a.album} onOpen={() => app.open({ kind: 'artist', id: a.id })} />
          ))}
        </Shelf>
      )}
    </div>
  )
}

/** Search before a query: the searches that found something, newest first. */
function Recent() {
  const app = useApp()
  if (!app.searches.length) return <Empty icon={<Search />}>Search the catalog for artists, albums and songs.</Empty>
  return (
    <section>
      <div className="mb-1 flex items-baseline justify-between gap-4">
        <h2 className="text-[17px] font-bold">Recently Searched</h2>
        <button type="button" onClick={app.clearSearches} className="text-[13px] font-medium text-brand hover:underline">
          Clear
        </button>
      </div>
      <ul>
        {app.searches.map((q) => (
          <li key={q} className="border-b border-border/70 last:border-0">
            <button
              type="button"
              onClick={() => app.setQuery(q)}
              className="-mx-2 flex h-11 w-[calc(100%+1rem)] items-center gap-3 rounded-md px-2 text-start text-[15px] hover:bg-foreground/[0.055] focus-visible:outline-2 focus-visible:outline-ring"
            >
              <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              <span className="truncate">{q}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

function SearchView() {
  const app = useApp()
  const q = app.query.trim()
  const { found } = app
  // ranked against the query the results answer: a newer one's still on its way
  const r = rank(found.q, found)
  const sections: Record<Kind, ReactNode> = {
    artists: (
      <Shelf key="artists" title="Artists">
        {r.artists.map((a) => (
          <Tile key={a.id} round className={shelfTile} title={a.name} sub={a.genre} src={a.artwork} onOpen={() => app.open({ kind: 'artist', id: a.id }, true)} />
        ))}
      </Shelf>
    ),
    albums: (
      <Shelf key="albums" title="Albums">
        {r.albums.map((a) => (
          <Tile key={a.id} className={shelfTile} title={a.title} sub={a.artist} src={a.artwork} onOpen={() => app.open({ kind: 'album', id: a.id }, true)} />
        ))}
      </Shelf>
    ),
    songs: (
      <section key="songs" className="mb-9">
        <h2 className="mb-1 text-[17px] font-bold">Songs</h2>
        <SongTable songs={r.songs} />
      </section>
    ),
  }
  return (
    <>
      <PageTitle
        title="Search"
        sub={q.length < minSearch ? undefined : app.searching ? `Searching the catalog for “${q}”…` : `Results for “${found.q}” in the catalog`}
      />
      {q.length < minSearch ? (
        <Recent />
      ) : app.searching ? (
        <SearchSkeleton />
      ) : r.order.length ? (
        <div>{r.order.map((k) => sections[k])}</div>
      ) : (
        <Empty icon={<SearchX />}>Nothing in the catalog matches “{found.q}”.</Empty>
      )}
    </>
  )
}

// ---------------------------------------------------------------- Library

/** The phone has no sidebar: Library is a page with a segmented control over its lists. */
function LibraryHead() {
  const app = useApp()
  const phone = useMedia('(max-width: 600px)')
  if (!phone) return null
  return (
    <>
      <PageTitle title="Library" />
      <SegmentedControl
        // Glisse sizes its segments at 84px each; these fill the page's width, less its 1rem margins
        className="mb-5 w-full [--lg-tab-width:calc((100vw_-_2rem)/3)]"
        aria-label="Library"
        items={libraryViews.map((v) => ({ value: v, label: v === 'playlists' ? 'Playlists' : titles[v]! }))}
        value={app.route.view}
        onValueChange={(v) => app.go({ view: v as View })}
      />
    </>
  )
}

/** A grid that grows as it scrolls, so thousands of albums don't render at once. */
function Grid<T>({ items, children }: { items: T[]; children: (x: T) => ReactNode }) {
  const [count, more] = useGrow(items.length, 60)
  return (
    <>
      <div className={grid}>{items.slice(0, count).map(children)}</div>
      {more}
    </>
  )
}

function AlbumGrid() {
  const app = useApp()
  useRequest(!app.albums, 'albums')
  const all = app.albums?.items ?? []
  const list = (app.sort === 'title' ? byName(all, (a) => a.title) : all).filter((a) => matches(app.find, a.title, a.artist))
  return (
    <>
      <LibraryHead />
      {!app.albums ? (
        app.link === 'offline' ? <Empty icon={<SquareStack />}>Your albums show here once the iPhone connects.</Empty> : <SkeletonGrid />
      ) : list.length ? (
        <Grid items={list}>
          {(a) => {
            const c: Collection = { kind: 'album', id: a.id }
            return (
              <Tile
                key={a.id}
                title={a.title}
                sub={a.artist}
                album={a.id}
                onOpen={() => app.open(c)}
                onPlay={() => app.playCollection(c, a.title)}
                menu={collectionMenu(app, c, a.title)}
              />
            )
          }}
        </Grid>
      ) : app.find ? (
        <Empty icon={<SearchX />}>No albums match “{app.find}”.</Empty>
      ) : complete(app.albums) ? (
        <Empty icon={<SquareStack />}>No albums on your iPhone.</Empty>
      ) : (
        <SkeletonGrid />
      )}
    </>
  )
}

function ArtistGrid() {
  const app = useApp()
  useRequest(!app.artists, 'artists')
  const all = app.artists?.items ?? []
  const list = (app.sort === 'title' ? byName(all, (a) => a.name) : all).filter((a) => matches(app.find, a.name))
  return (
    <>
      <LibraryHead />
      {!app.artists ? (
        app.link === 'offline' ? <Empty icon={<MicVocal />}>Your artists show here once the iPhone connects.</Empty> : <SkeletonGrid />
      ) : list.length ? (
        <Grid items={list}>
          {(a) => <Tile key={a.id} round title={a.name} sub={a.genre} album={a.album} onOpen={() => app.open({ kind: 'artist', id: a.id })} />}
        </Grid>
      ) : app.find ? (
        <Empty icon={<SearchX />}>No artists match “{app.find}”.</Empty>
      ) : complete(app.artists) ? (
        <Empty icon={<MicVocal />}>No artists on your iPhone.</Empty>
      ) : (
        <SkeletonGrid />
      )}
    </>
  )
}

function PlaylistGrid() {
  const app = useApp()
  const all = app.playlists ?? []
  const list = (app.sort === 'title' ? byName(all, (p) => p.name) : all).filter((p) => matches(app.find, p.name))
  return (
    <>
      <LibraryHead />
      {!app.playlists ? (
        app.link === 'offline' ? <Empty icon={<ListMusic />}>Your playlists show here once the iPhone connects.</Empty> : <SkeletonGrid />
      ) : list.length ? (
        <div className={grid}>
          {list.map((p) => {
            const c: Collection = { kind: 'playlist', id: p.id }
            return (
              <Tile
                key={p.id}
                title={p.name}
                src={coverOf(p)}
                onOpen={() => app.open(c)}
                onPlay={() => app.playCollection(c, p.name)}
                menu={collectionMenu(app, c, p.name)}
              />
            )
          })}
        </div>
      ) : app.find ? (
        <Empty icon={<SearchX />}>No playlists match “{app.find}”.</Empty>
      ) : (
        <Empty icon={<ListMusic />}>No playlists on your iPhone.</Empty>
      )}
    </>
  )
}

// ---------------------------------------------------------------- Playlist, album, artist

/** Shuffle and Play, as the Music app puts them under a title; its Download shows disabled where it has one. */
function PlayButtons({ name, onPlay, onShuffle, download }: { name: string; onPlay: () => void; onShuffle?: () => void; download?: boolean }) {
  const phone = useMedia('(max-width: 600px)')
  return (
    <div className="flex items-center gap-3">
      {onShuffle && (
        <Tip label="Shuffle">
          <Button size="lg" icon={<Shuffle />} tint="var(--brand-text)" aria-label={`Shuffle ${name}`} onClick={onShuffle} />
        </Tip>
      )}
      <Button
        size="lg"
        icon={<Play fill="currentColor" />}
        tint="var(--brand-text)"
        className={cn('font-semibold', phone ? 'min-w-[140px]' : 'min-w-[168px]')}
        onClick={onPlay}
      >
        Play
      </Button>
      {/* Comekt can't download songs to the iPhone, so the Music app's Download shows disabled. */}
      {download && <Button size="lg" icon={<ArrowDown />} tint="var(--brand-text)" aria-label="Download (not available in Comekt)" disabled />}
    </div>
  )
}

/** A library collection's Play and Shuffle. */
const collectionButtons = (app: Store, c: Collection, name: string, download?: boolean) => (
  <PlayButtons
    name={name}
    onPlay={() => app.playCollection(c, name)}
    onShuffle={() => app.playCollection(c, name, { shuffle: true })}
    download={download}
  />
)

/** An album or playlist page's head: the cover, the name, the artist (a link when it has a page), a meta line and the buttons. */
function Head(props: { cover: ReactNode; name: string; star?: boolean; artist?: string; onArtist?: () => void; meta?: ReactNode; buttons: ReactNode }) {
  return (
    <header className="flex items-stretch gap-8 pt-2 pb-8 max-[600px]:flex-col max-[600px]:items-center max-[600px]:gap-5 max-[600px]:text-center">
      {props.cover}
      <div className="flex min-w-0 flex-1 flex-col max-[600px]:items-center">
        <div className="flex flex-1 flex-col justify-center py-2">
          {/* no name yet: the page is still loading */}
          {props.name ? (
            <h1 className="text-[30px] leading-tight font-bold tracking-tight">
              {props.name}
              {props.star && <Star className="ml-2 inline size-6 -translate-y-0.5 text-brand" fill="currentColor" strokeWidth={0} aria-label="Favorites" />}
            </h1>
          ) : (
            <Skeleton className="h-8 w-64 max-w-full" />
          )}
          {props.artist &&
            (props.onArtist ? (
              <button
                type="button"
                className="mt-0.5 self-start text-[22px] font-medium text-brand hover:underline max-[600px]:self-center"
                onClick={props.onArtist}
              >
                {props.artist}
              </button>
            ) : (
              <div className="mt-0.5 text-[22px] font-medium text-brand">{props.artist}</div>
            ))}
          {props.meta && <div className="mt-1.5 text-xs font-medium tracking-wide text-muted-foreground uppercase">{props.meta}</div>}
        </div>
        {props.buttons}
      </div>
    </header>
  )
}

const headArt = 'size-60 shrink-0 rounded-lg shadow-[0_12px_32px_rgb(0_0_0/0.32),0_2px_6px_rgb(0_0_0/0.18)] max-[600px]:size-64'

/** An album's closing line, as the Music app has under the last song. */
const AlbumFoot = ({ songs }: { songs: Song[] }) => (
  <p className="mt-6 px-2 text-xs text-muted-foreground">
    {songs.length} {songs.length === 1 ? 'song' : 'songs'}, {minutes(songs)} minutes
  </p>
)

/** A playlist, album or artist page. Its songs come from the phone when it opens. */
function Detail({ c }: { c: Collection }) {
  const app = useApp()
  useRequest(true, 'songs', c)
  const page = app.songsOf(c)
  const songs = page?.items ?? []
  const list = songs.filter((s) => matches(app.find, s.title, s.artist, s.album))
  const name =
    page?.name ||
    (c.kind === 'playlist'
      ? app.playlists?.find((p) => p.id === c.id)?.name
      : c.kind === 'album'
        ? app.albums?.items.find((a) => a.id === c.id)?.title
        : app.artists?.items.find((a) => a.id === c.id)?.name) ||
    ''
  const body = (cap?: number) =>
    !page ? (
      app.link === 'offline' ? <Empty icon={<Note />}>The songs show here once the iPhone connects.</Empty> : <SkeletonRows />
    ) : list.length ? (
      <SongTable songs={list.slice(0, cap)} from={{ c, name, artist: page.artist }} album={c.kind === 'album'} />
    ) : app.find ? (
      <Empty icon={<SearchX />}>No songs match “{app.find}”.</Empty>
    ) : complete(page) ? (
      <Empty icon={<Note />}>No songs here yet.</Empty>
    ) : (
      <SkeletonRows />
    )
  if (c.kind === 'artist')
    return (
      <ArtistPage
        key={c.id}
        name={name}
        songs={songs}
        // the Artists list names the artist's cover, and a song's album stands in until it loads
        hero={
          page === undefined ? (
            <Skeleton className={heroArt} />
          ) : (
            <Cover album={app.artists?.items.find((a) => a.id === c.id)?.album ?? songs[0]?.albumId} seed={name} className={heroArt} />
          )
        }
        buttons={collectionButtons(app, c, name)}
        body={body}
        tile={(id, s) => {
          const album: Collection = { kind: 'album', id }
          return (
            <Tile
              key={id}
              title={s.album}
              album={id}
              onOpen={() => app.open(album)}
              onPlay={() => app.playCollection(album, s.album)}
              menu={collectionMenu(app, album, s.album)}
            />
          )
        }}
      />
    )

  const album = c.kind === 'album' ? app.albums?.items.find((a) => a.id === c.id) : undefined
  const artist = page?.artist ?? album?.artist
  const artistId = page ? page.artistId : album?.artistId
  const playlist = c.kind === 'playlist' ? app.playlists?.find((p) => p.id === c.id) : undefined
  const meta =
    c.kind === 'album'
      ? [page?.genre, page?.year].filter(Boolean).join(' · ')
      : page && complete(page) && `${songs.length} ${songs.length === 1 ? 'song' : 'songs'}, ${minutes(songs)} min`
  return (
    <div>
      <Head
        cover={
          c.kind === 'album' ? (
            <Cover album={c.id} seed={name} backdrop className={headArt} />
          ) : (
            <img data-glisse-backdrop="" src={playlist ? coverOf(playlist) : playlistArt(c.id)} alt="" className={headArt} />
          )
        }
        name={name}
        star={!!playlist && isFavorites(playlist)}
        artist={artist}
        onArtist={artistId ? () => app.open({ kind: 'artist', id: artistId }) : undefined}
        meta={meta}
        buttons={collectionButtons(app, c, name, true)}
      />
      {body()}
      {c.kind === 'album' && page && complete(page) && songs.length > 0 && <AlbumFoot songs={songs} />}
    </div>
  )
}

/** An artist's picture behind the top of its page. Faces sit high in a portrait, so a wide crop keeps the top. */
const heroArt = 'size-full object-cover object-[center_25%]'

/** How many songs an artist page lists before "See More", so its albums stay in reach. */
const artistSongs = 5

/**
 * An artist, as the Music app shows one: the name, its songs, then its albums. `top` marks songs in catalog order,
 * which iTunes ranks by popularity; the library's come in the phone's order. `tile` draws an album.
 */
/**
 * Raises an artist page's bottom shade and blur (--p, from 0 to 1, in index.css) over the first half of the picture's
 * height of scroll, so they climb over the picture. A scroll listener, as Firefox has no scroll timelines.
 */
function shade(el: HTMLElement | null) {
  const view = el?.closest('.lg-scroll-view')
  if (!el || !view) return
  let frame = 0
  const set = () => {
    frame = 0
    el.style.setProperty('--p', String(Math.min(1, view.scrollTop / (el.offsetHeight / 2))))
  }
  const onScroll = () => {
    if (!frame) frame = requestAnimationFrame(set)
  }
  set()
  view.addEventListener('scroll', onScroll, { passive: true })
  return () => {
    cancelAnimationFrame(frame)
    view.removeEventListener('scroll', onScroll)
  }
}

function ArtistPage(props: {
  name: string
  songs: Song[]
  top?: boolean
  /** The artist's picture, behind the name and fading into the page, and again blurred for the sides. Not a Glisse
      backdrop: its glass would bend the bare picture, without the fade and the blur drawn over it. */
  hero: ReactNode
  buttons: ReactNode
  body: (cap?: number) => ReactNode
  tile: (id: string, first: Song) => ReactNode
}) {
  const app = useApp()
  const [all, setAll] = useState(false)
  // a find lists every match
  const cap = all || app.find ? undefined : artistSongs
  // an artist's albums are the albums its songs are on
  const albums = [...new Map(props.songs.filter((s) => s.albumId).map((s) => [s.albumId!, s])).entries()].filter(([, s]) => matches(app.find, s.album))
  const n = props.songs.length
  return (
    <div className="isolate [--hero:min(68vh,540px)] max-[600px]:[--hero:100vw]">
      {/* Pinned under the toolbar while the page scrolls over it, so it seems to slide down. The scroll view's top
          padding is taken back, as sticky counts from inside it; sticky is drawn off the main thread, so the scroll
          stays smooth. */}
      <div className="sticky top-[calc(-1*var(--lg-edge-top-size,0px))] -z-10 -mx-8 mt-[calc(-1*var(--lg-edge-top-size,0px)-0.25rem)] -mb-[var(--hero)] h-[var(--hero)] overflow-hidden max-[600px]:-mx-4 max-[600px]:mt-[calc(-1*var(--lg-edge-top-size,0px))]">
        {/* A wide window shows more of the picture through a narrower frame. Beyond it the picture mirrors itself out
            to the edges, blurred as one, so the seams don't show; the frame's sides fade into that. */}
        <div aria-hidden className="absolute inset-0 blur-2xl max-[600px]:hidden">
          <div className="absolute inset-y-0 left-1/2 w-full max-w-[860px] -translate-x-1/2">
            {props.hero}
            <div className="absolute inset-y-0 right-full w-full -scale-x-100">{props.hero}</div>
            <div className="absolute inset-y-0 left-full w-full -scale-x-100">{props.hero}</div>
          </div>
        </div>
        <div className="relative mx-auto h-full w-full max-w-[860px] mask-x-from-85% mask-x-to-100% max-[600px]:mask-none">{props.hero}</div>
      </div>
      <header ref={shade} className="hero-fade -mx-8 flex min-h-[var(--hero)] flex-col justify-end pt-[calc(var(--lg-edge-top-size,0px)+1.5rem)] pb-2 text-center max-[600px]:-mx-4">
        <h1 className="px-4 text-[34px] leading-tight font-bold tracking-tight">{props.name}</h1>
        <div className="mt-4 flex justify-center">{props.buttons}</div>
      </header>
      {/* opaque, to hide the pinned picture as it passes under */}
      <div className="-mx-8 bg-background px-8 pt-8 max-[600px]:-mx-4 max-[600px]:px-4">
        <section className="mb-10">
          <h2 className="mb-1 text-[17px] font-bold">{props.top ? 'Top Songs' : 'Songs'}</h2>
          {props.body(cap)}
          {cap && n > cap && (
            <button type="button" onClick={() => setAll(true)} className="mt-2 px-2 text-[13px] font-medium text-brand hover:underline">
              See More
            </button>
          )}
        </section>
        {albums.length > 0 && (
          <section className="mb-10">
            <h2 className="mb-3 text-[17px] font-bold">Albums</h2>
            <Grid items={albums}>{([id, first]) => props.tile(id, first)}</Grid>
          </section>
        )}
      </div>
    </div>
  )
}

/**
 * A catalog album or artist, opened from search. Its songs are store IDs: Play, Play Next and Add to Playlist take
 * them one at a time, as for any catalog song. The protocol has no command that queues several, so Play plays the
 * first song.
 */
function CatalogDetail({ c }: { c: Collection }) {
  const app = useApp()
  const page = useLookup(c.id)
  const songs = page?.songs ?? []
  const list = songs.filter((s) => matches(app.find, s.title, s.artist, s.album))
  // until the lookup answers, the name shown in search results stands in
  const name = page?.name || (c.kind === 'album' ? app.found.albums.find((a) => a.id === c.id)?.title : app.found.artists.find((a) => a.id === c.id)?.name) || ''
  const buttons = <PlayButtons name={name} onPlay={() => songs[0] && app.play(songs[0])} download={c.kind === 'album'} />
  const body = (cap?: number) =>
    page === undefined ? (
      <SkeletonRows />
    ) : page === null ? (
      <Empty icon={<CircleAlert />}>Comekt couldn’t load this from the catalog.</Empty>
    ) : list.length ? (
      <SongTable songs={list.slice(0, cap)} from={{ name, artist: page.artist }} album={c.kind === 'album'} />
    ) : app.find ? (
      <Empty icon={<SearchX />}>No songs match “{app.find}”.</Empty>
    ) : (
      <Empty icon={<Note />}>No songs here.</Empty>
    )
  // an artist without a picture of its own shows its top song's cover
  const art = page?.artwork || image(songs[0]?.artwork && sized(songs[0].artwork, 1000))
  if (c.kind === 'artist')
    return (
      <ArtistPage
        key={c.id}
        top
        name={name}
        songs={songs}
        hero={page === undefined ? <Skeleton className={heroArt} /> : <Cover src={art} seed={name || c.id} className={heroArt} />}
        buttons={buttons}
        body={body}
        tile={(id, s) => <Tile key={id} title={s.album} src={image(s.artwork && sized(s.artwork, 400))} onOpen={() => app.open({ kind: 'album', id }, true)} />}
      />
    )
  const artistId = page?.artistId
  return (
    <div>
      <Head
        cover={
          page === undefined ? (
            <Skeleton className={headArt} />
          ) : page?.artwork ? (
            <img data-glisse-backdrop="" src={page.artwork} alt="" className={headArt} />
          ) : (
            <Cover seed={name || c.id} className={headArt} />
          )
        }
        name={name}
        artist={page?.artist}
        onArtist={artistId ? () => app.open({ kind: 'artist', id: artistId }, true) : undefined}
        meta={[page?.genre, page?.year].filter(Boolean).join(' · ')}
        buttons={buttons}
      />
      {body()}
      {songs.length > 0 && <AlbumFoot songs={songs} />}
    </div>
  )
}

// ---------------------------------------------------------------- Queue

function QueueView() {
  const app = useApp()
  const c = app.playing
  return (
    <>
      <PageTitle title="Queue" />
      <h2 className="mb-2 text-[13px] font-semibold text-muted-foreground">Now Playing</h2>
      {c ? (
        <div className="flex items-center gap-4 rounded-xl bg-foreground/[0.045] p-3">
          {app.art ? <img src={app.art} alt="" className="size-14 rounded-md shadow-md" /> : <span className="block size-14 animate-pulse rounded-md bg-muted" />}
          <div className="min-w-0 flex-1">
            <div className="truncate text-[15px] font-semibold">{c.title}</div>
            <div className="truncate text-[13px] text-muted-foreground">{[c.artist, c.album].filter(Boolean).join(' — ')}</div>
          </div>
          <Badge variant="outline">{c.playing ? 'Playing on iPhone' : 'Paused'}</Badge>
        </div>
      ) : (
        <p className="rounded-xl bg-foreground/[0.045] p-4 text-[13px] text-muted-foreground">Nothing is playing on the iPhone.</p>
      )}

      <h2 className="mt-8 mb-2 text-[13px] font-semibold text-muted-foreground">
        Up Next <span className="font-normal">(from Comekt)</span>
      </h2>
      {app.queue.length ? (
        <ol>
          {app.queue.map((s, i) => (
            <li key={`${s.id}-${i}`} className="flex h-14 items-center gap-3 border-b border-border px-2">
              <SongCover song={s} className="size-9 rounded-[5px]" />
              <div className="min-w-0 flex-1">
                <div className="truncate text-[13px]">{s.title}</div>
                <div className="truncate text-xs text-muted-foreground">{s.artist}</div>
              </div>
            </li>
          ))}
        </ol>
      ) : (
        <Empty icon={<ListEnd />}>Nothing queued from Comekt yet.</Empty>
      )}
      <p className="mt-4 px-2 text-xs text-muted-foreground">
        Songs queued in the Music app itself aren’t shown: iOS doesn’t share its Up Next list. Play Later adds after what the Music app already has queued.
      </p>
    </>
  )
}

// ---------------------------------------------------------------- Device

/** Copies text, also over plain HTTP on a home network, where the Clipboard API is missing. */
async function copy(text: string) {
  if (navigator.clipboard) return navigator.clipboard.writeText(text)
  const field = Object.assign(document.createElement('textarea'), { value: text })
  document.body.append(field)
  field.select()
  document.execCommand('copy')
  field.remove()
}

function Pairing() {
  const app = useApp()
  const [pair, setPair] = useState<{ link: string; qr: string } | null>(null)
  useEffect(() => {
    if (!app.token) return
    const ctl = new AbortController()
    fetch(`/api/pair?origin=${encodeURIComponent(location.origin)}`, { headers: { Authorization: `Bearer ${app.token}` }, signal: ctl.signal })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(`The server answered ${res.status}.`))))
      .then(setPair)
      .catch((e: Error) => ctl.signal.aborted || toast.error('Pairing failed', { description: e.message }))
    return () => ctl.abort()
  }, [app.token])
  return (
    <div className="flex items-center gap-5 rounded-xl bg-foreground/[0.045] p-4 max-[600px]:flex-col max-[600px]:text-center">
      {pair ? (
        <img src={pair.qr} alt="Pairing QR code" className="size-32 shrink-0 rounded-lg bg-white p-1.5 [image-rendering:pixelated]" />
      ) : (
        <Skeleton className="size-32 shrink-0 rounded-lg" />
      )}
      <div className="min-w-0 flex-1 text-[13px]">
        <p>
          On the iPhone, open Comekt and tap <strong>Scan QR Code</strong>.
        </p>
        <p className="mt-1 text-muted-foreground">To pair another browser, open this link in it.</p>
        <div className="mt-3 flex items-center gap-2">
          {/* the link holds the token: it shows masked, and Copy Link takes the real one */}
          <code className="min-w-0 flex-1 truncate rounded-lg bg-foreground/[0.06] px-3 py-1.5 text-left text-xs">
            {pair ? pair.link.replace(/token=.*/, 'token=••••••••') : '…'}
          </code>
          <Button
            size="sm"
            disabled={!pair}
            onClick={() =>
              pair &&
              copy(pair.link).then(
                () => toast('Link copied'),
                () => toast.error('Couldn’t copy the link'),
              )
            }
          >
            Copy Link
          </Button>
        </div>
      </div>
    </div>
  )
}

/** The iPhone, showing what its Now Playing shows: the cover over a blur of itself, or why there is nothing. */
function PhoneMock() {
  const app = useApp()
  const c = app.offline ? null : app.playing
  return (
    <div aria-hidden className="h-[244px] w-[120px] shrink-0 rounded-[27px] bg-[#0b0b0c] p-[5px] shadow-[0_20px_44px_-12px_rgb(0_0_0/0.55)] ring-1 ring-foreground/15">
      <div className="relative flex size-full flex-col items-center overflow-hidden rounded-[22px] bg-[#161617] px-3 pt-9 text-white">
        {c ? (
          <>
            {app.art ? (
              <>
                <img src={app.art} alt="" className="absolute inset-0 size-full scale-150 object-cover opacity-60 blur-2xl" />
                <img src={app.art} alt="" className="relative aspect-square w-full rounded-md object-cover shadow-[0_6px_16px_rgb(0_0_0/0.4)]" />
              </>
            ) : (
              <span className="relative block aspect-square w-full animate-pulse rounded-md bg-white/10" />
            )}
            <span className="relative mt-3 w-full truncate text-[9px] font-semibold">{c.title}</span>
            <span className="relative w-full truncate text-[9px] text-white/60">{c.artist}</span>
          </>
        ) : (
          <span className="m-auto px-1 text-center text-[9px] text-white/45">{app.link === 'offline' ? 'Comekt is closed' : app.offline ? 'Connecting…' : 'Not Playing'}</span>
        )}
        <span className="absolute top-2 left-1/2 h-[9px] w-9 -translate-x-1/2 rounded-full bg-black" />
      </div>
    </div>
  )
}

/** A row of a grouped list, as in macOS System Settings: the iPhone's pane and Settings. */
const row = 'flex min-h-11 items-center justify-between gap-4 border-b border-border px-4 py-2 text-[13px] last:border-0'

/** The iPhone's pane, laid out as a device's pane in macOS System Settings: the device, its facts, then pairing. */
function DeviceView() {
  const app = useApp()
  const c = app.playing
  const status =
    app.down === 'unpaired'
      ? 'This browser isn’t paired'
      : app.down === 'server'
        ? 'Can’t reach the server'
        : app.down === 'phone'
          ? 'Open Comekt on the iPhone to reconnect'
          : app.offline
            ? 'Connecting…'
            : !c
              ? 'The Music app is idle'
              : c.playing
                ? 'Playing in the Music app'
                : 'Paused in the Music app'
  return (
    <div className="mx-auto grid max-w-xl grid-cols-1 gap-7 pt-4">
      <header className="flex flex-col items-center text-center">
        <PhoneMock />
        <h1 className="mt-5 text-[22px] font-bold tracking-tight">iPhone</h1>
        <p className={cn('mt-0.5 text-[13px]', app.link === 'offline' ? 'text-brand' : 'text-muted-foreground')}>{status}</p>
      </header>
      <section className="rounded-xl bg-foreground/[0.045]">
        <div className={row}>
          <span>Comekt on iPhone</span>
          <span className="text-muted-foreground">
            {app.down === 'phone' ? 'Closed or asleep' : app.server === 'closed' ? 'Unknown' : app.offline ? 'Connecting…' : 'Running in the background'}
          </span>
        </div>
        <div className={row}>
          <span>Server</span>
          <span className="flex items-center gap-3">
            <span className="font-mono text-xs text-muted-foreground">{location.host}</span>
            {app.server === 'closed' && (
              <Button size="sm" onClick={app.retry}>
                Retry
              </Button>
            )}
          </span>
        </div>
        <div className={row}>
          <span>Token</span>
          <span className="flex items-center gap-3">
            <span className="text-muted-foreground">{app.token ? 'Saved in this browser' : 'Not set'}</span>
            <Tip label="Use another token in this browser">
              <Button size="sm" onClick={() => app.setTokenOpen(true)}>
                Change…
              </Button>
            </Tip>
          </span>
        </div>
      </section>
      <section>
        <h2 className="mb-2 px-1 text-[13px] font-semibold">Pair a Device</h2>
        <Pairing />
      </section>
    </div>
  )
}

// ---------------------------------------------------------------- Settings

const appearances = [{ value: 'system', label: 'System' }, ...themes.map((t) => ({ value: t.id, label: t.name }))]

function SettingsView() {
  const app = useApp()
  const [forgetting, setForgetting] = useState(false)
  return (
    <div className="mx-auto max-w-xl">
      <PageTitle title="Settings" sub="Kept in this browser only" />
      <div className="grid grid-cols-1 gap-7">
        <section>
          <h2 className="mb-2 px-1 text-[13px] font-semibold">Appearance</h2>
          <div className="rounded-xl bg-foreground/[0.045]">
            <div className={row}>
              <span>Theme</span>
              <Select aria-label="Theme" size="sm" items={appearances} value={app.appearance} onValueChange={app.setAppearance} />
            </div>
          </div>
        </section>
        <section>
          <h2 className="mb-2 px-1 text-[13px] font-semibold">Privacy</h2>
          <div className="rounded-xl bg-foreground/[0.045]">
            <div className={row}>
              <span>Recent searches</span>
              <Button size="sm" disabled={!app.searches.length} onClick={app.clearSearches}>
                Clear
              </Button>
            </div>
            <div className={row}>
              <span>Pairing with this server</span>
              <Button size="sm" disabled={!app.token} onClick={() => setForgetting(true)}>
                Forget…
              </Button>
            </div>
          </div>
        </section>
      </div>
      <Dialog
        open={forgetting}
        onOpenChange={setForgetting}
        title="Forget this browser’s pairing?"
        description="Comekt will ask for the token again. Connect with the token the server printed, or a pairing link."
        actions={
          <>
            <Button onClick={() => setForgetting(false)}>Cancel</Button>
            <Button variant="filled" onClick={app.forget}>
              Forget
            </Button>
          </>
        }
      />
    </div>
  )
}
