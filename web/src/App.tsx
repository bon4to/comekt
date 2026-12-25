import {
  Button,
  Input,
  Menu,
  Modal,
  ScrollArea,
  SearchField,
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
  TabBar,
  Toolbar,
  ToolbarTitle,
  type ToolbarEntry,
} from 'glisse'
import { Check, ChevronLeft, House, LayoutGrid, ListFilter, ListMusic, MicVocal, Search, Settings, Smartphone, SquareLibrary, SquareStack, SquareStar } from 'lucide-react'
import { createRef, useEffect, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react'
import { Kbd } from '@/components/ui/kbd'
import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { themeOf } from '@/lib/theme'
import { coverOf, isFavorites, StoreProvider, useApp, useMedia, type Route, type Sort, type Store, type View } from './store'
import { Capsule, FullPlayer, MiniPlayer, mod, NowPlayingPanel, NowPlayingSheet } from './player'
import { Logo, Resizer, useWidth } from './ui'
import { libraryViews, Page, titles } from './views'

const searchRef = createRef<HTMLInputElement>()

export default function App() {
  return (
    <StoreProvider>
      <TooltipProvider delayDuration={400}>
        <Shell />
      </TooltipProvider>
    </StoreProvider>
  )
}

function Shell() {
  const app = useApp()
  const phone = useMedia('(max-width: 600px)')
  const theme = themeOf(app.appearance, useMedia('(prefers-color-scheme: dark)'))

  useEffect(() => {
    const html = document.documentElement
    html.dataset.theme = theme.base
    html.style.colorScheme = theme.base
    for (const [name, value] of Object.entries(theme.vars)) html.style.setProperty(name, value)
    return () => Object.keys(theme.vars).forEach((name) => html.style.removeProperty(name))
  }, [theme])

  useKeyboard()

  return (
    <>
      {phone ? <PhoneShell /> : <DesktopShell />}
      <TokenModal />
      <PlaylistPicker />
      <Toaster theme={theme.base} position={phone ? 'top-center' : 'bottom-right'} offset={phone ? undefined : { bottom: 92, right: 24 }} />
    </>
  )
}

const kindNames = { playlist: 'Playlist', album: 'Album', artist: 'Artist' }

/** Where the toolbar's field finds within the page ("Find in Playlists"), or undefined where it searches the catalog. */
function findScope(r: Route) {
  return r.detail ? kindNames[r.detail.kind] : titles[r.view]?.replace('All ', '')
}

function useKeyboard() {
  const app = useApp()
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && e.target.matches('input:not([type=range]), select, textarea, [contenteditable], [role=slider]')
      const cmd = e.metaKey || e.ctrlKey
      if (cmd && e.key.toLowerCase() === 'f') {
        e.preventDefault()
        if (!findScope(app.route) && app.route.view !== 'search') app.go({ view: 'search' })
        requestAnimationFrame(() => searchRef.current?.focus())
      } else if (typing || app.tokenOpen) return
      else if (e.key === ' ' && !e.repeat) {
        e.preventDefault()
        app.toggle()
      } else if (cmd && e.key === 'ArrowRight') {
        e.preventDefault()
        app.next()
      } else if (cmd && e.key === 'ArrowLeft') {
        e.preventDefault()
        app.previous()
      }
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  })
}

/** On a list it finds within the list; elsewhere it searches the catalog, as the Music app's field does. */
function SearchBox({ className }: { className?: string }) {
  const app = useApp()
  const scope = findScope(app.route)
  return scope ? (
    <SearchField ref={searchRef} aria-label={`Find in ${scope}`} placeholder={`Find in ${scope}`} value={app.find} onValueChange={app.setFind} className={className} />
  ) : (
    <SearchField
      ref={searchRef}
      aria-label="Search"
      placeholder={app.route.view === 'search' ? 'Artists, Songs, Albums' : 'Search'}
      value={app.query}
      onValueChange={(v) => {
        app.setQuery(v)
        if (app.route.view !== 'search' || app.route.detail) app.go({ view: 'search' })
      }}
      trailing={<Kbd>{mod}F</Kbd>}
      className={className}
    />
  )
}

const sorts: { value: Sort; label: string }[] = [
  { value: 'default', label: 'iPhone Order' },
  { value: 'title', label: 'Title' },
]

/** The sort button at the toolbar's end. ToolbarItem has no menus, so it is a Glisse Menu sized to the bar. */
function SortMenu({ app }: { app: Store }) {
  return (
    <div className="flex items-center gap-2 [--lg-control-size:36px]">
      <Menu
        aria-label="Sort"
        align="end"
        icon={<ListFilter />}
        items={sorts.map((s) => ({ label: s.label, icon: app.sort === s.value ? <Check /> : <span />, onSelect: () => app.setSort(s.value) }))}
      />
    </div>
  )
}

function selectedKey(r: Route) {
  return r.detail?.kind === 'playlist' ? `playlist:${r.detail.id}` : r.view
}

function Item({ value, icon, label, badge, className }: { value: string; icon: ReactNode; label: string; badge?: ReactNode; className?: string }) {
  return (
    <SidebarMenuItem className={className}>
      {/* the tooltip names it once the sidebar is a rail of icons */}
      <SidebarMenuButton value={value} tooltip={label}>
        {icon}
        <span>{label}</span>
      </SidebarMenuButton>
      {badge && <SidebarMenuBadge>{badge}</SidebarMenuBadge>}
    </SidebarMenuItem>
  )
}

// shortcut: --lg-sidebar-inset, --lg-sidebar-radius and --lg-sidebar-glass are Glisse internals. They turn its floating
// glass sidebar into the Music app's flat, full-height one; replace them if Glisse gets a flat variant.

type Near = { src: string; top: number; width: number; height: number }
/** The pictures in the page's first column beside the sidebar, whose edges the sidebar takes on as the Music app's does. */
function useNearArt() {
  const [art, setArt] = useState<Near[]>([])
  useEffect(() => {
    let frame = 0
    const measure = () => {
      frame = 0
      const page = document.querySelector('[data-page]')
      const sidebar = document.querySelector('.lg-sidebar-panel')
      if (!page || !sidebar) return
      const edge = sidebar.getBoundingClientRect().right
      const found: Near[] = []
      for (const img of page.querySelectorAll('img')) {
        const r = img.getBoundingClientRect()
        // one partly under the sidebar already shows through its glass
        if (r.width < 96 || r.bottom < 0 || r.top > innerHeight || r.left < edge - 1 || r.left > edge + 80) continue
        found.push({ src: img.currentSrc || img.src, top: r.top, width: r.width, height: r.height })
      }
      setArt(found)
    }
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(measure)
    }
    schedule()
    addEventListener('scroll', schedule, true)
    addEventListener('resize', schedule)
    const watch = new MutationObserver(schedule)
    watch.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['src'] })
    return () => {
      cancelAnimationFrame(frame)
      removeEventListener('scroll', schedule, true)
      removeEventListener('resize', schedule)
      watch.disconnect()
    }
  }, [])
  return art
}

const flat = {
  '--lg-sidebar-inset': '0px',
  '--lg-sidebar-radius': '0px',
  // translucent, over the page that runs beneath it
  '--lg-sidebar-glass': 'color-mix(in srgb, var(--sidebar) 58%, transparent)',
} as CSSProperties

/** Why the iPhone isn't driving the remote. Shown only then: like the Music app, a working connection says nothing. */
function DeviceStatus() {
  const app = useApp()
  return app.link === 'offline' ? <span className="text-brand">Offline</span> : <span className="text-muted-foreground">Connecting…</span>
}

// The Library's Recently Added and Songs wait for the phone to send that data (#8), so the sidebar has only what works
// today: home, search, artists, albums, playlists and the iPhone.
/** How many playlists the sidebar lists before "See More", which opens All Playlists. */
const sidebarLists = 6

function DesktopShell() {
  const app = useApp()
  const [open, setOpen] = useState(true)
  const size = useWidth('comektSidebar', 236, 180, 360)
  const [resizing, setResizing] = useState(false)
  const [full, setFull] = useState(false)
  const near = useNearArt()
  const total = app.playlists?.length ?? 0
  const title = !app.route.detail && titles[app.route.view]
  const items: ToolbarEntry[] = []
  // the rail keeps the logo, so its button moves out beside it
  if (!open) items.push(<SidebarTrigger aria-label="Show Sidebar" className="size-9" />)
  if (app.route.detail) items.push([{ label: 'Back', icon: <ChevronLeft />, onSelect: app.back }])
  if (title) items.push(<ToolbarTitle title={title} />)
  items.push('spacer')
  if (title) items.push(<SortMenu app={app} />)
  items.push(<SearchBox className="w-[250px]" />)

  const go = (v: string) => (v.startsWith('playlist:') ? app.open({ kind: 'playlist', id: v.slice(9) }) : app.go({ view: v as View }))

  return (
    <>
      <SidebarProvider
        // behind the full screen player, out of reach of Tab and screen readers
        inert={full}
        breakpoint={601}
        shortcut={false}
        open={open}
        onOpenChange={setOpen}
        // data-resizing is Glisse's own switch that stops the sidebar's slide, so it follows the drag
        data-resizing={resizing ? '' : undefined}
        style={
          {
            ...flat,
            '--lg-sidebar-width': `${size.width}px`,
            // the page starts under the sidebar; --under keeps its content clear of it
            '--under': 'var(--lg-sidebar-room)',
          } as CSSProperties
        }
      >
        {/* Each cover's 10px nearest the sidebar, mirrored onto its edge and blurred inward, below the glass */}
        <div aria-hidden className="pointer-events-none fixed inset-y-0 left-0 z-0 w-(--lg-sidebar-room) overflow-hidden">
          <div className="absolute inset-0 blur-[8px] saturate-150">
            {near.map((n, i) => (
              <div key={i} className="absolute right-0 w-[10px] overflow-hidden" style={{ top: n.top, height: n.height }}>
                <img src={n.src} alt="" className="absolute top-0 right-0 max-w-none -scale-x-100" style={{ width: n.width, height: n.height }} />
              </div>
            ))}
          </div>
        </div>
        {/* Glisse paints a glass rim on every side; the Music app's sidebar has only the line facing the content */}
        <Sidebar
          aria-label="Comekt"
          // hidden, it keeps a rail of icons; the playlists leave with the labels
          collapsible="icon"
          value={selectedKey(app.route)}
          onValueChange={go}
          className="border-e bg-none shadow-none"
        >
          <SidebarHeader>
            {/* the logo keeps the row's start either way: centring it once hidden threw it to the middle of the still
                wide panel, to slide back as it narrowed */}
            <div className="flex items-center justify-between">
              {/* shrink-0: the rail is narrower than the row, and flex would squeeze it */}
              <Logo className="size-10 shrink-0" />
              {/* Glisse pins it 8px from the top; the toolbar's buttons sit at 12px */}
              {open && <SidebarTrigger aria-label="Hide Sidebar" className="top-3" />}
            </div>
          </SidebarHeader>
          <SidebarContent>
            <SidebarGroup>
              <SidebarGroupContent>
                <SidebarMenu>
                  <Item value="home" icon={<House />} label="Home" />
                  <Item value="search" icon={<Search />} label="Search" />
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
            <SidebarGroup collapsible defaultOpen>
              <SidebarGroupLabel>Library</SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  <Item value="artists" icon={<MicVocal />} label="Artists" />
                  <Item value="albums" icon={<SquareStack />} label="Albums" />
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
            <SidebarGroup collapsible defaultOpen>
              <SidebarGroupLabel>Playlists</SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  <Item value="playlists" icon={<LayoutGrid />} label="All Playlists" />
                  {app.playlists?.slice(0, sidebarLists).map((p) => (
                    <Item
                      key={p.id}
                      value={`playlist:${p.id}`}
                      icon={isFavorites(p) ? <SquareStar /> : <img src={coverOf(p)} alt="" className="size-[23px] shrink-0 rounded-[5px]" />}
                      label={p.name}
                      className="sidebar-fold"
                    />
                  ))}
                  {total > sidebarLists && (
                    <SidebarMenuItem className="sidebar-fold">
                      <SidebarMenuButton className="text-[13px] font-medium text-brand" onClick={() => app.go({ view: 'playlists' })}>
                        See More
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  )}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          </SidebarContent>
          <SidebarFooter>
            <p className="sidebar-fold truncate px-[9px] text-[11px] leading-[35px] text-muted-foreground">
              Comekt {import.meta.env.VITE_VERSION}
            </p>
            <SidebarMenu>
              <Item value="device" icon={<Smartphone />} label="iPhone" badge={app.link !== 'connected' && <DeviceStatus />} />
              <Item value="settings" icon={<Settings />} label="Settings" />
            </SidebarMenu>
          </SidebarFooter>
        </Sidebar>
        <SidebarInset>
          <div className="flex h-svh">
            <div className="relative flex min-w-0 flex-1 flex-col">
              {open && (
                <div className="absolute inset-y-0 left-(--lg-sidebar-room) z-20">
                  <Resizer label="Sidebar width" edge="end" size={size} onResizing={setResizing} />
                </div>
              )}
              {/* --lg-sidebar-trigger-room keeps it clear of the sidebar button once the sidebar is hidden */}
              <Toolbar aria-label="Window" className="absolute top-3 right-4 left-[calc(1rem+var(--lg-sidebar-trigger-room)+var(--under,0px))] z-10" items={items} />
              {/* Not marked data-glisse-backdrop: glass over a marked scroll view garbles rows near the top in Chrome.
                  Chromium bends the live page here; other browsers frost it. */}
              {/* a div: SidebarInset is the page's <main> already */}
              <ScrollArea bar={64} foot={80} className="min-h-0 flex-1">
                <div data-page className="pt-1 pr-8 pb-10 pl-[calc(2rem+var(--under,0px))]">
                  <Page />
                </div>
              </ScrollArea>
              <Capsule onFullScreen={() => setFull(true)} />
            </div>
            <NowPlayingPanel />
          </div>
        </SidebarInset>
      </SidebarProvider>
      {full && <FullPlayer onClose={() => setFull(false)} />}
    </>
  )
}

const tabs = [
  { value: 'home', label: 'Home', icon: <House /> },
  { value: 'library', label: 'Library', icon: <SquareLibrary /> },
  { value: 'queue', label: 'Queue', icon: <ListMusic /> },
  { value: 'search', label: 'Search', icon: <Search /> },
]

function PhoneShell() {
  const app = useApp()
  // The sheet belongs to the page it opened over: anything in it that opens a page closes it.
  const [sheetOver, setSheetOver] = useState<Route | null>(null)
  const v = app.route.view
  // the Library tab reopens the list it showed last
  const [shelf, setShelf] = useState<View>('playlists')
  if (libraryViews.includes(v) && v !== shelf) setShelf(v)
  const items: ToolbarEntry[] = []
  if (app.route.detail) items.push([{ label: 'Back', icon: <ChevronLeft />, onSelect: app.back }])
  items.push(v === 'search' && !app.route.detail ? <SearchBox className="min-w-0 flex-1" /> : 'spacer')
  items.push([
    { label: 'iPhone', icon: <Smartphone />, pressed: v === 'device', onSelect: () => app.go({ view: 'device' }) },
    { label: 'Settings', icon: <Settings />, pressed: v === 'settings', onSelect: () => app.go({ view: 'settings' }) },
  ])

  return (
    <div className="relative h-svh">
      <Toolbar aria-label="Window" className="absolute inset-x-3 top-2 z-10" items={items} />
      <ScrollArea bar={56} foot={150} className="h-full">
        <main className="px-4 pb-6">
          <Page />
        </main>
      </ScrollArea>
      <MiniPlayer onOpen={() => setSheetOver(app.route)} />
      <div className="absolute inset-x-0 bottom-3 z-10 flex justify-center">
        <TabBar
          aria-label="Sections"
          items={tabs}
          value={libraryViews.includes(v) ? 'library' : v === 'device' || v === 'settings' ? '' : v}
          onValueChange={(t) => app.go({ view: t === 'library' ? shelf : (t as View) })}
        />
      </div>
      <NowPlayingSheet open={sheetOver === app.route} onOpenChange={(o) => setSheetOver(o ? app.route : null)} />
    </div>
  )
}

/** Every playlist, filterable: what "More Playlists…" opens when a menu's five aren't enough. */
function PlaylistPicker() {
  const app = useApp()
  const [q, setQ] = useState('')
  const song = app.picking
  const lists = (app.playlists ?? []).filter((p) => p.name.toLowerCase().includes(q.trim().toLowerCase()))
  const close = () => {
    app.pickPlaylist(null)
    setQ('')
  }
  return (
    <Modal open={song !== null} onOpenChange={(open) => !open && close()} title="Add to Playlist" size="sm">
      <div className="flex w-full flex-col gap-3 text-[13px]">
        {song && <p className="truncate text-muted-foreground">“{song.title}” — {song.artist}</p>}
        <SearchField aria-label="Find a playlist" placeholder="Find a playlist" value={q} onValueChange={setQ} autoFocus className="max-w-none" />
        <ul aria-label="Playlists" className="-mx-1 max-h-[min(50vh,360px)] overflow-y-auto">
          {lists.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                className="w-full truncate rounded-md px-3 py-2 text-left hover:bg-foreground/[0.06] focus-visible:bg-foreground/[0.06] focus-visible:outline-none"
                onClick={() => {
                  if (song) app.addToPlaylist(song, p)
                  close()
                }}
              >
                {p.name}
              </button>
            </li>
          ))}
          {lists.length === 0 && <li className="px-3 py-6 text-center text-muted-foreground">No playlist matches “{q.trim()}”</li>}
        </ul>
      </div>
    </Modal>
  )
}

function TokenModal() {
  const app = useApp()
  const [token, setToken] = useState('')
  const submit = (e?: FormEvent) => {
    e?.preventDefault()
    if (token.trim()) app.connect(token.trim())
  }
  return (
    <Modal
      open={app.tokenOpen}
      onOpenChange={app.setTokenOpen}
      // laid out as a Mac's alert: its name under the logo, not in a bar, and Cancel in place of the cross
      aria-labelledby="pair-title"
      closeButton={false}
      size="md"
      className="[--lg-modal-width:400px]"
      footer={
        <>
          <Modal.Close className="flex-1">Cancel</Modal.Close>
          <Button variant="filled" disabled={!token.trim()} onClick={() => submit()} className="flex-1">
            Connect
          </Button>
        </>
      }
    >
      <form className="flex flex-col items-center gap-4 text-center text-[13px]" onSubmit={submit}>
        <Logo className="size-14" />
        <h2 id="pair-title" className="-mt-2 text-[15px] font-bold">
          Connect to Comekt
        </h2>
        <p className="text-pretty text-muted-foreground">
          {app.tokenRejected ? (
            <span className="text-brand">The server didn’t accept that token. </span>
          ) : (
            'This browser isn’t paired yet. '
          )}
          Paste the token the server printed when it started, or open a pairing link from it.
        </p>
        <Input aria-label="Token" type="password" placeholder="Token" value={token} onValueChange={setToken} autoFocus className="w-full max-w-none" />
      </form>
    </Modal>
  )
}
