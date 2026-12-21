import { Button, ContextMenu, Glass, Menu, Sheet, type MenuEntry } from 'glisse'
import { Disc3, Ellipsis, ListEnd, ListMusic, MicVocal, ListPlus, Maximize2, Repeat, Shuffle, Star, Volume, Volume1, Volume2, VolumeX, X } from 'lucide-react'
import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent as ReactMouseEvent, type PointerEvent, type ReactNode, type Ref, type CSSProperties } from 'react'
import { cn } from '@/lib/utils'
import { TooltipLayer } from '@/components/ui/tooltip'
import { useApp, usePosition, type Store } from './store'
import { Back, Empty, fmt, Forward, Note, PauseFill, PlayFill, playlistItems, Resizer, SongCover, songMenu, Tip, useWidth } from './ui'

const isMac = /Mac|iPhone|iPad/.test(navigator.platform)
export const mod = isMac ? '⌘' : 'Ctrl'

// Shuffle and repeat aren't in the protocol: the iPhone app can't set or share them yet. They stay in place,
// disabled, so the player keeps the Music app's shape.
const missing = ' (not available in Comekt)'

/** Sliders neutral, as in the Music app, so red stays for actions. */
const neutral = 'tabular-nums text-muted-foreground [--lg-fill:color-mix(in_srgb,currentColor_70%,transparent)]'

/**
 * The iPhone's volume, in the phone's 16 steps. It shows a drag, and after it the dragged level until the phone reports
 * a new one: the phone reports every step it takes, which would pull the thumb back mid-drag. A native slider styled as
 * the Music app's (`.range` in index.css): Glisse's has a finger-sized thumb it sizes inline, which no class can shrink.
 */
function VolumeSlider({ className, ref }: { className?: string; ref?: Ref<HTMLInputElement> }) {
  const app = useApp()
  const v = app.playing?.volume
  const [drag, setDrag] = useState<{ value: number; from?: number; held: boolean } | null>(null)
  const sent = useRef(0)
  const change = (value: number) => {
    setDrag({ value, from: v, held: true })
    // a step at most every 100 ms while dragging; the last one goes on release
    if (Date.now() - sent.current > 100) {
      sent.current = Date.now()
      app.setVolume(value)
    }
  }
  const commit = () => {
    if (!drag?.held) return
    app.setVolume(drag.value)
    setDrag({ ...drag, from: v, held: false })
  }
  const shown = drag && (drag.held || drag.from === v) ? drag.value : (v ?? 0)
  return (
    <input
      ref={ref}
      type="range"
      aria-label="Volume"
      className={cn('range text-muted-foreground', className)}
      style={{ '--value': `${shown * 100}%` } as CSSProperties}
      min={0}
      max={1}
      step={1 / 16}
      value={shown}
      disabled={app.offline || v === undefined}
      onChange={(e) => change(Number(e.currentTarget.value))}
      onPointerUp={commit}
      onKeyUp={commit}
    />
  )
}

/** The speaker as the level stands: crossed out when silent, one wave up to half, two above. */
function VolumeIcon({ className }: { className?: string }) {
  const v = useApp().playing?.volume ?? 1
  const Icon = v === 0 ? VolumeX : v < 0.5 ? Volume1 : Volume2
  return <Icon className={className} aria-hidden />
}

/** What the player's "…" and a right-click on it offer: a listed song's menu, but Play, as it plays already. */
const playerMenu = (app: Store): MenuEntry[] => {
  const ctx = app.context?.kind === 'playlist' ? app.context : null
  // iOS doesn't say what the Music app plays from: only a playlist Comekt started has a page, as in the Music app
  const go: MenuEntry[] = ctx ? [{ label: 'Go to Playlist', icon: <ListMusic />, onSelect: () => app.open(ctx) }, 'separator'] : []
  // an iPhone app too old to name the song leaves nothing to act on
  const song: MenuEntry[] = app.known
    ? songMenu(app, app.known, null)
    : [
        { label: 'Go to Album', icon: <Disc3 />, disabled: true },
        { label: 'Go to Artist', icon: <MicVocal />, disabled: true },
      ]
  return [...go, ...song]
}

// The capsule's buttons are flat icons on its one glass, as a toolbar group's are: they reuse Glisse's
// toolbar-item class, and size it with utilities (they win over Glisse's own sizes; see index.css).
function Flat(props: { label: string; keys?: string[]; onClick?: () => void; pressed?: boolean; disabled?: boolean; children: ReactNode; className?: string }) {
  const button = (
    <button
      type="button"
      className={cn('lg-toolbar-item h-8 min-w-8 p-0', props.pressed && 'text-brand', props.className)}
      aria-label={props.label}
      aria-pressed={props.pressed}
      disabled={props.disabled}
      onClick={props.onClick}
    >
      {props.children}
    </button>
  )
  return props.disabled ? button : <Tip label={props.label} keys={props.keys}>{button}</Tip>
}

/**
 * A hairline along the capsule's foot that seeks: click or drag it, or use the arrow keys. Pointed at, it thickens and
 * the times show above it, as in the Music app; `onActive` hides the artwork and title they replace.
 */
function ProgressLine({ onActive }: { onActive: (active: boolean) => void }) {
  const app = useApp()
  const position = usePosition()
  const [drag, setDrag] = useState<number | null>(null)
  const [hover, setHover] = useState(false)
  const [focus, setFocus] = useState(false)
  const d = app.playing?.duration ?? 0
  const shown = drag ?? position
  const at = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    return Math.round(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * d)
  }
  const keys = (e: KeyboardEvent) => {
    const step = { ArrowLeft: -5, ArrowRight: 5, Home: -d, End: d }[e.key]
    if (step === undefined) return
    e.preventDefault()
    e.stopPropagation()
    app.seek(Math.max(0, Math.min(d, position + step)))
  }
  const off = app.offline || !d
  const active = !off && (hover || focus || drag !== null)
  useEffect(() => {
    onActive(active)
    return () => onActive(false)
  }, [active, onActive])
  return (
    <>
      <div
        aria-hidden
        className={cn(
          'pointer-events-none absolute inset-0 flex items-center justify-between text-[13px] tabular-nums opacity-0 transition-opacity duration-200',
          active && 'opacity-100',
        )}
      >
        <span>{fmt(shown)}</span>
        <span>-{fmt(d - shown)}</span>
      </div>
      <div
        role="slider"
        tabIndex={off ? -1 : 0}
        aria-label="Position"
        aria-valuemin={0}
        aria-valuemax={Math.floor(d)}
        aria-valuenow={Math.floor(shown)}
        aria-valuetext={`${fmt(shown)} of ${fmt(d)}`}
        aria-disabled={off}
        // the phone seeks once, where the drag ends
        onPointerDown={(e) => {
          if (off) return
          e.currentTarget.setPointerCapture(e.pointerId)
          setDrag(at(e))
        }}
        onPointerMove={(e) => drag !== null && setDrag(at(e))}
        onPointerUp={(e) => {
          if (drag === null) return
          app.seek(at(e))
          setDrag(null)
        }}
        onPointerCancel={() => setDrag(null)}
        onPointerEnter={() => setHover(true)}
        onPointerLeave={() => setHover(false)}
        onFocus={(e) => setFocus(e.currentTarget.matches(':focus-visible'))}
        onBlur={() => setFocus(false)}
        onKeyDown={off ? undefined : keys}
        className="absolute inset-x-0 bottom-0 flex h-3.5 cursor-default items-end rounded-full pb-1 outline-none"
      >
        <div className={cn('h-[3px] w-full overflow-hidden rounded-full bg-foreground/15 transition-[height] duration-200', active && 'h-2')}>
          <div className="h-full rounded-full bg-foreground/60" style={{ width: `${d ? (shown / d) * 100 : 0}%` }} />
        </div>
      </div>
    </>
  )
}

/** The playing song's cover, shimmering while it comes, or an empty tile with a note when nothing plays. */
function Art({ className }: { className: string }) {
  const app = useApp()
  // the phone's state, or the song's cover, hasn't come yet
  if ((!app.playing && app.link === 'connecting') || (app.playing && !app.art)) return <span className={cn('block animate-pulse bg-muted', className)} />
  if (!app.playing)
    return (
      <span className={cn('grid place-items-center bg-foreground/10 text-muted-foreground', className)}>
        <Note className="size-1/2" aria-hidden />
      </span>
    )
  return <img src={app.art} alt="" className={className} />
}

/** The floating glass capsule centred at the foot of the window, as in the Music app on macOS Tahoe. */
export function Capsule({ onFullScreen }: { onFullScreen: () => void }) {
  const app = useApp()
  const c = app.playing
  const off = app.offline
  const area = useRef<HTMLDivElement>(null)
  const volume = useRef<HTMLInputElement>(null)
  const [scrub, setScrub] = useState(false)
  const menu = playerMenu(app)
  // shortcut: Glisse's Menu trigger is a glass button, which would sit as a bubble on this glass. The flat "…"
  // opens the capsule's own ContextMenu at its position instead; swap for a Menu once it can take a flat trigger.
  const openMenu = (e: ReactMouseEvent<HTMLButtonElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    area.current?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + r.width / 2, clientY: r.top - 6, button: 2 }))
  }
  const panel = () => app.setPanel(!app.panel)
  return (
    <Glass className="absolute bottom-3.5 left-[calc(50%+var(--under,0px)/2)] z-10 h-[58px] w-[min(800px,calc(100%-40px-var(--under,0px)))] -translate-x-1/2 rounded-full">
      <ContextMenu ref={area} aria-label="Now Playing" items={menu} className="flex size-full items-center gap-4 px-3">
        <div className="flex shrink-0 items-center gap-0.5">
          <Flat label={`Shuffle${missing}`} disabled>
            <Shuffle className="size-4 opacity-60" />
          </Flat>
          {/* as in the Music app: back and forward smaller than play */}
          <Flat label="Previous" keys={[mod, '←']} disabled={off} onClick={app.previous}>
            <Back className="size-5" />
          </Flat>
          <Flat label={c?.playing ? 'Pause' : 'Play'} keys={['Space']} disabled={off} onClick={app.toggle} className="h-10 min-w-10 rounded-[20px]">
            {c?.playing ? <PauseFill className="size-7" /> : <PlayFill className="size-7" />}
          </Flat>
          <Flat label="Next" keys={[mod, '→']} disabled={off} onClick={app.next}>
            <Forward className="size-5" />
          </Flat>
          <Flat label={`Repeat${missing}`} disabled>
            <Repeat className="size-4 opacity-60" />
          </Flat>
        </div>

        <div className="relative flex min-w-0 flex-1 items-center self-stretch py-[9px]">
          {/* the times take this place while the line under it is pointed at */}
          <div className={cn('flex min-w-0 flex-1 items-center gap-3 transition-opacity duration-200', scrub && 'pointer-events-none opacity-0')}>
            <button
              type="button"
              onClick={onFullScreen}
              aria-label="Full Screen Player"
              className="group/art relative shrink-0 overflow-hidden rounded-md focus-visible:outline-2 focus-visible:outline-ring"
            >
              <Art className="block size-10 rounded-md shadow-sm" />
              <span className="absolute inset-0 grid place-items-center bg-black/45 text-white opacity-0 transition-opacity group-hover/art:opacity-100 group-focus-visible/art:opacity-100">
                <Maximize2 className="size-4" aria-hidden />
              </span>
            </button>
            <div className="min-w-0 flex-1 leading-tight">
              <div className="flex min-w-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={panel}
                  aria-expanded={app.panel}
                  aria-controls="now-playing"
                  className={cn('min-w-0 truncate rounded-sm text-[13px] font-semibold focus-visible:outline-2 focus-visible:outline-ring', !c && 'text-muted-foreground')}
                >
                  {c ? c.title : 'Not Playing'}
                </button>
                {app.favorite !== null && (
                  <button
                    type="button"
                    onClick={app.toggleFavorite}
                    aria-label={app.favorite ? 'Undo favorite' : 'Favorite'}
                    aria-pressed={app.favorite}
                    disabled={off}
                    className={cn('shrink-0 rounded-full', app.favorite ? 'text-brand' : 'text-muted-foreground opacity-70 hover:opacity-100')}
                  >
                    <Star className="size-3.5" fill={app.favorite ? 'currentColor' : 'none'} strokeWidth={app.favorite ? 0 : 2} />
                  </button>
                )}
              </div>
              {c && (
                <button type="button" onClick={panel} tabIndex={-1} className="block max-w-full truncate text-xs text-muted-foreground">
                  {[c.artist, c.album].filter(Boolean).join(' — ')}
                </button>
              )}
            </div>
            {/* above the line, at the song's end, as in the Music app */}
            <button type="button" className="lg-toolbar-item h-8 min-w-8 shrink-0 p-0" aria-label="More" aria-haspopup="menu" onClick={openMenu}>
              <Ellipsis />
            </button>
          </div>
          {c && <ProgressLine onActive={setScrub} />}
        </div>

        <div className="flex shrink-0 items-center gap-0.5">
          <Flat label="Queue" pressed={app.route.view === 'queue'} onClick={() => app.go({ view: 'queue' })}>
            <ListMusic />
          </Flat>
          {/* the slider opens beside the speaker while either is pointed at or holds focus */}
          <div className="group/vol flex items-center">
            <div className="w-0 overflow-hidden opacity-0 transition-[width,opacity] duration-200 group-focus-within/vol:w-24 group-focus-within/vol:opacity-100 group-hover/vol:w-24 group-hover/vol:opacity-100">
              <VolumeSlider ref={volume} className="mx-2 w-20" />
            </div>
            <Flat label="Volume" disabled={off || c?.volume === undefined} onClick={() => volume.current?.focus()}>
              <VolumeIcon />
            </Flat>
          </div>
        </div>
      </ContextMenu>
    </Glass>
  )
}

/** Artwork, title, favorite and Comekt's Up Next: the side panel's body, and the phone sheet's. */
function NowPlayingBody({ controls }: { controls?: ReactNode }) {
  const app = useApp()
  const c = app.playing
  const lists = app.known ? playlistItems(app, app.known) : []
  return (
    <div className="flex flex-col gap-4">
      {c && app.art ? (
        // iTunes artwork is cross-origin; CORS keeps it readable for Glisse's backdrop
        <img data-glisse-backdrop="" crossOrigin="anonymous" src={app.art} alt="" className="aspect-square w-full rounded-xl shadow-[0_12px_32px_rgb(0_0_0/0.3)]" />
      ) : (
        <Art className="aspect-square w-full rounded-xl" />
      )}
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <div className="truncate text-xl font-bold tracking-tight">{c ? c.title : 'Not Playing'}</div>
          {c && <div className="truncate text-[15px] text-muted-foreground">{c.artist}</div>}
        </div>
        {app.favorite !== null && (
          <Tip label={app.favorite ? 'Undo Favorite' : 'Favorite'}>
            <Button
              icon={<Star fill={app.favorite ? 'currentColor' : 'none'} />}
              tint={app.favorite ? 'var(--brand-text)' : undefined}
              aria-label="Favorite"
              aria-pressed={app.favorite}
              disabled={app.offline}
              onClick={app.toggleFavorite}
            />
          </Tip>
        )}
        {lists.length > 0 && <Menu aria-label="Add to Playlist" icon={<ListPlus />} items={lists.slice(1)} align="end" />}
        {/* the playlists have the button beside it: without them the menu fits in a phone's sheet */}
        {c && <Menu aria-label="More" items={lists.length ? playerMenu(app).slice(0, -lists.length - 1) : playerMenu(app)} align="end" />}
      </div>
      {controls}

      <section className="rounded-xl bg-foreground/[0.055] p-4" aria-labelledby="up-next">
        <div className="mb-2 flex items-baseline justify-between gap-2">
          <h3 id="up-next" className="text-[13px] font-bold">
            Up Next
          </h3>
          <button type="button" className="text-xs font-semibold text-brand hover:underline" onClick={() => app.go({ view: 'queue' })}>
            Open Queue
          </button>
        </div>
        {app.queue.length ? (
          <ol>
            {app.queue.slice(0, 3).map((s, i) => (
              <li key={`${s.id}-${i}`} className="flex items-center gap-3 py-1.5">
                <SongCover song={s} className="size-10 rounded-[5px]" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13px]">{s.title}</div>
                  <div className="truncate text-xs text-muted-foreground">{s.artist}</div>
                </div>
              </li>
            ))}
          </ol>
        ) : (
          <p className="py-2 text-xs text-muted-foreground">Nothing queued. The Music app’s own Up Next isn’t visible to Comekt.</p>
        )}
        {app.queue.length > 3 && <p className="pt-1 text-xs text-muted-foreground">and {app.queue.length - 3} more</p>}
      </section>
    </div>
  )
}

/** The right-hand column the capsule's artwork or title opens, as Spotify's Now Playing view; the content narrows beside it. */
export function NowPlayingPanel() {
  const app = useApp()
  const size = useWidth('comektPanel', 340, 280, 520)
  const [resizing, setResizing] = useState(false)
  return (
    <aside
      id="now-playing"
      aria-label="Now Playing"
      inert={!app.panel}
      className={cn(
        'relative h-svh shrink-0 overflow-hidden bg-sidebar transition-[width] duration-300 ease-out motion-reduce:transition-none',
        resizing && 'transition-none',
        app.panel && 'border-l border-border',
      )}
      style={{ width: app.panel ? size.width : 0 }}
    >
      {app.panel && <Resizer label="Now Playing width" edge="start" size={size} onResizing={setResizing} />}
      <div className="flex h-full flex-col" style={{ width: size.width }}>
        <header className="flex h-[60px] shrink-0 items-center gap-2 pr-3 pl-5">
          <h2 className="min-w-0 flex-1 truncate text-[15px] font-bold">Now Playing</h2>
          <Tip label="Close">
            <Button size="sm" icon={<X />} aria-label="Close Now Playing" onClick={() => app.setPanel(false)} />
          </Tip>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-6">
          <NowPlayingBody />
        </div>
      </div>
    </aside>
  )
}

/**
 * The sheet's scrubber: neutral, as in the Music app, so red stays for actions. It seeks where the drag ends.
 * `stacked` puts the times under it, as the full screen player has them.
 */
function Scrubber({ stacked }: { stacked?: boolean }) {
  const app = useApp()
  const position = usePosition()
  const [drag, setDrag] = useState<number | null>(null)
  const d = app.playing?.duration ?? 0
  const shown = drag ?? position
  const commit = () => {
    if (drag === null) return
    app.seek(drag)
    setDrag(null)
  }
  const slider = (
    // native, as the volume is: Glisse's thumb is finger-sized
    <input
      type="range"
      aria-label="Position"
      // stacked, it sits in a column, where flex-1 would size its height
      className={cn('range', stacked ? 'w-full' : 'flex-1')}
      style={{ '--value': `${d ? (shown / d) * 100 : 0}%` } as CSSProperties}
      min={0}
      max={d}
      step={1}
      value={shown}
      disabled={app.offline || !d}
      onChange={(e) => setDrag(Number(e.currentTarget.value))}
      onPointerUp={commit}
      onKeyUp={commit}
    />
  )
  if (stacked)
    return (
      <div className={cn('flex w-full flex-col gap-1.5 text-xs', neutral)}>
        {slider}
        <div className="flex justify-between">
          <span>{fmt(shown)}</span>
          <span>-{fmt(d - shown)}</span>
        </div>
      </div>
    )
  return (
    <div className={cn('flex w-full items-center gap-2.5 text-[11px]', neutral)}>
      <span className="w-9 text-right">{fmt(shown)}</span>
      {slider}
      <span className="w-9">-{fmt(d - shown)}</span>
    </div>
  )
}

function Transport() {
  const app = useApp()
  const off = app.offline
  return (
    <div className="flex items-center justify-center gap-5">
      <Button icon={<Shuffle />} aria-label={`Shuffle${missing}`} disabled />
      <Button size="lg" icon={<Back />} aria-label="Previous" disabled={off} onClick={app.previous} />
      <Button
        size="lg"
        variant="filled"
        icon={app.playing?.playing ? <PauseFill /> : <PlayFill />}
        aria-label={app.playing?.playing ? 'Pause' : 'Play'}
        disabled={off}
        onClick={app.toggle}
      />
      <Button size="lg" icon={<Forward />} aria-label="Next" disabled={off} onClick={app.next} />
      <Button icon={<Repeat />} aria-label={`Repeat${missing}`} disabled />
    </div>
  )
}

/** The phone's compact bar above the tab bar; a tap opens the full player in a sheet. */
export function MiniPlayer({ onOpen }: { onOpen: () => void }) {
  const app = useApp()
  const c = app.playing
  // One glass, two controls side by side: the song opens the sheet, the transport plays. Nesting the buttons
  // inside a button-like glass would hide them from screen readers.
  return (
    <Glass interactive className="absolute inset-x-3 bottom-[84px] z-10 flex items-center gap-1 rounded-full py-1.5 pr-2 pl-1.5">
      <button
        type="button"
        onClick={onOpen}
        aria-label={`${c ? `${c.title} ${c.artist}` : 'Not Playing'}, open player`}
        className="flex min-w-0 flex-1 items-center gap-3 rounded-full text-left focus-visible:outline-2 focus-visible:outline-ring"
      >
        <Art className="size-10 shrink-0 rounded-full" />
        <span className="min-w-0 flex-1">
          <span className={cn('block truncate text-[13px] font-semibold', !c && 'text-muted-foreground')}>
            {c ? c.title : 'Not Playing'}
            {app.favorite && <Star className="ml-1 inline size-3 -translate-y-px text-brand" fill="currentColor" strokeWidth={0} aria-hidden />}
          </span>{' '}
          {c && <span className="block truncate text-xs text-muted-foreground">{c.artist}</span>}
        </span>
      </button>
      <Button icon={c?.playing ? <PauseFill /> : <PlayFill />} aria-label={c?.playing ? 'Pause' : 'Play'} disabled={app.offline} onClick={app.toggle} />
      <Button icon={<Forward />} aria-label="Next" disabled={app.offline} onClick={app.next} />
    </Glass>
  )
}

/** At phone width the side panel's content opens as a full-height sheet, with the transport in it. */
export function NowPlayingSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  return (
    <Sheet aria-label="Now Playing" open={open} onOpenChange={onOpenChange}>
      <div className="px-6 pt-2 pb-10">
        <NowPlayingBody
          controls={
            <div className="flex flex-col gap-4 pb-2">
              <Scrubber />
              <Transport />
              <div className="flex items-center gap-3 text-muted-foreground">
                <Volume className="size-4 shrink-0" aria-hidden />
                <VolumeSlider className="min-w-0 flex-1" />
                <Volume2 className="size-4 shrink-0" aria-hidden />
              </div>
            </div>
          }
        />
      </div>
    </Sheet>
  )
}

/**
 * The Music app's full screen player, opened from the capsule's cover: the cover on a blur of its own colours, the
 * controls under it, and Comekt's Up Next beside it. Lyrics, picture in picture and AutoMix stay out: the phone
 * shares none of them.
 */
export function FullPlayer({ onClose }: { onClose: () => void }) {
  const app = useApp()
  const c = app.playing
  const off = app.offline
  const [root, setRoot] = useState<HTMLDivElement | null>(null)
  const [queue, setQueue] = useState(true)
  useEffect(() => root?.focus(), [root])
  useEffect(() => {
    // Escape in an open menu comes from the menu's own layer, outside this one, and closes only the menu
    const onKey = (e: globalThis.KeyboardEvent) => {
      const t = e.target as Node
      if (e.key === 'Escape' && (t === document.body || root?.contains(t))) onClose()
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [root, onClose])
  return (
    // its tooltips open inside it, in its dark theme
    <TooltipLayer value={root}>
      <div
        ref={setRoot}
        role="dialog"
        aria-modal="true"
        aria-label="Full Screen Player"
        tabIndex={-1}
        data-theme="dark"
        className="fixed inset-0 z-50 overflow-hidden bg-black text-foreground outline-none animate-in fade-in duration-300 motion-reduce:animate-none"
      >
        {/* the cover, blurred past recognition, tints the player as the Music app's does */}
        {app.art && <img src={app.art} alt="" aria-hidden className="absolute inset-0 size-full scale-125 object-cover opacity-80 blur-3xl saturate-150" />}
        <div className="absolute inset-0 bg-black/40" />

        <div className={cn('relative grid h-full', queue && 'lg:grid-cols-2')}>
          <div className="flex min-h-0 items-center justify-center px-12 py-20">
            <div className="flex w-[min(100%,46svh)] flex-col">
              {c && app.art ? (
                <img
                  src={app.art}
                  alt=""
                  className="aspect-square w-full rounded-xl shadow-[0_24px_60px_rgb(0_0_0/0.45)] animate-in zoom-in-95 duration-500 ease-out motion-reduce:animate-none"
                />
              ) : (
                <Art className="aspect-square w-full rounded-xl" />
              )}
              <div className="mt-[5svh] flex items-center gap-3">
                <div className="min-w-0 flex-1">
                  <div className={cn('truncate text-xl font-bold tracking-tight', !c && 'text-muted-foreground')}>{c ? c.title : 'Not Playing'}</div>
                  {c && <div className="truncate text-lg text-foreground/70">{[c.artist, c.album].filter(Boolean).join(' — ')}</div>}
                </div>
                {app.favorite !== null && (
                  <Tip label={app.favorite ? 'Undo Favorite' : 'Favorite'}>
                    <Button
                      icon={<Star fill={app.favorite ? 'currentColor' : 'none'} />}
                      tint={app.favorite ? 'var(--brand-text)' : undefined}
                      aria-label="Favorite"
                      aria-pressed={app.favorite}
                      disabled={off}
                      onClick={app.toggleFavorite}
                    />
                  </Tip>
                )}
                {c && <Menu aria-label="More" items={playerMenu(app)} align="end" />}
              </div>
              <div className="mt-5">
                <Scrubber stacked />
              </div>
              <div className="mt-4 flex items-center justify-between">
                <Flat label={`Shuffle${missing}`} disabled>
                  <Shuffle className="size-5 opacity-60" />
                </Flat>
                <Flat label="Previous" keys={[mod, '←']} disabled={off} onClick={app.previous} className="h-12 min-w-12">
                  <Back className="size-8" />
                </Flat>
                <Flat label={c?.playing ? 'Pause' : 'Play'} keys={['Space']} disabled={off} onClick={app.toggle} className="h-14 min-w-14 rounded-full">
                  {c?.playing ? <PauseFill className="size-11" /> : <PlayFill className="size-11" />}
                </Flat>
                <Flat label="Next" keys={[mod, '→']} disabled={off} onClick={app.next} className="h-12 min-w-12">
                  <Forward className="size-8" />
                </Flat>
                <Flat label={`Repeat${missing}`} disabled>
                  <Repeat className="size-5 opacity-60" />
                </Flat>
              </div>
            </div>
          </div>

          {queue && (
            <section aria-labelledby="full-up-next" className="flex min-h-0 flex-col py-24 pr-12 pl-4 max-lg:hidden">
              <header className="border-b border-foreground/15 px-3 pb-3">
                <h2 id="full-up-next" className="text-[17px] font-bold">
                  Up Next
                </h2>
                <p className="text-[13px] text-foreground/60">Queued from Comekt</p>
              </header>
              {app.queue.length ? (
                <ol className="min-h-0 flex-1 overflow-y-auto py-1">
                  {app.queue.map((s, i) => (
                    <li key={`${s.id}-${i}`} className="flex h-16 items-center gap-3 px-3">
                      <SongCover song={s} className="size-11 rounded-[5px]" />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[15px]">{s.title}</div>
                        <div className="truncate text-[13px] text-foreground/60">{[s.artist, s.album].filter(Boolean).join(' — ')}</div>
                      </div>
                    </li>
                  ))}
                </ol>
              ) : (
                <Empty icon={<ListEnd />}>Nothing queued from Comekt yet.</Empty>
              )}
            </section>
          )}
        </div>

        <Tip label="Close" keys={['Esc']}>
          <Button className="absolute top-4 left-4" icon={<X />} aria-label="Close Full Screen Player" onClick={onClose} />
        </Tip>
        <Glass className="absolute top-4 right-4 flex h-11 w-56 items-center gap-3 rounded-full pr-4 pl-5">
          <VolumeSlider className="min-w-0 flex-1" />
          <VolumeIcon className="size-5 shrink-0" />
        </Glass>
        <Tip label={queue ? 'Hide Up Next' : 'Show Up Next'}>
          <Button
            // on, a light disc with a dark icon, as the Music app's toggles
            className={cn('absolute right-4 bottom-4 max-lg:hidden', queue && 'text-black')}
            variant={queue ? 'filled' : 'glass'}
            tint={queue ? 'rgb(255 255 255 / 0.85)' : undefined}
            icon={<ListMusic />}
            aria-label="Up Next"
            aria-pressed={queue}
            onClick={() => setQueue(!queue)}
          />
        </Tip>
      </div>
    </TooltipLayer>
  )
}
