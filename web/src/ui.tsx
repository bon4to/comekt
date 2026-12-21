import { Button, ContextMenu, Glass, Menu, type MenuEntry } from 'glisse'
import { Disc3, Ellipsis, ListEnd, ListPlus, ListStart, MicVocal, Play, Star, WifiOff } from 'lucide-react'
import { useEffect, useRef, useState, type CSSProperties, type ReactElement, type ReactNode, type SVGProps } from 'react'
import { Kbd, KbdGroup } from '@/components/ui/kbd'
import { Skeleton } from '@/components/ui/skeleton'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import { artwork, seedOf } from './lib/art'
import { useApp, useMedia, useThumb, type Collection, type Song, type Store } from './store'

export const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

const mPath =
  'M116.5 203.5 V189 C116.5 165.7 134.9 148.5 155.5 148.5 C169.4 148.5 179.5 155.4 187.5 165.2 C195.9 154.2 207.3 147.9 220.4 147.9 C241.8 147.9 259.4 166.5 259.4 188.9 L259.4 194.4 L235.7 209.1 V190.5 C235.7 179.9 228.3 171.7 218 171.7 C207.6 171.7 199.8 180.2 199.8 190.5 V204.1 C199.8 211.1 194.9 216.4 187.7 216.4 C180.6 216.4 175.7 211.1 175.7 204.1 V190.5 C175.7 179.9 168.3 171.7 158.1 171.7 C147.8 171.7 140.4 179.9 140.4 190.5 V204.1 C140.4 211.1 135.6 216.4 128.5 216.4 C121.4 216.4 116.5 211 116.5 203.5 Z'

/** The mark's paths in assets/icon.svg's coordinates, without its tile. */
const mark = (
  <>
    <path d={mPath} />
    <path d="M285 119.6 C307.3 122.3 318 133.1 316.3 148.1 C311.5 184.4 260.6 223.6 207.8 247 C165.7 265.9 119 275.1 91.2 263.7 C75.7 257.8 66.1 247.6 68.1 233.4 C70.6 215.1 86.2 195.3 112.3 177.5 C92.7 196.6 81.4 216.9 85.3 229.6 C91.3 248.7 119.9 254.2 153.6 247.6 C206.1 237.2 266.6 205.3 292.7 169.1 C309.4 146 303.6 130.8 285 119.6 Z" />
    <path d="M169.1 138.1 C192 121 214.9 112.1 235.7 109.9 L243.6 115 C217.1 115.2 192.4 125.8 169.1 138.1 Z" />
    <path d="M267.6 83.2 C269.3 83.2 269.5 89.8 273.8 97.6 C277.4 103.2 285 104.3 291.7 106.4 C293.4 107 285.6 109.1 279 112.2 C273 115.2 270.6 124.5 267.9 130.5 C266.9 132.4 265.8 126.7 262.8 120 C259 112.1 252.4 110.7 244.4 108.5 C242.1 107.8 243.6 106.9 246.2 106 C254.6 103.9 260.7 101.6 263.8 93.9 C266 88.5 266.3 83.2 267.6 83.2 Z" />
  </>
)

/** The Comekt mark from assets/icon.svg, without its tile: the paths alone, in the text colour. */
export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="30 22.5 324 324" className={className} aria-hidden>
      <g fill="currentColor">{mark}</g>
    </svg>
  )
}

/** A column's width that the user drags, kept between visits. */
export function useWidth(key: string, initial: number, min: number, max: number) {
  const clamp = (w: number) => Math.round(Math.min(max, Math.max(min, w)))
  const [width, setWidth] = useState(() => clamp(Number(localStorage.getItem(key)) || initial))
  const set = (w: number) => {
    setWidth(clamp(w))
    localStorage.setItem(key, String(clamp(w)))
  }
  return { width, set, min, max }
}

/** The grip along a column's edge: drag it, or focus it and press the arrow keys, to set the column's width. */
export function Resizer({ label, edge, size, onResizing }: {
  label: string
  /** The column's edge it sits on: `end` for a column on the left, `start` for one on the right. */
  edge: 'start' | 'end'
  size: ReturnType<typeof useWidth>
  onResizing?: (resizing: boolean) => void
}) {
  const from = useRef<{ x: number; width: number } | null>(null)
  const away = edge === 'end' ? 1 : -1 // dragging away from the column widens it
  const done = () => {
    from.current = null
    onResizing?.(false)
  }
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={size.width}
      aria-valuemin={size.min}
      aria-valuemax={size.max}
      tabIndex={0}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId)
        from.current = { x: e.clientX, width: size.width }
        onResizing?.(true)
      }}
      onPointerMove={(e) => from.current && size.set(from.current.width + away * (e.clientX - from.current.x))}
      onPointerUp={done}
      onPointerCancel={done}
      onKeyDown={(e) => {
        const step = e.key === 'ArrowLeft' ? -16 : e.key === 'ArrowRight' ? 16 : 0
        if (!step) return
        e.preventDefault()
        size.set(size.width + away * step)
      }}
      className="group absolute inset-y-0 left-0 z-20 w-2 cursor-col-resize touch-none outline-none"
    >
      <div className="h-full w-px transition-colors group-hover:bg-foreground/20 group-focus-visible:bg-ring group-active:bg-foreground/30" />
    </div>
  )
}

/** A single note, drawn in Lucide's stroke style (Lucide's own music icons are gone from this version). */
export const Note = (props: SVGProps<SVGSVGElement>) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" {...props}>
    <path d="M12 18V4l7 2.5" />
    <circle cx="9" cy="18" r="3" />
  </svg>
)

// Transport glyphs, solid with rounded corners as the Music app draws its own; plain shapes drawn here, not Apple's
// symbols. A stroke of the fill's colour rounds each corner.
const solid = { viewBox: '0 0 24 24', width: 24, height: 24, fill: 'currentColor', stroke: 'currentColor', strokeLinejoin: 'round' } as const

/** Two triangles, the second starting where the first ends. */
export const Forward = (props: SVGProps<SVGSVGElement>) => (
  <svg {...solid} strokeWidth={2} {...props}>
    <path d="M1.5 5 12 12 1.5 19Z" />
    <path d="M12 5 22.5 12 12 19Z" />
  </svg>
)

export const Back = (props: SVGProps<SVGSVGElement>) => (
  <svg {...solid} strokeWidth={2} {...props}>
    <path d="M22.5 5 12 12 22.5 19Z" />
    <path d="M12 5 1.5 12 12 19Z" />
  </svg>
)

export const PlayFill = (props: SVGProps<SVGSVGElement>) => (
  <svg {...solid} strokeWidth={3} {...props}>
    <path d="M6 4.3 19.5 12 6 19.7Z" />
  </svg>
)

export const PauseFill = (props: SVGProps<SVGSVGElement>) => (
  <svg {...solid} stroke="none" {...props}>
    <rect x="5" y="3.5" width="4.75" height="17" rx="1.5" />
    <rect x="14.25" y="3.5" width="4.75" height="17" rx="1.5" />
  </svg>
)

/** A tooltip with optional key hints, for any Glisse control. */
export function Tip({ label, keys, children }: { label: string; keys?: string[]; children: ReactElement }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent>
        {label}
        {keys && (
          <KbdGroup>
            {keys.map((k) => (
              <Kbd key={k}>{k}</Kbd>
            ))}
          </KbdGroup>
        )}
      </TooltipContent>
    </Tooltip>
  )
}

/**
 * Glisse menus have no submenus, so "Add to Playlist" heads the five playlists added to last. A library can hold
 * hundreds, so the rest sit behind "More Playlists…", which opens a picker with a search field.
 */
export const playlistItems = (app: Store, song: Song): MenuEntry[] =>
  app.playlists?.length
    ? [
        { label: 'Add to Playlist', icon: <ListPlus />, disabled: true },
        ...app.menuPlaylists.map((p) => ({ label: p.name, onSelect: () => app.addToPlaylist(song, p) })),
        ...(app.playlists.length > app.menuPlaylists.length ? [{ label: 'More Playlists…', onSelect: () => app.pickPlaylist(song) }] : []),
      ]
    : []

/**
 * A song's "…" menu and right-click. `play` plays it where it is listed: in its playlist, album or artist. null
 * leaves Play out, for the song playing.
 */
export const songMenu = (app: Store, song: Song, play: (() => void) | null = () => app.play(song)): MenuEntry[] => {
  const { albumId, artistId } = song
  const menu: MenuEntry[] = [
    ...(play ? [{ label: 'Play', icon: <Play />, onSelect: play }] : []),
    { label: 'Play Next', icon: <ListStart />, onSelect: () => app.playNext(song) },
    { label: 'Play Later', icon: <ListEnd />, onSelect: () => app.playLater(song) },
  ]
  // The phone favorites only the song playing.
  if (app.isCurrent(song) && app.favorite !== null)
    menu.push('separator', { label: app.favorite ? 'Undo Favorite' : 'Favorite', icon: <Star />, onSelect: app.toggleFavorite })
  // a library song's album and artist open in the library, a catalog song's in the catalog
  const catalog = !song.library
  menu.push(
    'separator',
    { label: 'Go to Album', icon: <Disc3 />, disabled: !albumId, onSelect: () => albumId && app.open({ kind: 'album', id: albumId }, catalog) },
    { label: 'Go to Artist', icon: <MicVocal />, disabled: !artistId, onSelect: () => artistId && app.open({ kind: 'artist', id: artistId }, catalog) },
  )
  const lists = playlistItems(app, song)
  return lists.length ? [...menu, 'separator', ...lists] : menu
}

/** A big bold page title, as the Music app's Search has. */
export function PageTitle({ title, sub, children }: { title: string; sub?: string; children?: ReactNode }) {
  return (
    <div className="mb-6 flex items-end justify-between gap-4 pt-3">
      <div className="min-w-0">
        <h1 className="text-[32px] leading-tight font-bold tracking-tight">{title}</h1>
        {sub && <p className="mt-0.5 text-[13px] text-muted-foreground">{sub}</p>}
      </div>
      {children}
    </div>
  )
}

/** A page with nothing to show: one line, led by an icon at the text's size. */
export function Empty({ icon, children }: { icon: ReactElement; children: ReactNode }) {
  return (
    <div className="flex justify-center py-16">
      <p className="flex max-w-prose items-start gap-2 text-sm text-muted-foreground [&>svg]:mt-0.5 [&>svg]:size-4 [&>svg]:shrink-0">
        {icon}
        <span>{children}</span>
      </p>
    </div>
  )
}

const banners = {
  unpaired: ['Not connected', 'This browser needs the server’s token before it can reach the iPhone.'],
  server: ['Server unreachable', 'Comekt can’t reach its server and keeps retrying. Controls are paused until then.'],
  phone: ['iPhone offline', 'Open Comekt on your iPhone to reconnect. Controls are paused until then.'],
}

export function OfflineBanner() {
  const app = useApp()
  if (!app.down) return null
  const [title, text] = banners[app.down]
  return (
    <Glass role="status" className="mb-5 flex items-center gap-3 rounded-[18px] px-4 py-3">
      <WifiOff className="size-5 shrink-0 text-brand" aria-hidden />
      <div className="min-w-0 flex-1">
        <div className="text-[13px] font-semibold">{title}</div>
        <div className="text-xs text-muted-foreground">{text}</div>
      </div>
      {app.down === 'server' && (
        <Button size="sm" onClick={app.retry}>
          Retry
        </Button>
      )}
      {app.down === 'unpaired' && (
        <Button size="sm" onClick={() => app.setTokenOpen(true)}>
          Enter Token
        </Button>
      )}
    </Glass>
  )
}

export function SkeletonRows({ n = 8 }: { n?: number }) {
  return (
    <div aria-busy="true" aria-label="Loading">
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className="flex h-12 items-center gap-3 px-2">
          <Skeleton className="size-9 rounded-[5px]" />
          <div className="flex-1 space-y-1.5">
            <Skeleton className="h-3 w-48 max-w-[60%]" />
            <Skeleton className="h-2.5 w-72 max-w-[80%]" />
          </div>
          <Skeleton className="h-2.5 w-8" />
        </div>
      ))}
    </div>
  )
}

export function SkeletonGrid() {
  return (
    <div className={grid} aria-busy="true" aria-label="Loading">
      {Array.from({ length: 10 }, (_, i) => (
        <div key={i}>
          <Skeleton className="aspect-square w-full rounded-lg" />
          <Skeleton className="mt-2.5 h-3 w-3/4" />
        </div>
      ))}
    </div>
  )
}

// shortcut: Menu has no `size`, so its trigger is 40px beside sm (28px) buttons. --lg-control-size is Glisse's
// internal knob (what Modal size="sm" sets); replace it once Menu takes a size.
export const small = { '--lg-control-size': '28px' } as CSSProperties

/** The red star of a favorite. Only the song playing has one: the phone reports and favorites that song alone. */
function StarToggle({ song, hot }: { song: Song; hot: boolean }) {
  const app = useApp()
  if (!app.isCurrent(song) || app.favorite === null) return null
  const on = app.favorite
  return (
    <button
      type="button"
      aria-label={on ? `Undo favorite ${song.title}` : `Favorite ${song.title}`}
      aria-pressed={on}
      disabled={app.offline}
      onClick={app.toggleFavorite}
      className={cn(
        'grid size-6 place-items-center rounded-full text-brand focus-visible:outline-2 focus-visible:outline-ring',
        !on && !hot && 'opacity-0 focus-visible:opacity-100',
        !on && 'text-muted-foreground',
      )}
    >
      <Star className="size-3.5" fill={on ? 'currentColor' : 'none'} strokeWidth={on ? 0 : 2} aria-hidden />
    </button>
  )
}

const cols = {
  search: 'grid-cols-[28px_40px_minmax(0,1.5fr)_minmax(0,1fr)_32px]',
  list: 'grid-cols-[28px_40px_minmax(0,1.5fr)_minmax(0,1fr)_56px_32px]',
  album: 'grid-cols-[28px_28px_minmax(0,1fr)_56px_32px]',
}
type Mode = keyof typeof cols
/**
 * What a table lists: its name, and for an album, its artist. A library collection (`c`) plays from the row's song;
 * a catalog album or artist has no command to queue it whole, so a row plays its song alone.
 */
type Collected = { name: string; artist?: string; c?: Collection }

/** Renders a long list in steps, the next one once the end of what shows scrolls into view. */
export function useGrow(total: number, step = 150) {
  const [shown, setShown] = useState(step)
  const [end, setEnd] = useState<HTMLElement | null>(null)
  useEffect(() => {
    if (!end) return
    // a new observer after each step: it reports at once if the end is still in view
    const seen = new IntersectionObserver(([e]) => e.isIntersecting && setShown((n) => n + step))
    seen.observe(end)
    return () => seen.disconnect()
  }, [end, shown, step])
  return [Math.min(shown, total), shown < total ? <div ref={setEnd} aria-hidden className="h-px" /> : null] as const
}

/**
 * A cover: `src` when there is one (iTunes'), else the album's from the phone, asked for once it scrolls into view.
 * Shimmering while it comes or downloads; a drawn one when there is none.
 */
export function Cover({ src, album, seed, backdrop, className }: { src?: string; album?: string; seed: string; backdrop?: boolean; className?: string }) {
  const app = useApp()
  const [ref, thumb] = useThumb(src ? undefined : album, app.link === 'connected')
  const shown = src || (album && thumb === undefined ? '' : thumb || artwork(seedOf(seed)))
  // a picture still downloading shimmers as a skeleton does, until it arrives or fails
  const [loaded, setLoaded] = useState('')
  return shown ? (
    <img
      ref={ref}
      data-glisse-backdrop={backdrop ? '' : undefined}
      src={shown}
      alt=""
      onLoad={() => setLoaded(shown)}
      onError={() => setLoaded(shown)}
      className={cn(className, loaded !== shown && 'animate-pulse bg-muted')}
    />
  ) : (
    // the phone's cover is on its way: shimmer as skeletons do
    <span ref={ref} className={cn('block animate-pulse bg-muted', className)} />
  )
}

/** A song's cover: iTunes' for a catalog song, the phone's for a library one. */
export const SongCover = ({ song, className }: { song: Song; className?: string }) => (
  <Cover src={song.artwork} album={song.library ? song.albumId : undefined} seed={song.album || song.title} className={className} />
)

/**
 * A table of songs, as the Music app lists them: Song | Artist | Time, thin rules, a red star on a favorite. A song
 * from search has no time. An album shows track numbers instead of covers, and no Artist column. In a collection
 * (`from`) a row plays the collection from that song.
 */
export function SongTable({ songs, from, album = false }: { songs: Song[]; from?: Collected; album?: boolean }) {
  const phone = useMedia('(max-width: 600px)')
  const [count, more] = useGrow(songs.length)
  const mode: Mode = album ? 'album' : from ? 'list' : 'search'
  return (
    <div role="table" aria-label="Songs">
      {!phone && (
        <div role="row" className={cn('grid h-8 items-center gap-x-3 px-2 text-xs font-semibold text-muted-foreground', cols[mode])}>
          <span role="columnheader" aria-label="Favorite" />
          <span role="columnheader" aria-label={album ? 'Track' : 'Artwork'} />
          <span role="columnheader" className="col-head">
            Song
          </span>
          {!album && (
            <span role="columnheader" className="col-head">
              Artist
            </span>
          )}
          {mode !== 'search' && (
            <span role="columnheader" className="col-head text-right">
              Time
            </span>
          )}
          <span role="columnheader" aria-label="Actions" />
        </div>
      )}
      {songs.slice(0, count).map((s, i) => (
        // a playlist may hold a song twice
        <SongRow key={`${s.id}-${i}`} song={s} from={from} mode={mode} phone={phone} />
      ))}
      {more}
    </div>
  )
}

/** Play Next, Play Later and Add to Playlist, floating at the end of a row's last column under the pointer. */
function RowActions({ song }: { song: Song }) {
  const app = useApp()
  return (
    <span className="row-actions absolute inset-y-0 right-0 flex items-center gap-1 pl-6 [background:linear-gradient(to_right,transparent,color-mix(in_srgb,var(--foreground)_5.5%,var(--background))_1.5rem)]">
      <Tip label="Play Next">
        <Button size="sm" icon={<ListStart />} aria-label={`Play ${song.title} next`} onClick={() => app.playNext(song)} />
      </Tip>
      <Tip label="Play Later">
        <Button size="sm" icon={<ListEnd />} aria-label={`Play ${song.title} later`} onClick={() => app.playLater(song)} />
      </Tip>
      {app.playlists?.length ? (
        <Tip label="Add to Playlist">
          <span>
            <Menu aria-label={`Add ${song.title} to a playlist`} icon={<ListPlus />} items={playlistItems(app, song).slice(1)} align="end" />
          </span>
        </Tip>
      ) : null}
    </span>
  )
}

/** The bars beside the song playing, as in the Music app: they move while it plays and lie flat while it's paused. */
function Meter({ playing }: { playing: boolean }) {
  const bars = ['h-[3px]', 'h-[6px] [animation-delay:-310ms]', 'h-[10px] [animation-delay:-470ms]', 'h-[6px] [animation-delay:-310ms]', 'h-[3px]']
  return (
    <span aria-hidden className="flex h-4 items-center gap-[2px]">
      {bars.map((bar, i) => (
        <i key={i} className={cn('w-[2px] rounded-full bg-current', playing ? cn(bar, 'motion-safe:animate-meter') : 'h-[3px]')} />
      ))}
    </span>
  )
}

function SongRow({ song, from, mode, phone }: { song: Song; from?: Collected; mode: Mode; phone: boolean }) {
  const app = useApp()
  const [hot, setHot] = useState(false)
  const now = app.isCurrent(song)
  const playing = now && !!app.playing?.playing
  // the song playing pauses and resumes in place; any other starts
  const play = () => (now ? app.toggle() : from?.c ? app.playCollection(from.c, from.name, { from: song }) : app.play(song))
  const action = `${playing ? 'Pause' : 'Play'} ${song.title}`
  const icon = playing ? <PauseFill className="size-3.5" aria-hidden /> : <Play className="size-3.5" fill="currentColor" aria-hidden />
  const menu = songMenu(app, song, play)
  const fav = now && app.favorite
  const album = mode === 'album'
  const cover = <SongCover song={song} className="size-full" />

  if (phone)
    return (
      <ContextMenu aria-label={song.title} items={menu}>
        <div role="row" className="flex h-14 items-center gap-3 border-b border-border/70" onClick={play}>
          {album ? (
            <span className={cn('w-5 shrink-0 text-right text-[13px] tabular-nums text-muted-foreground', now && 'text-brand')}>{song.track || ''}</span>
          ) : (
            <span className="size-10 shrink-0 overflow-hidden rounded-[5px]">{cover}</span>
          )}
          <div role="cell" className="min-w-0 flex-1">
            <div className={cn('truncate text-[15px]', now && 'text-brand')}>
              {song.title}
              {fav && <Star className="ml-1.5 inline size-3 -translate-y-px text-brand" fill="currentColor" strokeWidth={0} aria-label="Favorite" />}
            </div>
            {!album && (
              <div className="truncate text-[13px] text-muted-foreground">
                {song.artist} · {song.album}
              </div>
            )}
          </div>
          <div role="cell" style={small} onClick={(e) => e.stopPropagation()}>
            <Menu aria-label={`More for ${song.title}`} items={menu} align="end" />
          </div>
        </div>
      </ContextMenu>
    )

  return (
    <ContextMenu aria-label={song.title} items={menu}>
      <div
        role="row"
        className={cn('relative grid h-12 items-center gap-x-3 rounded-md px-2 select-none', cols[mode], hot && 'bg-foreground/[0.055]')}
        onMouseEnter={() => setHot(true)}
        onMouseLeave={() => setHot(false)}
        onFocus={() => setHot(true)}
        onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setHot(false)}
        onDoubleClick={play}
      >
        {/* the rule under a row starts at its text, as in the Music app */}
        <span aria-hidden className={cn('absolute right-2 bottom-0 h-px bg-border', album ? 'left-[84px]' : 'left-[96px]', hot && 'opacity-0')} />
        <span role="cell" className="grid place-items-center">
          <StarToggle song={song} hot={hot} />
        </span>
        <span role="cell" className="relative">
          {album ? (
            <button
              type="button"
              aria-label={action}
              onClick={play}
              className={cn('grid h-8 w-full place-items-center text-[13px] tabular-nums text-muted-foreground', now && 'text-brand')}
            >
              {now && !hot ? <Meter playing={playing} /> : hot ? <span className="text-foreground">{icon}</span> : song.track || ''}
            </button>
          ) : (
            <button type="button" aria-label={action} onClick={play} className="relative block size-9 overflow-hidden rounded-[5px]">
              {cover}
              {(hot || now) && (
                <span className="absolute inset-0 grid place-items-center bg-black/45 text-white">
                  {now && !hot ? <Meter playing={playing} /> : icon}
                </span>
              )}
            </button>
          )}
        </span>
        <span role="cell" className="relative min-w-0">
          <span className={cn('block truncate text-[13px]', now && 'text-brand')}>{song.title}</span>
          {/* an album names a song's artist only where it differs, as on a compilation */}
          {album ? (
            from?.artist && from.artist !== song.artist && <span className="block truncate text-xs text-muted-foreground">{song.artist}</span>
          ) : (
            <span className="block truncate text-xs text-muted-foreground">{song.album}</span>
          )}
        </span>
        {!album && (
          <span role="cell" className="relative min-w-0">
            <span className="block truncate text-[13px] text-muted-foreground">{song.artist}</span>
            {hot && mode === 'search' && <RowActions song={song} />}
          </span>
        )}
        {mode !== 'search' && (
          // on hover the actions take the time's place, as in the Music app
          <span role="cell" className="relative text-right text-[13px] tabular-nums text-muted-foreground">
            <span className={cn(hot && 'invisible')}>{song.duration ? fmt(song.duration) : ''}</span>
            {hot && <RowActions song={song} />}
          </span>
        )}
        <span role="cell" className="row-actions grid place-items-center">
          {hot ? <Menu aria-label={`More for ${song.title}`} items={menu} align="end" /> : <Ellipsis className="size-4 text-muted-foreground" aria-hidden />}
        </span>
      </div>
    </ContextMenu>
  )
}

/**
 * A big square cover (round for an artist) with its name under it. On hover a Play, and a "…" when there is a
 * menu, float over the art. `album` takes the cover from the phone; `src` is one already drawn.
 */
export function Tile(props: {
  title: string
  sub?: string
  src?: string
  album?: string
  round?: boolean
  onOpen: () => void
  onPlay?: () => void
  menu?: MenuEntry[]
  className?: string
}) {
  const [hot, setHot] = useState(false)
  const shape = props.round ? 'rounded-full' : 'rounded-lg'
  return (
    <div onMouseEnter={() => setHot(true)} onMouseLeave={() => setHot(false)} className={cn('min-w-0', props.className)}>
      <div className="relative">
        <button type="button" onClick={props.onOpen} aria-label={`Open ${props.title}`} className={cn('block w-full focus-visible:outline-2 focus-visible:outline-offset-2', shape)}>
          <Cover
            src={props.src}
            album={props.album}
            seed={props.title}
            backdrop
            className={cn('aspect-square w-full object-cover shadow-[0_4px_14px_rgb(0_0_0/0.18)]', shape)}
          />
        </button>
        {hot && props.onPlay && (
          <div className="pointer-events-none absolute inset-x-2.5 bottom-2.5 flex items-center justify-between *:pointer-events-auto">
            <Button icon={<Play fill="currentColor" />} aria-label={`Play ${props.title}`} onClick={props.onPlay} />
            {props.menu && <Menu aria-label={`More for ${props.title}`} items={props.menu} />}
          </div>
        )}
      </div>
      <div className={cn('mt-2 truncate text-[13px] font-medium', props.round && 'text-center')}>{props.title}</div>
      {props.sub && <div className={cn('truncate text-[13px] text-muted-foreground', props.round && 'text-center')}>{props.sub}</div>}
    </div>
  )
}

export const grid = 'grid grid-cols-[repeat(auto-fill,minmax(176px,1fr))] gap-x-6 gap-y-7 max-[600px]:grid-cols-2 max-[600px]:gap-x-4'
