// Placeholder artwork for whatever has no real cover: playlists (the phone sends only their names), and songs the
// phone and iTunes have no artwork for. Drawn on a canvas, so it is same-origin: Glisse reads backdrop pixels.
// Bright, saturated gradients in the spirit of the Music app's own playlist covers; each seed always draws the same.

function rng(seed: number) {
  let s = (Math.abs(seed * 7919 + 104729) % 2147483646) + 1
  return () => (s = (s * 16807) % 2147483647) / 2147483647
}

// Hand-picked pairs, so no seed lands on a muddy mix.
const palettes: [string, string, string][] = [
  ['#ff5f6d', '#ffc371', '#fff3b0'], // coral, peach
  ['#43e97b', '#38f9d7', '#e8fff4'], // green, aqua
  ['#4facfe', '#00f2fe', '#e6fbff'], // blue, cyan
  ['#f093fb', '#f5576c', '#ffe3f1'], // orchid, rose
  ['#f6d365', '#fda085', '#fff6d8'], // sun, apricot
  ['#a18cd1', '#fbc2eb', '#fff0fa'], // lavender, pink
  ['#96e6a1', '#d4fc79', '#fbffe6'], // mint, lime
  ['#fa709a', '#fee140', '#fff8d6'], // pink, yellow
  ['#667eea', '#a66cff', '#efe8ff'], // indigo, violet
  ['#30cfd0', '#5b8cff', '#e3fbff'], // teal, cornflower
  ['#ff9966', '#ff5e62', '#ffe9dc'], // tangerine, red
  ['#c471f5', '#fa71cd', '#fbe6ff'], // purple, magenta
]

function paint(g: CanvasRenderingContext2D, seed: number, x: number, y: number, n: number) {
  const r = rng(seed)
  const [c1, c2, light] = palettes[Math.floor(r() * palettes.length)]
  g.save()
  g.translate(x, y)
  g.beginPath()
  g.rect(0, 0, n, n)
  g.clip()

  const angle = r() * Math.PI * 2
  const base = g.createLinearGradient(
    n / 2 - (Math.cos(angle) * n) / 2, n / 2 - (Math.sin(angle) * n) / 2,
    n / 2 + (Math.cos(angle) * n) / 2, n / 2 + (Math.sin(angle) * n) / 2,
  )
  base.addColorStop(0, c1)
  base.addColorStop(1, c2)
  g.fillStyle = base
  g.fillRect(0, 0, n, n)

  switch (seed % 5) {
    case 0: {
      // a glowing sun
      const cx = n * (0.3 + r() * 0.4)
      const cy = n * (0.25 + r() * 0.35)
      const sun = g.createRadialGradient(cx, cy, 0, cx, cy, n * 0.45)
      sun.addColorStop(0, light)
      sun.addColorStop(0.35, `${light}cc`)
      sun.addColorStop(1, `${light}00`)
      g.fillStyle = sun
      g.fillRect(0, 0, n, n)
      break
    }
    case 1: {
      // curved stripes
      g.strokeStyle = 'rgb(255 255 255 / 0.22)'
      g.lineWidth = n * 0.07
      const cx = n * (r() < 0.5 ? -0.1 : 1.1)
      for (let i = 1; i < 9; i++) {
        g.beginPath()
        g.arc(cx, n * 1.1, (n / 6) * i, 0, Math.PI * 2)
        g.stroke()
      }
      break
    }
    case 2: {
      // a sun on the horizon
      const h = n * (0.58 + r() * 0.12)
      g.fillStyle = light
      g.beginPath()
      g.arc(n * (0.35 + r() * 0.3), h, n * 0.2, Math.PI, 0)
      g.fill()
      g.fillStyle = c2
      g.fillRect(0, h, n, n - h)
      break
    }
    case 3: {
      // soft colour blobs, like a mesh gradient
      for (const [cx, cy, c] of [[r(), r() * 0.5, light], [r(), 0.5 + r() * 0.5, c1]] as const) {
        const blob = g.createRadialGradient(n * cx, n * cy, 0, n * cx, n * cy, n * 0.6)
        blob.addColorStop(0, `${c}dd`)
        blob.addColorStop(1, `${c}00`)
        g.fillStyle = blob
        g.fillRect(0, 0, n, n)
      }
      break
    }
    default: {
      // two overlapping circles
      g.globalCompositeOperation = 'screen'
      g.fillStyle = `${light}99`
      g.beginPath()
      g.arc(n * 0.38, n * 0.45, n * 0.26, 0, Math.PI * 2)
      g.fill()
      g.fillStyle = `${c1}cc`
      g.beginPath()
      g.arc(n * 0.62, n * 0.55, n * 0.26, 0, Math.PI * 2)
      g.fill()
      g.globalCompositeOperation = 'source-over'
    }
  }

  // A soft sheen from the top-left, as on glossy print.
  const sheen = g.createLinearGradient(0, 0, n, n)
  sheen.addColorStop(0, 'rgb(255 255 255 / 0.14)')
  sheen.addColorStop(0.5, 'rgb(255 255 255 / 0)')
  sheen.addColorStop(1, 'rgb(0 0 0 / 0.08)')
  g.fillStyle = sheen
  g.fillRect(0, 0, n, n)
  g.restore()
}

/** A stable seed from any text, such as a playlist ID or an album name. */
export function seedOf(text: string) {
  let h = 7
  for (const c of text) h = (h * 31 + c.codePointAt(0)!) % 1000003
  return h
}

const cache = new Map<string, string>()

function draw(key: string, fn: (g: CanvasRenderingContext2D, n: number) => void) {
  const hit = cache.get(key)
  if (hit) return hit
  const n = 480
  const c = document.createElement('canvas')
  c.width = c.height = n
  fn(c.getContext('2d')!, n)
  const url = c.toDataURL('image/jpeg', 0.86)
  cache.set(key, url)
  return url
}

/** A square album cover for `seed`. */
export const artwork = (seed: number) => draw(`a${seed}`, (g, n) => paint(g, seed, 0, 0, n))

/** A playlist cover: four album covers in a grid. */
export const mosaic = (seeds: number[]) =>
  draw(`m${seeds.join(',')}`, (g, n) => {
    const h = n / 2
    seeds.slice(0, 4).forEach((s, i) => paint(g, s, (i % 2) * h, Math.floor(i / 2) * h, h))
  })

/** A playlist cover: four covers in a grid, from its ID. */
export const playlistArt = (id: string) => mosaic([0, 1, 2, 3].map((i) => seedOf(`${id}:${i}`)))

/** Favorite Songs' cover: a red star on a pale tile. */
export const starTile = () =>
  draw('star', (g, n) => {
    g.fillStyle = '#ececef'
    g.fillRect(0, 0, n, n)
    g.fillStyle = '#e0223e'
    g.lineJoin = 'round'
    g.strokeStyle = '#e0223e'
    g.lineWidth = n * 0.04
    g.beginPath()
    for (let i = 0; i < 10; i++) {
      const r = i % 2 ? n * 0.13 : n * 0.29
      const a = -Math.PI / 2 + (i * Math.PI) / 5
      g.lineTo(n / 2 + r * Math.cos(a), n * 0.52 + r * Math.sin(a))
    }
    g.closePath()
    g.fill()
    g.stroke()
  })
